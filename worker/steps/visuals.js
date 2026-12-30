'use strict';
/**
 * Step 5 — visuals: CLIPS ONLY (Hacky Tips; owner, 2026-12-20: "video mein saare clips honge, images nahi").
 * Every script line gets 1–2 moving clips. A still picture is never a shot of the video.
 *
 * For every line, in this order:
 *   1) a real clip, free licence (Pexels / Pixabay — lib/clips.js; never another creator's video). One Gemini question
 *      gives 3 search terms per line: the exact action, the same thing said more simply, the room / activity. Up to two
 *      clips of each term are tried. 4 frames of every clip go past the AI's eye (lib/scenes.js visionPrompt): no
 *      watermark, no brand as the subject, nothing unsafe, and it must show what the line says. A clip of the third
 *      (wide) term is judged loosely: the same room or activity is enough. A clip is used once inside a video. Across
 *      videos NEW clips go first (clipused:<id> = the video that used it); a clip another video already used gets its
 *      turn only when the term has no new clip left (owner 2026-12-23; settings.video.reuse_clips false = never).
 *   2) no clip passed: an AI clip (paid, fal.ai) — only with FAL_KEY and a monthly limit above $0 in Settings → Video
 *      (default $0 = off), and only up to the per-video cap. The AI picture it starts from is checked by the eye, and
 *      so is the clip. The picture itself is never shown.
 *   3) still nothing: the clip of a neighbouring line keeps running — the same part of the video first (the same
 *      hack), then up to NEAR lines away. It continues from where that line left it (url "#t=<second>", render -ss)
 *      as long as that is inside the part the eye saw; otherwise it starts again.
 *   4) nothing near either: the line stays empty (render shows the neighbour's scene). More than a third of the
 *      lines empty, or fewer than a third of the lines with a clip of their own → the step stops with a clear
 *      message; nothing is rendered (a video of two clips repeated would only look like a slideshow).
 *
 * The eye fails closed: when Gemini vision does not answer, the step stops (no clip goes into a video unseen).
 * Memory: AI pictures "scene:<hash>", AI clips "aiclip:<hash>" (never paid twice), a line's search terms on its
 * record. "Replace clip" puts a line's shots in `rejected`; the next run gives it another clip.
 * Record (Contract 2): visuals.lines[].shots are all { kind: 'video', … }; AI clips keep ai: true, source "fal.ai (…)"
 * and credit "AI clip" (the upload guide's "AI use" answer and the description note depend on these marks).
 */
const fs = require('fs');
const AI = require('../lib/aiimage');
const stock = require('../lib/stock');
const Clips = require('../lib/clips');
const Files = require('../lib/files');
const NeedClips = require('../lib/needclips');
const { db } = require('../lib/db');
const { llmJson } = require('../lib/llm');
const { planLine, styleOf, eraOf, promptOf, sanitize, queryOf, visionPrompt, readVerdicts, VISION_SYSTEM } = require('../lib/scenes');
const { UserError, fetchRetry, hash, log, pool, MOCK } = require('../lib/core');
const { keyOf: scriptKeyOf } = require('../lib/fx'); // the script's mark: changes after "Rewrite script"

const SCENE_V = 2; // the record's shape (visuals.v). 2 = clips only
const LONG_LINE = 9; // sec: a line longer than this gets a second clip
const AT_ONCE = 3; // candidates fetched at the same time
const ASK_N = 6; // pictures in one question to the eye
const NEAR = 3; // a line without a clip may take the clip of a line this far away (in another part of the video)
const MAX_MISSING = 1 / 3; // more empty lines than this: the step stops
const MIN_OWN = 1 / 3; // fewer lines than this with a clip of their own: the step stops (a video of two clips repeated is not a video)
const PER_TERM = 2; // clips tried for each search term of a line
const MIN_NEW = 2.5; // sec: a continued clip must have at least this much unseen footage left, else it starts again
const KEEP_DAYS = 400; // memory (db) of AI pictures / clips
const AI_SHOT = { source: 'Cloudflare FLUX', credit: 'AI image' }; // kept for old callers (thumbnails know AI pictures by it)

/* ------------------------------------------------------------------ small picture (for the eye) */

/** A small picture as base64 (to show the AI). null when it cannot be fetched. One link is fetched once. */
const thumbs = new Map();
function thumbData(url) {
  if (MOCK) return Promise.resolve(/^mock:/.test(String(url || '')) ? { mime: 'image/png', data: 'AA==' } : null);
  if (!url) return Promise.resolve(null);
  if (!thumbs.has(url)) {
    thumbs.set(url, (async () => {
      try {
        const res = await fetchRetry(url, { timeout: 20e3, headers: { 'user-agent': 'HackyTips/1.0 (YouTube channel; photo lookup)' } }, 'Thumb', 2);
        if (!res.ok) return null;
        const mime = String(res.headers.get('content-type') || 'image/jpeg').split(';')[0];
        if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > 500 && buf.length < 1.5e6 ? { mime, data: buf.toString('base64') } : null;
      } catch {
        return null;
      }
    })());
  }
  return thumbs.get(url);
}

