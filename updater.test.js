'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { metadata, signedBytes, createUpdater, META, PAYLOAD } = require('./app/updater');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sj-updater-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'pem', type: 'spki' });
  const calls = [];
  const assets = new Map();
  function release(version, data = Buffer.from('sample bytes'), major = 45) {
    const m = metadata(version, major, data);
    m.signature = sign(null, signedBytes(m), privateKey).toString('base64');
    assets.set(META, JSON.stringify(m));
    assets.set(PAYLOAD, data);
    return m;
  }
  const request = async (address, opts) => {
    calls.push(address);
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.credentials, 'omit');
    assert.equal(new URL(address).protocol, 'https:');
    const name = address.split('/').at(-1);
    if (name === META && address.includes('/latest/')) {
      const m = JSON.parse(assets.get(META));
      return Response.redirect(address.replace('/latest/download/', '/download/v' + m.version + '/'));
    }
    if (new URL(address).hostname === 'github.com') {
      return Response.redirect(
        'https://release-assets.githubusercontent.com/github-production-release-asset/123/' + name,
      );
    }
    return new Response(assets.get(name));
  };
  const userData = path.join(root, 'profile');
  const boot = (overrides = {}) =>
    createUpdater({
      userData,
      publicKey: pub,
      bundledVersion: '0.1.0',
      electronMajor: 45,
      request,
      ...overrides,
    });
  return { root, userData, boot, assets, calls, release, privateKey, pub };
}

test('No network at launch. Signed update installs atomically and revalidates at each start', async (t) => {
  const f = fixture(t);
  const a = f.boot();
  assert.equal(a.activate(), null);
  assert.equal(f.calls.length, 0);
  assert.equal(a.updater.version, '0.1.0');
  const m = f.release('0.2.0');
  assert.deepEqual(await a.updater.check(), { available: true, version: '0.2.0' });
  const base = 'https://github.com/' + m.repository + '/releases/';
  assert.equal(f.calls[0], base + 'latest/download/' + META);
  await a.updater.install();
  assert.ok(f.calls.includes(base + 'download/v0.2.0/' + PAYLOAD));
  assert.equal(a.updater.version, '0.1.0');
  const count = f.calls.length;
  const b = f.boot();
  const entry = b.activate();
  assert.equal(path.basename(entry), 'desktop.js');
  assert.equal(b.updater.version, '0.2.0');
  b.updater.ready();
  assert.equal(f.calls.length, count);
  assert.equal((await b.updater.check()).available, false);
  const c = f.boot();
  assert.equal(c.activate(), entry);
  c.updater.ready();
  fs.writeFileSync(path.dirname(entry), 'sample bytex');
  assert.equal(f.boot().activate(), null);
});

test('Failed startup falls back to bundled version, recovered by a newer signed release', async (t) => {
  const f = fixture(t);
  f.release('0.2.9');
  await f.boot().updater.install();
  assert.ok(f.boot().activate()); // Simulate crash before ready().
  const b = f.boot();
  assert.equal(b.activate(), null);
  assert.equal(b.updater.version, '0.1.0');
  await assert.rejects(b.updater.check(), /failed to start/);
  f.release('0.2.10');
  await b.updater.install();
  const c = f.boot();
  assert.ok(c.activate());
  assert.equal(c.updater.version, '0.2.10');
  c.updater.ready();
  assert.equal(f.boot({ bundledVersion: '1.0.0' }).activate(), null);
  assert.equal(f.boot({ electronMajor: 46 }).activate(), null);
});

test('Strict versions, compatibility, signature and scope checks', async (t) => {
  const f = fixture(t);
  for (const version of ['0.0.9', '0.1.0']) {
    f.release(version);
    const { updater } = f.boot();
    assert.equal((await updater.check()).available, false);
    await assert.rejects(updater.install(), /No newer/);
  }
  f.release('0.3.0', undefined, 46);
  await assert.rejects(f.boot().updater.install(), /installer/);
  const original = f.release('0.2.0');
  for (const altered of [
    { version: '0.2.1' },
    { version: '01.02.3' },
    { version: '0.2.0-beta' },
    { repository: 'other/repo' },
    { size: 123 },
    { api: 2 },
    { url: 'https://untrusted.invalid' },
    { sha256: 'a'.repeat(64) },
    { signature: '' },
    { signature: 'A'.repeat(86) + '==' },
  ]) {
    f.assets.set(META, JSON.stringify({ ...original, ...altered }));
    await assert.rejects(f.boot().updater.install());
  }
  assert.equal(f.boot().activate(), null);
});

