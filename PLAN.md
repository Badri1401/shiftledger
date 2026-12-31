# ShiftLedger: team, plan and hosting

Written 31 Dec 2026.

"Spec" means the written description the doctors supplied. Web sources were opened on 31 Dec 2026 and are listed at the end.
Status, 31 Dec 2026: build steps 2 to 6 are done, using the recommended answers in section 3. The public demo is on GitHub Pages. Push was seen working in Chrome on a laptop, and email against a test mail server. Not done: real phones, a real email provider, hosting for a real department, the doctors' answers.

## 1. The team

This is one AI reasoning from five viewpoints. It is not a review by five real people.

| Role | Why the spec needs them | How they approach it |
|---|---|---|
| Practising resident plus the person who makes the roster | Slots, cutoffs and "who owes whom" are hospital rules, not software rules | Walk through real past swaps before any code |
| Product designer (phone first, accessible) | The calendar is the landing page, and reminders arrive on phones | Test a clickable draft with doctors, then build |
| Full-stack engineer | Every duty moves through fixed states with a two-sided handshake | Write the rules engine and its tests first, screens second |
| Security and privacy engineer | "Immutable" ledger, passwords, doctors' phone numbers | Enforce rules in the database and server, never only in the screen |
| Reliability and test engineer | A missed 1-hour reminder means an uncovered shift | Treat reminders as stored jobs with retries, and test with a fake clock |

**Where they disagree**
- *Security vs spec:* the spec says records are "cryptographically locked". Database locks plus chained hashes stop edits through the app and make tampering detectable. Whoever controls the server could still replace the whole database. Off-server backups are the real safeguard. This dissent stands.
- *Engineer vs reliability:* SQLite or a separate database server? Settled for SQLite: its authors say sites under 100K hits a day should work fine [1], and one department is far below that.

## 2. Do's and don'ts

| Do | Because |
|---|---|
| Check every rule on the server, inside one database transaction | Two doctors can tap Accept at the same moment |
| Copy the slot times and cancel window onto each duty when it is posted | Spec: admin changes apply to "future postings" only |
| Store reminders in the database, and delete them on cancellation | Spec: cancellation sync; reminders must also survive a restart |
| Send reminders only to the doctor who works the shift | Spec: acceptor in Need, creator in Offer |
| Label Need and Offer in words as well as colour | WCAG 1.4.1, Level A [2] |
| Hash passwords with Argon2id or scrypt at OWASP minimums | OWASP [3] |
| Show a plain privacy notice and a contact person at sign-up | India's DPDP Rules, notified 14 Nov 2025, phase in over 18 months [4]. Whether and how they apply here needs a legal check |

| Don't | Because |
|---|---|
| Give the admin any button that edits a duty | Spec: zero admin override |
| Host on a free Render instance | It sleeps after 15 idle minutes, has no disk, and blocks SMTP ports 25, 465 and 587 [5] |
| Rely on push alone | iPhones need iOS 16.4+ and the app added to the Home Screen [6] |
| Test on the real department's account | Completed duties are permanent. Use a separate "Test" institution |
| Put patient details anywhere | The spec needs none, and it would raise the privacy risk |
| Launch to everyone at once | Pilot with one department first |

## 3. Gaps in the spec to settle with the doctors

1. **No-shows become permanent credit.** A duty turns Completed when its end time passes, and nobody can correct it.
   Recommended: a *reversal entry* that both doctors must approve. The original stays visible.
2. **Which date owns the 2:00–8:00 AM slot?** Recommended: the date it starts on, with the screen spelling out "night of Fri 8 into Sat 9".
3. **Decline or withdraw before approval.** Recommended: the slot reopens instead of being cancelled.
4. **Night vs day weight.** Recommended: count day slots, night slots and hours separately, with no weighting.
5. **Admin or doctor leaves.** The spec has no handover or removal. Recommended: let the admin transfer the role and deactivate a doctor, keeping the ledger.
6. **Who sees the final roster?** Confirmed duties leave the shared calendar, so only the two doctors can see them. The department head must agree how the official roster is updated.

## 4. Build plan

Goal: one department can run its swaps in the app without a missed reminder or a disputed record.

| # | Step | Done when |
|---|---|---|
| 1 | Doctors try the draft and answer section 3 | Written answers |
| 2 | Rules engine, database, ledger | Tests pass for every row of the status table, two simultaneous accepts, overlaps, admin blocked, ledger edits rejected |
| 3 | Accounts, institutions, join approval | A stranger sees nothing until approved |
| 4 | Notifications and reminders | Fake-clock tests pass: all 8 events, 1 day, 1 hour, short notice, cancel deletes reminders, restart loses nothing |
| 5 | Real screens from the approved draft | Works at 390 px and 1440 px wide |
| 6 | Full rehearsal on the laptop with two test doctors | Post, accept, approve, remind, complete, ledger all seen working |
| 7 | Hosting (section 5) | Two real phones receive a reminder |
| 8 | Pilot with one department, then open up | No missed reminder and no ledger dispute in the pilot |

