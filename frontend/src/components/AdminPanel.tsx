import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Tag,
  ArrowLeftRight,
  BarChart3,
  Copy,
  Layers,
  AudioLines,
  Images,
  Bot,
  FileText,
  Users,
} from "lucide-react";
import { ErrorBoundary } from "./ErrorBoundary";
import { lazyScreen } from "./routing/lazyScreen";
import {
  bulkDeleteWords,
  bulkSetCategory,
  bulkSetPartOfSpeech,
  createCategory,
  createWord,
  deleteCategory,
  deleteWord,
  updateCategory,
  updateWord,
  checkWordsViaAI,
  detectRequiredCasesViaAI,
  redistributeCategoriesViaAI,
  getAIBulkJob,
  exportWords,
} from "../api/adminWords";
import { useInvalidateQueries } from "../api/queryCache";
import {
  CATEGORIES_KEY,
  WORDS_KEY,
  useCategories,
  useWords,
} from "../hooks/useDictionary";
import { reportError, showToast } from "../utils/toast";
import { wordInCategory } from "../utils/wordCategories";
import type { Word, Category, PartOfSpeech } from "../types";
import { ADMIN_TABS } from "@sprachfunke/shared";
import { useConfirm } from "../hooks/useConfirm";
import { parseTab } from "../hooks/useHashRoute";
import {
  AdminNavigation,
  type AdminGroup,
  type AdminTab,
} from "./admin/AdminNavigation";
import { useAIQueueMonitor } from "./admin/useAIQueueMonitor";
import { useAIBulkJobPoller } from "./admin/useAIBulkJobPoller";
import { aiBulkErrorMessage } from "../utils/aiBulkErrors";

const WordsTab = lazyScreen(() => import("./admin/WordsTab").then((m) => m.WordsTab));
const CategoriesTab = lazyScreen(() => import("./admin/CategoriesTab").then((m) => m.CategoriesTab));
const DuplicatesTab = lazyScreen(() => import("./admin/DuplicatesTab").then((m) => m.DuplicatesTab));
const ImportTab = lazyScreen(() => import("./admin/ImportTab").then((m) => m.ImportTab));
const PicturesTab = lazyScreen(() => import("./admin/PicturesTab").then((m) => m.PicturesTab));
const ListeningTab = lazyScreen(() => import("./admin/ListeningTab").then((m) => m.ListeningTab));
const AudioCacheTab = lazyScreen(() => import("./admin/AudioCacheTab").then((m) => m.AudioCacheTab));
const AISettingsTab = lazyScreen(() => import("./admin/AISettingsTab").then((m) => m.AISettingsTab));
const SrsSettingsTab = lazyScreen(() => import("./admin/SrsSettingsTab").then((m) => m.SrsSettingsTab));
const AnalyticsTab = lazyScreen(() => import("./admin/AnalyticsTab").then((m) => m.AnalyticsTab));
const UsersTab = lazyScreen(() => import("./admin/UsersTab").then((m) => m.UsersTab));

const ADMIN_GROUPS: ReadonlyArray<{
  value: AdminGroup;
  label: string;
  tabs: ReadonlyArray<{ value: AdminTab; label: string; icon: React.ReactNode }>;
}> = [
  {
    value: "dictionary",
    label: "Словарь",
    tabs: [
      { value: "words", label: "Слова", icon: <BookOpen size={14} /> },
      { value: "categories", label: "Категории", icon: <Tag size={14} /> },
      { value: "duplicates", label: "Дубликаты", icon: <Copy size={14} /> },
      {
        value: "import",
        label: "Импорт / Экспорт",
        icon: <ArrowLeftRight size={14} />,
      },
    ],
  },
  {
    value: "content",
    label: "Контент",
    tabs: [
      { value: "pictures", label: "Картинки", icon: <Images size={14} /> },
      { value: "listening", label: "Аудирование", icon: <AudioLines size={14} /> },
      { value: "audio", label: "Озвучка", icon: <AudioLines size={14} /> },
    ],
  },
  {
    value: "ai",
    label: "ИИ",
    tabs: [
      { value: "ai-settings", label: "Настройки", icon: <Bot size={14} /> },
      { value: "ai-logs", label: "Логи ИИ", icon: <FileText size={14} /> },
    ],
  },
  {
    value: "system",
    label: "Система",
    tabs: [
      { value: "srs", label: "Ящики SRS", icon: <Layers size={14} /> },
      { value: "analytics", label: "Аналитика", icon: <BarChart3 size={14} /> },
      { value: "users", label: "Пользователи", icon: <Users size={14} /> },
    ],
  },
];

