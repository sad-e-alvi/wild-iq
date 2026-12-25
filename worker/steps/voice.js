'use strict';
/**
 * Qadam 4 — Awaaz. Lines ko ~1,700 characters ke "takes" mein ElevenLabs se banwate hain (ek take = ek request,
 * is liye awaaz aur lehja line dar line ek jaisa rehta hai), phir ffmpeg se har line ki apni mp3 kaat lete hain.
 * Baqi pipeline wahi rehti hai: har line ki mp3 Blob par, lambai ffprobe se.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const Voice = require('../lib/voice'); // Voice.ttsLines (module ke zariye: tools/check.js ElevenLabs ki nakal yahin lagata hai)
const { estVoiceUsd, TTS_MODELS, cpLen, moodTag, audioReusable, reusableLines } = Voice;
const Files = require('../lib/files'); // Files.putFile (module ke zariye: tools/check.js storage ki nakal yahin lagata hai)
const F = require('../lib/ffmpeg');
const { pool, withTmp, log, sleep, MOCK, UserError, jobDeadline, JOB_LIMIT } = require('../lib/core');

const TAKE_CHARS = 1700; // ElevenLabs: ek request mein 2,000 characters tak bharosemand
const textOf = (l) => (l ? l.text_ur || l.text_roman || '' : '');
/** In lines par ElevenLabs ko kitne characters jate hain: har line "<lehje ka tag> <lafz>" (lib/voice.js dialogueBody) */
const sentOf = (group) => group.reduce((n, l) => n + cpLen(`${moodTag(l.mood)} ${textOf(l)}`.trim()), 0);

/** mp3 ki lambai: ffprobe ho to usse, warna lafzon se andaza */
async function durationOf(file, text, dir) {
  if (F.available()) {
    const p = await F.probe(path.basename(file), dir);
    if (p.dur > 0) return p.dur;
  }
  return Math.max(1.2, String(text).split(/\s+/).length * 0.42);
}

/** Lines ko tarteeb se takes mein baanto (har take TAKE_CHARS tak) */
function takesOf(lines) {
  const takes = [];
  let cur = [];
  let n = 0;
  for (const l of lines) {
    const len = textOf(l).length + 34; // + mood tag
    if (cur.length && n + len > TAKE_CHARS) {
      takes.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(l);
    n += len;
  }
  if (cur.length) takes.push(cur);
  return takes;
}

/** Har line ka waqt kaatne ke qabil hai? Har ek ka shuru / aakhir ginti ho (NaN nahi), line kam az kam 0.2 s, shuru aage barhte hon */
const goodTimes = (segs) =>
  Array.isArray(segs) && segs.length > 0 && segs.every((s, i) => Boolean(s) && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start >= 0.2 && (!i || s.start >= segs[i - 1].start));

/**
 * Ek take ki mp3 ko lines mein kaato. Waqt theek na ho (koi line ghayab, NaN, ulta) to false (phir yeh lines alag alag
 * banti hain). done: jo lines kat chuki (har kat'ti line yahan judti hai, aur jo pehle se is mein hon woh dobara nahi
 * kat'tin) — ffmpeg beech mein toote to bhi pata rehta hai kaun si lines ki file ban chuki (makeVoice ek dafa baqi kaat
 * dobara karta hai; paid take poori zaya nahi hoti).
 */
async function splitTake(file, group, segments, dir, done = new Set()) {
  if (!goodTimes(segments)) return false; // NaN bhi yahin rukta hai: warna ffmpeg ko "-ss NaN" jata aur poora qadam girta
  const total = (await F.probe(file, dir)).dur;
  if (!(total > 0)) return false;
  for (const [i, l] of group.entries()) {
    if (done.has(l.id)) continue;
    // agli line jahan shuru hoti hai wahin tak: beech ki khamoshi kisi line mein rehti hai, kuch kat'ta nahi
    const start = i === 0 ? 0 : segments[i].start;
    const end = i === group.length - 1 ? total : segments[i + 1].start;
    await F.run(['-i', file, '-ss', start.toFixed(3), '-to', end.toFixed(3), '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', `${l.id}.mp3`], dir);
    done.add(l.id);
  }
  return true;
}

/* ------------------------------------------------ paragraph tareeqa: take ko khamoshi par kaatna
 * (lib/voice.js "paragraph tareeqa"). Ek paragraph ki lines ek hi input mein boli jati hain, is liye un ke beech ka waqt
 * harfon ke waqt (alignment) se aata hai — aur kaat hamesha asli khamoshi par lagti hai, lafz ke beech nahi. */
const SIL_NOISE = -35; // dB: is se dheema = khamoshi
const SIL_MIN = 0.07; // itni der ki khamoshi ginte hain (seconds)
const SIL_REACH = 0.3; // hisaab wali jagah se itni door tak khamoshi dhoondte hain
const LEAD = 0.06; // agli line apni pehli awaaz se itna pehle shuru hoti hai (pehla harf na kate)

/**
 * ffmpeg silencedetect ki likhai se khamoshiyan: [{ start, end }]. Bohat chhota number "2.3e-05" ki shakal mein bhi aata hai
 * (purana ffmpeg), shuru ka waqt zara sa manfi bhi ho sakta hai, aur file ke aakhir tak chalti khamoshi ka end nahi likha jata.
 */
function parseSilences(text) {
  const out = [];
  let open = null;
  for (const m of String(text).matchAll(/silence_(start|end): (-?[\d.]+(?:[eE][-+]?\d+)?)/g)) {
    const t = Math.max(0, Number(m[2]));
    if (!Number.isFinite(t)) continue;
    if (m[1] === 'start') open = t;
    else if (open !== null) {
      if (t > open) out.push({ start: open, end: t });
      open = null;
    }
  }
  if (open !== null) out.push({ start: open, end: Infinity }); // file ke aakhir tak khamoshi
  return out;
}

/**
 * Awaaz ki file mein khamoshiyan (ffmpeg silencedetect). Wapas: { ok, list: [{ start, end }], why }.
 * ok:false = naap hua hi nahi (ffmpeg nahi, chala nahi, ghalti ke saath band hua, ya `wait` ms mein poora nahi hua) — tab list
 * khaali hoti hai: adhoora naap poora naap nahi gina jata. ok:true aur khaali list = naap hua, koi khamoshi mili hi nahi.
 */
function scanSilences(file, dir, { noise = SIL_NOISE, min = SIL_MIN, wait = 60e3 } = {}) {
  const failed = (why) => ({ ok: false, list: [], why });
  if (!F.available()) return Promise.resolve(failed('ffmpeg nahi hai'));
  return new Promise((resolve) => {
    let p;
    try {
      p = spawn(F.FFMPEG, ['-hide_banner', '-nostdin', '-i', file, '-af', `silencedetect=noise=${noise}dB:d=${min}`, '-f', 'null', '-'], { cwd: dir, windowsHide: true });
    } catch (e) {
      return resolve(failed(`ffmpeg nahi chala: ${e.message}`));
    }
    let err = '';
    let settled = false;
    let timer = null;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    // atak jaye to awaaz ka qadam na ruke: foran "naap nahi hua" (close ka intezar nahi), aur process band
    timer = setTimeout(() => {
      finish(failed(`${Math.round(wait / 1000)} s mein poora nahi hua`));
      try {
        p.kill('SIGKILL');
        if (p.unref) p.unref();
      } catch {
        /* pehle hi band */
      }
    }, wait);
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => finish(failed(`ffmpeg nahi chala: ${e.message}`)));
    p.on('close', (code) => finish(code === 0 ? { ok: true, list: parseSilences(err), why: '' } : failed(`ffmpeg ghalti ke saath band hua (${code})`)));
  });
}

