import { ModeSwitch } from "../ModeSwitch";
import type { SharedAdminTab } from "@sprachfunke/shared";
import type { ReactNode } from "react";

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
  activeGroup: AdminGroupDefinition;
  activeAITasks: number;
  onTabChange: (tab: AdminTab) => void;
}

export function AdminNavigation({
  groups,
  tab,
  activeGroup,
  activeAITasks,
  onTabChange,
}: AdminNavigationProps) {
  return (
    <div className="admin-toolbar">
      <div className="admin-navigation">
        <ModeSwitch<AdminGroup>
          ariaLabel="Группа разделов админки"
          value={activeGroup.value}
          onChange={(group) => {
            const nextGroup = groups.find((item) => item.value === group);
            if (nextGroup) onTabChange(nextGroup.tabs[0].value);
          }}
          options={groups.map(({ value, label }) => ({ value, label }))}
        />
        <ModeSwitch<AdminTab>
          ariaLabel={`Раздел админки: ${activeGroup.label}`}
          value={tab}
          onChange={onTabChange}
          options={activeGroup.tabs.map((item) =>
            item.value === "ai-logs"
              ? { ...item, badge: activeAITasks }
              : item,
          )}
        />
      </div>
    </div>
  );
}
