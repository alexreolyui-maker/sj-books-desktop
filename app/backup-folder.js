'use strict';

// The selected directory and schedule live only in this installation's prefs.
// A synchronized directory is still just a local filesystem destination here.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { day, makeBackup } = require('./store');

const unavailable = 'Cannot access the backup folder. Check that it is available or choose it again.';
const writeError = 'Could not save a folder backup. Check folder permissions and free space.';
const unsupportedLink = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EINVAL']);
const blank = () => ({ folder: '', last: '', error: '' });
const key = (id) => 'folder-backup:' + id;
function localFolder(folder) {
  return (
    typeof folder === 'string' &&
    path.isAbsolute(folder) &&
    !/^[\\/]{2}/.test(folder) &&
    !folder.includes('\0')
  );
}

async function identify(folder) {
  if (!localFolder(folder)) throw Error(unavailable);
  const canonical = await fs.realpath(folder);
  if (!localFolder(canonical)) throw Error(unavailable);
  const stat = await fs.stat(canonical, { bigint: true });
  if (!stat.isDirectory()) throw Error(unavailable);
  return { folder: canonical, identity: String(stat.dev) + ':' + String(stat.ino) };
}

function createFolderBackups({ store, chooseDirectory }) {
  // Avoid races between a launch check, a timer tick and a user's changes.
  let tail = Promise.resolve();
  function serial(task) {
    const job = tail.then(task);
    tail = job.catch(() => {});
    return job;
  }
  function read(id) {
    if (!id) return null;
    const value = store.pref(key(id));
    if (!value) return null;
    try {
      const saved = JSON.parse(value);
      if (
        localFolder(saved.folder) &&
        typeof saved.identity === 'string' &&
        Number.isSafeInteger(saved.rev) &&
        typeof saved.last === 'string' &&
        new Date(saved.last).toISOString() === saved.last &&
        typeof saved.error === 'string'
      )
        return saved;
    } catch {
      /* Unreadable preferences must never enable a destination. */
    }
    return { ...blank(), error: 'Choose a backup folder again.' };
  }
  function status() {
    const { folder, last, error } = read(store.pref('active')) || blank();
    return { folder, last, error };
  }
  async function snapshot(row, location) {
    const { folder, identity } = location;
    const stamp = new Date();
    const name =
      row.book.name
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28) || 'Book';
    const base = 'SJ-Books-' + name + '-' + day(stamp) + '-' + randomUUID();
    const pending = path.join(folder, '.' + base + '.part');
    const target = path.join(folder, base + '.sjbooks');
    const verify = async () => {
      const now = await identify(folder);
      if (now.folder !== folder || now.identity !== identity) throw Error(unavailable);
      store.current(row);
    };
    // Never create a missing directory. A moved, disconnected or substituted
    // folder requires a deliberate choice before any new backup is published.
    await verify();
    const bytes = makeBackup(row.book);
    const file = await fs.open(pending, 'wx', 0o600);
    try {
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await verify();
      try {
        // A hard link publishes a complete snapshot atomically with no replace.
        await fs.link(pending, target);
      } catch (e) {
        if (!unsupportedLink.has(e.code)) throw e;
        // Some virtual drive folders do not implement hard links.
        await fs.copyFile(pending, target, constants.COPYFILE_EXCL);
      }
    } finally {
      // Only the private staging file opened exclusively by this invocation.
      await fs.unlink(pending).catch(() => {});
    }
    const saved = { folder, identity, rev: row.rev, last: stamp.toISOString(), error: '' };
    store.set(key(row.id), JSON.stringify(saved));
    store.backed(row);
  }
  function message(e) {
    if (e?.message === unavailable || ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(e?.code)) return unavailable;
    return writeError;
  }
  return {
    status,
    configure(data) {
      return serial(async () => {
        store.current(data);
        const selected = await chooseDirectory();
        const row = store.current(data);
        if (selected === null) return null;
        try {
          await snapshot(row, await identify(selected));
        } catch (e) {
          throw Error(message(e));
        }
        return status();
      });
    },
    disable(data) {
      return serial(async () => {
        const row = store.current(data);
        store.set(key(row.id), '');
        return status();
      });
    },
    check() {
      return serial(async () => {
        const id = store.pref('active');
        const saved = read(id);
        if (!saved?.folder || day(new Date(saved.last)) >= day()) return status();
        try {
          const row = store.active();
          if (!row || row.id !== id || row.rev === saved.rev) return status();
          await snapshot(row, saved);
        } catch (e) {
          // A changed revision or book switch can make a check stale during
          // staging. Never modify another book's preference in response.
          if (store.pref('active') === id && read(id)?.last === saved.last)
            store.set(key(id), JSON.stringify({ ...saved, error: message(e) }));
        }
        return status();
      });
    },
  };
}

module.exports = { createFolderBackups };