/** Sirf fehrist: [{ start, end }]; naap na ho sake to [] */
const silences = (file, dir, opt) => scanSilences(file, dir, opt).then((r) => r.list);

/**
 * Har line ka shuru us khamoshi par le jao jo pichhli line ke aakhir aur is line ke shuru ke beech (ya SIL_REACH ke andar) hai:
 * kaat khamoshi ke aakhir se LEAD pehle lagti hai, yani wakfa pichhli line mein rehta hai (jaisa pehle se hota hai).
 * Khamoshi na mile to hisaab wali jagah par hi (tight: lines jur kar boli gayin). Pehli line hamesha 0 se shuru hoti hai.
 * reach: hisaab wali jagah se kitni door tak dhoondna hai — waqt andaze se ho (harfon ka waqt na mila) to zyada.
 * Wapas: { segments (nayi), cuts: [{ line (number), window: [a, b], sil: {start,end}|null, cut, tight }] }
 */
function snapCuts(segments, sil, total, reach = SIL_REACH) {
  const out = segments.map((s) => ({ ...s }));
  const cuts = [];
  const end = (s) => (Number.isFinite(s.end) ? s.end : total);
  for (let i = 1; i < out.length; i++) {
    const a = Math.min(segments[i - 1].end, segments[i].start);
    const b = Math.max(segments[i - 1].end, segments[i].start);
    let best = null;
    let score = -Infinity;
    for (const s of sil) {
      const e = end(s);
      const overlap = Math.min(e, b) - Math.max(s.start, a); // >= 0: khamoshi hisaab wali jagah par hai
      const dist = overlap >= 0 ? 0 : -overlap; // warna kitni door
      if (dist > reach) continue;
      // jagah par wali pehle (un mein lambi); warna lambi aur qareeb wali — jumle ka wakfa "،" ke wakfe se lamba hota hai
      const sc = (overlap >= 0 ? 10 : 0) + Math.min(e - s.start, 2) - dist * (SIL_REACH / reach);
      if (sc > score) {
        best = s;
        score = sc;
      }
    }
    let cut = best ? Math.max((best.start + end(best)) / 2, end(best) - LEAD) : (a + b) / 2;
    const lo = out[i - 1].start + 0.2; // pichhli line kam az kam 0.2 s rahe
    const hi = (i + 1 < out.length ? segments[i + 1].start : total) - 0.2; // aur yeh line bhi
    let tight = !best;
    if (!(cut >= lo && cut <= hi)) {
      cut = Math.min(Math.max(segments[i].start, lo), hi);
      tight = true;
    }
    out[i].start = cut;
    if (out[i].end - cut < 0.2) out[i].end = cut + 0.201; // 0.2 nahi: (cut + 0.2) - cut ginti mein 0.1999… ban jata hai aur waqt radd ho jata
    cuts.push({ line: i, window: [a, b], sil: best ? { start: best.start, end: end(best) } : null, cut, tight });
  }
  return { segments: out, cuts };
}

/**
 * Koi waqt na ho: poori take ko lines mein un ke harfon ke hisaab se baanto. Do teen harf ki line ko bhi kam az kam `min`
 * second milte hain (warna 0.2 s se chhoti line par poora waqt radd ho jata); us ka hissa baqi lines se harfon ke hisaab se
 * nikalta hai. Take hi itni chhoti ho ke har line ko `min` na mile to barabar hisse.
 */
function evenSplit(total, texts, min = 0.25) {
  const lens = texts.map((t) => cpLen(t) || 1);
  const n = lens.length;
  const small = new Array(n).fill(false); // jin lines ko `min` hi mila
  let d = lens.map(() => total / n);
  if (total >= min * n) {
    for (;;) {
      const free = total - min * small.filter(Boolean).length;
      const sum = lens.reduce((a, len, i) => a + (small[i] ? 0 : len), 0);
      const share = (i) => (free * lens[i]) / sum;
      const next = lens.findIndex((_, i) => !small[i] && share(i) < min);
      if (next < 0) {
        d = lens.map((_, i) => (small[i] ? min : share(i)));
        break;
      }
      small[next] = true;
    }
  }
  let t = 0;
  return d.map((x) => {
    const s = { start: t, end: t + x };
    t += x;
    return s;
  });
}