const readAdminRoute = (): { tab: AdminTab; category: string } => {
  if (typeof window === "undefined") return { tab: "words", category: "all" };
  const match = /^#\/?admin(?:\?([^#]*))?$/.exec(window.location.hash);
  const params = new URLSearchParams(match?.[1] ?? "");
  const rawTab = params.get("tab");
  return {
    tab: ADMIN_TABS.includes(rawTab as AdminTab)
      ? (rawTab as AdminTab)
      : "words",
    category: params.get("category") || "all",
  };
};

export const AdminPanel: React.FC<{ currentUserId?: string | null }> = ({ currentUserId }) => {
  const invalidateQueries = useInvalidateQueries();
  const confirm = useConfirm();
  const pollJob = useAIBulkJobPoller();
  const initialRoute = readAdminRoute();
  const [tab, setTab] = useState<AdminTab>(initialRoute.tab);
  const aiMonitor = useAIQueueMonitor();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [category, setCategory] = useState(initialRoute.category);

  // Shared with the trainers (see hooks/useDictionary.ts): editing here refreshes what they show too.
  const { categories, error: categoriesError } = useCategories();
  const {
    words: allWords,
    error: wordsError,
    isLoading: wordsLoading,
    hasData: wordsHaveData,
  } = useWords();

  // A pasted link or browser history can change the section without remounting the panel.
  useEffect(() => {
    const handleHashChange = () => {
      if (parseTab(window.location.hash) !== "admin") return;
      const route = readAdminRoute();
      setTab(route.tab);
      setCategory(route.category);
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (tab !== "words") params.set("tab", tab);
    if (tab === "words" && category !== "all") params.set("category", category);
    const query = params.toString();
    const nextHash = `#/admin${query ? `?${query}` : ""}`;
    if (window.location.hash !== nextHash)
      window.history.replaceState(null, "", nextHash);
  }, [tab, category]);

  useEffect(() => {
    if (categoriesError)
      reportError(categoriesError, "Не удалось загрузить категории");
  }, [categoriesError]);
  useEffect(() => {
    if (wordsError) reportError(wordsError, "Не удалось загрузить слова");
  }, [wordsError]);

  const searchQuery = deferredSearch.trim().toLowerCase();
  const words = useMemo(() => allWords.filter((w) => {
    // A word with several categories shows up under each of them.
    const matchesCategory = category === "all" || wordInCategory(w, category, categories);
    const matchesSearch =
      !searchQuery || w.de.toLowerCase().includes(searchQuery) || w.ru.toLowerCase().includes(searchQuery);
    return matchesCategory && matchesSearch;
  }), [allWords, category, searchQuery, categories]);

  const refreshDictionary = () => invalidateQueries(WORDS_KEY);
  const refreshCategories = () => invalidateQueries(CATEGORIES_KEY);
  const refreshAll = () => {
    refreshCategories();
    refreshDictionary();
  };

  const handleExportWords = async () => {
    try {
      const data = await exportWords();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `deutsch-words-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.hidden = true;
      document.body.appendChild(link);
      link.click();
      window.setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(url);
      }, 1000);
    } catch (error) {
      reportError(error, "Не удалось экспортировать словарь");
    }
  };

  const handleDeleteWord = async (id: string) => {
    if (
      !(await confirm("Удалить слово?", {
        title: "Удалить слово",
        confirmLabel: "Удалить",
        danger: true,
      }))
    )
      return;
    try {
      await deleteWord(id);
      // Category counters change too.
      refreshAll();
    } catch (e) {
      reportError(e, "Не удалось удалить слово");
    }
  };

  const handleDeleteCategory = async (id: string) => {
    if (
      !(await confirm(
        "Удалить категорию? Слова, которые есть только в ней, будут удалены; слова из нескольких категорий останутся.",
        { title: "Удалить категорию", confirmLabel: "Удалить", danger: true },
      ))
    )
      return;
    try {
      await deleteCategory(id);
      refreshAll();
    } catch (e) {
      reportError(e, "Не удалось удалить категорию");
    }
  };

  // On failure the modal stays open so the admin doesn't lose what they typed.
  const handleSaveWord = async (id: string | undefined, word: Partial<Word>) => {
    try {
      if (id) await updateWord(id, word);
      else await createWord(word);
      // Category counters change too.
      refreshAll();
    } catch (e) {
      reportError(e, "Не удалось сохранить слово");
      throw e;
    }
  };

  const handleSaveCategory = async (id: string | undefined, cat: Partial<Category>) => {
    try {
      if (id) await updateCategory(id, cat);
      else await createCategory(cat);
      refreshCategories();
      return true;
    } catch (e) {
      reportError(e, "Не удалось сохранить категорию");
      return false;
    }
  };

  // Bulk actions report success so the table can clear its selection.
  const handleBulkCategory = async (
    ids: string[],
    categoryId: string,
  ): Promise<boolean> => {
    try {
      const { count } = await bulkSetCategory(ids, categoryId);
      showToast(`Перенесено слов: ${count}`, "success");
      refreshAll();
      return true;
    } catch (e) {
      reportError(e, "Не удалось сменить категорию");
      return false;
    }
  };

  const handleBulkPartOfSpeech = async (
    ids: string[],
    partOfSpeech: PartOfSpeech | null,
  ): Promise<boolean> => {
    try {
      const { count } = await bulkSetPartOfSpeech(ids, partOfSpeech);
      showToast(`Обновлено слов: ${count}`, "success");
      refreshDictionary();
      return true;
    } catch (e) {
      reportError(e, "Не удалось изменить часть речи");
      return false;
    }
  };

  const handleBulkDelete = async (ids: string[]): Promise<boolean> => {
    try {
      const { count } = await bulkDeleteWords(ids);
      showToast(`Удалено слов: ${count}`, "success");
      refreshAll();
      return true;
    } catch (e) {
      reportError(e, "Не удалось удалить слова");
      return false;
    }
  };

  const handleAIAction = async (
    action: "categories" | "cases",
    ids: string[],
  ): Promise<boolean> => {
    try {
      const started =
        action === "categories"
          ? await redistributeCategoriesViaAI(ids)
          : await detectRequiredCasesViaAI(ids);
      showToast(
        "Задача ИИ запущена. Результат появится после завершения.",
        "info",
      );
      void pollAIJob(started.id, (result) => {
        if (result.status === "failed") {
          showToast(aiBulkErrorMessage(result.error, action));
          return;
        }
        showToast(`ИИ обработал слов: ${result.count ?? 0}`, "success");
        refreshAll();
      });
      return true;
    } catch (e) {
      const fallback =
        action === "categories"
          ? "Не удалось перераспределить категории"
          : "Не удалось определить падежи";
      reportError(e, fallback);
      return false;
    }
  };

  const handleCheckWords = async (ids: string[]): Promise<boolean> => {
    try {
      const started = await checkWordsViaAI(ids);
      showToast(
        "Проверка слов запущена. Результат появится после завершения.",
        "info",
      );
      void pollAIJob(started.id, (result) => {
        if (result.status === "failed") {
          showToast(aiBulkErrorMessage(result.error, 'check'));
          return;
        }
        const checkResult = result.result as { rows?: Array<{
          id: string;
          issues?: Array<{ field?: string; message?: string }>;
          correctionsApplied?: number;
        }>; skippedIds?: string[] } | null;
        const rows = checkResult?.rows ?? [];
        const skipped = checkResult?.skippedIds ?? [];
        const corrections = rows.reduce(
          (sum, row) => sum + (row.correctionsApplied ?? 0),
          0,
        );
        const problems = rows.reduce(
          (sum, row) => sum + (row.issues?.length ?? 0),
          0,
        );
        const wordById = new Map(allWords.map((word) => [word.id, word.de]));
        const duplicateWords = [
          ...new Set(
            rows
              .filter((row) =>
                row.issues?.some(
                  (issue) =>
                    issue.field === "de" &&
                    issue.message?.toLowerCase().includes("дубликат"),
                ),
              )
              .map((row) => wordById.get(row.id) ?? row.id),
          ),
        ];
        const duplicateSummary = duplicateWords.length
          ? ` Конфликты немецких форм (${duplicateWords.length}): ${duplicateWords.slice(0, 6).join(", ")}${duplicateWords.length > 6 ? ", …" : ""}. Исправления конфликтующих форм не применены.`
          : "";
        const skippedSummary = skipped.length
          ? ` Не обработаны (${skipped.length}), ID: ${skipped.slice(0, 8).join(", ")}${skipped.length > 8 ? ", …" : ""}.`
          : "";
        const summary =
          corrections > 0
            ? `Проверка завершена: автоматически исправлено полей — ${corrections}. Найдено замечаний: ${problems}.${duplicateSummary}${skippedSummary}`
            : problems > 0
              ? `Проверка завершена: безопасных исправлений нет, найдено замечаний — ${problems}.${duplicateSummary}${skippedSummary}`
              : `Проверка завершена: проблем не найдено.${skippedSummary}`;
        showToast(summary, duplicateWords.length || skipped.length ? "info" : "success");
        refreshAll();
      });
      return true;
    } catch (e) {
      reportError(e, "Не удалось проверить слова");
      return false;
    }
  };

  const pollAIJob = async (
    id: string,
    onFinished: (job: Awaited<ReturnType<typeof getAIBulkJob>>) => void,
  ) => {
    try {
      const result = await pollJob(id);
      if (result.state === 'finished') onFinished(result.job);
      if (result.state === 'timeout') {
        showToast("Задача ИИ ещё выполняется. Её состояние доступно в логах ИИ.", "info");
      }
    } catch (error) {
      reportError(error, "Не удалось обновить состояние задачи ИИ");
    }
  };

  return (
    <div className="admin-panel-layout">
      <AdminNavigation
        groups={ADMIN_GROUPS}
        tab={tab}
        activeAITasks={aiMonitor.activeCount}
        onTabChange={setTab}
      />
      <div className="admin-panel-content">
        <ErrorBoundary inline key={tab}>
          {tab === "words" && (
            <WordsTab
              words={words}
              isLoading={wordsLoading}
              hasData={wordsHaveData}
              categories={categories}
              search={search}
              selectedCategory={category}
              onSearchChange={setSearch}
              onCategoryChange={setCategory}
              onSaveWord={handleSaveWord}
              onExportWords={handleExportWords}
              onDeleteWord={handleDeleteWord}
              onBulkCategory={handleBulkCategory}
              onBulkPartOfSpeech={handleBulkPartOfSpeech}
              onBulkDelete={handleBulkDelete}
              onAIAction={handleAIAction}
              onCheckWords={handleCheckWords}
            />
          )}
          {tab === "categories" && (
            <CategoriesTab
              categories={categories}
              onSaveCategory={handleSaveCategory}
              onDeleteCategory={handleDeleteCategory}
            />
          )}
          {tab === "import" && <ImportTab categories={categories} onRefresh={refreshAll} />}
          {tab === "duplicates" && <DuplicatesTab onChanged={refreshAll} />}
          {tab === "srs" && <SrsSettingsTab />}
          {tab === "audio" && <AudioCacheTab />}
          {tab === "listening" && <ListeningTab />}
          {tab === "pictures" && <PicturesTab />}
          {(tab === "ai-settings" || tab === "ai-logs") && (
            <AISettingsTab view={tab === "ai-settings" ? "settings" : "logs"} monitor={aiMonitor} />
          )}
          {tab === "analytics" && <AnalyticsTab />}
          {tab === "users" && <UsersTab currentUserId={currentUserId} />}
        </ErrorBoundary>
      </div>
    </div>
  );
};
