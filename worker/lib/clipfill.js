'use strict';
/**
 * lib/clipfill.js — EK DAFA ka kaam, sirf haath se (workflow action "clipfill": --video, --line, --topic).
 * Malik 2026-12-23, Black panther Short (20261223-094c) clips par ruk gayi (38 clips dekhi, 1 theek): "mujhe isi pr bnana
 * hy … kahi na kahi sy tou mil jyengy dhndo". Aam talash (steps/visuals.js) har line ke apne lafzon par 2 clips dekhti
 * hai aur aankh line ki choti baat ("hidden spots") na dikhne par clip rad karti hai; kam milne wale janwar par yeh kaafi
 * nahi. Yahan: janwar ke kai naam (topic "black panther=an all-black leopard or jaguar|black leopard|black jaguar"),
 * har naam par Pixabay ke 3 safhe + Wikimedia Commons (clips.js more), aur aankh sirf yeh dekhti hai: ASLI, zinda janwar
 * saaf dikhta hai (cartoon / khilona / film ka kirdar / insaan / likhai nahi). Theek clips Short ki lines par baari
 * baari (saath wali lines par alag; dobara aaye to aage ke second se). Phir render + seo. --from dry = sirf talash +
 * aankh, record nahi chhua jata. Dashboard par koi button nahi.
 * 2026-12-24, malik ki khud utari clips (Pexels ki nayi key nahi milti; malik ne 4 black panther clips haath se utari):
 * naam "own:pexels/15817645" = storage ki file own/pexels/15817645.mp4 (Release "dx-files"). Naam ka filter nahi, aankh
 * phir bhi dekhti hai. Naam "only" = sirf chuni hui clips (own: / pixabay:<id>), naam par koi talash nahi.
 */
const { log, sleep, UserError } = require('./core');

const PAGES = 3;
const PER_PAGE = 50;
const MAX_CANDS = 150;
const PER_TERM = 30; // har naam ko apni baari (pehla naam 149 kachra clips se saari jagah na le le, 2026-12-23)
const ASK_N = 6;
const SHEETS_AT_ONCE = 3;

/** "black panther=an all-black leopard or jaguar|black leopard|pixabay:331444" → { subject, terms } (pixabay:<id> = woh clip seedha) */
function parseTopic(topic) {
  const parts = String(topic || '').split('|').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { subject: '', terms: [] };
  const [head, desc] = parts[0].split('=').map((s) => s.trim());
  return { subject: desc ? `${head} (${desc})` : head, terms: [...new Set([head, ...parts.slice(1)].filter(Boolean))] };
}

const OWN = /^own:([a-z0-9-]+)\/([\w.-]+)$/i;
const ONLY = /^only$/i;
/** "own:pexels/15817645" → { id: 'own:pexels/15817645', file: 'own/pexels/15817645.mp4', provider: 'Pexels' } */
function ownOf(term) {
  const [, place, name] = OWN.exec(String(term).trim());
  const from = place.toLowerCase();
  const base = name.replace(/\.mp4$/i, '');
  return { id: `own:${from}/${base}`, file: `own/${from}/${base}.mp4`, provider: from[0].toUpperCase() + from.slice(1) };
}

/**
 * Sab naamon par clips (Pixabay ke kai safhe, phir Commons). io.pixabay / io.more: tests. io.perTerm / io.max: chhoti
 * hadd (robot ki khud ki gehri talash, lib/deepclips.js — waqt bachta hai)
 */
