import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sliders } from 'lucide-react';
import { NumbersQuizCard } from './numbers/NumbersQuizCard';
import { NumbersRangeModal } from './numbers/NumbersRangeModal';
import { ModeSwitch } from './ModeSwitch';
import { ToolbarButton } from './ToolbarButton';
import { oneOf, usePersistentState } from '../hooks/usePersistentState';
import { germanNumberVariants, randomNumberInRange } from '../utils/numbers-generator';
import { pickClosestAnswer } from '../utils/answerDiff';
import { answersMatch, cleanText, currentMatchOptions, parseTypedInteger } from '../utils/answerMatch';
import type { NumberRangeSettings, Feedback } from '../types';
import { insertAtSelection } from '../utils/textInsertion';

interface NumbersTrainerProps {
  onAnswer: (isCorrect: boolean) => void;
}

type DirectionMode = 'de_to_num' | 'num_to_de' | 'mixed';
const sanitizeDirection = oneOf<DirectionMode>(['de_to_num', 'num_to_de', 'mixed'], 'num_to_de');

const DEFAULT_RANGE: NumberRangeSettings = { min: 0, max: 100 };

function sanitizeRange(raw: unknown): NumberRangeSettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const min = Number(r.min);
  const max = Number(r.max);
  // numberToGerman handles 0 … 999 999 999; anything else in storage is junk.
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max <= min || max > 999999999) return DEFAULT_RANGE;
  return { min, max };
}

// Spaces never matter in a German number word: "zwei und vierzig" is as good as "zweiundvierzig".
const withoutSpaces = (text: string) => cleanText(text).replace(/ /g, '');

export const NumbersTrainer: React.FC<NumbersTrainerProps> = ({ onAnswer }) => {
  const [directionMode, setDirectionMode] = usePersistentState<DirectionMode>(
    'numbers_direction',
    'num_to_de',
    sanitizeDirection
  );
  const [settings, setSettings] = usePersistentState<NumberRangeSettings>('numbers_range', DEFAULT_RANGE, sanitizeRange);
  const [activeDirection, setActiveDirection] = useState<'de_to_num' | 'num_to_de'>(() =>
    directionMode === 'mixed' ? (Math.random() > 0.5 ? 'num_to_de' : 'de_to_num') : directionMode
  );
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentNum, setCurrentNum] = useState<number>(() => randomNumberInRange(settings.min, settings.max));
  const currentNumRef = useRef(currentNum);
  const isInitialQuestionEffect = useRef(true);
  const [userInput, setUserInput] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [emptySubmitCount, setEmptySubmitCount] = useState(0);
  const insertChar = (char: string, input: HTMLInputElement | null) => {
    const { value, caret } = insertAtSelection(userInput, input?.selectionStart ?? null, input?.selectionEnd ?? null, char);
    setUserInput(value);
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(caret, caret); });
  };

  const nextQuestion = useCallback(() => {
    const { min, max } = settings;
    const num = randomNumberInRange(min, max, currentNumRef.current);
    currentNumRef.current = num;
    setCurrentNum(num);
    setUserInput('');
    setFeedback(null);
    setEmptySubmitCount(0);

    if (directionMode === 'mixed') {
      setActiveDirection(Math.random() > 0.5 ? 'num_to_de' : 'de_to_num');
    } else {
      setActiveDirection(directionMode);
    }
  }, [settings, directionMode]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (isInitialQuestionEffect.current) {
        isInitialQuestionEffect.current = false;
        return;
      }
      nextQuestion();
    });
    return () => { active = false; };
  }, [nextQuestion]);

  // All accepted spellings; the first is the canonical one (shown as the question and as "Правильно").
  const variants = germanNumberVariants(currentNum);
  const german = variants[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (feedback) { nextQuestion(); return; }
    if (!cleanText(userInput) && emptySubmitCount === 0) {
      setEmptySubmitCount(1);
      return;
    }
    setEmptySubmitCount(0);

    const isCorrect =
      activeDirection === 'num_to_de'
        ? answersMatch(withoutSpaces(userInput), variants.map(withoutSpaces), currentMatchOptions())
        : parseTypedInteger(userInput) === currentNum;

    // For a wrong answer, diff against the accepted spelling the input is closest to ("hundert" vs "einhundert").
    const expectedAnswer =
      activeDirection === 'num_to_de' ? pickClosestAnswer(userInput, variants, { ignoreSpaces: true }) : String(currentNum);
    setFeedback({
      isCorrect,
      message: `Правильно: ${german}`,
      // Spaces are never an error here ("zwei und vierzig" is accepted), so they're ignored in the diff too.
      checks: [{ user: cleanText(userInput), expected: expectedAnswer, isCorrect, ignoreSpaces: true }],
    });
    onAnswer(isCorrect);
  };

  return (
    <div>
      <div className="trainer-toolbar">
        <ModeSwitch<DirectionMode>
          ariaLabel="Направление"
          value={directionMode}
          onChange={setDirectionMode}
          options={[
            { value: 'num_to_de', label: 'Цифры → Немецкий', short: 'Цифры → Нем.' },
            { value: 'de_to_num', label: 'Немецкий → Цифры', short: 'Нем. → Цифры' },
            { value: 'mixed', label: 'Случайно (Оба)', short: 'Случайно' },
          ]}
        />
        <ToolbarButton
          icon={<Sliders size={15} />}
          label={`Диапазон: ${settings.min} – ${settings.max}`}
          compactLabel={`${settings.min}–${settings.max}`}
          onClick={() => setIsModalOpen(true)}
        />
      </div>

      <NumbersQuizCard
        currentNumber={currentNum}
        expectedGerman={german}
        isGermanToDigits={activeDirection === 'de_to_num'}
        userInput={userInput}
        feedback={feedback}
        emptySubmitHint={emptySubmitCount > 0}
        onInputChange={(value) => { setUserInput(value); setEmptySubmitCount(0); }}
        onSubmit={handleSubmit}
        onNext={nextQuestion}
        onInsertChar={insertChar}
      />

      {isModalOpen && (
        <NumbersRangeModal settings={settings} onClose={() => setIsModalOpen(false)} onSave={setSettings} />
      )}
    </div>
  );
};
