'use strict';
/**
 * YouTube ko jorna — EK DAFA, laptop par:
 *   YT_CLIENT_ID=... YT_CLIENT_SECRET=... node tools/yt-auth.js
 * Browser khulega → apne channel wale Google account se Allow → yahan REFRESH TOKEN print hoga
 * → GitHub repo → Settings → Secrets → YT_REFRESH_TOKEN (aur YT_CLIENT_ID, YT_CLIENT_SECRET).
 *
 * Google Cloud mein: OAuth client type "Desktop app"; YouTube Data API v3 + YouTube Analytics API enable; apna account Test users mein.
 * Audit pass hone tak API se upload hui video private lock rehti hai — Settings → YouTube → "manual" rakhein.
 */
const http = require('http');
const { exec } = require('child_process');
const { SCOPES } = require('../worker/lib/youtube');

const id = process.env.YT_CLIENT_ID;
const secret = process.env.YT_CLIENT_SECRET;
if (!id || !secret) {
  console.error('YT_CLIENT_ID aur YT_CLIENT_SECRET env mein dein. Misaal:\n  YT_CLIENT_ID=xxx YT_CLIENT_SECRET=yyy node tools/yt-auth.js');
  process.exit(1);
}
const PORT = 8765;
const redirect = `http://127.0.0.1:${PORT}/cb`;
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent' })}`;

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/cb') return res.end();
  const code = u.searchParams.get('code');
  if (!code) {
    res.end('Code nahi mila: ' + (u.searchParams.get('error') || ''));
    return;
  }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) {
    res.end('Refresh token nahi mila: ' + JSON.stringify(j));
    console.error(j);
    process.exit(1);
  }
  res.end('Ho gaya! Terminal dekhein. Yeh tab band kar dein.');
  console.log('\nYT_REFRESH_TOKEN=' + j.refresh_token + '\n\nIsko GitHub Secrets mein YT_REFRESH_TOKEN ke naam se rakhein (kisi ko na dein).');
  setTimeout(() => process.exit(0), 300);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Browser mein kholein (khud na khule to copy karein):\n' + url + '\n');
  const cmd = process.platform === 'win32' ? `start "" "${url.replace(/&/g, '^&')}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
});
