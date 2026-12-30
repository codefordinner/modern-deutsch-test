import React from 'react';
import { Volume2 } from 'lucide-react';
import { LeitnerBadge } from '../srs/LeitnerBadge';
import { FeedbackBox } from '../FeedbackBox';
import { useUISettings } from '../../hooks/useUISettings';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import { speakGerman } from '../../utils/audio';
import type { Feedback, Word, SRSRecord } from '../../types';

interface MultipleChoiceQuizProps {
  verb: Word;
  srsItem?: SRSRecord;
  useSRS?: boolean;
  options: string[];
  selectedOption: string | null;
  feedback: Feedback | null;
  onSelectOption: (opt: string) => void;
  onNext: () => void;
}

export const MultipleChoiceQuiz: React.FC<MultipleChoiceQuizProps> = ({
  verb,
  srsItem,
  useSRS = true,
  options,
  selectedOption,
  feedback,
  onSelectOption,
  onNext,
}) => {
  const [settings] = useUISettings();
  useEnterToContinue(feedback !== null, onNext);
  const currentBox = srsItem ? srsItem.box : 1;

  return (
    <div className="question-card">
      <div className="question-header">
        <div className="question-prompt-label">Partizip II тест</div>
        <LeitnerBadge box={currentBox} useSRS={useSRS} />
      </div>

      <div className="question-title-row">
        <h2 className="question-text" lang="de">{verb.de}</h2>
        <button type="button" className="icon-btn" onClick={() => speakGerman(verb.de)} title="Озвучить" aria-label="Озвучить">
          <Volume2 size={18} />
        </button>
      </div>

      <div className="mc-grid">
        {options.map((opt) => {
          const isCorrectOption = opt === verb.partizip2?.trim();
          const isSelected = opt === selectedOption;
          const state = !feedback ? '' : isCorrectOption ? ' is-correct' : isSelected ? ' is-wrong' : ' is-dim';
          return (
            <button
              key={opt}
              type="button"
              className={`btn-secondary mc-option${state}`}
              disabled={feedback !== null}
              aria-pressed={isSelected}
              onClick={() => onSelectOption(opt)}
            >
              <span lang="de">{opt}</span>
              {feedback && isCorrectOption && <span className="mc-option-label">{isSelected ? 'Ваш ответ · правильно' : 'Правильно'}</span>}
              {feedback && isSelected && !feedback.isCorrect && <span className="mc-option-label">Ваш ответ · ошибка</span>}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div className="mc-result">
          <FeedbackBox feedback={feedback} />
          <button type="button" className="btn-primary" onClick={onNext} autoFocus={settings.autoFocus}>
            Дальше (Enter)
          </button>
        </div>
      )}
    </div>
  );
};
