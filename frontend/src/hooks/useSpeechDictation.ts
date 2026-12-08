import { useCallback, useEffect, useRef, useState } from 'react';
import { addDictationPunctuation, getSpeechRecognition } from '../utils/dictation';
import { reportError } from '../utils/toast';

export function useSpeechDictation(options: { onText: (text: string) => void; getCurrentText: () => string; onStopAudio: () => void }) {
  const { onText, getCurrentText, onStopAudio } = options;
  const [state, setState] = useState<'idle' | 'listening'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const sessionRef = useRef(0);
  const endedRef = useRef<Promise<void> | null>(null);
  const baseRef = useRef('');
  const onTextRef = useRef(onText);
  const getCurrentTextRef = useRef(getCurrentText);
  const stopAudioRef = useRef(onStopAudio);

  useEffect(() => { onTextRef.current = onText; }, [onText]);
  useEffect(() => { getCurrentTextRef.current = getCurrentText; }, [getCurrentText]);
  useEffect(() => { stopAudioRef.current = onStopAudio; }, [onStopAudio]);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    recognitionRef.current?.stop();
    stopAudioRef.current();
    setState('idle');
  }, []);

  const start = useCallback(async () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      const message = 'В этом браузере голосовой ввод недоступен. Введите описание текстом или откройте тренажёр в браузере с поддержкой распознавания речи.';
      setErrorMessage(message);
      reportError(new Error('Распознавание речи не поддерживается'), message);
      return false;
    }
    setErrorMessage(null);
    const session = ++sessionRef.current;
    const previous = recognitionRef.current;
    if (previous) {
      previous.stop();
      if (endedRef.current) await Promise.race([endedRef.current, new Promise<void>((resolve) => window.setTimeout(resolve, 1500))]);
      if (session !== sessionRef.current) return false;
      if (recognitionRef.current === previous) recognitionRef.current = null;
    }
    const recognition = new Recognition();
    recognition.lang = 'de-DE';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;
    let resolveEnded!: () => void;
    const ended = new Promise<void>((resolve) => { resolveEnded = resolve; });
    endedRef.current = ended;
    baseRef.current = getCurrentTextRef.current().trim();
    setState('listening');
    recognition.onresult = (event) => {
      if (session !== sessionRef.current) return;
      let finalText = '';
      let interimText = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]?.[0];
        if (!result) continue;
        if (result.isFinal) finalText += `${finalText ? ' ' : ''}${result.transcript.trim()}`;
        else interimText += `${interimText ? ' ' : ''}${result.transcript.trim()}`;
      }
      const raw = `${finalText} ${interimText}`.trim();
      const base = baseRef.current;
      const spoken = addDictationPunctuation(raw, !base || /[.!?]\s*$/.test(base));
      const separator = base && spoken && /^[,.;:!?]/u.test(spoken) ? '' : base ? ' ' : '';
      onTextRef.current(spoken ? `${base}${separator}${spoken}` : base);
    };
    recognition.onerror = (event) => {
      if (session !== sessionRef.current) return;
      let message: string | null = null;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') message = 'Нет доступа к микрофону. Разрешите доступ в настройках браузера или Telegram и попробуйте снова.';
      else if (event.error === 'audio-capture') message = 'Не удалось включить микрофон. Проверьте разрешение на его использование.';
      else if (event.error === 'no-speech') message = 'Речь не распознана. Нажмите «Продолжить диктовку» и попробуйте ещё раз.';
      else if (event.error) message = 'Голосовой ввод прервался. Можно продолжить диктовку или ввести текст вручную.';
      if (message) {
        setErrorMessage(message);
        reportError(new Error(event.error ?? 'speech-recognition-error'), message);
      }
      stopAudioRef.current();
      setState('idle');
    };
    recognition.onend = () => {
      resolveEnded();
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        if (endedRef.current === ended) endedRef.current = null;
      }
      if (session === sessionRef.current) setState('idle');
    };
    recognition.onstart = () => { if (session === sessionRef.current) setState('listening'); };
    try { recognition.start(); return true; }
    catch (error) {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      stopAudioRef.current();
      setState('idle');
      reportError(error, 'Не удалось запустить диктовку. Проверьте доступ к микрофону.');
      return false;
    }
  }, []);

  useEffect(() => () => {
    sessionRef.current += 1;
    recognitionRef.current?.stop();
    stopAudioRef.current();
  }, []);

  return { state, errorMessage, start, stop };
}
