'use strict';
/**
 * lib/needclips.js — "CLIPS CHAHIYE" (malik 2026-12-28: "dashboard mein option dal do: jo clips na milein us ka link de do,
 * wahan se main clips la kar upload kar dun, phir video chale; aur agar links bhi na milein to AI ke liye us ki script
 * likh do … jitni clips chahiye hongi sab ka bata do").
 *
 * Robot jab clips kam hone par rukta hai (lib/clipfit.js / lib/actionfit.js awaaz se PEHLE, ya steps/visuals.js awaaz ke
 * baad) to ghalti ke saath e.clips deta hai. run.js usay record par video.need_clips bana kar rakhta hai:
 *   { at, step: 'script' | 'visuals', tall, total, have, want, animal, links, lines: [{ id, text, q, links, prompt }], got: {},
 *     script, idea }   (script / idea sirf step 'script' par: us waqt record par script likhi hi nahi jati)
 *   want  = kam az kam itni clips aap dein to video ban jati hai (lines mein se jin par chahein)
 *   links = Pexels / Pixabay / Wikimedia ki TALASH ke links (muft, commercial ijazat wali jagah). Asal clip malik chunta hai.
 *   prompt = Google Flow (muft roz ki hadd) mein seedha paste karne wala angrezi hukm
 * Dashboard (public/video.js clipsPanel) fehrist dikhata hai aur har line par clip upload leta hai (api: videos/:id/clip):
 * got[line] = { url, dur, w, h, ai, name, at }. "Meri clips ke saath banao" (videos/:id/clips-go) → take(v): script record
 * par, har di hui clip us line ka visual.pin — steps/visuals.js pin wali line par wohi clip lagata hai, na talash na aankh.
 * Akeli Short (lib/actionfit.js, malik 2026-12-29: "jo bol raha hai clip wohi kar rahi ho"): c.groups — har clip ke saath
 * shows = us mein kya dikhna chahiye, ids = jin lines par lagegi (1 ya 2). strict: true = fehrist ki HAR clip lazmi.
 * AI clip par shot.ai = true: YouTube ka "altered or synthetic content" khud Yes (lib/ytmeta.js, uploadkit.js).
 */
const { UserError } = require('./core');

const MIN_SEC = 3; // is se chhoti clip nahi (Flow ki sab se chhoti 4 second)
const MAX_SEC = 180;
const MAX_BYTES = 60e6;
const WPS = 2.3; // awaaz: lafz fi second (andaza)
const PART = 4e6; // Vercel ek request mein 4.5 MB tak: dashboard file tukron mein bhejta hai
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const textOf = (l) => short(l?.text_roman || l?.text_ur, 300);

