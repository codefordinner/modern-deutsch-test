import React, { useState } from 'react';
import { Modal } from '../Modal';
import type { NumberRangeSettings } from '../../types';
import { ModeUISettings } from '../ModeUISettings';

interface NumbersRangeModalProps {
  settings: NumberRangeSettings;
  onClose: () => void;
  onChange: (s: NumberRangeSettings) => void;
}

const presets = [
  { label: '0 – 20', min: 0, max: 20 },
  { label: '0 – 100', min: 0, max: 100 },
  { label: '0 – 1,000', min: 0, max: 1000 },
  { label: 'До 1,000,000', min: 0, max: 1000000 },
];

const MAX_RANGE_VALUE = 999_999_999;

export const NumbersRangeModal: React.FC<NumbersRangeModalProps> = ({ settings, onClose, onChange }) => {
  const [min, setMin] = useState(String(settings.min));
  const [max, setMax] = useState(String(settings.max));
  const [showValidation, setShowValidation] = useState(false);
  const minValue = Number(min);
  const maxValue = Number(max);
  const minIsValid = min.trim() !== '' && Number.isInteger(minValue) && minValue >= 0 && minValue <= MAX_RANGE_VALUE;
  const maxIsValid = max.trim() !== ''
    && Number.isInteger(maxValue)
    && maxValue >= 0
    && maxValue <= MAX_RANGE_VALUE
    && minIsValid
    && maxValue > minValue;
  const minError = showValidation && !minIsValid
    ? 'Укажите целое число от 0 до 999 999 999.'
    : '';
  const maxError = showValidation && !maxIsValid
    ? 'Укажите целое число от 0 до 999 999 999, большее минимума.'
    : '';

  const updateRange = (nextMin: string, nextMax: string) => {
    setMin(nextMin);
    setMax(nextMax);
    const parsedMin = Number(nextMin);
    const parsedMax = Number(nextMax);
    const validMin = nextMin.trim() !== ''
      && Number.isInteger(parsedMin)
      && parsedMin >= 0
      && parsedMin <= MAX_RANGE_VALUE;
    const validMax = nextMax.trim() !== ''
      && Number.isInteger(parsedMax)
      && parsedMax >= 0
      && parsedMax <= MAX_RANGE_VALUE
      && validMin
      && parsedMax > parsedMin;

    if (validMin && validMax) {
      onChange({ min: parsedMin, max: parsedMax });
    }
  };

  return (
    <Modal title="Настройки диапазона чисел" size="sm" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <div className="preset-list">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              className="mode-pill mode-pill--sm"
              onClick={() => {
                setShowValidation(false);
                updateRange(String(p.min), String(p.max));
              }}
            >
              {p.max === 1_000_000
                ? `До ${p.max.toLocaleString('ru-RU')}`
                : `${p.min.toLocaleString('ru-RU')} – ${p.max.toLocaleString('ru-RU')}`}
            </button>
          ))}
        </div>

        <div className="form-grid-2">
          <div>
            <label className="field-label" htmlFor="numbers-range-min">Минимум</label>
            <input
              id="numbers-range-min"
              type="number"
              className="text-input w-full"
              value={min}
              onChange={(e) => updateRange(e.target.value, max)}
              onBlur={() => setShowValidation(true)}
              min={0}
              max={MAX_RANGE_VALUE}
              step={1}
              aria-invalid={Boolean(minError)}
              aria-describedby={minError ? 'numbers-range-min-error' : undefined}
            />
            {minError && <p id="numbers-range-min-error" className="field-error">{minError}</p>}
          </div>
          <div>
            <label className="field-label" htmlFor="numbers-range-max">Максимум</label>
            <input
              id="numbers-range-max"
              type="number"
              className="text-input w-full"
              value={max}
              onChange={(e) => updateRange(min, e.target.value)}
              onBlur={() => setShowValidation(true)}
              min={0}
              max={MAX_RANGE_VALUE}
              step={1}
              aria-invalid={Boolean(maxError)}
              aria-describedby={maxError ? 'numbers-range-max-error' : undefined}
            />
            {maxError && <p id="numbers-range-max-error" className="field-error">{maxError}</p>}
          </div>
        </div>
        <ModeUISettings />
      </div>

      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
};
