'use strict';

// Rebuild from an isolated directory with the exact npm versions below:
// npm install --save-exact jose@6.3.1 esbuild@0.28.2
// node /path/to/sj-books-desktop/scripts/bundle-jose.cjs
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { copyFileSync } = require('node:fs');
const local = createRequire(join(process.cwd(), 'package.json'));
const build = local('esbuild');
const jose = local('jose/package.json');
if (build.version !== '0.28.2' || jose.version !== '6.3.1' || jose.license !== 'MIT') {
  throw Error('Install jose@6.3.1 and esbuild@0.28.2 in the current directory.');
}
const dest = join(__dirname, '../app/vendor');
build.buildSync({
  stdin: {
    contents: 'export { jwtVerify, createLocalJWKSet } from "jose";',
    resolveDir: process.cwd(),
  },
  format: 'cjs',
  target: 'node22',
  platform: 'node',
  bundle: true,
  minify: true,
  banner: { js: '// jose 6.3.1 (MIT), see jose.LICENSE.txt and scripts/bundle-jose.cjs.' },
  outfile: join(dest, 'jose.cjs'),
});
copyFileSync(join(process.cwd(), 'node_modules/jose/LICENSE.md'), join(dest, 'jose.LICENSE.txt'));
