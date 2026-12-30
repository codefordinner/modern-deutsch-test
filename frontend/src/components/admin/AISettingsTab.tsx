import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Bot,
  CheckCircle,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  checkAISettings,
  clearAIErrorLogs,
  fetchAIErrorLogs,
  fetchAIErrorLog,
  fetchAIModels,
  fetchAISettings,
  resetAIPrompt,
  saveAISettings,
  type AIErrorLog,
  type AIErrorLogDetail,
  type AIModel,
  type AISettingsResponse,
} from "../../api/settings";
import { reportError, showToast } from "../../utils/toast";
import { useConfirm } from "../../hooks/useConfirm";
import { useAIQueueMonitor } from "./useAIQueueMonitor";
import {
  AIProfileEditor,
  type AIProfileEditorValue,
} from "./AIProfileEditor";

const PICTURE_PROFILE = "pictureDescription";
const PICTURE_FORMAT_PROFILE = "pictureAnswerFormat";
const CHECK_PROFILE = "pictureAnswerCheck";
const WORD_FILL_PROFILE = "wordFill";
const CATEGORY_PROFILE = "categoryRedistribution";
const REQUIRED_CASE_PROFILE = "requiredCase";
const WORD_CHECK_PROFILE = "wordCheck";
const LISTENING_TEXT_PROFILE = "listeningText";
const LISTENING_QUESTIONS_PROFILE = "listeningQuestions";
const AI_OPERATION_LABELS: Record<string, string> = {
  models: "Список моделей",
  "settings-check": "Проверка настроек",
  "picture-description": "Описание картинки",
  "picture-format": "Форматирование диктовки",
  "picture-check": "Проверка ответа",
  "word-fill": "Заполнение слов",
  "category-redistribution": "Перераспределение категорий",
  "required-case": "Определение падежей глаголов",
  "word-check": "Проверка слов",
  "listening-text": "Генерация текста для аудирования",
  "listening-questions": "Генерация вопросов к тексту",
  "prompt-test": "Тест промпта",
};
const AI_ERROR_LABELS: Record<string, string> = {
  DUPLICATE_WORD:
    "ИИ предложил форму, которая создаёт дубликат. Конфликтующие исправления не применены.",
  INVALID_AI_RESPONSE: "Gemini вернул ответ в неожиданном формате.",
  MISSING_API_KEY: "Не задан API-ключ Gemini.",
  MISSING_MODEL: "Для профиля не выбрана модель Gemini.",
  AI_TIMEOUT: "Gemini не ответил вовремя.",
  AI_QUEUE_TIMEOUT: "Очередь ИИ перегружена.",
  AI_RATE_LIMITED: "Gemini временно ограничил запросы.",
  AI_DAILY_CAP_REACHED: "Исчерпан дневной лимит платных запросов к ИИ.",
  AI_RESPONSE_BLOCKED: "Gemini заблокировал ответ.",
  AI_RESPONSE_TRUNCATED: "Ответ Gemini получился неполным.",
  GEMINI_REQUEST_FAILED: "Gemini отклонил запрос. Проверьте настройки профиля.",
  GEMINI_UNAVAILABLE: "Gemini временно недоступен.",
};
const AI_QUEUE_STATUS_LABELS: Record<string, string> = {
  queued: "ожидает",
  running: "выполняется",
  completed: "завершено",
  failed: "ошибка",
};
const AI_JOB_ERROR_LABELS: Record<string, string> = {
  AI_JOB_INTERRUPTED:
    "Задача прервана перезапуском сервера. Запустите её повторно.",
};

interface AISettingsTabProps {
  view?: "settings" | "logs";
}

type LogSubtab = "active" | "completed" | "errors";

