# Arogya Pharmacy

A management system for one small medical shop in Nepal: stock, expiry, billing, udharo, purchases and reports. It works fully without internet, in English and Nepali.

## Try it on Windows

1. Install the LTS version of [Node.js](https://nodejs.org).
2. Double-click `try-arogya.bat`. The first start needs internet and takes a few minutes.
3. Create the owner account in the page that opens.

Test data is kept in your user folder, in `ArogyaDev`. To start again, close Arogya and rename or remove that folder.

## Open the demo shop

Double-click `demo-arogya.bat`. It makes "Sagarmatha Demo Pharmacy" with about 150 medicines and two months of bills, and shows the logins in its window. The demo is kept apart, in `ArogyaDemo` in your user folder. To make it again, close Arogya and delete that folder.

The generic medicine names are real. Brands, makers, prices, stock and people are invented. **Never use the demo for treatment or pricing.**

## Commands

Install the parts first with `npm ci --ignore-scripts`. Without `--ignore-scripts`, npm tries to compile the database driver and fails on a computer without build tools.

| Command | Result |
| --- | --- |
| `npm run dev` | Development, at http://localhost:5180 |
| `npm test` | Business rule and API tests |
| `npm run test:e2e` | Main journeys in a browser. Run `npx playwright install chromium` once first |
| `npm run build` then `npm start` | Runs as the shop will, with data in `C:\ProgramData\Arogya` |
| `npm run licence -- ...` | Makes keys and licences. See [docs/INSTALL.md](docs/INSTALL.md) |

## Documents

- [Installing, licences and updates](docs/INSTALL.md) (for you)
- User guide: [English](docs/USER-GUIDE.md), [नेपाली](docs/USER-GUIDE-NE.md) (for the shop)
- [What is tested and what is not](docs/STATUS.md)
- [Plan, database, permissions and decisions](docs/README.md)
