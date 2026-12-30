import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  createLoginCode,
  digestChallengeCode,
  getCookies,
  shouldUseSecureTelegramCookies,
  telegramUserFromInitData,
} from './telegramAuth';
import type { Request } from 'express';

const makeInitData = (botToken: string, authDate: number, user: unknown) => {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'test-query',
    user: JSON.stringify(user),
  });
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
};

test('accepts correctly signed and fresh Mini App initData', () => {
  const now = 1_800_000_000;
  const initData = makeInitData('test-bot-token', now - 20, { id: 987654321, username: 'Deutsch_User' });
  assert.deepEqual(telegramUserFromInitData(initData, 'test-bot-token', now), { telegramId: '987654321', username: 'Deutsch_User' });
  assert.deepEqual(telegramUserFromInitData(makeInitData('test-bot-token', now, { id: 1 }), 'test-bot-token', now), { telegramId: '1', username: null });
  assert.deepEqual(telegramUserFromInitData(makeInitData('test-bot-token', now, { id: 1, username: 'bad@name' }), 'test-bot-token', now), { telegramId: '1', username: null });
});

test('rejects tampered, expired, future and malformed Mini App initData', () => {
  const now = 1_800_000_000;
  const valid = makeInitData('test-bot-token', now - 10, { id: 987654321 });
  assert.equal(telegramUserFromInitData(`${valid}&extra=changed`, 'test-bot-token', now), null);
  assert.equal(telegramUserFromInitData(makeInitData('test-bot-token', now - 301, { id: 1 }), 'test-bot-token', now), null);
  assert.equal(telegramUserFromInitData(makeInitData('test-bot-token', now + 31, { id: 1 }), 'test-bot-token', now), null);
  assert.equal(telegramUserFromInitData('not-init-data', 'test-bot-token', now), null);
});

test('generates six-digit codes including leading zeroes and stores keyed digests', () => {
  process.env.TELEGRAM_AUTH_PEPPER = 'test-only-pepper-with-enough-entropy-0123456789';
  const code = createLoginCode();
  assert.match(code, /^\d{6}$/);
  assert.match(digestChallengeCode(code), /^[a-f0-9]{64}$/);
  assert.notEqual(digestChallengeCode(code), code);
});

test('reads every valid duplicate cookie and skips malformed values', () => {
  const request = {
    headers: { cookie: 'learner_session=%E0%A4%A; learner_session=old-token; learner_session=new%20token' },
  } as unknown as Request;
  assert.deepEqual(getCookies(request, 'learner_session'), ['old-token', 'new token']);
});

test('uses secure Telegram cookies by default in production behind an HTTP-terminating proxy', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecureSetting = process.env.TELEGRAM_COOKIE_SECURE;
  process.env.NODE_ENV = 'production';
  delete process.env.TELEGRAM_COOKIE_SECURE;
  try {
    const request = { secure: false, headers: { 'x-forwarded-proto': 'http' } } as unknown as Request;
    assert.equal(shouldUseSecureTelegramCookies(request), true);
    process.env.TELEGRAM_COOKIE_SECURE = 'false';
    assert.equal(shouldUseSecureTelegramCookies(request), false);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecureSetting === undefined) delete process.env.TELEGRAM_COOKIE_SECURE;
    else process.env.TELEGRAM_COOKIE_SECURE = originalSecureSetting;
  }
});
