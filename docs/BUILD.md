# Build and release SJ Books Desktop

Run the following commands from the repository root on macOS with Node.js 22.13 or later, npm, Xcode command line tools, Python and uv installed. First builds download the pinned Electron runtime and packaging tools. The app itself works offline.

```sh
npm ci
npm ci --prefix win --ignore-scripts
npm test
npm run smoke
npm run smoke:sales
npm run smoke:assistant
npm run smoke:documents
npm run smoke:directory
npm run smoke:finance
npm run smoke:review
npm run smoke:mail
npm run smoke:mapping
npm run smoke:workspace
npm run mac
npm run windows
```

The universal Mac disk image is under `build/`. The x64 Windows setup program is under `win/.build/`. The Mac build uses an ad hoc signature. The Windows build has no publisher signature. See [Windows packaging and manual acceptance checks](../win/README.md). Test both installers, including uninstall and recovery, on their target operating systems before recommending production use.

The icon source is `brand/mark.svg`. Run `node brand/build.mjs` on macOS to regenerate ICNS, ICO and PNG variants. Run `node icons.mjs` to regenerate the local Lucide subset. The font, CSV library and third-party notices are checked in alongside their licenses. The bundled jose dependency can be regenerated with the pinned versions and separate working directory described in [the bundle script](../scripts/bundle-jose.cjs).

## Publishing a preview

Versions 0.2.0 and 0.3.0 share a database. Packaged 0.4.0 creates `workspace.sqlite` from `businesses.sqlite` once. It leaves the earlier file intact. Do not distribute this as a signed in-place update. Use a temporary user-data directory when developing. Version 0.4.0 builds **SJ Books Preview** with a separate program name, platform identifiers and data folder. Use a GitHub prerelease with the installers, checksum file, illustrated guide and sample CSV. Leave the latest stable release and its signed update assets unchanged. Never promote this preview as an in-place update for 0.1.0. New backups use schema 3 and can only be restored by this version or a compatible successor. Use a separate GitHub prerelease for this generation as well.

## Releasing a future compatible update

1. Review the changes, run tests and bump the numeric version in `app/package.json`, the root package and the Windows package. Regenerate the corresponding npm lockfiles. Keep the data format readable by the previous installer in case it needs to start after a failed update.
2. Build installers from the reviewed checkout. Keep all private keys outside the project. The release signing command accepts an absolute path to the maintainer's Ed25519 private PEM and verifies the result against the public key in the application.
3. Run `SJ_BOOKS_SIGNING_KEY=/absolute/path/to/release-key.pem npm run release:sign` locally. A signing key is unnecessary for development and tests.
4. Create a draft GitHub release with tag `vX.Y.Z` at the reviewed commit. Attach both installers, the current guide, a SHA-256 checksum file, `release/sj-books-update.asar` and `release/sj-books-update.json`. Check the draft asset list and hashes before publishing.
5. Publish as the latest release for automatic checks to see it. Verify the update on a test installation and compare pre-update and post-update reports. Avoid replacing assets after publishing. If a release has a problem, publish a corrected, higher version.

The signed manifest pins the application name, source repository, numeric version, bootstrap API, Electron major, payload size and SHA-256 hash. The desktop bootstrap verifies the signature and bytes again at startup. An interrupted update stays staged. If an installed update cannot open the first window, the startup marker causes a fallback to the bundled app on the next launch. Compatible updates replace application code only. Electron and the bootstrap remain part of the installer.

For an independent fork, change the application name, user-data location, bundle identifiers, update repository, project links, installer names and signing key before distributing. Use an independent key pair. Never put a private key in Git or a public build artifact.