const mimeOf = (buf) => (buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : buf.slice(0, 4).toString('latin1') === 'RIFF' ? 'image/webp' : 'image/jpeg');
/** A 512 px picture for the eye (as it is when sharp is missing) */
async function small(buf) {
  try {
    const out = await require('sharp')(buf).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
    return { mime: 'image/jpeg', data: out.toString('base64') };
  } catch {
    return { mime: mimeOf(buf), data: buf.toString('base64') };
  }
}
/** The file is always .jpg: JPEG with sharp, else as it came */
async function toJpeg(buf) {
  try {
    return await require('sharp')(buf).jpeg({ quality: 90 }).toBuffer();
  } catch {
    return buf;
  }
}
const MOCK_IMG = { mime: 'image/png', data: 'iVBORw0KGgo=' };
/** What the eye looks at: a clip's 4 frames in one picture (lib/clips.js frameSheet), or the AI picture itself */
async function imageOf(c, ctx) {
  if (c.clip) {
    if (!c.img) {
      const s = await ctx.sheet(c);
      if (s?.dur > 0) c.dur = Math.round(s.dur * 100) / 100;
      if (c.clip === 'ai' && s?.w) Object.assign(c, { w: s.w, h: s.h });
      c.img = { mime: s.mime, data: s.data };
    }
    return c.img;
  }
  if (c.buf) return small(c.buf);
  if (MOCK) return MOCK_IMG;
  return small(await Files.readBytes(c.url));
}

/* ------------------------------------------------------------------ the AI's eye (vision) */

const visionDown = (e) => new UserError(`Clips ki jaanch (Gemini vision) nahi chali — bina jaanch ke koi clip video mein nahi lagti. Jo clips mil chuki hain woh mehfooz hain; thori der baad Retry karein. (${String(e?.message || e).slice(0, 160)})`, 503);

/** One question to Gemini: items → the answer's data ({ verdicts }) */
async function geminiVision(items, llm = llmJson) {
  const parts = items.flatMap((x, n) => [{ text: `Picture ${n}:` }, { image: x.img }]);
  return (await llm({ kind: 'vision', system: VISION_SYSTEM, prompt: visionPrompt(items), parts, temperature: 0 })).data;
}

/**
 * The verdict on every candidate, in groups of ASK_N: c.verdict = { ok, why, people }.
 * The eye is down (an error with a status: key / quota / busy) or the answer stays incomplete (also when asked again)
 * → visionDown (the step stops). An error without a status (a broken or blocked answer): the group one by one; a
 * single picture whose answer is blocked → failed ("blocked").
 */
async function check(ctx, cands) {
  // lib/clipfit.js ne awaaz se pehle yahi clip isi line ke liye dekh li thi: wohi faisla (dobara Gemini nahi)
  const textOf = new Map((ctx.video?.script?.lines || []).map((l) => [l.id, l.text_roman || l.text_ur || '']));
  const fresh = [];
  for (const c of cands) {
    const v = c.clip === 'stock' && ctx.video?.id ? await db.get(judgedKey(ctx.video.id, c.id, textOf.get(c.line))).catch(() => null) : null;
    if (v && (v.ok || !c.loose)) {
      c.verdict = { ok: v.ok === true, why: v.why || '', people: v.people === true };
      if (v.dur > 0) c.dur = v.dur;
    } else fresh.push(c);
  }
  if (fresh.length < cands.length) {
    for (const c of cands) if (!fresh.includes(c)) tally(ctx, c);
    cands = fresh;
  }
  const imgs = await pool(cands, 4, (c) => imageOf(c, ctx).catch((e) => {
    log(`visuals ${c.line}: ${c.clip ? 'clip ke frame' : 'tasveer'} nahi nikli (${String(e.message || e).slice(0, 120)})`);
    return null;
  }));
  const todo = [];
  cands.forEach((c, k) => {
    if (imgs[k]) todo.push({ c, img: imgs[k] });
    else c.verdict = { ok: false, why: 'unseen', people: false }; // could not be looked at: not used (and not remembered)
  });
  for (let i = 0; i < todo.length; i += ASK_N) await askGroup(ctx, todo.slice(i, i + ASK_N), 0);
  for (const c of cands) tally(ctx, c);
}
async function askGroup(ctx, g, again) {
  const items = g.map(({ c, img }) => ({ img, clip: c.clip || '', scene: c.scene || '', gist: c.gist || '', q: c.q || '', loose: Boolean(c.loose), ...(c.must ? { must: c.must } : {}) }));
  let data;
  try {
    data = await ctx.vision(items);
  } catch (e) {
    if (e?.status || e?.user) throw visionDown(e);
    if (g.length > 1) {
      for (const one of g) await askGroup(ctx, [one], again);
      return;
    }
    g[0].c.verdict = { ok: false, why: 'blocked', people: false };
    return;
  }
  const v = readVerdicts(data, g.length);
  const left = [];
  g.forEach((x, k) => (v[k] ? (x.c.verdict = v[k]) : left.push(x)));
  if (!left.length) return;
  if (again) throw visionDown(new Error(`${left.length} clips ka jawab nahi aaya`));
  await askGroup(ctx, left, 1);
}
function tally(ctx, c) {
  const t = ctx.seen;
  t.n++;
  if (c.verdict?.ok) t.ok++;
  else t.why[c.verdict?.why || 'rad'] = (t.why[c.verdict?.why || 'rad'] || 0) + 1;
  if (c.verdict?.why === 'unseen') return;
  // AI picture / AI clip: the verdict is remembered with the file (a stock clip is judged against its line: not remembered)
  if (c.ck) db.set(c.ck, { ...c.rec, verdict: c.verdict }, KEEP_DAYS * 86400).catch(() => {});
}

/** Ek clip ka ek line ke liye aankh ka faisla — db mein is chaabi par (clipfit likhta hai, visuals parhta hai) */
const judgedKey = (videoId, clipId, text) => `vj:${hash(`${videoId}|${clipId}|${String(text || '').trim()}`)}`;

/* ------------------------------------------------------------------ files and memory */

/** Is the file still there? (laptop: disk; link: 404 = no; unknown = yes) */
async function stillThere(url) {
  if (Files.isLocalUrl(url)) return fs.existsSync(Files.localPathOf(url));
  if (/^file:/.test(url)) return fs.existsSync(url.slice(5).split('#')[0]);
  return (await Files.peekUrl(url)) !== 404;
}

