import { isIP } from 'node:net';

export const AUDIO_VOICES = ['de_DE-thorsten-medium', 'de_DE-thorsten-high'] as const;
const MAX_INT = 2_147_483_647;

function invalid(name: string, requirement: string): never {
  // Never include raw values or parser errors: even a malformed URL may contain credentials.
  throw new Error(`Ошибка конфигурации ${name}: ${requirement}.`);
}

function integer(name: string, value: string, min: number, max: number): number {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    invalid(name, `нужно целое число от ${min} до ${max}`);
  }
  return parsed;
}

function databaseUrl(value: string): string {
  const [file, query] = value.split('?');
  if (!file.startsWith('file:') || !file.slice(5).trim()) invalid('DATABASE_URL', 'нужен путь SQLite с префиксом file:');
  try {
    if (decodeURIComponent(file).includes('\0')) throw new Error();
  } catch {
    invalid('DATABASE_URL', 'некорректный путь SQLite');
  }
  for (const [key, parameter] of new URLSearchParams(query)) {
    if (key === 'connection_limit' || key === 'socket_timeout' || key === 'pool_timeout') {
      integer(`DATABASE_URL (${key})`, parameter, key === 'connection_limit' ? 1 : 0, MAX_INT);
    }
  }
  return value;
}

function httpUrl(name: string, value: string): URL {
  const url = URL.parse(value);
  if (!url || !/^https?:\/\/[^/]/i.test(value) || url.username || url.password || /[?#\\\s]/.test(value)) {
    invalid(name, 'нужен HTTP(S)-адрес без учётных данных, параметров и фрагмента');
  }
  return url;
}

function timeZone(value?: string): string {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    invalid('STATS_TIMEZONE', 'неизвестный часовой пояс');
  }
}