/**
 * Paragraph wali take ke liye har line ka shuru/aakhir, khamoshi par bitha kar. Yeh kabhi dobara record nahi karwata:
 * harfon ka waqt na mila ho to take harfon ke hisaab se bant'ti hai (KHABARDAR), aur khamoshi par bithane ke baad waqt kharab
 * nikle to bithaye baghair wala waqt rehta hai. null sirf tab jab awaaz ki file hi na parhi jaye (ya take itni chhoti ho ke
 * har line ko 0.2 s bhi na mile). Wapas: { segments, cuts, total, by } | null. scan: test ke liye badla ja sakta hai.
 */
async function paraCuts(file, group, r, dir, scan = scanSilences) {
  const total = (await F.probe(file, dir)).dur;
  if (!(total > 0)) return null;
  const name = `take ${group[0].id}–${group[group.length - 1].id}`;
  let segs = r.segments;
  let by = r.by || 'alignment';
  if (!goodTimes(segs)) {
    segs = evenSplit(total, group.map(textOf));
    by = 'even';
    log(`voice: KHABARDAR ${name} ka waqt nahi mila — lines harfon ke hisaab se kaati gayi hain, dobara record nahi kiya`);
  }
  if (!goodTimes(segs)) return null;
  // harfon ka waqt ho to khamoshi paas hi hoti hai; andaze wale waqt ke liye door tak dekho (jumle ka wakfa dhoondo)
  const found = await scan(file, dir);
  if (!found.ok) log(`voice: ${name}: khamoshi ka naap nahi hua (${found.why}) — kaat hisaab wali jagah par`);
  const { segments, cuts } = snapCuts(segs, found.list, total, by === 'alignment' ? SIL_REACH : 1.2);
  if (!goodTimes(segments)) {
    log(`voice: KHABARDAR ${name}: khamoshi par bithane ke baad waqt theek nahi raha — hisaab wali jagah par kaata, dobara record nahi kiya`);
    return { segments: segs, cuts: [], total, by };
  }
  const tight = cuts.filter((c) => c.tight).map((c) => group[c.line].id);
  if (tight.length) log(`voice: ${tight.join(', ')} se pehle khamoshi nahi mili — hisaab wali jagah par kaata (sun kar dekhein)`);
  return { segments, cuts, total, by };
}

/**
 * Paragraph tareeqa: woh lines jin ke foran baad agli line usi saans (usi input) mein boli gayi. In ki files jor kar
 * bajane se awaaz wahi behti hui banti hai — is liye render ko in ke baad apna wakfa nahi daalna chahiye (audio.lines[].flow).
 */
const flowIds = (group, paras) => (paras || []).flatMap((idx) => idx.slice(0, -1).map((k) => group[k].id));

/* ------------------------------------------------ purana tareeqa (har line ka apna input): der se lagi kaat
 * Asli test (2026-12-14, eleven_v4): model ke diye shuru (voice_segments) 4.376 / 8.885 / 11.694 s the, aur wahan ke asli
 * wakfe 4.064–4.603, 8.404–8.923, 11.197–11.682. Teesri kaat agli line ki awaaz shuru hone ke 12 ms BAAD lagi: pichhli line
 * ki file ke aakhir mein agle lafz ka tukra aa gaya aur agli line ka shuru kat gaya. */
const PAUSE_MIN = 0.15; // itna lamba ho to jumlon ke beech ka wakfa hai (lafz ke andar ka band 0.05–0.12 s ka hota hai)
const LATE_MAX = 0.05; // kaat wakfe ke aakhir se itni der BAAD tak ho to wapas wakfe mein aati hai (asli test mein 12 ms thi)
const BURST_MAX = 0.12; // wakfe ke baad ki awaaz kaat se itni der ke andar phir khamosh ho jaye to woh agli line ka shuru nahi

/**
 * Jo kaat apne wakfe ke aakhir se LEAD (60 ms) ke andar ho — ya us ke baad, agli line ki awaaz mein (LATE_MAX tak) — use
 * wakfe ke aakhir se LEAD pehle le jao. Kaat sirf PEECHE jati hai.
 * Jo kaat wakfe ke andar mehfooz jagah par hai woh nahi hilti: model ka diya hua shuru wahan theek hai. Us ke baad ka wakfa
 * agli line ki file ke shuru mein rehta hai, aur render (render.js tidyVoice, 2026-12-14 se) har line ki file ke dono siron
 * ki khamoshi kaat kar shuru mein 0.05 s aur aakhir mein 0.08 s hi chhorta hai — is liye saaf wakfe ke andar kaat kahan
 * lagi, is se video ki awaaz nahi badalti. Badalti tab hai jab kaat awaaz ke andar lage: yehi yahan theek hota hai.
 * Do surton mein kaat nahi hilti, taake pichhli line ka aakhri harf agli line mein na chala jaye:
 *   - wakfa LATE_MAX se zyada pehle khatam hua ho (woh line ke andar ka wakfa ho sakta hai: "،" ke baad ka, ya lambi bandish);
 *   - wakfe ke baad ki awaaz foran phir khamosh ho jaye (kaat ke BURST_MAX ke andar koi aur khamoshi shuru ho): lambi bandish
 *     ke baad harf ka chhota sa chhootna aisa hi dikhta hai, agli line ka shuru nahi.
 * sil = sab khamoshiyan (naap wali poori fehrist). Wapas: { segments (nayi), moved, max (seconds) }
 */
