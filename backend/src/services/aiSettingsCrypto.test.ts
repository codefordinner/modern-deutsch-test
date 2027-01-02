import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../config';
import { decryptAISettingsApiKey, encryptAISettingsApiKey, isEncryptedAISettingsApiKey } from './aiSettingsCrypto';

test('AI settings API keys are encrypted and can be decrypted with the configured key', (t) => {
  t.mock.property(config, 'aiSettingsEncryptionKey', 'ab'.repeat(32));
  const encrypted = encryptAISettingsApiKey('secret-gemini-api-key');
  assert.ok(isEncryptedAISettingsApiKey(encrypted));
  assert.notEqual(encrypted, 'secret-gemini-api-key');
  assert.equal(decryptAISettingsApiKey(encrypted), 'secret-gemini-api-key');
});

test('AI settings API key encryption rejects missing keys and modified ciphertext', (t) => {
  const key = t.mock.property(config, 'aiSettingsEncryptionKey', undefined);
  assert.throws(() => encryptAISettingsApiKey('secret-gemini-api-key'), /AI_SETTINGS_ENCRYPTION_KEY_REQUIRED/);

  key.mock.mockImplementation('ab'.repeat(32));
  const encrypted = encryptAISettingsApiKey('secret-gemini-api-key');
  key.mock.mockImplementation('cd'.repeat(32));
  assert.throws(() => decryptAISettingsApiKey(encrypted));
});
