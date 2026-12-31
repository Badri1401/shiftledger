# Looking after ShiftLedger

For anyone who maintains this repo. You need Node 24 and git. Nothing here costs money.

## How a change goes live

1. `npm ci`, then `npm run demo` to see the app at http://localhost:3000 with made-up doctors.
2. Make the change on a branch and run `npm test`. If you touched `server/`, `cloud/` or `site/shims/`, also run `npm ci --prefix cloud` once and then `npm run test:cloud`. It runs the Cloudflare version on your own machine, with no account. To test a published copy instead, set `SITE` and `MAINTAIN_KEY`; the address must contain “test”, because it creates made-up doctors.
3. Open a pull request. GitHub runs the same tests.
4. Merge into `main`. When the tests pass, GitHub publishes the demo and the real app, then checks that the new version is running and its database opens. If anything fails, the run turns red and GitHub emails the person who pushed.

The live app has two parts on Cloudflare, published together by `npm run deploy`. The **Worker** `shiftledger` holds the server and the database. The **Pages project** `dutyledger` is the address doctors use: it serves the screens and passes everything else to the Worker. It exists because some Indian internet providers reach `pages.dev` addresses through Delhi but `workers.dev` ones through Europe, at twice the wait. The Worker’s own address works too, with the same accounts.

There is no separate step for the database: the app brings its own database up to date when a new version starts.

## Changing the database

Every change to the tables is a numbered entry in `server/migrations.js`. Each runs once, in order, and either finishes or leaves nothing behind.

- Add the next number. Never edit one that has been released, because live databases have already run it. A test stops you.
- Only add: new tables, new columns, new indexes. Don’t rename or remove anything the version before still reads, or going back to that version will break.
- Add its line to `RELEASED` in `test/migrations.test.js`. The failing test shows the line to add.

## Who needs what

| To do this | You need |
|---|---|
| Change code, merge, publish the app | To be a collaborator on the GitHub repo |
| Read live logs, go back to an earlier version | To be a member of the Cloudflare account (**Manage account** > **Members** > **Invite members**) |
| Back up, load a copy, reset an admin’s password | The maintenance key, in `cloud/.env` on your computer |

Publishing goes through GitHub, so most maintainers never need Cloudflare. Merging into `main` changes the live app, so only add people you would trust with that.

## First set-up, once

One person does this, with their own free Cloudflare account.

1. Create the account at https://dash.cloudflare.com/sign-up. The free plan is enough.
2. Sign this computer in, make the Pages project, then publish. Its name becomes the site’s address and must be the same as `name` in `cloud/pages/wrangler.json`. If it also asks for a `workers.dev` name, any will do.
   ```bash
   npm ci && npm ci --prefix cloud
   npx --prefix cloud wrangler login
   npx --prefix cloud wrangler pages project create dutyledger --production-branch main
   npm run deploy
   ```
   A new address can take a few minutes to get its security certificate.
3. Make the maintenance key, using the site’s address:
   ```bash
   npm run live new-key https://dutyledger.pages.dev
   ```
4. Let GitHub publish from now on. In Cloudflare, open **Account API tokens**, create a token with **Edit Cloudflare Workers**, add the permission **Cloudflare Pages: Edit**, and limit it to this account. Then give GitHub the token and the account ID (`npx --prefix cloud wrangler whoami` shows it):
   ```bash
   gh secret set CLOUDFLARE_API_TOKEN
   gh variable set CLOUDFLARE_ACCOUNT_ID
   ```
   Each command asks for the value, so it never lands in your shell history. Until both exist, GitHub skips the Cloudflare step and everything else works.
5. Open the site, create the first account and create the department. That doctor is its admin, and approves everyone else.

## When something goes wrong

**A new version is broken.** Undo it and publish, then fix it on a branch:
```bash
git revert HEAD
git push
npm run deploy
```
The last line is only needed if GitHub isn’t publishing for you. For the server alone, `cd cloud && npx wrangler rollback` is quicker. Neither touches the data. Leave `migrations` in `cloud/wrangler.json` alone, because Cloudflare can’t go back past a change to it.

**An admin forgot their password.** `npm run live reset-link their@email` prints a link that works once, for 24 hours. For any other doctor, the admin does this in the app: Admin > Doctors > Reset password.

**You need to see what is happening.** `cd cloud && npx wrangler tail` shows live requests and errors.

**You need the data back.** A copy only loads into an empty database, so it can never overwrite records:
1. In `cloud/wrangler.json`, change `DATABASE_NAME` to a new name such as `main-2`, and publish. The old database stays as it was, under its old name.
2. `npm run live load data/backups/live-....json`. Everyone signs in again with the same password.

## Regular jobs

- **Weekly: `npm run live backup`.** It saves a full copy in `data/backups/`, which git ignores. It holds names, phone numbers and emails, so keep it private and never attach it to an issue.
- **Every few months:** `npm outdated` here and in `cloud/`, update, run both test commands, merge.

## Rules to keep

- This repo is public. Never commit a real name, phone number, email address, key, `.env` file or database.
- No one may edit a duty account, admins included. The database refuses it, and tests check that.
- A new web address in `server/app.js` must be added to the table in `test/access.test.js`, which says who may use it.
