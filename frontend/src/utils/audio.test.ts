import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSpeechAudio: vi.fn(),
  getUISettings: vi.fn(() => ({ audioVolume: 0.6 })),
  reportError: vi.fn(),
}));

vi.mock('../api/audio', () => ({ getSpeechAudio: mocks.getSpeechAudio }));
vi.mock('./uiSettings', () => ({ getUISettings: mocks.getUISettings }));
vi.mock('./toast', () => ({ reportError: mocks.reportError }));

import { joinGermanSpeechParts, speakGerman } from './audio';

class FakeAudio {
  static instances: FakeAudio[] = [];
  src = '';
  volume = 1;
  muted = false;
  error: MediaError | null = null;
  play = vi.fn().mockResolvedValue(undefined);
  pause = vi.fn();
  addEventListener = vi.fn();
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor() {
    FakeAudio.instances.push(this);
  }
}

describe('German audio helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    FakeAudio.instances = [];
    mocks.getSpeechAudio.mockReset();
    mocks.reportError.mockReset();
    mocks.getUISettings.mockReset();
    mocks.getUISettings.mockReturnValue({ audioVolume: 0.6 });
  });

  it('joins only non-empty German forms', () => {
    expect(joinGermanSpeechParts(['gehen', '', null, '  gegangen  '])).toBe('gehen, gegangen');
  });

  it('creates the audio element before awaiting the audio request', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('Audio', FakeAudio);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    mocks.getSpeechAudio.mockImplementation(async () => {
      expect(FakeAudio.instances).toHaveLength(1);
      return new Blob(['audio']);
    });

    await speakGerman('gehen');

    expect(FakeAudio.instances[0].src).toBe('blob:test');
    expect(FakeAudio.instances[0].play).toHaveBeenCalledTimes(2);
    expect(FakeAudio.instances[0].volume).toBe(0.6);
    expect(FakeAudio.instances[0].muted).toBe(false);
  });

  it('reports playback failures to the toast layer', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('Audio', FakeAudio);
    const failure = new Error('audio request failed');
    mocks.getSpeechAudio.mockRejectedValue(failure);

    await speakGerman('gehen');

    expect(mocks.reportError).toHaveBeenCalledWith(failure, 'Не удалось воспроизвести озвучку.');
  });
});
