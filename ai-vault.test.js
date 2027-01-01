'use strict';
// No Electron or keychain access. A memory-only lookup simulates the OS API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { createVault } = require('./app/ai-vault');
const sample = 'example-fake-credential-unique';
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sj-ai-vault-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'vault'),
    saved = new Map(),
    calls = [];
  const safeStorage = {
    getSelectedStorageBackend() {
      calls.push('backend');
      return 'gnome_libsecret';
    },
    isEncryptionAvailable() {
      calls.push('probe');
      return true;
    },
    async isAsyncEncryptionAvailable() {
      calls.push('async');
      return true;
    },
    async encryptStringAsync(text) {
      calls.push('encrypt');
      const id = randomUUID();
      saved.set(id, text);
      return Buffer.from(id);
    },
    async decryptStringAsync(bytes) {
      calls.push('decrypt');
      return { result: saved.get(bytes.toString()), shouldReEncrypt: false };
    },
  };
  const fresh = () => createVault({ dir, safeStorage });
  return { root, dir, safeStorage, vault: fresh(), fresh, calls };
}

test('no keychain or filesystem writes before opt-in, including status of an absent provider', async (t) => {
  const { vault, calls, dir } = await fixture(t);
  for (const name of ['claude', 'chatgpt']) {
    const record = vault.record(name);
    assert.equal(await record.load(), null);
    await record.save(null);
  }
  assert.deepEqual(calls, []);
  await assert.rejects(fs.stat(dir), { code: 'ENOENT' });
  for (const name of ['../claude', 'ai', 'Claude', '__proto__', '', null, {}, ['chatgpt']])
    assert.throws(() => vault.record(name));
  assert.equal(vault.available(), true);
});

test('separate private files survive a restart and cannot be swapped across providers', async (t) => {
  const { vault, dir, fresh } = await fixture(t);
  const record = { refresh: sample, accounts: ['A', 'B'] };
  await vault.record('claude').save(sample);
  await vault.record('chatgpt').save(record);
  const next = fresh();
  assert.equal(await next.record('claude').load(), sample);
  assert.deepEqual(await next.record('chatgpt').load(), record);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['chatgpt.bin', 'claude.bin']);
  if (process.platform !== 'win32') assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
  for (const file of await fs.readdir(dir)) {
    const p = path.join(dir, file);
    assert(!(await fs.readFile(p)).includes(sample));
    if (process.platform !== 'win32') assert.equal((await fs.stat(p)).mode & 0o777, 0o600);
  }
  await fs.copyFile(path.join(dir, 'chatgpt.bin'), path.join(dir, 'claude.bin'));
  await assert.rejects(next.record('claude').load(), /protected AI/);
  await next.record('claude').save(null);
  assert.equal(await next.record('claude').load(), null);
  assert.deepEqual(await next.record('chatgpt').load(), record);
});

test('refuses weak or unavailable OS backends and permits deletion while locked', async (t) => {
  const { vault, safeStorage, dir, calls } = await fixture(t);
  const r = vault.record('claude');
  await r.save(sample);
  for (const value of ['basic_text', 'unknown', 'unsupported']) {
    safeStorage.getSelectedStorageBackend = () => value;
    assert.equal(vault.available(), false);
    await assert.rejects(r.save('other'));
    await assert.rejects(r.load());
  }
  safeStorage.getSelectedStorageBackend = () => 'kwallet6';
  safeStorage.isAsyncEncryptionAvailable = async () => false;
  safeStorage.isEncryptionAvailable = () => false;
  assert.equal(vault.available(), false);
  await assert.rejects(r.save('other'));
  const count = calls.length;
  await r.save(null);
  assert.equal(calls.length, count);
  assert.deepEqual(await fs.readdir(dir), []);
});

test('rejects oversized, malformed or failed writes and preserves the previous record', async (t) => {
  const { vault, safeStorage, dir } = await fixture(t);
  const r = vault.record('claude');
  await r.save(sample);
  const cycle = {};
  cycle.self = cycle;
  for (const bad of [cycle, undefined, 'a'.repeat(1024 * 1024)]) await assert.rejects(r.save(bad));
  safeStorage.encryptStringAsync = async (plain) => Buffer.from(plain);
  await assert.rejects(r.save('other'));
  safeStorage.encryptStringAsync = async () => {
    throw Error(sample);
  };
  await assert.rejects(r.save('other'), (e) => !e.stack.includes(sample));
  assert.equal(await r.load(), sample);
  assert.deepEqual(await fs.readdir(dir), ['claude.bin']);
  await fs.writeFile(path.join(dir, 'claude.bin'), Buffer.alloc(2 * 1024 * 1024));
  await assert.rejects(r.load());
});

test('record methods serialize connection updates and clears, including after a failed write', async (t) => {
  const { vault, dir } = await fixture(t);
  const { save, load } = vault.record('chatgpt');
  await Promise.all([save({ id: 1 }), save({ id: 2 }), save({ id: 3 })]);
  assert.deepEqual(await load(), { id: 3 });
  await Promise.all([save({ id: 4 }), vault.record('chatgpt').save(null)]);
  assert.equal(await load(), null);
  assert.deepEqual(await fs.readdir(dir), []);
});

test(
  'refuses symlinks at the record or storage directory',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { vault, dir, root } = await fixture(t);
    const record = vault.record('chatgpt');
    await vault.record('claude').save(sample);
    await fs.symlink(path.join(dir, 'claude.bin'), path.join(dir, 'chatgpt.bin'));
    await assert.rejects(record.load());
    await fs.rename(dir, path.join(root, 'original'));
    await fs.symlink(path.join(root, 'original'), dir);
    await assert.rejects(record.load());
    await assert.rejects(record.save({ id: 3 }));
    await assert.rejects(record.save(null));
  },
);

test('synchronous fallback requires both OS operations and an affirmative protection check', async (t) => {
  const { dir } = await fixture(t);
  const settings = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'kwallet5',
  };
  assert.equal(createVault({ dir, safeStorage: settings }).available(), false);
  const data = new Map();
  settings.encryptString = (text) => {
    const id = randomUUID();
    data.set(id, text);
    return Buffer.from(id);
  };
  settings.decryptString = (b) => data.get(b.toString());
  const vault = createVault({ dir, safeStorage: settings });
  assert.equal(vault.available(), true);
  await vault.record('claude').save(sample);
  assert.equal(await vault.record('claude').load(), sample);
  settings.isEncryptionAvailable = () => false;
  await assert.rejects(vault.record('claude').load());
  assert.equal(vault.available(), false);
});
