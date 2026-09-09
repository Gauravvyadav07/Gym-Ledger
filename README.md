# Gym Ledger — deployment guide

This app is a static frontend (`public/index.html`) plus Vercel serverless
functions (`/api`) backed by a Neon Postgres database. There is no separate
server to run — Vercel hosts both the static file and the functions.

## 1. Create the database (Neon)

1. Sign up at https://neon.tech (free tier is enough to start).
2. Create a project → copy the **pooled connection string** shown in the
   dashboard. That's your `DATABASE_URL`.
3. Run the schema against it:
   ```
   psql "$DATABASE_URL" -f db/schema.sql
   ```
   (No `psql`? Paste the contents of `db/schema.sql` into Neon's SQL editor
   in the browser and run it there instead.)

## 2. Generate secrets

Run these three times (once each) and keep the output somewhere safe —
you'll paste them into Vercel in step 4:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # SETUP_SECRET
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # CRON_SECRET
```

## 3. Google Cloud project (for Drive backups — can be done later)

You can deploy and use the whole app without this; Drive backup just won't
work until you do this step.

1. https://console.cloud.google.com → new project.
2. APIs & Services → Library → enable **Google Drive API**.
3. APIs & Services → OAuth consent screen → External → fill the minimum
   required fields → add your own Google account as a test user (this keeps
   the app in "Testing" mode, which is fine for personal/internal use and
   doesn't require Google's app-review process).
4. APIs & Services → Credentials → Create Credentials → OAuth client ID →
   type **Web application**.
   - Authorized redirect URI: `https://<your-vercel-domain>/api/backup/google-callback`
   - Copy the Client ID and Client Secret.

## 4. Deploy to Vercel

1. Push this project to a GitHub repo.
2. https://vercel.com → New Project → import that repo.
3. Before the first deploy (or right after, then redeploy), go to
   Project → Settings → Environment Variables and add every variable from
   `.env.example` with your real values. Set `GOOGLE_REDIRECT_URI` to match
   the exact URL you registered in step 3 (Vercel gives you the domain on
   first deploy, e.g. `gym-ledger-yourname.vercel.app`).
4. Deploy.

## 5. Create your admin account (one time)

With `SETUP_SECRET` set in Vercel, call the bootstrap endpoint once:
```
curl -X POST https://your-app.vercel.app/api/auth/bootstrap \
  -H "Content-Type: application/json" \
  -d '{"setupSecret":"<your SETUP_SECRET value>","username":"gymadmin","password":"Your-Str0ng-Pass!"}'
```
Password must be 10+ characters with an uppercase letter, lowercase letter,
number, and symbol. After this succeeds, **delete `SETUP_SECRET` from Vercel's
environment variables and redeploy** — the endpoint refuses to run without it,
so removing it locks the door behind you.

## 6. Migrate your existing data

1. In the *old* app (the one running as a Claude.ai artifact), go to
   **Backup & Export → Download full backup (JSON)**.
2. On your own machine, with Node installed:
   ```
   npm install
   DATABASE_URL="<your Neon connection string>" node db/import-backup.js ~/Downloads/ledger-backup-2026-XX-XX.json
   ```
3. Read the verification output at the end — it tells you the member/payment
   counts in the file versus what's now in the database. **Do not delete the
   old app or the JSON file** until those counts match and you've spot-checked
   a few members in the new app.

## 7. Connect Google Drive (optional, for automatic backups)

1. Log into the new app → Settings → Backup & restore → **Connect Google Drive**.
2. Approve the Google consent screen (only "create files this app makes" access
   is requested — not your whole Drive).
3. Click **Backup now** to confirm it works, then check your Drive for a
   "Gym Management Backups" folder.
4. Automatic daily backups run via Vercel Cron (already configured in
   `vercel.json`) as long as `auto_backup_enabled` is on in Settings.

## 8. Run the tests from your original checklist

- **Reopen test:** register a test member, add a payment, close the browser
  entirely, reopen, log in, confirm both are still there.
- **Credential change test:** change the username and password in Settings →
  Admin account, log out, confirm the old credentials fail and the new ones work.
- **Unauthorized access test:** open a private/incognito window and try
  `https://your-app.vercel.app/api/members` directly — you should get
  `401 {"error":"Not authenticated."}`, not data.
- **Credential exposure test:** view page source / Network tab in the browser
  — you should find no password, `DATABASE_URL`, or Google client secret
  anywhere in what's sent to the browser.

## What's simplified vs. your original spec, on purpose

- **Single admin account**, not a multi-user permission system — the app
  only ever had one shared login, and adding real multi-user roles is a
  meaningfully bigger project than this pass covers. Easy to extend later
  since `admin_accounts` is already its own table.
- **Rate limiting** is basic per-account lockout (5 failed attempts → 15 min),
  not IP-based throttling — sufficient for a single-tenant gym app, weaker
  than what you'd want for a public multi-tenant product.
- The **audit log has no UI page** yet — the data is captured (`/api/audit`),
  but I didn't build a Settings → Security → Audit Log screen. Straightforward
  to add if useful.
- **Google OAuth app stays in "Testing" mode** by default, which caps it at
  100 test users and requires refreshing consent periodically — fine for your
  own gym, but flag it if you ever want to hand this app to other gyms.

## Known limitation I want to be upfront about

I built and syntax-checked every file, but this sandbox has no network access,
so none of this has actually run against a live Neon database or Google's
OAuth servers. Treat the first deploy as a real test pass — bring back any
error messages you hit and I'll debug from those directly.

## Project upgrade: attendance, analytics, QR and recovery

For an existing Neon database, run `db/migrate-project-upgrade.sql` once. It is designed to be safe to run repeatedly and adds the attendance table plus compatibility columns used by the current app.

The upgraded application includes:
- Advanced dashboard with six-month revenue and attendance trends.
- Daily attendance with server-side timestamps, check-in/check-out, and audit events.
- Member QR identity cards generated server-side; the QR contains only the member identifier.
- Financial analytics: collection trends, payment-mode and membership-plan breakdowns, and a documented weighted-moving-average forecast.
- Member insights: attendance, renewals, last visit, outstanding balance, and an explainable renewal-likelihood score.
- Activity log for operational actions.
- Google Drive encrypted backups including attendance data, plus pre-restore safety backups.
- Local JSON/CSV/Excel exports, including attendance.

### Predictive component

The renewal component is intentionally an **explainable predictive score**, not a falsely-labelled machine-learning model. It combines attendance rate, renewal history, outstanding balance, visit recency, and expiry state. This is appropriate until the gym has enough labelled historical data to train and validate an actual ML model.
