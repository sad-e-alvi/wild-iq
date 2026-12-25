// node own-upload.js <place> <file> [<file> …]
// Puts the owner's own clips into the robot's storage: Release "dx-files" of hackytips01-star/hacky-tips (private),
// asset "own__<place>__<first number of the file name>.mp4" = storage path own/<place>/<id>.mp4 (worker/lib/ghstore.js place).
// The token comes from git's own credential store and is never printed.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

const REPO = 'hackytips01-star/hacky-tips';
const TAG = 'dx-files';
const out0 = execSync('git credential fill', { input: `protocol=https\nhost=github.com\nusername=hackytips01-star\npath=${REPO}.git\n\n`, env: { ...process.env, GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' }, stdio: ['pipe', 'pipe', 'ignore'] }).toString();
const tok = (/^password=(.*)$/m.exec(out0) || [])[1] || '';
const H = { authorization: 'Bearer ' + tok, 'user-agent': 'wild-iq-tools', accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { ...H, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: r.status, ok: r.ok, json, text: text.slice(0, 200) };
}

function send(rid, asset, file, size) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { method: 'POST', host: 'uploads.github.com', path: `/repos/${REPO}/releases/${rid}/assets?name=${encodeURIComponent(asset)}`, headers: { ...H, 'content-type': 'video/mp4', 'content-length': String(size) } },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not JSON */
          }
          resolve({ status: res.statusCode, json, text: text.slice(0, 200) });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(10 * 60e3, () => req.destroy(new Error('no data for 10 minutes')));
    let sent = 0;
    let last = Date.now();
    const t0 = Date.now();
    const rs = fs.createReadStream(file, { highWaterMark: 256 * 1024 });
    rs.on('data', (c) => {
      sent += c.length;
      if (Date.now() - last > 20000) {
        last = Date.now();
        say(`   ${(sent / 1e6).toFixed(1)} / ${(size / 1e6).toFixed(1)} MB read, ${Math.round(sent / 1024 / ((Date.now() - t0) / 1000))} KB/s`);
      }
    });
    rs.on('error', reject);
    rs.pipe(req);
  });
}

(async () => {
  if (!tok) return say('no token from git credential');
  const [place, ...files] = process.argv.slice(2);
  if (!/^[a-z0-9-]+$/.test(place || '') || !files.length) return say('usage: node own-upload.js <place> <file> …');
  let rel = await api('GET', `https://api.github.com/repos/${REPO}/releases/tags/${TAG}`);
  if (rel.status === 404) {
    rel = await api('POST', `https://api.github.com/repos/${REPO}/releases`, { tag_name: TAG, name: 'Channel files', body: 'Channel robot ki files (video, Shorts, awaaz, thumbnails). Haath se na hatayein: dashboard ka Storage page istemal karein.', prerelease: true });
  }
  if (!rel.ok) return say('release', rel.status, rel.text);
  const rid = rel.json.id;
  say(`release ${TAG} = ${rid}`);
  const list = files.map((f) => ({ f, size: fs.statSync(f).size, id: (/^(\d+)/.exec(path.basename(f)) || [])[1] })).sort((a, b) => a.size - b.size);
  let bad = 0;
  for (const { f, size, id } of list) {
    if (!id) {
      bad++;
      say('no number in the name:', path.basename(f));
      continue;
    }
    const asset = `own__${place}__${id}.mp4`;
    const have = await api('GET', `https://api.github.com/repos/${REPO}/releases/${rid}/assets?per_page=100`);
    const old = (have.json || []).find((a) => a.name === asset);
    if (old && old.state === 'uploaded' && old.size === size) {
      say(`${asset}: already there (${(size / 1e6).toFixed(1)} MB)`);
      continue;
    }
    if (old) {
      const d = await api('DELETE', `https://api.github.com/repos/${REPO}/releases/assets/${old.id}`);
      say(`${asset}: removed an unfinished copy (${d.status})`);
    }
    say(`${asset}: sending ${(size / 1e6).toFixed(1)} MB`);
    let r = null;
    for (let k = 0; k < 2 && !(r && r.status === 201); k++) {
      try {
        r = await send(rid, asset, f, size);
      } catch (e) {
        r = { status: 0, text: String(e.message) };
      }
      if (r.status !== 201) {
        say(`${asset}: try ${k + 1} failed (${r.status}) ${r.text}`);
        const again = await api('GET', `https://api.github.com/repos/${REPO}/releases/${rid}/assets?per_page=100`);
        const half = (again.json || []).find((a) => a.name === asset);
        if (half) await api('DELETE', `https://api.github.com/repos/${REPO}/releases/assets/${half.id}`);
      }
    }
    if (r.status === 201 && r.json?.size === size) say(`${asset}: OK (${(size / 1e6).toFixed(1)} MB)`);
    else {
      bad++;
      say(`${asset}: NOT uploaded`);
    }
  }
  say(bad ? `DONE with ${bad} problem(s)` : 'DONE all files uploaded');
})().catch((e) => say('ERR', e.message));
