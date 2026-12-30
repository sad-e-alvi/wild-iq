'use strict';
/**
 * demo — muft "demo" video (dashboard mein button nahi; GitHub → Actions → Run workflow → action: demo).
 *
 * Kyun: owner ne aaj ke kaam ka nateeja DEKHNA chaha ("abhi jo clip banaye koi check out karwao", 2026-12-14). Asli video
 * par taqreeban 7,000 voice characters lagte hain aur selftest ki awaaz sirf ek sur hai. Lekin asli awaaz pehle se bani
 * (aur pehle se paid) rakhi hai: voicetest ki take — previews/test-lines.mp3, chaar Urdu jumle, saath us ka jawab
 * previews/test-lines.json. Yeh kaam usi take par aaj ka poora tareeqa chalata hai:
 *   1) take ko lines mein usi tarah kaat'ta hai jaise awaaz ka qadam asli video mein (model ke diye shuru → lineModeCuts →
 *      splitTake) aur files videos/<id>/audio/ mein rakhta hai;
 *   2) ASLI clips ka qadam (AI + stock sites: muft) aur ASLI render (awaaz ki safai, waqfe, music, tasveer par harkat,
 *      captions, logo) — sirf lambi video: Shorts nahi, SEO nahi;
 *   3) nateeja videos/<id>/final.mp4, aur log mein "demo: video tayar — <link>".
 *
 * Is kaam mein awaaz ki request HO HI NAHI SAKTI: shuru mein ElevenLabs ki key is process se hata di jati hai, aur take na
 * kat sake to kaam ruk jata hai (awaaz ka qadam aisi haalat mein dobara record karwata hai — yahan kabhi nahi).
 * Video ka record kahin nahi likha jata (na video:<id>, na fehrist "index"): dashboard, schedule aur daily() ise nahi dekhte.
 * Sirf files Storage mein jati hain (Storage page par "Video <id>" ke naam se; wahan se hatayi ja sakti hain, warna 30 din
 * baad roz ki safai hata deti hai).
 *
 * Asli video se farq, jaan boojh kar: (a) logo wala intro aur outro video mein nahi — render unhein banata zaroor hai (us
 * ka koi "na banao" nahi), yahan sirf beech ka hissa rakha jata hai (awaaz + music + captions + logo); (b) shuru ka sawal
 * (cold open) nahi, taake chaaron lines saath chalein aur un ke jor sunai dein; (c) khaas cheezon ka naqsha AI se nahi
 * poochha jata: seedhe qaide (lib/fx.js buildPlan) — script ke card ka number, koi mohar nahi.
 *
 * Input "from": khaali = voicetest ki take. Ya comma se alag Storage ke raste, har line ki ek mp3 (isi tarteeb mein) — tab
 * kaat nahi hoti, wohi files lines ki awaaz banti hain. Misaal (paragraph wali take ki kati hui lines):
 *   previews/test-para-L1.mp3,previews/test-para-L2.mp3,previews/test-para-L3.mp3,previews/test-para-L4.mp3
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ENV, KEY_ENV, ROOT, log, uid, todayPK, withTmp, UserError } = require('../lib/core');
const Files = require('../lib/files');
const F = require('../lib/ffmpeg');
const R = require('../lib/render');
const S = require('../lib/state');
const Fx = require('../lib/fx');
const { readDialogue, cpLen } = require('../lib/voice');
const { byId } = require('../lib/categories');
const V = require('./voice');
const Vis = require('./visuals');
const { LINES } = require('./voicetest');

const TAKE = 'previews/test-lines.mp3'; // voicetest ki take: har line apna alag input (aaj ka tareeqa)
const TAKE_JSON = 'previews/test-lines.json'; // us ka jawab awaaz ke baghair: { inputs, answer: { voice_segments, alignment } }

// Title mein flight ka naam jaan boojh kar nahi (jumle bhi naam nahi lete). Clips ka qadam title parh kar har line ka mauzu
// tay karta hai: naam ho to woh aksar sab lines ko usi jahaz se jor deta, aur chaar lines ki video mein do lines hi "40% ya
// zyada" ho jati hain — phir aam lines ko stock clips milti hi nahin (sirf us jahaz ki tasveerein). Demo mein clips dikhni hain.
const IDEA = { id: 'demo', title_roman: 'Woh jahaz jo kabhi wapas na aaya', title_en: 'The Plane That Never Came Back', category: 'civilization', kind: 'evergreen' };

/**
 * Chaaron jumlon ki baqi cheezein (jumle khud voicetest.js LINES mein hain, awaaz unhi ki hai): captions ke liye Roman Urdu
 * — wohi lafz, kuch barhaya ghataya nahi — aur screen ke liye talash ke lafz (prompts.js ke script wale qaide: 2–4 saade
 * English lafz, jo cheez camera dikha sake). L1 "real": yeh kahani MH370 ki hai aur line usi jahaz ki baat karti hai, is
 * liye us par us ki asli tasveer (tasveer par harkat bhi isi se dikhti hai); baqi teen aam manzar: radar, raat ka samandar,
 * cockpit. say: card ka number line mein kin lafzon par bola jata hai (number usi lamhe screen par aata hai).
 */
