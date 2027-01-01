# SJ Books Desktop roadmap

[Try the preview](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.4.0) · [Request a feature](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feature.yml) · [Contribute a change](../CONTRIBUTING.md)

The desktop application uses separate local books and one operating system account. Its source code and example business are public. Use fictional examples only. The project has no dedicated support staff.

## What the 0.4.0 preview covers

| Area | Working in the desktop app | Open work |
| --- | --- | --- |
| Setup and Today | Ten business presets, custom activity, tool choices, search, jobs to deliver and bill, overdue invoices and cash trend | Additional industry workflows and user testing of the defaults |
| Sales | Quotes, sales orders, delivery orders, invoices, cash receipts, customer credit notes, refunds, offsets and reviewed recurring invoices | Split deliveries and billing, end-to-end returns, additional debit charges using dedicated documents |
| Purchasing | Purchase requests, purchase orders, goods receipts, bills, supplier debit notes, refunds, attachments and reviewed recurring bills | Partial receipts, matching across multiple invoices and dedicated supplier credit documents |
| Stock | Groups, locations, receipt, issue, stock take, adjustment, transfer and assembly, with optional document links | Fractional units, costing and automated valuation entries |
| Contacts | Customers, suppliers, dated statements, editable email drafts and reminders | Shared address book, contact IDs on legacy postings, automatic delivery and delivery history |
| Bank | Single cash book, statement CSV, exact one-to-one matching, cheque and internal transfer register | Multiple bank accounts, posted transfers, split matches, bank feeds |
| Accountant | Journal pairs, monthly templates, checks, trial balance, ageing, audit history, period lock, notes, budgets, asset schedule and PDF pack | Compound journals, posted depreciation, approval roles and a tamper-evident history |
| Company | Activity, terms, print footer, document prefixes, agents, areas, projects, rate conversion, tax code labels and an optional local e-Invoice checklist | Multi-currency posting, automatic tax, official filing, regulatory validation |
| Access | Local team directory, one OS user, local exports, optional folder backups | User authentication, role permissions, concurrent editing, hosted public API and direct cloud integrations |
| Assistance | Offline help, optional ChatGPT plan usage or Claude API connection, review before sending | Test a real account on each platform, document enrollment and limit changes |

## Try one complete order

1. Choose **Wholesale or delivery**. In Quotations enter 10 mugs at 12.50 each for a fictional customer. Create a sales order and then a delivery. Check that none of these three documents changes cash or income.
2. Convert the delivery to an invoice. Check for 125.00 in sales and receivables. Collect 50.00. The receivable should fall to 75.00 and sales should stay at 125.00.
3. Back up and restore a copy. Check the references and balances. A second click on an already converted document must not create another sale.

## High-value contributions

- **Delivery quantities.** Propose a test for dispatching four units now and six later. Define cancellation, returns and a reversed invoice. An eleventh unit should be rejected.
- **Business profiles.** Show one real workflow using fake items. Describe which sections should appear first and which actions should stay out of the way.
- **Independent platform checks.** Install and uninstall using sample data on Windows and Intel Mac. Reopen the same data, restore a copy and compare reports. Keep OS protections enabled.
- **Private collaboration.** A shared service would need a separate design for authentication, permissions, conflicts, exports and offline recovery. Keep local books usable without signing up.

These items are proposals. There are no promised dates. Never publish real records, keys, sign-in links, backups or private screenshots in issues or pull requests.
