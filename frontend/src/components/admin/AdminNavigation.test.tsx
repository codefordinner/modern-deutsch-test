import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminNavigation, type AdminGroupDefinition } from "./AdminNavigation";
import { shouldHandleAdminLinkClick } from "./adminLinkClick";

const groups: AdminGroupDefinition[] = [
  {
    value: "dictionary",
    label: "Словарь",
    tabs: [
      { value: "words", label: "Слова", icon: null },
      { value: "categories", label: "Категории", icon: null },
    ],
  },
  {
    value: "ai",
    label: "ИИ",
    tabs: [
      { value: "ai-settings", label: "Настройки", icon: null },
      { value: "ai-logs", label: "Логи ИИ", icon: null },
    ],
  },
];

describe("AdminNavigation", () => {
  it("leaves modified clicks to the browser and handles ordinary clicks locally", () => {
    const click = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
    expect(shouldHandleAdminLinkClick(click)).toBe(true);
    expect(shouldHandleAdminLinkClick({ ...click, ctrlKey: true })).toBe(false);
    expect(shouldHandleAdminLinkClick({ ...click, metaKey: true })).toBe(false);
    expect(shouldHandleAdminLinkClick({ ...click, shiftKey: true })).toBe(false);
    expect(shouldHandleAdminLinkClick({ ...click, altKey: true })).toBe(false);
    expect(shouldHandleAdminLinkClick({ ...click, button: 1 })).toBe(false);
  });

  it("shows all groups and direct links with the current section marked", () => {
    const markup = renderToStaticMarkup(
      <AdminNavigation groups={groups} tab="categories" activeAITasks={3} onTabChange={() => {}} />,
    );

    expect(markup).toContain('aria-label="Разделы админки"');
    expect(markup).toContain("Раздел: Категории");
    expect(markup).toContain('href="#/admin"');
    expect(markup).toContain('href="#/admin?tab=categories" aria-current="page"');
    expect(markup).toContain('href="#/admin?tab=ai-logs"');
    expect(markup).toContain("Активных задач: 3");
    expect(markup).toContain("Словарь");
    expect(markup).toContain("ИИ");
  });
});