export function parseConfig(env: NodeJS.ProcessEnv) {
  function optional(name: string) {
    const value = env[name];
    if (value !== undefined && (!value || value.trim() !== value)) {
      invalid(name, 'задайте непустое значение без пробелов по краям или уберите переменную');
    }
    return value;
  }

  function opaque(name: string) {
    const value = env[name];
    // Podman secrets may include a final newline. Do not normalize these bytes:
    // Telegram digests and internal authentication previously used them as-is.
    if (value !== undefined && value.length === 0) invalid(name, 'задайте непустое значение или уберите переменную');
    return value;
  }

  function secret(name: string, required: boolean) {
    const value = opaque(name);
    if ((required || value !== undefined) && Buffer.byteLength(value ?? '') < 32) {
      invalid(name, 'нужен отдельный секрет длиной не менее 32 байт');
    }
    return value;
  }

  function encryptionKey(name: string, required = false) {
    const value = optional(name);
    if ((required || value !== undefined) && !/^[\da-f]{64}$/i.test(value ?? '')) {
      invalid(name, 'нужен ключ из 64 шестнадцатеричных символов');
    }
    return value;
  }

  const host = optional('HOST');
  if (host && !isIP(host) && (host.length > 253 || /^[\d.]+$/.test(host)
    || host.split('.').some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))) {
    invalid('HOST', 'нужен IP-адрес или имя хоста без порта');
  }
  const allowedOrigins = env.ALLOWED_ORIGINS?.trim().split(',').filter(Boolean).map((origin) => {
    const url = httpUrl('ALLOWED_ORIGINS', origin.trim());
    if (url.pathname !== '/') invalid('ALLOWED_ORIGINS', 'укажите адреса без путей');
    return url.origin;
  }) ?? [];
  const username = optional('TELEGRAM_BOT_USERNAME')?.replace(/^@/, '');
  if (username !== undefined && !/^[a-z0-9_]{5,32}$/i.test(username)) {
    invalid('TELEGRAM_BOT_USERNAME', 'имя бота должно содержать 5–32 латинские буквы, цифры или подчёркивания');
  }
  const secure = env.TELEGRAM_COOKIE_SECURE;
  if (secure !== undefined && secure !== 'true' && secure !== 'false') {
    invalid('TELEGRAM_COOKIE_SECURE', 'допустимы true или false');
  }
  const voice = AUDIO_VOICES.find((name) => name === (env.PIPER_VOICE ?? AUDIO_VOICES[0]));
  if (!voice) invalid('PIPER_VOICE', `допустимы ${AUDIO_VOICES.join(', ')}`);
  const backupDir = optional('SQLITE_BACKUP_DIR');
  const globalCap = env.AI_DAILY_GLOBAL_CAP === undefined ? 'AI_DAILY_CHECK_CAP' : 'AI_DAILY_GLOBAL_CAP';

  return {
    production: env.NODE_ENV === 'production',
    host,
    port: env.PORT === undefined ? undefined : integer('PORT', env.PORT, 1, 65535),
    trustProxy: env.TRUST_PROXY === undefined ? undefined : integer('TRUST_PROXY', env.TRUST_PROXY, 0, MAX_INT),
    databaseUrl: databaseUrl(env.DATABASE_URL ?? 'file:./dev.db'),
    sqliteBackupDir: backupDir,
    sqliteBackupEncryptionKey: encryptionKey('SQLITE_BACKUP_ENCRYPTION_KEY', !!backupDir),
    allowedOrigins,
    statsTimeZone: timeZone(env.STATS_TIMEZONE),
    hermesWordImportToken: opaque('HERMES_WORD_IMPORT_TOKEN'),
    telegramBotToken: opaque('TELEGRAM_BOT_TOKEN'),
    telegramBotUsername: username,
    telegramAuthPepper: secret('TELEGRAM_AUTH_PEPPER', !!username),
    telegramBotApiSecret: secret('TELEGRAM_BOT_API_SECRET', !!username),
    telegramCookieSecure: secure === undefined ? undefined : secure === 'true',
    telegramSessionTtlSeconds: integer('TELEGRAM_SESSION_TTL_SECONDS', env.TELEGRAM_SESSION_TTL_SECONDS ?? '2592000', 60, 7776000),
    telegramInitDataMaxAgeSeconds: integer('TELEGRAM_INIT_DATA_MAX_AGE_SECONDS', env.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS ?? '300', 60, 86400),
    piperVoice: voice,
    piperUrl: httpUrl('PIPER_URL', env.PIPER_URL ?? 'http://piper-tts:5000').href.replace(/\/+$/, ''),
    piperTimeoutMs: integer('PIPER_TIMEOUT_MS', env.PIPER_TIMEOUT_MS ?? '30000', 1, MAX_INT),
    piperConcurrency: integer('PIPER_CONCURRENCY', env.PIPER_CONCURRENCY ?? '2', 1, 8),
    audioRegenConcurrency: integer('AUDIO_REGEN_CONCURRENCY', env.AUDIO_REGEN_CONCURRENCY ?? '2', 1, 8),
    aiQueueConcurrency: integer('AI_QUEUE_CONCURRENCY', env.AI_QUEUE_CONCURRENCY ?? '2', 2, 8),
    aiDailyLearnerCap: integer('AI_DAILY_LEARNER_CAP', env.AI_DAILY_LEARNER_CAP ?? '50', 1, MAX_INT),
    aiDailyGlobalCap: integer(globalCap, env[globalCap] ?? '500', 1, MAX_INT),
    aiSettingsEncryptionKey: encryptionKey('AI_SETTINGS_ENCRYPTION_KEY'),
  } as const;
}

export const config = parseConfig(process.env);

export function serverOptions(mode: 'backend' | 'combined', settings = config) {
  const combined = mode === 'combined';
  return {
    port: settings.port ?? (combined ? 3000 : 3001),
    host: settings.host ?? (combined ? '0.0.0.0' : undefined),
    trustProxy: settings.trustProxy ?? (combined ? 1 : 2),
  };
}
