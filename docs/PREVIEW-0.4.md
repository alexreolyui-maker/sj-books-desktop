# SJ Books Preview 0.4.0 test notes

[Start with a sample business](START.md) · [Download the installers](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.4.0) · [Review remaining work](ROADMAP.md)

**For evaluation with fictional data.** This is a separate GitHub prerelease. It does not replace the signed update delivered to existing installations. Close the app and make a separate backup of each earlier business before installing.

## What passed

- 226 automated tests on macOS with the Electron update fixture enabled. All passed. Coverage included balanced postings, backdated settlements, contra reversals, locks, imports, calibration of payment schedules, backup integrity and revision conflicts.
- Ten Electron walkthroughs in temporary profiles. They covered invoices and PDFs, setup and sales, AI consent, document chains, stock and statements, bank reconciliation, accountant review, email files, CSV mapping and workspace navigation. Under heavy system load one PDF wait exceeded 6.5 seconds. The full sales walkthrough passed again with a longer wait, including checking the bytes of the saved receipt and delivery PDFs.
- All ten business presets, separate setup paths for ChatGPT and Claude, search, theme switching and 43 destinations from More at 944 × 660. A dated lock rejected an expense. Turning off scheduled copies left an existing snapshot intact.
- A quotation converted through an order and delivery into one invoice. A purchase request converted through a purchase order and goods receipt into a bill. Reversing the posted document preserved the original links. Contacts and stock were tested with fictional businesses and locations.
- The macOS universal disk image verified. The packaged app launched using an isolated profile on Apple silicon. The Windows x64 installer was extracted and 74 files and its uninstaller were verified. Each package contained 51 application files matching the source build.

## What still needs verification

- **Installation.** The Mac app carries an ad hoc signature. It failed the Apple distribution check due to missing notarization. Native Intel behavior is unverified. The Windows installer is unsigned. Setup, startup, uninstall and recovery have not been exercised on Windows. Keep operating system protections enabled.
- **Provider accounts.** An anonymous authorization request reached the ChatGPT login redirect. In-app walkthroughs used simulated credentials, responses and keychain behavior. Real account consent, plan eligibility, keychain prompts, token renewal and charged usage remain unverified. No business data was sent to an AI provider during testing.
- **Platform integration.** Email drafts are local files for review. Their behavior in each email client may differ. A backup folder can be synced by a separate application. No external cloud sync or email delivery was tested.
- **Financial scope.** These checks do not establish regulatory compliance or suitability for production books. Stock quantities, the depreciation schedule and reference rates do not automatically post entries. A local team list is informational. All users of one operating system account can open its businesses and use its saved AI connections.
- **Migration.** Database tests used synthetic earlier workspaces, including uncheckpointed changes in SQLite WAL mode. Version 0.4 creates its own database once from the previous preview if available. It cannot see subsequent changes in the old database. The new backup schema is 3. Older apps cannot restore it.

See [how to repeat the checks](BUILD.md). Report issues using [fictional examples](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml). Keep books, attachments, login links and secrets out of public issues.
