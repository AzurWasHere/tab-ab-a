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
