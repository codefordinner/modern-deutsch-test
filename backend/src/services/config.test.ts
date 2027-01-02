import assert from 'node:assert/strict';
import test from 'node:test';
import { parseConfig, serverOptions } from '../config';

test('both servers can start without optional integrations', () => {
  const settings = parseConfig({});
  assert.deepEqual(serverOptions('backend', settings), { port: 3001, trustProxy: 2, host: undefined });
  assert.deepEqual(serverOptions('combined', settings), { port: 3000, trustProxy: 1, host: '0.0.0.0' });
  assert.equal(settings.databaseUrl, 'file:./dev.db');
  assert.equal(settings.statsTimeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.equal(settings.telegramSessionTtlSeconds, 2592000);
  assert.equal(settings.telegramInitDataMaxAgeSeconds, 300);
  assert.equal(settings.telegramCookieSecure, undefined);
  assert.equal(settings.piperUrl, 'http://piper-tts:5000');
  assert.equal(settings.piperVoice, 'de_DE-thorsten-medium');
  assert.equal(settings.piperTimeoutMs, 30000);
  assert.equal(settings.piperConcurrency, 2);
  assert.equal(settings.audioRegenConcurrency, 2);
  assert.equal(settings.aiQueueConcurrency, 2);
  assert.equal(settings.aiDailyLearnerCap, 50);
  assert.equal(settings.aiDailyGlobalCap, 500);
});

test('explicit settings override defaults, including zero proxy hops and false cookie flag', () => {
  const settings = parseConfig({
    PORT: '65535', TRUST_PROXY: '0', HOST: '127.0.0.1',
    DATABASE_URL: 'file:./custom.db?socket_timeout=300',
    STATS_TIMEZONE: 'Europe/Berlin',
    ALLOWED_ORIGINS: 'https://Example.org/, http://localhost:3000',
    TELEGRAM_COOKIE_SECURE: 'false', TELEGRAM_BOT_TOKEN: 'mini-app-only',
    TELEGRAM_SESSION_TTL_SECONDS: '60', TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: '86400',
    PIPER_URL: 'https://example.org/piper/', PIPER_CONCURRENCY: '1',
    AI_QUEUE_CONCURRENCY: '8', AI_DAILY_CHECK_CAP: '70',
  });
  for (const mode of ['combined', 'backend'] as const) {
    assert.deepEqual(serverOptions(mode, settings), { port: 65535, trustProxy: 0, host: '127.0.0.1' });
  }
  assert.equal(settings.databaseUrl, 'file:./custom.db?socket_timeout=300');
  assert.equal(settings.statsTimeZone, 'Europe/Berlin');
  assert.deepEqual(settings.allowedOrigins, ['https://example.org', 'http://localhost:3000']);
  assert.equal(settings.telegramCookieSecure, false);
  assert.equal(settings.telegramSessionTtlSeconds, 60);
  assert.equal(settings.telegramInitDataMaxAgeSeconds, 86400);
  assert.equal(settings.piperUrl, 'https://example.org/piper');
  assert.equal(settings.piperConcurrency, 1);
  assert.equal(settings.aiQueueConcurrency, 8);
  assert.equal(settings.aiDailyGlobalCap, 70);
  assert.equal(parseConfig({ AI_DAILY_GLOBAL_CAP: '20', AI_DAILY_CHECK_CAP: '70' }).aiDailyGlobalCap, 20);
});

test('invalid settings fail by name without exposing raw input or other secrets', () => {
  const cases = {
    PORT: ['0', '65536', '', '1.2', '1e3'], TRUST_PROXY: ['', '-1', 'true', '1.5'],
    HOST: ['http://localhost', ' '], DATABASE_URL: ['file:', 'file:%zz', 'postgres://private-value', 'file:test.db?connection_limit=0'],
    STATS_TIMEZONE: ['invalid/zone'], ALLOWED_ORIGINS: ['*', 'https://site.test/path', 'https://user:private-value@site.test'],
    TELEGRAM_COOKIE_SECURE: ['yes'], TELEGRAM_BOT_USERNAME: ['bad@name'],
    TELEGRAM_BOT_API_SECRET: ['private-value'], TELEGRAM_AUTH_PEPPER: ['private-value'],
    TELEGRAM_SESSION_TTL_SECONDS: ['59', '7776001'], TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: ['59', '86401'],
    PIPER_URL: ['file:///private-value', 'http://host/?key=private-value'], PIPER_VOICE: ['invalid'],
    PIPER_TIMEOUT_MS: ['0', '2147483648'], PIPER_CONCURRENCY: ['1.5', '9'],
    AUDIO_REGEN_CONCURRENCY: ['0', '9'], AI_QUEUE_CONCURRENCY: ['1', '9'],
    AI_DAILY_LEARNER_CAP: ['-1', '1.3'], AI_DAILY_GLOBAL_CAP: ['0', 'NaN'], AI_DAILY_CHECK_CAP: ['Infinity'],
    AI_SETTINGS_ENCRYPTION_KEY: ['private-value'], SQLITE_BACKUP_ENCRYPTION_KEY: ['z'.repeat(64)],
  };
  for (const [name, values] of Object.entries(cases)) {
    for (const value of values) {
      assert.throws(() => parseConfig({ [name]: value, TELEGRAM_BOT_TOKEN: 'other-secret' }), (error) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, new RegExp(name));
        assert.doesNotMatch(error.stack ?? error.message, /private-value|other-secret/);
        return true;
      }, name);
    }
  }
});

test('enabling backups or Telegram codes requires the corresponding secrets', () => {
  assert.throws(() => parseConfig({ SQLITE_BACKUP_DIR: '/backups' }), /SQLITE_BACKUP_ENCRYPTION_KEY/);
  const bot = { TELEGRAM_BOT_USERNAME: '@example_bot', TELEGRAM_AUTH_PEPPER: 'x'.repeat(32) };
  assert.throws(() => parseConfig({ TELEGRAM_BOT_USERNAME: bot.TELEGRAM_BOT_USERNAME }), /TELEGRAM_AUTH_PEPPER/);
  assert.throws(() => parseConfig(bot), /TELEGRAM_BOT_API_SECRET/);
  const settings = parseConfig({
    ...bot, TELEGRAM_BOT_API_SECRET: 'y'.repeat(32),
    SQLITE_BACKUP_DIR: '/backups', SQLITE_BACKUP_ENCRYPTION_KEY: 'ab'.repeat(32),
  });
  assert.equal(settings.telegramBotUsername, 'example_bot');
  assert.equal(settings.sqliteBackupDir, '/backups');
});

test('Podman secrets with a trailing newline retain their exact bytes', () => {
  const pepper = `${'p'.repeat(32)}\n`;
  const botSecret = `${'s'.repeat(32)}\n`;
  const botToken = 'bot-token\n';
  const settings = parseConfig({
    TELEGRAM_BOT_USERNAME: 'example_bot',
    TELEGRAM_AUTH_PEPPER: pepper,
    TELEGRAM_BOT_API_SECRET: botSecret,
    TELEGRAM_BOT_TOKEN: botToken,
  });
  assert.equal(settings.telegramAuthPepper, pepper);
  assert.equal(settings.telegramBotApiSecret, botSecret);
  assert.equal(settings.telegramBotToken, botToken);
});
