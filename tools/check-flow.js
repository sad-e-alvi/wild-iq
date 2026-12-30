'use strict';
/**
 * tools/check.js ka hissa (package D, 2026-12-18): flow, Keys page, dashboard.
 *   keysStore()    Settings → Keys: saved key kisi jawab mein nahi (har route ka jawab dekha jata hai), ghalat / ghayab
 *                  KEYS_SECRET = "not set" (koi throw nahi), loadKeys pehle ::add-mask:: phir env, env wali key jeet'ti
 *                  hai, save / delete / test audit mein naam ke saath (value kabhi nahi), robot ka main() keys sab se pehle.
 *   scriptGate()   script ke baad record "review", koi awaaz nahi; Telegram "Script tayyar hai — approve karein";
 *                  roz ka run review wali script ki awaaz nahi banata (upload ke din yaad-dihani); Edit line: hindse /
 *                  angrezi harf / fixed line nahi, edit record + audit mein; Approve → robot "make" from voice; qadam ke minute.
 *   dayEarly()     upload se pehle wale din ka run kal ki video banata hai aur manzoori par rukta hai; dobara run nayi
 *                  nahi banata; manzoori OFF = poori video ek din pehle; neurons par ruki video agle run mein wahin se,
 *                  "do dafa" ki ginti ke baghair.
 *   uploadFacts()  upload guide: Education (27), not made for kids, altered content Yes (AI tasveerein), sahi playlist.
 *   pollTiming()   dashboard ki polling: kaam ke dauran 5 s, warna 3 min, 20 min bina hile band, chhupa tab band.
 * Koi network nahi (MOCK), koi asli key nahi: test ki keys nakli lafz hain.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const fail = (m) => {
  throw new Error(`flow: ${m}`);
};

/** Dashboard ki API seedha (server ke baghair): { status, body (kacha matn), json } */
function call(method, url, body) {
  const api = require('../api/index.js');
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) {
        this.headers[k] = v;
      },
      end(b) {
        const raw = String(b ?? '');
        let json = null;
        try {
          json = JSON.parse(raw);
        } catch {}
        resolve({ status: res.statusCode, body: raw, json });
      },
    };
    api({ method, url, headers: {}, body: body || {} }, res);
  });
}
const ok = async (method, url, body) => {
  const r = await call(method, url, body);
  if (r.status >= 400) fail(`${method} ${url}: ${r.status} ${r.body.slice(0, 200)}`);
  return r;
};

/** Robot ko alag process mein chalane ki jagah hukm pakro (API ka runWorker → child_process.spawn) */
function catchSpawn() {
  const cp = require('child_process');
  const was = cp.spawn;
  const sent = [];
  cp.spawn = (cmd, args) => (sent.push(args), { unref() {} });
  return { sent, restore: () => (cp.spawn = was) };
}
/** API ke bane kaam (job) band karo: asli robot khud karta hai, yahan hum robot ka hissa seedha chalate hain */
async function closeJobs(id) {
  const Sys = require('../worker/lib/system');
  for (const j of await Sys.activeJobs()) if (!id || j.video_id === id || !j.video_id) await Sys.finishJob(j.id, { ok: true });
}

