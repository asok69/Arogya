# Decisions

Add new decisions at the end. If one changes, mark the old one "Replaced by" instead of deleting it.

## Agreed on 2026-12-27

| # | Decision | Reason |
| --- | --- | --- |
| 1 | Staff can type costs on a new purchase but cannot see saved costs | The brief lets staff record purchases but hides cost prices |
| 2 | The licence has an optional expiry date | Allows a one-time sale or a subscription |
| 3 | Loose prices round down to the paisa, once per line | The price can never pass MRP |
| 4 | The owner gets a one-time recovery code at setup | The app is offline, so there is no email reset |
| 5 | The shop name comes from Settings until Phase 5, then from the licence | Licensing does not exist before Phase 5 |

## Proposed in Phase 0

| # | Decision | Reason |
| --- | --- | --- |
| 6 | `better-sqlite3` as the database driver | Simple transactions and SQLite's safe backup method |
| 7 | npm workspaces. **Replaced by 23** | Comes with Node, so there is no extra tool |
| 8 | Pin Node to a long-term support version in Phase 1, after checking that every native package has a Windows build | The shop computer must not need build tools |
| 9 | `qty_on_hand` is stored and kept correct by a trigger | Fast lists, and the movements remain the truth |
| 10 | One batch row for each receipt | Keeps the correct cost when the same batch arrives twice |
| 11 | Bill numbers look like `2083/84-000123` and use a unique index | One writer at a time makes gaps and duplicates impossible |
| 12 | The fiscal year starts on 1 Shrawan | Nepal's fiscal year |
| 13 | Bikram Sambat uses a bundled table of month lengths, checked against a published calendar | Month lengths follow no simple formula. A wrong table would give wrong fiscal years |
| 14 | Times are saved in UTC. Each bill also saves its Kathmandu date | Daily reports stay correct around midnight |
| 15 | Browser requests need a same-site cookie, a CSRF token and a correct Host and Origin | Stops other websites from reaching the local server |
| 16 | If the computer date is earlier than the last bill, sales pause until the owner confirms it | A wrong clock could make expired medicine look valid |
| 17 | Backup encryption is built in Phase 2, using a password the owner chooses | Settles the backup file format once. **A lost password cannot be recovered**, and the app will say so |
| 18 | A safety backup is made before every restore | A wrong restore can be undone |
| 19 | CSV import saves all rows or none | No half-finished imports |
| 20 | CSV export protects cells that begin with `=`, `+`, `-` or `@` | Excel could run them as formulas |
| 21 | With no valid licence, returns and udharo payments still work | The brief blocks only new sales and purchases |
| 22 | If the owner loses both password and recovery code, there is no back door | A back door would also work for a thief. A second owner account is recommended |

## Made while building

| # | Decision | Reason |
| --- | --- | --- |
| 23 | One `package.json` for the whole project | Three packages added files without a benefit |
| 24 | You asked on 2026-12-27 to build everything without stopping between phases | The defaults in QUESTIONS.md were used |
| 25 | Passwords use Argon2id from `hash-wasm` | No extra Windows part to install |
| 26 | English sentences are the translation keys, and `ne.json` holds the Nepali | One file to maintain. A test fails if a sentence has no Nepali |
| 27 | Every payment writes one `cash_movements` row | Daily closing stays right even if the computer clock changes |
| 28 | A return first reduces udharo **from that bill**, then money is paid back | A cash bill returned by a customer with old udharo is refunded in cash |
| 29 | A customer cannot pay more than they owe | Prevents typing mistakes. Advance payments are not in the brief |
| 30 | A copy without a public key does not need a licence. The installer cannot be built without the key | You can develop and test before making a key |
| 31 | The installed app runs as the limited "Local Service" account | A problem in the app cannot control the whole computer |
| 32 | A daily copy always stays on the computer, with a second in the owner's folder | An unplugged USB drive does not stop backups, and the Dashboard warns |
| 33 | Install with `npm ci --ignore-scripts` | npm would otherwise try to compile the database driver, which fails without build tools. It also blocks harmful scripts |
| 34 | The shop logo is shrunk to at most 480 × 320 px and stored in the database as a PNG | It prints without internet and is included in backups. SVG is refused because it can contain scripts |
| 35 | Report charts use one colour, with orange only for amounts below zero. The combined "All others" row has no bar | Easy to read, and one large bar does not hide the rest |
| 36 | Cash received below the total, even 0, puts the rest on the customer's credit. An empty box means the exact amount | Typing 0 used to save the bill as fully paid |
| 37 | The credit total counts only customers who owe. A customer the shop owes is not taken off it | Otherwise one customer's extra payment hides what another owes |
| 38 | PDF files are made with PDFKit and Excel files by our own small writer. Both work without internet | The Noto Sans fonts in `server/fonts` let a PDF show Nepali names. Their licence is beside them |
| 39 | Only the owner can download lists | A file of all customers or sales can leave the shop |

## Risks to watch

| Risk | Plan |
| --- | --- |
| Tax or drug-register rules need changes to bills | Ask the accountant and pharmacist before Phase 3 |
| Browser print window slows the 30-second sale | Test silent printing with the shop's real printer in Phase 3 |
| The shop's computer is slow | Test speed on that computer, not only on the developer's |
| Windows shows a warning for an unsigned installer | Decide on a code-signing certificate before Phase 5 |
