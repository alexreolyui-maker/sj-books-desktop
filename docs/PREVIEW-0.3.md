# What we checked in SJ Books Preview 0.3.0

[Download the preview](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.3.0) · [How to use Assistant](ASSISTANT.md) · [Previous sales and import checks](PREVIEW.md)

Use fictional data. Back up each business before replacing 0.2.0. Both versions use the same preview data folder. This build is separate from 0.1.0 and does not roll out automatically.

## Results

| Check | Result |
| --- | --- |
| Automated tests on macOS | 129 passed with the Electron update fixture enabled. Tests covered posting rules, CSV import, data recovery, updates and assistant logic. |
| Practice company | Created an invoice, saved a PDF, applied a partial payment, imported sample rows, backed up, restored a copy and reopened it. |
| Sales | Checked cash sale change and receipts, price-free delivery slips, conversion to one linked invoice, payment, cancellation and reversal. |
| Assistant | Simulated both providers. Checked that declining permission sent no question, that the app showed the reviewed text and that totals needed explicit selection. Checked sign-out with a network failure, cancellation and switching businesses. Both fictional books stayed unchanged. |
| Mac package | Verified the universal disk image, checked the ad hoc signature and both CPU architectures, then launched the packaged app with a temporary profile on Apple silicon. |
| Windows package | Extracted the x64 installer and verified 74 program files and its uninstaller. The 31 app files in each platform package matched the source build. |

## Limits

- The Mac has no Apple notarization ticket. The ad hoc build failed Apple's distribution check. A downloaded copy can be blocked. Native Intel Mac behavior has not been tested.
- The Windows installer is unsigned. Native setup, startup, uninstall and recovery on Windows still need testing. Keep operating system protections enabled.
- The desktop walkthrough used test doubles for AI providers, credential storage, clipboard and browser. Live sign-in, billing, provider limits, operating system credential prompts and real replies remain unverified.
- Each operating system account has access to its local businesses and saved provider connections. Books and exports are unencrypted at the application level. Keep backups secure.
- There is no shared team access or hosted sync. See [the roadmap](ROADMAP.md) for proposed accounting workflows.

## Help test

Try the local guide in a practice company, then switch to a second fictional business. Check that its totals match its own Reports. If testing an online provider, review all text and possible costs before you send. Check that the app cannot change a transaction through an answer. [Report your result](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml) with the version, platform and steps. Public issues must exclude real records, prompts, keys, sign-in links and personal details.
