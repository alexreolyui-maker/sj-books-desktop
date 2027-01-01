# Windows release

Build on a Mac with Node 22.12 or later. Run these commands from the source root, where `app/`, `brand/` and `win/` are siblings.

```sh
npm ci
npm ci --prefix win --ignore-scripts
npm run --prefix win build
```

Use the setup executable under `win/.build/` only when the command exits successfully. The first build downloads the Windows x64 Electron runtime, the NSIS compiler and the 7-Zip verifier into that folder. Each archive has a pinned SHA-256 checksum. Setup runs offline, installs under `%LOCALAPPDATA%\Programs\SJ Books Preview` for one Windows account, and registers an uninstaller in Installed apps. Uninstall leaves the books and settings in the user's data directory.

The build checks the x64 executable, Electron startup flags, packaged application files, and embedded application archive hash. It extracts the setup executable, compares the bundled files byte for byte, and checks the installer and uninstaller CRCs. These are packaging checks. This build produces unsigned Windows binaries.

## Windows acceptance test before distribution

Use a clean Windows 10 or 11 x64 test account with fictitious data. Record the OS version and installer hash.

1. Disconnect the test machine from the network. Run setup without administrator access, leave the desktop shortcut unchecked and launch from the Start menu. Confirm that no desktop shortcut was created.
2. Complete onboarding. Create a test book, add sample entries, export a CSV and make a backup. Restart SJ Books Preview and check the entries. Restore a copy of the backup and compare totals.
3. While SJ Books Preview is open, try setup again. Confirm the prompt to close SJ Books Preview. Close it, retry setup and select the desktop shortcut. Confirm that the shortcut opens the same books.
4. Quit the app and remove it in Installed apps. Check that the program files and shortcuts are gone and the data directory and exported files remain.
5. Reinstall and confirm that the earlier books open with the same totals.

For public distribution, use a trusted code-signing process and repeat acceptance testing on the signed release. This project does not contain Windows signing credentials.