const EXTRA = {
  L1: { text_roman: 'Aath March ki raat aik jahaz ura aur kabhi wapas na aaya.', visual: { type: 'real', query: 'Malaysia Airlines Flight 370', query2: 'airplane takeoff night', card: '' } },
  L2: { text_roman: 'Radar par us ka nishan achanak bujh gaya, jaise woh tha hi nahi.', visual: { type: 'stock', query: 'radar screen air traffic', query2: 'air traffic control room', card: '' } },
  L3: { text_roman: 'Lekin asal hairat is ke baad shuru hui.', visual: { type: 'stock', query: 'dark ocean aerial night', query2: 'clouds above ocean moonlight', card: '' } },
  L4: { text_roman: 'Agle saat ghante woh khamoshi se urta raha.', visual: { type: 'stock', query: 'airplane cockpit night', query2: 'airplane flying above clouds', card: '7 GHANTE' }, say: 'saat ghante' },
};

/** Demo ki script ki lines: voicetest ke jumle + upar wali cheezein. Kisi jumle ki cheezein na hon to yahin ruk jao. */
function scriptLines() {
  return LINES.map((l) => {
    const x = EXTRA[l.id];
    if (!x) throw new UserError(`demo: voicetest ki line ${l.id} ke liye Roman Urdu aur talash ke lafz nahi likhe (steps/demo.js EXTRA).`, 500);
    return { id: l.id, section: l.section, text_ur: l.text_ur, text_roman: x.text_roman, mood: l.mood, visual: { ...x.visual } };
  });
}

/** Input "from" → raste ki fehrist ([] = voicetest ki take). Ghalat ho to yahin ruk jao: abhi tak kuch chhua nahi gaya. */
function parseFrom(from, count = LINES.length) {
  const paths = String(from || '').split(',').map((s) => s.trim().replace(/^\/+/, '')).filter(Boolean);
  if (!paths.length) return [];
  const bad = paths.find((p) => !/\.mp3$/i.test(p));
  if (paths.length !== count || bad) {
    throw new UserError(`demo: input "from" mein ya kuch nahi (voicetest ki take), ya Storage ke ${count} raste comma se — har line ki ek mp3, isi tarteeb mein. Mila: ${paths.length} raste${bad ? `, aur "${bad.slice(0, 60)}" mp3 nahi` : ''}. Kuch nahi banaya gaya.`, 400);
  }
  return paths;
}

/** Storage mein in raston wali files: [{ path, size, at, url } | null], usi tarteeb mein (Storage page ki fehrist se) */
async function findStored(paths) {
  const dirs = [...new Set(paths.map((p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '')))];
  const found = new Map();
  for (const d of dirs) for (const f of await Files.listFiles(d)) if (!found.has(f.path)) found.set(f.path, f);
  return paths.map((p) => found.get(p) || null);
}

/**
 * Voicetest ki take ko lines mein kaato — bilkul awaaz ke qadam (steps/voice.js makeVoice) ki tarah: model ke diye shuru
 * (voice_segments) → lineModeCuts (der se lagi kaat wakfe mein) → splitTake. Farq ek: take na kate to dobara record NAHI.
 * Wapas: woh kaat jo lagi ([{ start, end }]); files dir mein <line id>.mp3.
 */
