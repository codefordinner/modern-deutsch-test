import React from 'react';
import { Volume2 } from 'lucide-react';
import { LeitnerBadge } from '../srs/LeitnerBadge';
import { FeedbackSlot } from '../FeedbackBox';
import { speakGerman } from '../../utils/audio';
import { useUISettings } from '../../hooks/useUISettings';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import type { Feedback, SRSRecord, Word } from '../../types';
import type { SharedVerbCaseModel, SharedVerbComplement } from '@sprachfunke/shared';

const options = [['nominativ', 'Nominativ'], ['akkusativ', 'Akkusativ'], ['dativ', 'Dativ'], ['genitiv', 'Genitiv']] as const;

interface RequiredCaseQuizProps {
  verb: Word;
  model?: SharedVerbCaseModel;
  complement?: SharedVerbComplement;
  srsItem?: SRSRecord;
  useSRS: boolean;
  value: string;
  feedback: Feedback | null;
  onSelect: (value: string) => void;
  onNext: () => void;
}

export const RequiredCaseQuiz: React.FC<RequiredCaseQuizProps> = ({ verb, model, complement, srsItem, useSRS, value, feedback, onSelect, onNext }) => {
  const [settings] = useUISettings();

  useEnterToContinue(feedback !== null, onNext);

  return (
    <div className="question-card">
      <div className="question-header"><div className="question-prompt-label">Управление глагола</div><LeitnerBadge box={srsItem?.box ?? 1} useSRS={useSRS} /></div>
       <div className="question-title-row"><h2 className="question-text" lang="de">{verb.de}</h2><button type="button" className="icon-btn" onClick={() => speakGerman(verb.de)} title="Озвучить" aria-label="Озвучить"><Volume2 size={18} /></button></div>
       <div className="question-subtext">{model && complement ? <>Конструкция: <span lang="de">{model.construction}</span><br /><span lang="de">{(() => {
         const index = model.exampleDe.indexOf(complement.target);
         return index < 0 ? model.exampleDe : <>{model.exampleDe.slice(0, index)}<mark lang="de">{complement.target}</mark>{model.exampleDe.slice(index + complement.target.length)}</>;
       })()}</span> — {model.exampleRu}<br />Выберите падеж для выделенного дополнения{complement.preposition ? ` с предлогом ${complement.preposition}` : ''}.</> : 'Старая запись: выберите сохранённый падеж. Заполните модель и пример в словаре для новых карточек.'}</div>
      <div className="case-answers">
        <div className="case-grid" role="group" aria-label="Выберите падеж">
          {options.map(([key, label]) => {
            const state = !feedback ? '' : key === (complement?.grammaticalCase ?? verb.requiredCase) ? 'is-correct' : value === key ? 'is-wrong' : 'is-dim';
            return (
              <button
                key={key}
                type="button"
                className={`case-btn ${state}`}
                disabled={feedback !== null}
                aria-pressed={value === key}
                onClick={() => onSelect(key)}
              >
                <span className="case-btn-label">{label}</span>
              </button>
            );
          })}
        </div>
        {feedback && <button type="button" className="btn-primary" onClick={onNext} autoFocus={settings.autoFocus}>Дальше (Enter)</button>}
      </div>
      <FeedbackSlot feedback={feedback} />
    </div>
  );
};
