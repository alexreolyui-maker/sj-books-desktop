# SJ Books Desktop

Free, open-source bookkeeping for small businesses on Windows and Mac. Work offline without an account.

[Try the 30-second invoice demo](https://alexreolyui-maker.github.io/sj-books-desktop/#challenge) · [Give tester feedback](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml)

**Use fictional data only.** In 0.1.0, imports can skip valid bills or expenses and count corrections twice. A late reversal can prevent replacing an opening balance. [Read the known issues](docs/KNOWN-ISSUES.md).

**Beta 0.1.0** · [Download for Windows x64](https://github.com/alexreolyui-maker/sj-books-desktop/releases/download/v0.1.0/SJ-Books-0.1.0-Windows-x64-Setup.exe) · [Download for Mac](https://github.com/alexreolyui-maker/sj-books-desktop/releases/download/v0.1.0/SJ-Books-0.1.0-Mac-Universal.dmg) · [Illustrated guide](docs/SJ-Books-Quick-Start.pdf) · [All releases and checksums](https://github.com/alexreolyui-maker/sj-books-desktop/releases)

![Overview of the fictional Maple Studio practice company](docs/overview.png)

## Install

- **Windows 10 or 11, x64.** Run the setup executable, choose whether to add a desktop shortcut and launch SJ Books from the Start menu.
- **macOS 13 or later, Intel or Apple silicon.** Open the disk image, drag SJ Books to Applications and open the app from there.

The beta is for evaluation. The Windows installer is unsigned. The Mac app has a local ad hoc signature and has not been notarized by Apple. Your operating system may warn or block installation. Only use downloads you trust. Check the file hash against SHA256SUMS.txt on the release page. Keep OS protections enabled.

## Try it in five minutes

1. Choose **Try a practice company**, then **Tutorials → Create your first invoice → Practice an invoice**.
2. Review the sample invoice for 350.00 and select **Save invoice**. Use **Save PDF** for a copy.
3. Select **Record payment**, enter 150.00, then save. The invoices list shows 200.00 outstanding.
4. Open **Reports**. Compare Profit & loss with the Balance sheet and follow the entries in the Journal.
5. Under **Import & export**, back up the sample company. Restore a copy and compare its balances with the original.

The practice business is separate from real books. Any changes to practice data stay on this computer. The eight in-app lessons also cover bills and expenses, corrections, CSV imports and recovery.

## Bring data in and take it out

In **Import & export**, choose the [sample CSV](docs/transactions.csv). Use fictional rows for testing. Use UTF-8, comma-separated columns, YYYY-MM-DD dates and positive amounts with at most two decimals. Each file can have up to 2,000 rows and 2 MiB.

| Type | What it records | Additional fields |
| --- | --- | --- |
| income | Money received immediately | Party and category are optional |
| expense | Money paid immediately | Party and category are optional |
| invoice | Sale on credit | Party and unique invoice reference |
| bill | Purchase on credit | Party and unique bill reference |
| opening | Opening cash and bank balance | One active opening on or before the first transaction |

The preview flags likely duplicates and blocks import until invalid rows are corrected. For identical cash purchases, use different references. Import posts the accepted rows together. Enter payments from the related invoice or bill. To correct a posting, open it under Transactions and reverse it with a reason.

Export transactions and reports to CSV or save individual documents and reports as PDFs. **Save backup** preserves all entries and payment links in a single `.sjbooks` file. Keep a secure copy away from the computer. **Restore** checks the file and opens a new business without overwriting an existing one. A spreadsheet alone cannot recover linked payments and reversals.

![Import, export and recovery tools](docs/import-export.png)

## What this beta covers

- One user working locally, multiple independent business books and one two-decimal base currency per business.
- One combined cash and bank account, sales and expense categories, receivables, payables and opening equity.
- Whole-number invoice and bill quantities, partial payments, dated reversals, automatic journal entries and five date-filtered reports.
- Integer monetary arithmetic. Sales on credit count as income on the invoice date. The linked payment reduces the outstanding balance without recognizing income twice. Bills use the corresponding expense treatment.

This beta is for evaluation with sample data. It has no multi-user sync, separate access controls within one OS account, bank feeds, inventory, payroll, statutory tax calculations or electronic filing. It does not connect to a hosted accounting service. The current storage limit is 48 MiB per business.

## Privacy and updates

Books, exports and backups are **unencrypted** at the application level. Anyone with access to the same operating system account can open all local businesses. Use separate computer accounts for different users and protect backups. The app stores its SQLite database under the operating system's application data directory for SJ Books.

In **Settings**, choose **Check for updates** or turn on automatic checks at launch. The check contacts GitHub for a signed release manifest. It sends no accounting records. If a compatible version is available, back up, review the update and select **Install and restart**. Only an update signed with the maintainer's release key will load. Changes to the runtime, installer or trust key require a new installer. Community pull requests do not update installed apps.

## Develop and contribute

Use Node.js 22.13 or later with npm. Run these commands in a fresh checkout.

```sh
npm ci
npm test
npm start
```

Run `npm run smoke` on a graphical desktop for the sample invoice, PDF, payments, import, backup, restore and reopen checks. The test uses a temporary profile under `check-*`. On macOS, `SJ_BOOKS_ELECTRON_SMOKE=1 npm test` also launches an Electron fixture to test a signed update.

See [contributing](CONTRIBUTING.md), [release builds](docs/BUILD.md) and [security reporting](SECURITY.md). Please use fictional data in issues and pull requests.

## License

The desktop project is distributed under the [MIT license](LICENSE). Included third-party components retain [their own licenses](THIRD_PARTY.md).