function lineCuts(segments, sil, total) {
  const out = segments.map((s) => ({ ...s }));
  const pauses = sil.filter((s) => (Number.isFinite(s.end) ? s.end : total) - s.start >= PAUSE_MIN);
  let moved = 0;
  let max = 0;
  for (let i = 1; i < out.length; i++) {
    const at = segments[i].start;
    // sirf woh wakfe jo is kaat se pehle shuru hue: agli line ke andar ka wakfa kaat ko aage nahi khenchta
    const { cuts } = snapCuts([{ start: out[i - 1].start, end: at }, { start: at, end: segments[i].end }], pauses.filter((s) => s.start <= at), total, LATE_MAX);
    const c = cuts[0];
    if (!c.sil || c.tight || at - c.cut < 0.001) continue;
    if (sil.some((s) => s.start > c.sil.end && s.start <= at + BURST_MAX)) continue;
    out[i].start = c.cut;
    moved++;
    max = Math.max(max, at - c.cut);
  }
  return { segments: out, moved, max };
}

/**
 * Purane tareeqe ki take ke liye kaat (lineCuts) + har take ki ek log line. Kuch bhi na ho sake (ffmpeg, naap, file) to wahi
 * segments wapas aate hain: kaat pehle jaisi. Yeh kabhi dobara record nahi karwata. scan: test ke liye badla ja sakta hai.
 */
async function lineModeCuts(file, group, segments, dir, scan = scanSilences) {
  if (!goodTimes(segments)) return segments; // splitTake inkaar karega (ghayab line, NaN, ulta waqt): pehle jaisa rasta
  const name = `take ${group[0].id}–${group[group.length - 1].id}`;
  const same = (why) => {
    log(`voice: ${name}: ${why} — kaat pehle jaisi (model ke diye waqt par)`);
    return segments;
  };
  try {
    const found = await scan(file, dir);
    if (!found.ok) return same(`khamoshi ka naap nahi hua (${found.why})`);
    if (!found.list.length) return same('naap hua magar koi khamoshi nahi mili');
    const total = (await F.probe(file, dir)).dur;
    if (!(total > 0)) return same('take ki lambai nahi parhi gayi');
    const { segments: out, moved, max } = lineCuts(segments, found.list, total);
    if (!goodTimes(out)) return same('nayi kaat theek nahi nikli');
    log(`voice: ${name}: ${segments.length - 1} mein se ${moved} kaat pichhle wakfe mein le jayi gayin${moved ? `, sab se bari ${Math.round(max * 1000)} ms` : ''}`);
    return out;
  } catch (e) {
    return same(`khamoshi ka naap nahi hua (${e.message})`);
  }
}

/**
 * Awaaz ki nayi lines ki files storage mein. ghstore.put andar se connection / 5xx par khud 3 dafa koshish karta hai aur
 * GitHub ki raftaar ki hadd ka intezar karta hai; yeh us ke upar lambi rukawat (minute bhar) ke liye hai: har file 3
 * koshishen, beech mein 5 s aur 20 s. Token / ijazat ki ghalti (UserError) har dafa wahi jawab deti hai: us par dobara nahi.
 * budget: ek awaaz ke qadam ke SAARE uploads mil kar itni der (har take ke baad us ki lines foran upload hoti hain; sirf
 * upload ka waqt ginta hai, ElevenLabs ka nahi) — ek atki hui file run ko GitHub ki 150 minute wali hadd tak na le jaye.
 * Yeh hadd chalti koshish par bhi lagti hai (withinBudget): ghstore ek waqt mein ek hi file bhejta hai, to ek latki hui
 * file ke peeche baqi files ki koshishen qataar mein khari rehti hain — waqt khatam hote hi un sab ka intezar khatam, jo
 * rakha gaya woh record par jata hai, aur nayi take shuru nahi hoti (us ki file rakhi hi na ja sakti). Upar se job ki had
 * (core.jobDeadline). tools/check.js yeh waqt chhota karta hai.
 */
const UPLOAD = { tries: 3, pause: [5e3, 20e3], budget: 40 * 60e3 };
/**
 * Record par likhai (keep) ki koshishen: pehli nakami ke baad itna ruk kar dobara (kul ~3.5 minute: Upstash minute bhar
 * band rahe to bhi). Record hi woh jagah hai jahan paid awaaz bachti hai, is liye pehli nakami par wahi fehrist storage
 * mein bhi rakhi jati hai (partial.json — agli dafa makeVoice wahan se bhi parhta hai). Har take ke baad wali likhai
 * sirf ek koshish karti hai (phir bhi nakami par fehrist storage mein); aakhri likhai poori koshishen. Kabhi job ki had
 * (core.jobDeadline) ke 8 minute baad tak nahi — GitHub 10 minute baad run kaat deta hai. tools/check.js chhota karta hai.
 * (Money review 2026-12-15, finding 6: pehle do koshishen 5 s ke farq se, phir record par kuch nahi — rakhi hui lines
 * agli dafa phir paid.)
 */
const SAVE = { pause: [5e3, 20e3, 60e3, 120e3] };
/** Job ki had (core.jobDeadline) se itna pehle nayi take shuru nahi hoti: ek take (ElevenLabs), us ka upload aur record ki likhai */
const TAKE_ROOM = 6 * 60e3;
/** Take ffmpeg se kaati jaye? null = khud (ffmpeg ho aur MOCK na ho). tools/check.js nakli ffmpeg ke saath true karta hai */
const SPLIT = { on: null };

/** p ka intezar zyada se zyada `until` tak; us ke baad ghalti (budget: true) — koshish khud peeche chalti rahe to bhi */
function withinBudget(p, until) {
  let timer;
  const over = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`upload ka waqt (${Math.round(UPLOAD.budget / 60e3)} min) khatam`), { budget: true })), Math.max(0, until - Date.now()));
  });
  return Promise.race([p, over]).finally(() => clearTimeout(timer));
}

