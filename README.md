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
| Give a doctor a link to choose a new password | | | | yes |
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
| `npm test` | Rules, permissions, figures, database changes, backup and restore. |
| `npm run test:cloud` | The Cloudflare version on your own machine, no account needed. Run `npm ci --prefix cloud` once first. |
| `npm run deploy` | Publishes the real app to Cloudflare. |
| `npm run build:site` | Builds the public demo into `dist/`. |

To open the demo on a phone on the same Wi-Fi, run `HOST=0.0.0.0 npm run demo` and open `http://<laptop IP>:3000`. Anyone on that Wi-Fi can open it, so use it for sample data only.

## The real app

GitHub Pages only serves files, so it can host the demo but has nowhere to keep a shared database. The real app is built for Cloudflare’s free plan: the screens, the server and the database in one place. Once that is set up, every change to `main` is tested and then published to both.

A new doctor creates an account, finds the department and asks to join. When the admin approves, they see the calendar and appear in everyone’s duty account.

**[CONTRIBUTING.md](CONTRIBUTING.md)** covers setting it up, changing the database, backups, going back a version, and who needs which access.

To run it on your own server instead, use `npm start` with these settings, in the environment or in a `.env` file that git ignores:

| Setting | For |
|---|---|
| `APP_URL` | The site’s https address. It turns on secure cookies. |
| `DB_PATH` | Where the database file lives. It must be on a disk that survives a redeploy. |
| `PORT`, `HOST` | Where it listens. |
| `ALERTS=on` | Turns on the notification bell and shift reminders. Off by default, and not available on Cloudflare. |
| `SMTP_URL`, `MAIL_FROM` | Emailed password resets, and email alerts if alerts are on. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push alerts, if alerts are on. Make the keys with `npx web-push generate-vapid-keys`. |

On your own server, a full copy of the database is saved daily in a `backups` folder beside it, and the newest 14 are kept.

## Where things are

- `server/duties.js`: duty rules and the account. `server/migrations.js`: tables, the locks that refuse edits, and every later change to them.
- `server/app.js`: accounts, permissions and web routes. `server/metrics.js`: admin figures. `server/notify.js`: in-app, push and email alerts. `server/transfer.js`: full copies out and in. `server/backup.js`: daily copies on your own server.
- `public/`: the screens. No build step.
- `cloud/`: runs those same server files on Cloudflare, plus the maintenance commands.
- `site/`: the landing page, and the small stand-ins that let the server files run in a browser for the demo.

## Limits

- Account records are chained, so a changed record is detected. Someone who controls the server could still replace the whole database. Backups kept elsewhere are the safeguard.
- One database on one machine, so requests are handled one at a time. That suits a department or a hospital.
- The free plan has daily limits, and the app stops until they reset at 00:00 UTC if one is used up. In a test with 40 doctors and two years of duties, opening all four main pages read about 3,900 rows, so the daily 5 million covers roughly 1,280 such visits.
- On Cloudflare the data was stored in Singapore when measured from India. Check that this suits your hospital’s privacy rules before using real details.
- No licence has been chosen yet, so the code is public to read but not licensed for reuse.
