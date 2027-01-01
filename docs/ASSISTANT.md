# Use Assistant in SJ Books Preview 0.4.0

[Download for Mac or Windows](https://github.com/alexreolyui-maker/sj-books-desktop/releases/tag/v0.4.0) · [Try the sample invoice](https://alexreolyui-maker.github.io/sj-books-desktop/#challenge) · [Report a problem](https://github.com/alexreolyui-maker/sj-books-desktop/issues/new?template=feedback.yml)

**Use a practice company with fictional data.** Preview 0.4.0 is a manual install. The packaged app makes a separate first-run copy of the previous 0.2 or 0.3 database. Save a backup of each business under **Import & export** before replacing the previous preview. Keep your original backups from 0.1.0.

## Try it offline first

1. Choose **Try a practice company** and open **Assistant → Local guide**.
2. Select **How do my books look?** to see totals across all dates for the selected business. Choose **Open Reports** to check individual entries and date ranges.
3. Select **How do I invoice a delivery?** to see the steps. You can enable **Delivery orders** and **Invoices** in Settings.

The local guide uses built-in instructions and calculations. It works offline without an account. No AI provider receives a question from this tab.

## Choose an assistant during setup

Choose **Set up a business**, select a business type and review your suggested tools. Leave **Offline guide** selected to go straight to Today. To set up an online option, select **ChatGPT** or **Claude** and choose **Create & open Assistant**. The book is created first, so you can finish connecting later. Choose **Help set up my business** to insert a question about the preset. It excludes the business name and custom activity. Edit it before sending.

## Ask a custom question

**ChatGPT.** Choose **Assistant → ChatGPT → Continue with ChatGPT**. Sign in on OpenAI’s website in your usual browser. Read the consent screen. Eligible users can approve usage of their ChatGPT plan or credits. Return to SJ Books, check which account is selected and choose a model. If necessary, select **Load models**. Use **Manage usage** to check limits or **Sign out** to disconnect. [OpenAI explains eligibility and plan usage](https://developers.openai.com/siwc/quickstart).

**Claude.** Choose **Assistant → Claude**. Create your own [Anthropic Developer API key](https://platform.claude.com/keys/api-keys) scoped to one workspace, paste it in the key field and choose **Verify and save key**. Pick a model. The API has separate billing. [A Claude sign-in on its own does not authorize model use](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude). Use **Remove key** to clear the local connection. Revoke unwanted keys through Anthropic as well.

1. Try “I invoiced 350 and received 150. Where do I check the 200 still outstanding?” Use fictional values.
2. Leave **Include totals** off for general questions. If you turn it on, read the summary shown under the checkbox. It covers the selected business across all dates.
3. Choose **Review question**. Check the provider, model, question and any totals. Expand the instructions to see the guidance sent with your question. Use **Back to edit** to make changes.
4. Select **Send** for that provider only if you agree to its processing and possible charges. Each request stands alone. Cancelling a request cannot recall data the provider already received.
5. Compare the reply with **Reports → Outstanding**. AI can make mistakes. The assistant cannot post transactions, change records or send a payment reminder for you.

**Prefer the provider’s website?** Enter a question, check your totals selection, then choose **Copy question**. That button immediately puts text, including any selected totals, on the system clipboard. Clipboard history or sync may retain it. **Open ChatGPT in browser** or **Open Claude in browser** opens the site without sending the question. Sign in there and paste it yourself. No in-app connection is required.

## What is shared

- Connecting, checking credentials and listing models contact the provider. For an in-app AI answer, SJ Books sends the reviewed text and app instructions to the selected provider. Your own words can reveal private information. Leave out passwords, keys, personal details and financial records.
- The optional summary contains currency, cash and bank balance, income, expenses, profit, equity, amounts owed, amounts due and counts of open documents. The app does not attach the database, customer names, transaction details, files or individual invoice references. Even totals can be confidential.
- Leaving Assistant or changing business clears the current conversation from the app. SJ Books does not keep a chat history. The provider’s own data practices still apply.
- Connections are protected using the computer account’s credential storage and excluded from business backups. **All businesses under that computer account share those connections.** Use separate operating system accounts for different people. Local book files and backups are unencrypted at the app level.
- If provider access fails, use the local guide or the browser option. If remote ChatGPT sign-out could not be confirmed, review connected apps in ChatGPT settings.

## What was tested

Automated checks used fictional books, simulated credentials and provider responses. The desktop walkthrough checked the review step, opt-in totals, declined permission, sign-out, cancellation and switching businesses without changing either book. An anonymous request to the ChatGPT authorization endpoint redirected to its login screen. Authenticated sign-in, real credential storage and billed requests still need testing. Please leave prompts, keys, sign-in links, private screenshots and real business records out of public issues.