async function upload(name, buf, until, id) {
  let last = null;
  for (let i = 0; i < UPLOAD.tries && Date.now() <= until; i++) {
    try {
      return await withinBudget(Files.putFile(name, buf, 'audio/mpeg', { version: true }), until);
    } catch (e) {
      last = e;
      if (e.user || e.budget || i + 1 >= UPLOAD.tries) break;
      const wait = UPLOAD.pause[Math.min(i, UPLOAD.pause.length - 1)] || 0;
      log(`voice: ${id} ki file ${i + 1}. koshish mein nahi rakhi gayi (${e.message}) — ${Math.round(wait / 1000)} s baad dobara`);
      await sleep(wait);
    }
  }
  throw last || new Error(`upload ka waqt (${Math.round(UPLOAD.budget / 60e3)} min) khatam`);
}

/**
 * Is dafa kin lines ki takes banti hain. kept = adhoore record ki rakhi hui lines (lib/voice.js reusableLines): woh kisi
 * take mein nahi jatin. Take sirf lagatar lines ki: beech mein rakhi hui line aaye to take wahin tootti hai (pichhla /
 * agla jumla sahi rahe). Kuch rakha hua na ho to yeh poori script ki ek hi qataar hai — takes bilkul pehle jaisi
 * (takesOf(lines)). split = ffmpeg hai (take kaati ja sakti hai); warna har line apni request.
 */
function takesFor(lines, kept = new Map(), split = true) {
  const runs = [];
  lines.forEach((l, i) => {
    if (kept.has(l.id)) return;
    if (i > 0 && !kept.has(lines[i - 1].id)) runs[runs.length - 1].push(l);
    else runs.push([l]);
  });
  return split ? runs.flatMap((r) => takesOf(r)) : runs.flat().map((l) => [l]);
}

/* ------------------------------------------------ record na likha ja sake to: awaaz ki fehrist storage mein */

const PARTIAL_FILE = (id) => `videos/${id}/audio/partial.json`;

/** Awaaz ki fehrist (rakhi hui lines ke links) storage mein, hamesha partial: true — agli dafa line dar line kaam aati hai */
async function writePartialFile(id, audio) {
  await Files.putFile(PARTIAL_FILE(id), Buffer.from(JSON.stringify({ ...audio, partial: true }), 'utf8'), 'application/json');
  log(`voice: awaaz ki fehrist (${audio.lines.length} lines) storage mein rakhi gayi (${PARTIAL_FILE(id)}) — agli dafa yahin se`);
}

/**
 * Record par likhai pichhli dafa nakaam hui ho (database band tha, SAVE ki sab koshishen gayin) to paid lines ki fehrist
 * storage mein hoti hai (partial.json). Woh tabhi istemal hoti hai jab record par poori awaaz nahi (koi awaaz nahi, ya
 * adhoori), fehrist record wali awaaz se nayi ho (made_at) aur us ki zyada lines kaam aayen (reusableLines: wahi lafz,
 * narrator, maanga hua model, link mojood). Parhne mein ghalti = sirf record (pehle jaisa). Wapas: { video, fromFile }.
 */
async function withSavedList(video, settings) {
  const rec = video.audio;
  if (rec && rec.partial !== true) return { video, fromFile: false };
  let file = null;
  try {
    const url = await Files.findFile(PARTIAL_FILE(video.id));
    if (url) file = JSON.parse((await Files.readBytes(url)).toString('utf8'));
  } catch (e) {
    log(`voice: storage wali awaaz ki fehrist nahi parhi gayi (${e.message}) — sirf record`);
    return { video, fromFile: false };
  }
  if (!file || file.partial !== true || !Array.isArray(file.lines)) return { video, fromFile: false };
  const newer = !rec || (Date.parse(file.made_at || '') || 0) > (Date.parse(rec.made_at || '') || 0);
  const alt = { ...video, audio: file };
  const n = reusableLines(alt, settings).size;
  if (!newer || n <= reusableLines(video, settings).size) return { video, fromFile: false };
  log(`voice: record par ${rec ? 'purani adhoori' : 'koi'} awaaz nahi thi — storage wali fehrist (${PARTIAL_FILE(video.id)}) se ${n} lines pehle se bani hain`);
  return { video: alt, fromFile: true };
}

/** Meter ki deri (guards.METER_LATE; MOCK mein 0) — yahan der se parha jata hai (guards is file ke baad banta hai) */
const lateMs = () => require('../lib/guards').METER_LATE.ms;

