// From the directory containing this script:
// SJ_BOOKS_SIGNING_KEY=/absolute/path/to/private.pem node release.mjs
// Put both output files on the same public GitHub release tagged vX.Y.Z.
// This command only builds assets. It never uploads files or generates keys.
import { createPrivateKey, sign } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPackage, extractFile } from '@electron/asar';
import updater from './app/updater.js';

const { metadata, signedBytes, verifyManifest, META, PAYLOAD } = updater;

function inspect(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.name.startsWith('.') || entry.isSymbolicLink())
      throw new Error('Unexpected hidden file or symlink in app.');
    if (entry.isDirectory()) {
      inspect(file);
      continue;
    }
    if (
      !entry.isFile() ||
      (!/\.(?:js|cjs|json|html|css|svg|txt|woff2|png|ico)$/i.test(entry.name) &&
        entry.name !== 'update-public.pem')
    )
      throw new Error('Unexpected file in app: ' + entry.name);
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(readFileSync(file, 'latin1'))) {
      throw new Error('Refusing to package a private key.');
    }
  }
}

export async function buildRelease({ base, signingKey }) {
  if (!signingKey || !path.isAbsolute(signingKey))
    throw new Error('Set SJ_BOOKS_SIGNING_KEY to an absolute private PEM path outside app and release.');
  const source = realpathSync(path.join(base, 'app'));
  const output = path.join(base, 'release');
  mkdirSync(output, { recursive: true });
  const keyFile = realpathSync(signingKey);
  if ([source, realpathSync(output)].some((dir) => keyFile.startsWith(dir + path.sep))) {
    throw new Error('Keep the signing key outside app and release.');
  }
  const key = createPrivateKey(readFileSync(keyFile));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Use an Ed25519 signing key.');
  const runtime = JSON.parse(readFileSync(path.join(base, 'package.json'), 'utf8')).devDependencies.electron;
  const electronMajor = Number(runtime.split('.')[0]);
  inspect(source);
  const stage = mkdtempSync(path.join(output, '.stage-'));
  try {
    const archive = path.join(stage, PAYLOAD);
    await createPackage(source, archive);
    const pkg = JSON.parse(extractFile(archive, 'package.json').toString('utf8'));
    if (pkg.name !== 'sj-books' || !extractFile(archive, 'desktop.js').length)
      throw new Error('Invalid desktop package.');
    const publicKey = extractFile(archive, 'update-public.pem');
    const m = metadata(pkg.version, electronMajor, readFileSync(archive));
    m.signature = sign(null, signedBytes(m), key).toString('base64');
    const bytes = Buffer.from(JSON.stringify(m, null, 2) + '\n');
    verifyManifest(bytes, publicKey, electronMajor);
    writeFileSync(path.join(stage, META), bytes);
    renameSync(archive, path.join(output, PAYLOAD));
    renameSync(path.join(stage, META), path.join(output, META));
    return m;
  } finally {
    rmSync(stage, { force: true, recursive: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const m = await buildRelease({ base: import.meta.dirname, signingKey: process.env.SJ_BOOKS_SIGNING_KEY });
  console.log(
    'Signed ' +
      m.repository +
      ' v' +
      m.version +
      ' in release/ (' +
      m.size +
      ' bytes). Upload ' +
      META +
      ' and ' +
      PAYLOAD +
      ' together.',
  );
}
