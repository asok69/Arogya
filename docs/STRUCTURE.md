# Folder structure

```text
Arogya/
├─ arogya-logo-kit/        Original logo files, never changed
├─ docs/                   Plan, decisions, user guide
├─ shared/src/
│  ├─ schemas.ts           Zod rules used by client and server
│  ├─ money.ts             Paisa, rounding, Rs format
│  ├─ dates.ts, bs-calendar.ts   Kathmandu date, Bikram Sambat, fiscal year
│  ├─ csv.ts
│  └─ permissions.ts       What each role can do
├─ server/
│  ├─ src/
│  │  ├─ routes/           Check input and permission, call a service
│  │  ├─ services/         All business rules and transactions
│  │  ├─ db/               Tables and connection
│  │  └─ index.ts
│  ├─ migrations/
│  └─ test/
├─ client/
│  ├─ src/
│  │  ├─ pages/            Screens, grouped by main menu item
│  │  ├─ ui.tsx            Shared button, input, table, dialog, messages
│  │  ├─ Receipt.tsx       Printed receipt
│  │  ├─ api.ts            Server calls
│  │  ├─ errors.ts         A sentence for every error code
│  │  ├─ i18n/ne.json      Nepali. The English is in the code
│  │  ├─ assets/           Logo copies
│  │  └─ styles.css        Design tokens
│  ├─ public/              App icons
│  └─ index.html
├─ e2e/                    Playwright tests of the main journeys
├─ installer/              Windows installer files
├─ .env.example            Names of settings, no secrets
├─ scripts/                Build, development data, licence tool, packaging
├─ config/                 Public licence key (safe to commit)
├─ try-arogya.bat          Try it on Windows
└─ package.json
```

## Rules

- Routes contain no business logic. Services do not know about HTTP.
- The client never decides price, stock, permission or expiry. It shows them, and the server checks again.
- `shared/` has no database or browser code.

## Real data stays outside the project

| What | Where |
| --- | --- |
| Installed app data | `C:\ProgramData\Arogya\` (database, logs, licence) |
| Development database | A separate folder set by `AROGYA_DATA_DIR`, outside the repository |
| Test databases | Temporary folder, deleted after each test |
| Backups | A folder the owner chooses |
| Licence signing key | Your own offline storage, never in the repository or the app |

The server refuses to start if its data folder is inside the repository. Development data can therefore never be committed or packaged by mistake.

## Commands

| Command | Result |
| --- | --- |
| `npm run dev` | Starts the app for development |
| `npm test` | Runs unit and API tests |
| `npm run test:e2e` | Runs the main journeys in a browser |
| `npm run build` then `npm start` | Runs the app as the shop will |
