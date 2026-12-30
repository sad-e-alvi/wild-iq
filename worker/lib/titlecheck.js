'use strict';
/**
 * titlecheck.js — kya title ka wada narration mein poora hota hai? (2026-12-18)
 *
 * Kyun: video 20261217-b356 ki script ka title "Janwaron Ke 5 Hairan Kun Qawaneen" aur SEO ka title "5 Bizarre Animal
 * Laws - Switzerland Mein Janwaron ka Wakeel" tha, magar video 5 adalati MUQADME (court cases) sunati hai. Malik:
 * "5 qanoon nh 5 case hain". lib/seotitles.js title ki shakal jaanchta hai (do zubanein, chipka hua phrase, dohraye
 * lafz) — yeh nahi ke title jo ginta, jis ka naam leta, jo dawa karta hai woh narration mein hai.
 *
 * Is liye Titles.settle ke baad, thumbnails se pehle, EK AI sawal (llmJson kind 'titlecheck', Gemini free;
 * prompts.titleCheck): narration (script.lines[].text_roman, chhoti ki hui), chapters, teeno titles, thumbnail ke lafz
 * aur Hindi title. Har ek par: sab wada poora? Nahi to sab se chhoti tabdeeli jo use sach kare.
 *   - title ki tabdeeli tabhi li jati hai jab woh seotitles ki wohi jaanch paas kare jo settle karta hai (titleFault
 *     settle ke ctx ke saath: chipka hua phrase, video jo nahi deti woh wada, do zubanein; tidyTitle), 70 huroof tak, kisi
 *     doosre title ke 3 lafz lagataar nahi;
 *   - thumbnail ke lafz: 2–4 lafz (ginti wali video par 1–4, number aur TOP nahi), bare Latin huroof, 30 huroof tak;
 *   - Hindi title: Devanagari, Urdu likhai nahi, 100 huroof tak.
 * Warna asal rehta hai. Koi ghalti, der ya bekaar jawab = sab jaisa tha (log mein ek line). Kabhi throw nahi karta.
 * Nahi chalta: sirf script se bana SEO (AI ka jawab nahi), aur owner ke apne likhe hue titles (skip: Redo SEO par
 * Keep.carry unhein wapas rakhta hai — un par robot ki koi rai nahi).
 *
 *   checkTitles(d, { video, list, skip, ask, wait }) → { asked, fixed: [{ what, from, to, why }], refused: [...], ok } | null
 *   d.titles, d.thumb_texts, d.hindi_title wahin badalte hain.
 */
const { log } = require('./core');
const Titles = require('./seotitles');

const WAIT = 4 * 60e3; // AI ka zyada se zyada intezar (seo ka qadam is se zyada na ruke)
const LINE_MAX = 240; // narration ki ek line itne huroof tak
const TEXT_MAX = 14000; // poori narration itne huroof tak (60 lines ki video aam taur par 7,000)
const TITLE_MAX = 70;

/** Narration "L1: …" har line, hadd ke andar */
function narration(video) {
  const out = [];
  let n = 0;
  const lines = (video?.script?.lines || []).filter((l) => String(l?.text_roman || '').trim());
  for (const [i, l] of lines.entries()) {
    const row = `${l.id}: ${String(l.text_roman).replace(/\s+/g, ' ').trim().slice(0, LINE_MAX)}`;
    if (n + row.length + 1 > TEXT_MAX) {
      out.push(`(… ${lines.length - i} more lines)`);
      break;
    }
    out.push(row);
    n += row.length + 1;
  }
  return out.join('\n');
}

const yes = (x) => x === true || /^(true|yes)$/i.test(String(x ?? '').trim());
/** Jawab ki list → Map(number → { ok, why, fix }) */
function verdicts(list, max) {
  const out = new Map();
  for (const v of Array.isArray(list) ? list : []) {
    const n = Number(v?.n);
    if (!Number.isInteger(n) || n < 1 || n > max || out.has(n)) continue;
    out.set(n, { ok: yes(v.ok), why: Titles.titleText(v.why).slice(0, 90), fix: Titles.titleText(v.fix) });
  }
  return out;
}

