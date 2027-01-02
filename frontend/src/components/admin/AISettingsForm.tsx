import { CheckCircle, Save, ShieldCheck } from 'lucide-react';
import type { AIModel, AISettingsResponse } from '../../api/settings';
import { AIProfileEditor, type AIProfileEditorValue } from './AIProfileEditor';
import { AI_PROFILES } from './aiProfiles';

interface AISettingsFormProps {
  settings: AISettingsResponse | null;
  models: AIModel[];
  profiles: Record<string, AIProfileEditorValue>;
  busy: boolean;
  requestsPerMinute: number;
  apiKey: string;
  onRateChange: (value: number) => void;
  onApiKeyChange: (value: string) => void;
  onProfileChange: (id: string, patch: Partial<AIProfileEditorValue>) => void;
  onResetPrompt: (id: string, label: string) => void;
  onSave: () => void;
  onCheck: () => void;
}

export function AISettingsForm({
  settings, models, profiles, busy, requestsPerMinute, apiKey,
  onRateChange, onApiKeyChange, onProfileChange, onResetPrompt, onSave, onCheck,
}: AISettingsFormProps) {
  return (
    <div className="settings-divider">
      <label className="setting-toggle-title" htmlFor="ai-rate-limit">
        Запросов к Gemini в минуту: {requestsPerMinute}
      </label>
      <input id="ai-rate-limit" type="range" min="1" max="60" step="1"
        value={requestsPerMinute} onChange={(event) => onRateChange(Number(event.target.value))} />
      <p className="card-note">
        Ограничение действует для всех операций ИИ. Если Gemini часто отвечает 429, уменьшите значение.
      </p>
      <label className="setting-toggle-title" htmlFor="ai-api-key">API-ключ Gemini</label>
      <input id="ai-api-key" className="text-input" type="password" autoComplete="new-password"
        value={apiKey} onChange={(event) => onApiKeyChange(event.target.value)}
        placeholder={settings?.hasApiKey ? 'Ключ сохранён — введите новый для замены' : 'Введите API-ключ'} />
      <div className="ai-key-status">
        <ShieldCheck size={16} /> {settings?.hasApiKey ? 'Ключ сохранён на сервере' : 'Ключ не задан'}
      </div>
      {AI_PROFILES.map(({ id, title, promptLabel, resetLabel, ...options }) => (
        <AIProfileEditor key={id} id={id} title={title} promptLabel={promptLabel}
          defaultPrompt={settings?.defaultPrompts[id]}
          showSeverity={'showSeverity' in options && options.showSeverity === true}
          value={profiles[id]} models={models} busy={busy}
          onChange={(patch) => onProfileChange(id, patch)}
          onReset={() => onResetPrompt(id, resetLabel)} />
      ))}
      <div className="backup-actions">
        <button type="button" className="btn-primary" disabled={busy || (!apiKey && !settings?.hasApiKey)}
          onClick={onSave}><Save size={15} /> Сохранить</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onCheck}>
          <CheckCircle size={15} /> Проверить настройки
        </button>
      </div>
    </div>
  );
}