/** The next file number of a line (videos/<id>/scenes/<line>-<n>.jpg|mp4) — never writes over an old file */
function nextNumber(ctx, lineId) {
  ctx.nums[lineId] = (ctx.nums[lineId] || 0) + 1;
  const save = { ...ctx.nums };
  ctx.numsLine = ctx.numsLine.then(() => db.set(`scenes-n:${ctx.video.id}`, save, KEEP_DAYS * 86400)).catch(() => {});
  return ctx.nums[lineId];
}

/**
 * One AI picture — only ever the first frame of an AI clip. Memory first (db), else Cloudflare (free). Returns a
 * candidate { ai, url, w, h, verdict?, buf? } or null (not made). Throws: the daily limit, keys / model (UserError).
 */
async function aiPicture(ctx, { line, scene, variant = '' }) {
  const prompt = promptOf(scene, ctx.style, variant);
  const ck = `scene:${hash(`${ctx.video.id}|${line}|${ctx.model}|${AI.SCENE.width}x${AI.SCENE.height}|${prompt}`)}`;
  const base = { ai: true, scene, prompt, ck, line, strict: variant === 'strict' };
  const hit = await db.get(ck).catch(() => null);
  if (hit?.url && !ctx.rejectedOf(line).has(hit.url) && (await stillThere(hit.url).catch(() => true))) {
    ctx.counts.reused++;
    return { ...base, rec: hit, url: hit.url, w: hit.w, h: hit.h, verdict: hit.verdict || null, reused: true };
  }
  const got = await ctx.draw({ prompt, width: AI.SCENE.width, height: AI.SCENE.height });
  if (!got?.buf) return null;
  const buf = await toJpeg(got.buf);
  const url = await ctx.put(`videos/${ctx.video.id}/scenes/${line}-${nextNumber(ctx, line)}.jpg`, buf, 'image/jpeg');
  const rec = { url, model: got.model, w: got.width, h: got.height, neurons: got.neurons || 0, at: new Date().toISOString(), verdict: null };
  await db.set(ck, rec, KEEP_DAYS * 86400).catch((e) => log(`visuals: AI tasveer ki yaad db mein nahi likhi gayi — ${e.message}`));
  ctx.counts.drawn++;
  ctx.counts.neurons += rec.neurons;
  return { ...base, rec, url, w: rec.w, h: rec.h, verdict: null, buf };
}

/**
 * The next real (stock) clip for a slot. t.q: which search term (its index); not given (the second clip of a long
 * line) → all of them in turn. One search's list is shared by the whole video (ctx.lists) — two lines never get the
 * same clip; a clip used in another video waits in ctx.older until the term has no new clip left.
 */
async function clipCand(ctx, slot, t) {
  const r = slot.r;
  const qs = r.q || [];
  const order = t.q === undefined ? qs.map((_, k) => k) : [Math.min(t.q, qs.length - 1)];
  const no = ctx.rejectedOf(r.id);
  for (const k of order) {
    const q = qs[k];
    if (!q) continue;
    ctx.lists[q] = ctx.lists[q] || Promise.resolve(ctx.stock.search(q, { tall: ctx.tall })).then((l) => [...(Array.isArray(l) ? l : [])], (e) => {
      log(`visuals: clip ki talash "${q}" nahi chali (${String(e.message || e).slice(0, 120)})`);
      return [];
    });
    const list = await ctx.lists[q];
    // Pixabay's clips of this term are used up: the same term once on Wikimedia Commons (lib/clips.js more), and its
    // clips join the list (owner 2026-12-23, the electric eel: every Pixabay clip failed the eye).
    const moreOf = async () => {
      ctx.moreAsked = ctx.moreAsked || new Set();
      if (!ctx.stock.more || ctx.moreAsked.has(q)) return false;
      ctx.moreAsked.add(q);
      list.push(...(await Promise.resolve(ctx.stock.more(q, { tall: ctx.tall })).then((l) => (Array.isArray(l) ? l : []), () => [])));
      return list.length > 0;
    };
    // Clips of this term that another video already used. New clips go first; when none is left these get their turn
    // (owner 2026-12-23: "aur ant pr video bnani ho tou wohi clip use ho sky ya long bni ho us mai" — before, such a
    // clip was thrown away and a second video on the same animal stopped for want of clips).
    const old = (ctx.older[q] = ctx.older[q] || []);
    while (list.length || (await moreOf())) {
      const c = list.shift();
      if (!c?.url || !c.id || ctx.taken.has(c.id) || no.has(c.url)) continue;
      // one db look per clip for the whole video (the same clip comes back under several search terms)
      ctx.used[c.id] = ctx.used[c.id] || Promise.resolve(ctx.stock.usedBy(c.id)).catch(() => null);
      const other = await ctx.used[c.id];
      if (ctx.taken.has(c.id)) continue; // another line took it during the look
      if (other && other !== ctx.video.id) {
        if (ctx.reuse) old.push({ ...c, shared: other });
        continue;
      }
      ctx.taken.add(c.id); // no await between the check above and this: two lines never get the same clip
      return { ...c, clip: 'stock', ai: false, scene: slot.p.scene, gist: r.gist || '', ...(r.must ? { must: r.must } : {}), q, loose: k === r.wide, line: r.id, verdict: null };
    }
    while (old.length) {
      const c = old.shift();
      if (ctx.taken.has(c.id) || no.has(c.url)) continue;
      ctx.taken.add(c.id);
      return { ...c, clip: 'stock', ai: false, scene: slot.p.scene, gist: r.gist || '', ...(r.must ? { must: r.must } : {}), q, loose: k === r.wide, line: r.id, verdict: null };
    }
  }
  return null;
}

