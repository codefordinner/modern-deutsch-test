import { prisma } from '../db';

export const AUDIO_SETTINGS_KEY = 'audioSettings';
export const AUDIO_KINDS = ['word', 'sentence', 'passage'] as const;
export type AudioKind = (typeof AUDIO_KINDS)[number];
export const isAudioKind = (value: unknown): value is AudioKind =>
  typeof value === 'string' && (AUDIO_KINDS as readonly string[]).includes(value);
export const DEFAULT_AUDIO_VOICE = process.env.PIPER_VOICE || 'de_DE-thorsten-medium';

// The Piper container must have the selected model available. Keep this list
// deliberately small and explicit instead of accepting arbitrary user input.
export const AUDIO_VOICES = ['de_DE-thorsten-medium', 'de_DE-thorsten-high'] as const;
export type AudioVoice = (typeof AUDIO_VOICES)[number];

export interface AudioSettings {
  voice: AudioVoice;
  /** Piper: duration multiplier. Lower is faster, higher is slower. */
  lengthScale: number;
  /** Piper: phoneme noise / prosody variation. */
  noiseScale: number;
  /** Piper: noise used for phoneme duration variation. */
  noiseWScale: number;
  /** Silence inserted between sentences, in seconds. */
  sentenceSilence: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  voice: isAudioVoice(DEFAULT_AUDIO_VOICE) ? DEFAULT_AUDIO_VOICE : 'de_DE-thorsten-medium',
  lengthScale: 1,
  noiseScale: 0.667,
  noiseWScale: 0.8,
  sentenceSilence: 0,
};

const settingsCache = new Map<AudioKind, { settings: AudioSettings; isDefault: boolean }>();

const numberInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function sanitizeAudioSettings(value: unknown): AudioSettings | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!isAudioVoice(raw.voice) || !numberInRange(raw.lengthScale, 0.1, 3) ||
      !numberInRange(raw.noiseScale, 0, 2) || !numberInRange(raw.noiseWScale, 0, 2) ||
      !numberInRange(raw.sentenceSilence, 0, 10)) return null;
  return {
    voice: raw.voice,
    lengthScale: raw.lengthScale,
    noiseScale: raw.noiseScale,
    noiseWScale: raw.noiseWScale,
    sentenceSilence: raw.sentenceSilence,
  };
}

export function isAudioVoice(value: unknown): value is AudioVoice {
  return typeof value === 'string' && (AUDIO_VOICES as readonly string[]).includes(value);
}

const settingsKey = (kind: AudioKind) => `${AUDIO_SETTINGS_KEY}:${kind}`;

export async function readAudioSettings(kind: AudioKind = 'word'): Promise<{ settings: AudioSettings; isDefault: boolean }> {
  const cached = settingsCache.get(kind);
  if (cached) return cached;
  const current = await prisma.setting.findUnique({ where: { key: settingsKey(kind) } });
  const row = current ?? await prisma.setting.findUnique({ where: { key: AUDIO_SETTINGS_KEY } });
  const legacyRow = row ? null : await prisma.setting.findUnique({ where: { key: 'audioVoice' } });
  if (row || legacyRow) {
    const stored = row ?? legacyRow!;
    try {
      const parsed = sanitizeAudioSettings(JSON.parse(stored.value));
      if (parsed) {
        const result = { settings: parsed, isDefault: JSON.stringify(parsed) === JSON.stringify(DEFAULT_AUDIO_SETTINGS) };
        settingsCache.set(kind, result);
        return result;
      }
      // Migrate the previous format, which stored only the model name as a string.
      if (isAudioVoice(stored.value)) {
        const result = { settings: { ...DEFAULT_AUDIO_SETTINGS, voice: stored.value }, isDefault: false };
        settingsCache.set(kind, result);
        return result;
      }
    } catch { /* use defaults */ }
  }
  const result = { settings: DEFAULT_AUDIO_SETTINGS, isDefault: true };
  settingsCache.set(kind, result);
  return result;
}

export async function writeAudioSettings(settings: AudioSettings, kind: AudioKind = 'word'): Promise<void> {
  // Preserve the other profiles when the first edit replaces a legacy shared profile.
  const profiles = await Promise.all(AUDIO_KINDS.map(async (target) =>
    target === kind ? settings : (await readAudioSettings(target)).settings
  ));
  await prisma.$transaction([
    ...AUDIO_KINDS.map((target, index) => prisma.setting.upsert({
      where: { key: settingsKey(target) },
      create: { key: settingsKey(target), value: JSON.stringify(profiles[index]) },
      update: { value: JSON.stringify(profiles[index]) },
    })),
    prisma.setting.deleteMany({ where: { key: { in: [AUDIO_SETTINGS_KEY, 'audioVoice'] } } }),
  ]);
  settingsCache.clear();
}

export async function resetAudioSettings(kind: AudioKind = 'word'): Promise<void> {
  await writeAudioSettings(DEFAULT_AUDIO_SETTINGS, kind);
}
