'use strict';
/**
 * files.js — files kahan rakhi jati hain. Teen jagah, isi tarteeb se:
 *   github  GitHub Releases (lib/ghstore.js) — 2026-12-14 se asli jagah: muft, kul size aur data ki koi hadd nahi.
 *   blob    Vercel Blob — pehle yahi tha. Muft hadd (1 GB / 10 GB mahina) par Vercel ne poora store band kar diya.
 *           Ab sirf purane links parhne aur hatane ke liye (FILES_STORE=blob se wapas likhne ke liye bhi).
 *   local   .data/files — laptop aur selftest (MOCK).
 * Har link apni jagah khud batata hai: "/gh/…" GitHub, "https://…blob.vercel-storage.com/…" Blob, "/files/…" local.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { ENV, LOCAL_DIR, fetchRetry, uid, UserError, log } = require('./core');
const GH = require('./ghstore');

const USE_BLOB = Boolean(ENV.BLOB_READ_WRITE_TOKEN);
const STORE = GH.ON ? 'github' : USE_BLOB ? 'blob' : 'local';
const isLocalUrl = (u) => String(u || '').startsWith('/files/');
const localPathOf = (u) => path.join(LOCAL_DIR, 'files', decodeURIComponent(String(u).slice('/files/'.length).split('?')[0]));
const isBlobUrl = (u) => /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//i.test(String(u || ''));
const isGhUrl = (u) => !isBlobUrl(u) && GH.isUrl(u);
const isHttp = (u) => /^https?:\/\//i.test(String(u || ''));
/** Link → storage ka rasta: "https://…/videos/<id>/final.mp4?v=x", "/gh/<id>.<sig>/videos/<id>/final.mp4" ya "/files/videos/<id>/final.mp4" → "videos/<id>/final.mp4" */
const pathOf = (u) => {
  const g = GH.parse(u);
  if (g) return g.path;
  const s = String(u || '').split('?')[0].replace(/^https?:\/\/[^/]+\//i, '').replace(/^\/files\//, '').replace(/^\/+/, '');
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function assertStorage() {
  if (STORE === 'local' && (ENV.VERCEL || ENV.HOSTED_ON)) throw new UserError('File storage nahi juri: Vercel ya Netlify env mein GH_TOKEN aur GH_REPO lagayein (docs/SETUP.md), phir Redeploy.', 503);
}

const MIME = { '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.srt': 'text/plain; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.ass': 'text/plain; charset=utf-8' };
const mimeOf = (name) => MIME[path.extname(String(name).split('?')[0]).toLowerCase()] || 'application/octet-stream';

/**
 * data: Buffer | string | "file:<path>" ; name: "videos/<id>/final.mp4"
 * opts.version: link ke aakhir mein ?v=<waqt>. Jo file usi naam se dobara likhi jati hai (dobara bani video, thumbnail,
 * dobara record hui awaaz) us ka link wahi rehta hai aur browser mahina bhar purani file dikhata rehta hai — owner ko
 * dobara bani video ki jagah purani video aur purane thumbnail nazar aaye (2026-12-08). Naya ?v= naya link hai.
 */
async function putFile(name, data, contentType, opts = {}) {
  assertStorage();
  const fromFile = typeof data === 'string' && data.startsWith('file:') ? data.slice(5) : null;
  const type = contentType || mimeOf(name);
  if (STORE === 'local') {
    const rel = name.replace(/[^\w./-]+/g, '_');
    const file = path.join(LOCAL_DIR, 'files', rel);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    if (fromFile) await fsp.copyFile(fromFile, file);
    else await fsp.writeFile(file, data);
    return `/files/${rel}?v=${uid(2)}`;
  }
  if (STORE === 'github') {
    // poori file yaad-dasht mein: sab se bari file (video, ~250 MB) robot ke server par aaram se aa jati hai
    const url = await GH.put(name.replace(/[^\w./-]+/g, '_'), fromFile ? await fsp.readFile(fromFile) : data, type);
    return opts.version ? `${url}?v=${Date.now().toString(36)}` : url;
  }
  const { put } = require('@vercel/blob');
  const size = fromFile ? (await fsp.stat(fromFile)).size : Buffer.byteLength(data);
  const body = fromFile ? fs.createReadStream(fromFile) : data;
  const r = await put(name, body, { access: 'public', contentType: type, addRandomSuffix: false, allowOverwrite: true, multipart: size > 20e6 });
  return opts.version ? `${r.url}?v=${Date.now().toString(36)}` : r.url;
}

/** Link wali file kholo: Response jaisi cheez ({ ok, status, body, text(), arrayBuffer() }) */
async function openUrl(url, opts = {}) {
  if (isGhUrl(url)) return GH.open(url);
  return fetchRetry(url, opts, 'File');
}

/**
 * Storage chal rahi hai? Ek chhoti file likh kar us ka link khol kar dekhta hai. Wapas { ok, why }.
 * 2026-12-14: Vercel (Hobby) ne muft hadd paar hone par poora store band kar diya — har link 403 "Your store is
 * blocked", 30 din tak. Aisi haalat mein video banana bekaar hai aur awaaz ke paise zaya hote hain (awaaz ban jati
 * hai, file nahi rakhi ja sakti), is liye run.js har video se pehle yeh dekhta hai.
 */
async function storageCheck({ blob = STORE !== 'local', write = putFile, read = (u) => openUrl(u, { timeout: 30e3 }), del = delFiles, waitMs = 4000 } = {}) {
  if (!blob) return { ok: true, why: '' };
  // Har jaanch ki apni file. Pehle sab "checks/alive.txt" likhte the: do runs ek saath chalein (2026-12-14: do "make"
  // ek hi lamhe mein) to ek us file ko hata kar dobara likhta aur doosra usi lamhe parhta → 404, aur dono run
  // "File storage band hai" keh kar ruk jate, jab ke storage theek tha.
  const name = `checks/alive-${String(ENV.GITHUB_RUN_ID || Date.now().toString(36))}-${Math.random().toString(36).slice(2, 7)}.txt`;
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = await write(name, new Date().toISOString(), 'text/plain; charset=utf-8', { version: true });
      const res = await read(url);
      if (res.ok) {
        await Promise.resolve(del([url])).catch(() => {}); // jaanch ki file ka kaam khatam; na hate to bhi theek (Storage page ka "test files" group)
        return { ok: true, why: '' };
      }
      why = `${res.status} ${(await res.text().catch(() => '')).trim().slice(0, 80)}`;
    } catch (e) {
      why = String(e.message || e).slice(0, 160);
    }
    // sirf "nahi mili" (404) par ek dafa aur: GitHub kabhi abhi likhi hui file foran nahi deta. Band store (403) foran jawab deta hai.
    if (attempt || !/\b404\b|not found/i.test(why)) break;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  return { ok: false, why };
}

/** Storage band ho to yahin ruk jao (paise wale qadam se pehle), saaf wajah ke saath */
async function needStorage() {
  const s = await storageCheck();
  if (!s.ok) throw new UserError(`File storage band hai (${s.why}). Video nahi banayi gayi, awaaz ke credits kharch nahi hue. Storage theek hone ke baad dobara chalayein.`, 503);
}

/**
 * Links wali files hatao (har link apni jagah se). Blob / local ki nakami sirf log hoti hai (file na bhi hate to kaam
 * chalta hai); GitHub par ijazat na ho to UserError upar jata hai — warna Storage page "hat gayi" kehta aur record se
 * links mit jate jab ke files wahin parri rehtin.
 */
async function delFiles(urls) {
  const list = (urls || []).filter(Boolean);
  if (!list.length) return;
  try {
    for (const u of list.filter(isLocalUrl)) await fsp.unlink(localPathOf(u)).catch(() => {});
    const blobs = list.filter(isBlobUrl).map((u) => String(u).split('?')[0]);
    if (USE_BLOB) for (let i = 0; i < blobs.length; i += 100) await require('@vercel/blob').del(blobs.slice(i, i + 100));
  } catch (e) {
    log('delete files', e.message);
  }
  const gh = list.filter(isGhUrl);
  if (gh.length && GH.ON) await GH.del(gh);
}

async function blobList(prefix) {
  const { list } = require('@vercel/blob');
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    out.push(...page.blobs.map((b) => ({ path: b.pathname, size: b.size, at: new Date(b.uploadedAt).toISOString(), url: b.url, store: 'blob' })));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/**
 * Storage ki sab files (dashboard ka Storage page): [{ path, size, at, url, store }].
 * GitHub ke saath purani Blob files bhi (jab Blob khula ho), taake woh bhi dikhen aur hatayi ja saken.
 */
async function listFiles(prefix = '') {
  if (STORE === 'local') {
    const root = path.join(LOCAL_DIR, 'files');
    const out = [];
    const walk = async (dir) => {
      for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else {
          const st = await fsp.stat(full);
          const rel = path.relative(root, full).split(path.sep).join('/');
          if (rel.startsWith(prefix)) out.push({ path: rel, size: st.size, at: st.mtime.toISOString(), url: `/files/${rel}`, store: 'local' });
        }
      }
    };
    await walk(root);
    return out;
  }
  if (STORE === 'blob') return blobList(prefix);
  // Purana Blob band hai (2026-12-14): us ki list nakam ho ya atak jaye to Storage page na ruke — 8 second, phir us ke baghair
  // (2026-12-22: timer sirf tab banta hai jab Blob dekhna ho — pehle har baar banta tha aur Blob band ho to us ka "reject"
  // kisi ke haath na aata: 8 second baad robot gir jata, Storage: files hatana kabhi poora na hota)
  const late = () => new Promise((_, no) => setTimeout(() => no(new Error('jawab nahi aaya')), 8e3).unref());
  const old = USE_BLOB ? await Promise.race([blobList(prefix), late()]).catch((e) => (log('blob list', e.message), [])) : [];
  return [...(await GH.list(prefix)).map((f) => ({ ...f, store: 'github' })), ...old];
}

/** <prefix> ke neeche jo files <days> din se purani hain (aur match(pathname) sach ho), hata do. Wapas: hati hui files ke raste. */
async function cleanup(prefix, days, match = () => true) {
  if (STORE === 'local') return [];
  // GitHub asli jagah ho to purane Blob ko khud nahi chherte: wahan teen videos band parri hain (2026-12-14) jo owner
  // ne abhi dekhi bhi nahi — store khulte hi safai unhein mita deti. Woh sirf Storage page se, haath se, hatti hain.
  if (STORE === 'github') return GH.cleanup(prefix, days, match);
  const gone = [];
  const { list, del } = require('@vercel/blob');
  const cutoff = Date.now() - days * 864e5;
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 500 });
    const old = page.blobs.filter((b) => new Date(b.uploadedAt).getTime() < cutoff && match(b.pathname || ''));
    if (old.length) {
      await del(old.map((b) => b.url));
      gone.push(...old.map((b) => b.pathname));
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return gone;
}