async function cutTake(dir, lines) {
  const [mp3, json] = await findStored([TAKE, TAKE_JSON]);
  if (!mp3 || !json) {
    throw new UserError(`demo: Storage mein ${[!mp3 && TAKE, !json && TAKE_JSON].filter(Boolean).join(' aur ')} nahi mili. Yeh voicetest (2026-12-14) ki files hain; Storage page se "Test files" hata di gayi hon to demo nahi ban sakta. Kuch nahi banaya gaya, kuch kharch nahi hua.`, 404);
  }
  log(`demo: asli awaaz (pehle se bani, koi nayi request nahi): ${TAKE} — ${Math.round(mp3.size / 1024)} KB, ${String(mp3.at || '').slice(0, 16).replace('T', ' ')}`);
  const take = await Files.readBytes(mp3.url);
  let meta = null;
  try {
    meta = JSON.parse((await Files.readBytes(json.url)).toString('utf8'));
  } catch (e) {
    throw new UserError(`demo: ${TAKE_JSON} parhi nahi gayi (${String(e.message).slice(0, 120)}). Kuch nahi banaya gaya.`, 422);
  }
  // take inhi jumlon ki hai? (voicetest ke jumle badal chuke hon to captions aur awaaz alag ho jate)
  const inputs = Array.isArray(meta?.inputs) ? meta.inputs.map((x) => String(x).trim()) : [];
  if (inputs.length !== lines.length || !lines.every((l, i) => inputs[i].endsWith(l.text_ur))) {
    throw new UserError(`demo: Storage wali take in ${lines.length} jumlon ki nahi (us mein ${inputs.length} inputs hain, ya lafz alag hain) — captions awaaz se na milte. Kuch nahi banaya gaya.`, 409);
  }
  const { segments } = readDialogue(meta.answer, lines, null);
  if (!V.goodTimes(segments)) throw new UserError(`demo: ${TAKE_JSON} mein har line ka waqt (voice_segments) theek nahi — take nahi kati ja sakti. Kuch nahi banaya gaya.`, 422);
  const file = `take-${lines[0].id}.mp3`;
  await fsp.writeFile(path.join(dir, file), take);
  const cut = await V.lineModeCuts(file, lines, segments, dir); // log: "voice: take L1–L4: 3 mein se N kaat …"
  if (!(await V.splitTake(file, lines, cut, dir))) {
    throw new UserError('demo: take lines mein nahi kat saki (awaaz ki file parhi nahi gayi). Asli video mein yahan lines dobara record hotin — demo mein kabhi nahi. Kuch kharch nahi hua.', 422);
  }
  return cut;
}

/** "from" wali files: har ek ek line ki awaaz, jaisi hai waisi (kaat nahi) → dir mein <line id>.mp3 */
async function takeLines(dir, lines, paths) {
  const files = await findStored(paths);
  const gone = paths.filter((_, i) => !files[i]);
  if (gone.length) throw new UserError(`demo: Storage mein yeh file(s) nahi mili: ${gone.join(', ')}. Kuch nahi banaya gaya, kuch kharch nahi hua.`, 404);
  for (const [i, l] of lines.entries()) await fsp.writeFile(path.join(dir, `${l.id}.mp3`), await Files.readBytes(files[i].url));
  log(`demo: asli awaaz (pehle se bani, koi nayi request nahi): ${paths.length} line files, jaisi hain waisi — ${paths.join(', ')}`);
}

/**
 * Khaas cheezon ka naqsha, AI ke baghair: lib/fx.js ke seedhe qaide (script ke card ka number, koi mohar nahi), aur shuru
 * ka sawal hata kar — demo mein chaaron lines logo ke baghair saath chalti hain. Number ka lamha: card wale lafz line mein
 * jahan bole jate hain (wohi hisaab jo AI wale naqshe mein hota hai: fx.shareOf).
 */
function demoPlan(lines, audio) {
  const durs = new Map(audio.lines.map((a) => [a.id, a.dur]));
  const plan = Fx.buildPlan(lines, null, (id) => durs.get(id), Fx.keyOf(lines));
  plan.cold = { lines: [], text: '' };
  for (const p of plan.pops) {
    const l = lines.find((x) => x.id === p.line);
    if (p.share == null && EXTRA[p.line]?.say) p.share = Fx.shareOf(l.text_roman, EXTRA[p.line].say);
  }
  return plan;
}