/** The slot's next candidate (empty tries skipped) */
async function nextCand(ctx, slot) {
  while (slot.tries.length) {
    const c = await clipCand(ctx, slot, slot.tries.shift());
    if (c) return c;
  }
  return null;
}

/** A pool in which one job's error does not stop the others: the first serious error is thrown at the end */
async function poolSafe(items, fn) {
  let fatal = null;
  await pool(items, AT_ONCE, async (x) => {
    if (fatal) return;
    try {
      await fn(x);
    } catch (e) {
      fatal = fatal || e;
    }
  });
  if (fatal) throw fatal;
}

// a real clip: render "video" shot (no sound, filled, a gentle pan); dur = the clip's own length (render slows a short clip)
const clipShot = (c) => ({ kind: 'video', url: c.url, source: c.provider, credit: c.credit ? `${c.provider} / ${c.credit}` : c.provider, page: c.page || '', w: c.w || 0, h: c.h || 0, dur: c.dur || 0, poster: c.thumb || '', clip_id: c.id, query: c.q || '', ...(c.shared ? { shared: c.shared } : {}), ...(c.licence ? { licence: c.licence, title: c.title || '', author: c.credit || '' } : {}) }); // licence: a Commons clip (CC BY → its credit goes in the description, seotext.clipCredits) // shared: the other video this clip is also in
// an AI clip: the marks ai / source / credit tell the upload guide and the description that AI was used
const aiClipShot = (c) => ({ kind: 'video', url: c.url, ai: true, source: `fal.ai (${c.name || c.model || 'AI'})`, credit: 'AI clip', scene: c.scene, from: c.from || '', w: c.w || 0, h: c.h || 0, dur: c.dur || 0 });
const shotOf = (c) => (c.clip === 'ai' ? aiClipShot(c) : clipShot(c));

/**
 * The video's visuals. Returns the visuals record (Contract 2):
 *   { v, script_key, style, era, model, lines: [{ id, type, holy, sig, kind, url, poster, source, credit, page, shots,
 *     picked ('clip' | 'ai-clip' | 'near' | 'none'), near?, rejected, round, scene, place, subject, q, gist, wide }],
 *     missing, subjects: [], photo_credits: [], sources, counts, seen }
 * io (tests): stock ({ queries, search, usedBy, mark }), sheet (frames), vision, llm, draw, put, model,
 * anim ({ cap, month_usd, model, price, clip, reserve, refund }) — not given: the real ones (only with their key).
 */
async function pickVisuals(video, onLine, settings = { channel: {} }, io = {}) {
  const lines = video?.script?.lines || [];
  const era = eraOf(video);
  const style = styleOf(video);
  const prev = video?.visuals?.v === SCENE_V ? video.visuals : null;
  const prevBy = new Map((prev?.lines || []).map((l) => [l.id, l]));
  const dur = new Map((video?.audio?.lines || []).map((a) => [a.id, Number(a.dur) || 0]));
  const mock = () => require('../lib/mock');
  const tall = video?.kind === 'short'; // a standalone Short: tall clips first
  const ai = Clips.aiSettings(settings, tall);
  const realStock = MOCK
    ? require('../lib/mockclips').stock()
    : Clips.stockOn() ? { queries: (items, o) => Clips.queries(items, o, io.llm), search: Clips.search, more: Clips.more, usedBy: Clips.usedBy, mark: Clips.markUsed } : null;
  const realAnim = !MOCK && Clips.falOn() && ai.month_usd > 0 && ai.cap > 0
    ? { ...ai, price: () => Clips.falPrice(ai.model), clip: (o) => Clips.falClip({ ...o, model: ai.model }), reserve: Clips.reserve, refund: Clips.refund }
    : null;
  const ctx = {
    tall,
    stock: io.stock === undefined ? realStock : io.stock,
    sheet: io.sheet || Clips.frameSheet,
    anim: io.anim || realAnim,
    lists: {},
    older: {}, // search term → its clips that another video already used (clipCand)
    used: {}, // clip id → which video used it (one look per clip)
    reuse: settings?.video?.reuse_clips !== false, // false = the old rule: a clip only ever in one video
    taken: new Set(),
    clock: new Map(), // clip file → seconds of it already shown (a neighbour continues from there)
    video, era, style,
    model: io.model || (MOCK && !io.draw ? 'mock' : AI.sceneModel()),
    draw: io.draw || (MOCK ? (o) => mock().draw(o) : (o) => AI.drawScene(o)),
    vision: io.vision || (MOCK && !io.llm ? async (items) => mock().vision(items) : (items) => geminiVision(items, io.llm || llmJson)),
    put: io.put || ((name, buf, type) => Files.putFile(name, buf, type, { version: true })),
    counts: { drawn: 0, reused: 0, neurons: 0, clips: 0, ai_clips: 0, ai_clips_reused: 0, ai_usd: 0, near: 0, deep: 0 },
    // gehri talash (lib/deepclips.js): clipfit ke janwar aur us ki yaad wali clips; MOCK / clips ki key nahi = band
    deep: io.deep !== undefined ? io.deep
      : MOCK || !realStock ? null
      : (ids, o) => require('../lib/deepclips').forLines(video, ids, { ...o, animals: video?.script?.clipfit?.deep?.animals, llm: io.llm, reuse: settings?.video?.reuse_clips !== false }),
    seen: { n: 0, ok: 0, why: {} },
    nums: { ...((await db.get(`scenes-n:${video.id}`).catch(() => null)) || {}) },
    numsLine: Promise.resolve(),
    rejectedOf: (id) => new Set(prevBy.get(id)?.rejected || []),
  };
  if (!ctx.stock && !ctx.anim) {
    throw new UserError('Clips ki key nahi lagi. Wild IQ ki video sirf clips se banti hai: Settings → Keys mein Pixabay (ya Pexels) ki muft key lagayein, phir Retry dabayein.', 400);
  }
  // the old record's file numbers too (never write over an old file), and its clips (not again on another line)
  for (const l of prev?.lines || []) {
    for (const s of [...(l.shots || []), ...(l.rejected || []).map((url) => ({ url }))]) {
      const m = /\/scenes\/([^/?]+)-(\d+)\.(?:jpg|mp4)/.exec(String(s.url || ''));
      if (m) ctx.nums[m[1]] = Math.max(ctx.nums[m[1]] || 0, Number(m[2]));
      if (s.clip_id) ctx.taken.add(s.clip_id);
    }
  }
  try {
    return await scenesOf(ctx, { lines, prev, prevBy, dur, onLine });
  } finally {
    await ctx.numsLine;
  }
}

