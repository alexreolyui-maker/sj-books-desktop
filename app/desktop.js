'use strict';
const { pathToFileURL } = require('node:url');
const { join, basename, extname } = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { Store, makeBackup, readBackup, newBook, day } = require('./store');
const { report } = require('./ledger');
const csv = require('./csv');

function fileStem(name) {
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100) || 'SJ-Books';
  return /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(safe) ? 'SJ-' + safe : safe;
}

module.exports = function start(updater) {
  const { app, BrowserWindow, Menu, dialog, ipcMain, shell, safeStorage, clipboard } = require('electron');
  if (process.platform === 'win32') app.setAppUserModelId('com.sjbooks.desktop.preview');
  let assistant;
  let win,
    store,
    restore,
    installPending = false;
  const local = join(__dirname, 'index.html');
  const save = async (name, type, ext, content) => {
    const safe = fileStem(name);
    const answer = await dialog.showSaveDialog(win, {
      title: 'Save ' + type,
      defaultPath: join(app.getPath('documents'), safe + '.' + ext),
      filters: [{ name: type, extensions: [ext] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    if (answer.canceled) return null;
    const path = answer.filePath;
    if (extname(path).toLowerCase() !== '.' + ext)
      throw Error('Save this file with a .' + ext + ' extension.');
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(tmp, content, { flag: 'wx', mode: 0o600, flush: true });
      await fs.rename(tmp, path);
    } catch (e) {
      await fs.unlink(tmp).catch(() => {});
      throw e;
    }
    return basename(path);
  };
  async function open(type, ext, mb) {
    const a = await dialog.showOpenDialog(win, {
      title: 'Open ' + type,
      properties: ['openFile'],
      filters: [{ name: type, extensions: [ext] }],
    });
    if (a.canceled) return null;
    const path = a.filePaths[0],
      stat = await fs.stat(path);
    if (!stat.isFile() || stat.size > mb * 1024 * 1024) throw Error('Choose a file up to ' + mb + ' MiB.');
    return {
      name: basename(path),
      text: new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(path)),
    };
  }
  async function run(action, data) {
    switch (action) {
      case 'assistant': {
        if (!assistant) {
          const { createAssistant } = require('./assistant');
          assistant = createAssistant({
            store,
            safeStorage,
            dir: join(app.getPath('userData'), 'assistant-connections'),
            openExternal: (url) => shell.openExternal(url),
            copy: (text) => clipboard.writeText(text),
          });
        }
        return assistant.run(data);
      }
      case 'init':
        return { ...store.state(), version: updater.version };
      case 'new':
        return store.insert(newBook(data));
      case 'demo':
        return store.demo();
      case 'select':
        return store.select(data.id);
      case 'profile':
        return store.update(data);
      case 'post':
        return store.post(data);
      case 'delivery':
        return store.delivery(data);
      case 'cancelDelivery':
        return store.cancelDelivery(data);
      case 'convertDelivery':
        return store.convertDelivery(data);
      case 'checkout':
        return store.checkout(data);
      case 'report':
        return report(store.current(data).book, data.from, data.to);
      case 'template':
        return save('SJ-Books-sample', 'CSV template', 'csv', csv.template());
      case 'export': {
        const book = store.current(data).book;
        const out = csv.exportCsv(book, data.kind, data.from, data.to);
        return save(book.name.slice(0, 38) + '-' + data.kind + '-' + day(), 'Spreadsheet', 'csv', out);
      }
      case 'pdf': {
        store.current(data);
        const pdf = await win.webContents.printToPDF({
          pageSize: 'A4',
          printBackground: true,
          preferCSSPageSize: true,
        });
        return save(data.label, 'PDF document', 'pdf', pdf);
      }
      case 'preview': {
        const f = await open('CSV file', 'csv', 2);
        return f ? { ...store.preview(data, f.text), filename: f.name } : null;
      }
      case 'import':
        return store.apply(data);
      case 'backup': {
        const row = store.current(data);
        const file = await save(
          row.name.slice(0, 48) + '-' + day(),
          'SJ Books backup',
          'sjbooks',
          makeBackup(row.book),
        );
        return file ? { file, state: store.backed(row) } : null;
      }
      case 'inspect': {
        restore = null;
        const f = await open('SJ Books backup', 'sjbooks', 50);
        if (!f) return null;
        const b = readBackup(f.text);
        restore = { book: b, token: randomUUID() };
        return {
          name: b.name,
          count: b.entries.length,
          currency: b.currency,
          token: restore.token,
          orders: b.orders.length,
          sales: b.sales.length,
          demo: b.demo,
        };
      }
      case 'restore': {
        if (!restore || restore.token !== data.token) throw Error('Choose your backup again.');
        const result = store.restore(restore.book);
        restore = null;
        return result;
      }
      case 'auto':
        store.set('updates', data.on ? 'yes' : 'no');
        return data.on;
      case 'check':
        return updater.check();
      case 'install': {
        if (installPending) throw Error('An update is already in progress.');
        installPending = true;
        try {
          await updater.install();
          app.relaunch();
          app.quit();
        } catch (e) {
          installPending = false;
          throw e;
        }
        return true;
      }
      case 'feedback':
        return shell.openExternal(
          'https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml',
        );
      case 'source':
        return shell.openExternal('https://github.com/alexreolyui-maker/sj-books-desktop');
      default:
        throw Error('Unknown action.');
    }
  }
  function createWindow() {
    win = new BrowserWindow({
      title: 'SJ Books Preview',
      width: 1240,
      height: 838,
      minWidth: 940,
      minHeight: 660,
      show: false,
      backgroundColor: '#f8f9fc',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, 'preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: !app.isPackaged,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    win.once('ready-to-show', () => {
      win.show();
      updater.ready();
    });
    win.on('closed', () => {
      assistant?.cancel();
      win = null;
    });
    win.loadFile(local);
  }
  app.on('second-instance', () => {
    if (win) {
      win.restore();
      win.show();
      win.focus();
    }
  });
  app
    .whenReady()
    .then(() => {
      store = new Store(join(app.getPath('userData'), 'businesses.sqlite'));
      ipcMain.handle('books', async (event, action, data = {}) => {
        if (
          !win ||
          event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url !== pathToFileURL(local).href
        )
          return { error: 'Invalid origin' };
        try {
          if (['new', 'select', 'demo', 'restore'].includes(action)) assistant?.cancel();
          return { value: await run(action, data) };
        } catch (e) {
          return { error: e.message || 'Unable to complete this action.' };
        }
      });
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : [{ role: 'fileMenu' }]),
          { role: 'editMenu' },
          {
            label: 'View',
            submenu: [
              { role: 'resetZoom' },
              { role: 'zoomIn' },
              { role: 'zoomOut' },
              { type: 'separator' },
              { role: 'togglefullscreen' },
            ],
          },
          { role: 'windowMenu' },
        ]),
      );
      createWindow();
      app.on('activate', () => {
        if (!win) createWindow();
      });
    })
    .catch((e) => {
      dialog.showErrorBox('Could not start SJ Books', e.message);
      app.quit();
    });
  app.on('will-quit', () => store?.close());
  app.on('window-all-closed', () => app.quit());
};
module.exports.fileStem = fileStem;
