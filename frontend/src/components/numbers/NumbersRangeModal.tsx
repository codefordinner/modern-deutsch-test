import React, { useState } from 'react';
import { Modal } from '../Modal';
import { ModeSwitch } from '../ModeSwitch';
import { getNumberRangePreset, NUMBER_RANGE_PRESETS, type NumberRangePresetId } from '../../utils/numberRanges';
import type { NumberRangeSettings } from '../../types';

interface NumbersRangeModalProps {
  settings: NumberRangeSettings;
  onClose: () => void;
  onSave: (s: NumberRangeSettings) => void;
}

export const NumbersRangeModal: React.FC<NumbersRangeModalProps> = ({ settings, onClose, onSave }) => {
  const [selectedId, setSelectedId] = useState<NumberRangePresetId>(getNumberRangePreset(settings).id);

  const save = () => {
    const preset = NUMBER_RANGE_PRESETS.find(({ id }) => id === selectedId) ?? NUMBER_RANGE_PRESETS[0];
    onSave({ min: preset.min, max: preset.max });
    onClose();
  };

  return (
    <Modal title="Режим чисел" size="sm" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <p>Выберите, числа какого диапазона тренировать.</p>
        <ModeSwitch
          ariaLabel="Диапазон чисел"
          value={selectedId}
          onChange={setSelectedId}
          options={NUMBER_RANGE_PRESETS.map(({ id, label }) => ({ value: id, label }))}
        />
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
        <button type="button" className="btn-primary" onClick={save}>Выбрать</button>
      </div>
    </Modal>
  );
};
