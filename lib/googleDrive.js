// lib/googleDrive.js
const { google } = require('googleapis');
const { Readable } = require('stream');
const { sql } = require('./db');
const { encryptString, decryptString } = require('./crypto');

const SCOPES = ['https://www.googleapis.com/auth/drive.file']; // only files this app creates — not full Drive access
const FOLDER_NAME = 'Gym Management Backups';

function getOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI // e.g. https://your-app.vercel.app/api/backup/google-callback
  );
}

function getAuthUrl(state) {
  const client = getOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // force refresh_token issuance every time, needed since Google only returns it once
    scope: SCOPES,
    state,
  });
}

async function exchangeCodeAndStore(code) {
  const client = getOAuthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('Google did not return a refresh token. Revoke app access at https://myaccount.google.com/permissions and try connecting again.');
  }
  const encrypted = encryptString(tokens.refresh_token);
  await sql`UPDATE app_settings SET google_refresh_token = ${encrypted} WHERE id = true`;
}

async function getAuthorizedClient() {
  const rows = await sql`SELECT google_refresh_token FROM app_settings WHERE id = true`;
  const enc = rows[0]?.google_refresh_token;
  if (!enc) return null;
  const refreshToken = decryptString(enc);
  const client = getOAuthClient();
  client.setCredentials({ refresh_token: refreshToken });
  return client;
}

async function getOrCreateBackupFolder(drive) {
  const found = await drive.files.list({
    q: `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name)',
  });
  if (found.data.files.length) return found.data.files[0].id;
  const created = await drive.files.create({
    requestBody: { name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' },
    fields: 'id',
  });
  return created.data.id;
}

async function uploadBackup(filename, encryptedContent) {
  const authClient = await getAuthorizedClient();
  if (!authClient) throw new Error('Google Drive is not connected. Connect it in Settings → Backup & Restore.');
  const drive = google.drive({ version: 'v3', auth: authClient });
  const folderId = await getOrCreateBackupFolder(drive);
  const res = await drive.files.create({
    requestBody: { name: filename, parents: [folderId] },
    media: { mimeType: 'application/octet-stream', body: Readable.from([encryptedContent]) },
    fields: 'id, size',
  });
  return { fileId: res.data.id, size: Number(res.data.size || encryptedContent.length) };
}

async function downloadBackup(fileId) {
  const authClient = await getAuthorizedClient();
  if (!authClient) throw new Error('Google Drive is not connected.');
  const drive = google.drive({ version: 'v3', auth: authClient });
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'text' });
  return res.data;
}

async function deleteBackupFile(fileId) {
  const authClient = await getAuthorizedClient();
  if (!authClient) return;
  const drive = google.drive({ version: 'v3', auth: authClient });
  await drive.files.delete({ fileId }).catch(() => {}); // best-effort
}

module.exports = { getAuthUrl, exchangeCodeAndStore, uploadBackup, downloadBackup, deleteBackupFile, getAuthorizedClient };
