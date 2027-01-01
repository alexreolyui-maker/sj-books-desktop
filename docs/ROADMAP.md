# SJ Books Desktop roadmap

The first priority is a sales workflow that a small business can configure and use offline. A shop should still be able to take cash in one step. A wholesaler may need to quote, confirm an order, deliver goods and invoice later.

These are proposals for discussion. There are no target dates or commitments. The project is community maintained and has no dedicated support team. **Use fictional data only** in previews, tests, screenshots and public discussions.

## Where the app stands

| Version | Scope |
| --- | --- |
| [0.2.0 desktop preview](PREVIEW.md) | Shipped with separate local books and configurable Cashier, Invoices and Delivery orders. A delivery slip hides prices. Converting the delivery creates one linked invoice. The app also handles bills, partial payments, reversals, reports, CSV transfers and full backups. |
| [0.3.0 desktop preview](ASSISTANT.md) | Adds a read-only guide with offline answers and optional online assistance. An optional summary covers totals and counts for the selected business. An answer cannot post an entry, approve a payment or change a book. |
| Proposed work below | Quotes, sales orders, contact records, stock control, purchase orders, bank reconciliation, period locks and shared team access are outside the 0.3.0 feature set. The assistant does not add those accounting functions. |

Local books currently use one computer account, one two-decimal currency per business and one combined cash and bank balance. Businesses are separate in the app, but anyone using that computer account can open them.

## First priority · From quotation to payment

Build on the existing **Delivery order → Invoice** link. Let each business select the stages it needs in Settings. Turning a stage off should preserve old documents and links. Keep direct cash sales, direct invoices and deliveries without an earlier order available.

| Proposed path | What should happen | What changes in the books |
| --- | --- | --- |
| Quotation → Sales order | Keep the quoted items, agreed prices and customer. Show the source reference on the order. Preserve declined and expired quotes. | Neither document posts income or cash. |
| Sales order → Delivery order | Bring forward the confirmed quantities. Show how many units remain to deliver. Keep prices off the delivery slip. | Dispatch alone creates no sale or receivable. Stock tracking would need separate movement rules. |
| Delivery order → Invoice | Keep the existing link to one invoice. Check the dates and amounts before posting. Reopening or retrying must never create a second invoice. | Record revenue and the receivable once. |
| Invoice → Payment | Use the existing payment action. Keep the unpaid amount visible after a partial payment. | Increase cash and reduce the receivable by the payment amount. |

**A first contribution could cover one complete order.** Use a fictional order for 10 mugs at 12.50 each. The quotation, order and delivery should leave cash, income and receivables unchanged. Invoice the delivery and check for 125.00 in sales and receivables. Receive 50.00 and check for 75.00 still due. Restart, restore a backup into a second book and verify that every link survives.

Consider split deliveries separately. For example, dispatch four mugs and then six. Define how cancellation, returns and a reversed invoice affect the remaining quantity before implementing them. A retry must never deliver an eleventh mug.

## Other proposals

| Area | A small first step | A useful check |
| --- | --- | --- |
| Contacts and customer statements | Add a customer or supplier record per business. Give each contact a stable identity and keep past document details intact. | Separate two customers with the same display name. A dated statement should reconcile opening balance, invoices, receipts, reversals and closing balance. |
| Inventory | Record item codes, locations, receipts, dispatches, returns and adjustments. Decide when each movement occurs before introducing costing. | Starting with 10 units, dispatching 4 and receiving 1 return leaves 7. Invoicing the dispatch must not remove another 4. |
| Purchasing | Link purchase orders and goods received to the existing supplier bill and payment. Track outstanding quantities. | Receive part of an order. Show what remains and prevent a second bill for the same receipt. |
| Bank reconciliation | Define separate cash and bank accounts, then match imported statement rows to posted entries. Start with a local file. | Reimporting the same statement must preserve existing matches. Show unmatched rows and the difference from the closing balance. |
| Accountant tools | Add receivables and payables ageing with dated detail behind the totals. | The ageing buckets must sum to the corresponding balance sheet account on the same date. |
| Audit history and period locks | Record changes and reasons. Define who can close or reopen a period and which dates a lock protects. | Try manual entry, import, payment, reversal and delivery conversion in a locked period. Each rejected action must leave the book unchanged. |
| Team access | Document a design for user identity, business permissions, concurrent edits, offline conflicts and recovery before adding shared writes. | A user allowed to read one business must not be able to edit it or view another business through reports, backups or assistant context. |
| Optional integrations | Propose one connector at a time. Define what leaves the device, how consent works, how to disconnect and what happens offline. | A cancelled or failed request must preserve the local book. Test with a simulated provider and no real credentials. |

## Start small

- **Documentation** · Add a short tutorial showing how a fictional delivery becomes a single invoice. Include the expected balances.
- **Tests** · Add a case that changes enabled tools, reopens a book and checks links after a restore.
- **Design** · Sketch a quotation with accepted, declined and expired states. Show what happens when the customer changes the quantity.
- **Implementation** · Propose one local document transition with a test for a duplicate action and a failed save.

[Suggest a feature](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feature.yml) with a fictional example. Include the expected result, what must stay unchanged and one failure case. See [contributing](../CONTRIBUTING.md) for the module map and test commands.
