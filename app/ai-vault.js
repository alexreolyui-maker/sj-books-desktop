'use strict';

// Main process only. Keep provider records outside books, exports and backups.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const MAX_JSON = 1024 * 1024;
const MAX_FILE = MAX_JSON + 65536;
const backends = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']);
function requireValid(ok) {
  if (!ok) throw Error('Invalid protected settings.');
}

function createVault({ dir, safeStorage }) {
  requireValid(typeof dir === 'string' && path.isAbsolute(dir));
  const records = new Map();
  function supported() {
    if (!safeStorage) return false;
    if (
      !modern &&
      (typeof safeStorage.encryptString !== 'function' || typeof safeStorage.decryptString !== 'function')
    )
      return false;
    if (process.platform === 'linux' || typeof safeStorage.getSelectedStorageBackend === 'function')
      return backends.has(safeStorage.getSelectedStorageBackend?.());
    return process.platform === 'darwin' || process.platform === 'win32';
  }
  // Only call this probe in response to the user choosing to connect.
  function available() {
    try {
      return supported() && safeStorage.isEncryptionAvailable() === true;
    } catch {
      return false;
    }
  }
  const modern =
    typeof safeStorage?.encryptStringAsync === 'function' &&
    typeof safeStorage?.decryptStringAsync === 'function' &&
    typeof safeStorage?.isAsyncEncryptionAvailable === 'function';
  async function ready() {
    requireValid(
      modern ? (await safeStorage.isAsyncEncryptionAvailable()) === true && supported() : available(),
    );
  }
  async function exists(file) {
    try {
      return await fs.lstat(file);
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  async function directory(create) {
    if (create) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const info = await exists(dir);
    if (!info) return false;
    requireValid(info.isDirectory());
    if (create && process.platform !== 'win32' && (info.mode & 0o077) !== 0) await fs.chmod(dir, 0o700);
    return true;
  }
  async function read(file) {
    const info = await exists(file);
    if (!info) return null;
    requireValid(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= MAX_FILE);
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const stat = await handle.stat();
      requireValid(
        stat.isFile() && stat.size === info.size && stat.ino === info.ino && stat.dev === info.dev,
      );
      const bytes = Buffer.alloc(info.size + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      requireValid(bytesRead === info.size);
      return bytes.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }
  async function replace(file, bytes) {
    requireValid(await directory(true));
    const tmp = path.join(dir, randomUUID() + '.tmp');
    const handle = await fs.open(tmp, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(tmp, file);
    } finally {
      await fs.unlink(tmp).catch(() => {});
    }
  }
  function record(name) {
    requireValid(name === 'chatgpt' || name === 'claude');
    if (records.has(name)) return records.get(name);
    const file = path.join(dir, name + '.bin');
    // Serialize writes and deletes, including token refresh and disconnect.
    let last = Promise.resolve();
    function run(operation) {
      const task = last.then(operation).catch(() => {
        throw Error('Could not access protected AI settings. Check your system keychain and try again.');
      });
      last = task.then(
        () => {},
        () => {},
      );
      return task;
    }
    function load() {
      return run(async () => {
        if (!(await directory(false))) return null;
        const bytes = await read(file);
        if (!bytes) return null;
        await ready();
        const plain = modern
          ? (await safeStorage.decryptStringAsync(bytes)).result
          : safeStorage.decryptString(bytes);
        requireValid(typeof plain === 'string' && Buffer.byteLength(plain) <= MAX_JSON);
        const data = JSON.parse(plain);
        requireValid(data?.schema === 1 && data.name === name && data.value != null);
        return data.value;
      });
    }
    function save(value) {
      return run(async () => {
        if (value === null) {
          if (await directory(false)) {
            try {
              await fs.unlink(file);
            } catch (e) {
              if (e.code !== 'ENOENT') throw e;
            }
          }
          return;
        }
        requireValid(typeof value === 'string' || typeof value === 'object');
        const plain = JSON.stringify({ schema: 1, name, value });
        requireValid(Buffer.byteLength(plain) <= MAX_JSON);
        await ready();
        const bytes = modern ? await safeStorage.encryptStringAsync(plain) : safeStorage.encryptString(plain);
        requireValid(
          Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= MAX_FILE && !bytes.includes(plain),
        );
        await replace(file, bytes);
      });
    }
    const result = Object.freeze({ load, save });
    records.set(name, result);
    return result;
  }
  return Object.freeze({ record, available });
}
module.exports = { createVault };