Stack: Node 24 (supported to 30 Apr 2028; Node 22 ends 30 Apr 2027 [7]), Express, SQLite, web-push, SMTP email.

## 5. Hosting, step by step

Do this after build step 6.

**What it costs:** Render instance $7/month plus a 1 GB disk at $0.25/month [8], so $7.25/month before tax. Email is free up to 100 a day and 3,000 a month [9]. The domain is extra (price not checked).

**You need:** a GitHub account, a Render account with a card, a Resend account, and a domain name. Resend needs a verified domain [10], so without a domain there are no email alerts. In-app and push still work.

**Why not GitHub Pages or Vercel?** Pages serves files only. On Vercel, functions get a read-only file system apart from temporary space [15], so the database file would not last, and free accounts can run a scheduled job only once a day [16], so 1-hour reminders could not work. Using Vercel would mean moving to a separate database service and rewriting the storage layer.

**Steps 1 and 2: done.** The code is on GitHub, with no secrets in it. Never commit `.env` or a `.db` file.

**Step 3 [PC]: make the push notification keys (once only)**
```bash
npx web-push generate-vapid-keys
```
Expected: a public key and a private key. Save both in your password manager. Never put them in GitHub.

**Step 4 [Render]: create the service**
Dashboard > **New** > **Web Service** > connect `shiftledger`, then set:

| Setting | Value |
|---|---|
| Language | Node |
| Region | Singapore. It is the only Asian region, and it can't be changed later [11] |
| Build command | `npm ci` |
| Start command | `npm start` |
| Instance | the $7/month one, not Free |
| Advanced > Disk | mount path `/var/data`, size 1 GB |

**Step 5 [Render]: add the settings** (**Environment** > **Add variable**)

| Key | Value |
|---|---|
| `NODE_VERSION` | the exact Node 24 version tested on the laptop |
| `DB_PATH` | `/var/data/shiftledger.db`. Anything outside `/var/data` is lost on each deploy [12] |
| `APP_URL` | the site's address |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | from step 3 |
| `VAPID_SUBJECT` | the site's https address |

Choose **Save, rebuild, and deploy**.

**Step 6 [PC]: check that it is alive**
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://YOUR-SERVICE.onrender.com/healthz
```
Expected: `200`. Otherwise open **Logs** in Render and paste the last 30 lines to me.
Then set **Settings > Health Checks** to `/healthz`. The app will fail this check if its reminder clock stops, and Render restarts it after 60 seconds of failures [13].

**Step 7 [Render + domain seller]: connect the domain**
**Settings > Custom Domains > + Add Custom Domain**. Add the DNS records it shows, delete any `AAAA` record, then click **Verify**. HTTPS is issued and renewed automatically [14]. Update `APP_URL`.

**Step 8 [Resend]: turn on email**
Add and verify the domain in Resend, create an API key, then add two settings in Render: `SMTP_URL` = `smtps://resend:YOUR_API_KEY@smtp.resend.com:465` [10], and `MAIL_FROM` = `ShiftLedger <duty@your-domain>`.

**Step 9 [phones]: turn on push**
- Android: open the site, then Profile > turn on push.
- iPhone (iOS 16.4+): Share > **Add to Home Screen**, open it from that icon, then turn on push.

**Step 10: rehearse on the live site**
Create an institution called "Test" with two test doctors. Run one duty from posting to completion, with the 1-hour reminder arriving on both an Android phone and an iPhone.

**Step 11: backups**
Render snapshots the disk daily and keeps 7 days, but advises against restoring snapshots for databases [12]. So the app makes its own daily copy in `/var/data/backups`, and once a week you download the newest: Render **Shell** > `ls /var/data/backups`, then `wormhole send /var/data/backups/shiftledger-YYYY-MM-DD.db`, then `wormhole receive` on the PC. Restore one copy on the laptop before launch to prove it works.

**Updating later:** `git push` redeploys. A service with a disk has a short outage on each deploy [12], and reminders due in that gap go out when it is back.

## Sources

1. https://www.sqlite.org/whentouse.html
2. https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
3. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
4. https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf
5. https://render.com/docs/free
6. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
7. https://github.com/nodejs/Release/blob/main/schedule.json
8. https://render.com/pricing
9. https://resend.com/pricing
10. https://resend.com/docs/send-with-smtp
11. https://render.com/docs/regions
12. https://render.com/docs/disks
13. https://render.com/docs/health-checks
14. https://render.com/docs/custom-domains
15. https://vercel.com/docs/functions/runtimes
16. https://vercel.com/docs/cron-jobs/usage-and-pricing
