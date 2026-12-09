import { getSpeechAudio } from '../api/audio';
import { getUISettings } from './uiSettings';
import { reportError } from './toast';

let currentAudio: HTMLAudioElement | null = null;
let currentObjectUrl: string | null = null;
let requestId = 0;

export function joinGermanSpeechParts(parts: readonly (string | null | undefined)[]): string {
  return parts.map((part) => part?.trim()).filter((part): part is string => Boolean(part)).join(', ');
}

export async function speakGerman(text: string, kind: 'word' | 'sentence' = 'word'): Promise<void> {
  const cleanText = text.replace(new RegExp('[()[\\]/]', 'g'), ' ').normalize('NFC').trim();
  if (!cleanText || typeof window === 'undefined') return;
  const id = ++requestId;
  currentAudio?.pause();
  if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
  currentObjectUrl = null;
  let audio: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let reportPlaybackError: ((error: unknown) => void) | null = null;

  const releaseObjectUrl = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    if (currentObjectUrl === objectUrl) currentObjectUrl = null;
    objectUrl = null;
  };

  try {
    // Create the media element synchronously within the click's user activation.
    const element = new Audio();
    audio = element;
    currentAudio = element;
    element.volume = getUISettings().audioVolume;
    let errorReported = false;
    const showPlaybackError = (error: unknown) => {
      if (errorReported || id !== requestId) return;
      errorReported = true;
      reportError(error, 'Не удалось воспроизвести озвучку.');
    };
    reportPlaybackError = showPlaybackError;
    element.addEventListener('ended', () => {
      releaseObjectUrl();
      if (currentAudio === element) currentAudio = null;
    }, { once: true });
    element.addEventListener('error', () => {
      releaseObjectUrl();
      showPlaybackError(element.error ?? new Error('Audio playback failed'));
    }, { once: true });

    // The server keeps the durable cache. Avoid a second, unbounded browser
    // cache so clearing/regenerating audio in the admin panel takes effect on
    // the next click in an already-open tab too.
    const blob = await getSpeechAudio(cleanText, kind);
    if (id !== requestId) return;
    objectUrl = URL.createObjectURL(blob);
    currentObjectUrl = objectUrl;
    element.src = objectUrl;
    await element.play();
  } catch (error) {
    if (audio && currentAudio === audio) {
      audio.pause();
      currentAudio = null;
    }
    releaseObjectUrl();
    if (id === requestId) {
      if (reportPlaybackError) reportPlaybackError(error);
      else reportError(error, 'Не удалось воспроизвести озвучку.');
    }
  }
}
