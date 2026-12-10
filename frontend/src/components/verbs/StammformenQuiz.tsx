import React from 'react';
import { Volume2 } from 'lucide-react';
import { LeitnerBadge } from '../srs/LeitnerBadge';
import { UmlautBar } from '../UmlautBar';
import { EmptySubmitHint, FeedbackSlot } from '../FeedbackBox';
import { speakGerman } from '../../utils/audio';
import { useUISettings } from '../../hooks/useUISettings';
import { insertAtSelection } from '../../utils/textInsertion';
import { useCorrectAnswerAdvance } from '../../hooks/useCorrectAnswerAdvance';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import type { Word, SRSRecord, Feedback } from '../../types';

interface StammformenQuizProps {
  verb: Word;
  srsItem?: SRSRecord;
  useSRS?: boolean;
  praeteritumInput: string;
  partizip2Input: string;
  hilfsverbInput: string;
  feedback: Feedback | null;
  emptySubmitHint: boolean;
  onPraeteritumChange: (val: string) => void;
  onPartizip2Change: (val: string) => void;
  onHilfsverbChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onNext: () => void;
}

export const StammformenQuiz: React.FC<StammformenQuizProps> = ({
  verb,
  srsItem,
  useSRS = true,
  praeteritumInput,
  partizip2Input,
  hilfsverbInput,
  feedback,
  emptySubmitHint,
  onPraeteritumChange,
  onPartizip2Change,
  onHilfsverbChange,
  onSubmit,
  onNext,
}) => {
  const [settings] = useUISettings();
  const [activeField, setActiveField] = React.useState<'praeteritum' | 'partizip2'>('praeteritum');
  const praeteritumRef = React.useRef<HTMLInputElement>(null);
  const partizip2Ref = React.useRef<HTMLInputElement>(null);
  const currentBox = srsItem ? srsItem.box : 1;
  useEnterToContinue(feedback !== null && !feedback.isCorrect, onNext);
  useCorrectAnswerAdvance(feedback?.isCorrect === true, onNext);

  const handleInsert = (char: string) => {
    const input = activeField === 'partizip2' ? partizip2Ref.current : praeteritumRef.current;
    const value = activeField === 'partizip2' ? partizip2Input : praeteritumInput;
    const { value: nextValue, caret } = insertAtSelection(value, input?.selectionStart ?? null, input?.selectionEnd ?? null, char);
    if (activeField === 'partizip2') onPartizip2Change(nextValue);
    else onPraeteritumChange(nextValue);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="question-card">
      <div className="question-header">
        <div className="question-prompt-label">3 Основные формы глагола</div>
        <LeitnerBadge box={currentBox} useSRS={useSRS} />
      </div>

      <div className="question-title-row">
        <h2 className="question-text" lang="de">{verb.de}</h2>
        <button type="button" className="icon-btn" onClick={() => speakGerman(verb.de)} title="Озвучить" aria-label="Озвучить">
          <Volume2 size={18} />
        </button>
      </div>

      {feedback && !feedback.isCorrect && <FeedbackSlot feedback={feedback} />}
      {!feedback && <form onSubmit={onSubmit} className="question-form question-form--wide">
        <div className="quiz-grid-3 quiz-fields">
          <input
            ref={praeteritumRef}
            id="praeteritum-answer"
            name="praeteritum"
            type="text"
            className="text-input"
            placeholder="Präteritum (ging)"
            value={praeteritumInput}
            onFocus={() => setActiveField('praeteritum')}
            onChange={(e) => onPraeteritumChange(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={settings.autoFocus}
            aria-label="Форма Präteritum"
          />
          <input
            ref={partizip2Ref}
            id="partizip2-answer"
            name="partizip2"
            type="text"
            className="text-input"
            placeholder="Partizip II (gegangen)"
            value={partizip2Input}
            onFocus={() => setActiveField('partizip2')}
            onChange={(e) => onPartizip2Change(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Форма Partizip II"
          />
          <select
            className="text-input"
            value={hilfsverbInput}
            onChange={(e) => onHilfsverbChange(e.target.value)}
            aria-label="Вспомогательный глагол"
          >
            <option value="haben">haben</option>
            <option value="sein">sein</option>
          </select>
        </div>

        <button key="check" type="submit" className="btn-primary btn-block">
          Проверить
        </button>
      </form>
      }

      <EmptySubmitHint show={!feedback && emptySubmitHint} />
      {feedback?.isCorrect && <FeedbackSlot feedback={feedback} />}
      {feedback && !feedback.isCorrect && (
        <button type="button" className="btn-primary btn-block" onClick={onNext}>Дальше (Enter)</button>
      )}
      {!feedback && <UmlautBar onInsert={handleInsert} />}
    </div>
  );
};
