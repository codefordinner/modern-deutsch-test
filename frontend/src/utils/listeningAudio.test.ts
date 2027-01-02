import { afterEach, describe, expect, it, vi } from 'vitest';
import { joinPcmWav } from '@sprachfunke/shared';
import { loadListeningRecording } from './listeningAudio';

function wav(samples: number[], rate = 8000, extra = false) {
  const buffer = new ArrayBuffer(44 + samples.length * 2 + (extra ? 12 : 0));
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  write(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  let offset = 36;
  if (extra) {
    write(offset, 'JUNK');
    view.setUint32(offset + 4, 4, true);
    offset += 12;
  }
  write(offset, 'data');
  view.setUint32(offset + 4, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(offset + 8 + index * 2, sample, true));
  return bytes;
}

describe('loadListeningRecording', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('joins out-of-order responses in playback order, ignoring unrelated WAV chunks', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/0')) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return new Response(wav([1, 2], 8000, true));
      }
      return new Response(wav([3]));
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await loadListeningRecording('text', 2, new AbortController().signal);
    const view = new DataView(await result.arrayBuffer());
    expect(result.type).toBe('audio/wav');
    expect(view.byteLength).toBe(50);
    expect(view.getUint32(40, true)).toBe(6);
    expect([44, 46, 48].map((offset) => view.getInt16(offset, true))).toEqual([1, 2, 3]);
  });

  it('passes cancellation to active requests and discards late responses without starting more', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      expect(options.signal).toBe(controller.signal);
      return new Response(wav([1]));
    });
    vi.stubGlobal('fetch', fetchMock);
    const pending = loadListeningRecording('old', 25, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects mismatched sample rates and broken files', () => {
    expect(() => joinPcmWav([wav([1]), wav([2], 16000)])).toThrow('Incompatible');
    expect(() => joinPcmWav([new Uint8Array(1)])).toThrow('Invalid');
  });
});
