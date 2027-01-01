'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const files = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Store, newBook, makeBackup, readBackup } = require('./app/store');
const { createFolderBackups } = require('./app/backup-folder');

const none = { folder: '', last: '', error: '' };
const dayMs = 86400000;
function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 15, 12, 30) });
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sj-folder-')));
  const folder = path.join(dir, 'Example sync folder');
  fs.mkdirSync(folder);
  const file = path.join(dir, 'local.sqlite');
  let store = new Store(file);
  t.after(() => {
    store?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const api = {
    folder,
    dir,
    get store() {
      return store;
    },
    choose: async () => folder,
    add: (name = 'Example Studio') =>
      store.insert(newBook({ name, currency: 'MYR', start: '10', date: '2026-01-01' })),
    token: () => {
      const { book, rev } = store.state();
      return { id: book.id, rev };
    },
    post: () =>
      store.post({
        ...api.token(),
        entry: { date: '2026-01-10', type: 'expense', amount: '2.50', description: 'Sample supplies' },
      }),
    list: (root = folder) =>
      fs
        .readdirSync(root)
        .filter((f) => f.endsWith('.sjbooks'))
        .map((f) => path.join(root, f)),
    restart: () => {
      if (api.manager) {
        store.close();
        store = new Store(file);
      }
      api.manager = createFolderBackups({ store, chooseDirectory: () => api.choose() });
    },
    configure: () => api.manager.configure(api.token()),
    check: () => api.manager.check(),
    status: () => api.manager.status(),
    tomorrow: () => t.mock.timers.tick(dayMs),
  };
  api.restart();
  return api;
}

test('disabled by default, no file created if the folder chooser is cancelled', async (t) => {
  const a = fixture(t);
  assert.deepEqual(a.status(), none);
  assert.deepEqual(await a.check(), none);
  a.add();
  a.choose = async () => null;
  assert.equal(await a.configure(), null);
  assert.deepEqual(a.status(), none);
  assert.deepEqual(fs.readdirSync(a.folder), []);
  assert.equal(a.store.state().backed, false);
});

test('first copy is a complete private-mode restore file and preferences never travel with a backup', async (t) => {
  const a = fixture(t);
  const initial = a.add('Example / Studio');
  const status = await a.configure();
  assert.deepEqual(status, { folder: a.folder, last: new Date().toISOString(), error: '' });
  const [filename] = a.list();
  assert.equal(fs.readdirSync(a.folder).length, 1);
  const text = fs.readFileSync(filename, 'utf8');
  assert.deepEqual(readBackup(text), initial.book);
  assert(!text.includes(a.folder));
  assert(!makeBackup(a.store.state().book).includes('folder-backup'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(filename).mode & 0o777, 0o600);
  assert.equal(a.store.state().backed, true);
  assert.equal(a.store.state().rev, initial.rev);
  a.restart();
  assert.deepEqual(a.status(), status);
  const restored = a.store.restore(readBackup(text));
  assert.notEqual(restored.book.id, initial.book.id);
  assert.deepEqual(a.status(), none);
});

test('scheduled checks save only changed revisions, once per local calendar day across restarts', async (t) => {
  const a = fixture(t);
  a.add();
  const first = await a.configure();
  const original = a.list()[0],
    firstBytes = fs.readFileSync(original);
  a.tomorrow();
  assert.deepEqual(await a.check(), first);
  assert.equal(a.list().length, 1);
  const changed = a.post();
  await Promise.all([a.check(), a.check(), a.check()]);
  assert.equal(a.list().length, 2);
  assert.deepEqual(
    readBackup(
      fs.readFileSync(
        a.list().find((f) => f !== original),
        'utf8',
      ),
    ),
    changed.book,
  );
  assert.deepEqual(fs.readFileSync(original), firstBytes);
  const saved = a.status();
  assert.notEqual(saved.last, first.last);
  a.post();
  assert.equal(a.store.state().backed, false);
  a.restart();
  assert.deepEqual(await a.check(), saved);
  assert.equal(a.list().length, 2);
  a.tomorrow();
  await a.check();
  assert.equal(a.list().length, 3);
  assert.equal(a.store.state().backed, true);
  await a.configure();
  assert.equal(a.list().length, 4);
});

test('only the active consenting business writes, disabling leaves all former files untouched', async (t) => {
  const a = fixture(t);
  const first = a.add();
  await a.configure();
  a.post();
  const other = a.add('Example South');
  assert.deepEqual(a.status(), none);
  a.tomorrow();
  await a.check();
  assert.equal(a.list().length, 1);
  const second = path.join(a.dir, 'Second folder');
  fs.mkdirSync(second);
  a.choose = async () => second;
  await a.configure();
  assert.equal(readBackup(fs.readFileSync(a.list(second)[0], 'utf8')).id, other.book.id);
  a.store.select(first.book.id);
  await a.check();
  assert.equal(a.list().length, 2);
  assert.equal(a.status().folder, a.folder);
  assert.deepEqual(await a.manager.disable(a.token()), none);
  a.post();
  a.tomorrow();
  await a.check();
  assert.equal(a.list().length, 2);
  a.store.select(other.book.id);
  assert.equal(a.status().folder, second);
});

test('reject stale approvals both before and after choosing a folder', async (t) => {
  const a = fixture(t);
  a.add();
  const stale = a.token();
  a.post();
  let opened = 0;
  a.choose = async () => {
    opened++;
    a.post();
    return a.folder;
  };
  await assert.rejects(a.manager.configure(stale), /changed/);
  await assert.rejects(a.manager.disable(stale), /changed/);
  assert.equal(opened, 0);
  await assert.rejects(a.configure(), /changed/);
  assert.equal(opened, 1);
  a.choose = async () => {
    a.add('New active business');
    return a.folder;
  };
  await assert.rejects(a.configure(), /changed/);
  assert.deepEqual(a.status(), none);
  assert.deepEqual(a.list(), []);
});

test('missing, invalid and replaced folders never cause a fallback write or directory creation', async (t) => {
  const a = fixture(t);
  a.add();
  const first = await a.configure();
  const missing = path.join(a.dir, 'missing');
  for (const bad of [missing, 'relative-folder', a.list()[0]]) {
    a.choose = async () => bad;
    await assert.rejects(a.configure(), /folder/);
    assert.deepEqual(a.status(), first);
  }
  assert.equal(fs.existsSync(missing), false);
  a.post();
  a.tomorrow();
  const moved = path.join(a.dir, 'renamed');
  fs.renameSync(a.folder, moved);
  const unavailable = await a.check();
  assert.match(unavailable.error, /folder/);
  assert.equal(unavailable.last, first.last);
  assert.equal(fs.existsSync(a.folder), false);
  assert.equal(a.store.state().backed, false);
  fs.mkdirSync(a.folder);
  assert((await a.check()).error);
  assert.equal(fs.readdirSync(a.folder).length, 0);
  assert.equal(a.list(moved).length, 1);
  a.choose = async () => a.folder;
  assert.equal((await a.configure()).error, '');
  assert.equal(a.list().length, 1);
});

test('a provider without hard links still gets a complete copy and unrelated files are preserved', async (t) => {
  const a = fixture(t);
  const { book } = a.add();
  fs.writeFileSync(path.join(a.folder, 'existing.txt'), 'example');
  t.mock.method(files, 'link', async () => {
    throw Object.assign(Error('mock sync volume'), { code: 'ENOTSUP' });
  });
  await a.configure();
  assert.deepEqual(readBackup(fs.readFileSync(a.list()[0], 'utf8')), book);
  assert.equal(fs.readFileSync(path.join(a.folder, 'existing.txt'), 'utf8'), 'example');
  assert.equal(fs.readdirSync(a.folder).length, 2);
});

test('even a race for the destination filename cannot overwrite an existing snapshot', async (t) => {
  const a = fixture(t);
  a.add();
  const link = files.link;
  t.mock.method(files, 'link', async (from, to) => {
    await files.writeFile(to, 'previous backup', { flag: 'wx' });
    return link(from, to);
  });
  await assert.rejects(a.configure(), /backup/);
  assert.equal(fs.readFileSync(a.list()[0], 'utf8'), 'previous backup');
  assert.equal(fs.readdirSync(a.folder).length, 1);
  assert.equal(a.store.state().backed, false);
  assert.deepEqual(a.status(), none);
});