/* ================================================================ keys */
async function keysStore() {
  const Keys = require('../worker/lib/keys');
  const { db } = require('../worker/lib/db');
  const S = require('../worker/lib/state');
  const ENV = process.env;
  const NAMES = ['GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'TELEGRAM_BOT_TOKEN', 'CF_AI_TOKEN'];
  const keep = { secret: ENV.KEYS_SECRET, store: await db.get('keys'), audit: await db.get('audit'), env: Object.fromEntries(NAMES.map((n) => [n, ENV[n]])) };
  for (const n of NAMES) delete ENV[n];
  const SECRET = 'check-keys-secret-0123456789abcdef';
  // nakli keys — har ek alag, lambi aur pehchani ja sakne wali taake kisi bhi jawab mein mile to pakri jaye
  const VAL = { GEMINI_API_KEY: 'AIzaCHECKgeminiValue-7f3a9c21', ELEVENLABS_API_KEY: 'sk_checkELEVENvalue_5b8d2e', TELEGRAM_BOT_TOKEN: '123456:CHECKtelegramTokenValue_x', CF_AI_TOKEN: 'cfCHECKworkersAiToken0042' };
  try {
    ENV.KEYS_SECRET = SECRET;
    Keys._reset();
    await db.del('keys');
    // ---- save (PUT), har jawab mein value nahi
    const bodies = [];
    for (const [name, value] of Object.entries(VAL)) {
      const r = await ok('PUT', `/api/keys/${name}`, { value: `  ${value}\n` });
      bodies.push([`PUT ${name}`, r.body]);
      const row = r.json.keys.find((k) => k.name === name);
      if (!row?.set || row.last4 !== value.slice(-4) || row.by !== 'local' || !row.saved_at || 'value' in row) fail(`save ke baad status ghalat: ${JSON.stringify(row)}`);
    }
    const stored = JSON.stringify(await db.get('keys'));
    for (const v of Object.values(VAL)) if (stored.includes(v)) fail('key database mein khuli (bina tale) likhi gayi');
    // ---- har route ka jawab: state, keys, status, audit, storage, video, test, delete
    const any = (await S.listVideos(5))[0];
    const routes = [['GET', '/api/state'], ['GET', '/api/keys'], ['GET', '/api/status'], ['GET', '/api/audit'], ['GET', '/api/storage'], ['GET', '/api/ideas'], ['GET', '/api/voices'], ...(any ? [['GET', `/api/videos/${any.id}`]] : []), ['POST', '/api/keys/GEMINI_API_KEY/test'], ['POST', '/api/keys/TELEGRAM_BOT_TOKEN/test'], ['GET', '/api/nahi-hai'], ['PUT', '/api/keys/NOT_A_KEY', { value: VAL.GEMINI_API_KEY }], ['PUT', '/api/keys/GEMINI_API_KEY', { value: 'a b' }]];
    for (const [m, u, b] of routes) bodies.push([`${m} ${u}`, (await call(m, u, b)).body]);
    // service ki ghalti ke jumle mein key aa jaye (jaise Telegram ka URL): jawab mein phir bhi ••••
    const check = require('../worker/steps/check');
    const testWas = check.testKey;
    check.testKey = async () => ({ ok: false, detail: `connection fail: https://api.telegram.org/bot${VAL.TELEGRAM_BOT_TOKEN}/getMe`, ms: 1 });
    const leaky = await call('POST', '/api/keys/TELEGRAM_BOT_TOKEN/test');
    check.testKey = testWas;
    bodies.push(['POST test (ghalti mein key)', leaky.body]);
    if (!leaky.body.includes('••••')) fail('ghalti ke jumle wali key •••• nahi bani');
    const del = await ok('DELETE', '/api/keys/CF_AI_TOKEN');
    bodies.push(['DELETE CF_AI_TOKEN', del.body]);
    if (del.json.removed !== true || del.json.keys.find((k) => k.name === 'CF_AI_TOKEN').set || ENV.CF_AI_TOKEN) fail('delete ke baad key reh gayi');
    for (const [where, body] of bodies) for (const v of Object.values(VAL)) if (body.includes(v)) fail(`key ki value jawab mein aa gayi: ${where}`);
    // ---- audit: save / delete / test naam ke saath, value kabhi nahi
    const audit = (await db.get('audit')) || [];
    const auditText = JSON.stringify(audit);
    for (const v of Object.values(VAL)) if (auditText.includes(v)) fail('key ki value audit log mein');
    const has = (action, detail) => audit.some((a) => a.action === action && String(a.detail).startsWith(detail) && a.user === 'local');
    if (!has('key saved', 'GEMINI_API_KEY') || !has('key deleted', 'CF_AI_TOKEN') || !has('key tested', 'GEMINI_API_KEY: OK')) fail(`audit mein save / delete / test nahi: ${auditText.slice(0, 300)}`);
    // ---- loadKeys: pehle ::add-mask::, phir env; asli env wali key jeet'ti hai
    for (const n of NAMES) delete ENV[n];
    Keys._reset();
    ENV.ELEVENLABS_API_KEY = 'env-wins-0000-1111'; // GitHub Secret / Vercel env
    const printed = [];
    const r = await Keys.loadKeys({ mask: true, print: (line) => printed.push({ line, gemini: ENV.GEMINI_API_KEY, tg: ENV.TELEGRAM_BOT_TOKEN }) });
    const maskOf = (v) => printed.find((p) => p.line === `::add-mask::${v}`);
    if (!maskOf(VAL.GEMINI_API_KEY) || !maskOf(VAL.TELEGRAM_BOT_TOKEN) || !maskOf(VAL.ELEVENLABS_API_KEY)) fail(`::add-mask:: har key ke liye nahi: ${printed.map((p) => p.line.slice(0, 20)).join(' | ')}`);
    if (maskOf(VAL.GEMINI_API_KEY).gemini === VAL.GEMINI_API_KEY || maskOf(VAL.TELEGRAM_BOT_TOKEN).tg === VAL.TELEGRAM_BOT_TOKEN) fail('env mein value mask se PEHLE aa gayi');
    if (ENV.GEMINI_API_KEY !== VAL.GEMINI_API_KEY || ENV.ELEVENLABS_API_KEY !== 'env-wins-0000-1111' || !r.env.includes('ELEVENLABS_API_KEY') || r.set.includes('ELEVENLABS_API_KEY')) fail(`env wali key nahi jeeti / store wali nahi lagi: ${JSON.stringify(r)}`);
    if (!(await Keys.status()).keys.find((k) => k.name === 'ELEVENLABS_API_KEY').env) fail('status ne nahi bataya ke env wali key chal rahi hai');
    // ---- ghalat KEYS_SECRET: sab "not set" (locked), koi throw nahi; ghayab: save saaf inkaar
    for (const n of NAMES) delete ENV[n];
    ENV.KEYS_SECRET = 'a-completely-different-secret-999';
    Keys._reset();
    const wrong = await Keys.status();
    const lw = await Keys.loadKeys();
    if (wrong.keys.some((k) => k.set) || !wrong.keys.find((k) => k.name === 'GEMINI_API_KEY').locked || lw.set.length || !lw.locked.includes('GEMINI_API_KEY') || ENV.GEMINI_API_KEY) fail(`ghalat KEYS_SECRET par key khul gayi / locked nahi: ${JSON.stringify(lw)}`);
    const viaApi = await ok('GET', '/api/keys');
    if (viaApi.json.keys.some((k) => k.set)) fail('ghalat KEYS_SECRET par Keys page ne "Set" dikhaya');
    delete ENV.KEYS_SECRET;
    Keys._reset();
    const none = await Keys.status();
    const refused = await call('PUT', '/api/keys/GEMINI_API_KEY', { value: VAL.GEMINI_API_KEY });
    if (none.secret !== 'missing' || none.keys.some((k) => k.set) || refused.status !== 503 || !/KEYS_SECRET/.test(refused.json?.error || '')) fail(`KEYS_SECRET ke baghair: ${none.secret} / ${refused.status} ${refused.body.slice(0, 120)}`);
    ENV.KEYS_SECRET = 'short';
    if (Keys.secretState() !== 'short' || (await Keys.loadKeys()).set.length) fail('chhota KEYS_SECRET "set" gina gaya');
    // ---- robot: main() mein keys sab se pehle (koi log un se pehle nahi)
    const src = fs.readFileSync(path.join(ROOT, 'worker', 'run.js'), 'utf8');
    const main = src.slice(src.indexOf('async function main() {'));
    if (!(main.indexOf('Keys.loadKeys(') > 0 && main.indexOf('Keys.loadKeys(') < main.indexOf('log('))) fail('robot ka main() keys load karne se pehle log likhta hai');
    console.log(`keys: ${Object.keys(VAL).length} keys tale mein, ${bodies.length} jawab dekhe — kisi mein value nahi; ghalat / ghayab / chhota KEYS_SECRET = not set; pehle mask phir env, env wali jeet'ti hai; audit mein sirf naam`);
  } finally {
    for (const n of NAMES) if (keep.env[n] === undefined) delete ENV[n];
    else ENV[n] = keep.env[n];
    if (keep.secret === undefined) delete ENV.KEYS_SECRET;
    else ENV.KEYS_SECRET = keep.secret;
    Keys._reset();
    if (keep.store) await db.set('keys', keep.store);
    else await db.del('keys');
  }
}

/* ======================================================= script approval */
/** mock.tts ko gino: awaaz ki har request */
function countVoice() {
  const mock = require('../worker/lib/mock');
  const was = mock.tts;
  const box = { n: 0 };
  mock.tts = async (...a) => {
    box.n++;
    return was(...a);
  };
  box.restore = () => (mock.tts = was);
  return box;
}
/** Kisi aane wale haftay ka din (2031 ke baad) jis par aur agle din koi video na ho: weekday 'tue' ya 'wed' */
async function freeDay(S, weekday, used = []) {
  const { addDays, weekdayOf } = require('../worker/lib/core');
  const all = await S.listVideos(300);
  let d = '2031-01-01';
  for (let i = 0; i < 400; i++, d = addDays(d, 1)) {
    if (weekdayOf(d) !== weekday || used.includes(d)) continue;
    if (!all.some((v) => v.date === d || v.date === addDays(d, 1) || v.date === addDays(d, -1))) return d;
  }
  fail('khaali din nahi mila');
}
async function wipe(S, dates) {
  const { db } = require('../worker/lib/db');
  for (const v of await S.listVideos(300)) if (dates.includes(v.date) || dates.includes(v.date_was)) await S.deleteVideo(v.id);
  for (const d of dates) await db.del(`run:${d}`);
}

async function scriptGate() {
  const S = require('../worker/lib/state');
  const run = require('../worker/run');
  const G = require('../worker/lib/guards');
  const N = require('../worker/lib/notify');
  const mock = require('../worker/lib/mock');
  const { addDays } = require('../worker/lib/core');
  const was = await S.getSettings();
  const D = await freeDay(S, 'wed');
  const voice = countVoice();
  const logs = [];
  const logWas = console.log;
  try {
    await S.saveSettings({ review: { script_approval: true }, schedule: { days: ['mon', 'wed', 'fri', 'sun'], videos_per_week: 4, paused: false, day_before: true }, voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' } });
    await closeJobs();
    // ---- script ke baad: "review", koi awaaz nahi, Telegram ka message, qadam ke minute log mein
    const v = await S.createVideo({ date: D, idea: mock.IDEAS[0], source: 'check' });
    N.outbox.length = 0; // outbox aakhri 50 rakhta hai: pehle ke tests ne bhar diya ho to ginti ghalat
    const box0 = 0;
    console.log = (...a) => (logs.push(a.join(' ')), logWas(...a));
    const out = await run.make(v.id);
    console.log = logWas;
    if (out.status !== 'review' || out.step !== 'script' || !out.review?.asked_at || out.review.approved_at || voice.n || out.steps.voice?.status || out.audio) fail(`script ke baad record "review" nahi / awaaz bani: ${out.status} ${out.step} awaaz ${voice.n}`);
    const msg = N.outbox.slice(box0).find((m) => m.kind === 'review');
    if (!msg || !msg.text.includes('Script tayyar hai — approve karein') || !msg.text.includes('Approve script')) fail(`Telegram par "Script tayyar hai" nahi gaya: ${JSON.stringify(N.outbox.slice(box0))}`);
    if (!logs.some((l) => new RegExp(`== research \\(${v.id}\\) done · \\d+\\.\\d min`).test(l)) || !logs.some((l) => new RegExp(`== script \\(${v.id}\\) done · \\d+\\.\\d min`).test(l)) || !(out.steps.script.ms >= 0)) fail('qadam ke minute log mein nahi (== <step> … N min)');
    // dobara make (jaise Retry): wohi script, phir review — dobara message nahi, awaaz nahi
    const again = await run.make(v.id);
    if (again.status !== 'review' || voice.n || N.outbox.slice(box0).filter((m) => m.kind === 'review').length !== 1) fail('review wali video dobara chalane par awaaz bani / message dobara gaya');
    // ---- /api/state: Today ka panel
    const st = (await ok('GET', '/api/state')).json;
    if (st.review?.id !== v.id || st.review.lines.length !== out.script.lines.length || !(st.review.chars > 0) || !st.review.lines.every((l) => 'text_ur' in l && 'text_roman' in l && 'fixed' in l && 'type' in l)) fail(`state.review ghalat: ${JSON.stringify(st.review)?.slice(0, 200)}`);
    // ---- roz ka run: review wali script ki awaaz nahi (upload ke din yaad-dihani)
    N.outbox.length = 0;
    const box1 = 0;
    await run.daily(D);
    const after = await S.getVideo(v.id);
    if (after.status !== 'review' || voice.n || (await S.listVideos(300)).filter((x) => x.date === D).length !== 1) fail(`roz ke run ne review wali script ki awaaz banayi / nayi video banayi: ${after.status} awaaz ${voice.n}`);
    if (!N.outbox.slice(box1).some((m) => m.kind === 'review_reminder') || after.review.reminded !== D) fail('upload ke din review wali script par yaad-dihani nahi gayi');
    if (run.dailyPlan(after) !== 'review' || G.holdReason({ settings: await S.getSettings(), today: after }) !== '') fail('dailyPlan / holdReason review ko nahi pehchante');
    // ---- Edit line: hindse, angrezi harf, fixed line nahi; theek edit record aur audit mein
    await S.patchVideo(v.id, (x) => {
      x.script.lines[1].fixed = true; // ayat ka tasdeeq shuda tarjuma (Contract 1)
    });
    const L = after.script.lines;
    const bad = async (body, code, re) => {
      const r = await call('POST', `/api/videos/${v.id}/edit-line`, body);
      if (r.status !== code || !re.test(r.json?.error || '')) fail(`edit-line ne ${JSON.stringify(body).slice(0, 80)} qubool kiya / ghalat jawab: ${r.status} ${r.body.slice(0, 120)}`);
    };
    await bad({ line: L[0].id, text_ur: 'یہ ۳ دن کی بات ہے', text_roman: 'x' }, 400, /number/);
    await bad({ line: L[0].id, text_ur: 'یہ 3 دن کی بات ہے', text_roman: 'x' }, 400, /number/);
    await bad({ line: L[0].id, text_ur: 'یہ بات Allah کی ہے', text_roman: 'x' }, 400, /angrezi/);
    await bad({ line: L[1].id, text_ur: 'نئی بات', text_roman: 'nai baat' }, 409, /tasdeeq/);
    await bad({ line: 'L999', text_ur: 'نئی بات', text_roman: 'nai baat' }, 404, /line/);
    const edited = await ok('POST', `/api/videos/${v.id}/edit-line`, { line: L[0].id, text_ur: 'صبر کرنے والوں کے ساتھ اللہ ہے', text_roman: 'Sabr karne walon ke saath Allah hai' });
    const rec = await S.getVideo(v.id);
    const e = rec.review.edits.at(-1);
    if (rec.script.lines[0].text_ur !== 'صبر کرنے والوں کے ساتھ اللہ ہے' || rec.script.lines[0].text_roman !== 'Sabr karne walon ke saath Allah hai' || e?.line !== L[0].id || e.by !== 'local' || e.from !== L[0].text_ur || e.to !== rec.script.lines[0].text_ur || !e.at || edited.json.review.edits.length !== rec.review.edits.length) fail(`edit record par nahi: ${JSON.stringify(e)}`);
    const audit = (await require('../worker/lib/db').db.get('audit')) || [];
    if (!audit.some((a) => a.action === 'script line edited' && a.detail === `${v.id} ${L[0].id}`)) fail('line ka edit audit log mein nahi');
    if (rec.script.lines[1].text_ur !== L[1].text_ur || voice.n) fail('fixed line badal gayi / awaaz bani');
    // ---- Approve script → robot ko "make" from voice (usi waqt); robot ka hissa: awaaz, poori video
    const spawn = catchSpawn();
    let job;
    try {
      job = await ok('POST', `/api/videos/${v.id}/approve-script`, {});
    } finally {
      spawn.restore();
    }
    const args = spawn.sent.at(-1) || [];
    const arg = (k) => args[args.indexOf(`--${k}`) + 1];
    const queued = await S.getVideo(v.id);
    if (!job.json.job || arg('action') !== 'make' || arg('video') !== v.id || arg('from') !== 'voice' || queued.status !== 'queued' || !queued.review.approved_at || queued.review.by !== 'local' || !G.scriptApproved(queued)) fail(`Approve ne robot ko "make from voice" nahi bheja: ${args.join(' ')} / ${queued.status}`);
    await closeJobs(v.id);
    const made = await run.make(v.id, { from: 'voice' });
    if (made.status !== 'ready' || !voice.n || !made.audio?.lines?.length || made.review.edits.length !== rec.review.edits.length) fail(`manzoori ke baad video nahi bani: ${made.status}, awaaz ${voice.n}`);
    // approve ke baad edit nahi; Rewrite script = nayi manzoori
    const late = await call('POST', `/api/videos/${v.id}/edit-line`, { line: L[2].id, text_ur: 'نئی بات', text_roman: 'nai baat' });
    if (late.status !== 409) fail('tayar video ki line badal gayi');
    console.log(`script gate: script ke baad "review" (awaaz 0), Telegram "Script tayyar hai", roz ka run awaaz nahi banata (yaad-dihani), Edit line ki rok (hindse / angrezi / fixed) + edit audit mein, Approve → make from voice → ${made.status}, qadam ke minute log mein`);
  } finally {
    console.log = logWas;
    voice.restore();
    await closeJobs();
    await wipe(S, [D, addDays(D, -1), addDays(D, 1)]);
    await S.saveSettings({ review: was.review, schedule: { ...was.schedule }, voice: was.voice });
  }
}

/* ======================================================== ek din pehle */
async function dayEarly() {
  const S = require('../worker/lib/state');
  const run = require('../worker/run');
  const G = require('../worker/lib/guards');
  const mock = require('../worker/lib/mock');
  const { addDays, UserError } = require('../worker/lib/core');
  const was = await S.getSettings();
  const T1 = await freeDay(S, 'tue');
  const T2 = await freeDay(S, 'tue', [T1, addDays(T1, 7), addDays(T1, -7)]);
  const W = await freeDay(S, 'wed', [addDays(T1, 1), addDays(T2, 1)]);
  const dates = [T1, addDays(T1, 1), T2, addDays(T2, 1), W, addDays(W, 1), addDays(W, -1)];
  const voice = countVoice();
  // neurons ki had: test mode mein tasveer mock.draw se banti hai (steps/visuals.js), usi ko rok kar dekhte hain
  const paintWas = mock.draw;
  try {
    await wipe(S, dates);
    await closeJobs();
    await S.saveSettings({ review: { script_approval: true }, schedule: { days: ['mon', 'wed', 'fri', 'sun'], videos_per_week: 4, paused: false, day_before: true }, voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' } });
    const on = (d) => S.listVideos(300).then((l) => l.filter((x) => x.date === d && !S.isShort(x)));
    // ---- Tuesday (video ka din nahi), kal Wednesday: kal ki video aaj, manzoori par ruki
    const r1 = await run.daily(T1);
    const kal = await on(addDays(T1, 1));
    if ((await on(T1)).length || kal.length !== 1 || kal[0].status !== 'review' || voice.n || !/Script tayyar/.test(r1.job_note)) fail(`upload se pehle wale din kal ki video nahi bani / manzoori par nahi ruki: ${kal.map((x) => x.status)} awaaz ${voice.n} "${r1.job_note}"`);
    // usi din ka doosra run: nayi video nahi
    await run.daily(T1);
    if ((await on(addDays(T1, 1))).length !== 1 || (await S.listVideos(300)).filter((x) => dates.includes(x.date)).length !== 1 || voice.n) fail('usi din ke doosre run ne ek aur video banayi');
    // ---- manzoori OFF: poori video ek din pehle
    await S.saveSettings({ review: { script_approval: false } });
    await run.daily(T2);
    const full = await on(addDays(T2, 1));
    if (full.length !== 1 || full[0].status !== 'ready' || !voice.n) fail(`manzoori OFF: poori video ek din pehle nahi bani: ${full.map((x) => x.status)}`);
    // ---- neurons: tasveeron par ruki video agle run mein wahin se, ginti ke baghair
    const v = await S.createVideo({ date: W, idea: mock.IDEAS[1] || mock.IDEAS[0], source: 'check' });
    const until = new Date(Date.now() + 3600e3).toISOString();
    mock.draw = async () => {
      throw Object.assign(new UserError('Cloudflare ki aaj ki muft tasveerein khatam', 429), { wait: 'neurons', until });
    };
    const stopped = await run.make(v.id).then(() => 'chal gaya', (e) => e.wait);
    mock.draw = paintWas;
    let rec = await S.getVideo(v.id);
    if (stopped !== 'neurons' || rec.status !== 'failed' || rec.wait !== 'neurons' || rec.wait_until !== until || rec.steps.voice?.status !== 'done') fail(`neurons par rukne ka nishan record par nahi: ${rec.status} ${rec.wait} ${rec.wait_until}`);
    if (run.dailyPlan(rec) !== 'later' || G.holdReason({ settings: await S.getSettings(), today: rec }) !== G.HOLD_NEURONS) fail(`neurons wapas aane se pehle robot ne dobara chalana chaha: ${run.dailyPlan(rec)}`);
    await S.patchVideo(v.id, (x) => {
      x.wait_until = new Date(Date.now() - 60e3).toISOString(); // agla din: neurons wapas
      x.resumed = 2; // pehle hi do dafa dobara chal chuki — neurons wali ginti mein nahi
    });
    rec = await S.getVideo(v.id);
    if (run.dailyPlan(rec) !== 'resume') fail(`neurons wapas aane par bhi robot wahin se nahi chalata (${run.dailyPlan(rec)})`);
    const spoke = voice.n;
    await run.daily(W);
    rec = await S.getVideo(v.id);
    if (rec.status !== 'ready' || rec.resumed !== 2 || rec.wait || voice.n !== spoke || (await on(W)).length !== 1) fail(`neurons wali video agle run mein wahin se poori nahi hui / ginti barhi / awaaz dobara: ${rec.status} dobara ${rec.resumed} awaaz ${voice.n - spoke}`);
    console.log('ek din pehle: kal ki video aaj (manzoori par ruki), doosra run nayi nahi banata, manzoori OFF = poori video ek din pehle; neurons par ruki video agle run mein wahin se (ginti ke baghair, awaaz dobara nahi)');
  } finally {
    mock.draw = paintWas;
    voice.restore();
    await closeJobs();
    await wipe(S, dates);
    await S.saveSettings({ review: was.review, schedule: { ...was.schedule }, voice: was.voice });
  }
}

/* ========================================================= upload guide */
function uploadFacts() {
  const K = require('../worker/lib/uploadkit');
  const CAT = require('../worker/lib/categories');
  const { DEFAULT_SETTINGS } = require('../worker/lib/state');
  const seoSrc = fs.readFileSync(path.join(ROOT, 'worker', 'steps', 'seo.js'), 'utf8');
  const cat = CAT.CATEGORIES.find((c) => !c.special) || CAT.CATEGORIES[0];
  const video = {
    id: '20311231-flow', date: '2031-12-31', idea: { title_roman: 'Hazrat Yusuf ka sabr', category: cat.id },
    seo: { titles: ['Hazrat Yusuf (AS) Ka Sabr'], chosen_title: 0, description: 'Do lines.', tags: ['sabr'], hashtags: [], playlist: CAT.playlistOf(cat.id), pinned_comment: 'Aap ne kya seekha?', thumbnails: [{ url: '/files/videos/20311231-flow/thumb-1.jpg' }], shorts: [] },
    visuals: { lines: [{ id: 'L1', kind: 'image', shots: [{ url: '/files/videos/20311231-flow/scenes/L1-1.jpg', ai: true, source: 'Cloudflare FLUX', credit: 'AI image', scene: 'desert well at dusk' }] }] },
    render: { final_url: '/files/videos/20311231-flow/final.mp4', shorts: [] },
    youtube: { mode: 'manual', shorts: [] },
  };
  const g = K.uploadGuide(video, { ...DEFAULT_SETTINGS, video: { ...DEFAULT_SETTINGS.video, synthetic_label: false } });
  const step = (id) => g.steps.find((s) => s.id === id);
  const pick = (id) => step(id)?.items.find((x) => x.kind === 'pick')?.text;
  if (pick('category') !== 'Education' || !/27/.test(step('category').hint) || !/category_id: '27'/.test(seoSrc)) fail(`category Education (27) nahi: ${pick('category')}`);
  if (pick('audience') !== "No, it's not 'Made for Kids'") fail(`made for kids ghalat: ${pick('audience')}`);
  if (pick('altered') !== 'Yes' || !/AI se bani/.test(step('altered').hint)) fail(`AI tasveeron wali video par altered content Yes nahi: ${pick('altered')}`);
  const pl = step('playlist')?.items.find((x) => x.kind === 'copy')?.text;
  if (!pl || pl !== CAT.playlistOf(cat.id) || !CAT.PLAYLISTS.includes(pl)) fail(`playlist ghalat: ${pl}`);
  if (/views (guarantee|pakk)|zaroor viral/i.test(JSON.stringify(g.steps))) fail('guide mein views ka wada');
  console.log(`upload guide: Education (27), not made for kids, altered content Yes (AI tasveerein), playlist "${pl}"`);
}

/* ============================================================== polling */
function pollTiming() {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  const lines = src.split(/\r?\n/);
  const take = (start) => lines.find((l) => l.startsWith(start)) || fail(`app.js mein "${start}" nahi`);
  const code = `${take('const POLL_BUSY = ')}\n${take('const pollDelay = ')}\n({ pollDelay, POLL_IDLE, POLL_STOP_AFTER });`;
  const { pollDelay, POLL_IDLE, POLL_STOP_AFTER } = require('vm').runInNewContext(code);
  const min = 60e3;
  const got = [pollDelay(true, 0, false), pollDelay(false, 0, false), pollDelay(false, 19 * min, false), pollDelay(false, 20 * min, false), pollDelay(true, 25 * min, false), pollDelay(false, 0, true), pollDelay(true, 0, true)].join(' ');
  if (got !== `5000 ${POLL_IDLE} ${POLL_IDLE} 0 0 0 0` || POLL_IDLE < 120e3 || POLL_STOP_AFTER > 30 * min) fail(`polling ka waqt ghalat: ${got}`);
  console.log(`polling: kaam ke dauran 5 s, warna ${POLL_IDLE / 1e3} s, ${POLL_STOP_AFTER / min} min bina hile band, chhupa tab band`);
}

/* ============================================================ dashboard */
/**
 * Naye pages browser ke baghair (vm): Settings → Keys (har key ka paste + Save, Test, Delete; value ki jagah sirf aakhri 4
 * harf), Video / Review tab, Categories par "Sensitive — starts off", aur Today ka "Script waiting for approval" card
 * (Approve script / Edit line / Rewrite script; fixed line par Edit nahi). Helpers app.js ki ek-line consts se, baqi nakli.
 */
async function dashboardViews() {
  const vm = require('vm');
  const app = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  const one = (start) => app.split('\n').find((l) => l.startsWith(start)) || fail(`app.js mein "${start}" nahi`);
  const between = (a, b) => {
    const i = app.indexOf(a);
    const j = app.indexOf(b, i);
    if (i < 0 || j < 0) fail(`app.js mein "${a}" nahi`);
    return app.slice(i, j);
  };
  const S = require('../worker/lib/state');
  const CAT = require('../worker/lib/categories');
  const Keys = require('../worker/lib/keys');
  const settings = JSON.parse(JSON.stringify(S.DEFAULT_SETTINGS));
  const ctx = vm.createContext({
    document: { addEventListener() {}, getElementById: () => null },
    location: { origin: 'https://sad-e-alvi.example', search: '', pathname: '/', hash: '' }, // Settings → Publishing: social ke redirect links
    state: { draft: {}, busy: new Set(), view: 'settings', tab: 'keys', keys: null, keysErr: '', keysLoading: false, data: { settings, categories: CAT.CATEGORIES, today: { date: '2031-01-07' } } },
    loaded: 0,
  });
  const stubs = "const ico = (n) => `<i data-i=\"${n}\"></i>`; const ago = () => '1 min ago'; const toast = () => {}; const render = () => {}; const jobActive = () => false; const connState = () => ({ kind: '', label: '' }); const channelSetupCard = () => ''; const copyBtn = (label) => `<button>${label}</button>`; const $ = () => null; const $$ = () => []; const api = () => { loaded++; return new Promise(() => {}); }; const videoBadge = (v) => `<b>${v.status}</b>`; const voiceCost = () => ({ chars: 0 }); const costLine = () => ''; const lateNote = () => ''; const charsNow = () => null;";
  vm.runInContext([one('const esc = '), one('const badge = '), one('const fmtDate = '), one('const fmtDateTime = '), one('const fmtChars = '), one('const draftOf = '), stubs, between('const lineKey = ', 'function renderToday(d) {')].join('\n'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'settings.js'), 'utf8'), ctx);
  const run = (code) => vm.runInContext(code, ctx);
  // ---- Keys tab: pehli dafa data mangta hai, phir har key ki line
  run('SET_VIEW.keys()');
  if (run('loaded') !== 1) fail('Keys tab ne /api/keys nahi manga');
  const st = { secret: 'ok', keys: Keys.CATALOG.map((c, i) => ({ name: c.name, group: c.group, label: c.label, test: c.test, later: Boolean(c.later), set: i === 0, locked: i === 1, env: false, last4: i === 0 ? 'Zx9Q' : '', saved_at: '2031-01-01T10:00:00Z', by: 'owner' })), tests: { gemini: { ok: true, detail: 'Gemini: 3 models', at: '2031-01-01T10:00:00Z', by: 'owner' } }, robot: { secret: 'ok', set: [], env: [], locked: ['ELEVENLABS_API_KEY'] } };
  ctx.state.keys = st;
  const html = run('SET_VIEW.keys()');
  const n = (re) => (html.match(re) || []).length;
  if (n(/data-act="key-save"/g) !== Keys.CATALOG.length || n(/type="password"/g) !== Keys.CATALOG.length || n(/data-act="key-test"/g) !== Keys.GROUPS.length || n(/data-act="key-delete"/g) !== 2 || !html.includes('•••• Zx9Q') || !/Robot 1 key nahi khol saka/.test(html) || !html.includes('Gemini: 3 models')) fail(`Keys tab ghalat: ${html.slice(0, 300)}`);
  ctx.state.keys = { ...st, secret: 'missing' };
  if (!/KEYS_SECRET set nahi/.test(run('SET_VIEW.keys()')) || !/data-act="key-save"[^>]*disabled/.test(run('SET_VIEW.keys()'))) fail('KEYS_SECRET ke baghair Keys tab ne saaf nahi bataya / Save band nahi');
  // ---- tabs, Video, Review, Categories
  for (const tab of ['video', 'review', 'keys', 'categories', 'schedule', 'publishing']) {
    ctx.state.tab = tab;
    const page = run('renderSettings(state.data)');
    if (!page.includes(`href="#settings/${tab}" class="on"`)) fail(`Settings → ${tab} nahi khula`);
  }
  // Facebook / Instagram / TikTok (Deep Explorer se, 2026-12-19): card, dono redirect links, aur keys na hon to Keys ka rasta
  const pubTab = run('SET_VIEW.publishing(state.data)');
  if (!pubTab.includes('Social media accounts') || !pubTab.includes('https://sad-e-alvi.example/api/social/meta/callback') || !pubTab.includes('https://sad-e-alvi.example/api/social/tiktok/callback') || !pubTab.includes('Settings → Keys mein')) fail('Settings → Publishing: social accounts ka card / redirect links / Keys ka rasta');
  const video = run('SET_VIEW.video(state.data)');
  const review = run('SET_VIEW.review(state.data)');
  const cats = run('SET_VIEW.categories(state.data)');
  const sens = CAT.CATEGORIES.filter((c) => c.sensitive);
  if (!/id="musicSeg"[^]*data-v="0" class="on"/.test(video) || !/id="ambSeg"[^]*data-v="1" class="on"/.test(video) || !video.includes('data-act="save-video"')) fail('Video tab: music Off / ambience On nahi');
  if (!/id="reviewSeg"[^]*data-v="1" class="on"/.test(review) || !review.includes('data-act="save-review"')) fail('Review tab: script approval On nahi');
  if ((cats.match(/Sensitive — starts off/g) || []).length !== sens.length || sens.length !== 9) fail(`Categories: "Sensitive — starts off" ${sens.length} par nahi`);
  if (/id="synth"|Pixabay|Pexels|stock (video|clip)/i.test(run('SET_VIEW.publishing(state.data)')) || /id="synth"/.test(video)) fail('purane channel ki baatein (synthetic label / stock) abhi bhi');
  // clips (2026-12-19, malik ne khud maangi): Video tab par asli clips ka haal aur AI clips ki hadd — shuru mein $0 (band)
  if (!video.includes('Real clips') || !/id="aiMonth"[^>]*value="0"/.test(video) || !/id="aiPerVideo"[^]*<option value="8" selected/.test(video) || !/id="aiModel"[^]*<option value="hailuo" selected/.test(video)) fail('Video tab: clips ki hadd ($0, 8 / video, Hailuo-02) nahi');
  // ---- Today: script ka card
  ctx.state.data.review = { id: '20310108-ab', date: '2031-01-08', label: 'Jan 8', is_short: false, title: 'Hazrat Yusuf (AS) ka sabr', chars: 5200, usd: 1.56, minutes: 9, edits: [], lines: [{ id: 'L1', section: 'hook', type: 'scene', text_ur: 'صبر', text_roman: 'Sabr', fixed: false, ref: null }, { id: 'L2', section: 'ayah', type: 'ayah', text_ur: 'بیشک', text_roman: 'Beshak', fixed: true, ref: { text: 'Quran · Yusuf 12:18', url: '' } }] };
  const card = run('scriptReviewCard(state.data)');
  if (!card.includes('Script waiting for approval') || !card.includes('data-act="approve-script" data-id="20310108-ab"') || !card.includes('data-act="rewrite-script"') || (card.match(/data-act="line-edit"/g) || []).length !== 1 || !card.includes('Verified · locked') || !card.includes('Quran · Yusuf 12:18') || !card.includes('Upload Wed, Jan 8')) fail(`script ka card ghalat: ${card.slice(0, 300)}`);
  ctx.state.draft['line|20310108-ab|L1|ur'] = 'صبر جمیل';
  if (!/<textarea dir="rtl"[^>]*>صبر جمیل<\/textarea>/.test(run('scriptReviewCard(state.data)')) || !run('scriptReviewCard(state.data)').includes('data-act="line-save"')) fail('Edit line ki jagah nahi khuli');
  console.log(`dashboard: Keys tab (${Keys.CATALOG.length} keys, ${Keys.GROUPS.length} Test, sirf aakhri 4 harf, KEYS_SECRET / robot ki ghalti saaf), Video (music Off, ambience On), Review (On), ${sens.length} "Sensitive — starts off", script ka card (Approve / Edit line / Rewrite; locked line par Edit nahi)`);
}

/* ===================================================== database ki ginti */
/**
 * Upstash Free = 500,000 commands MAHINA. Ginti (db.commands): ek /api/state (naya process: keys bhi parhi jati hain), ek
 * poori video (make, manzoori ke baghair) aur roz ka run jab kal ki video pehle se ho. db.js COST in se kam nahi hona
 * chahiye — Settings → System ka andaza usi se banta hai (docs/notes/flow.md mein hisaab).
 */
async function dbCost() {
  const { db, COST } = require('../worker/lib/db');
  const S = require('../worker/lib/state');
  const run = require('../worker/run');
  const mock = require('../worker/lib/mock');
  const Keys = require('../worker/lib/keys');
  const { addDays } = require('../worker/lib/core');
  const was = await S.getSettings();
  const T = await freeDay(S, 'tue');
  const W = addDays(T, 1);
  const count = async (fn) => {
    const n0 = db.commands();
    await fn();
    return db.commands() - n0;
  };
  try {
    await closeJobs();
    await S.saveSettings({ review: { script_approval: false }, schedule: { days: ['mon', 'wed', 'fri', 'sun'], videos_per_week: 4, paused: false, day_before: true }, voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' } });
    Keys._reset(); // Vercel ka naya process: keys db se
    const state = await count(() => ok('GET', '/api/state'));
    const warm = await count(() => ok('GET', '/api/state'));
    const v = await S.createVideo({ date: W, idea: mock.IDEAS[2] || mock.IDEAS[0], source: 'check' });
    const video = await count(() => run.make(v.id));
    if ((await S.getVideo(v.id)).status !== 'ready') fail('ginti wali video nahi bani');
    const daily = await count(() => run.daily(T)); // kal (W) ki video pehle se: sirf safai, Shorts, stats
    if (db.commands() <= 0 || state > COST.state || video > COST.video || daily > COST.daily) fail(`database ke commands db.js COST se zyada: /api/state ${state} (COST ${COST.state}), video ${video} (${COST.video}), roz ka run ${daily} (${COST.daily})`);
    console.log(`database: /api/state ${state} commands (garam process ${warm}), ek video ${video}, roz ka run ${daily} — COST ${JSON.stringify(COST)}`);
  } finally {
    await closeJobs();
    await wipe(S, [T, W, addDays(W, 1)]);
    await S.saveSettings({ review: was.review, schedule: { ...was.schedule }, voice: was.voice });
  }
}

async function all() {
  await keysStore();
  await scriptGate();
  await dayEarly();
  uploadFacts();
  pollTiming();
  await dashboardViews();
  await dbCost();
}

module.exports = { all, keysStore, scriptGate, dayEarly, uploadFacts, pollTiming, dashboardViews, dbCost };
