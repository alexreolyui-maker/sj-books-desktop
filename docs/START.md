# Your first day in SJ Books Desktop

[Download Preview 0.4.0 for Windows or Mac](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.4.0) · [Try a practice invoice in your browser](https://alexreolyui-maker.github.io/sj-books-desktop/#challenge)

Use fictional examples. The preview is intended for testing. On Windows 10 or 11 x64, run the Setup.exe. On macOS 13 or newer, open the universal DMG and drag SJ Books Preview to Applications. Windows signing and Apple notarization are still missing. Keep your operating system protections enabled. If installation is blocked, use the browser demo instead.

**Already using a preview?** Back up each business and close the app before replacing it. On first packaged launch, 0.4 copies the previous 0.2 or 0.3 database to a separate workspace if it finds one. Changes in the two copies will diverge. Keep the originals. Earlier apps cannot read 0.4 backups.

## 1. Start with your type of business

Choose **Try a practice company** to explore a fictional studio, or **Set up a business** to start a new test book. Enter a name and choose one base currency. This currency is fixed for that book. Set the date of any opening balance on or before the first posting.

Choose **Nature of business**. Enter your activity in your own words. The checkboxes are suggestions. For example, a print shop that sells at a counter and delivers wholesale orders can turn on all three sales tools.

![Business setup showing a print business and suggested tools](assets/nature.png)

## 2. Decide how to get help

- **Offline guide** starts with local bookkeeping. Open Assistant at any time for built-in help.
- **ChatGPT** opens Assistant after creation. Select **Continue with ChatGPT**, review the plan permissions in your browser and return to the app. Live account approval is still unverified.
- **Claude** uses a workspace API key with separate billing. You can also copy your question and paste it on the provider’s website.

Try **Help set up my business**. Read the question. Totals are optional and the assistant cannot edit your books. Saved connections can be used from any book under this computer account. [Read the privacy and setup guide](ASSISTANT.md).

![Optional assistant setup using a practice company](assets/assistant.png)

## 3. Find your daily work

**Today** changes with your choices. A delivery business sees orders waiting for dispatch and unbilled deliveries. A cash counter can go straight to a sale. Search by name, reference, item or tool with **Ctrl+K** on Windows or **⌘K** on Mac. Choose **More** to see all tools. Use the business name above the sidebar area to switch books and the profile at the top right to change Settings.

![Today view for a fictional studio with delivery tools turned on](assets/overview.png)

## 4. Try a sale and check the result

| If your customer… | Try this |
| --- | --- |
| Pays immediately | Open **Cashier → New cash sale**. Enter two units at 12.50 each. Receive 30.00 and check the change is 5.00. |
| Pays later | Save an invoice for 350.00. **Record payment** for 150.00. Look in **Collect** or **Reports → Outstanding** for 200.00 still due. |
| Needs goods first | In **More → Quotations**, enter a quote, create a sales order, then a delivery order. Save the price-free slip. Convert the delivery to an invoice once. |
| Pays regularly | Create a repeating invoice template. Review the next occurrence before posting it. |

Use **Record payment** for an existing invoice. Adding a cash sale for the same payment would overstate income.

## 5. Receive and count items

In **More → Purchase requests** create a request, then a purchase order, goods receipt and bill. The bill creates an amount owed to the supplier. Attach a PDF, PNG or JPEG from **Bills inbox & attachments**. Reconcile its payment separately.

In **Stock**, create an item with a code, location and opening quantity. In **Stock movements**, record the physical receipt or dispatch and choose a matching document line if applicable. Enter each physical movement once. A delivery and its invoice represent the same dispatch. Check physical quantities after a cancellation or reversal.

![Fictional stock list with group, unit and quantity](assets/stock.png)

## 6. Go over the numbers

Open **Bank** to match a comma-separated statement with date and amount columns. Use dates like 2027-01-05 and signed amounts in your book currency. A statement row matches a single cash movement. Review unmatched movements and check the closing balance. The app currently combines cash and bank in one ledger account.

Open **Accountant** for checks, audit history, manual journal entries and month end. Save a PDF auditor pack and a backup. **Month end & lock** can prevent postings on or before a date. Anyone with access to the same computer account can reopen the period with a reason.

## 7. Keep a recovery copy

Open **Import & export → Save backup**. Store the unencrypted file privately. Use **Choose backup** to restore a separate copy and compare the balances. Optional folder backups save the active book after changes at most once per day while the app runs. A folder you already sync can be used, subject to your own sync app and sharing settings.

For a spreadsheet, use **Choose CSV** for the [sample format](transactions.csv) or **Map a CSV** for a different export. Review rows and duplicates before importing. A CSV cannot restore the complete book.

[Testing limits](PREVIEW-0.4.md) · [Roadmap and outstanding work](ROADMAP.md) · [Report a problem with fictional details](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml)
