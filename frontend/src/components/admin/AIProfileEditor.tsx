import { RotateCcw } from "lucide-react";
import type { AIModel } from "../../api/settings";

export interface AIProfileEditorValue {
  model: string;
  prompt: string;
  severity: number;
  batchSize?: number;
}

interface AIProfileEditorProps {
  id: string;
  title: string;
  promptLabel: string;
  showSeverity: boolean;
  value: AIProfileEditorValue;
  defaultPrompt?: string;
  models: AIModel[];
  busy: boolean;
  onChange: (patch: Partial<AIProfileEditorValue>) => void;
  onReset: () => void;
}

const BATCH_SIZE_PROFILES = new Set([
  "categoryRedistribution",
  "requiredCase",
  "wordCheck",
]);

export function AIProfileEditor({
  id,
  title,
  promptLabel,
  showSeverity,
  value,
  defaultPrompt,
  models,
  busy,
  onChange,
  onReset,
}: AIProfileEditorProps) {
  return (
    <details className="ai-profile-block">
      <summary className="ai-profile-summary">
        <span className="ai-profile-title">{title}</span>
        {defaultPrompt !== undefined && value.prompt === defaultPrompt && (
          <span className="ai-profile-default-badge">Промпт по умолчанию</span>
        )}
        <span className="ai-profile-open-hint">Открыть</span>
      </summary>
      <div className="ai-profile-content">
        <label className="setting-toggle-title" htmlFor={`ai-model-${id}`}>
          Модель для этого профиля
        </label>
        <select
          id={`ai-model-${id}`}
          className="text-input"
          value={value.model}
          onChange={(event) => onChange({ model: event.target.value })}
          disabled={!models.length && !value.model}
        >
          <option value="">
            {models.length
              ? "Выберите модель"
              : value.model
                ? "Текущая модель сохранена"
                : "Сначала проверьте ключ"}
          </option>
          {value.model && !models.some((item) => item.name === value.model) && (
            <option value={value.model}>
              {value.model} (сохранённая модель)
            </option>
          )}
          {models.map((item) => (
            <option key={item.name} value={item.name}>
              {item.displayName} ({item.name})
            </option>
          ))}
        </select>
        <div className="ai-prompt-label">
          <label className="setting-toggle-title" htmlFor={`ai-prompt-${id}`}>
            {promptLabel}
          </label>
          <button
            type="button"
            className="btn-secondary ai-reset-prompt"
            disabled={busy}
            onClick={onReset}
          >
            <RotateCcw size={14} /> Сбросить промпт
          </button>
        </div>
        <textarea
          id={`ai-prompt-${id}`}
          className="text-input ai-prompt-input"
          value={value.prompt}
          maxLength={10000}
          rows={9}
          onChange={(event) => onChange({ prompt: event.target.value })}
          placeholder="Инструкция для Gemini"
        />
        {showSeverity && (
          <>
            <label className="setting-toggle-title" htmlFor={`ai-severity-${id}`}>
              Жёсткость проверки: {value.severity} из 5
            </label>
            <input
              id={`ai-severity-${id}`}
              type="range"
              min="1"
              max="5"
              step="1"
              value={value.severity}
              onChange={(event) =>
                onChange({ severity: Number(event.target.value) })
              }
            />
          </>
        )}
        {BATCH_SIZE_PROFILES.has(id) && (
          <>
            <label
              className="setting-toggle-title"
              htmlFor={`ai-batch-size-${id}`}
            >
              Слов за один промпт: {value.batchSize}
            </label>
            <input
              id={`ai-batch-size-${id}`}
              type="range"
              min="10"
              max="75"
              step="5"
              value={value.batchSize ?? 40}
              onChange={(event) =>
                onChange({ batchSize: Number(event.target.value) })
              }
            />
          </>
        )}
      </div>
    </details>
  );
}