/** steps/render.js brandFiles jaisa (wahan se bahar nahi aata; wahan badle to yahan bhi): logo, aur bana hua intro / outro */
async function brandFiles(dir, settings) {
  const ch = settings.channel || {};
  const out = { logoFile: '', introFile: '', outroFile: '' };
  const localLogo = ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => fs.existsSync(f));
  if (ch.logo_url) out.logoFile = await Files.downloadTo(ch.logo_url, path.join(dir, `brand_logo${/\.svg/i.test(ch.logo_url) ? '.svg' : '.png'}`)).catch(() => '');
  if (!out.logoFile && localLogo) out.logoFile = localLogo;
  // intro / outro video mein nahi jate, lekin render unhein har haal mein tayar karta hai: bane hue de do, warna naye banata hai
  if (ch.intro_url) out.introFile = await Files.downloadTo(ch.intro_url, path.join(dir, 'brand_intro.mp4')).then(() => 'brand_intro.mp4').catch(() => '');
  if (ch.outro_url) out.outroFile = await Files.downloadTo(ch.outro_url, path.join(dir, 'brand_outro.mp4')).then(() => 'brand_outro.mp4').catch(() => '');
  return out;
}

/**
 * Asli render (lib/render.js renderVideo — wohi jo steps/render.js renderAll chalata hai; lines aur brand usi shakal mein).
 * Rakhi jane wali file render ka beech ka hissa hai (r.body: shots + awaaz + music + captions + logo), intro / outro ke
 * baghair. Wapas: { final_url, duration, size_mb, shots, music, music_credit, whole }.
 */
async function renderDemo(dir, video, settings) {
  const audio = new Map(video.audio.lines.map((a) => [a.id, a]));
  const vis = new Map((video.visuals?.lines || []).map((v) => [v.id, v]));
  const plan = demoPlan(video.script.lines, video.audio);
  log(`demo: khaas cheezein — AI se nahi poochha (seedhe qaide): shuru ka sawal nahi, ${plan.pops.length} number${plan.pops.map((p) => ` ${p.line} "${[p.num, p.unit].filter(Boolean).join(' ') || p.text}"`).join(',')}, mohar nahi`);
  const lines = Fx.applyFx(
    video.script.lines.map((l) => {
      const a = audio.get(l.id);
      const v = vis.get(l.id);
      const shots = v?.shots?.length ? v.shots.filter((x) => x?.url) : v?.url ? [{ kind: v.kind, url: v.url }] : [];
      return { ...l, audio_url: a?.url, audio_dur: a?.dur, shots };
    }),
    plan,
  );
  const bf = await brandFiles(dir, settings);
  const brand = { ...bf, name: settings.channel.name, tagline: settings.channel.tagline, tease: settings.channel.end_tease, captions: settings.video.captions, music: settings.video.music !== false, mood: byId(video.idea.category).mood };
  const r = await R.renderVideo(dir, lines, brand, async (stage, text) => log(`demo: render — ${stage}: ${text}`));
  // shuru ka sawal nahi → beech ka hissa hi poori narration hai. (Kisi wajah se cold hissa ban gaya ho to poori video.)
  const whole = !(r.coldDur > 0);
  const file = whole ? r.body : r.final;
  const size = (await fsp.stat(path.join(dir, file))).size;
  const final_url = await Files.putFile(`videos/${video.id}/final.mp4`, `file:${path.join(dir, file)}`, 'video/mp4', { version: true });
  return { final_url, duration: Math.round((whole ? r.bodyDur : r.duration) * 10) / 10, size_mb: Math.round(size / 1e5) / 10, shots: r.shots, music: r.music?.title || '', music_credit: r.music?.credit || '', whole };
}