const isClip = (s) => s?.kind === 'video' && Boolean(s.url);

async function scenesOf(ctx, { lines, prev, prevBy, dur, onLine }) {
  const { era, style } = ctx;
  const day = ctx.anim ? await AI.dayInfo().catch(() => null) : null;
  const durOf = (id) => dur.get(id) || 4;
  const out = [];
  const slots = [];
  lines.forEach((line, i) => {
    const p = planLine(line, { i });
    const old = prevBy.get(line.id);
    const cleared = old && !(old.shots || []).length && (old.rejected || []).length; // "Replace clip" emptied it
    const round = old ? (old.round || 0) + (cleared ? 1 : 0) : 0;
    const same = Boolean(old && old.sig === p.sig);
    const r = { id: line.id, type: p.type, holy: false, sig: p.sig, kind: 'video', url: '', poster: '', source: '', credit: '', page: '', shots: [], picked: '', rejected: [...(old?.rejected || [])], round, scene: p.scene, place: '', subject: '', q: same && Array.isArray(old.q) ? old.q : null, gist: same ? old.gist || '' : '', wide: same && Number.isInteger(old.wide) ? old.wide : -1, ...(line.visual?.must && line.visual.shows ? { must: line.visual.shows } : {}) }; // must (lib/actionfit.js): "Replace clip" par bhi wohi dikhe jo line kehti hai
    out.push(r);
    // lib/actionfit.js (akeli Short) / lib/needclips.js: is line ki clip awaaz se pehle chuni ja chuki (wohi dikhata hai jo
    // line kehti hai). Nayi script ki pin purani script ki clip par bhari. "Replace clip" ne hata di ho (rejected) to aam talash.
    const pin = line.visual?.pin;
    const pinOn = pin?.kind === 'video' && pin.url && !r.rejected.includes(pin.url);
    // the line did not change and its own clips are there: keep them (a continued neighbour clip is looked for again)
    if (!(pinOn && old?.url !== pin.url) && old && prev.style === style && same && (old.shots || []).length && old.shots.every(isClip) && old.picked !== 'near') {
      Object.assign(r, { kind: 'video', url: old.url, poster: old.poster || '', source: old.source || '', credit: old.credit || '', page: old.page || '', shots: old.shots, picked: old.picked || 'clip', kept: true, ...(old.anim ? { anim: true } : {}) });
      return;
    }
    if (pinOn) {
      Object.assign(r, { shots: [pin], picked: 'clip', pinned: true });
      if (pin.clip_id) ctx.taken.add(pin.clip_id);
      lineHead(r);
      return;
    }
    const n = durOf(line.id) >= LONG_LINE ? 2 : 1;
    for (let j = 0; j < n; j++) slots.push({ r, p, i, j, tries: [], pick: null });
  });

  // 0) search terms: one question for all the lines that need them; a line the AI skipped searches by its own scene
  if (ctx.stock && slots.length) {
    const need = [...new Set(slots.map((s) => s.r))].filter((r) => !r.q?.length);
    if (need.length) {
      const text = new Map(lines.map((l) => [l.id, l.text_roman || '']));
      const theme = ctx.video?.script?.title_working || ctx.video?.idea?.title_en || ctx.video?.idea?.title_roman || '';
      const got = await Promise.resolve(ctx.stock.queries(need.map((r) => ({ id: r.id, roman: text.get(r.id), scene: r.scene })), { theme })).catch((e) => {
        log(`visuals: clip ki talash ke lafz nahi aaye (${String(e.message || e).slice(0, 120)}) — manzar ke apne lafzon se talash`);
        return new Map();
      });
      for (const r of need) {
        const g = got.get(r.id);
        if (g?.q?.length) Object.assign(r, { q: g.q, gist: g.gist || '', wide: Number.isInteger(g.wide) ? g.wide : -1 });
        else {
          const own = queryOf(r.scene);
          Object.assign(r, { q: own ? [own] : [], gist: r.scene.slice(0, 120), wide: -1 });
        }
      }
    }
    for (const s of slots) {
      const terms = (s.r.q || []).length;
      // first clip: PER_TERM clips of every term, exact term first; second clip of a long line: one more clip, any term
      s.tries = s.j ? (terms ? [{ kind: 'clip' }] : []) : Array.from({ length: terms * PER_TERM }, (_, k) => ({ kind: 'clip', q: Math.floor(k / PER_TERM) }));
    }
  }

  // 1) every slot: candidate → the eye → verdict, until one passes or the tries are used up
  const total = lines.length;
  const doneLines = () => out.filter((r) => !slots.some((s) => s.r === r && !s.pick && s.tries.length)).length;
  if (onLine) onLine(doneLines(), total);
  for (let round = 0; round < 3 * PER_TERM + 2; round++) {
    const todo = slots.filter((s) => !s.pick && s.tries.length);
    if (!todo.length) break;
    await poolSafe(todo, async (s) => {
      s.cand = await nextCand(ctx, s);
    });
    await check(ctx, todo.map((s) => s.cand).filter((c) => c && !c.verdict));
    for (const s of todo) {
      if (s.cand?.verdict?.ok) s.pick = s.cand;
      else if (s.cand) log(`visuals ${s.r.id}: clip (${s.cand.provider}, "${s.cand.q}"${s.cand.loose ? ', khuli talash' : ''}) rad (${s.cand.verdict?.why || 'rad'})${s.tries.length ? ' — agli koshish' : ''}`);
    }
    if (onLine) onLine(doneLines(), total);
  }

  // 2) AI clips (paid, inside the limit) for first clips that found nothing
  if (ctx.anim) await aiClips(ctx, slots.filter((s) => !s.j && !s.pick), { out, lines });

  // 3) the record of every line that has its own clip; the clock of every clip file (how much of it is shown)
  const spend = (r) => {
    const each = durOf(r.id) / Math.max(1, r.shots.length);
    for (const s of r.shots) {
      const base = stock.clipFile(s.url);
      ctx.clock.set(base, Math.max(ctx.clock.get(base) || 0, stock.clipStart(s.url) + each));
    }
  };
  for (const r of out) {
    if (!r.kept && !r.pinned) {
      const mine = slots.filter((s) => s.r === r && s.pick).sort((a, b) => a.j - b.j);
      if (!mine.some((s) => !s.j)) continue; // no first clip: a neighbour's (below) — a lone second clip is not used
      r.shots = mine.map((s) => shotOf(s.pick));
      r.picked = mine[0].pick.clip === 'ai' ? 'ai-clip' : 'clip';
      if (r.picked === 'ai-clip') r.anim = true;
      lineHead(r);
    }
    spend(r);
  }

  // 3b) deep search (lib/deepclips.js, owner 2026-12-23 "KRDO"): lines still without a clip of their own, by animal —
  //     several names, Pixabay pages + Commons, the eye checks only the animal. What clipfit already found comes back
  //     from the db (no new Gemini look). Forced (even 1 line per animal) when the video is near the MIN_OWN limit.
  const lacking = out.filter((r) => !r.shots.length).map((r) => r.id);
  if (ctx.deep && lacking.length) {
    const force = out.length - lacking.length < Math.ceil(out.length * MIN_OWN) + 1;
    const taken = new Set([...ctx.taken, ...out.flatMap((r) => r.shots.map((x) => x.clip_id).filter(Boolean))]);
    const got = await Promise.resolve(ctx.deep(lacking, { force, taken, durs: dur })).catch((e) => {
      log(`visuals: gehri talash nahi chali (${String(e.message || e).slice(0, 160)})`);
      return null;
    });
    for (const [id, x] of got?.shots || []) {
      const r = out.find((o) => o.id === id);
      if (!r || r.shots.length || !x?.shot?.url) continue;
      r.shots = [x.shot];
      r.picked = 'clip';
      r.deep = x.animal;
      lineHead(r);
      spend(r);
      ctx.counts.deep++;
    }
  }

  // 4) no clip of its own: the clip of a neighbouring line keeps running (the same part of the video first)
  const sectionOf = new Map(lines.map((l) => [l.id, String(l.section || '')]));
  out.forEach((r, k) => {
    if (r.shots.length) return;
    const no = ctx.rejectedOf(r.id);
    const sec = sectionOf.get(r.id);
    const donors = [];
    for (let d = 1; d < out.length; d++) for (const o of [out[k - d], out[k + d]]) if (o && sectionOf.get(o.id) === sec) donors.push(o);
    for (let d = 1; d <= NEAR; d++) for (const o of [out[k - d], out[k + d]]) if (o && !donors.includes(o)) donors.push(o);
    for (const o of donors) {
      const first = (o.shots || []).find(isClip);
      if (!first) continue;
      const shot = continued(ctx, first, durOf(r.id));
      if (no.has(shot.url)) continue;
      Object.assign(r, { shots: [shot], picked: 'near', near: o.id });
      lineHead(r);
      ctx.clock.set(stock.clipFile(shot.url), stock.clipStart(shot.url) + durOf(r.id));
      ctx.counts.near++;
      break;
    }
    if (!r.shots.length) Object.assign(r, { shots: [], picked: 'none', url: '', poster: '' });
  });

  // remember this video as the (latest) one that used the clip: the next video looks for new clips first
  const fresh = [...new Set(out.filter((r) => !r.kept).flatMap((r) => r.shots.filter((x) => x.clip_id).map((x) => x.clip_id)))];
  ctx.counts.clips = fresh.length;
  if (ctx.stock && fresh.length) await Promise.all(fresh.map((id) => Promise.resolve(ctx.stock.mark(id, ctx.video.id)).catch(() => {})));
  const missing = out.filter((r) => r.picked === 'none').length;
  const footage = ['Pexels', 'Pixabay', 'Wikimedia Commons'].filter((p) => out.some((r) => r.shots.some((x) => x.source === p)));
  const rec = {
    v: SCENE_V, script_key: scriptKeyOf(lines), style, era: era.id, model: ctx.model,
    lines: out.map(({ kept: _k, ...r }) => r),
    missing, subjects: [],
    photo_credits: [],
    sources: footage,
    counts: { ...ctx.counts }, seen: { ...ctx.seen },
    at: new Date().toISOString(),
  };
  report(rec, out, ctx, day);
  if (onLine) onLine(total, total);
  const own = out.filter((r) => r.picked === 'clip' || r.picked === 'ai-clip').length;
  if (out.length && (own < out.length * MIN_OWN || missing > out.length * MAX_MISSING)) {
    const least = Math.max(Math.ceil(out.length * MIN_OWN), own + missing - Math.floor(out.length * MAX_MISSING));
    throw NeedClips.fail(new UserError(`${out.length} lines mein se sirf ${own} ki apni clip mili${missing ? `, ${missing} bilkul khaali` : ''} (Pexels / Pixabay par is topic ki clips kam hain, ya jaanch mein rad huin) — itni kam clips par video nahi banti. Jo clips mili hain woh mehfooz hain: neeche "Clips needed" mein apni clips dein (awaaz wahi rahegi), ya thori der baad Retry karein.`, 503), {
      step: 'visuals', ids: out.filter((r) => r.picked !== 'clip' && r.picked !== 'ai-clip').map((r) => r.id), have: own, need: least, tried: Object.fromEntries(out.map((r) => [r.id, r.q || []])),
    });
  }
  return rec;
}

