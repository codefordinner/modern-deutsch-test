import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config';

const PREFIX = 'enc:v1:';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function getEncryptionKey(): Buffer {
  const value = config.aiSettingsEncryptionKey;
  if (!value) {
    throw new Error('AI_SETTINGS_ENCRYPTION_KEY_REQUIRED');
  }
  return Buffer.from(value, 'hex');
}

export function isEncryptedAISettingsApiKey(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptAISettingsApiKey(value: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptAISettingsApiKey(value: string): string {
  if (!isEncryptedAISettingsApiKey(value)) throw new Error('INVALID_AI_SETTINGS_SECRET');
  const parts = value.slice(PREFIX.length).split(':');
  if (parts.length !== 3 || parts.some((part) => !/^[\da-zA-Z+/]*={0,2}$/.test(part))) {
    throw new Error('INVALID_AI_SETTINGS_SECRET');
  }

  const [encodedIv, encodedTag, encodedCiphertext] = parts;
  const iv = Buffer.from(encodedIv, 'base64');
  const tag = Buffer.from(encodedTag, 'base64');
  const ciphertext = Buffer.from(encodedCiphertext, 'base64');
  if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH || !ciphertext.length) {
    throw new Error('INVALID_AI_SETTINGS_SECRET');
  }

  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