/**
 * onLine(n, t): har take ke baad (dashboard ka "n/t lines"; dashboard ka "Stop" opts.beforeTake mein). keep(audio):
 * awaaz record par likhta hai (run.js) — adhoori (audio.partial) bhi, aur poori bhi, wapas jane se pehle.
 * Har take ke foran baad us ki lines storage mein aur record par (adhoori awaaz): run beech mein kate (GitHub ki 150
 * minute wali had, cancel, runner gum) to zyada se zyada ek take zaya hoti hai. Pehle sab takes ke baad hi kuch rakha
 * jata tha — kaat par poori paid awaaz gum (money review 2026-12-15, finding 2). Job ki had (core.jobDeadline) se
 * TAKE_ROOM pehle nayi take shuru nahi hoti.
 * Takes ke paise lagne ke baad kuch toote — agli take ki request, take ki kaat (ffmpeg: kati hui lines rehti hain, baqi
 * kaat ek dafa dobara — finding 7), beforeTake (dashboard ka "Stop"), ya kisi file ka upload teen koshishon ke baad bhi — to
 * jo lines ban kar storage mein rakhi ja chuki hain woh pehle record par jati hain (audio.partial), phir ghalti upar jati
 * hai. Robot ka server har run ke baad mit jata hai: record (ya woh na likha ja sake to storage ki fehrist,
 * partial.json) hi jagah hai jahan paid awaaz bachti hai. Agli dafa (Retry, ya roz ka run wahi video dobara) sirf baqi
 * lines record hoti hain (lib/voice.js reusableLines: wahi lafz, wahi awaaz, wahi maanga hua model = dobara kabhi paise nahi).
 * Har awaaz par: want_model (jo model maanga gaya — finding 1), sent (is awaaz par ElevenLabs ko gaye characters; adhoori
 * awaaz ki pichhli dafa ke bhi, jab tak woh meter ki deri ke andar hon) aur made_at (meter ki deri ka hisaab, guards.lateVoice).
 * opts.beforeTake(): HAR take se pehle (pehli bhi, aur akeli Short ki ekli take bhi) — run.js yahan dashboard ka "Stop"
 * dekhta hai aur ghalti phenk kar takes rokta hai: "Stop" pehli take se pehle dabe to kuch record nahi hota (doosri
 * jaanch 2026-12-15, F4; pehle sirf take ke baad dekha jata tha, is liye pehli take ke paise phir bhi lagte).
 * opts.redo: dashboard ka "Redo voice" — poori awaaz tabhi rakhi jati hai jab usi model ki ho jo ab chuna hua hai
 * (lib/voice.js storedLines), warna chune hue model se dobara.
 * Kisi take ki koi line storage mein na rakhi ja sake (upload teen koshishon ke baad bhi nakaam, token ki ijazat) to agli
 * take shuru nahi hoti (doosri jaanch, F1): pehle sirf "lost" likha jata aur takes chalti rehtin — 401 / 403 foran aata
 * hai, upload ka waqt khatam nahi hota, aur har agli take ke paise lagte jin ki file bhi shayad na rakhi ja sakti.
 */
