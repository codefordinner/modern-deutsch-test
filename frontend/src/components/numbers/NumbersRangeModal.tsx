import React, { useState } from 'react';
import { Modal } from '../Modal';
import { getNumberRangePresets, NUMBER_RANGE_PRESETS, type NumberRangePresetId } from '../../utils/numberRanges';
import type { NumberRangeSettings } from '../../types';

interface NumbersRangeModalProps {
  settings: NumberRangeSettings;
  onClose: () => void;
  onSave: (s: NumberRangeSettings) => void;
}

export const NumbersRangeModal: React.FC<NumbersRangeModalProps> = ({ settings, onClose, onSave }) => {
  const [selectedIds, setSelectedIds] = useState<NumberRangePresetId[]>(
    () => getNumberRangePresets(settings).map(({ id }) => id)
  );

  const save = () => {
    onSave({ presetIds: selectedIds });
    onClose();
  };

  const toggle = (id: NumberRangePresetId, checked: boolean) => {
    setSelectedIds((current) => {
      if (checked) return current.includes(id) ? current : [...current, id];
      if (current.length === 1) return current;
      return current.filter((selectedId) => selectedId !== id);
    });
  };

  return (
    <Modal title="Режим чисел" size="sm" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <p>Выберите один или несколько диапазонов чисел.</p>
        <fieldset className="modal-checkbox-group">
          <legend className="sr-only">Диапазоны чисел</legend>
          {NUMBER_RANGE_PRESETS.map(({ id, label }) => (
            <label key={id} className="modal-checkbox-option">
              <input
                type="checkbox"
                checked={selectedIds.includes(id)}
                disabled={selectedIds.length === 1 && selectedIds.includes(id)}
                onChange={(event) => toggle(id, event.target.checked)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
        <button type="button" className="btn-primary" onClick={save}>Выбрать</button>
      </div>
    </Modal>
  );
};
