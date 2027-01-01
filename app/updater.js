'use strict';

const { createHash, createPublicKey, verify } = require('node:crypto');
const path = require('node:path');
// Electron normally treats an ASAR as a directory. Hash the actual archive bytes.
const disk = process.versions.electron ? require('original-fs') : require('node:fs');

// This is a build-time trust boundary. Never take a URL or key from the renderer,
// user preferences, an update, or a remote manifest.
const REPOSITORY = 'alexreolyui-maker/sj-books-desktop';
const BASE = 'https://github.com/' + REPOSITORY + '/releases/';
const META = 'sj-books-update.json',
  PAYLOAD = 'sj-books-update.asar';
const MAX_META = 4096,
  MAX_ASAR = 32 * 1024 * 1024;
const VERSION = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const SHA256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

function ensure(condition, reason = 'Update verification failed. Nothing was installed.') {
  if (!condition) throw new Error(reason);
}

function compare(a, b) {
  const av = a.split('.').map(Number),
    bv = b.split('.').map(Number);
  return av[0] - bv[0] || av[1] - bv[1] || av[2] - bv[2];
}

// Canonical, domain-separated metadata. Only stable X.Y.Z versions are accepted.
// Changing the bootstrap contract or Electron major requires a new installer.
function signedBytes(m) {
  ensure(m && m.app === 'sj-books' && m.repository === REPOSITORY && m.api === 1);
  ensure(typeof m.version === 'string' && VERSION.test(m.version));
  ensure(Number.isSafeInteger(m.electronMajor) && m.electronMajor > 0);
  ensure(Number.isSafeInteger(m.size) && m.size > 0 && m.size <= MAX_ASAR);
  ensure(typeof m.sha256 === 'string' && /^[a-f0-9]{64}$/.test(m.sha256));
  return Buffer.from(
    JSON.stringify([
      'SJ Books desktop update',
      m.app,
      m.repository,
      m.api,
      m.electronMajor,
      m.version,
      m.size,
      m.sha256,
    ]),
  );
}

function metadata(version, electronMajor, bytes) {
  return {
    app: 'sj-books',
    repository: REPOSITORY,
    api: 1,
    electronMajor,
    version,
    size: bytes.length,
    sha256: SHA256(bytes),
  };
}

function verifyManifest(bytes, publicKey, electronMajor) {
  ensure(bytes.length > 0 && bytes.length <= MAX_META);
  let m;
  try {
    m = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Unreadable update information.');
  }
  const message = signedBytes(m);
  ensure(
    Object.keys(m).length === 8 &&
      typeof m.signature === 'string' &&
      /^[A-Za-z0-9+/]{86}==$/.test(m.signature),
  );
  const key = createPublicKey(publicKey);
  ensure(
    key.asymmetricKeyType === 'ed25519' && verify(null, message, key, Buffer.from(m.signature, 'base64')),
  );
  ensure(m.electronMajor === electronMajor, 'This release needs a newer SJ Books installer.');
  return m;
}

function verifyBytes(bytes, m) {
  ensure(bytes.length === m.size && SHA256(bytes) === m.sha256);
}

function downloadURL(asset, version) {
  return BASE + (version ? 'download/v' + version : 'latest/download') + '/' + asset;
}

function allowedRedirect(url, asset, version) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return false;
  if (url.hostname === 'github.com') {
    const tag = url.pathname.split('/').at(-2);
    return (
      tag?.startsWith('v') &&
      VERSION.test(tag.slice(1)) &&
      url.href === downloadURL(asset, version || tag.slice(1))
    );
  }
  return (
    ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(url.hostname) &&
    /^\/github-production-release-asset(?:-[a-z0-9]+)?\//.test(url.pathname)
  );
}

