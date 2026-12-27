# Main journeys

## Keyboard keys on New Sale

| Key | Action |
| --- | --- |
| `F2` | Go to medicine search |
| `↑` `↓` `Enter` | Choose a medicine |
| `F8` | Choose or add a customer |
| `F9` | Go to payment |
| `Ctrl` + `Enter` | Save and print |
| `Esc` | Close the open panel |

These avoid keys the browser already uses, such as F5 and F11.

## 1. Cash sale

```mermaid
flowchart LR
  A[Search or scan] --> B[Choose medicine]
  B --> C[Quantity: strips or loose]
  C --> D{More items?}
  D -- Yes --> A
  D -- No --> E[F9: payment]
  E --> F[Save and print]
  F --> G[New empty bill]
```

- The earliest valid batch is chosen automatically. The batch, expiry and shelf location are shown.
- A prescription medicine asks for confirmation, prescriber name and date before payment.
- **Not enough stock:** shows how much is available and keeps the line for editing.
- **Printer fails:** the bill is already saved. A message offers "Print again".
- **Target:** three items by keyboard in under 30 seconds.

## 2. Udharo sale

1. Build the bill as above and press `F8`.
2. Find the customer by name or phone, or add one with a name and phone.
3. Enter any amount paid now. The rest becomes udharo.
4. See **old balance, this bill and new balance**, then save.

A bill with an unpaid part cannot be saved without a customer.

## 3. Receive stock

1. Choose the supplier. Enter their bill number and date.
2. For each item, enter medicine, batch, expiry, packs, free packs, rate and MRP.
3. Enter bill discount, other charges and amount paid.
4. Compare the calculated total with the paper bill, then select **Save purchase**.

- The same supplier and bill number twice shows a warning, to prevent double entry.
- Expired stock is refused. Stock expiring within 90 days shows a warning.
- After saving, staff see quantities but not costs.

## 4. Expiry check

```mermaid
flowchart LR
  A[Dashboard alert] --> B[Expiry list by supplier]
  B --> C{Owner decides}
  C -- Supplier accepts --> D[Return to supplier]
  C -- Not accepted --> E[Dispose with a reason]
  D --> F[Stock and supplier due go down]
  E --> G[Stock goes down, loss recorded]
```

Staff can open the list. Only the owner can complete the last step.

## 5. Daily closing

1. Open Daily closing. See the opening cash, cash in, cash out and **expected cash**.
2. Count the drawer and enter the amount.
3. If there is a difference, write a note.
4. Save. The counted cash becomes the next opening cash.

eSewa and Khalti totals are shown separately, to compare with the phone apps. Sales made after closing go into the next closing.

## 6. First-time setup

1. Create the owner account.
2. **Print or write down the recovery code**, and confirm it.
3. Enter shop details.
4. Import medicines and opening stock from the CSV template, or skip.

Import checks every row first and lists problems such as "Row 14, expiry: use MM/YYYY". Nothing is saved until all rows are correct, so half an import is never left behind.

## When something goes wrong

| Situation | What the user sees |
| --- | --- |
| Saving fails | A clear message. Typed data stays |
| Double-click or retry | One bill only |
| Screen locks during a bill | The bill is still there after login by the same user |
| Computer date moves back before the last bill | Sales pause until the owner confirms the date |
