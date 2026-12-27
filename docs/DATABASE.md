# Database

SQLite, in WAL mode, with foreign keys on. Changes are made only through tested migrations.

![Database diagram](images/database.png)

## Changes to the table list in the brief

All 18 tables are kept, and four are added:

| New table | Why |
| --- | --- |
| `supplier_returns`, `supplier_return_items` | Journey 4 returns expired stock to a supplier. This reduces what the shop owes, so it needs a money record, not only a stock movement |
| `daily_closings` | Journey 5 saves the counted cash and the difference |
| `cash_movements` | One row for every payment in or out of the shop's daily money: sales, refunds, voids, udharo payments, supplier payments, and cash put in or taken out. Daily closing adds up the rows not yet closed, so nothing is counted twice or missed |

Udharo and supplier accounts also need an **opening balance**, because the shop already has debts in its notebook.

## Diagram

Only important columns are shown. Most tables also have `created_at` and `created_by`.

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ audit_log : performs
  users ||--o{ stock_movements : records
  medicines ||--o{ batches : "stocked as"
  suppliers ||--o{ purchases : bills
  suppliers ||--o{ supplier_payments : "paid by"
  suppliers ||--o{ supplier_returns : "gets back"
  purchases ||--|{ purchase_items : contains
  purchases ||--o{ supplier_payments : "paid at receipt"
  purchase_items ||--|| batches : creates
  batches ||--o{ stock_movements : "changed by"
  batches ||--o{ sale_items : "sold from"
  batches ||--o{ supplier_return_items : "returned from"
  supplier_returns ||--|{ supplier_return_items : contains
  customers ||--o{ sales : buys
  customers ||--o{ customer_payments : pays
  sales ||--|{ sale_items : contains
  sales ||--o{ sale_payments : "paid by"
  sales ||--o{ returns : "corrected by"
  returns ||--|{ return_items : contains
  sale_items ||--o{ return_items : "returned as"
  daily_closings |o--o{ cash_movements : includes

  users {
    int id PK
    text username UK
    text role "owner or staff"
    text password_hash
    text recovery_code_hash "owner only"
    int is_active
  }
  sessions {
    text token_hash PK
    int user_id FK
    text locked_at
    text expires_at
  }
  medicines {
    int id PK
    text brand_name
    text generic_name
    text strength
    text form
    text manufacturer
    text category
    text shelf_location
    text barcode UK "optional"
    int units_per_pack
    int reorder_level_units
    int prescription_required
    int is_active
  }
  suppliers {
    int id PK
    text name
    text phone
    int opening_due_paisa
  }
  batches {
    int id PK
    int medicine_id FK
    int supplier_id FK
    int purchase_item_id FK "empty for opening stock"
    text batch_no
    text expiry_date "last valid day"
    int units_per_pack "copied at receipt"
    int mrp_pack_paisa
    int sell_pack_paisa "never above MRP"
    int units_received
    int cost_total_paisa
    int qty_on_hand "never below 0"
  }
  purchases {
    int id PK
    int supplier_id FK
    text supplier_bill_no
    text bill_date
    int discount_paisa
    int other_charges_paisa
    int total_paisa
    text voided_at
    text idempotency_key UK
  }
  purchase_items {
    int id PK
    int purchase_id FK
    int medicine_id FK
    int paid_units
    int free_units
    int line_total_paisa
  }
  supplier_payments {
    int id PK
    int supplier_id FK
    int purchase_id FK "optional"
    text method
    int from_drawer
    int amount_paisa
    text voided_at
    text idempotency_key UK
  }
  supplier_returns {
    int id PK
    int supplier_id FK
    int credit_paisa
    text reason
    text idempotency_key UK
  }
  supplier_return_items {
    int id PK
    int supplier_return_id FK
    int batch_id FK
    int qty_units
    int credit_paisa
  }
  customers {
    int id PK
    text name
    text phone
    int opening_balance_paisa
    int is_active
  }
  sales {
    int id PK
    text fiscal_year "2083/84"
    int bill_seq "unique in fiscal year"
    text business_date
    int customer_id FK "needed for udharo"
    int gross_paisa
    int discount_paisa
    int rounding_paisa
    int total_paisa
    int credit_paisa "udharo part"
    text voided_at
    text void_reason
    text idempotency_key UK
  }
  sale_items {
    int id PK
    int sale_id FK
    int batch_id FK
    text medicine_name "copied at sale"
    int qty_units
    int units_per_pack
    int mrp_pack_paisa
    int price_pack_paisa
    int net_paisa
    int cost_paisa
    text prescriber_name
    text prescription_date
  }
  sale_payments {
    int id PK
    int sale_id FK
    text method "cash esewa khalti"
    int amount_paisa
  }
  returns {
    int id PK
    int sale_id FK
    text reason
    int refund_udharo_paisa
    int refund_paid_paisa
    text refund_method
    text idempotency_key UK
  }
  return_items {
    int id PK
    int return_id FK
    int sale_item_id FK
    int qty_units
    int refund_paisa
    text condition "sellable or damaged"
  }
  customer_payments {
    int id PK
    int customer_id FK
    text method
    int amount_paisa
    text voided_at
    text idempotency_key UK
  }
  stock_movements {
    int id PK
    int batch_id FK
    int qty_units "plus or minus"
    text type
    text ref_type
    int ref_id
    int user_id FK
    text reason
    text created_at
  }
  cash_movements {
    int id PK
    int closing_id FK "empty until closed"
    text method "cash esewa khalti"
    text type
    int amount_paisa "plus or minus"
    text reason
  }
  daily_closings {
    int id PK
    text closed_at
    int opening_cash_paisa
    int expected_cash_paisa
    int counted_cash_paisa
    text note
  }
  audit_log {
    int id PK
    int user_id FK
    text action
    text entity
    text before_json
    text after_json
    text created_at
  }
  settings {
    text key PK
    text value_json
  }
```

## Stock

- **One batch row for each receipt.** If the same batch number arrives twice at different costs, it becomes two rows, so profit stays correct.
- **`stock_movements` is the truth.** `qty_on_hand` is a fast copy, updated by a database trigger when a movement is added. A check stops it going below zero. A test, and a check after every restore, compare it with the sum of movements.
- Movements and audit rows cannot be updated or deleted. Triggers block it.
- **Movement types:** `opening`, `purchase`, `purchase_void`, `sale`, `sale_void`, `return_in`, `damaged_out`, `supplier_return`, `disposal`, `adjustment`.
- A damaged return writes `return_in` and `damaged_out` together. Sellable stock does not change, but the history is complete.
- **Pack size is copied to each batch.** If a strip changes from 10 to 15 tablets, old stock keeps its old size and price.
- **Selling order:** earliest expiry first, then the oldest receipt.
- **Expiry:** a printed "08/2027" is saved as `2027-08-31`. It can be sold on that day in Kathmandu, and not on the next.

## Money

All amounts are whole paisa.

**Selling price of a line**

`gross = floor(price per pack × units ÷ units per pack)`

Example: MRP is Rs 40.00 for 15 tablets.

| Sold | Exact | Charged |
| --- | --- | --- |
| 1 tablet | 266.67 paisa | Rs 2.66 |
| 7 tablets | 1,866.67 paisa | Rs 18.66 |
| 15 tablets | 4,000 paisa | Rs 40.00 |

Rounding down means the price never passes MRP. The whole line is rounded once, not each tablet. If a sale uses two batches, each batch has its own line.

**Bill discount and rounding** are shared across lines in proportion. Leftover paisa go to the lines with the largest remainders, so the lines always add up to the bill total.

**Cost of a line** includes free units and bill charges:

`cost = round(batch cost total × units ÷ units received)`

Example: 10 strips of 10 bought at Rs 80 each, plus 1 free strip. That is Rs 800.00 for 110 tablets, so 10 tablets cost Rs 72.73.

Rounding can leave a few paisa of difference over a whole batch. Reports will use the saved line costs.

**Returns:** `refund = floor(line net × total units returned so far ÷ units sold) − already refunded`. Returning everything in parts gives back exactly what was paid.

## Balances (always calculated, never typed)

- **Udharo** = opening balance + udharo part of bills not voided − payments not voided − returns credited to udharo
- **Supplier due** = opening due + purchases not voided − supplier payments not voided − supplier return credits
- **Expected cash** = last counted cash + cash sales + cash udharo payments − cash refunds − cash reversed by voids − supplier payments from daily money ± cash movements, since the last closing

When goods bought on udharo are returned, the refund first reduces the customer's balance, down to zero. Anything left is paid back.

## Saving a sale

One transaction, which takes the write lock at the start (`BEGIN IMMEDIATE`):

1. If the idempotency key already exists, return the saved bill. The same key with different contents is refused.
2. Check the user, licence (from Phase 5), stock, expiry, MRP, discount limit and prescription details.
3. Take the next bill number for this fiscal year.
4. Save the bill, lines, payments and stock movements.
5. Commit. If any step fails, nothing is saved and the bill number is not used.

SQLite allows one writer at a time, so two sales cannot take the same last unit.

## Corrections

| Mistake | Correction |
| --- | --- |
| Whole bill wrong | Owner voids it with a reason. The number stays used. Not allowed after a return on that bill |
| Some items returned | A return linked to the bill |
| Purchase wrong, nothing sold from it | Owner voids it, which also voids any payment saved with it, then enters it again |
| Purchase wrong, some already sold | Stock adjustment or supplier return |
| Udharo or supplier payment wrong | Owner voids it with a reason |

## Indexes

- Medicines: one lower-case search column. Searching 10,000 rows takes well under 100 ms, so no separate search index is needed
- Batches: `(medicine_id, expiry_date)`, `(expiry_date)`
- Sales: unique `(fiscal_year, bill_seq)`, `(business_date)`, `(customer_id)`
- Stock movements: `(batch_id)`; payments: `(customer_id)`, `(supplier_id)`

## Keeping records

Bills, purchases and movements are never deleted by the app, so the three-year rule is always met. Medicines, customers and suppliers are made inactive instead of deleted.
