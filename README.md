# SJ Books Desktop

Free, open-source bookkeeping for small businesses on Windows and Mac. Work offline without an account.

[Try the 30-second invoice demo](https://alexreolyui-maker.github.io/sj-books-desktop/#challenge) · [Give tester feedback](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml)

**Preview 0.3.0 · Use fictional data only.** Choose the tools you need for each business. Turn on Cashier for paid sales, Invoices for customers who pay later, or Delivery orders for goods you dispatch before billing. Combine any of them in Settings.

[Download the preview for Windows or Mac](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.3.0) · [Illustrated sales guide](docs/assets/SJ-Books-0.2.0-Quick-Start.pdf) · [New assistant guide](docs/ASSISTANT.md) · [Preview checks](docs/PREVIEW-0.3.md)

![Cash sale and change in the fictional Juniper Bakehouse example](docs/assets/cashier.png)

## Install

- **Windows 10 or 11, x64.** Run the setup executable, choose whether to add a desktop shortcut and launch SJ Books Preview from the Start menu.
- **macOS 13 or later, Intel or Apple silicon.** Open the disk image, drag SJ Books Preview to Applications and open the app from there.

**Back up each business before installing.** This replaces the 0.2.0 preview and shares its data folder. It installs separately from 0.1.0. Keep original backups. Preview can restore old backups, but 0.1.0 cannot restore new ones. [Read about the older version’s issues](docs/KNOWN-ISSUES.md). The Windows installer is unsigned. The Mac app has a local ad hoc signature and has not been notarized by Apple. Your operating system may warn or block installation. Only use downloads you trust. Check the file hash against SHA256SUMS.txt on the release page. Keep OS protections enabled.

## Try it in five minutes

1. Choose **Try a practice company**, then **Tutorials → Create your first invoice → Practice an invoice**.
2. Review the sample invoice for 350.00 and select **Save invoice**. Use **Save PDF** for a copy.
3. Select **Record payment**, enter 150.00, then save. The invoices list shows 200.00 outstanding.
4. Open **Reports**. Compare Profit & loss with the Balance sheet and follow the entries in the Journal.
5. Under **Import & export**, back up the sample company. Restore a copy and compare its balances with the original.

The practice business is separate from real books. Any changes to practice data stay on this computer. The ten in-app lessons also cover bills and expenses, corrections, CSV imports and recovery.

## Get help with a task

Open **Assistant → Local guide** for seven offline topics. Try “How do I invoice a delivery?” or check totals in the practice business.

For a custom answer, choose **ChatGPT** with an eligible plan or **Claude** with your own separately billed Anthropic Developer API key. The online connections are optional. You can also copy a question and paste it into the provider’s website. [Read the assistant guide](docs/ASSISTANT.md) before connecting.

**The assistant is read-only.** Review each in-app question before sending. Totals start off and you choose whether to share them for that question. The provider receives the approved text and SJ Books instructions. Never enter private information. Anyone using the same computer account can use its saved connections across businesses.

![Local guide with fictional balances for Maple Studio](docs/assets/guide.png)

## Try a delivery

Choose **Shop and deliveries** when creating a test business. Save a delivery order with a customer and items, then choose **Save PDF** for a slip without prices. Choose **Create invoice** to post the sale once and **Record payment** on the invoice to collect it.

![Delivery slip and invoice action](docs/assets/delivery.png)

## Bring data in and take it out

In **Import & export**, choose the [sample CSV](docs/transactions.csv). Use fictional rows for testing. Use UTF-8, comma-separated columns, YYYY-MM-DD dates and positive amounts with at most two decimals. Each file can have up to 2,000 rows and 2 MiB.

| Type | What it records | Additional fields |
| --- | --- | --- |
| income | Money received immediately | Party and category are optional |
| expense | Money paid immediately | Party and category are optional |
| invoice | Sale on credit | Party and unique invoice reference |
| bill | Purchase on credit | Party and a reference unique to this supplier |
| opening | Opening cash and bank balance | One active opening on or before the first transaction |

The preview flags likely duplicates and blocks import until invalid rows are corrected. For identical purchases, use separate IDs or references. A conflicting ID or reference can block the import. Import posts the accepted rows together. Enter payments from the related invoice or bill. To correct a posting, open it under Transactions and reverse it with a reason.

Export transactions and reports to CSV or save individual documents and reports as PDFs. **Save backup** preserves all entries and payment links in a single `.sjbooks` file. Keep a secure copy away from the computer. **Restore** checks the file and opens a new business without overwriting an existing one. A spreadsheet alone cannot recover linked payments, reversals, delivery orders and itemized cash receipts.

![Import, export and recovery tools](docs/assets/import-export.png)

## What this beta covers

- One user working locally, multiple independent business books and one two-decimal base currency per business.
- One combined cash and bank account, sales and expense categories, receivables, payables and opening equity.
- Whole-number invoice and bill quantities, partial payments, dated reversals, automatic journal entries and five date-filtered reports.
- Integer monetary arithmetic. Sales on credit count as income on the invoice date. The linked payment reduces the outstanding balance without recognizing income twice. Bills use the corresponding expense treatment.

This beta is for evaluation with sample data. It has no multi-user sync, separate access controls within one OS account, bank feeds, inventory, payroll, statutory tax calculations or electronic filing. It does not connect to a hosted accounting service. The current storage limit is 48 MiB per business.

## Privacy and updates

Books, exports and backups are **unencrypted** at the application level. Anyone with access to the same operating system account can open all local businesses. Use separate computer accounts for different users and protect backups. The app stores its SQLite database under the operating system's application data directory for SJ Books.

This preview is a separate manual download. It does not roll out to existing installations. Automatic checks are on by default in Preview, at startup, on reconnect and every 12 hours while online. Use **Settings** to disable checks or choose **Check for updates**. The app continues to work offline. The check contacts GitHub for a signed release manifest. It sends no accounting records. If a compatible version is available, back up, review the update and select **Install and restart**. Only an update signed with the maintainer's release key will load. Changes to the runtime, installer or trust key require a new installer. Community pull requests do not update installed apps.

## Help shape the next version

[See the roadmap](docs/ROADMAP.md) · [Suggest a feature](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feature.yml) · [Contribute code or examples](CONTRIBUTING.md)

SJ Books Desktop is an independent offline app. The public repository contains the desktop code and demo. We welcome help with quotations, sales orders, contact statements and stock movements. A fictional example and the balances you expect are a useful starting point. The project has no dedicated support team.

## Develop and contribute

Use Node.js 22.13 or later with npm. Run these commands in a fresh checkout.

```sh
npm ci
npm test
npm start
```

Run `npm run smoke` and `npm run smoke:sales` on a graphical desktop for the cashier, delivery, sample invoice, PDF, payments, import, backup, restore and reopen checks. Run `npm run smoke:assistant` for the offline provider simulations. The tests use temporary profiles under `check-*`. On macOS, `SJ_BOOKS_ELECTRON_SMOKE=1 npm test` also launches an Electron fixture to test a signed update.

See [contributing](CONTRIBUTING.md), [release builds](docs/BUILD.md) and [security reporting](SECURITY.md). Please use fictional data in issues and pull requests.

## License

The desktop project is distributed under the [MIT license](LICENSE). Included third-party components retain [their own licenses](THIRD_PARTY.md).
