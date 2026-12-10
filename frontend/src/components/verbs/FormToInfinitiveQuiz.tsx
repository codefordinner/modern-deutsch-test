import React, { useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { LeitnerBadge } from '../srs/LeitnerBadge';
import { UmlautBar } from '../UmlautBar';
import { EmptySubmitHint, FeedbackSlot } from '../FeedbackBox';
import { speakGerman } from '../../utils/audio';
import { useUISettings } from '../../hooks/useUISettings';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import { useCorrectAnswerAdvance } from '../../hooks/useCorrectAnswerAdvance';
import type { SRSRecord, Feedback } from '../../types';

interface FormToInfinitiveQuizProps {
  srsItem?: SRSRecord;
  formText: string;
  /** Präsens cards: the pronoun shown with the form ("ihr geht"), so er/sie/es and ihr are not the same question. */
  pronoun?: string;
  useSRS?: boolean;
  userInput: string;
  feedback: Feedback | null;
  emptySubmitHint: boolean;
  onInputChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onNext: () => void;
  onInsertChar: (char: string, input: HTMLInputElement | null) => void;
}

export const FormToInfinitiveQuiz: React.FC<FormToInfinitiveQuizProps> = ({
  srsItem,
  formText,
  pronoun,
  useSRS = true,
  userInput,
  feedback,
  emptySubmitHint,
  onInputChange,
  onSubmit,
  onNext,
  onInsertChar,
}) => {
  const [settings] = useUISettings();
  const inputRef = useRef<HTMLInputElement>(null);
  useEnterToContinue(feedback !== null && !feedback.isCorrect, onNext);
  useCorrectAnswerAdvance(feedback?.isCorrect === true, onNext);
  const currentBox = srsItem ? srsItem.box : 1;

  return (
    <div className="question-card">
      <div className="question-header">
        <div className="question-prompt-label">Форма → Инфинитив</div>
        <LeitnerBadge box={currentBox} useSRS={useSRS} />
      </div>

      <div className="question-title-row">
        <h2 className="question-text" lang="de">{pronoun ? `${pronoun} ${formText}` : formText}</h2>
        <button type="button" className="icon-btn" onClick={() => speakGerman(formText)} title="Озвучить" aria-label="Озвучить">
          <Volume2 size={18} />
        </button>
      </div>

      <div className="question-subtext">Напишите глагол в инфинитиве (начальной форме)</div>

      {feedback && !feedback.isCorrect && <FeedbackSlot feedback={feedback} />}
      {!feedback && <form onSubmit={onSubmit} className="question-form">
        <div className="input-group">
          <input
            ref={inputRef}
            id="infinitive-answer"
            name="answer"
            type="text"
            className="text-input"
            placeholder="gehen, sein, machen..."
            value={userInput}
            onChange={(e) => onInputChange(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={settings.autoFocus}
            aria-label="Глагол в инфинитиве"
          />
          <button key="check" type="submit" className="btn-primary">Проверить</button>
        </div>
      </form>}

      <EmptySubmitHint show={!feedback && emptySubmitHint} />
      {feedback?.isCorrect && <FeedbackSlot feedback={feedback} />}
      {feedback && !feedback.isCorrect && (
        <button type="button" className="btn-primary" onClick={onNext}>Дальше (Enter)</button>
      )}
      {!feedback && <UmlautBar onInsert={(char) => onInsertChar(char, inputRef.current)} />}
    </div>
  );
};
