# SJ Books Desktop 0.1.0 · Testing notes

Use fictional transactions only. These checks apply to the [original 0.1.0 downloads](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.1.0). Keep the built-in operating system protections enabled.

## Accounting and import

1. **Supplier bills** — Import two bills dated 2026-02-03, one from Paper Supply for MYR 100 and another from Equipment Co for MYR 650, both numbered 001. The preview calls the second bill a duplicate. Accepting the preview leaves MYR 100 payable when MYR 750 is due. In this version every bill needs a unique reference across all suppliers.
2. **Two separate purchases** — Record MYR 8.50 at the same cafe twice on the same day, once for Breakfast and once for Lunch, with no references. Export transactions and import them into empty books. Only MYR 8.50 survives the duplicate check. A full .sjbooks backup restores MYR 17.00. Use a separate reference for each purchase.
3. **Corrected spreadsheets** — Import a MYR 123 expense with ID X001 and reference EXP-100. Change the amount to MYR 125 and import it again. Both expenses count and the total becomes MYR 248. CSV import adds transactions. Never use re-import to edit a posting. Reverse the original and use a new reference.
4. **Opening balance** — Enter MYR 100 on January 1, add income on January 2, then reverse the opening balance on January 3. No replacement date passes both checks. Avoid late opening reversals. Preserve a full backup before experimenting.

## Installation and practice

- A restored practice-company backup loses its practice label. Keep it clearly named and verify PDF labels. This version's backups do not record the practice flag.
- The Mac app launched locally on Apple silicon, but failed distribution checks for notarization. The Windows installer is unsigned. Its package contents were verified on Mac. Native Windows installation and Intel Mac execution still need testing.
- A simulated Windows save dialog offered reserved filenames such as CON.pdf. Choose an ordinary filename.

## Help test

[Try the browser exercise](https://alexreolyui-maker.github.io/sj-books-desktop/#challenge) or use the desktop practice company. [Tell us what happened](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml) with the exact app version and platform. Reports are public. Never include real business information, backups, logins or personal details. See [security reporting](../SECURITY.md) for sensitive problems.
