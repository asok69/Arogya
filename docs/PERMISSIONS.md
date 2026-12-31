# Permission matrix

The server checks every request. Hiding a button is only for convenience.

"Brief" rows come from the build prompt. "Agreed" was accepted before Phase 0. "Proposed" rows fill a gap and need your approval.

| Action | Owner | Staff | Source |
| --- | :---: | :---: | --- |
| Make a sale | Yes | Yes | Brief |
| Take an udharo payment | Yes | Yes | Brief |
| Discount up to the set limit | Yes | Yes | Brief |
| Discount above the limit | Yes | No | Brief |
| Process a return | Yes | Yes, logged | Brief |
| Return after the allowed days | Yes | No | Proposed |
| Void a bill | Yes | No | Brief |
| Void a wrong udharo or supplier payment | Yes | No | Proposed |
| Add a customer, edit name or phone | Yes | Yes | Proposed |
| Set a customer's opening balance | Yes | No | Proposed |
| View stock, expiry and reorder lists | Yes | Yes | Brief |
| Add a medicine | Yes | Yes | Proposed |
| Edit medicine details, not price or pack size | Yes | Yes | Proposed |
| Change MRP, selling price or pack size | Yes | No | Proposed |
| Adjust stock | Yes | No | Brief |
| Dispose of stock or return it to a supplier | Yes | No | Proposed |
| Record a purchase, including typing its costs | Yes | Yes | Brief |
| See costs on a **saved** purchase or batch | Yes | No | Agreed |
| Void a purchase | Yes | No | Proposed |
| Add a supplier | Yes | Yes | Proposed |
| See supplier dues, record later payments | Yes | No | Proposed |
| Daily closing, drawer figures only | Yes | Yes | Proposed |
| Record cash in or out of the drawer | Yes | Yes, logged | Proposed |
| See profit, stock value and full reports, download lists and reports | Yes | No | Brief |
| Manage users and settings | Yes | No | Brief |
| Backup, restore, import, export | Yes | No | Brief |
| View the audit log | Yes | No | Proposed |

## How the server applies this

- Every API route names the permission it needs. A route without one fails a test.
- Cost fields are **left out** of staff responses, not sent and hidden.
- The last active owner cannot be deactivated or changed to staff.
- Deactivating a user ends their sessions at once. Users are never deleted, because old bills refer to them.
- Nobody can sell expired stock. There is no permission for it.