async function candidates(terms, io = {}) {
  const C = require('./clips');
  const perTerm = io.perTerm || PER_TERM;
  const maxCands = io.max || MAX_CANDS;
  const pix = io.pixabay || ((q, o) => C.pixabay(q, o));
  const more = io.more || ((q) => C.more(q, { tall: !io.wide }));
  const seen = new Set();
  const out = [];
  // janwar ke asal lafz (har naam ka aakhri lafz: panther, leopard, jaguar): clip ke tags (Pixabay) ya naam (Commons) mein
  // inn mein se koi ho tabhi aankh tak — Pixabay "black panther" par "black" wale baadal, kawwe, billiyan deta hai
  const ID = /^pixabay:(\d+)$/i;
  const picked = (t) => ID.test(t) || OWN.test(t) || ONLY.test(t);
  // io.keys: janwar ke lafz pehle se maloom (lib/actionfit.js: naam mein kaam ke lafz bhi hote hain, "beaver gnawing tree")
  const keys = io.keys || [...new Set(terms.filter((t) => !picked(t)).map((t) => t.toLowerCase().split(/\s+/).pop()).filter((w) => w.length > 2))];
  const named = (c) => keys.some((k) => new RegExp(`\\b${k}`, 'i').test(`${c.tags || ''} ${c.title || ''}`));
  let mine = 0;
  let asks = 0;
  const add = (list, q) => {
    for (const c of list || []) {
      if (!c?.id || seen.has(c.id) || !(Number(c.dur) >= C.MIN_SEC) || !named(c) || mine >= perTerm) continue;
      if (io.wide && Number(c.h) > Number(c.w)) continue; // lambi video: khari clip nahi
      seen.add(c.id);
      out.push({ ...c, q });
      mine++;
    }
  };
  // pixabay:<id>: malik ki chuni clip (website par dekhi; API ki talash mein nahi aati) — naam ka filter nahi, aankh phir bhi;
  // sirf asli film (type "animation" = AI / cartoon: nahi)
  for (const q of terms.filter((t) => ID.test(t))) {
    const id = ID.exec(q)[1];
    const [c] = await pix('', { id }).catch((e) => (log(`clipfill: Pixabay ${id} — ${String(e.message).slice(0, 80)}`), []));
    if (!c) {
      log(`clipfill: Pixabay ${id} nahi mili`);
      continue;
    }
    log(`clipfill: Pixabay ${id} — ${c.type || 'qism ?'}, ${c.dur}s, ${c.w}x${c.h}, "${String(c.tags).slice(0, 80)}" (${c.credit})`);
    if (c.type && c.type !== 'film') continue;
    if (!seen.has(c.id) && Number(c.dur) >= C.MIN_SEC) {
      seen.add(c.id);
      out.push({ ...c, q });
    }
  }
  // own:<jagah>/<naam>: malik ki khud utari clip, robot ki storage mein. Lambai / size frame banate waqt pata chalti hai
  // (goodClips), is liye yahan chhoti clip ki jaanch nahi
  const own = io.own || ((p) => require('./files').findFile(p));
  for (const q of terms.filter((t) => OWN.test(t))) {
    const { id, file, provider } = ownOf(q);
    if (seen.has(id)) continue;
    const url = await Promise.resolve().then(() => own(file)).catch((e) => (log(`clipfill: apni clip ${file} — ${String(e.message).slice(0, 80)}`), ''));
    if (!url) {
      log(`clipfill: apni clip ${file} storage mein nahi mili`);
      continue;
    }
    log(`clipfill: apni clip ${file} mili (${provider})`);
    seen.add(id);
    out.push({ provider, id, url, w: 0, h: 0, dur: 0, thumb: '', credit: '', page: '', tags: '', q, own: true });
  }
  if (terms.some((t) => ONLY.test(t))) return out.slice(0, maxCands); // "only": sirf chuni hui clips
  for (const q of terms.filter((t) => !picked(t))) {
    mine = 0;
    for (let page = 1; page <= PAGES; page++) {
      const list = await pix(q, { page, per: PER_PAGE }).catch((e) => (log(`clipfill: Pixabay "${q}" safha ${page} — ${String(e.message).slice(0, 80)}`), []));
      add(list, q);
      if ((list || []).length < PER_PAGE) break;
    }
    // io.lean (lambi video, kai janwar): Commons (~1 minute fi lafz) sirf jab Pixabay se is lafz par 3 se kam milein, do dafa tak
    if (!io.lean || (mine < 3 && asks++ < 2)) add(await more(q).catch(() => []), q);
    log(`clipfill: "${q}" ke baad ${out.length} clips`);
    if (out.length >= maxCands) break;
  }
  return out.slice(0, maxCands);
}

