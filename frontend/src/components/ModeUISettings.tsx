import { BookOpen, Focus, Keyboard, Languages, Palette, SunMoon, Tag, Type, Volume2 } from 'lucide-react';
import { useUISettings } from '../hooks/useUISettings';

export function ModeUISettings() {
  const [settings, updateSettings] = useUISettings();

  return (
    <section className="settings-card mode-ui-settings">
      <header className="mode-ui-settings-heading">
        <h3>Удобство и отображение</h3>
        <span className="settings-local-badge">Только на этом устройстве</span>
      </header>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.highlightArticles} onChange={(event) => updateSettings({ highlightArticles: event.target.checked })} />
        <span><span className="setting-toggle-title"><Palette size={15} /> Подсвечивать артикли</span><span className="setting-toggle-desc">der — синий, die — красный, das — зелёный.</span></span>
      </label>
      <button type="button" className="btn-secondary" onClick={() => window.dispatchEvent(new Event('app-theme-toggle'))}>
        <SunMoon size={15} aria-hidden="true" /> Переключить тему оформления
      </button>
      <div className="settings-control">
        <label className="setting-toggle-title" htmlFor="mode-audio-volume"><Volume2 size={15} /> Громкость озвучки: {Math.round(settings.audioVolume * 100)}%</label>
        <input id="mode-audio-volume" type="range" min={0} max={1} step={0.05} value={settings.audioVolume} onChange={(event) => updateSettings({ audioVolume: Number(event.target.value) })} />
      </div>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.showCategoryHint} onChange={(event) => updateSettings({ showCategoryHint: event.target.checked })} />
        <span><span className="setting-toggle-title"><Tag size={15} /> Показывать категорию слова</span><span className="setting-toggle-desc">В тренажёрах «Слова» и «Артикли».</span></span>
      </label>
      <label className="setting-toggle">
        <input
          type="checkbox"
          checked={settings.showWordExample}
          onChange={(event) => updateSettings({
            showWordExample: event.target.checked,
            ...(!event.target.checked ? { showWordExampleTranslation: false } : {}),
          })}
        />
        <span><span className="setting-toggle-title"><BookOpen size={15} /> Показывать пример слова</span><span className="setting-toggle-desc">В тренажёре «Слова», после ответа.</span></span>
      </label>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.showWordExampleTranslation} disabled={!settings.showWordExample} onChange={(event) => updateSettings({ showWordExampleTranslation: event.target.checked })} />
        <span><span className="setting-toggle-title"><Languages size={15} /> Показывать перевод примера</span><span className="setting-toggle-desc">{settings.showWordExample ? 'Если выключено, перевод появится по нажатию на пример.' : 'Сначала включите показ примера слова.'}</span></span>
      </label>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.showUmlautBar} onChange={(event) => updateSettings({ showUmlautBar: event.target.checked })} />
        <span><span className="setting-toggle-title"><Type size={15} /> Панель умлаутов (ä ö ü ß)</span><span className="setting-toggle-desc">Удобно, если на клавиатуре телефона нет немецких букв.</span></span>
      </label>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.acceptUmlautSubstitutes} onChange={(event) => updateSettings({ acceptUmlautSubstitutes: event.target.checked })} />
        <span><span className="setting-toggle-title"><Languages size={15} /> Принимать ae / oe / ue / ss</span><span className="setting-toggle-desc">Считать эти сочетания заменой ä / ö / ü / ß.</span></span>
      </label>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.autoFocus} onChange={(event) => updateSettings({ autoFocus: event.target.checked })} />
        <span><span className="setting-toggle-title"><Focus size={15} /> Фокусировать новую карточку</span><span className="setting-toggle-desc">Отключите, если фокус мешает работе со скринридером.</span></span>
      </label>
      <label className="setting-toggle">
        <input type="checkbox" checked={settings.collapseKeyboardAfterAnswer} onChange={(event) => updateSettings({ collapseKeyboardAfterAnswer: event.target.checked })} />
        <span><span className="setting-toggle-title"><Keyboard size={15} /> Сворачивать клавиатуру после ответа</span></span>
      </label>
    </section>
  );
}
