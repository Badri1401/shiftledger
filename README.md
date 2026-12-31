# ShiftLedger

Doctors swap duties with each other, both agree, and a shared account keeps count. No one can edit that account, not even the admin.

**[Open the demo](https://badri1401.github.io/shiftledger/)**. It uses made-up doctors, runs entirely in your browser, and starts fresh when you reload.

![Four phone screens: calendar, posting a duty, my duties, and the duty account](screens/mobile.png)

| Tablet | Dark mode |
|---|---|
| ![Tablet screens](screens/tablet.png) | ![Dark mode on a laptop and a phone](screens/dark.png) |

## Who can do what

| | Visitor | Waiting for approval | Doctor | Admin |
|---|---|---|---|---|
| Sign up, find an institution, ask to join | yes | yes | | |
| See the calendar and colleagues | | | yes | yes |
| Post, accept, approve and cancel their own duties | | | yes | yes |
| See their own duty account | | | yes | yes |
| Approve, remove and restore doctors | | | | yes |
| Set shift slots and time limits for future postings | | | | yes |
| See department figures and download them | | | | yes |
| Change someone else’s duty or any account entry | no | no | no | **no** |

The server checks every request. `test/access.test.js` tries every route as each of the four, and fails if a new route is added without deciding who may use it.

## What the admin sees

![Admin overview](screens/admin.png)

- **Now:** duties in the next 7 days that still need cover, and who is confirmed.
- **Over 30 days, 90 days or all time, next to the period before:** needs covered, needs left without cover, offers taken up, duties completed, day and night hours, the usual wait for someone to accept and for approval, late cancellations, reversals.
- **Per doctor:** day and night hours worked for others, hours covered by others, cancellations after confirming, requests left unanswered, balance.
- **Per slot:** which shift times most often need cover.
- **Doctors:** contact details, joining date, join requests, removed doctors.
- **Records:** whether every completed record is unaltered, a permanent list of admin changes, and downloads for a spreadsheet.

These are counts of swaps, not a rating of anyone. ShiftLedger doesn’t know the department’s regular rota.

## Run it

Needs Node 22 or 24.

```bash
npm ci
npm run demo
```

| Command | What it does |
|---|---|
| `npm run demo` | Sample department at http://localhost:3000. Resets on every start. The top bar switches doctor and moves the clock. |
| `npm run demo`, then open `/preview` | Phone and tablet side by side, each signed in as a different doctor. |
| `npm start` | The real app, with an empty database in `data/shiftledger.db`. The first doctor creates the institution. |
| `npm test` | Rules, permissions, figures, email, backup and restore. |
| `npm run build:site` | Builds the public demo into `dist/`. |

To open the demo on a phone on the same Wi-Fi, run `HOST=0.0.0.0 npm run demo` and open `http://<laptop IP>:3000`. Anyone on that Wi-Fi can open it, so use it for sample data only.

## Put it online

GitHub Pages only serves files, so it can host the demo but not a real department: there is nowhere to keep the database, and nothing running to send a reminder. [PLAN.md](PLAN.md#5-hosting-step-by-step) has the steps for a small server, about $7.25 a month.

| Setting | For |
|---|---|
| `APP_URL` | The site’s https address. Links in emails use it, and it turns on secure cookies. |
| `DB_PATH` | Where the database file lives. It must be on a disk that survives a redeploy. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push alerts. Make the keys with `npx web-push generate-vapid-keys`. The subject is the site’s https address. |
| `SMTP_URL`, `MAIL_FROM` | Email alerts and password resets. |
| `PORT`, `HOST` | Where it listens. |

They can also go in a `.env` file, which git ignores.

The server saves a full copy of the database once a day in a `backups` folder beside it, and keeps the newest 14. Download them regularly, because a copy on the same disk goes when the disk goes.

## Where things are

- `server/duties.js`: duty rules, the account, reminders. `server/db.js`: tables, and the locks that refuse edits.
- `server/app.js`: accounts, permissions and web routes. `server/metrics.js`: admin figures. `server/notify.js`: in-app, push and email alerts. `server/backup.js`: daily copies.
- `public/`: the screens. No build step.
- `site/`: the landing page, and the small stand-ins that let the same server files run inside a browser for the demo.

## Limits

- Account records are chained, so a changed record is detected. Someone who controls the server could still replace the whole database. Backups kept elsewhere are the safeguard.
- One server process with one SQLite file. That suits a department or a hospital, not many servers at once.
- No licence has been chosen yet, so the code is public to read but not licensed for reuse.