function eyePrompt(subject, n, action = '') {
  return `These are ${n} pictures. Each one is a sheet of 4 frames from one stock video clip. For EACH picture answer honestly and strictly:
- animal: true only if a REAL, LIVING ${subject} is clearly visible in the frames as the main subject (not another animal, not a spotted animal unless the subject says so, not a house cat, not a toy, statue, drawing, cartoon, CGI, costume, logo or a movie / superhero character)
- text: true if any words, labels, watermarks, logos or captions are visible
- people: true if a human face is clearly visible
- quality: 1 to 10 (sharp, well lit, the animal fills a good part of the frame = high)
${action ? `- doing: 3 to 10 words: exactly what the animal is DOING in these frames ("swimming with its head above water", "chewing on a branch"). Only what you really see, never a guess.\n- close: true only when the animal's face or body fills at least half of the frame's height in most of the frames (a close-up or near shot)\n` : ''}Reply as JSON only: {"verdicts":[{"n":0,"animal":true,"text":false,"people":false,"quality":7,${action ? '"doing":"...","close":false,' : ''}"why":"a few words"}]} with one entry per picture, where n is the picture number.`;
}

async function geminiEye(items, subject, action = '') {
  const { llmJson } = require('./llm');
  const parts = items.flatMap((x, n) => [{ text: `Picture ${n}:` }, { image: x.img }]);
  return (await llmJson({ kind: 'vision', system: 'You check stock clips for a family-friendly wildlife channel. Be strict: when unsure, say false.', prompt: eyePrompt(subject, items.length, action), parts, temperature: 0 })).data;
}

/** Talash + aankh. Wapas: theek clips (quality ke hisaab se) */
async function goodClips(topic, io = {}) {
  const { subject, terms } = parseTopic(topic);
  if (!terms.length) throw new UserError('Janwar ka naam chahiye (--topic "black panther=an all-black leopard or jaguar|black leopard").');
  const C = require('./clips');
  const list = await candidates(terms, io);
  log(`clipfill: ${list.length} clips mili (${terms.join(' / ')}) — ab aankh`);
  const sheet = io.sheet || ((c) => C.frameSheet(c));
  // frame 3 ek saath (ek ek kar ke 54 clips = 12 minute, 2026-12-23); tarteeb wahi rehti hai
  const sheets = await require('./core').pool(list, io.pool || SHEETS_AT_ONCE, async (c) => {
    try {
      const s = await sheet(c);
      const dur = Number(s.dur) > 0 ? Number(s.dur) : c.dur;
      if (!c.own) return { ...c, img: { mime: s.mime, data: s.data }, dur };
      // apni clip: lambai aur size yahin pehli dafa pata chalte hain (asal file ke, chhoti nakal ke nahi)
      if (!(Number(dur) >= C.MIN_SEC)) {
        log(`clipfill: ${c.id} bohat chhoti (${Number(dur) || 0}s)`);
        return null;
      }
      return { ...c, img: { mime: s.mime, data: s.data }, dur, w: Number(s.w) || 0, h: Number(s.h) || 0 };
    } catch (e) {
      log(`clipfill: ${c.id} ke frame nahi (${String(e.message || e).slice(0, 80)})`);
      return null;
    }
  });
  const seen = sheets.filter(Boolean);
  const ok = [];
  for (let i = 0; i < seen.length; i += ASK_N) {
    const group = seen.slice(i, i + ASK_N);
    let data = null;
    for (let k = 0; k < 2 && !data; k++) {
      try {
        data = await (io.eye || geminiEye)(group, subject, io.action || '');
      } catch (e) {
        log(`clipfill: aankh ka jawab nahi (${String(e.message || e).slice(0, 100)})${k ? '' : ' — dobara'}`);
        if (!io.eye) await sleep(5000);
      }
    }
    if (!data) throw new UserError('Clips ki jaanch (Gemini) nahi chali — bina jaanch ke koi clip video mein nahi lagti. Video waisi hi hai.');
    const verdicts = Array.isArray(data?.verdicts) ? data.verdicts : [];
    group.forEach((c, n) => {
      const v = verdicts.find((x) => Number(x?.n) === n) || {};
      const quality = Number(v.quality) || 0;
      const good = v.animal === true && v.text !== true && v.people !== true && quality >= 5;
      log(`clipfill: ${good ? 'theek' : 'rad'} (${quality}/10) ${c.provider} ${c.id} "${c.q}" ${c.page || ''} — ${String(v.doing || v.why || '').slice(0, 80)}`);
      if (good) {
        const { img, ...rest } = c;
        ok.push({ ...rest, quality, ...(io.action ? { doing: String(v.doing || v.why || '').slice(0, 120), close: v.close === true } : {}) });
      }
    });
  }
  return ok.sort((a, b) => b.quality - a.quality);
}

