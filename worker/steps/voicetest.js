'use strict';
/**
 * voicetest — awaaz ka ek dafa ka test (dashboard mein button nahi; GitHub → Actions → Run workflow → action: voicetest).
 *
 * YEH TEST HO CHUKA HAI (2026-12-14, 503 characters) aur faisla ho gaya: owner ne dono recordings sunin, farq nahi laga
 * ("dono same lag rahi") → paragraph tareeqa band hi rahega. Jo pata chala woh neeche LEARNED mein hai, aur khaali "from"
 * ke saath chalane par ab yehi jawab milta hai, kuch kharch kiye baghair. Input "from": khaali | dry (muft mashq) |
 * again (jaan boojh kar dobara, 503 characters) — koi aur lafz ho to test shuru hi nahi hota.
 *
 * Sawal (owner, 2026-12-14): "ek line bol kar doosri line mein jhatka lagta hai". Wahi chaar jumle do tareeqon se bante hain:
 *   A) aaj ka tareeqa — har line apna alag input, apna mood tag          → previews/test-lines.mp3
 *   B) paragraph tareeqa — saath wali lines ek hi input mein, ek hi tag   → previews/test-para.mp3
 *      aur B ki har line ki kati hui file                                  → previews/test-para-L1.mp3 …
 * Yeh dono "kachi" takes hain, jaisi ElevenLabs se aati hain. Test ke din render har line ke baad 0.35 s khamoshi lagata
 * tha (VIDEO_GAP), is liye do files aur banti hain — owner ke sunne ki jori (in par koi character nahi lagta):
 *   previews/test-lines-video.mp3  = A, har line ke baad 0.35 s (us din ki video jaisi)
 *   previews/test-para-video.mp3   = B, wakfa sirf paragraph ke baad
 * (Usi din se render har line ke siron ki khamoshi khud kaat'ta aur wakfa khud rakhta hai — render.js tidyVoice / setPauses —
 * is liye yeh do files ab ki video ki hoo ba hoo awaaz nahi, sirf dono tareeqon ka aapas ka muqabla hain.)
 * Log batata hai ke harfon ke waqt (alignment) se lines kahan kati aur wahan kitni khamoshi thi; poora jawab (awaaz ke
 * baghair) previews/test-lines.json aur test-para.json mein bhi rakha jata hai, taake baad ka naap muft ho.
 *
 * Kharcha: plan() ke mutabiq 503 characters (jo bheja jata hai, mood tags samet); 560 se upar ho to shuru hi nahi hota.
 * Kharch se pehle sab kuch parkha jata hai (ffmpeg, storage, awaaz chuni hui, credits), har request sirf EK dafa jati hai,
 * aur test ho chuka ho to dobara sirf tab chalta hai jab input "from" mein again likha jaye.
 *
 * from = dry → mashq, kuch kharch nahi: ElevenLabs ki jagah nakli jawab (fakeDialogue) aur ffmpeg ki nakli awaaz, baqi
 * poora rasta wahi (kaat, khamoshi ka naap, storage, links). Awaaz ke qadam ki kaat (steps/voice.js lineModeCuts) bhi isi
 * mein asli ffmpeg par chalti hai: us code ko badalne ke baad yeh muft mashq chala kar "voice: take … kaat" wali line parhein.
 */
const fsp = require('fs').promises;
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { ENV, ON_ACTIONS, needKey, log, sleep, withTmp, UserError } = require('../lib/core');
const { getSettings } = require('../lib/state');
const { putFile, needStorage } = require('../lib/files');
const { db } = require('../lib/db');
const Voice = require('../lib/voice');

