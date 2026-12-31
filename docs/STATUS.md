# Status on 2026-12-31

Phases 1 to 5 are built. Phase 6 (several counters) is not.

## Tested automatically

- All required tests in the brief: batch order and splitting, expiry on the last valid day and the day after, two sales at once, failed sales, udharo balances, price rounding, staff limits, restore into an empty installation, and every main journey with the internet blocked.
- The six main journeys in a real browser, including a three-item sale by keyboard alone.
- 31 pages at 1366, 1024 and 360 px: no sideways scrolling, and no WCAG 2.2 A or AA problems found by axe.
- Medicine search with 10,000 medicines: under 100 ms on the development computer.

- Every list and report downloaded as Excel, PDF and CSV, with Nepali names in the PDF. The Excel files were opened in LibreOffice, not in Microsoft Excel.

## Not tested yet

| Not tested | What to do |
| --- | --- |
| **The Windows installer.** The files are written, but it has never been built or run on Windows | Follow INSTALL.md, or add the optional GitHub "Windows check" and read its result |
| Real receipt printer and paper | Print 20 receipts at the shop. Check width, cut and Nepali letters |
| Barcode scanner | Scan 10 products on New Sale |
| The shop's own computer | Check that search and saving feel instant |
| Screen reader use by a person | Automatic checks find only some problems |
| Response time (INP) in real use | Check with Chrome's performance tools on the shop computer |
| Nepali wording | Ask a pharmacy user to read every screen. It was not checked by a native speaker |

## Must be settled before real use

1. **Tax billing rules.** Receipts say "Internal record, not a tax invoice" until an accountant confirms.
2. **Narcotic and psychotropic medicines.** There is no separate register. If the shop sells them, this must be designed first.
3. **Supplier bills.** The purchase form was built without seeing a real one. Compare it with 3 or 4.
4. **Bikram Sambat calendar.** 2083 was checked against Hamro Patro. Later years are forecasts, so check each year's calendar when it is published. The table ends in 2095.

## To do later (asked for on 2026-12-27)

**Know which shops use Arogya.** Make the licence key, issue yearly licences, and make the GitHub repository private if it is public. Add an online check-in only if there are enough shops to need it. See INSTALL.md.

## Known limits

- A saved return cannot be undone. The owner can correct stock with an adjustment, and cash with "Put in or take out cash".
- Dates are typed in AD. The Bikram Sambat date is shown beside them.
- The licence stops ordinary copying. A skilled person with full control of a computer could still change the program.
- The installer is not signed, so Windows may show a warning.