async function demo({ from = '' } = {}) {
  // Awaaz ki request is kaam mein ho hi nahi sakti: key is process se gayi (needKey('eleven') ab ruk jata hai)
  delete ENV[KEY_ENV.eleven];
  const lines = scriptLines();
  const paths = parseFrom(from, lines.length);
  await Files.needStorage();
  F.need();
  const settings = await S.getSettings();
  // Record sirf yaad-dasht mein: S.createVideo / patchVideo yahan kabhi nahi (videos ki fehrist mein kuch nahi jata).
  // id tareekh se shuru hoti hai, taake Storage page is ki files ki tareekh theek dikhaye.
  const video = {
    id: `${todayPK().replace(/-/g, '')}-demo-${uid(2)}`, date: todayPK(), demo: true, status: 'running', step: 'demo', steps: {},
    idea: { ...IDEA }, research: null,
    script: { title_working: IDEA.title_roman, title_en: IDEA.title_en, lines, chapters: [], shorts: [], words: lines.reduce((n, l) => n + l.text_roman.split(/\s+/).length, 0) },
    audio: null, visuals: null, render: null, seo: null,
  };
  log(`demo: ${video.id} — "${IDEA.title_roman}", ${lines.length} lines. Record kahin nahi likha jata; files videos/${video.id}/ mein.`);

  return withTmp(async (dir) => {
    // 1) awaaz: pehle se bani take → lines (ya "from" wali line files)
    const cut = paths.length ? null : await cutTake(dir, lines);
    if (paths.length) await takeLines(dir, lines, paths);
    const out = [];
    for (const l of lines) {
      const name = `${l.id}.mp3`;
      const dur = (await F.probe(name, dir)).dur;
      if (!(dur > 0)) throw new UserError(`demo: ${l.id} ki awaaz ki file parhi nahi gayi. Kuch kharch nahi hua.`, 422);
      const url = await Files.putFile(`videos/${video.id}/audio/${name}`, await fsp.readFile(path.join(dir, name)), 'audio/mpeg', { version: true });
      out.push({ id: l.id, url, dur: Math.round(dur * 100) / 100, text: l.text_ur, chars: cpLen(l.text_ur) });
    }
    const total = out.reduce((n, a) => n + a.dur, 0);
    video.audio = { lines: out, total_dur: Math.round(total), chars: out.reduce((n, a) => n + a.chars, 0), est_usd: 0, source: paths.length ? paths : [TAKE] };
    log(`demo: awaaz — ${out.length} lines, ${total.toFixed(1)}s: ${out.map((a) => `${a.id} ${a.dur}s`).join(', ')}${cut ? ` | kaat ${cut.map((s, i) => (i ? s.start.toFixed(3) : '0.000')).join(' / ')}` : ''}`);

    // 2) clips: asli qadam (AI + stock sites). Is ki apni log lines: "visuals L1 …", "visuals: N shots clip hain, M tasveer"
    video.visuals = await Vis.pickVisuals(video, null, settings);
    const got = video.visuals.lines.filter((x) => x.url);
    log(`demo: clips — ${got.length}/${lines.length} lines ko tasveer / clip mili`);

    // 3) render: asli, apne alag folder mein (awaaz ki files Storage se utarti hain, jaise asli video mein).
    //    Is ki apni log lines: "render: awaaz ki safai", "lines ke beech waqfa", "music ek satah par", "tasveer par harkat"
    video.render = await withTmp((work) => renderDemo(work, video, settings));
    const r = video.render;
    log(`demo: video tayar — ${r.final_url}`);
    log(`demo: ${r.duration}s${r.whole ? ' (logo wale intro / outro ke baghair)' : ' (poori video: intro / outro samet)'}, ${r.size_mb} MB, ${r.shots} shots, music ${r.music ? `"${r.music}"${r.music_credit ? ` — ${r.music_credit}` : ''}` : 'nahi'} | kholne ke liye dashboard ke pate ke aage upar wala rasta lagayein | awaaz ki koi nayi request nahi gayi (ElevenLabs ki key is kaam mein thi hi nahi)`);
    return { id: video.id, final_url: r.final_url, duration: r.duration, size_mb: r.size_mb, shots: r.shots, music: r.music, whole: r.whole, lines: out.map((a) => ({ id: a.id, dur: a.dur, url: a.url })), clips: got.length, cut };
  });
}

module.exports = { demo, scriptLines, parseFrom, demoPlan, TAKE, TAKE_JSON, EXTRA, IDEA };