/**
 * The same clip for the next line: from where the line before left it (shot.url + "#t=<second>"), as long as at least
 * MIN_NEW seconds of the part the eye saw (the first Clips.USE_SEC seconds) are left; otherwise from the start again.
 */
function continued(ctx, shot, need) {
  const base = stock.clipFile(shot.url);
  const len = Number(shot.dur) || 0;
  const seenTo = Math.min(len, Clips.USE_SEC);
  const used = ctx.clock.get(base) || 0;
  const start = len > 0 && used + Math.min(need, MIN_NEW) <= seenTo ? Math.round(used * 10) / 10 : 0;
  return { ...shot, url: start > 0 ? `${base}#t=${start}` : base, near: true };
}

/** The line's head (kind, url, poster, source…) from its first shot */
function lineHead(r) {
  const s = r.shots[0];
  Object.assign(r, { kind: s.kind, url: s.url, poster: s.poster || (s.kind === 'video' && s.from) || '', source: s.source, credit: s.credit, page: s.page || '' });
}

/**
 * AI clips (fal.ai, paid) for lines whose searches found no clip — up to the cap: the hook's lines first, then spread
 * evenly over the video. For each: an AI picture (Cloudflare, free; one stricter retry) past the eye → the clip from
 * it, its cost written inside the monthly limit BEFORE it is sent ("aiclip:<hash>" remembers it: never paid twice) →
 * the clip's 4 frames past the eye. Anything fails (the limit is used up, key / balance, fal's error, the eye): the
 * line gets a neighbour's clip instead — the video never stops for this, and the picture is never shown.
 */
