# Sitemap

O = Owner, S = Staff. Pages a user cannot open are hidden from their menu **and** refused by the server.

## Outside the main menu

| Page | Address | Who |
| --- | --- | --- |
| First-time setup | shown at `/` | Only while no owner exists |
| Login | shown at any address | Everyone |
| Use recovery code | on the login page | Owner |
| Lock screen | shown over the current page | O, S |

## Main menu

| Section | Page | Address | Who |
| --- | --- | --- | --- |
| **Dashboard** | Alerts and today's work | `/` | O, S (staff see no money totals) |
| **New Sale** | Billing | `/sale` | O, S |
| | Bill details, reprint, return, void | `/bills/:id` | O, S (void: O) |
| | Find a bill | `/bills` | O, S |
| **Stock** | Medicine list | `/stock` | O, S |
| | Medicine, batches, movements, price and stock changes | `/stock/:id` | O, S (cost: O) |
| | Expiry list, return to supplier, dispose | `/stock/expiry` | O, S (changes: O) |
| | Reorder list | `/stock/reorder` | O, S |
| **Purchases** | Purchase list | `/purchases` | O, S (amounts: O) |
| | Receive stock | `/purchases/new` | O, S |
| | Purchase details | `/purchases/:id` | O, S (amounts: O) |
| | Suppliers | `/purchases/suppliers` | O, S (dues: O) |
| | Supplier account and payments | `/purchases/suppliers/:id` | O |
| **Udharo** | Customers and balances | `/udharo` | O, S |
| | Statement and payment | `/udharo/:id` | O, S |
| **Reports** | Daily closing | `/reports/closing` | O, S (drawer figures only) |
| | Sales, profit, stock value | `/reports/sales`, `/profit`, `/stock-value` | O |
| | Supplier dues, udharo, expiry, losses, past closings | `/reports/dues`, `/udharo`, `/expiry`, `/losses`, `/closings` | O |

## User menu

| Page | Address | Who |
| --- | --- | --- |
| My language and password | `/account` | O, S |
| Shop details, alerts, limits | `/settings/shop` | O |
| Users | `/settings/users` | O |
| Backup and restore | `/settings/backup` | O |
| Import and export | `/settings/data` | O |
| Audit log | `/settings/audit` | O |
| Licence | `/settings/licence` | O |

On phones, a bottom bar shows five buttons with an icon and label: Dashboard, New Sale, Stock, Udharo and More. "More" opens Purchases and Reports.
