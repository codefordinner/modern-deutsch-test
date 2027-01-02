import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { digestSessionToken, USER_SESSION_COOKIE } from '../services/telegramAuth';

const root = path.resolve(__dirname, '../../..');

async function localPort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  await socket[Symbol.asyncDispose]();
  return String(address.port);
}

for (const entry of ['backend/src/index.ts', 'server.ts']) {
  test(`${entry} restores data before readiness and drains SSE and maintenance on shutdown`, { timeout: 30_000 }, async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'startup-'));
    // Hold the first synthesis request open until the server cancels it.
    const piper = createServer().listen(0, '127.0.0.1');
    await once(piper, 'listening');
    const address = piper.address();
    assert.ok(address && typeof address !== 'string');
    const synthesizing = once(piper, 'request');
    const env = {
      ...process.env, HOST: '127.0.0.1', PORT: await localPort(), NODE_ENV: 'production',
      DATABASE_URL: `file:${directory}/test.db`, SQLITE_BACKUP_DIR: directory,
      SQLITE_BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      PIPER_URL: `http://127.0.0.1:${address.port}`,
    };
    const db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
    t.after(async () => {
      piper.closeAllConnections();
      await piper[Symbol.asyncDispose]();
      await db.$disconnect();
      await rm(directory, { recursive: true, force: true });
    });
    execFileSync(process.execPath, [require.resolve('prisma'), 'db', 'push', '--skip-generate'], {
      cwd: path.join(root, 'backend'), env,
    });
    const token = randomBytes(32).toString('hex');
    await db.telegramUser.create({ data: {
      telegramId: '12345', isAdmin: true,
      sessions: { create: { tokenDigest: digestSessionToken(token), expiresAt: new Date(Date.now() + 60_000) } },
    } });
    const word = await db.word.create({ data: {
      de: 'gehen', ru: 'идти', hilfsverb: 'ist', category: { create: { name: 'Глаголы' } },
    } });
    await db.aiBulkJob.create({ data: { id: 'old', total: 1, status: 'running', createdAt: new Date(0) } });
    await db.audioRegenerationJob.create({ data: { id: 'audio', kind: 'word', status: 'running' } });

    const child = spawn(process.execPath, ['--import', 'tsx', entry], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
    const exited = once(child, 'exit');
    t.after(async () => {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
      await exited;
    });
    const lines = createInterface({ input: child.stdout });
    let backups = 0;
    let ready = false;
    lines.on('line', (line) => { if (line.includes('Encrypted SQLite backup created')) backups++; });
    for await (const line of lines) {
      if (!line.includes('Server running on port')) continue;
      const base = `http://${env.HOST}:${env.PORT}/api`;
      assert.equal((await fetch(`${base}/ready`)).status, 200);
      ready = true;
      const updated = await db.word.findUniqueOrThrow({ where: { id: word.id } });
      assert.deepEqual([updated.normalizedDe, updated.hilfsverb, updated.partOfSpeech], ['gehen', 'sein', 'verb']);
      assert.equal((await db.aiBulkJob.findUniqueOrThrow({ where: { id: 'old' } })).error, 'AI_JOB_INTERRUPTED');
      const stream = await fetch(`${base}/settings/ai/queue`, { headers: { cookie: `${USER_SESSION_COOKIE}=${token}` } });
      assert.equal(stream.status, 200);
      await synthesizing;
      child.kill(entry === 'server.ts' ? 'SIGINT' : 'SIGTERM');
      assert.match(await stream.text(), /^data: /);
    }
    assert.deepEqual(await exited, [0, null]);
    assert.ok(ready);
    assert.equal((await db.audioRegenerationJob.findUniqueOrThrow({ where: { id: 'audio' } })).status, 'running');
    assert.equal(backups, 1);
    assert.equal((await readdir(directory)).filter((file) => file.endsWith('.db.enc')).length, 1);
  });
}

test('a missing schema fails startup without announcing readiness', { timeout: 10_000 }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'startup-failure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'backend/src/index.ts'], {
    cwd: root, timeout: 5_000, killSignal: 'SIGKILL',
    env: { ...process.env, HOST: '127.0.0.1', PORT: await localPort(), DATABASE_URL: `file:${directory}/empty.db` },
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  assert.deepEqual(await once(child, 'close'), [1, null]);
  assert.match(output, /startup failed/);
  assert.doesNotMatch(output, /Server running on port/);
});