/** p ka jawab, ya ms ke baad { late: true } (der se aane wali ghalti bhi pakri jati hai) */
const timeout = (p, ms) => {
  Promise.resolve(p).catch(() => {});
  let timer;
  return Promise.race([p, new Promise((resolve) => (timer = setTimeout(() => resolve({ late: true }), ms)))]).finally(() => clearTimeout(timer));
};

/** Title ki tabdeeli: '' = qubool, warna wajah. others = baqi titles (jaise ab hain) */
function titleRefusal(t, was, others, ctx) {
  if (!t) return 'no fix given';
  if (t.toLowerCase() === was.toLowerCase()) return 'the fix is the same title';
  if (t.length > TITLE_MAX) return `longer than ${TITLE_MAX} characters`;
  const fault = Titles.titleFault(t, ctx);
  if (fault) return fault;
  if (others.some((o) => o.toLowerCase() === t.toLowerCase())) return 'the same as another title';
  const other = others.find((o) => Titles.sharedRun(o, t));
  return other ? `repeats three words in a row from another title ("${Titles.sharedRun(other, t)}")` : '';
}

/** Thumbnail ke lafz: saaf shakal ya '' (rad) */
function thumbFix(fix, was, count) {
  const t = Titles.titleText(fix).replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const n = t.split(' ').filter(Boolean).length;
  if (!t || !/[A-Z]/.test(t) || t.length > 30 || n > 4 || n < (count ? 1 : 2) || t === String(was || '').trim().toUpperCase()) return '';
  if (count && (/\d/.test(t) || /^TOP\b/.test(t))) return '';
  return t;
}

