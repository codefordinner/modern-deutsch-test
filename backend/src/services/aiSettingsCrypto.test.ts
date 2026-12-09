import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptAISettingsApiKey, encryptAISettingsApiKey, isEncryptedAISettingsApiKey } from './aiSettingsCrypto';

test('AI settings API keys are encrypted and can be decrypted with the configured key', () => {
  const previousKey = process.env.AI_SETTINGS_ENCRYPTION_KEY;
  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
  try {
    const encrypted = encryptAISettingsApiKey('secret-gemini-api-key');
    assert.ok(isEncryptedAISettingsApiKey(encrypted));
    assert.notEqual(encrypted, 'secret-gemini-api-key');
    assert.equal(decryptAISettingsApiKey(encrypted), 'secret-gemini-api-key');
  } finally {
    if (previousKey === undefined) delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
    else process.env.AI_SETTINGS_ENCRYPTION_KEY = previousKey;
  }
});

test('AI settings API key encryption rejects missing keys and modified ciphertext', () => {
  const previousKey = process.env.AI_SETTINGS_ENCRYPTION_KEY;
  delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
  assert.throws(() => encryptAISettingsApiKey('secret-gemini-api-key'), /AI_SETTINGS_ENCRYPTION_KEY_REQUIRED/);

  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
  const encrypted = encryptAISettingsApiKey('secret-gemini-api-key');
  process.env.AI_SETTINGS_ENCRYPTION_KEY = 'cd'.repeat(32);
  try {
    assert.throws(() => decryptAISettingsApiKey(encrypted));
  } finally {
    if (previousKey === undefined) delete process.env.AI_SETTINGS_ENCRYPTION_KEY;
    else process.env.AI_SETTINGS_ENCRYPTION_KEY = previousKey;
  }
});