/** Muft clips ki teen jagah: commercial istemal ki ijazat, naam dena lazmi nahi (Wikimedia: licence dekh kar) */
function links(q) {
  const s = short(q, 80).replace(/[^\p{L}\p{N}\s'-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  const e = encodeURIComponent(s);
  return [
    { name: 'Pexels', url: `https://www.pexels.com/search/videos/${e}/` },
    { name: 'Pixabay', url: `https://pixabay.com/videos/search/${e}/` },
    { name: 'Wikimedia', url: `https://commons.wikimedia.org/w/index.php?search=${e}&title=Special:MediaSearch&type=video` },
  ];
}

/**
 * Google Flow / fal.ai (ya koi bhi AI video) ke liye tayyar hukm: line ka manzar, asli janwar, na likhai na insaan. 2026-12-29,
 * malik ki pehli 4 clips (saanp aur anda) se seekha: "ONE video" na kaho to tasveer banti hai; kaam pehle frame se shuru na ho to
 * 8 second mein hota hi nahi; ginti na batao to do saanp aa jate hain; zyada harkat par janwar ka size / rang badal jata hai.
 */
function flowPrompt(scene, { tall = true } = {}) {
  const what = short(scene, 500).replace(/[.\s]+$/, '');
  return `Create ONE video (not an image), ${tall ? 'vertical 9:16' : 'horizontal 16:9'}, 8 seconds, one continuous shot. Photorealistic wildlife documentary footage${tall ? ', the animal in the middle of the frame' : ''}. ${what}. This is already happening in the very first frame and stays easy to see until the end. Show only the animals named here and no others. Every animal is real and alive, fully visible, with correct anatomy, and keeps the same size, shape and colour in every frame. Slow, small, natural movement; the camera stays still. Natural light, sharp focus. No people, no text, no captions, no logo, no cartoon or CGI look, no music.`;
}

/** Ghalti ke saath jane wala hissa (clipfit / actionfit / visuals) */
const fail = (e, clips) => Object.assign(e, { clips });

/**
 * e.clips → record ka need_clips. c: { step, ids (jin lines ki clip nahi), first (in mein se zaroori: title ka kaam yahi
 * dikhati hain), have, need, tried: { L3: ['…'] }, animal, script (step 'script'), idea }. Pehle di hui clips (wahi line,
 * wahi likhai) rehti hain. Line ke lafz: jo robot ne talash kiye un ka pehla, warna janwar.
 */
function build(video, c, at = new Date().toISOString()) {
  const script = c.script || video?.script;
  const all = script?.lines || [];
  const want = new Set(c.ids || []);
  const tall = video?.kind === 'short';
  const deep = script?.clipfit?.deep?.animals || [];
  const animal = short(c.animal || script?.clipfit?.action?.animal || [...deep].sort((a, b) => (b.lines || []).length - (a.lines || []).length)[0]?.name, 60);
  const Scenes = require('./scenes');
  const key = new Set(c.first || []);
  const byId = new Map(all.map((l) => [l.id, l]));
  const groups = (c.groups || []).filter((g) => g.ids?.length && g.ids.every((id) => byId.has(id)));
  const lines = groups.length ? groups.map((g) => ({
    id: g.ids[0], ids: g.ids, key: true, ...(g.any ? { any: true } : {}), text: short(g.ids.map((id) => textOf(byId.get(id))).join(' '), 600),
    shows: short(g.shows, 160), q: short(g.q, 80), links: links(g.q), prompt: flowPrompt(Scenes.sanitize(g.scene) || g.shows, { tall }),
  })) : all.filter((l) => want.has(l.id)).map((l) => {
    const own = short(deep.find((a) => (a.lines || []).includes(l.id))?.name || animal, 60);
    const q = short((c.tried?.[l.id] || [])[0] || own || script?.title_working || video?.idea?.title_en || video?.idea?.title_roman, 80);
    return { id: l.id, ...(key.has(l.id) ? { key: true } : {}), text: textOf(l), q, links: links(q), prompt: flowPrompt(Scenes.sanitize(l.visual?.scene) || textOf(l), { tall }) };
  });
  if (!lines.length) return null;
  if (!groups.length) lines.sort((a, b) => Number(Boolean(b.key)) - Number(Boolean(a.key))); // zaroori lines upar; baqi script ki tarteeb mein
  const was = video?.need_clips;
  const got = Object.fromEntries(Object.entries(was?.got || {}).filter(([id, g]) => g?.url && lines.some((l) => l.id === id && l.text === was.lines.find((x) => x.id === id)?.text)));
  const need = groups.length || Math.max(1, Math.min(lines.length, Math.ceil((Number(c.need) || 0) - (Number(c.have) || 0)) || 1));
  return {
    at, step: c.step === 'visuals' ? 'visuals' : 'script', tall, title: short(script?.title_working || video?.idea?.title_roman, 160), total: all.length, have: Number(c.have) || 0, want: need, ...(groups.length ? { strict: true } : {}), animal, links: links(animal), lines, got,
    ...(c.step === 'visuals' ? {} : { script: c.script, ...(c.idea ? { idea: c.idea } : {}) }),
  };
}

const gotOf = (v) => Object.entries(v?.need_clips?.got || {}).filter(([, g]) => g?.url);

/** Is line par clip le sakte hain? (api) Wapas: need_clips ki line */
function lineOf(video, id) {
  const n = video?.need_clips;
  if (!n || video.status !== 'failed') throw new UserError('Yeh video ab clips ka intezar nahi kar rahi.', 409);
  const l = n.lines.find((x) => x.id === String(id || ''));
  if (!l) throw new UserError('Yeh line clips ki fehrist mein nahi.', 400);
  return l;
}

/** File waqai video hai? Pehle bytes se: MP4 / MOV ("ftyp") ya WebM. Wapas: extension */
function kindOf(buf) {
  if (buf?.length > 12 && buf.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  if (buf?.length > 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  throw new UserError('Yeh video file nahi (MP4, MOV ya WebM chahiye).', 415);
}

/** Dashboard ki di hui lambai / size (browser file khol kar napta hai) */
function sizeOf(q) {
  const n = (k) => Number(q.get(k)) || 0;
  const dur = Math.round(n('dur') * 10) / 10;
  if (!(dur >= MIN_SEC)) throw new UserError(`Clip bohat chhoti hai (${dur || 0} second). Kam az kam ${MIN_SEC} second ki clip dein.`);
  if (dur > MAX_SEC) throw new UserError(`Clip bohat lambi hai (${Math.round(dur)} second). ${MAX_SEC / 60} minute se chhoti clip dein.`);
  const w = Math.round(n('w'));
  const h = Math.round(n('h'));
  if (Math.min(w, h) < 360) throw new UserError(`Clip ki quality kam hai (${w}x${h}). Kam az kam 720p wali clip dein.`);
  return { dur, w, h };
}

/** Di hui clip → shot (lib/clipfill.js shotOf jaisi shakal). source: description mein "Footage: …" isi se */
const shotOf = (video, id, g, start = 0) => ({
  kind: 'video', url: start > 0 ? `${g.url}#t=${start}` : g.url, source: g.ai ? 'AI clips' : 'Stock clips', credit: '', page: '', w: g.w || 0, h: g.h || 0, dur: g.dur || 0, poster: '',
  clip_id: `own:${video.id}/${id}-${Date.parse(g.at) || 0}`, query: '', own: true, ...(g.ai ? { ai: true } : {}),
});

/** Kitni clips abhi aur chahiyen (0 = chal sakti hai). strict: fehrist ki har clip lazmi; warna zaroori line ho to un mein se kam az kam ek ki */
function leftOf(v) {
  const n = v?.need_clips;
  if (!n) return 0;
  const got = gotOf(v).map(([id]) => id);
  if (n.strict) return n.lines.filter((l) => !got.includes(l.id)).length;
  const key = n.lines.filter((l) => l.key).map((l) => l.id);
  return Math.max(0, n.want - got.length, key.length && !key.some((id) => got.includes(id)) ? 1 : 0);
}

/**
 * Fehrist banne ke baad pata chala ke robot ki apni lagayi clip bhi ghalat hai (2026-12-29, saanp ki Short: likhai "swallowing
 * an egg", dikha chhipkali). Jis kaam ki clip aap se maangi gayi, usi kaam ka dawa karne wali robot ki clip sach nahi ho sakti:
 * woh line saath wali di hui clip par sawar. Wapas: di hui clip ki line → [aur lines]
 */
function ridersOf(lines, n) {
  const { claims } = require('./actionfit');
  const out = new Map();
  const at = new Map(lines.map((l, i) => [l.id, i]));
  for (const l of lines) {
    const pin = l.visual?.pin;
    if (!pin || pin.own || l.visual.must || !n.lines.some((x) => x.shows && !x.any && claims(pin.doing, x.shows, n.animal))) continue;
    const gap = (x) => Math.min(...(x.ids || [x.id]).map((id) => Math.abs((at.get(id) ?? 99) - at.get(l.id))));
    const to = [...n.lines].sort((a, b) => (out.get(a.id)?.length || 0) - (out.get(b.id)?.length || 0) || gap(a) - gap(b)).find((x) => gap(x) <= 2) || [...n.lines].sort((a, b) => gap(a) - gap(b))[0];
    out.set(to.id, [...(out.get(to.id) || []), l.id]);
  }
  return out;
}

/**
 * "Meri clips ke saath banao" (S.patchVideo ke andar). Script record par (step 'script'), har clip us line ka pin, ruka
 * hua qadam aage: 'script' done → manzoori → awaaz → clips; 'visuals' khaali → sirf clips dobara (awaaz wahi).
 */
function take(v) {
  const n = v.need_clips;
  if (!n) throw new UserError('Yeh video ab clips ka intezar nahi kar rahi.', 409);
  const left = leftOf(v);
  if (left) throw new UserError(`Abhi ${left} clip${left > 1 ? 's' : ''} aur chahiye.`, 409);
  if (n.step === 'script') {
    v.script = JSON.parse(JSON.stringify(n.script)); // nakal: "Stop" par need_clips waisi hi wapas aati hai (guards.keepUndo)
    if (n.idea) v.idea = n.idea;
  }
  const done = new Set();
  const shown = [];
  const rides = n.strict && n.step === 'script' ? ridersOf(v.script?.lines || [], n) : new Map();
  for (const [id, g] of gotOf(v)) {
    const need = n.lines.find((x) => x.id === id);
    let at = 0; // ek clip do lines par: doosri line par wahin se aage (clip chhoti ho to shuru se)
    for (const lid of [...(need?.ids || [id]), ...(rides.get(id) || [])]) {
      const l = (v.script?.lines || []).find((x) => x.id === lid);
      if (!l) continue;
      const secs = (textOf(l).match(/[A-Za-z0-9']+/g) || []).length / WPS + 0.6;
      const start = at > 0 && at + secs <= (Number(g.dur) || 0) ? Math.round(at * 10) / 10 : 0;
      l.visual = { ...(l.visual || {}), pin: shotOf(v, id, g, start) };
      at = start + secs;
      done.add(lid);
      // clips ke qadam ki purani khaali line: pin tabhi lagta hai jab woh dobara chuni jaye
      const row = (v.visuals?.lines || []).find((x) => x.id === lid);
      if (row) Object.assign(row, { shots: [], url: '', picked: 'none' });
    }
    if (need?.shows && !need.any) shown.push(need.shows);
  }
  const act = v.script?.clipfit?.action;
  if (act && shown.length) act.shown = [...new Set([...shown, ...(act.shown || [])])].slice(0, 12); // SEO ka title: yeh kaam ab sach mein dikhta hai
  if (v.script?.clipfit) v.script.clipfit = { ...v.script.clipfit, own: [...done], missing: (v.script.clipfit.missing || []).filter((x) => !done.has(x)) };
  v.steps = v.steps || {};
  v.steps.script = { ...(v.steps.script || {}), status: 'done', error: '', note: '' };
  if (n.step === 'visuals') v.steps.visuals = {};
  v.own_clips = [...new Set([...(v.own_clips || []), ...gotOf(v).map(([, g]) => g.url)])]; // video delete par yeh files bhi
  delete v.need_clips;
  return gotOf({ need_clips: n }).length;
}

module.exports = { build, fail, links, flowPrompt, lineOf, kindOf, sizeOf, take, leftOf, gotOf, shotOf, MIN_SEC, MAX_BYTES, PART };