test('Payload digest, byte limits and HTTPS redirects fail closed', async (t) => {
  const f = fixture(t);
  for (const bad of ['sample bytex', 'larger payload than expected', 'short']) {
    f.release('1.0.0');
    f.assets.set(PAYLOAD, bad);
    await assert.rejects(f.boot().updater.install());
  }
  await assert.rejects(f.boot({ request: async () => new Response('x'.repeat(4097)) }).updater.check());
  for (const url of [
    'http://github.com/',
    'https://github.com/other/repo/releases/download/v1.0.0/' + META,
    'https://release-assets.githubusercontent.com.example.org/github-production-release-asset/123',
    'https://release-assets.githubusercontent.com:444/github-production-release-asset/123',
    'https://bad@objects.githubusercontent.com/github-production-release-asset/123',
  ]) {
    await assert.rejects(f.boot({ request: async () => Response.redirect(url) }).updater.check(), /redirect/);
  }
  assert.equal(fs.existsSync(f.userData), false);
});

test('Cannot install an older release while a newer version is staged', async (t) => {
  const f = fixture(t);
  f.release('1.4.2');
  await f.boot().updater.install();
  f.release('1.4.1');
  await assert.rejects(f.boot().updater.install(), /newer update/);
  const stage = path.join(f.userData, 'sj-updates-v1');
  fs.mkdirSync(path.join(stage, '.stage-test'));
  fs.mkdirSync(path.join(stage, '9.9.9'));
  const b = f.boot();
  assert.ok(b.activate());
  assert.equal(b.updater.version, '1.4.2');
  b.updater.ready();
});

test('Signer packages only the desktop app and validates its embedded public key', async (t) => {
  const f = fixture(t);
  const { buildRelease } = await import('./release.mjs');
  const { extractFile, listPackage } = await import('@electron/asar');
  const source = path.join(f.root, 'app');
  fs.mkdirSync(source);
  const signingKey = path.join(f.root, 'test-only.pem');
  fs.writeFileSync(signingKey, f.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  fs.writeFileSync(
    path.join(f.root, 'package.json'),
    JSON.stringify({ devDependencies: { electron: '45.8.3' } }),
  );
  const pkg = { name: 'sj-books', version: '0.3.0', main: 'main.js' };
  fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify(pkg));
  fs.writeFileSync(path.join(source, 'update-public.pem'), f.pub);
  fs.writeFileSync(
    path.join(source, 'desktop.js'),
    `
    module.exports = function start(updater) {
      const { app } = require('electron');
      require('node:fs').writeFileSync(require('node:path').join(app.getPath('userData'), 'test-result'), 'update ' + updater.version);
      updater.ready();
      app.exit(0);
    };`,
  );
  const release = await buildRelease({ base: f.root, signingKey });
  const archive = path.join(f.root, 'release', PAYLOAD);
  assert.equal(release.version, pkg.version);
  assert.equal(extractFile(archive, 'update-public.pem').toString(), f.pub);
  assert.equal(listPackage(archive).length, 3);
  for (const file of [META, PAYLOAD]) f.assets.set(file, fs.readFileSync(path.join(f.root, 'release', file)));
  await f.boot().updater.install();
  if (process.env.SJ_BOOKS_ELECTRON_SMOKE === '1') {
    // Run the actual Electron ASAR loader with a temporary isolated profile.
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ ...pkg, version: '0.1.0' }));
    fs.copyFileSync(path.join(__dirname, 'app', 'updater.js'), path.join(source, 'updater.js'));
    fs.writeFileSync(
      path.join(source, 'main.js'),
      "require('electron').app.setPath('userData', " +
        JSON.stringify(f.userData) +
        ');\n' +
        fs.readFileSync(path.join(__dirname, 'app', 'main.js'), 'utf8'),
    );
    fs.writeFileSync(
      path.join(source, 'desktop.js'),
      "module.exports = () => require('electron').app.exit(3);",
    );
    const run = spawnSync(require('electron'), [source], { timeout: 15000, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(fs.readFileSync(path.join(f.userData, 'test-result'), 'utf8'), 'update 0.3.0');
  }
  fs.writeFileSync(path.join(source, 'update-public.pem'), fixture(t).pub);
  await assert.rejects(buildRelease({ base: f.root, signingKey }), /verification/);
});