/** Hindi title: saaf shakal ya '' (rad) */
function hindiFix(fix, was) {
  const t = Titles.titleText(fix).replace(/[<>]/g, '').trim();
  const deva = (t.match(/[ऀ-ॿ]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  if (!t || t === String(was || '').trim() || t.length > 100 || /[؀-ۿ]/.test(t) || deva < 4 || deva < 0.7 * (deva + latin)) return '';
  return t;
}

/**
 * Titles, thumbnail ke lafz aur Hindi title ka wada narration se milao (upar dekhein). video = record, list = listInfo
 * (ginti wali video: thumbnail par bara number), skip = owner ke likhe hue title ke number (0 se), ask = llmJson.
 */
async function checkTitles(d, { video, list = null, skip = [], ask = null, wait = WAIT } = {}) {
  try {
    if (!d || typeof d !== 'object' || typeof ask !== 'function') return null;
    const titles = (Array.isArray(d.titles) ? d.titles : []).map((t) => Titles.titleText(t));
    const own = new Set((skip || []).map(Number));
    const sendTitles = titles.map((t, i) => [i + 1, t]).filter(([n, t]) => t && !own.has(n - 1));
    const thumbs = (Array.isArray(d.thumb_texts) ? d.thumb_texts : []).slice(0, 3).map((t) => Titles.titleText(t));
    const sendThumbs = thumbs.map((t, i) => [i + 1, t]).filter(([, t]) => t);
    const hindiWas = typeof d.hindi_title === 'string' ? d.hindi_title.trim() : '';
    const lines = narration(video);
    if (!lines || (!sendTitles.length && !sendThumbs.length)) return null;
    const count = Number(list?.count) || 0;
    const chapters = (video?.script?.chapters || []).map((c) => String(c?.label || '').trim()).filter(Boolean).join(' · ');
    const P = require('./prompts');
    const prompt = P.titleCheck({ lines, chapters, titles: sendTitles, thumbs: sendThumbs, hindiTitle: hindiWas, count });
    const res = await timeout(ask({ kind: 'titlecheck', prompt, temperature: 0.2, quality: true }), wait);
    if (res?.late) throw new Error(`AI ne ${Math.round(wait / 60e3)} minute mein jawab nahi diya`);
    const data = res?.data;
    const tv = verdicts(data?.titles, titles.length);
    const bv = verdicts(data?.thumbs, thumbs.length);
    if (!tv.size && !bv.size) throw new Error('jawab mein koi faisla nahi');
    // settle ka ctx (YouTube ke suggestions + video jo wada nahi deti); na ho (settle ki jaanch ghalti par ruki) to sirf suggestions
    const ctx = d.checked?.ctx || { found: [], banned: [] };
    const fixed = [];
    const refused = [];
    let ok = 0;
    for (const [n] of sendTitles) {
      const v = tv.get(n);
      if (!v) continue;
      if (v.ok) {
        ok++;
        continue;
      }
      const was = titles[n - 1];
      const t = Titles.tidyTitle(v.fix.replace(/[<>]/g, '')).trim();
      const why = titleRefusal(t, was, titles.filter((x, i) => i !== n - 1 && x), ctx);
      if (why) {
        refused.push({ what: `title ${n}`, from: was, to: t, why: v.why, refused: why });
        continue;
      }
      titles[n - 1] = t;
      fixed.push({ what: `title ${n}`, from: was, to: t, why: v.why });
    }
    for (const [n] of sendThumbs) {
      const v = bv.get(n);
      if (!v) continue;
      if (v.ok) {
        ok++;
        continue;
      }
      const t = thumbFix(v.fix, thumbs[n - 1], count);
      if (!t) {
        refused.push({ what: `thumbnail ${n}`, from: thumbs[n - 1], to: v.fix, why: v.why, refused: 'not 2-4 plain upper-case words' });
        continue;
      }
      fixed.push({ what: `thumbnail ${n}`, from: thumbs[n - 1], to: t, why: v.why });
      thumbs[n - 1] = t;
    }
    if (hindiWas && data?.hindi && typeof data.hindi === 'object' && !yes(data.hindi.ok)) {
      const t = hindiFix(data.hindi.fix, hindiWas);
      if (t) {
        fixed.push({ what: 'hindi title', from: hindiWas, to: t, why: Titles.titleText(data.hindi.why).slice(0, 90) });
        d.hindi_title = t;
      } else refused.push({ what: 'hindi title', from: hindiWas, to: Titles.titleText(data.hindi.fix), why: Titles.titleText(data.hindi.why).slice(0, 90), refused: 'not a Devanagari title' });
    }
    if (fixed.some((f) => f.what.startsWith('title'))) d.titles = titles;
    if (fixed.some((f) => f.what.startsWith('thumbnail'))) d.thumb_texts = [...thumbs, ...(Array.isArray(d.thumb_texts) ? d.thumb_texts.slice(3) : [])];
    const said = (f) => `${f.what}: "${String(f.from).slice(0, 80)}" → "${String(f.to).slice(0, 80)}"${f.why ? ` (${f.why})` : ''}`;
    log(`seo: title ka mel — ${ok} theek, ${fixed.length} badla${fixed.length ? `: ${fixed.map(said).join(' | ')}` : ''}${refused.length ? ` · ${refused.length} tabdeeli rad (asal rakha): ${refused.map((r) => `${said(r)} — ${r.refused}`).join(' | ')}` : ''}${own.size ? ` · owner ke likhe hue title ${[...own].map((i) => i + 1).join(', ')} nahi jaanche` : ''} (${res?.model || 'AI'})`.slice(0, 1600));
    return { asked: true, ok, fixed, refused };
  } catch (e) {
    log(`seo: title ka mel — jaanch nahi hui (${String(e?.message || e).slice(0, 200)}) — titles jaise the`);
    return null;
  }
}

module.exports = { checkTitles, narration, thumbFix, hindiFix, titleRefusal, WAIT, TITLE_MAX };
