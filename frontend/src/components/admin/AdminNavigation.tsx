import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { SharedAdminTab } from "@sprachfunke/shared";
import { shouldHandleAdminLinkClick } from "./adminLinkClick";

export type AdminGroup = "dictionary" | "content" | "ai" | "system";
export type AdminTab = SharedAdminTab;

export interface AdminGroupDefinition {
  value: AdminGroup;
  label: string;
  tabs: ReadonlyArray<{ value: AdminTab; label: string; icon: ReactNode }>;
}

interface AdminNavigationProps {
  groups: ReadonlyArray<AdminGroupDefinition>;
  tab: AdminTab;
  activeAITasks: number;
  onTabChange: (tab: AdminTab) => void;
}

export function AdminNavigation({
  groups,
  tab,
  activeAITasks,
  onTabChange,
}: AdminNavigationProps) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedTab = groups.flatMap((group) => group.tabs).find((item) => item.value === tab);

  return (
    <nav className={`admin-navigation${isOpen ? " admin-navigation--open" : ""}`} aria-label="Разделы админки">
      <button
        className="admin-navigation-toggle"
        type="button"
        aria-expanded={isOpen}
        aria-controls="admin-navigation-list"
        onClick={() => setIsOpen((open) => !open)}
      >
        <span>Раздел: {selectedTab?.label}</span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div id="admin-navigation-list" className="admin-navigation-list">
        {groups.map((group) => (
          <div className="admin-navigation-group" key={group.value}>
            <div className="admin-navigation-heading">{group.label}</div>
            <ul>
              {group.tabs.map((item) => (
                <li key={item.value}>
                  <a
                    className="admin-navigation-link"
                    href={item.value === "words" ? "#/admin" : `#/admin?tab=${item.value}`}
                    aria-current={tab === item.value ? "page" : undefined}
                    onClick={(event) => {
                      if (!shouldHandleAdminLinkClick(event)) return;
                      event.preventDefault();
                      onTabChange(item.value);
                      setIsOpen(false);
                    }}
                  >
                    <span className="admin-navigation-icon" aria-hidden="true">{item.icon}</span>
                    <span>{item.label}</span>
                    {item.value === "ai-logs" && activeAITasks > 0 && (
                      <span className="admin-navigation-badge" aria-label={`Активных задач: ${activeAITasks}`}>
                        {activeAITasks}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
