import { usePersistentState } from '../hooks/usePersistentState';
import { markSyncSettingsChanged } from '../utils/srsSync';
import { updateAccountCategorySync } from '../utils/trainerSettingsStore';

export function CategorySyncToggle({ source }: { source: 'words' | 'verbs' | 'articles' }) {
  const [enabled] = usePersistentState('categories_sync', false, (raw) => raw === true);

  return (
    <label className="setting-toggle setting-toggle--center">
      <input
        type="checkbox"
        name="syncCategories"
        checked={enabled}
        onChange={(event) => {
          updateAccountCategorySync(source, event.target.checked);
          markSyncSettingsChanged();
        }}
      />
      <span>Синхронизировать категории между тренажёрами слов, глаголов и артиклей</span>
    </label>
  );
}