const TEST_V = 2; // jumle ya tareeqa badle to barhayein: "pehle chal chuka" ka nishan naye test ko nahi rokta
const LIMIT = 560; // is se zyada characters par test shuru hi nahi hota (owner ne ~500 ki ijazat di)
const MODES = ['', 'dry', 'again']; // input "from" ki sirf yeh teen shaklein; baqi sab par inkaar (kharch se pehle)
// Jo 2026-12-14 ke asli test se pata chala. Test ho chuka ho to khaali "from" wala run yehi batata hai.
const LEARNED = [
  'Owner ne dono recordings sunin aur farq nahi laga ("dono same lag rahi"): paragraph tareeqa BAND hi rahega, awaaz pehle ki tarah har line alag input se banti hai.',
  'API ka jawab: alignment mein har bheja hua harf (mood tag ke harf bhi) apne waqt ke saath aata hai aur text harf ba harf wahi hota hai; ek hi input ke andar bhi model jumlon ke beech 0.45–0.6 s rukta hai.',
  'Ek asli kharabi pakri gayi: purane tareeqe mein model ka diya hua ek shuru (11.694 s) agli line ki awaaz ke 12 ms andar tha. Ab aisi kaat pichhle wakfe mein le jayi jati hai (steps/voice.js lineCuts) — muft, har video mein.',
];
const VIDEO_GAP = 0.35; // test ke din (2026-12-14) render har line ki awaaz ke baad itni khamoshi lagata tha; sunne wali do files isi se banti hain
// Hamari asli script jaise jumle: bina hindson aur English ke, do hisse, do mood
const LINES = [
  { id: 'L1', section: 'hook', mood: 'mysterious', text_ur: 'آٹھ مارچ کی رات ایک جہاز اُڑا اور کبھی واپس نہ آیا۔' },
  { id: 'L2', section: 'hook', mood: 'mysterious', text_ur: 'ریڈار پر اُس کا نشان اچانک بجھ گیا، جیسے وہ تھا ہی نہیں۔' },
  { id: 'L3', section: 'intro', mood: 'dramatic', text_ur: 'لیکن اصل حیرت اِس کے بعد شروع ہوئی۔' },
  { id: 'L4', section: 'intro', mood: 'dramatic', text_ur: 'اگلے سات گھنٹے وہ خاموشی سے اُڑتا رہا۔' },
];

/** Test kya bhejega aur kitne characters lagenge — wohi body jo ttsLines bhejta hai (tags samet) */
function plan(model = Voice.TTS_MODELS[0]) {
  const lines = LINES.map((l) => ({ text: l.text_ur, mood: l.mood, section: l.section }));
  const side = (paragraphs) => {
    const { body, paras } = Voice.dialogueBody({ voiceId: 'x', lines, model, paragraphs });
    return { inputs: body.inputs.map((x) => x.text), chars: body.inputs.reduce((n, x) => n + Voice.cpLen(x.text), 0), paras };
  };
  const A = side(false);
  const B = side(true);
  return { lines, A, B, text: LINES.reduce((n, l) => n + Voice.cpLen(l.text_ur), 0), total: A.chars + B.chars };
}

/* ------------------------------------------------ nakli jawab (mashq aur tools/check.js ke liye) */

const r3 = (n) => Math.round(n * 1000) / 1000;

/**
 * ElevenLabs ke jawab jaisa waqt, awaaz ke baghair: har harf ~62 ms, tag ke harf 0 ms (bole nahi jate), jumle ke baad 0.42 s
 * aur "،" ke baad 0.18 s ka wakfa, inputs ke beech 0.3 s. sounds = jahan awaaz hai (nakli awaaz inhi par banti hai).
 */
function fakeDialogue(inputs, { perChar = 0.062, pause = 0.42, comma = 0.18, gap = 0.3 } = {}) {
  const characters = [];
  const starts = [];
  const ends = [];
  const voice_segments = [];
  const sounds = [];
  let t = 0;
  inputs.forEach((inp, k) => {
    const chars = Array.from(String(inp.text));
    const tag = /^\[[^\]]*\]\s?/.exec(String(inp.text));
    const tagLen = tag ? Array.from(tag[0]).length : 0;
    const first = characters.length;
    const s0 = t;
    let prev = '';
    let open = null;
    chars.forEach((c, n) => {
      const d = n < tagLen ? 0 : c === ' ' ? (/[۔؟!.]/.test(prev) ? pause : prev === '،' ? comma : perChar) : perChar;
      const quiet = n < tagLen || (c === ' ' && d > 0.1);
      if (quiet && open !== null) {
        sounds.push({ start: r3(open), end: r3(t) });
        open = null;
      } else if (!quiet && open === null) open = t;
      characters.push(c);
      starts.push(r3(t));
      t += d;
      ends.push(r3(t));
      prev = c;
    });
    if (open !== null) sounds.push({ start: r3(open), end: r3(t) });
    voice_segments.push({ voice_id: inp.voice_id, start_time_seconds: r3(s0), end_time_seconds: r3(t), character_start_index: first, character_end_index: characters.length, dialogue_input_index: k });
    t += gap;
  });
  const alignment = { characters, character_start_times_seconds: starts, character_end_times_seconds: ends };
  return { voice_segments, alignment, normalized_alignment: alignment, sounds, total: r3(t - gap + 0.25) };
}

/* ------------------------------------------------ ffmpeg (sirf robot par) */

