# SJ Books Preview 0.2.0

Try the [browser demo](https://alexreolyui-maker.github.io/sj-books-desktop/) or the [separate desktop preview](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.2.0). This project is community maintained. There is no dedicated help desk. Please use sample data and [send feedback](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml) without personal or business information.

## What to test

| Task | Expected result |
| --- | --- |
| Set up a business | Retail suggests Cashier. Services suggests Invoices. Wholesale or delivery suggests Delivery orders and Invoices. Shop and deliveries suggests all three. Other starts with the basic books. |
| Change the business tools | Tools can be selected individually. Turning a tool off hides it and retains its records. Re-enable it in Settings to return. |
| Complete a cash sale | Two items at MYR 12.50 and three at MYR 3.20 cost MYR 34.60. Cash of MYR 50.00 leaves MYR 15.40 in change. Only the sale amount increases cash and income. |
| Make a delivery | The PDF shows quantities and a signature line. The order alone has no effect on the accounts. |
| Invoice the delivery | One linked invoice for MYR 112.80 increases sales by MYR 112.80. The same order cannot be invoiced a second time. A MYR 50 payment leaves MYR 62.80 outstanding. |
| Try offline | Save an expense of MYR 10.55 from an opening balance of MYR 1,000. The remaining MYR 989.45 persists after reopening. |

## Retesting [the original 0.1.0 issues](KNOWN-ISSUES.md)

- Bills numbered 001 from two different suppliers now total MYR 750 payable. Invoice numbers remain unique within a business.
- Two MYR 8.50 purchases in different categories survive a CSV round trip. For separate identical purchases, supply distinct IDs. Keep a complete .sjbooks backup.
- Reimporting MYR 125 over an existing MYR 123 expense with the same ID and reference is blocked. The MYR 123 stays unchanged. Older unreferenced imports have no retained source ID. Check them by hand.
- Opening reversals use the original date. With MYR 10 income and a corrected MYR 130 opening, cash is MYR 140. For an old book with an opening reversed after its first transaction, use the reversal date to replace the opening.
- New backups preserve the practice flag. Old backups never stored it. Restored old practice books therefore look like ordinary businesses.
- Suggested filenames avoid Windows device names. This was tested with a simulated dialog.

## Verification and limits

The preview passed 60 automated tests, a desktop walkthrough and a sales walkthrough. Tests used independent local profiles with fictional data. The signed update tests use temporary keys and simulated releases. In separate runs, reconnect, automatic checks, offline entry and restart, cancelling an update, and disabling checks were tested with a simulated network. There has been no production rollout of this preview.

The universal Mac app launched locally on Apple silicon. Its ad hoc signature passed the local integrity check, but the distribution check failed for missing notarization. The unsigned Windows package was extracted and checked, including the uninstaller checksum. Both installers contain the same 23 application files. Native Windows installation and Intel Mac execution are still unverified.

This preview supports single-user local books. Cashier handles cash and receipts. It does not connect to payment terminals or manage stock. There is no statutory tax calculation or e-invoice submission. Use separate computer accounts to limit access. CSV is for transfers. Use a full backup to retain delivery orders, cash details and linked payments.

## For contributors

Run `npm ci`, `npm test`, `npm run smoke` and `npm run smoke:sales`. The two desktop checks need a graphical session. See [build notes](BUILD.md) for packaging and [contribution guidance](../CONTRIBUTING.md) for pull requests.