async function readBytes(url) {
  if (isLocalUrl(url)) return fsp.readFile(localPathOf(url));
  if (!isGhUrl(url) && !isHttp(url)) return fsp.readFile(url);
  const res = await openUrl(url);
  if (!res.ok) throw new Error(`File nahi khuli (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Link wali file abhi parhi ja sakti hai? Poori file nahi utarti: ek chhoti request (Blob / http: pehla 1 byte; GitHub:
 * file ka dastakhat wala link, jo file nahi bhejta), zyada se zyada `timeout` ms. Wapas HTTP status (200 / 206 = khuli,
 * 403 / 404 = band ya nahi mili), ya 0 = pata nahi chala (network ki ghalti, waqt khatam, laptop ki apni file) — 0 par
 * koi faisla nahi karna. GitHub ka 403 bhi 0 hai: woh raftaar ki hadd ya token ki ijazat hai, file ki haalat nahi
 * (token run.js ka needStorage pehle hi parakhta hai). 2026-12-14: purane Vercel Blob ka har link 403 deta hai —
 * run.js needVoiceFiles isi se "Re-render" / "Replace clip" record chhoone se pehle rokta hai.
 */
async function peekUrl(url, timeout = 10e3) {
  try {
    if (isGhUrl(url)) {
      let timer;
      const late = new Promise((r) => (timer = setTimeout(() => r({ status: 0 }), timeout)));
      const r = await Promise.race([GH.signedUrl(GH.parse(url).id), late]).finally(() => clearTimeout(timer));
      return r.status === 302 ? 200 : r.status === 404 ? 404 : 0;
    }
    if (!isHttp(url)) return 0;
    const res = await fetch(url, { headers: { range: 'bytes=0-0' }, signal: AbortSignal.timeout(timeout) });
    await Promise.resolve(res.body?.cancel?.()).catch(() => {});
    return Number(res.status) || 0;
  } catch {
    return 0;
  }
}

/**
 * Raste se ek file ka link ("videos/<id>/audio/partial.json"), ya '' = nahi mili. Laptop: .data/files; GitHub: us video
 * ka release (ghstore.find, poori list ke baghair); purana Blob (band hai) par nahi dhoondte: ''.
 */
async function findFile(name) {
  const rel = String(name || '').replace(/^\/+/, '').replace(/[^\w./-]+/g, '_');
  if (STORE === 'local') return fs.existsSync(path.join(LOCAL_DIR, 'files', rel)) ? `/files/${rel}` : '';
  if (STORE === 'github') return GH.find(rel);
  return '';
}

async function downloadTo(url, file, headers = {}) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  if (isLocalUrl(url)) return fsp.copyFile(localPathOf(url), file);
  if (String(url).startsWith('file:')) return fsp.copyFile(String(url).replace(/^file:(\/\/)?/, ''), file); // "file:/tmp/x.mp4" (mock)
  if (!isGhUrl(url) && !isHttp(url)) return fsp.copyFile(url, file);
  const res = await openUrl(url, { headers, timeout: 180e3 });
  if (!res.ok || !res.body) throw new Error(`Download nahi hua (${res.status}) ${String(url).slice(0, 80)}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
  const st = await fsp.stat(file);
  if (st.size < 1000) throw new Error(`Download adhoora (${st.size} bytes) ${String(url).slice(0, 80)}`);
  return file;
}

module.exports = { USE_BLOB, STORE, putFile, storageCheck, needStorage, delFiles, listFiles, cleanup, readBytes, downloadTo, isLocalUrl, localPathOf, pathOf, isBlobUrl, isGhUrl, isHttp, mimeOf, assertStorage };
module.exports.peekUrl = peekUrl; // run.js needVoiceFiles (2026-12-14)
module.exports.findFile = findFile; // steps/voice.js: record par na likhi ja saki adhoori awaaz (partial.json)