const describeAIError = (
  code: string,
  message: string,
  providerStatus: number | null,
): string => {
  if (code === "HTTP_404" || providerStatus === 404)
    return "Модель не найдена Gemini (HTTP 404). Проверьте, что она доступна для вашего API-ключа, и выберите модель из актуального списка.";
  if (code === "HTTP_401" || code === "INVALID_API_KEY")
    return "Ключ Gemini недействителен или не имеет доступа к этой модели.";
  if (code === "HTTP_403")
    return "Gemini запретил запрос. Проверьте API-ключ, проект и доступ к модели.";
  if (code === "HTTP_429")
    return "Gemini ограничил частоту запросов (HTTP 429). Уменьшите нагрузку или подождите.";
  if (providerStatus !== null && providerStatus >= 500)
    return `Gemini временно недоступен (HTTP ${providerStatus}). Попробуйте повторить запрос позже.`;
  if (code.startsWith("HTTP_5"))
    return `Gemini временно недоступен (${code}). Попробуйте повторить запрос.`;
  return AI_ERROR_LABELS[code] ?? message;
};

const mergeConfiguredModels = (
  catalog: AIModel[],
  profiles: AISettingsResponse["profiles"],
): AIModel[] => {
  const result = [...catalog];
  for (const profile of Object.values(profiles)) {
    if (!profile.model || result.some((model) => model.name === profile.model))
      continue;
    result.push({
      name: profile.model,
      displayName: `${profile.model} (сохранённая модель)`,
      supportedGenerationMethods: ["generateContent"],
    });
  }
  return result;
};

