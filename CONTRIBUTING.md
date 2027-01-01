# Contributing to SJ Books Desktop

The [roadmap](docs/ROADMAP.md) lists open design questions and starter tasks. A small test, a clearer tutorial or a reproducible problem report can be as helpful as new code. This project is community maintained and has no dedicated support team. Review and release dates depend on contributor availability.

**Use fictional data only.** Issues, pull requests and their attachments are public. Never share real documents, databases, backups, personal details, chat histories, credentials or signing keys. Check screenshots and logs for account names and local paths. Follow [security reporting guidance](SECURITY.md) for sensitive problems.

## Pick a contribution

- [Report a bug](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=bug.md) with the version, platform, practice steps, expected result and actual result.
- [Suggest a feature](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feature.yml) with a fictional example. For a document workflow, say which step changes the books and what a repeated action should do.
- [Send preview feedback](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml) about setup, usability or a confusing step.

## Make a focused change

1. Fork the project, create a branch from `main` and install dependencies with `npm ci`. Use Node.js 22.13 or newer with npm. Run `npm start` to open the desktop app.
2. Reproduce the task with the practice company or a new fictional business. For a bug, add a test that demonstrates the failure before making the fix.
3. Keep money in integer cents, debits and credits equal, and linked actions safe to repeat. Check what happens on cancellation, failed saves and restart. Preserve older books and test backup restoration after storage changes.
4. Keep bookkeeping usable offline. Optional online assistance must stay read-only. Use simulated provider responses in tests. Never give a model access to posting actions or pass an entire book as context.
5. Run the relevant checks below. Open a pull request against `main` using the [review template](.github/PULL_REQUEST_TEMPLATE.md). Include the results and any missing coverage. Only submit work you have the right to distribute under the [project license](LICENSE).

## Choose the relevant checks

Run commands from the project root. Desktop walkthroughs need a graphical session. Use a separate test environment and fictional data.

| Command | What it checks |
| --- | --- |
| `npm test` | Automated tests for financial rules, storage, CSV transfers, sales workflows, update checks and assistant modules present in the checkout |
| `npm run smoke` | Practice invoice, PDF, partial payment, CSV import, backup, restore and reopening |
| `npm run smoke:sales` | Business presets, cashier change, delivery slips, invoice conversion, cancellation and recovery |
| `npm run smoke:assistant` | Read-only assistant walkthrough in the 0.4.0 preview |

The [0.2.0 preview](docs/PREVIEW.md) predates the assistant. Its checkout does not include the assistant command. For a small change, run a focused test such as `node --test ledger.test.js` while developing, then run the broader checks before submitting. Say whether you tried the source app or a packaged installer. Record any platforms you could not test.

The [build guide](docs/BUILD.md) lists the other walkthroughs. In particular, run `npm run smoke:workspace` for business type, setup, locks and navigation changes.

## Where things live

| Module | Responsibility |
| --- | --- |
| `app/nature.js`, `app/workspace.js` | Business presets, Today, search and navigation |
| `app/documents.js` | Sales and purchasing documents, conversions and schedules |
| `app/directory.js` | Contacts, statements, physical stock and movement links |
| `app/finance.js`, `app/review-ui.js` | Bank reconciliation, ageing, budgets, accountant checks and PDF pack |
| `app/controls.js` | Locks, notes, attachments and document defaults |
| `app/catalog.js`, `app/mail.js` | Company registers, document tags and email drafts |
| `app/upgrade.js`, `app/backup-folder.js` | Migration and folder backup copies |
| `app/mapping.js` | Mapping accounting exports to the transaction CSV format |
| `app/ledger.js` | Money, dates, double-entry posting, reversals and reports |
| `app/workflows.js` | Configurable sales tools, delivery links, cash receipts and item validation |
| `app/store.js` | SQLite storage, revision checks, practice books, backups and restores |
| `app/csv.js` | Import preview, duplicates, conflict detection and spreadsheet exports |
| `app/ui.js`, `app/sales-ui.js`, `app/style.css` | Desktop views, tutorials, cashier and delivery forms |
| `app/desktop.js`, `app/preload.js` | Native dialogs, PDF generation and communication between the interface and main process |
| `app/aid.js` | Offline lessons, assistant instructions and the optional totals-only summary |
| `app/ask-ui.js` | Assistant interface |
| `app/ai-vault.js` | OS-protected provider credentials outside company backups |
| `app/assistant.js` | Boundary between the desktop app and optional online providers |
| `app/chatgpt.js`, `app/claude.js` | Provider-specific connections |
| `app/main.js`, `app/updater.js` | Startup, signed update verification and fallback |
| `release.mjs` | Local release signing |

The assistant modules belong to the 0.3.0 work. The shipped 0.2.0 preview already supports delivery orders linked to invoices. Quotations and sales orders are [proposed additions](docs/ROADMAP.md).

## Distribution

A merged pull request does not update installed apps. Maintainers review and sign releases separately. Forks distributing binaries need their own app identity, repository and update keys. See the [build guide](docs/BUILD.md) and [Windows acceptance checks](win/README.md).