const shotOf = (c, start) => ({
  kind: 'video', url: start > 0 ? `${c.url}#t=${start}` : c.url, source: c.provider, credit: c.credit ? `${c.provider} / ${c.credit}` : c.provider,
  page: c.page || '', w: c.w || 0, h: c.h || 0, dur: c.dur || 0, poster: c.thumb || '', clip_id: c.id, query: c.q || '',
  ...(c.licence ? { licence: c.licence, title: c.title || '', author: c.credit || '' } : {}),
});

/**
 * Record par likhna (S.patchVideo ke andar). Har line ko ek clip, baari baari; wohi clip dobara aaye to jahan pichhli
 * dafa ruki thi wahan se (14 second ke andar), warna shuru se. visuals na ho (qadam ruka tha) to naya bana do.
 */
function apply(v, ids, clips, topic, at = new Date().toISOString()) {
  const { keyOf } = require('./fx');
  const { SCENE_V } = require('../steps/visuals');
  const USE = require('./clips').USE_SEC;
  const durs = new Map((v.audio?.lines || []).map((a) => [a.id, Number(a.dur) || 4]));
  if (!v.visuals?.lines) {
    v.visuals = { v: SCENE_V, script_key: keyOf(v.script.lines), style: '', era: '', model: '', lines: v.script.lines.map((l) => ({ id: l.id, kind: 'video', url: '', poster: '', shots: [], picked: 'none' })), missing: 0, subjects: [], photo_credits: [], sources: [], counts: {}, seen: {}, at };
  }
  const clock = new Map();
  let n = 0;
  ids.forEach((id, i) => {
    const l = v.visuals.lines.find((x) => x.id === id);
    if (!l) return;
    const c = clips[i % clips.length];
    const need = durs.get(id) || 4;
    const used = clock.get(c.id) || 0;
    const start = used > 0 && used + need <= Math.min(Number(c.dur) || 0, USE) ? Math.round(used * 10) / 10 : 0;
    clock.set(c.id, start + need);
    const shot = shotOf(c, start);
    l.rejected = [...new Set([...(l.rejected || []), ...(l.shots || []).map((s) => s.url)].filter(Boolean))];
    Object.assign(l, { kind: 'video', url: shot.url, poster: shot.poster, source: shot.source, credit: shot.credit, page: shot.page, picked: 'clip' });
    l.shots = [shot];
    n++;
  });
  v.visuals.missing = v.visuals.lines.filter((l) => !(l.shots || []).length).length;
  v.visuals.sources = [...new Set([...(v.visuals.sources || []), ...clips.map((c) => c.provider)])];
  v.visuals.clip_fill = { at, topic, lines: ids, clips: new Set(ids.map((_, i) => clips[i % clips.length].id)).size };
  return n;
}

module.exports = { parseTopic, candidates, goodClips, apply, eyePrompt, shotOf, ownOf };
