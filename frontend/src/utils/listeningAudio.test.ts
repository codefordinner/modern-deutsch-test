import { describe, expect, it } from 'vitest';
import { joinListeningAudio } from './listeningAudio';

function wav(samples: number[], rate = 8000, extra = false): Blob {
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
  return new Blob([buffer], { type: 'audio/wav' });
}

describe('joinListeningAudio', () => {
  it('joins audio in order, ignoring unrelated WAV chunks', async () => {
    const result = await joinListeningAudio([wav([1, 2], 8000, true), wav([3])]);
    const view = new DataView(await result.arrayBuffer());
    expect(result.type).toBe('audio/wav');
    expect(view.byteLength).toBe(50);
    expect(view.getUint32(40, true)).toBe(6);
    expect([44, 46, 48].map((offset) => view.getInt16(offset, true))).toEqual([1, 2, 3]);
  });

  it('rejects mismatched sample rates and broken files', async () => {
    await expect(joinListeningAudio([wav([1]), wav([2], 16000)])).rejects.toThrow('Incompatible');
    await expect(joinListeningAudio([new Blob(['not a wav'])])).rejects.toThrow('Invalid');
  });
});
