import { joinPcmWav } from '@sprachfunke/shared';
import { getListeningAudio } from '../api/listening';

/** Download in parallel, keeping playback order independent of response order. */
export async function loadListeningRecording(id: string, count: number, signal: AbortSignal): Promise<Blob> {
  const recordings = new Array<Uint8Array>(count);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, count) }, async () => {
    while (next < count) {
      signal.throwIfAborted();
      const index = next++;
      const blob = await getListeningAudio(id, index, signal);
      recordings[index] = new Uint8Array(await blob.arrayBuffer());
    }
  }));
  signal.throwIfAborted();
  return new Blob([joinPcmWav(recordings)], { type: 'audio/wav' });
}