async function download(request, asset, version, limit) {
  let url = new URL(downloadURL(asset, version));
  const signal = AbortSignal.timeout(30000);
  for (let hop = 0; hop <= 3; hop++) {
    const response = await request(url.href, {
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      ensure(location);
      url = new URL(location, url);
      ensure(allowedRedirect(url, asset, version), 'Untrusted update redirect.');
      continue;
    }
    if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel();
      throw new Error('The SJ Books update could not be downloaded. Try again later.');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      ensure(size <= limit);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  }
  throw new Error('Too many update redirects.');
}

function readLimited(file, max) {
  const stat = disk.lstatSync(file);
  ensure(stat.isFile() && stat.size > 0 && stat.size <= max);
  return disk.readFileSync(file);
}

function createUpdater({ userData, bundledVersion, publicKey, electronMajor, request = globalThis.fetch }) {
  ensure(VERSION.test(bundledVersion), 'Invalid bundled version.');
  const root = path.join(userData, 'sj-updates-v1');
  let current = bundledVersion,
    marker,
    offered,
    installing = false;

  // Only verified, complete releases have version-shaped directory names.
  // A leftover startup marker means the app failed to show its first window.
  function newest() {
    if (!disk.existsSync(root)) return null;
    ensure(disk.lstatSync(root).isDirectory());
    const versions = disk.readdirSync(root).filter((v) => VERSION.test(v) && compare(v, bundledVersion) > 0);
    for (const version of versions.sort((a, b) => compare(b, a))) {
      const folder = path.join(root, version);
      try {
        ensure(disk.lstatSync(folder).isDirectory());
        const m = verifyManifest(readLimited(path.join(folder, META), MAX_META), publicKey, electronMajor);
        ensure(m.version === version);
        const file = path.join(folder, 'app.asar');
        verifyBytes(readLimited(file, m.size), m);
        return { folder, file, version };
      } catch {
        /* Never execute a damaged, unsigned or incompatible candidate. */
      }
    }
    return null;
  }

  function activate() {
    try {
      const release = newest();
      if (!release) return null;
      const lock = path.join(release.folder, 'starting');
      disk.writeFileSync(lock, 'pending', { flag: 'wx', mode: 0o600, flush: true });
      marker = lock;
      current = release.version;
      return path.join(release.file, 'desktop.js');
    } catch {
      return null;
    } // Fail closed to the packaged app.
  }

  function ready() {
    if (!marker) return;
    try {
      disk.unlinkSync(marker);
    } catch {
      /* Next start falls back to the installer. */
    }
    marker = null;
  }

  async function check() {
    const data = await download(request, META, '', MAX_META);
    const m = verifyManifest(data, publicKey, electronMajor);
    const available = compare(m.version, current) > 0;
    if (available && disk.existsSync(path.join(root, m.version, 'starting'))) {
      throw new Error('This update failed to start. Wait for a newer release or reinstall SJ Books.');
    }
    offered = available ? m : null;
    return { available, version: m.version };
  }

  async function install() {
    ensure(!installing, 'An update is already downloading.');
    installing = true;
    let temp;
    try {
      if (!offered) await check();
      const m = offered;
      ensure(m && compare(m.version, current) > 0, 'No newer update available.');
      const previous = newest();
      if (previous) {
        ensure(compare(m.version, previous.version) >= 0, 'A newer update is already installed.');
        if (previous.version === m.version) return;
      }
      const data = await download(request, PAYLOAD, m.version, m.size);
      verifyBytes(data, m);
      disk.mkdirSync(root, { recursive: true, mode: 0o700 });
      ensure(disk.lstatSync(root).isDirectory());
      temp = disk.mkdtempSync(path.join(root, '.stage-'));
      const options = { flag: 'wx', mode: 0o600, flush: true };
      disk.writeFileSync(path.join(temp, 'app.asar'), data, options);
      disk.writeFileSync(path.join(temp, META), JSON.stringify(m), options);
      verifyBytes(readLimited(path.join(temp, 'app.asar'), m.size), m);
      const destination = path.join(root, m.version);
      ensure(!disk.existsSync(destination), 'This release needs repair. Install a newer release.');
      disk.renameSync(temp, destination);
      temp = null;
    } finally {
      installing = false;
      if (temp) disk.rmSync(temp, { force: true, recursive: true });
    }
  }

  const updater = Object.freeze({
    get version() {
      return current;
    },
    check,
    install,
    ready,
  });
  return { activate, updater };
}

module.exports = { createUpdater, metadata, signedBytes, verifyManifest, META, PAYLOAD };
