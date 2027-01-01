# Contributing to SJ Books Desktop

Open an issue or send a pull request against `main`. For a bug, include the app version and OS, steps using the practice company, expected behaviour and what happened. Replace all real customer, employee and business details with invented examples. Never attach a real backup, database, statement or authentication code.

1. Fork the repository, create a branch and run `npm ci`.
2. Keep each change focused. Add a failing test before changing financial rules. Use integer cents throughout and keep debits and credits equal.
3. Run `npm test`. For desktop changes, also run `npm run smoke` using a graphical session. Record which systems you tested.
4. Include a short explanation and the test results in the pull request. Only submit code, screenshots or assets you have the right to distribute under the relevant license.

## Where things live

| File | Responsibility |
| --- | --- |
| app/ledger.js | Financial rules, replay and double-entry reports |
| app/store.js | SQLite storage, revision checks, backups and practice data |
| app/csv.js | Preview, validation and spreadsheet exports |
| app/ui.js and app/style.css | Desktop interface and lessons |
| app/desktop.js and app/preload.js | Native dialogs, PDF generation and the limited renderer bridge |
| app/main.js and app/updater.js | Installer bootstrap and signed update verification |
| release.mjs | Local release signing |

The maintainer reviews and merges changes. Releases are signed separately. Forks must use their own repository and update keys before distributing binaries.
