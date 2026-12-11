import React, { useMemo } from 'react';
import { Modal } from '../Modal';
import { ModeSwitch } from '../ModeSwitch';
import { SRSSettingsSection } from '../srs/SRSSettingsSection';
import { buildVerbCards } from '../../utils/verbCards';
import type { PraesensSubMode, VerbQuizMode } from '../../hooks/useVerbsQuizEngine';
import type { Word, SRSRecord } from '../../types';

type VerbModeOption = VerbQuizMode | `praesens_${PraesensSubMode}`;

interface VerbsSettingsModalProps {
  verbs: Word[];
  mode: VerbQuizMode;
  praesensSubMode: PraesensSubMode;
  srsState: Record<string, SRSRecord>;
  useSRS: boolean;
  onClose: () => void;
  onModeChange: (mode: VerbQuizMode) => void;
  onSubModeChange: (mode: PraesensSubMode) => void;
  onToggleUseSRS: (value: boolean) => void;
  onResetSRS: () => void;
}

export const VerbsSettingsModal: React.FC<VerbsSettingsModalProps> = ({
  verbs,
  mode,
  praesensSubMode,
  srsState,
  useSRS,
  onClose,
  onModeChange,
  onSubModeChange,
  onToggleUseSRS,
  onResetSRS,
}) => {
  const keys = useMemo(() => buildVerbCards(verbs).map((card) => card.key), [verbs]);
  const selectedMode: VerbModeOption = mode === 'praesens' ? `praesens_${praesensSubMode}` : mode;
  const handleModeChange = (nextMode: VerbModeOption) => {
    if (nextMode.startsWith('praesens_')) {
      onModeChange('praesens');
      onSubModeChange(nextMode.slice('praesens_'.length) as PraesensSubMode);
      return;
    }
    onModeChange(nextMode as VerbQuizMode);
  };

  return (
    <Modal title="Настройки тренировки глаголов" size="md" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <div className="settings-stack">
          <div className="settings-group-title">Режим тренировки</div>
          <ModeSwitch<VerbModeOption>
            ariaLabel="Режим тренировки"
            value={selectedMode}
            onChange={handleModeChange}
            options={[
              { value: 'stammformen', label: '3 Формы (Stammformen)', short: '3 Формы' },
              { value: 'praesens_praesens', label: 'Спряжение' },
              { value: 'praesens_form_to_infinitive', label: 'Форма → инфинитив' },
              { value: 'praesens_both', label: 'Смешанно' },
              { value: 'multiple_choice', label: 'Тест (4 варианта)', short: 'Тест (4 варианта)' },
              { value: 'required_case', label: 'Управление (падеж)', short: 'Падеж' },
            ]}
          />
          {selectedMode === 'praesens_form_to_infinitive' && (
            <div className="muted-note">
              Показывается форма Präsens, Präteritum или Partizip II — в зависимости от заполненных данных.
            </div>
          )}
        </div>
        <SRSSettingsSection
          description="Каждая доступная форма и режим глагола отслеживаются отдельной карточкой. Правильный ответ поднимает карточку не более чем на один ящик в день, ошибка возвращает её в первый."
          keys={keys}
          srsState={srsState}
          useSRS={useSRS}
          emptyMessage="Пока нет карточек: заполните формы глаголов в панели управления."
          resetConfirmText="Сбросить весь прогресс SRS для глаголов?"
          onToggleUseSRS={onToggleUseSRS}
          onResetSRS={onResetSRS}
        />
      </div>
      <div className="modal-footer">
        <button type="button" className="btn-primary" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  );
};