async function aiClips(ctx, lost, { out, lines }) {
  const A = ctx.anim;
  // AI clips on kept lines count too: "Replace clip" never goes over the cap
  const have = out.reduce((n, r) => n + r.shots.filter((s) => s?.kind === 'video' && s.ai).length, 0);
  const cap = Math.max(0, Math.round(Number(A.cap) || 0) - have);
  if (!lost.length || !cap) return;
  const hookIds = new Set(lines.filter((l) => l.section === 'hook').map((l) => l.id));
  const rest = lost.filter((s) => !hookIds.has(s.r.id));
  const want = lost.filter((s) => hookIds.has(s.r.id)).slice(0, cap);
  const need = Math.min(cap - want.length, rest.length);
  for (let j = 0; j < need; j++) want.push(rest[Math.floor(((j + 0.5) * rest.length) / need)]);
  // 1) the first frame
  for (const strict of [false, true]) {
    const todo = want.filter((s) => !s.frame);
    if (!todo.length) break;
    for (const s of todo) s.cand = null;
    try {
      await poolSafe(todo, async (s) => {
        const scene = strict ? sanitize(s.p.raw, { strict: true }) || s.p.scene : s.p.scene;
        s.cand = await aiPicture(ctx, { line: s.r.id, scene, variant: strict ? 'strict' : s.r.round || '' });
      });
    } catch (e) {
      // the free picture limit / a key problem: no AI clips this run — the video goes on with the clips it has
      log(`visuals: AI clip ki pehli tasveerein nahi banin — ${String(e.message || e).slice(0, 160)} (saath wali clips chalengi)`);
    }
    await check(ctx, todo.map((s) => s.cand).filter((c) => c && !c.verdict));
    for (const s of todo) {
      if (s.cand?.verdict?.ok) s.frame = s.cand;
      else if (s.cand) log(`visuals ${s.r.id}: AI clip ki pehli tasveer rad (${s.cand.verdict?.why || 'rad'})${strict ? '' : ' — ek dafa aur, saada'}`);
    }
  }
  // 2) the clip
  const price = Number(await Promise.resolve(A.price()).catch(() => 0)) || 0.35;
  let stop = '';
  const made = [];
  await pool(want.filter((s) => s.frame), 2, async (s) => {
    if (stop) return;
    const ck = `aiclip:${hash(`${ctx.video.id}|${s.r.id}|${s.frame.url}|${A.model}`)}`;
    const base = { clip: 'ai', ai: true, scene: s.frame.scene, gist: s.r.gist || s.frame.scene, line: s.r.id, ck, from: s.frame.url, w: s.frame.w, h: s.frame.h, model: A.model };
    const hit = await db.get(ck).catch(() => null);
    if (hit?.url) {
      if (ctx.rejectedOf(s.r.id).has(hit.url) || hit.verdict?.ok === false) return; // removed / failed: not paid again
      if (await stillThere(hit.url).catch(() => true)) {
        ctx.counts.ai_clips_reused++;
        made.push({ s, c: { ...base, rec: hit, url: hit.url, dur: hit.secs || 0, name: hit.name || '', verdict: hit.verdict || null } });
        return;
      }
    }
    if (!(await A.reserve(price, A.month_usd))) {
      stop = stop || `is mahine ki hadd $${A.month_usd} poori`;
      return;
    }
    try {
      const got = await A.clip({ buf: await Files.readBytes(s.frame.url), prompt: Clips.motionPrompt(s.frame.scene) });
      const url = await ctx.put(`videos/${ctx.video.id}/scenes/${s.r.id}-${nextNumber(ctx, s.r.id)}.mp4`, got.buf, 'video/mp4');
      const rec = { url, model: got.model, name: got.name || '', secs: got.secs || 0, usd: price, from: s.frame.url, at: new Date().toISOString(), verdict: null };
      await db.set(ck, rec, KEEP_DAYS * 86400).catch((e) => log(`visuals: AI clip ki yaad db mein nahi likhi gayi — ${e.message}`));
      ctx.counts.ai_clips++;
      ctx.counts.ai_usd = Math.round((ctx.counts.ai_usd + price) * 1000) / 1000;
      made.push({ s, c: { ...base, rec, url, dur: rec.secs, name: rec.name, verdict: null } });
    } catch (e) {
      if (e.unsent) await Promise.resolve(A.refund(price)).catch(() => {});
      log(`visuals ${s.r.id}: AI clip nahi bani — ${String(e.message || e).slice(0, 200)} (saath wali line ki clip chalegi)`);
      if (e.stop) stop = stop || String(e.message || e).slice(0, 140);
    }
  });
  if (stop) log(`visuals: AI clips ruk gayin — ${stop}; baqi lines par saath wali clip`);
  await check(ctx, made.map((m) => m.c).filter((c) => !c.verdict));
  for (const { s, c } of made) {
    if (c.verdict?.ok) s.pick = c;
    else log(`visuals ${s.r.id}: AI clip rad (${c.verdict?.why || 'rad'}) — saath wali line ki clip chalegi`);
  }
}

