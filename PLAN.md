# ShiftLedger: team, plan and hosting

Written 31 Dec 2026.

"Spec" means the written description the doctors supplied. Web sources were opened on 31 Dec 2026 and are listed at the end.
Status, 31 Dec 2026: build steps 2 to 6 are done, using the recommended answers in section 3. The public demo is on GitHub Pages, and the real app is published on Cloudflare's free plan. Not done: a rehearsal on the live app, real phones, the doctors' answers.
Alerts and reminders are built but switched off, by decision on 31 Dec 2026. What this plan says about them applies only if they are turned on.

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
| Host on a free Render instance | It sleeps after 15 idle minutes and has no disk [5] |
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
| 7 | Hosting (section 5) | Two real phones take one duty from posting to completion on the live site |
| 8 | Pilot with one department, then open up | No ledger dispute in the pilot |

Stack: Node 24 (supported to 30 Apr 2028; Node 22 ends 30 Apr 2027 [7]), Express and SQLite. On Cloudflare the same server files run in a Worker with a SQLite-backed Durable Object.

## 5. Hosting

**Chosen: Cloudflare's free plan.** The steps are in [CONTRIBUTING.md](CONTRIBUTING.md#first-set-up-once).

| Option | Cost | Why, or why not |
|---|---|---|
| **Cloudflare Worker with a SQLite Durable Object** | Free | Server and database sit together, so there is no trip between them. 100,000 requests, 5 million rows read and 100,000 rows written a day, 5 GB stored [8] |
| GitHub Pages | Free | Serves files only. It hosts the demo |
| Vercel | Free | Its functions have no lasting disk [9], so it needs a separate database service |
| Supabase | Free | A project pauses after a week without use, and the free plan has no backups [10] |
| Small server on Render | $7.25 a month | Runs `npm start` as it is, with alerts if wanted. $7 plus a 1 GB disk [11] |

**What the free plan means here**
- If a daily limit is used up, the app stops until 00:00 UTC [8]. In a test with 40 doctors and two years of duties, opening all four main pages read about 3,900 rows, so 5 million covers roughly 1,280 such visits a day.
- A Worker request may use 10 ms of processor time [12]. Checking a password properly takes far longer, so the browser does that slow work and the server never sees the password.
- The database can't be placed in India on request, only in Asia as a whole. An earlier test from India put it in Singapore.
- Speed depends on the route the internet provider picks. Measured on the live site on 31 Dec 2026 from one Airtel line: its `workers.dev` address went through Marseille, about 410 ms per action. The same site through a Delhi address took about 200 ms. So the address for doctors is a Pages project, which goes through Delhi on that line and passes requests to the same app.
- Copies are made by whoever maintains it, with one command. Nothing does this automatically.

**Proved on the real service, 31 Dec 2026,** on a separate test copy with made-up doctors: sign-up, approval, live updates, one duty from posting to both accounts, password reset, waking after a quiet spell, and backup, plus the main screens in Chrome at laptop and phone size. With a year of a 40-doctor department loaded, the front part used at most 3 ms of processor time. The database part once used 121 ms and was not stopped.

**Still to prove there:** the same on real phones, Safari and Firefox. Do this in a department called "Test", because completed duties are permanent.

**Before real doctors sign up:** agree where data may be stored, name a contact person, and settle section 3.

## Sources

1. https://www.sqlite.org/whentouse.html
2. https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html
3. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
4. https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf
5. https://render.com/docs/free
6. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
7. https://github.com/nodejs/Release/blob/main/schedule.json
8. https://developers.cloudflare.com/durable-objects/platform/pricing/
9. https://vercel.com/docs/functions/runtimes
10. https://supabase.com/pricing
11. https://render.com/pricing
12. https://developers.cloudflare.com/workers/platform/limits/
