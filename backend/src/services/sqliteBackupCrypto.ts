import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, open, rm, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('BLITZDB1');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH;

export function parseSqliteBackupKey(value: string | undefined): Buffer {
  if (!value || !/^[\da-f]{64}$/i.test(value)) {
    throw new Error('SQLITE_BACKUP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters');
  }
  return Buffer.from(value, 'hex');
}

export async function encryptSqliteBackup(sourcePath: string, destinationPath: string, key: Buffer): Promise<void> {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  let destinationCreated = false;

  try {
    await writeFile(destinationPath, Buffer.concat([MAGIC, iv]), { flag: 'wx', mode: 0o600 });
    destinationCreated = true;
    await pipeline(
      createReadStream(sourcePath),
      cipher,
      createWriteStream(destinationPath, { flags: 'a', mode: 0o600 }),
    );
    await appendFile(destinationPath, cipher.getAuthTag());
  } catch (error) {
    if (destinationCreated) await rm(destinationPath, { force: true });
    throw error;
  }
}

export async function decryptSqliteBackup(sourcePath: string, destinationPath: string, key: Buffer): Promise<void> {
  const handle = await open(sourcePath, 'r');
  try {
    const fileStat = await handle.stat();
    if (fileStat.size < HEADER_LENGTH + TAG_LENGTH) throw new Error('Invalid encrypted SQLite backup');

    const header = Buffer.alloc(HEADER_LENGTH);
    const tag = Buffer.alloc(TAG_LENGTH);
    const headerRead = await handle.read(header, 0, HEADER_LENGTH, 0);
    const tagRead = await handle.read(tag, 0, TAG_LENGTH, fileStat.size - TAG_LENGTH);
    if (headerRead.bytesRead !== HEADER_LENGTH || tagRead.bytesRead !== TAG_LENGTH || !header.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error('Invalid encrypted SQLite backup');
    }

    const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    let destinationCreated = false;
    try {
      const output = await open(destinationPath, 'wx', 0o600);
      await output.close();
      destinationCreated = true;
      await pipeline(
        createReadStream(sourcePath, { start: HEADER_LENGTH, end: fileStat.size - TAG_LENGTH - 1 }),
        decipher,
        createWriteStream(destinationPath, { flags: 'w', mode: 0o600 }),
      );
    } catch (error) {
      if (destinationCreated) await rm(destinationPath, { force: true });
      throw error;
    }
  } finally {
    await handle.close();
  }
}