/** Log: one line per script line, then the totals and the eye's count (simple Roman Urdu) */
function report(rec, out, ctx, day) {
  for (const r of out) {
    const s = r.shots[0];
    const what = r.picked === 'clip' ? `asli clip (${r.source}${s?.query ? `, "${s.query}"` : ''}${r.deep ? `, gehri talash: ${r.deep}` : ''}${r.pinned ? `, janwar: ${s?.doing || 'chuni hui'}` : ''})` : r.picked === 'ai-clip' ? 'AI clip' : r.picked === 'near' ? `${r.near} ki clip jari${stock.clipStart(s?.url) ? ` (${stock.clipStart(s.url)}s se)` : ' (shuru se)'}` : 'KHAALI — clip nahi mili';
    log(`visuals ${r.id} ${what}${r.kept ? ' (pichhli wali)' : ''}${r.picked === 'clip' && s?.shared ? ` (yeh clip video ${s.shared} mein bhi lagi hai)` : ''}${r.shots.length > 1 ? ` ×${r.shots.length}` : ''} — "${String(r.scene || '').slice(0, 70)}"`);
  }
  const n = (k) => out.filter((r) => r.picked === k).length;
  const shots = out.flatMap((r) => r.shots);
  const shared = shots.filter((x) => x.shared).length;
  log(`visuals: ${out.length} lines — asli clip ${n('clip')}, AI clip ${n('ai-clip')}, saath wali clip jari ${n('near')}, khaali ${rec.missing} · shots ${shots.length} (sab clips, koi khari tasveer nahi) · nayi asli clips ${ctx.counts.clips}${ctx.counts.deep ? ` · gehri talash se ${ctx.counts.deep} lines` : ''}${shared ? ` · ${shared} clips kisi aur video mein bhi lagi hain (nayi nahi mili)` : ''}`);
  if (ctx.anim) log(`visuals: AI clips — nayi ${ctx.counts.ai_clips} ≈ $${ctx.counts.ai_usd}, yaad se ${ctx.counts.ai_clips_reused}; hadd ${ctx.anim.cap} / video, $${ctx.anim.month_usd} / mahina${day ? ` · Cloudflare neurons aaj ${(day.used + ctx.counts.neurons).toLocaleString('en-US')}/${day.cap.toLocaleString('en-US')}` : ''}`);
  else log('visuals: AI clips band (FAL_KEY ya mahana hadd nahi) — sirf asli clips');
  if (!ctx.stock) log('visuals: asli clips band (Pexels / Pixabay ki key nahi)');
  const why = Object.entries(ctx.seen.why).map(([k, v]) => `${k} ${v}`).join(', ');
  log(`visuals: jaanch (vision) — ${ctx.seen.n} dekhi, ${ctx.seen.ok} theek${why ? `, rad: ${why}` : ''}`);
}

/**
 * cliptest: the plan of the visuals — every line's safe scene and the search it would fall back to. Nothing is
 * searched, nothing is checked, nothing is spent, nothing is saved.
 */
async function scenePlan(video) {
  const lines = video?.script?.lines || [];
  const style = styleOf(video);
  const plans = [];
  for (const [i, line] of lines.entries()) {
    const p = planLine(line, { i });
    log(`cliptest ${p.id} manzar: ${p.scene} | apni talash "${queryOf(p.scene)}"`);
    plans.push({ ...p, found: '' });
  }
  log(`cliptest: ${lines.length} lines ka naqsha — koi clip nahi dhoondi, kuch kharch nahi hua, kuch save nahi hua`);
  return { style, era: eraOf(video).id, plans };
}

module.exports = { pickVisuals, scenePlan, thumbData, SCENE_V, LONG_LINE, AI_SHOT, judge: check, geminiVision, judgedKey };
