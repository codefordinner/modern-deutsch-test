import React, { useMemo } from 'react';
import { Modal } from '../Modal';
import { ModeSwitch } from '../ModeSwitch';
import { SRSSettingsSection } from '../srs/SRSSettingsSection';
import { buildVerbCards } from '../../utils/verbCards';
import type { PraesensSubMode, VerbQuizMode } from '../../hooks/useVerbsQuizEngine';
import type { Word, SRSRecord } from '../../types';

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

  return (
    <Modal title="Настройки тренировки глаголов" size="md" onClose={onClose}>
      <div className="modal-body modal-body--stack">
        <div className="settings-stack">
          <div className="settings-group-title">Режим тренировки</div>
          <ModeSwitch<VerbQuizMode>
            ariaLabel="Режим тренировки"
            value={mode}
            onChange={onModeChange}
            options={[
              { value: 'stammformen', label: '3 Формы (Stammformen)', short: '3 Формы' },
              { value: 'praesens', label: 'Спряжение / Форма → Инфинитив', short: 'Спряжение / Форма → Инф.' },
              { value: 'multiple_choice', label: 'Тест (4 варианта)', short: 'Тест (4 варианта)' },
              { value: 'required_case', label: 'Управление (падеж)', short: 'Падеж' },
            ]}
          />
          {mode === 'praesens' && (
            <div className="settings-stack">
              <div className="settings-group-title">Направление в режиме Präsens</div>
              <ModeSwitch<PraesensSubMode>
                ariaLabel="Направление в режиме Präsens"
                value={praesensSubMode}
                onChange={onSubModeChange}
                options={[
                  { value: 'both', label: 'Вперемешку' },
                  { value: 'praesens', label: 'Только Спряжение', short: 'Только спряжение' },
                  { value: 'form_to_infinitive', label: 'Только Форма → Инфинитив', short: 'Только форма → инфинитив' },
                ]}
              />
              {praesensSubMode !== 'praesens' && (
                <div className="muted-note">
                  «Форма → Инфинитив» показывает форму Präsens, Präteritum или Partizip II — в зависимости от заполненных данных.
                </div>
              )}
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
