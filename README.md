# Gym Ledger — deployment guide

Gym Ledger is a static frontend (`public/index.html`) plus Vercel serverless
functions (`/api`) backed by Neon Postgres. There is no separate server to run.

## 1. Create the database (Neon)

1. Create a Neon project and copy the pooled connection string as `DATABASE_URL`.
2. Run `db/schema.sql` in the Neon SQL editor, or:
   ```
   psql "$DATABASE_URL" -f db/schema.sql
   ```

If you are upgrading an existing database from an earlier Gym Ledger build, also
run `db/migrate-remove-google-drive.sql` once to remove the retired remote-backup
columns and table.

## 2. Generate secrets

Generate these values and keep them private:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # AUTH_SECRET
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # SETUP_SECRET
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"      # CRON_SECRET
```

## 3. Deploy to Vercel

1. Push this project to GitHub.
2. Import the repository into Vercel.
3. Add these Production environment variables in **Project → Settings → Environment Variables**:
   - `DATABASE_URL`
   - `AUTH_SECRET`
   - `SETUP_SECRET` (only until the first admin account is created)
   - `CRON_SECRET`
   - `RESEND_API_KEY` / `RESEND_FROM_EMAIL` if email reminders are enabled
   - `BLOB_READ_WRITE_TOKEN` if member photos use Vercel Blob
4. Deploy.

## 4. Create the admin account

With `SETUP_SECRET` set in Vercel, call the bootstrap endpoint once:
```
curl -X POST https://your-app.vercel.app/api/auth/bootstrap \
  -H "Content-Type: application/json" \
  -d '{"setupSecret":"<your SETUP_SECRET value>","username":"gymadmin","password":"Your-Str0ng-Pass!"}'
```

After the account is created, remove `SETUP_SECRET` from Vercel and redeploy.

## 5. Migrate existing data

Use the full JSON export from the previous Gym Ledger build, then run:
```
npm install
DATABASE_URL="<your Neon connection string>" node db/import-backup.js ~/Downloads/ledger-backup.json
```

Check the verification counts before discarding the original JSON file.

## 6. Backups and exports

The application does **not** connect to a third-party cloud storage service.
The database is the live source of truth. From **Backup & Export**, you can
download a complete server-generated JSON copy, plus CSV/Excel exports for
common reporting needs. Keep important JSON backups in a secure location.

## 7. Basic verification

- Register a test member, add a payment, close the browser, reopen and confirm the data persists.
- Change the admin username/password, log out, and verify the new credentials.
- In an incognito window, request `/api/members` without logging in; it should return `401`.
- Inspect page source/network requests and confirm secrets such as `DATABASE_URL` and passwords are never sent to the browser.

## Current scope

- Member management and profiles
- Payment and receipt management
- Reports and financial analytics
- CSV/Excel/JSON exports
- Email reminders
- Audit log
- Secure admin authentication
- No attendance module
- No QR member-ID module
- No Google Drive/OAuth integration

## PWA / Installable app

Gym Ledger includes a Progressive Web App shell. When served over HTTPS (such as on Vercel), supported browsers can install it as a standalone app with its own icon. The service worker caches only the non-sensitive application shell; `/api/*` requests are deliberately not cached.

- Desktop/mobile install: use the browser's Install / Add to Home Screen option, or the Install app button in Settings when supported.
- Offline shell: the interface can open from cache after the first successful visit.
- Offline data: member, payment, login and settings API requests still require the server/database connection.
- Icons and manifest: `public/icons/` and `public/manifest.webmanifest`.
- Service worker: `public/sw.js`.
