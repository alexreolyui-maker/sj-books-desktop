'use strict';

// The installer owns this bootstrap and its public key. Updates can replace
// desktop.js and its assets, never this process's trust root.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createUpdater } = require('./updater');

// Keep preview builds and their update cache separate from the standard install.
// Explicit profiles are used for automated tests.
if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'SJ Books Preview'));
}

function boot() {
  let publicKey = '';
  try {
    publicKey = fs.readFileSync(path.join(__dirname, 'update-public.pem'), 'utf8');
  } catch {
    /* A missing key must never prevent local use of the installer. */
  }
  const { activate, updater } = createUpdater({
    userData: app.getPath('userData'),
    bundledVersion: require('./package.json').version,
    electronMajor: Number(process.versions.electron.split('.')[0]),
    publicKey,
  });

  const entry = activate();
  if (!entry) return require('./desktop.js')(updater);

  // Restart cleanly after a failed update, since partial startup may have
  // already registered IPC handlers or opened the company database.
  let pending = true;
  const fallback = (error) => {
    if (!pending) throw error;
    pending = false;
    app.relaunch();
    app.exit(1);
  };
  const timer = setTimeout(() => fallback(new Error('Startup timed out.')), 60000);
  timer.unref();
  const bridge = Object.freeze({
    ...updater,
    ready() {
      pending = false;
      clearTimeout(timer);
      updater.ready();
    },
  });
  try {
    const manifest = require(path.join(path.dirname(entry), 'package.json'));
    if (manifest.name !== 'sj-books' || manifest.version !== updater.version)
      throw new Error('Wrong update package.');
    Promise.resolve(require(entry)(bridge)).catch(fallback);
  } catch (error) {
    fallback(error);
  }
}

if (app.requestSingleInstanceLock()) boot();
else app.quit();