const hasFfmpeg = () => {
  try {
    return spawnSync(ENV.FFMPEG_PATH || 'ffmpeg', ['-version'], { windowsHide: true }).status === 0;
  } catch {
    return false;
  }
};

/** Test ko ffmpeg chahiye (kaat + khamoshi ka naap). run.yml halke kaamon (voicetest bhi) mein ise install nahi karta: khud kar lo. */
function needFfmpeg() {
  if (hasFfmpeg()) return 'pehle se tha';
  if (!ON_ACTIONS || process.platform !== 'linux') throw new UserError('voicetest ko ffmpeg chahiye: yeh GitHub Actions (robot) par chalta hai. Kuch kharch nahi hua.', 503);
  log('voicetest: ffmpeg nahi mila (run.yml voicetest ke liye install nahi karta) — ab install ho raha hai, taqreeban 1 minute');
  const r = spawnSync('bash', ['-c', 'sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg > /dev/null'], { stdio: 'inherit', timeout: 6 * 60e3 });
  if (r.status !== 0 || !hasFfmpeg()) throw new UserError('voicetest: ffmpeg install nahi hua — kuch kharch nahi hua. run.yml ke "Fonts aur ffmpeg" wale qadam ki fehrist se "voicetest" hata kar dobara chalayein.', 503);
  return 'abhi install hua';
}

/** Robot run ke shuru mein ffmpeg ka "nahi hai" yaad kar leta hai (lib/ffmpeg.js). Install ke baad taza module chahiye. */
function freshStep() {
  for (const m of ['../lib/ffmpeg', './voice']) delete require.cache[require.resolve(m)];
  return { V: require('./voice'), F: require('../lib/ffmpeg') };
}