async function makeVoice(video, settings, onLine, keep, { redo = false, beforeTake = null } = {}) {
  const voiceId = settings.voice.voice_id;
  if (!voiceId && !MOCK) throw new UserError('Narrator ki awaaz chuni nahi. Settings → Voice mein ek awaaz chunein.', 428);
  const lines = video.script.lines;
  const want = TTS_MODELS.includes(settings.voice.model) ? settings.voice.model : TTS_MODELS[0];
  // Paragraph tareeqa BAND hai aur band hi rehna hai (owner, 2026-12-14: dono recordings ek jaisi lagin). Sirf asli `true`
  // ise chalata hai: "false", "0", 1 ya koi aur cheez settings mein aa jaye to bhi band.
  const para = settings.voice.paragraphs === true;

  // Pehle wali awaaz tabhi dobara istemal hoti hai jab wahi awaaz, wahi model, wahi tareeqa aur wahi lafz hon.
  // Usool lib/voice.js audioReusable mein hai (ek hi jagah): awaaz ka hisaab (guards.js needVoiceBudget) bhi wohi
  // parhta hai, taake "kuch nahi lagega" aur "dobara record" kabhi ek doosre se alag na hon.
  if (audioReusable(video, settings, { redo })) {
    log('voice: pehle wali awaaz theek hai, dobara nahi banayi');
    return video.audio;
  }
  // Record par adhoori awaaz pichhli dafa likhi na ja saki ho (database band tha): storage wali fehrist bhi dekho
  const found = await withSavedList(video, settings);
  video = found.video;
  const prev = video.audio;
  // Adhoora record (pichhli dafa kuch lines ki file nahi bani / rakhi na ja saki): rakhi hui lines dobara record nahi hotin
  const kept = reusableLines(video, settings);
  if (kept.size) log(`voice: ${kept.size} lines pehle se rakhi hain (wahi awaaz, model aur lafz) — sirf baqi ${lines.length - kept.size} lines record hongi`);
  // pichhli (adhoori) dafa ke bheje hue characters abhi meter ki deri ke andar hain: woh bhi is awaaz ke "sent" mein
  const prevSent = kept.size && Number(prev?.sent) > 0 && Date.now() - (Date.parse(prev.made_at || '') || 0) < lateMs() ? Number(prev.sent) : 0;

  return withTmp(async (dir) => {
    const canSplit = (SPLIT.on ?? !MOCK) && F.available();
    const takes = takesFor(lines, kept, canSplit);
    let model = kept.size ? prev.model || '' : ''; // pehla take jis model se bana (ya rakhi hui lines ka), poori video usi se
    let done = kept.size;
    const ready = new Set(); // jin lines ki file poori ban chuki (take kat chuki, ya line alag bani)
    const tried = new Set(); // jin lines ke upload ki koshish ho chuki (kamyab ya nakaam)
    const stored = new Map(); // id → audio ki line (storage mein rakhi gayi)
    let lost = ''; // pehli file jo rakhi na ja saki, aur kyun
    let upMs = 0; // uploads par kul kitna waqt laga (UPLOAD.budget isi par)
    let safeN = kept.size; // kitni lines record (ya storage ki fehrist) par mehfooz hain
    const how = { inputs: 0, alignment: 0, share: 0, even: 0 }; // paragraph tareeqe ka hisaab (log ke liye)
    const flow = new Set(); // paragraph tareeqa: yeh lines agli line ke saath ek hi saans mein boli gayin
    // Is run mein ElevenLabs ko kitne characters gaye (har request: lafz + lehje ka tag) — adhoori awaaz par bhi record par
    // jata hai (audio.sent, audio.made_at), taake meter ki deri ka hisaab (guards.lateVoice) adhoori awaaz ka kharcha bhi dekhe
    let sent = 0;
    const one = async (group, at) => {
      const r = await Voice.ttsLines({
        voiceId: voiceId || 'mock',
        lines: group.map((l) => ({ text: textOf(l), mood: l.mood, section: l.section })),
        model: model || want,
        strict: Boolean(model),
        settings: settings.voice,
        prev: textOf(lines[at - 1]),
        next: textOf(lines[at + group.length]),
        paragraphs: para,
      });
      model = r.model;
      how.inputs += r.inputs || group.length;
      sent += Number(r.sent) || sentOf(group); // MOCK ka jawab "sent" nahi deta: wahi ginti jo ElevenLabs ko jati (tag + lafz)
      return r;
    };
    /** Abhi tak ki awaaz (rakhi hui + is dafa storage mein gayi lines, script ki tarteeb se) */
    const audioOf = (partial) => {
      const out = lines.map((l) => stored.get(l.id) || kept.get(l.id)).filter(Boolean);
      const chars = out.reduce((n, a) => n + String(a.text || '').length, 0);
      const total = out.reduce((s, a) => s + (Number(a.dur) || 0), 0);
      // made_at: is dafa kuch bheja to abhi; warna pichhli adhoori awaaz ka waqt (us ki deri wahi rahe)
      const madeAt = sent > 0 || !prevSent ? new Date().toISOString() : prev.made_at;
      return { lines: out, total_dur: Math.round(total), chars, est_usd: estVoiceUsd(chars), voice_id: voiceId, voice_name: settings.voice.voice_name, model, want_model: want, ...(para ? { paragraphs: true } : {}), sent: prevSent + sent, made_at: madeAt, ...(partial ? { partial: true } : {}) };
    };
    // Jo lines ban chuki magar abhi storage mein nahi: 4 saath, har file UPLOAD ki koshishon ke saath. Ek na rakhi ja sake to baqi phir bhi jati hain.
    const uploadReady = async () => {
      const todo = lines.filter((l) => ready.has(l.id) && !tried.has(l.id));
      if (!todo.length) return;
      const t0 = Date.now();
      const until = Math.min(t0 + Math.max(0, UPLOAD.budget - upMs), jobDeadline() + 4 * 60e3); // had ke baad bhi 4 min: paid lines ki file
      await pool(todo, 4, async (l) => {
        tried.add(l.id);
        const text = textOf(l);
        try {
          const file = path.join(dir, `${l.id}.mp3`);
          const dur = await durationOf(file, text, dir);
          const url = await upload(`videos/${video.id}/audio/${l.id}.mp3`, await fsp.readFile(file), until, l.id);
          stored.set(l.id, { id: l.id, url, dur: Math.round(dur * 100) / 100, text, model, ...(flow.has(l.id) ? { flow: true } : {}) });
        } catch (e) {
          lost = lost || `${l.id}: ${e.message}`;
          log(`voice: KHABARDAR ${l.id} ki file storage mein nahi rakhi ja saki (${e.message})`);
        }
      });
      upMs += Date.now() - t0;
    };
    // Record par likhai (keep). quick: sirf ek koshish (har take ke baad); warna SAVE ki sab koshishen. Pehli nakami par wahi
    // fehrist storage mein bhi (partial.json). Record hi mit gaya ho (UserError 404: dashboard se Delete) to kahin nahi.
    // Wapas: 'record' | 'file' | '' (kahin nahi likhi gayi).
    const hardStop = jobDeadline() + 8 * 60e3;
    const save = async (a, what, { quick = false } = {}) => {
      if (!keep) return '';
      const pauses = quick ? [] : SAVE.pause;
      let filed = false;
      for (let i = 0; ; i++) {
        try {
          await keep(a);
          safeN = a.lines.length;
          return 'record';
        } catch (e) {
          const wait = pauses[i];
          log(`voice: KHABARDAR ${what} record par nahi likhi gayi (${e.message})${e.user || wait == null ? '' : ' — dobara'}`);
          if (e.user) {
            if (quick) throw e; // record hi mit gaya (dashboard se Delete): agli take ke paise nahi
            return '';
          }
          if (!filed) {
            filed = await writePartialFile(video.id, a).then(
              () => true,
              (x) => (log(`voice: KHABARDAR awaaz ki fehrist storage mein bhi nahi rakhi ja saki (${x.message})`), false),
            );
            if (filed) safeN = Math.max(safeN, a.lines.length);
          }
          if (wait == null || Date.now() + wait > hardStop) return filed ? 'file' : '';
          await sleep(wait);
        }
      }
    };
    let failed = null; // takes ke dauran ghalti: jo lines ban chuki hain woh phir bhi rakhi jati hain (neeche)
    let held = ''; // kisi take ki file storage mein nahi gayi: agli takes roki gayin (wajah)
    try {
      for (const [ti, group] of takes.entries()) {
        // Job ki had: GitHub run ko 150 minute par kaat deta hai — nayi take tabhi jab us ki file rakhne ka waqt ho
        if (Date.now() >= jobDeadline() - TAKE_ROOM) throw new Error(`job ka waqt khatam hone wala hai (GitHub run ko ${Math.round((JOB_LIMIT.ms + 10 * 60e3) / 60e3)} minute par kaat deta hai) — nayi take shuru nahi ki`);
        if (upMs >= UPLOAD.budget) throw new Error(`upload ka waqt (${Math.round(UPLOAD.budget / 60e3)} min) khatam — nayi take shuru nahi ki (us ki file rakhi na ja sakti)`);
        if (beforeTake) await beforeTake(); // dashboard ka "Stop" (run.js): pehli take se pehle bhi
        const at = lines.indexOf(group[0]);
        const r = await one(group, at);
        if (group.length === 1) {
          await fsp.writeFile(path.join(dir, `${group[0].id}.mp3`), r.buffer);
          ready.add(group[0].id);
        } else {
          const file = `take-${group[0].id}.mp3`;
          const name = `take ${group[0].id}–${group[group.length - 1].id}`;
          await fsp.writeFile(path.join(dir, file), r.buffer);
          // paragraph tareeqa: waqt harfon se + khamoshi par kaat; purana tareeqa: har line ka apna input, us ka apna waqt
          // (jo kaat agli line ki awaaz ke andar ya bilkul paas ho woh pichhle wakfe mein le jayi jati hai: lineCuts)
          const cut = para ? await paraCuts(file, group, r, dir) : null;
          if (cut) how[cut.by] = (how[cut.by] || 0) + 1;
          const segs = para ? cut?.segments || [null] : await lineModeCuts(file, group, r.segments, dir);
          const cutDone = new Set(); // is take ki jo lines kat chuki
          let split;
          try {
            split = await splitTake(file, group, segs, dir, cutDone);
          } catch (e) {
            // ffmpeg kaat ke beech toota: jo lines kat chuki woh rehti hain, baqi kaat ek dafa dobara (take dobara nahi banti)
            log(`voice: KHABARDAR ${name} ki kaat beech mein tooti (${e.message}) — ${cutDone.size} lines kat chuki, baqi ki kaat ek dafa dobara`);
            try {
              split = await splitTake(file, group, segs, dir, cutDone);
            } catch (e2) {
              for (const id of cutDone) ready.add(id); // kati hui lines rakhi jati hain (neeche upload); baqi agli dafa
              throw e2;
            }
          }
          if (!split) {
            if (para) log(`voice: KHABARDAR ${name} ki awaaz parhi nahi gayi — yeh lines alag alag dobara ban rahi hain (in ke characters do dafa lagenge)`);
            else log(`voice: ${name} ka waqt theek nahi mila, yeh lines alag alag bana rahe hain`);
            for (const [i, l] of group.entries()) {
              if (!cutDone.has(l.id)) await fsp.writeFile(path.join(dir, `${l.id}.mp3`), (await one([l], at + i)).buffer); // kati hui line dobara record nahi
              ready.add(l.id);
            }
          } else {
            for (const l of group) ready.add(l.id);
            if (para) for (const id of flowIds(group, r.paras)) flow.add(id);
          }
        }
        // Is take ki lines foran storage mein, aur (aakhri take na ho to) record par adhoori awaaz
        const had = stored.size;
        await uploadReady();
        // is take ki koi line storage mein nahi gayi: agli take nahi (us ke paise lagte aur us ki file bhi shayad na rakhi
        // ja sakti) — neeche jo rakha gaya woh record par, phir saaf wajah
        const unsaved = group.filter((l) => ready.has(l.id) && !stored.has(l.id)).map((l) => l.id);
        if (unsaved.length && ti < takes.length - 1) {
          held = `${unsaved.join(', ')} ki file storage mein nahi rakhi ja saki (${lost})`;
          log(`voice: KHABARDAR ${held} — agli take shuru nahi ki (us ke paise zaya na hon); baqi ${lines.length - done - group.length + unsaved.length} lines agli dafa`);
          break;
        }
        if (ti < takes.length - 1 && stored.size > had) await save(audioOf(true), 'adhoori awaaz (take ke baad)', { quick: true });
        done += group.length;
        if (onLine) await onLine(done, lines.length);
      }
    } catch (e) {
      failed = e;
      log(`voice: KHABARDAR awaaz beech mein ruk gayi (${e.message}) — jo ${ready.size} nayi lines ban chuki hain woh rakhi ja rahi hain`);
    }
    await uploadReady(); // take ke beech kuch toota (kaat, agli request, Stop) to bhi jo lines ban chuki woh storage mein
    const audio = audioOf(false);
    const missing = lines.length - audio.lines.length;
    if (failed || missing) {
      // pehle record par (jo rakha gaya), phir ghalti: agli dafa sirf baqi lines ke paise
      if (stored.size || found.fromFile) await save({ ...audio, partial: true }, 'adhoori awaaz');
      const safe = safeN;
      log(`voice: KHABARDAR awaaz poori nahi bani — ${safe} lines record par rakhi hain, agli dafa sirf baqi ${lines.length - safe} lines record hongi`);
      if (failed) throw failed;
      if (held) throw new Error(`Awaaz beech mein rok di gayi: ${held}, is liye agli take shuru nahi ki (us ke paise zaya na hon). ${safe ? `${safe} lines record par rakhi hain: "Retry" par sirf baqi ${lines.length - safe} lines ke characters lagenge.` : 'Koi line record par nahi likhi ja saki.'}`);
      throw new Error(`${missing} lines ki awaaz storage mein nahi rakhi ja saki (${lost}). ${safe ? `${safe} lines record par rakhi hain: "Retry" par sirf baqi ${lines.length - safe} lines ke characters lagenge.` : 'Koi line record par nahi likhi ja saki.'}`);
    }
    log(`voice: ${audio.lines.length} lines, ${audio.total_dur}s, ${audio.chars} chars, model ${model}, ${takes.length} takes${kept.size ? ` (${kept.size} lines pehle se rakhi thin)` : ''}${!MOCK && model !== want ? ` (chuna hua ${want} nahi chala)` : ''}`);
    if (para && canSplit) log(`voice: paragraph tareeqa — ${lines.length} lines ${how.inputs} inputs mein boli gayin; takes ka waqt: harfon se ${how.alignment}, andaze se ${how.share + how.even}`);
    // Poori awaaz bhi pehle yahin record par (partial ke baghair): run.js ki apni likhai (qadam "done" ke saath) database ke
    // jhatke mein toot jaye to agli dafa audioReusable isi ko muft chalata hai, poori script ke paise dobara nahi lagte.
    // Yeh likhai na ho sake to bhi awaaz wapas jati hai (aur fehrist storage mein): run.js wohi likhai ek dafa aur karta hai.
    await save(audio, 'poori awaaz');
    return audio;
  });
}

module.exports = { makeVoice, UPLOAD, SAVE, SPLIT, TAKE_ROOM, PARTIAL_FILE, takesOf, takesFor, splitTake, silences, scanSilences, parseSilences, snapCuts, evenSplit, paraCuts, goodTimes, flowIds, lineCuts, lineModeCuts };
