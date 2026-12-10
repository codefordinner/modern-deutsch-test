import React, { useRef } from 'react';
import { Volume2 } from 'lucide-react';
import { UmlautBar } from '../UmlautBar';
import { EmptySubmitHint, FeedbackSlot } from '../FeedbackBox';
import { speakGerman } from '../../utils/audio';
import { useUISettings } from '../../hooks/useUISettings';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import { useCorrectAnswerAdvance } from '../../hooks/useCorrectAnswerAdvance';
import type { Feedback } from '../../types';

interface NumbersQuizCardProps {
  currentNumber: number;
  expectedGerman: string;
  isGermanToDigits: boolean;
  userInput: string;
  feedback: Feedback | null;
  emptySubmitHint: boolean;
  onInputChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onNext: () => void;
  onInsertChar: (char: string, input: HTMLInputElement | null) => void;
}

export const NumbersQuizCard: React.FC<NumbersQuizCardProps> = ({
  currentNumber,
  expectedGerman,
  isGermanToDigits,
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

  return (
    <div className="question-card">
      <div className="question-prompt-label">
        {isGermanToDigits ? 'Напишите число цифрами' : 'Напишите число прописью по-немецки'}
      </div>

      <div className="question-title-row">
        <h2 className="question-text" lang={isGermanToDigits ? 'de' : 'de-DE'}>
          {isGermanToDigits ? expectedGerman : currentNumber.toLocaleString('de-DE')}
        </h2>
        {(isGermanToDigits || feedback !== null) && <button
          type="button"
          className="icon-btn quiz-audio-btn"
          onClick={() => speakGerman(expectedGerman)}
          title="Озвучить"
          aria-label="Озвучить"
        >
          <Volume2 size={18} />
        </button>}
      </div>

      {feedback && !feedback.isCorrect && <FeedbackSlot feedback={feedback} />}
      {!feedback && <form onSubmit={onSubmit} className="question-form">
        <div className="input-group">
          <input
            ref={inputRef}
            id="numbers-answer"
            name="answer"
            type="text"
            inputMode={isGermanToDigits ? 'numeric' : 'text'}
            // Constant on purpose: changing the hint on a focused field makes iOS rebuild the keyboard and re-scroll the page.
            enterKeyHint="done"
            className="text-input"
            placeholder={isGermanToDigits ? 'Например: 42' : 'Например: zweiundvierzig'}
            value={userInput}
            onChange={(e) => onInputChange(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={settings.autoFocus}
            aria-label="Ваш ответ"
          />
          <button key="check" type="submit" className="btn-primary">
            Проверить
          </button>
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