export function AISettingsTab({ view = "settings" }: AISettingsTabProps) {
  const confirm = useConfirm();
  const showSettings = view === "settings";
  const [settings, setSettings] = useState<AISettingsResponse | null>(null);
  const [models, setModels] = useState<AIModel[]>([]);
  const [apiKey, setApiKey] = useState("");
  const [requestsPerMinute, setRequestsPerMinute] = useState(10);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<AIErrorLog[]>([]);
  const [logDetails, setLogDetails] = useState<Record<string, AIErrorLogDetail>>({});
  const [logDetailsOpen, setLogDetailsOpen] = useState<string | null>(null);
  const [logDetailsBusy, setLogDetailsBusy] = useState<string | null>(null);
  const [logsLoaded, setLogsLoaded] = useState(false);
  const [logsBusy, setLogsBusy] = useState(false);
  const logsRequestInFlight = useRef(false);
  const logsRevision = useRef(0);
  const [logCounts, setLogCounts] = useState({ completed: 0, errors: 0 });
  const { queue, bulkJobs, clock } = useAIQueueMonitor(!showSettings);
  const [logFilter, setLogFilter] = useState("all");
  const [logSubtab, setLogSubtab] = useState<LogSubtab>("errors");
  const [hasChosenLogTab, setHasChosenLogTab] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, AIProfileEditorValue>>({
    [PICTURE_PROFILE]: { model: "", prompt: "", severity: 3 },
    [PICTURE_FORMAT_PROFILE]: { model: "", prompt: "", severity: 3 },
    [CHECK_PROFILE]: { model: "", prompt: "", severity: 3 },
    [WORD_FILL_PROFILE]: { model: "", prompt: "", severity: 3 },
    [CATEGORY_PROFILE]: { model: "", prompt: "", severity: 3, batchSize: 40 },
    [REQUIRED_CASE_PROFILE]: {
      model: "",
      prompt: "",
      severity: 3,
      batchSize: 40,
    },
    [WORD_CHECK_PROFILE]: {
      model: "",
      prompt: "",
      severity: 3,
      batchSize: 40,
    },
    [LISTENING_TEXT_PROFILE]: { model: "", prompt: "", severity: 3 },
    [LISTENING_QUESTIONS_PROFILE]: { model: "", prompt: "", severity: 3 },
  });

  const setProfile = (id: string, patch: Partial<AIProfileEditorValue>) =>
    setProfiles((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const load = async () => {
    try {
      const result = await fetchAISettings();
      setSettings(result);
      setRequestsPerMinute(result.requestsPerMinute ?? 10);
      const next: Record<string, AIProfileEditorValue> = {};
      for (const id of [
        PICTURE_PROFILE,
        PICTURE_FORMAT_PROFILE,
        CHECK_PROFILE,
        WORD_FILL_PROFILE,
        CATEGORY_PROFILE,
        REQUIRED_CASE_PROFILE,
        WORD_CHECK_PROFILE,
        LISTENING_TEXT_PROFILE,
        LISTENING_QUESTIONS_PROFILE,
      ]) {
        next[id] = {
          model: result.profiles[id]?.model ?? "",
          prompt: result.profiles[id]?.prompt ?? "",
          severity: result.profiles[id]?.severity ?? 3,
          batchSize: result.profiles[id]?.batchSize ?? 40,
        };
      }
      setProfiles(next);
      if (result.hasApiKey) {
        try {
          setModels(
            mergeConfiguredModels(
              (await fetchAIModels()).models,
              result.profiles,
            ),
          );
        } catch {
          setModels((current) =>
            mergeConfiguredModels(current, result.profiles),
          );
        }
      }
    } catch (error) {
      reportError(error, "Не удалось загрузить настройки ИИ");
    }
  };
  useEffect(() => {
    if (!showSettings) return;
    const task = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(task);
  }, [showSettings]);

  const loadLogs = useCallback(async () => {
    if (logsRequestInFlight.current) return;
    logsRequestInFlight.current = true;
    const requestRevision = logsRevision.current;
    setLogsBusy(true);
    try {
      // Load one consistent snapshot. Filtering by tab on the server can
      // cause overlapping requests to overwrite each other with stale data.
      const result = await fetchAIErrorLogs(200);
      if (requestRevision === logsRevision.current) {
        setLogs(result.logs);
        setLogCounts(result.counts);
        setLogsLoaded(true);
      }
    } catch (error) {
      reportError(error, "Не удалось загрузить журнал ошибок ИИ");
    } finally {
      logsRequestInFlight.current = false;
      setLogsBusy(false);
    }
  }, []);
  useEffect(() => {
    if (showSettings) return;
    const task = window.setTimeout(() => void loadLogs(), 0);
    const refresh = window.setInterval(() => void loadLogs(), 30_000);
    return () => {
      window.clearTimeout(task);
      window.clearInterval(refresh);
    };
  }, [showSettings, loadLogs]);
  const save = async () => {
    setBusy(true);
    try {
      const last = await saveAISettings(profiles, apiKey, requestsPerMinute);
      setApiKey("");
      setSettings(last);
      showToast("Настройки ИИ сохранены", "success");
    } catch (error) {
      reportError(error, "Не удалось сохранить настройки ИИ");
    } finally {
      setBusy(false);
    }
  };

  const resetPrompt = async (profileId: string, label: string) => {
    if (
      !(await confirm(`Сбросить промпт «${label}» к исходному тексту?`, {
        title: "Сбросить промпт",
        confirmLabel: "Сбросить",
      }))
    )
      return;
    setBusy(true);
    try {
      const result = await resetAIPrompt(profileId);
      setSettings(result);
      setProfile(profileId, {
        prompt: result.profiles[profileId]?.prompt ?? "",
      });
      showToast(`Промпт «${label}» сброшен`, "success");
    } catch (error) {
      reportError(error, "Не удалось сбросить промпт");
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setBusy(true);
    try {
      const result = await checkAISettings();
      if (result.ok)
        setModels(
          mergeConfiguredModels(result.models, result.settings.profiles),
        );
      showToast(result.message, result.ok ? "success" : "error");
    } catch (error) {
      reportError(error, "Не удалось проверить настройки ИИ");
    } finally {
      setBusy(false);
    }
  };

  const clearLogs = async () => {
    if (
      !(await confirm("Очистить журнал ошибок ИИ?", {
        title: "Очистить журнал",
        confirmLabel: "Очистить",
        danger: true,
      }))
    )
      return;
    logsRevision.current += 1;
    setLogsBusy(true);
    try {
      await clearAIErrorLogs();
      setLogs([]);
      setLogDetails({});
      setLogDetailsOpen(null);
      setLogCounts({ completed: 0, errors: 0 });
      showToast("Журнал ошибок ИИ очищен", "success");
    } catch (error) {
      reportError(error, "Не удалось очистить журнал ошибок ИИ");
    } finally {
      setLogsBusy(false);
    }
  };

  const toggleLogDetails = async (id: string) => {
    if (logDetailsOpen === id) { setLogDetailsOpen(null); return; }
    setLogDetailsOpen(id);
    if (logDetails[id]) return;
    setLogDetailsBusy(id);
    try {
      const detail = await fetchAIErrorLog(id);
      setLogDetails((current) => ({ ...current, [id]: detail }));
    }
    catch (error) { reportError(error, "Не удалось загрузить детали записи ИИ"); }
    finally { setLogDetailsBusy(null); }
  };

  const queueStatusOrder: Record<string, number> = {
    running: 0,
    queued: 1,
    failed: 2,
  };
  const visibleQueueItems = (
    queue?.items.filter((item) => item.status !== "completed") ?? []
  )
    .slice()
    .sort(
      (a, b) =>
        (queueStatusOrder[a.status] ?? 3) - (queueStatusOrder[b.status] ?? 3) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  const completedLogs = logs.filter((log) => log.errorCode === "AI_OK");
  const errorLogs = logs.filter((log) => log.errorCode !== "AI_OK");
  const failedQueueItems = visibleQueueItems.filter(
    (item) => item.status === "failed",
  );
  const failedBulkJobs = bulkJobs.filter((job) => job.status === "failed");
  const taskTiming = (
    status: string,
    createdAt?: string,
    startedAt?: string,
  ) => {
    const timestamp = status === "running" ? startedAt ?? createdAt : createdAt;
    if (!timestamp) return null;
    const elapsedSeconds = Math.max(0, Math.floor((clock - Date.parse(timestamp)) / 1000));
    const elapsed =
      elapsedSeconds >= 3600
        ? `${Math.floor(elapsedSeconds / 3600)} ч ${Math.floor((elapsedSeconds % 3600) / 60)} мин`
        : elapsedSeconds >= 60
          ? `${Math.floor(elapsedSeconds / 60)} мин ${elapsedSeconds % 60} с`
          : `${elapsedSeconds} с`;
    return (
      <small>
        {status === "queued" ? "В очереди с" : "Старт"}:{" "}
        {new Date(timestamp).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} ·{" "}
        {status === "queued" ? "ожидает" : "идёт"} {elapsed}
      </small>
    );
  };
  const effectiveLogSubtab =
    !hasChosenLogTab &&
    logSubtab === "errors" &&
    logCounts.errors === 0 &&
    logCounts.completed > 0
      ? "completed"
      : logSubtab;
  const activateLogTab = (nextTab: LogSubtab) => {
    setHasChosenLogTab(true);
    setLogSubtab(nextTab);
  };
  const handleLogTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const tabs: LogSubtab[] = ["active", "completed", "errors"];
    const currentIndex = tabs.indexOf(
      event.currentTarget.dataset.tab as LogSubtab,
    );
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % tabs.length;
        break;
      case "ArrowLeft":
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-tab="${nextTab}"]`)
      ?.focus();
    activateLogTab(nextTab);
  };
  const logOperations = [...new Set(logs.map((log) => log.operation))];
  const renderLogsPanel = (subtab: "completed" | "errors") => {
    const panelLogs = subtab === "completed" ? completedLogs : errorLogs;
    const panelFilteredLogs =
      logFilter === "all"
        ? panelLogs
        : panelLogs.filter((log) => log.operation === logFilter);
    const isErrors = subtab === "errors";

    return (
      <>
        <div className="stats-header">
          <h3 id={`ai-error-log-title-${subtab}`} className="card-title">
            <Bot size={18} /> {isErrors ? "Ошибки ИИ" : "Выполненные запросы"}
          </h3>
          <div className="backup-actions">
            <select
              className="text-input ai-log-filter"
              aria-label="Фильтр операций"
              value={logFilter}
              onChange={(event) => setLogFilter(event.target.value)}
            >
              <option value="all">Все операции</option>
              {logOperations.map((operation) => (
                <option key={operation} value={operation}>
                  {AI_OPERATION_LABELS[operation] ?? operation}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary"
              disabled={logsBusy || !logs.length}
              onClick={() => void clearLogs()}
            >
              <Trash2 size={14} /> Очистить
            </button>
          </div>
        </div>
        <p className="card-note">
          Сохраняются данные всех запросов: операция, модель, HTTP-статус,
          отправленный промпт и ответ Gemini. API-ключи и данные изображений
          перед сохранением удаляются.
        </p>
        {isErrors &&
          (failedQueueItems.length > 0 || failedBulkJobs.length > 0) && (
            <div className="ai-queue-list">
              {failedQueueItems.map((item) => (
                <div
                  key={item.id}
                  className="ai-queue-item ai-queue-item--failed"
                >
                  <div className="ai-queue-item-main">
                    <strong>
                      {AI_OPERATION_LABELS[item.operation] ?? item.operation}
                    </strong>
                    <span className="ai-status">ошибка</span>
                    <small>{item.model ?? "модель не указана"}</small>
                    <code className="ai-queue-id" title={item.id}>
                      ID: {item.id.slice(0, 8)}
                    </code>
                  </div>
                  {item.error && (
                    <div className="ai-queue-error">
                      {AI_JOB_ERROR_LABELS[item.error] ?? item.error}
                    </div>
                  )}
                </div>
              ))}
              {failedBulkJobs.map((job) => (
                <div
                  key={job.id}
                  className="ai-queue-item ai-queue-item--failed"
                >
                  <div className="ai-queue-item-main">
                    <strong>{AI_OPERATION_LABELS[job.operation ?? ""] ?? "Массовая задача слов"}</strong>
                    <span className="ai-status">ошибка</span>
                    <small>
                      {job.error === "AI_JOB_INTERRUPTED"
                        ? AI_JOB_ERROR_LABELS.AI_JOB_INTERRUPTED
                        : (job.error ?? "Задача не завершена")}
                    </small>
                    <code className="ai-queue-id" title={job.id}>
                      ID: {job.id.slice(0, 8)}
                    </code>
                  </div>
                </div>
              ))}
            </div>
          )}
        {!isErrors && bulkJobs.some((job) => job.status === "completed" && job.result) && (
          <div className="ai-queue-list">
            {bulkJobs.filter((job) => job.status === "completed" && job.result).map((job) => {
              const result = job.result as { updated?: number; skippedIds?: string[] };
              return (
                <div key={job.id} className="ai-queue-item">
                  <div className="ai-queue-item-main">
                    <strong>{AI_OPERATION_LABELS[job.operation ?? ""] ?? "Массовая задача слов"}</strong>
                    <small>Обновлено: {result.updated ?? job.count ?? 0} из {job.total}</small>
                    {result.skippedIds?.length ? <small>Не обработаны ID: {result.skippedIds.join(", ")}</small> : <small>Все выбранные слова обработаны.</small>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!logsLoaded ? (
          <div className="muted-note">Загрузка журнала…</div>
        ) : !panelFilteredLogs.length &&
          !(isErrors && (failedQueueItems.length || failedBulkJobs.length)) ? (
          <div className="muted-note">
            {isErrors
              ? "Ошибок ИИ пока нет."
              : "Выполненных запросов пока нет."}
          </div>
        ) : (
          <div className="ai-error-log-list">
            {panelFilteredLogs.map((log) => (
              <article key={log.id} className="ai-log-card">
                <div className="ai-log-card-head">
                  <div>
                    <strong>
                      {AI_OPERATION_LABELS[log.operation] ?? log.operation}
                    </strong>
                    <span
                      className="ai-log-code"
                      data-success={
                        log.errorCode === "AI_OK" ? "true" : "false"
                      }
                    >
                      {log.errorCode}
                    </span>
                  </div>
                  <time dateTime={log.createdAt}>
                    {new Date(log.createdAt).toLocaleString("ru-RU")}
                  </time>
                </div>
                <p className="ai-log-message">
                  {log.errorCode === "AI_OK"
                    ? log.message
                    : describeAIError(
                        log.errorCode,
                        log.message,
                        log.providerStatus,
                      )}
                </p>
                <dl className="ai-log-meta">
                  <div>
                    <dt>Модель</dt>
                    <dd>{log.model ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>HTTP</dt>
                    <dd>{log.providerStatus ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Время</dt>
                    <dd>
                      {log.durationMs === null ? "—" : `${log.durationMs} мс`}
                    </dd>
                  </div>
                  <div>
                    <dt>Ожидание очереди</dt>
                    <dd>{log.queueWaitMs === null ? "—" : `${log.queueWaitMs} мс`}</dd>
                  </div>
                  <div>
                    <dt>Профиль</dt>
                    <dd>{log.profileId ?? "—"}</dd>
                  </div>
                </dl>
                <button type="button" className="btn-secondary" aria-expanded={logDetailsOpen === log.id} onClick={() => void toggleLogDetails(log.id)}>
                  {logDetailsBusy === log.id ? "Загружаем детали…" : logDetailsOpen === log.id ? "Скрыть детали" : "Показать промпт и ответ"}
                </button>
                {logDetailsOpen === log.id && logDetails[log.id] && <>
                  {logDetails[log.id].prompt && <details className="ai-log-details"><summary>Отправленный промпт</summary><pre>{logDetails[log.id].prompt}</pre></details>}
                  {logDetails[log.id].response && <details className="ai-log-details"><summary>Ответ Gemini</summary><pre>{logDetails[log.id].response}</pre></details>}
                </>}
                {log.errorCode !== "AI_OK" && log.message !== log.errorCode && (
                  <details className="ai-log-details">
                    <summary>Техническая информация</summary>
                    <code>{log.message}</code>
                  </details>
                )}
              </article>
            ))}
          </div>
        )}
      </>
    );
  };

  return (
    <div
      className={`card ai-settings-card ${showSettings ? "ai-settings-card--settings" : "ai-settings-card--logs"}`}
    >
      <h3 className="card-title">
        <Bot size={20} /> {showSettings ? "Настройки ИИ" : "Логи ИИ"}
      </h3>
      <p className="card-note">
        {showSettings
          ? "Провайдер — Google Gemini. Выберите нужный профиль ниже, чтобы открыть его подробности и изменить инструкцию."
          : "Здесь отображаются активные задачи и запросы AI-операций. Для диагностики доступны отправленный промпт и ответ Gemini; API-ключи и данные изображений не сохраняются."}
      </p>
      <div className="settings-divider">
        <label className="setting-toggle-title" htmlFor="ai-rate-limit">
          Запросов к Gemini в минуту: {requestsPerMinute}
        </label>
        <input
          id="ai-rate-limit"
          type="range"
          min="1"
          max="60"
          step="1"
          value={requestsPerMinute}
          onChange={(event) => setRequestsPerMinute(Number(event.target.value))}
        />
        <p className="card-note">
          Ограничение действует для всех операций ИИ. Если Gemini часто отвечает
          429, уменьшите значение.
        </p>
        <label className="setting-toggle-title" htmlFor="ai-api-key">
          API-ключ Gemini
        </label>
        <input
          id="ai-api-key"
          className="text-input"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder={
            settings?.hasApiKey
              ? "Ключ сохранён — введите новый для замены"
              : "Введите API-ключ"
          }
        />
        <div className="ai-key-status">
          <ShieldCheck size={16} />{" "}
          {settings?.hasApiKey ? "Ключ сохранён на сервере" : "Ключ не задан"}
        </div>

        <AIProfileEditor
          id={PICTURE_PROFILE}
          title="Профиль: описание картинок"
          promptLabel="Промпт для описания картинок"
          showSeverity={false}
          value={profiles[PICTURE_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(PICTURE_PROFILE, patch)}
          onReset={() =>
            void resetPrompt(PICTURE_PROFILE, "описание картинок")
          }
        />
        <AIProfileEditor
          id={PICTURE_FORMAT_PROFILE}
          title="Профиль: обработка голосового ответа"
          promptLabel="Промпт обработки голосового ответа"
          showSeverity={false}
          value={profiles[PICTURE_FORMAT_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(PICTURE_FORMAT_PROFILE, patch)}
          onReset={() =>
            void resetPrompt(PICTURE_FORMAT_PROFILE, "обработка голосового ответа")
          }
        />
        <AIProfileEditor
          id={CHECK_PROFILE}
          title="Профиль: проверка ответа пользователя"
          promptLabel="Промпт проверки ответа"
          showSeverity
          value={profiles[CHECK_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(CHECK_PROFILE, patch)}
          onReset={() => void resetPrompt(CHECK_PROFILE, "проверка ответа")}
        />
        <AIProfileEditor
          id={WORD_FILL_PROFILE}
          title="Профиль: заполнение слов"
          promptLabel="Промпт заполнения слов"
          showSeverity={false}
          value={profiles[WORD_FILL_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(WORD_FILL_PROFILE, patch)}
          onReset={() => void resetPrompt(WORD_FILL_PROFILE, "заполнение слов")}
        />
        <AIProfileEditor
          id={CATEGORY_PROFILE}
          title="Профиль: перераспределение категорий"
          promptLabel="Промпт перераспределения категорий"
          showSeverity={false}
          value={profiles[CATEGORY_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(CATEGORY_PROFILE, patch)}
          onReset={() =>
            void resetPrompt(CATEGORY_PROFILE, "перераспределение категорий")
          }
        />
        <AIProfileEditor
          id={REQUIRED_CASE_PROFILE}
          title="Профиль: определение падежей глаголов"
          promptLabel="Промпт определения падежей"
          showSeverity={false}
          value={profiles[REQUIRED_CASE_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(REQUIRED_CASE_PROFILE, patch)}
          onReset={() =>
            void resetPrompt(REQUIRED_CASE_PROFILE, "определение падежей")
          }
        />
        <AIProfileEditor
          id={WORD_CHECK_PROFILE}
          title="Профиль: полная проверка слов"
          promptLabel="Промпт полной проверки слова"
          showSeverity={false}
          value={profiles[WORD_CHECK_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(WORD_CHECK_PROFILE, patch)}
          onReset={() =>
            void resetPrompt(WORD_CHECK_PROFILE, "полная проверка слова")
          }
        />
        <AIProfileEditor
          id={LISTENING_TEXT_PROFILE}
          title="Профиль: текст для аудирования"
          promptLabel="Промпт генерации текста"
          showSeverity={false}
          value={profiles[LISTENING_TEXT_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(LISTENING_TEXT_PROFILE, patch)}
          onReset={() => void resetPrompt(LISTENING_TEXT_PROFILE, "текст для аудирования")}
        />
        <AIProfileEditor
          id={LISTENING_QUESTIONS_PROFILE}
          title="Профиль: вопросы к аудированию"
          promptLabel="Промпт генерации вопросов"
          showSeverity={false}
          value={profiles[LISTENING_QUESTIONS_PROFILE]}
          models={models}
          busy={busy}
          onChange={(patch) => setProfile(LISTENING_QUESTIONS_PROFILE, patch)}
          onReset={() => void resetPrompt(LISTENING_QUESTIONS_PROFILE, "вопросы к аудированию")}
        />

        <div className="backup-actions">
          <button
            type="button"
            className="btn-primary"
            disabled={busy || (!apiKey && !settings?.hasApiKey)}
            onClick={() => void save()}
          >
            <Save size={15} /> Сохранить
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void check()}
          >
            <CheckCircle size={15} /> Проверить настройки
          </button>
        </div>

        {!showSettings && (
          <div
            className="ai-log-subtabs"
            role="tablist"
            aria-label="Разделы логов ИИ"
          >
            <button
              id="ai-log-tab-active"
              type="button"
              className={`ai-log-subtab ${effectiveLogSubtab === "active" ? "is-active" : ""}`}
              role="tab"
              data-tab="active"
              tabIndex={effectiveLogSubtab === "active" ? 0 : -1}
              aria-selected={effectiveLogSubtab === "active"}
              onKeyDown={handleLogTabKeyDown}
              onClick={() => activateLogTab("active")}
            >
              Текущие / Ожидание{" "}
              <span>
                {visibleQueueItems.filter(
                  (item) =>
                    item.status === "running" || item.status === "queued",
                ).length +
                  bulkJobs.filter(
                    (job) =>
                      job.status === "running" || job.status === "queued",
                  ).length}
              </span>
            </button>
            <button
              id="ai-log-tab-completed"
              type="button"
              className={`ai-log-subtab ${effectiveLogSubtab === "completed" ? "is-active" : ""}`}
              role="tab"
              data-tab="completed"
              tabIndex={effectiveLogSubtab === "completed" ? 0 : -1}
              aria-selected={effectiveLogSubtab === "completed"}
              onKeyDown={handleLogTabKeyDown}
              onClick={() => activateLogTab("completed")}
            >
              Выполненные <span>{logCounts.completed}</span>
            </button>
            <button
              id="ai-log-tab-errors"
              type="button"
              className={`ai-log-subtab ${effectiveLogSubtab === "errors" ? "is-active" : ""}`}
              role="tab"
              data-tab="errors"
              tabIndex={effectiveLogSubtab === "errors" ? 0 : -1}
              aria-selected={effectiveLogSubtab === "errors"}
              onKeyDown={handleLogTabKeyDown}
              onClick={() => activateLogTab("errors")}
            >
              Ошибки{" "}
              <span>
                {logCounts.errors +
                  failedQueueItems.length +
                  failedBulkJobs.length}
              </span>
            </button>
          </div>
        )}

        {!showSettings &&
          (["active", "completed", "errors"] as const).map((subtab) => (
            <section
              key={subtab}
              id={`ai-logs-panel-${subtab}`}
              className={`ai-logs-content${subtab === "active" ? "" : " ai-error-log"}`}
              role="tabpanel"
              aria-labelledby={`ai-log-tab-${subtab}`}
              hidden={effectiveLogSubtab !== subtab}
              tabIndex={subtab === "active" ? 0 : undefined}
            >
              {subtab === "active" ? (
                <section
                  className="ai-error-log"
                  aria-labelledby="ai-queue-title"
                >
                  <h3 id="ai-queue-title" className="card-title">
                    <Bot size={18} /> Очередь ИИ
                  </h3>
                  <p className="card-note">
                    Выполняется: {queue?.active ?? 0} · ожидает:{" "}
                    {queue?.waiting ?? 0} · параллельно:{" "}
                    {queue?.concurrency ?? "—"}
                  </p>
                  {bulkJobs.some(
                    (job) =>
                      job.status === "running" || job.status === "queued",
                  ) && (
                    <div className="ai-queue-list">
                      {bulkJobs
                        .filter(
                          (job) =>
                            job.status === "running" || job.status === "queued",
                        )
                        .map((job) => (
                          <div
                            key={job.id}
                            className={`ai-queue-item ai-queue-item--${job.status}`}
                          >
                            <div className="ai-queue-item-main">
                              <strong>{AI_OPERATION_LABELS[job.operation ?? ""] ?? "Массовая задача слов"}</strong>
                              <span className="ai-status">
                                {job.status === "running"
                                  ? "выполняется"
                                  : "ожидает"}
                              </span>
                              <small>
                                Обработано: {job.completed} из {job.total}
                              </small>
                              {taskTiming(job.status, job.createdAt, job.startedAt)}
                              <code className="ai-queue-id" title={job.id}>
                                ID: {job.id.slice(0, 8)}
                              </code>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                  {!visibleQueueItems.some(
                    (item) =>
                      item.status === "running" || item.status === "queued",
                  ) &&
                  !bulkJobs.some(
                    (job) =>
                      job.status === "running" || job.status === "queued",
                  ) ? (
                    <div className="muted-note">
                      Нет текущих или ожидающих задач.
                    </div>
                  ) : (
                    <div className="ai-queue-list">
                      {visibleQueueItems
                        .filter(
                          (item) =>
                            item.status === "running" ||
                            item.status === "queued",
                        )
                        .map((item) => (
                          <div
                            key={item.id}
                            className={`ai-queue-item ai-queue-item--${item.status}`}
                          >
                            <div className="ai-queue-item-main">
                              <strong>
                                {AI_OPERATION_LABELS[item.operation] ??
                                  item.operation}
                              </strong>
                              <span className="ai-status">
                                {AI_QUEUE_STATUS_LABELS[item.status] ??
                                  item.status}
                              </span>
                              <small>
                                {item.model ??
                                  (item.operation === "models"
                                    ? "служебный запрос"
                                    : "модель не указана")}
                              </small>
                              {taskTiming(item.status, item.createdAt, item.startedAt)}
                              <code className="ai-queue-id" title={item.id}>
                                ID: {item.id.slice(0, 8)}
                              </code>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              ) : (
                renderLogsPanel(subtab)
              )}
            </section>
          ))}
      </div>
    </div>
  );
}
