'use strict';
/**
 * quizclips.js — quiz ke har option ki apni chalti clip (malik 2026-12-22: "quiz ho chalta hua clips", "hn bnao").
 *
 * Quiz ("Which animal has three hearts? A shark, an octopus or a jellyfish?"): options ab likhai ke dabbe nahi, 2–3
 * chalti clips hain (render.js panels, captions.js quizPanels) — Short mein upar neeche, lambi video mein saath saath.
 * Yahan har option (jaanwar ka naam) ki ek clip chuni jati hai: wohi talash aur wohi aankh (Gemini vision) jo lines ki
 * clips ke liye hai (lib/clipfit.js pick). Ek bhi option ki clip na mile → us quiz ke liye null: woh purane look
 * (rangeen dabbe, captions.js quizCard) mein dikhta hai. Sirf woh quiz jin ke options jaanwar hain (number / TRUE /
 * FALSE nahi).
 *
 * Record: visuals.quizzes = { [lineId]: [{ name, id, url, w, h, dur, source, credit, page }] } (forScript). Purane
 * records (2026-12-22 ki ek Short): visuals.quiz = { line, clips } — clipsOf dono parhta hai.
 */
const { log } = require('./core');

const MAX_QUIZ = 10; // ek video mein itne quiz tak clips (lambi video: har cheez ka ek quiz)

/** Options jaanwar ke naam hain? (number, TRUE / FALSE nahi) */
const animalOptions = (quiz) =>
  Array.isArray(quiz?.options) && quiz.options.length >= 2 && quiz.options.length <= 3
  && quiz.options.every((o) => /^[A-Z][A-Z' -]{2,19}$/.test(String(o)) && !/^(TRUE|FALSE|YES|NO|MYTH|FACT)$/.test(String(o)));

/**
 * quiz.options → [{ name, id, url, w, h, dur, source, credit, page }] (options ki tarteeb mein), ya null.
 * io (tests): { stock, judge, llm, taken } — clipfit jaisa.
 */
async function optionClips(video, quiz, io = {}) {
  if (!animalOptions(quiz)) return null;
  const CF = require('./clipfit');
  const stock = CF.stockOf(io);
  if (!stock) return null;
  const llm = io.llm || require('./llm').llmJson;
  // khane chaure / khare dono ho sakte hain: seedhi (landscape) clips beech se kat kar dono mein theek rehti hain
  const o = { tall: false, taken: new Set(io.taken || []), videoId: video?.id || '', cache: new Map(), stock, judge: CF.judgeOf(io, llm), judged: new Map() };
  const out = [];
  for (const [i, name] of quiz.options.entries()) {
    const animal = String(name).toLowerCase();
    const row = { id: `quiz-${'ABC'[i]}`, text: `A ${animal}.`, scene: `A real ${animal}, clearly visible and filling a good part of the frame`, gist: animal, per: 2 };
    let clip = null;
    for (const q of [animal, `${animal} animal`, `wild ${animal}`]) {
      const [id] = await CF.pick([{ ...row, qs: [q] }], o);
      if (!id) continue;
      for (const p of o.cache.values()) {
        clip = (await p).find((c) => c.id === id) || null;
        if (clip) break;
      }
      if (clip) break;
    }
    if (!clip) {
      log(`quiz clips: "${name}" ki clip nahi mili — yeh quiz rangeen dabbon wale look mein dikhega`);
      return null;
    }
    out.push({ name: String(name), id: clip.id, url: clip.url, w: clip.w || 0, h: clip.h || 0, dur: Number(clip.dur) || 0, source: clip.provider || '', credit: clip.credit ? `${clip.provider} / ${clip.credit}` : clip.provider || '', page: clip.page || '', ...(clip.licence ? { licence: clip.licence, title: clip.title || '', author: clip.credit || '' } : {}) });
  }
  log(`quiz clips: ${out.map((c) => `${c.name} (${c.source || 'clip'})`).join(', ')}`);
  return out;
}

/**
 * Script ke har quiz (jaanwar options) ki clips visuals record par: visuals.quizzes. Ek clip do quiz mein nahi, aur woh
 * clips nahi jo lines par lag chuki hain. Kuch na mile to visuals waisa hi (video phir bhi banti hai).
 */
async function forScript(video, visuals, io = {}) {
  const lines = (video?.script?.lines || []).filter((l) => l.quiz && animalOptions(l.quiz)).slice(0, MAX_QUIZ);
  if (!lines.length) return visuals;
  const taken = new Set((visuals?.lines || []).flatMap((x) => (x.shots || []).map((s) => s.clip_id).filter(Boolean)));
  const quizzes = {};
  for (const l of lines) {
    const clips = await optionClips(video, l.quiz, { ...io, taken: [...taken] }).catch((e) => (log(`quiz clips: ${l.id} nahi chuni ja sakin —`, String(e.message).slice(0, 200)), null));
    if (!clips) continue;
    quizzes[l.id] = clips;
    for (const c of clips) taken.add(c.id);
  }
  if (lines.length > 1) log(`quiz clips: ${Object.keys(quizzes).length}/${lines.length} quiz ke khane ban sakte hain`);
  return Object.keys(quizzes).length ? { ...visuals, quizzes } : visuals;
}

/** Is line ke quiz ki clips (naya record: quizzes; purana: quiz) — options ki ginti na mile to null */
function clipsOf(video, line) {
  const v = video?.visuals;
  const clips = v?.quizzes?.[line.id] || (v?.quiz?.line === line.id ? v.quiz.clips : null);
  return line.quiz && Array.isArray(clips) && clips.length === line.quiz.options.length ? clips : null;
}

/** Render ki rows: sawal wali line ki clips ginti ke waqfe aur jawab ki line par bhi (teeno ek hi silsila) */
function onRows(rows) {
  rows.forEach((r, i) => {
    if (!r.quizAsk || !r.quizClips) return;
    for (const x of [rows[i + 1], rows[i + 2]]) if (x && (x.stamp?.quiz || x.reveal)) x.quizClips = r.quizClips;
  });
  return rows;
}

module.exports = { optionClips, animalOptions, forScript, clipsOf, onRows, MAX_QUIZ };