/** ffmpeg chalao aur us ki likhai (stderr) wapas do — naap wale filters wahin likhte hain */
function ffText(F, args, dir) {
  return new Promise((resolve) => {
    const p = spawn(F.FFMPEG, ['-hide_banner', '-nostdin', ...args], { cwd: dir, windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', () => resolve(''));
    p.on('close', () => resolve(err));
  });
}

/** `at` ke aas paas (±half s) awaaz kitni oonchi hai: { mean, max } dB. Lafz ke beech ho to max taqreeban -20 se upar hota hai. */
async function level(F, file, at, dir, half = 0.04) {
  const from = Math.max(0, at - half);
  const err = await ffText(F, ['-ss', from.toFixed(3), '-t', (2 * half).toFixed(3), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], dir);
  const pick = (k) => (new RegExp(`${k}_volume: (-?[\\d.]+|-inf) dB`).exec(err) || [])[1] || '?';
  return { mean: pick('mean'), max: pick('max') };
}

/** Nakli awaaz: fake.sounds par ek sur, baqi khamoshi (mashq) */
async function fakeAudio(F, fake, dir, name) {
  const on = fake.sounds.map((s) => `between(t,${s.start.toFixed(3)},${s.end.toFixed(3)})`).join('+') || '0';
  // lavfi ka sine 1/8 ki oonchai par hota hai: 1.5 se taqreeban -15 dB (bol jaisi), khamoshi bilkul khamosh
  await F.run(['-f', 'lavfi', '-i', 'sine=frequency=200:sample_rate=44100', '-t', fake.total.toFixed(3), '-af', `volume='if(gt(${on},0),1.5,0)':eval=frame`, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', name], dir);
  return fsp.readFile(path.join(dir, name));
}

/**
 * Take ko waise jodo jaise video mein bajti hai: har line ka tukra (starts[i] se agli line ke shuru tak, aakhri file ke
 * aakhir tak) aur us ke baad gaps[i] second khamoshi. Tukre wahi hain jo splitTake kaat'ta hai.
 */
async function asVideo(F, file, starts, total, gaps, out, dir) {
  const n = starts.length;
  const graph = [`[0:a]asplit=${n}${starts.map((_, i) => `[x${i}]`).join('')}`];
  starts.forEach((s, i) => {
    const e = i + 1 < n ? starts[i + 1] : total;
    graph.push(`[x${i}]atrim=start=${s.toFixed(3)}:end=${e.toFixed(3)},asetpts=PTS-STARTPTS${gaps[i] > 0 ? `,apad=pad_dur=${gaps[i]}` : ''}[a${i}]`);
  });
  graph.push(`${starts.map((_, i) => `[a${i}]`).join('')}concat=n=${n}:v=0:a=1[a]`);
  await F.run(['-i', file, '-filter_complex', graph.join(';'), '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', out], dir);
}

/** Mashq: ElevenLabs ki dialogue request ka jawab yahin banta hai; credits ka sawal (muft) asli jata hai; baqi sab se inkaar */
function stubEleven(F, dir) {
  const real = global.fetch;
  let n = 0;
  global.fetch = async (url, opt = {}) => {
    const u = String(url);
    if (!/api\.elevenlabs\.io/.test(u)) return real(url, opt);
    if (/\/v1\/user\/subscription/.test(u) && (!opt.method || opt.method === 'GET')) return real(url, opt);
    if (!/text-to-dialogue\/with-timestamps/.test(u)) throw new Error(`mashq mein ElevenLabs ko yeh request nahi jati: ${u.split('?')[0]}`);
    const fake = fakeDialogue(JSON.parse(opt.body).inputs);
    const audio = await fakeAudio(F, fake, dir, `fake-${++n}.mp3`);
    const j = { audio_base64: audio.toString('base64'), voice_segments: fake.voice_segments, alignment: fake.alignment, normalized_alignment: fake.normalized_alignment };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => j, text: async () => JSON.stringify(j) };
  };
  return () => {
    global.fetch = real;
  };
}

/* ------------------------------------------------ log mein dikhana */

const sec = (n) => (Number.isFinite(n) ? n.toFixed(3) : String(n));
const showChar = (c) => (c === ' ' ? '␣' : c);

/** Jawab ki shakal: kaun si cheezein aayin, kitni lambi, aur alignment ki pehli 30 entries (tag kaise naapa gaya) */
function logShape(name, r, sentText) {
  const raw = r.raw || {};
  const al = raw.alignment;
  const na = raw.normalized_alignment;
  log(`voicetest ${name}: jawab ki cheezein ${Object.keys(raw).filter((k) => raw[k] !== undefined).join(', ')} | model ${r.model} | inputs ${r.inputs} | bheje ${r.sent} harf | awaaz ${r.buffer.length} bytes`);
  const seg = raw.voice_segments || [];
  log(`voicetest ${name} voice_segments (${seg.length}): ${seg.map((s) => `#${s.dialogue_input_index} ${sec(s.start_time_seconds)}-${sec(s.end_time_seconds)}s harf ${s.character_start_index}-${s.character_end_index}`).join(' | ')}`);
  if (!al || !Array.isArray(al.characters)) return log(`voicetest ${name} alignment: ${al === null ? 'null' : typeof al} — harfon ka waqt NAHI aaya`);
  const st = al.character_start_times_seconds || [];
  const en = al.character_end_times_seconds || [];
  const joined = al.characters.join('');
  log(`voicetest ${name} alignment: ${al.characters.length} harf, starts ${st.length}, ends ${en.length}, aakhri end ${sec(en[en.length - 1])}s | bheja hua text harf ba harf ${joined === sentText ? 'WAHI' : joined === sentText.replace(/ /g, '') ? 'wahi, magar khaali jagah ke baghair' : 'ALAG'} (bheje ${Voice.cpLen(sentText)}) | har entry ek harf: ${al.characters.every((c) => Array.from(String(c)).length === 1) ? 'haan' : 'NAHI'}`);
  log(`voicetest ${name} alignment pehli 30: ${al.characters.slice(0, 30).map((c, i) => `${showChar(c)}@${sec(st[i])}-${sec(en[i])}`).join(' ')}`);
  if (na && Array.isArray(na.characters)) log(`voicetest ${name} normalized_alignment: ${na.characters.length} harf, ${na.characters.join('') === joined ? 'alignment jaisa hi' : `ALAG: shuru ${JSON.stringify(na.characters.slice(0, 40).join(''))}`}`);
  else log(`voicetest ${name} normalized_alignment: nahi`);
}

/** Har line ke shuru aur aakhir ke aas paas ki entries: kya line ka pehla harf wakfe ke baad shuru hota hai? */
function logEdges(name, r) {
  const al = r.raw?.alignment;
  if (!al || !Array.isArray(al.characters)) return;
  const st = al.character_start_times_seconds || [];
  const en = al.character_end_times_seconds || [];
  const units = al.characters.map((c) => String(c));
  const joined = units.join('');
  const at = [];
  units.forEach((c, i) => {
    for (let k = 0; k < c.length; k++) at.push(i);
  });
  let cursor = 0;
  for (const l of LINES) {
    const pos = joined.indexOf(l.text_ur, cursor);
    if (pos < 0) {
      log(`voicetest ${name} ${l.id}: jumla alignment mein harf ba harf nahi mila`);
      continue;
    }
    const a = at[pos];
    const b = at[pos + l.text_ur.length - 1];
    const show = (i) => (i < 0 || i >= units.length ? '' : `${showChar(units[i])}@${sec(st[i])}-${sec(en[i])}`);
    log(`voicetest ${name} ${l.id} shuru (entry ${a}): ${[a - 3, a - 2, a - 1].map(show).filter(Boolean).join(' ')} ‖ ${[a, a + 1, a + 2].map(show).join(' ')}   aakhir (entry ${b}): ${[b - 2, b - 1, b].map(show).join(' ')} ‖ ${[b + 1, b + 2].map(show).filter(Boolean).join(' ')}`);
    cursor = pos + l.text_ur.length;
  }
}

/* ------------------------------------------------ test */

async function voiceTest() {
  const mode = String(ENV.DX_FROM || '').trim().toLowerCase();
  // "from" doosre kaamon ka input bhi hai (make: render, seo …): koi aur lafz yahan aa jaye to woh asli (paid) test na ban jaye
  if (!MODES.includes(mode)) throw new UserError(`voicetest: input "from" mein sirf khaali, dry ya again chalta hai ("${mode.slice(0, 40)}" nahi) — kuch kharch nahi hua.`, 400);
  const dry = mode === 'dry';
  const tag = dry ? 'voicetest (MASHQ, kuch kharch nahi)' : 'voicetest';

  // ---- test apna kaam kar chuka ho: khaali "from" sirf nateeja batata hai (koi request nahi, koi kharch nahi)
  const mark = dry ? null : await db.get('voicetest');
  if (mode === '' && mark && mark.v === TEST_V) {
    const cost = mark.planned || plan().total;
    if (mark.state !== 'done') {
      throw new UserError(`voicetest: yeh test pehle shuru hua tha magar poora nahi hua (${mark.at}, ${mark.state}) — abhi kuch kharch nahi hua. Dobara chalana ho to input "from" mein again likhein (${cost} characters lagenge).`, 409);
    }
    const f = mark.files || {};
    log(`voicetest: yeh test ho chuka hai (${mark.at}, ${cost} characters bheje gaye the — kharcha yahi, ek ke badle ek) — is run mein kuch kharch nahi hua. Jo pata chala (2026-12-14):`);
    LEARNED.forEach((t, i) => log(`voicetest nateeja ${i + 1}: ${t}`));
    log(`voicetest: us test ki files (Storage mein ab bhi hon to): A har line ke baad wakfe ke saath ${f['lines-video'] || '—'} | B paragraph tareeqe se ${f['para-video'] || '—'} | kachi takes A ${f.lines || '—'} | B ${f.para || '—'}`);
    log(`voicetest: dobara record karne ki zaroorat nahi. Phir bhi karna ho to input "from" mein again likhein (${cost} characters lagenge); muft mashq ke liye dry.`);
    return { ok: true, already: true, spent: 0, at: mark.at, sent: cost, learned: LEARNED, files: f };
  }

  const settings = await getSettings();
  const voiceId = settings.voice.voice_id;
  const model = Voice.TTS_MODELS.includes(settings.voice.model) ? settings.voice.model : Voice.TTS_MODELS[0];
  const P = plan(model);
  log(`${tag}: voice "${settings.voice.voice_name}" model ${model} stability ${settings.voice.stability}`);
  log(`${tag}: ${LINES.length} jumle, ${P.text} harf. Bheja jayega: A (har line alag input, ${P.A.inputs.length} inputs) ${P.A.chars} + B (paragraph, ${P.B.inputs.length} inputs) ${P.B.chars} = ${P.total} characters, mood tags samet (hadd ${LIMIT})`);
  P.B.inputs.forEach((t, i) => log(`${tag}: B input ${i + 1}: ${t}`));

  // ---- kharch se pehle: jo bhi toot sakta hai abhi toote
  if (P.total > LIMIT) throw new UserError(`voicetest: ${P.total} characters lagte, hadd ${LIMIT} hai — kuch kharch nahi hua.`, 400);
  if (!dry) {
    if (!voiceId) throw new UserError('voicetest: narrator ki awaaz chuni nahi (Settings → Voice) — kuch kharch nahi hua.', 428);
    needKey('eleven');
  }
  if (mode === 'again' && mark) log(`${tag}: "again" — pehle wala test (${mark.at}, ${mark.state}) hote hue jaan boojh kar dobara: ${P.total} characters lagenge`);
  log(`${tag}: ffmpeg ${needFfmpeg()}`);
  const { V, F } = freshStep();
  if (!F.available()) throw new UserError('voicetest: ffmpeg chal nahi raha — kuch kharch nahi hua.', 503);
  await needStorage();
  const Sys = require('../lib/system');
  const before = await Sys.fetchElevenUsage().catch((e) => (log(`${tag}: credits nahi parhe gaye (${e.message})${dry ? ' — asli test credits parhe baghair shuru nahi hota' : ''}`), null));
  if (before) log(`${tag}: credits pehle: ${before.used} / ${before.limit} (baqi ${before.limit - before.used})`);
  // credits na parhe ja saken to pata nahi ke test ke liye characters kaafi hain — test ek hi dafa chalna hai
  if (!dry && !before) throw new UserError('voicetest: ElevenLabs se credits nahi parhe ja sake — kuch kharch nahi hua. Thori der baad dobara chalayein.', 503);
  if (!dry && before && before.limit && before.limit - before.used < P.total) throw new UserError(`voicetest: credits kam hain (baqi ${before.limit - before.used}, chahiye ${P.total}) — kuch kharch nahi hua.`, 402);
  if (!dry) await db.set('voicetest', { v: TEST_V, at: new Date().toISOString(), state: 'started', planned: P.total });

  return withTmp(async (dir) => {
    const unstub = dry ? stubEleven(F, dir) : null;
    const pre = dry ? 'previews/test-dry-' : 'previews/test-';
    const files = {};
    const save = async (name, file) => {
      const buf = await fsp.readFile(path.join(dir, file));
      const put = () => putFile(`${pre}${name}.mp3`, buf, 'audio/mpeg', { version: true });
      // awaaz ke paise lag chuke hote hain: storage ek dafa na maane to thehr kar ek aur koshish
      files[name] = await put().catch(async (e) => (log(`${tag} file ${name}: pehli koshish nahi hui (${e.message}) — dobara`), await sleep(4000), put()));
      log(`${tag} file ${name}: ${files[name]}`); // "/gh/…" = dashboard ke pate ke aage lagta hai
    };
    // Poora jawab (awaaz ke baghair) bhi rakh lo: naap ka code kisi anjaani shakal par toot jaye to bhi har harf ka waqt
    // maujood rahe aur test dobara na chalana pare
    const saveJson = async (name, obj) => {
      try {
        files[`${name}-json`] = await putFile(`${pre}${name}.json`, JSON.stringify(obj), 'application/json', { version: true });
        log(`${tag} file ${name}-json: ${files[`${name}-json`]} (poora jawab awaaz ke baghair: har harf ka waqt)`);
      } catch (e) {
        log(`${tag}: KHABARDAR ${name} ka jawab (json) nahi rakha gaya: ${e.message}`);
      }
    };
    const report = { planned: P.total };
    let failed = null;
    try {
      const common = { voiceId: voiceId || 'dry', lines: P.lines, model, strict: true, settings: settings.voice, tries: 1, raw: true };

      // ---- A: aaj ka tareeqa
      let t0 = Date.now();
      const A = await Voice.ttsLines({ ...common, paragraphs: false });
      log(`${tag} A: OK ${Date.now() - t0}ms`);
      await fsp.writeFile(path.join(dir, 'A.mp3'), A.buffer);
      await save('lines', 'A.mp3');
      await saveJson('lines', { inputs: P.A.inputs, answer: A.raw });

      // ---- B: paragraph tareeqa (wohi model)
      t0 = Date.now();
      const B = await Voice.ttsLines({ ...common, model: A.model, paragraphs: true });
      log(`${tag} B: OK ${Date.now() - t0}ms`);
      await fsp.writeFile(path.join(dir, 'B.mp3'), B.buffer);
      await save('para', 'B.mp3');
      await saveJson('para', { inputs: P.B.inputs, paras: B.paras, answer: B.raw });
      report.by = B.by;

      // ---- yahan se sirf naap aur kaat: kuch toote to bhi dono files upar rakhi ja chuki hain
      try {
        logShape('A', A, P.A.inputs.join(''));
        logShape('B', B, P.B.inputs.join(''));
        logEdges('B', B);

        const durA = (await F.probe('A.mp3', dir)).dur;
        const durB = (await F.probe('B.mp3', dir)).dur;
        const silA = await V.silences('A.mp3', dir);
        const silB = await V.silences('B.mp3', dir);
        const showSil = (list, total) => list.map((s) => `${sec(s.start)}-${sec(Math.min(s.end, total))}(${sec(Math.min(s.end, total) - s.start)})`).join(' ') || 'koi nahi';
        log(`${tag} A: ${sec(durA)}s | khamoshiyan (-35 dB se dheemi, 0.07 s se lambi): ${showSil(silA, durA)}`);
        log(`${tag} B: ${sec(durB)}s | khamoshiyan: ${showSil(silB, durB)}`);

        // "video jaisi" file (render ke wakfe samet): ek ke na banne se baqi naap nahi rukta
        const videoLike = async (name, src, starts, total, gaps, what) => {
          try {
            await asVideo(F, src, starts, total, gaps, `${name}.mp3`, dir);
            const d = (await F.probe(`${name}.mp3`, dir)).dur;
            await save(name, `${name}.mp3`);
            log(`${tag} ${name}: ${sec(d)}s — ${what}`);
          } catch (e) {
            log(`${tag}: KHABARDAR ${name} nahi bani: ${e.message}`);
          }
        };

        // A ke jor: har input ke beech kitna wakfa hai
        const near = (list, total, at) => list.find((s) => s.start - 0.15 <= at && Math.min(s.end, total) + 0.15 >= at);
        if (V.goodTimes(A.segments)) {
          for (let i = 1; i < A.segments.length; i++) {
            const at = A.segments[i].start;
            const s = near(silA, durA, at);
            const lv = await level(F, 'A.mp3', at, dir);
            log(`${tag} A jor ${LINES[i - 1].id}|${LINES[i].id}: input ${sec(at)}s par shuru | wahan khamoshi ${s ? `${sec(s.start)}-${sec(Math.min(s.end, durA))} = ${sec(Math.min(s.end, durA) - s.start)}s` : 'NAHI'} | awaaz ±40ms: mean ${lv.mean} dB, max ${lv.max} dB`);
          }
          log(`${tag} A lines ki lambai: ${A.segments.map((s, i) => `${LINES[i].id} ${sec((i + 1 < A.segments.length ? A.segments[i + 1].start : durA) - (i ? s.start : 0))}s`).join(', ')}`);
          // wohi kaat jo awaaz ka qadam lagata hai: model ke shuru, aur jo agli awaaz ke andar / bilkul paas ho woh wakfe mein (lineCuts)
          const cutA = await V.lineModeCuts('A.mp3', LINES, A.segments, dir);
          log(`${tag} A kaat (awaaz ke qadam jaisi): ${cutA.map((s, i) => `${LINES[i].id} ${sec(i ? s.start : 0)}${i && s.start !== A.segments[i].start ? ` (model ne ${sec(A.segments[i].start)} diya tha)` : ''}`).join(' | ')}`);
          await videoLike('lines-video', 'A.mp3', cutA.map((s, i) => (i ? s.start : 0)), durA, LINES.map(() => VIDEO_GAP), `A, har line ke baad ${VIDEO_GAP} s khamoshi ke saath (test ke din ki video jaisi)`);
        } else log(`${tag} A: voice_segments se har line ka waqt nahi mila: ${JSON.stringify(A.segments)}`);

        // B: harfon ke waqt se lines, phir khamoshi par kaat — wohi functions jo asli qadam istemal karta hai
        log(`${tag} B lines ka waqt (${B.by}): ${B.segments.map((s, i) => `${LINES[i].id} ${s ? `${sec(s.start)}-${sec(s.end)}` : 'null'}`).join(' | ')} | paragraphs ${JSON.stringify(B.paras)}`);
        const cut = await V.paraCuts('B.mp3', LINES, B, dir);
        if (!cut) throw new Error('B ki awaaz parhi nahi gayi (paraCuts null)');
        report.by = cut.by;
        for (const c of cut.cuts) {
          const lv = await level(F, 'B.mp3', c.cut, dir);
          const inPara = B.paras?.some((idx) => idx.includes(c.line) && idx.includes(c.line - 1));
          log(`${tag} B jor ${LINES[c.line - 1].id}|${LINES[c.line].id} (${inPara ? 'paragraph ke ANDAR' : 'do paragraphs ke beech'}): harfon ke hisaab se ${sec(c.window[0])}-${sec(c.window[1])} (${sec(c.window[1] - c.window[0])}s) | khamoshi ${c.sil ? `${sec(c.sil.start)}-${sec(c.sil.end)} = ${sec(c.sil.end - c.sil.start)}s` : 'NAHI MILI'} | kaat ${sec(c.cut)}s${c.tight ? ' (TIGHT: khamoshi ke baghair)' : ''} | awaaz ±40ms: mean ${lv.mean} dB, max ${lv.max} dB`);
        }
        const flow = new Set(V.flowIds(LINES, B.paras)); // in lines ke baad agli line usi saans mein hai: wahan render ka wakfa nahi
        const stops = LINES.filter((l) => !flow.has(l.id)).map((l) => l.id).join(', ');
        await videoLike('para-video', 'B.mp3', cut.segments.map((s, i) => (i ? s.start : 0)), durB, LINES.map((l) => (flow.has(l.id) ? 0 : VIDEO_GAP)), `B, paragraph tareeqe se (${VIDEO_GAP} s khamoshi sirf ${stops} ke baad)`);
        if (!(await V.splitTake('B.mp3', LINES, cut.segments, dir))) throw new Error('B ki lines nahi kat sakin (splitTake false)');
        const durs = [];
        for (const l of LINES) {
          await fsp.rename(path.join(dir, `${l.id}.mp3`), path.join(dir, `para-${l.id}.mp3`));
          durs.push(`${l.id} ${sec((await F.probe(`para-${l.id}.mp3`, dir)).dur)}s`);
          await save(`para-${l.id}`, `para-${l.id}.mp3`);
        }
        log(`${tag} B lines ki lambai (kati hui files): ${durs.join(', ')}`);
        log(`${tag} muqabla: A ${sec(durA)}s, B ${sec(durB)}s (${durB < durA ? `B ${sec(durA - durB)}s chhoti` : `B ${sec(durB - durA)}s lambi`}) — wohi ${P.text} harf`);
        report.dur = { A: r3(durA), B: r3(durB) };
      } catch (e) {
        log(`${tag}: KHABARDAR naap / kaat mein masla: ${e.message} — dono awaazein upar rakhi ja chuki hain, test dobara NA chalayein`);
        report.note = e.message;
      }
    } catch (e) {
      failed = e; // neeche kharch ka hisaab phir bhi likha jata hai, phir yehi ghalti upar jati hai
      log(`${tag}: KHABARDAR awaaz nahi bani / nahi rakhi gayi: ${e.message}`);
    } finally {
      if (unstub) unstub();
    }

    // ---- meter test ke baad: sirf maloomat. Kharcha = bheje gaye characters (P.total, mood tags samet, ek ke badle ek).
    // ElevenLabs ka meter der se (ghanton tak) update hota hai: 2026-12-14 ko isi test ke foran baad meter 202 barha tha aur
    // teen ghante baad ~524 — is liye pehle / baad ka farq na likha jata hai na rakha jata hai.
    if (before) {
      let after = null;
      for (let i = 0; i < 3 && !dry; i++) {
        await sleep(i ? 5000 : 2500);
        after = await Sys.fetchElevenUsage().catch(() => null);
        if (after && after.used !== before.used) break;
      }
      if (dry) log(`${tag}: mashq thi — credits wahi: ${before.used} / ${before.limit}`);
      else if (after) {
        log(`${tag}: kharcha ${P.total} characters — jo bheje gaye (mood tags samet), ek ke badle ek. Meter abhi ${after.limit - after.used} baqi dikhata hai (test se pehle ${before.limit - before.used}) — sirf maloomat: ElevenLabs ka meter der se update hota hai, is liye yeh farq kharcha nahi`);
      } else log(`${tag}: kharcha ${P.total} characters — jo bheje gaye (mood tags samet); meter baad mein nahi parha gaya`);
    }
    if (!dry) {
      await Sys.voiceUsage(true).catch(() => {}); // dashboard ka "Voice credits" taza
      await db.set('voicetest', { v: TEST_V, at: new Date().toISOString(), state: failed ? 'failed' : 'done', planned: P.total, by: report.by, files, ...(failed ? { error: String(failed.message).slice(0, 200) } : {}) }).catch((e) => log(`${tag}: nishan nahi likha gaya (${e.message})`));
    }
    if (failed) throw failed;
    log(`${tag}: mukammal — sunne ki jori: A har line ke baad wakfe ke saath ${files['lines-video'] || '—'} | B paragraph tareeqe se ${files['para-video'] || '—'} || kachi takes: A ${files.lines || '—'} | B ${files.para || '—'}`);
    return { ok: true, dry, ...report, files };
  });
}

module.exports = { voiceTest, plan, fakeDialogue, LINES, LIMIT, LEARNED, TEST_V };
