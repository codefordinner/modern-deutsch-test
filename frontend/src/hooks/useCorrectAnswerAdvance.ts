import { useEffect, useRef } from 'react';

const CORRECT_ANSWER_DELAY_MS = 700;

export function useCorrectAnswerAdvance(isCorrect: boolean, onAdvance: () => void): void {
  const onAdvanceRef = useRef(onAdvance);

  useEffect(() => {
    onAdvanceRef.current = onAdvance;
  }, [onAdvance]);

  useEffect(() => {
    if (!isCorrect) return undefined;

    const timer = window.setTimeout(() => onAdvanceRef.current(), CORRECT_ANSWER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isCorrect]);
}
