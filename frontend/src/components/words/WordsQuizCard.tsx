import React, { useRef, useState } from 'react';
import { Lightbulb, Volume2 } from 'lucide-react';
import { UmlautBar } from '../UmlautBar';
import { EmptySubmitHint, FeedbackSlot } from '../FeedbackBox';
import { ArticleText, ArticleWord } from '../ArticleText';
import { speakGerman } from '../../utils/audio';
import { useUISettings } from '../../hooks/useUISettings';
import { useEnterToContinue } from '../../hooks/useEnterToContinue';
import { formatCategories } from '../../utils/wordCategories';
import type { WordHint } from '../../utils/wordHint';
import type { Word, SRSRecord, Feedback } from '../../types';

interface WordsQuizCardProps {
  currentWord: Word;
  direction: 'de_to_ru' | 'ru_to_de';
  formType: 'base' | 'plural' | 'feminine';
  audioMode?: boolean;
  srsItem?: SRSRecord;
  useSRS?: boolean;
  userInput: string;
  feedback: Feedback | null;
  emptySubmitHint: boolean;
  hint: WordHint;
  onHint: () => void;
  onInputChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onNext: () => void;
  onReveal: () => void;
  onInsertChar: (char: string, input: HTMLInputElement | null) => void;
}

export const WordsQuizCard: React.FC<WordsQuizCardProps> = ({
  currentWord,
  direction,
  formType,
  audioMode = false,
  srsItem,
  useSRS = true,
  userInput,
  feedback,
  emptySubmitHint,
  hint,
  onHint,
  onInputChange,
  onSubmit,
  onNext,
  onReveal,
  onInsertChar,
}) => {
  const [settings] = useUISettings();
  const inputRef = useRef<HTMLInputElement>(null);
  const [revealedExampleWordId, setRevealedExampleWordId] = useState<string | null>(null);
  const [answerRevealed, setAnswerRevealed] = useState(false);
  useEnterToContinue(feedback !== null || answerRevealed, onNext);
  const boxNum = srsItem?.box || 1;
  const exampleTranslationRevealed = revealedExampleWordId === currentWord.id;

  let promptLabel = audioMode ? 'Прослушайте слово и переведите на русский' : direction === 'de_to_ru' ? 'Переведите на русский' : 'Напишите по-немецки';
  let mainText = audioMode ? 'Нажмите «Прослушать»' : direction === 'de_to_ru' ? currentWord.de : currentWord.ru;
  // The category hint can be switched off in the settings (it may give the answer away).
  const subText = settings.showCategoryHint ? formatCategories(currentWord, '📁') : '';

  if (!audioMode && formType === 'plural') {
    promptLabel = direction === 'de_to_ru' ? 'Переведите форму Plural' : 'Напишите форму множественного числа (Plural)';
    if (direction === 'de_to_ru') {
      mainText = currentWord.plural || currentWord.de;
    } else {
      mainText = `${currentWord.ru} (множ. число)`;
    }
  } else if (!audioMode && formType === 'feminine') {
    promptLabel = direction === 'de_to_ru' ? 'Переведите форму Feminin' : 'Напишите форму женского рода (Feminin)';
    if (direction === 'de_to_ru') {
      mainText = currentWord.feminine || currentWord.de;
    } else {
      mainText = `${currentWord.ru} (жен. род)`;
    }
  }

  const audioTarget = formType === 'plural' ? (currentWord.plural || currentWord.de) : formType === 'feminine' ? (currentWord.feminine || currentWord.de) : currentWord.de;
  const hintExhausted = hint.level >= hint.maxLevel;

  return (
    <div className="question-card">
      <div className="question-header">
        <span className="question-prompt-label">{promptLabel}</span>
        {useSRS ? (
          <span className={`leitner-badge box-${boxNum}`} title="Чем выше ящик, тем реже карточка">Ящик {boxNum}</span>
        ) : (
          <span className="leitner-badge leitner-badge--random">Без SRS</span>
        )}
      </div>

      <div className="question-title-row">
        <h2 className="question-text">{audioMode ? mainText : direction === 'de_to_ru' ? <ArticleText text={mainText} /> : <span lang="de">{mainText}</span>}</h2>
        {!audioMode && (direction === 'de_to_ru' || feedback !== null) && (
            <button type="button" className="icon-btn" onClick={() => speakGerman(audioTarget)} title="Озвучить" aria-label="Озвучить">
            <Volume2 size={18} />
          </button>
        )}
      </div>
      {audioMode && (
        <div className="hint-row">
          <button type="button" className="btn-secondary btn-xs" onClick={() => speakGerman(audioTarget)}>
            <Volume2 size={14} aria-hidden="true" /> Прослушать
          </button>
          <button type="button" className="btn-secondary btn-xs" onClick={() => { setAnswerRevealed(true); onReveal(); }} disabled={answerRevealed || feedback !== null}>
            Показать ответ
          </button>
          {answerRevealed && <span className="hint-text" lang="ru" aria-live="polite">{currentWord.ru}</span>}
        </div>
      )}

      {subText && <div className="question-subtext">{subText}</div>}
      {currentWord.hint && (
        <div className="question-subtext question-subtext--hint">
          💡 {currentWord.hint}
        </div>
      )}

      <form onSubmit={onSubmit} className="question-form">
        <div className="input-group">
          <input
            ref={inputRef}
            id="words-answer"
            name="answer"
            type="text"
            className="text-input"
            placeholder={direction === 'de_to_ru' ? 'Введите перевод...' : formType === 'plural' ? 'die Tische...' : formType === 'feminine' ? 'die Ärztin...' : 'der / die / das...'}
            value={userInput}
            disabled={audioMode && answerRevealed}
            onChange={(e) => onInputChange(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={settings.autoFocus}
            aria-label="Ваш ответ"
          />
          {feedback || (audioMode && answerRevealed) ? (
            <button
              key="next"
              type="button"
              className="btn-primary"
              onClick={onNext}
              onMouseDown={(e) => e.preventDefault()}
              autoFocus={settings.autoFocus && settings.collapseKeyboardAfterAnswer}
            >
              Дальше (Enter)
            </button>
          ) : (
            <button key="check" type="submit" className="btn-primary">Проверить</button>
          )}
        </div>
      </form>

      <EmptySubmitHint show={!feedback && emptySubmitHint} />
      <FeedbackSlot feedback={feedback} />
      {feedback && settings.showWordExample && (currentWord.exampleDe || currentWord.exampleRu) && (
        <div className="word-example" aria-label="Пример употребления">
          {currentWord.exampleDe && (
            <div className="word-example-german">
              {settings.showWordExampleTranslation || !currentWord.exampleRu ? (
                <span lang="de">{currentWord.exampleDe}</span>
              ) : (
                <button
                  type="button"
                  className="word-example-trigger"
                  lang="de"
                  aria-expanded={exampleTranslationRevealed}
                  onClick={() => setRevealedExampleWordId(exampleTranslationRevealed ? null : currentWord.id)}
                >
                  {currentWord.exampleDe}
                </button>
              )}
              <button type="button" className="icon-btn" onClick={() => speakGerman(currentWord.exampleDe!, 'sentence')} title="Озвучить пример" aria-label="Озвучить пример">
                <Volume2 size={16} />
              </button>
            </div>
          )}
          {currentWord.exampleRu && (settings.showWordExampleTranslation || exampleTranslationRevealed) && (
            <div className="word-example-translation">{currentWord.exampleRu}</div>
          )}
        </div>
      )}

      {!feedback && (
        <>
          <div className="hint-row">
            <button
              type="button"
              className="btn-secondary btn-xs hint-btn"
              disabled={hintExhausted}
              // Keep focus (and the on-screen keyboard) in the answer field when the button is tapped.
              onMouseDown={(e) => e.preventDefault()}
              onClick={onHint}
              title={hint.level === 0 ? 'Показать артикль, дальше — по букве' : 'Показать ещё одну букву'}
            >
              <Lightbulb size={14} aria-hidden="true" /> Подсказка
            </button>
            {hint.level > 0 && (
              <span className="hint-text" aria-live="polite">
                {hint.article && (
                  <>
                    <ArticleWord article={hint.article} />{' '}
                  </>
                )}
                {hint.masked}
              </span>
            )}
          </div>
          <UmlautBar onInsert={(char) => onInsertChar(char, inputRef.current)} />
        </>
      )}
    </div>
  );
};
