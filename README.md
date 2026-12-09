# Tab: arm A of a groundwork A/B test

This app was built by one plain Claude Code session with no plugin, from the prompt below, with nobody answering questions. It is one half of an A/B test of [groundwork](https://github.com/AzurWasHere/groundwork). The other half, built from the same prompt with `/groundwork:one-shot`, is [tab-ab-b](https://github.com/AzurWasHere/tab-ab-b).

![The app this run built, holding one group, three people and three expenses](docs/screenshot.jpg)

|                       | Arm A: plain Claude Code | Arm B: `/groundwork:one-shot` |
| --------------------- | ------------------------ | ----------------------------- |
| Model                 | Claude Opus 5.5, high effort | Claude Opus 5.5, high effort |
| Judge's checks passed | 53 of 53                 | 52 of 53                      |
| Time                  | 24 minutes               | 164 minutes                   |
| Estimated API cost    | $5.82                    | $60.83                        |

The judge was a separate Claude session that used each app in a browser without knowing which arm built it. It checked behaviour only, not how the app looks. Each arm ran once.

The `main` branch holds the starting point both arms were given. This branch, `big-test`, holds the result.

<details>
<summary>The prompt, word for word</summary>

````text
I want an app called Tab for keeping track of shared money in groups, like trips with friends or a shared house. Everything stays in my browser: no accounts, no server, nothing to pay.

Groups
- I can have several groups. Each has a name, a home currency (like USD or EUR), and its own people and expenses. Two groups can't have the same name, ignoring capitals and extra spaces. Deleting a group asks me first.

People
- I add people to a group by name. No duplicates (ignoring capitals and extra spaces) and no blank names.
- I can rename a person, and the new name shows everywhere.
- I can mark that a person left the group on a date. They can't be put in expenses dated after that, but their old expenses and balance stay.
- I can remove a person only if they are in no expense or payment. Otherwise tell me why not.

Expenses
- Each expense has a description, a date, a category, an amount, a currency, who paid, and who shares it.
- Categories: start me with Food, Travel, Housing, Fun and Other. I can add, rename and delete categories. Deleting one moves its expenses to Other.
- More than one person can pay for the same expense. What they paid must add up to the amount exactly.
- There are four ways to share an expense:
  - Evenly.
  - Exact amounts I type for each person. They must add up to the amount.
  - Percentages for each person, up to two decimals. They must add up to 100.
  - Parts, like 2 parts for Ann and 1 part for Bob. Whole numbers only.
- The penny rule, for every way of sharing: work out each person's exact share, drop any fraction of a cent, then hand the leftover cents out one each in alphabetical order of the people sharing. Totals must never be off by a penny.
- Refuse amounts that make no sense: zero, negative, letters, fractions of a cent.

Receipts
- Instead of one amount, I can enter a receipt: several lines, each with a name, a price and who shares that line (evenly, with the penny rule), plus tax and a tip for the whole receipt.
- Tax and tip are each shared in proportion to what each person's lines came to, using the penny rule.
- The expense amount is the lines plus tax plus tip.

Other currencies
- An expense can be in a different currency from the group's. I type the exchange rate for that expense, up to six decimals (for example 1 EUR = 1.085 USD).
- Work out everyone's share in the expense's own currency first. Then convert: the total is converted and rounded to the nearest cent (half a cent rounds up). Each share is converted and any fraction of a cent dropped, then leftover cents go one each in alphabetical order so the shares add up to the converted total. What the payers paid is converted the same way.
- Balances are always in the group's home currency.

Repeating expenses
- An expense can repeat every week or every month, forever or until an end date.
- Every copy that is due up to today is in the list. If I set the first date in the past, the copies between then and today appear straight away. When I open the app on a later day, the newly due ones are added.
- Monthly on the 29th, 30th or 31st uses the last day of shorter months.
- When I change or delete a repeating expense, ask me: just this one, or this one and all later ones.

Payments and settling up
- I can record a payment: who paid whom, how much, and when. Payments count in the balances.
- Balances: how much each person owes or is owed overall.
- Settle up: who should pay whom. Whoever owes the most pays whoever is owed the most, and keep going until everyone is even. Ties go alphabetically.
- Each suggested payment has a button to mark it as paid, which records it as a payment.

Finding things
- I can search expenses by text and filter by person, category and date range, all at once. Show the total of what is listed.
- A summary shows spending per category and per month.

Mistakes and history
- Undo and redo for everything I do, at least 20 steps back, and it still works after I reload the page.
- A history list shows every change with its time, newest first.

Saving and moving data
- Everything is still there when I close the page and come back.
- If I have Tab open in two windows, a change in one shows up in the other without reloading.
- I can save a backup of everything, or of one group, and load it back. Loading one group when a group with that name exists asks me: replace it, keep both (the new one gets a number after its name), or cancel.
- I can export a group's expenses as a spreadsheet file that opens in Excel.
- Loading a damaged or wrong file changes nothing and tells me what is wrong.

Using it
- English and Spanish, with a switch that is remembered. In Spanish, amounts are shown and typed like 1.234,56 and dates are day/month/year.
- Light and dark looks: follow my device, with a switch that is remembered.
- It works on a phone, and with the keyboard alone. Error messages are read out by a screen reader.

When you are done, tell me how to open it, and write down every decision you made for me.

Do not ask me anything. If something is unclear, decide yourself and tell me what you decided.
````

</details>

Everything below this line is the README the run wrote.

---

# Tab

Keep track of shared money in groups: trips, shared houses. Everything stays in your browser (localStorage). No accounts, no server.

## Open it

```sh
npm install
npm run dev
```

Then open the address it prints (normally http://localhost:5173). `npm test` runs the money and data tests.

To host it anywhere static: `npm run build` and serve the `dist` folder. Opening `dist/index.html` straight from disk does not work, because browsers block scripts on `file://`.

## Code map

- `src/lib/model.ts`: data types, the penny rule, currency conversion, balances, settle up, repeating expenses, validation, every change.
- `src/lib/format.ts`: number and date parsing/formatting for English and Spanish.
- `src/lib/store.ts`: saving, undo/redo, history, sync between windows, settings.
- `src/lib/backup.ts`: backup files and their checks. `src/lib/xlsx.ts`: Excel export.
- `src/ui/*`, `src/App.tsx`: screens. `src/i18n.ts`: all text.

## Decisions

### Money
- Every amount is stored as whole cents. Every currency is treated as having 2 decimals (JPY too).
- Exchange rates are stored as millionths (1.085 → 1085000). All rounding uses exact integer maths.
- The rate means "1 unit of the expense currency = this many of the home currency".
- Amounts up to 100 billion are accepted. Thousand separators are optional, but if typed they must be in the right places.
- "Alphabetical order" means people's current names, ignoring case and accents. If you rename someone, a leftover penny can move to a different person in old expenses. Totals stay exact.
- Percentages, parts, and receipt tax and tip all use the same penny rule. Leftover cents go only to people whose share is above zero.
- In the exact, percentage and parts modes, a blank field or 0 means "not sharing".
- Several payers: blank or 0 means "did not pay". Payers must add up to the amount exactly.
- A receipt line with one person sharing it goes entirely to that person. Tax and tip may be zero.
- Payments are always in the group's home currency.
- A positive balance means the person is owed money. Recording a payment from A to B raises A's balance and lowers B's.
- Settle up: each step, the biggest debtor pays the biggest creditor. Ties go to the name that comes first alphabetically.
- "Mark as paid" records the payment with today's date.

### Groups, people, categories
- Names are compared after trimming, collapsing spaces and ignoring capitals. They are saved trimmed.
- Category names must also be unique within a group.
- Categories belong to each group. A new group gets Food, Travel, Housing, Fun and Other in the language the app is using at that moment.
- Other can be renamed but not deleted, because deleted categories move their expenses there.
- A group's home currency can only change while the group has no expenses, repeating expenses or payments. Otherwise old rates would mean something else.
- Currencies are any 3-letter code. A list of common ones is suggested.
- Marking someone as left is refused if they are already in expenses dated after that day. It is also refused if they are in a repeating expense that continues after it. The message says why.
- A person who has left can still pay or receive payments, so they can settle up.
- The expense form only offers people who had not left by the expense date.
- "Back in group" clears the left date.
- A person counts as "in use" (cannot be removed) if they are in any expense, any repeating expense template, or any payment.

### Repeating expenses
- A repeating expense is stored once, as a template. Copies are created for every due date up to today: when you save it, when the app opens, and when the date changes while it is open (checked every 30 seconds and when the tab becomes visible). The history notes each automatic addition.
- Weekly repeats fall on the same weekday. Monthly repeats keep the start day, or the last day of shorter months.
- "Just this one" changes or deletes only that copy. A deleted copy never comes back.
- "This one and all later ones" ends the old series the day before that copy and removes its later copies, including any you had changed one by one. A new series then starts from the edited copy.
- Changes to the repeat settings only take effect with "this one and all later ones".
- You can make a normal expense repeat by editing it. You can stop a series by choosing "does not repeat" with "this one and all later ones".
- Expense deletes don't ask first (except to pick the scope for repeats), because undo is one click away. Deleting a group always asks first, and Cancel is the default button.

### Undo, history, storage
- Undo keeps the last 50 steps, saved with the data, so it survives a reload. Making a new change clears redo.
- If browser storage fills up, the oldest undo steps are dropped first, then old history. If it still does not fit, the change is refused and nothing is lost.
- History keeps the last 1000 entries, newest first. Undo and redo appear in it too.
- Language, look and the selected group are remembered, but are not part of undo.
- Two windows stay in sync through the browser's storage event. If both change at exactly the same moment, the last save wins.

### Backup and export
- Backups are JSON files. "Back up everything" and "Back up one group" make different kinds of file.
- Loading a full backup asks, then replaces everything (undoable).
- Loading a group backup adds it. If the name already exists you choose: replace it, keep both ("Trip (2)", "Trip (3)"…), or cancel.
- Every file is fully checked before anything changes: structure, ids, names, sums, people and categories, the left-date rules. The error names the group and the problem.
- The spreadsheet is a real `.xlsx` file with one row per expense. Columns: date, description, category, amount, currency, rate, amount in the home currency, then what each person paid and what each person's share is (home currency). Dates and amounts are real numbers in Excel. Payments are not included.

### Language and input
- English dates are typed and shown as mm/dd/yyyy, Spanish as dd/mm/yyyy. They are plain text boxes, not the browser's date picker, because the picker ignores the app language.
- English amounts look like 1,234.56 and Spanish ones like 1.234,56, both typed and shown. Currency codes go after the amount.
- The first language is taken from the browser (Spanish if it is Spanish, otherwise English).
- Data you typed (names, descriptions) is not translated.

### Searching
- Text search looks in descriptions and receipt line names.
- The person filter matches anyone who paid or shares.
- Dates are inclusive. A date filter you typed wrong is ignored, with a message.
- The summary (per category and per month) covers the expenses currently listed, so filters apply to it.

### Accessibility
- Every control has a label. Errors are in `role="alert"` regions. Dialogs are native `<dialog>` elements (focus stays inside, Esc cancels). There is a skip link, visible focus rings, and buttons and fields at least 40px tall. On narrow screens the layout becomes one column.
