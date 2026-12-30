'use strict';
/** Step 6 — the video: final.mp4 + Shorts + captions.srt (English) → storage. (Other-language subtitle files: later.) */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const R = require('../lib/render');
const F = require('../lib/ffmpeg');
const { buildSrt, chaptersText } = require('../lib/captions');
const { putFile, downloadTo } = require('../lib/files');
const { byId } = require('../lib/categories');
const { planFx, applyFx, sectionNames } = require('../lib/fx');
const { withTmp, log, ROOT, MOCK, UserError } = require('../lib/core');
const { voiceGap } = require('../lib/voice');
// Hindi / Urdu / Spanish subtitle files: a later option (owner's brief 2026-12-20), not made now
const hindiLines = async () => null;

async function brandFiles(dir, settings) {
  const ch = settings.channel;
  const out = { logoFile: '', introFile: '', outroFile: '', shortEndFile: '' };
  const localLogo = ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => fs.existsSync(f));
  if (ch.logo_url) out.logoFile = await downloadTo(ch.logo_url, path.join(dir, 'brand_logo' + (/\.svg/i.test(ch.logo_url) ? '.svg' : '.png'))).catch(() => '');
  if (!out.logoFile && localLogo) out.logoFile = localLogo;
  if (ch.intro_url) out.introFile = await downloadTo(ch.intro_url, path.join(dir, 'brand_intro.mp4')).then(() => 'brand_intro.mp4').catch(() => '');
  if (ch.outro_url) out.outroFile = await downloadTo(ch.outro_url, path.join(dir, 'brand_outro.mp4')).then(() => 'brand_outro.mp4').catch(() => '');
  // Shorts ka end card ("Poori video channel par"); na ho / na utre to Shorts purana saada card lagati hain
  out.shortEndFile = await R.fetchShortEnd(dir, ch.short_end_url, 'brand_short_end.mp4');
  return out;
}

/**
 * Render ka brand (naya look): naam / tagline settings se (kabhi likha hua nahi), music sirf jab settings.video.music
 * khud true ho (default band), ambience (bahut halki hawa) settings.video.ambience se, mood category se.
 */
function brandOf(settings, video, cat, files = {}) {
  const v = settings.video || {};
  return { ...files, name: settings.channel.name, tagline: settings.channel.tagline, tease: video.seo?.end_tease || settings.channel.end_tease, captions: v.captions, music: v.music === true, ambience: Boolean(v.ambience), mood: cat?.mood };
}

// MOCK ka intro: brandfx ka intro (5 sec) + Bismillah ka card (render.js BISM_DUR)
const MOCK_INTRO = 5 + R.BISM_DUR;

/**
 * Laptop par MOCK (ffmpeg nahi): nakli render record, taake dashboard ka poora flow test ho. Waqt asli render ki
 * tarah: shuru ka sawal (cold) logo se pehle, mohar ke waqfe beech mein, baqi lines intro + Bismillah (MOCK_INTRO) ke baad.
 */
function mockRender(video, lines, fx, hindi = null) {
  R.setPauses(lines); // asli render jaisa: har line ke baad ka apna waqfa
  let t = 0;
  const body = lines.map((l) => {
    const d = R.lineDur(l);
    const row = { id: l.id, start: t, end: t + d, cold: Boolean(l.cold), stamp: l.stamp };
    t += d;
    return row;
  });
  const cold = body.filter((x) => x.cold).reduce((n, x) => n + (x.end - x.start), 0);
  const r2 = (x) => Math.round(x * 100) / 100;
  const timeline = R.finalTimes(body, MOCK_INTRO).map((x) => ({ id: x.id, start: r2(x.start), end: r2(x.end) }));
  return {
    final_url: '', shorts: (video.script.shorts || []).map((s) => ({ url: '', duration: 45, title_roman: s.title_roman, hook: s.hook, lines: [s.from, s.to] })), srt_url: '', frames: [],
    chapters: chaptersText(video.script.chapters || [], timeline, 0),
    duration: Math.round(t + MOCK_INTRO + 10), intro_dur: MOCK_INTRO, bism_dur: R.BISM_DUR, cold_dur: r2(cold), size_mb: 0, timeline, music: '', captions: 'roman', mock: true, lines: video.script.lines.length, fx, srt_hi_url: '', ...(hindi ? { hindi } : {}),
  };
}

/**
 * "Safety tip: …" wali lines ek se zyada hon to video mein koi nahi (malik 2026-12-24, a8d5: har janwar ke baad ek tip,
 * "bar bar safety tip kah rha"). Nayi scripts mein zyada se zyada ek hoti hai (steps/script.js safeScript); yeh purani
 * videos ke dobara render ke liye hai. Record ki script, awaaz ki files aur ids wahi rehte hain. Tip par khatam hone
 * wala Short pichhli line par khatam hota hai.
 */
function withoutTips(video) {
  const all = video.script?.lines || [];
  const tip = (l) => /^\s*safety tip\s*:/i.test(l.text_roman || '');
  const n = all.filter(tip).length;
  if (n < 2) return video;
  const lines = all.filter((l) => !tip(l));
  const near = (id, step) => {
    let i = all.findIndex((l) => l.id === id);
    while (all[i] && tip(all[i])) i += step;
    return all[i]?.id || id;
  };
  log(`render: ${n} "Safety tip" lines video se nikal di (awaaz ki files mehfooz)`);
  return { ...video, script: { ...video.script, lines, shorts: (video.script.shorts || []).map((s) => ({ ...s, from: near(s.from, 1), to: near(s.to, -1) })), chapters: (video.script.chapters || []).map((c) => ({ ...c, line: near(c.line, 1) })) } };
}

async function renderAll(video, settings, onProgress = async () => {}, keepDir = false) {
  // awaaz ki files Storage se hat chuki hon to khamosh video na bane
  if ((video.audio?.lines || []).some((a) => !a.url)) throw new UserError('Is video ki awaaz ki files Storage se hata di gayi hain, is liye yeh dobara nahi ban sakti. Is topic par nayi video banayein.');
  // awaaz adhoori ho to bhi nahi: "ready" video mein khamosh lines (lib/voice.js voiceGap)
  const gap = voiceGap(video);
  if (gap) throw new UserError(`Is video ki awaaz poori nahi (${gap}), is liye render nahi hua — khamosh lines wali video nahi banti. "Retry" dabayein: sirf baqi lines ki awaaz banegi.`, 409);
  const audio = new Map((video.audio?.lines || []).map((a) => [a.id, a]));
  const vis = new Map((video.visuals?.lines || []).map((v) => [v.id, v]));
  // Khaas cheezein (lib/fx.js): shuru ka sawal, bare number, "SACH ya AFSANA" ki mohar — naqsha lines par rakh do
  const fx = await planFx(video, settings);
  video = withoutTips(video); // naqshe ke baad: naqsha poori script ki chaabi se yaad rehta hai
  const names = sectionNames(video.script);
  if (names.size) log(`render: kone mein janwar ka naam — ${[...names.values()].map((x) => `${x.n}. ${x.name}`).join(' | ')}`);
  const QC = require('../lib/quizclips'); // quiz ke options ki chalti clips (run.js visuals → visuals.quizzes)
  const lines = QC.onRows(applyFx(
    video.script.lines.map((l) => {
      const a = audio.get(l.id);
      const v = vis.get(l.id);
      // shots: visuals.js ke 1–2 shots; purane records mein sirf url hota hai
      const shots = v?.shots?.length ? v.shots.filter((x) => x?.url) : v?.url ? [{ kind: v.kind, url: v.url }] : [];
      const quizClips = QC.clipsOf(video, l);
      return { ...l, audio_url: a?.url, audio_dur: a?.dur, shots, ...(quizClips ? { quizClips } : {}) };
    }),
    fx,
    { names },
  ));
  if (MOCK && !F.available()) {
    log('render: MOCK bina ffmpeg — nakli record');
    return mockRender(video, lines, fx, await hindiLines(video));
  }
  F.need();
  // Hindi subtitles ka AI sawal render ke saath saath (render minton ka hai, is liye aam taur par koi intezar nahi);
  // hindiLines kabhi throw nahi karta: null = Hindi file nahi
  const hindiAsk = hindiLines(video);
  const cat = byId(video.idea.category);
  return withTmp(async (dir) => {
    const bf = await brandFiles(dir, settings);
    const brand = brandOf(settings, video, cat, bf);
    // proof: sirf selftest (keepDir = run.js ACTION 'selftest') — do ek saath bane shots ka saboot (render.js shotProof)
    const r = await R.renderVideo(dir, lines, brand, onProgress, { proof: Boolean(keepDir) });

    // Shorts
    const shorts = [];
    const music = r.music?.file || null; // Shorts mein wahi music jo video mein
    for (const [i, seg] of (video.script.shorts || []).entries()) {
      try {
        await onProgress('shorts', `${i + 1}/${video.script.shorts.length}`);
        const s = await R.renderShort(dir, { assets: r.assets, timeline: r.timeline, seg, brand, logo: r.logo, fonts: r.fonts, index: i + 1, music });
        shorts.push({ ...s, title_roman: seg.title_roman, hook: seg.hook });
      } catch (e) {
        log('short failed', i + 1, e.message);
      }
    }

    // captions.srt (Urdu) aur chapters: poori video ke waqt mein (shuru ka sawal logo se pehle, baqi lines us ke baad)
    const final = R.finalTimes(r.timeline, r.introDur);
    // selftest: pehle quiz ke lamhon ke frame (khane andar aate hue, sawal, ginti, jawab, sahi clip) — artifact mein
    if (keepDir) {
      // r.timeline mein ginti ka waqfa (Q-) bhi hai (finalTimes use nikaal deta hai); poori video ka waqt = body + intro
      const tlq = r.timeline;
      const at = (x, d) => x.start + (x.cold ? 0 : r.introDur) + d;
      const qi = tlq.findIndex((x) => String(x.id).startsWith('Q-'));
      if (qi > 0 && tlq[qi + 1]) {
        const marks = [['ask_in', at(tlq[qi - 1], 0.3)], ['ask', at(tlq[qi - 1], Math.max(0.9, tlq[qi - 1].end - tlq[qi - 1].start - 0.4))], ['count', at(tlq[qi], 1.3)], ['reveal', at(tlq[qi + 1], 0.6)], ['answer', at(tlq[qi + 1], 2.3)]];
        for (const [name, sec] of marks) await R.frameAt(dir, r.final, sec, `frame_quiz_${name}.jpg`).catch((e) => log('quiz frame', name, e.message.slice(0, 120)));
        log(`selftest: quiz ke ${marks.length} frame — frame_quiz_*.jpg`);
      }
    }
    const srt = buildSrt(final, 'urdu');
    await fsp.writeFile(path.join(dir, 'captions.srt'), srt, 'utf8');
    const chapters = chaptersText(video.script.chapters || [], final, 0);
    // Hindi: wohi lines aur wohi waqt jo Urdu file mein; koi line kam ho to file nahi (buildSrt '' deta hai)
    const hindi = await hindiAsk;
    const srtHi = hindi ? buildSrt(final, 'hindi', hindi.lines) : '';
    if (hindi && !srtHi) log('hindi: KHABARDAR — timeline ki kisi line ka Hindi nahi mila — Hindi file nahi');
    if (srtHi) await fsp.writeFile(path.join(dir, 'captions.hi.srt'), srtHi, 'utf8');

    // thumbnails ke liye frames: hook, climax, beech — body.mp4 se (captions, bare number aur logo se PEHLE); mohar ke waqfe nahi
    const lineOf = (t) => video.script.lines.find((l) => l.id === t.id);
    // ayat / hadees / naam ke card wali lines nahi: thumbnail ka frame tasveer se ho, card se nahi
    const cardLine = new Set((r.assets || []).filter((a) => (a.srcs || []).some((x) => R.LOOK_KINDS.has(x.kind))).map((a) => a.id));
    const pool0 = r.timeline.filter((t) => !t.stamp);
    const pool = pool0.filter((t) => !cardLine.has(t.id)).length ? pool0.filter((t) => !cardLine.has(t.id)) : pool0;
    const climax = pool.find((t) => lineOf(t)?.section === 'climax') || pool[Math.floor(pool.length * 0.7)];
    const picks = [pool[1] || pool[0], climax, pool[Math.floor(pool.length / 2)]];
    const frames = [];
    for (const [i, t] of picks.entries()) {
      try {
        await R.frameAt(dir, 'body.mp4', (t.start + t.end) / 2, `frame_${i}.jpg`);
        frames.push(`frame_${i}.jpg`);
      } catch (e) {
        log('frame', e.message);
      }
    }

    await onProgress('upload', 'files Blob par');
    const base = `videos/${video.id}`;
    const fresh = { version: true }; // wahi naam dobara: link par naya ?v= (browser purani file na dikhaye)
    const final_url = await putFile(`${base}/final.mp4`, `file:${path.join(dir, r.final)}`, 'video/mp4', fresh);
    const shortsOut = [];
    for (const s of shorts) shortsOut.push({ url: await putFile(`${base}/short-${shortsOut.length + 1}.mp4`, `file:${path.join(dir, s.file)}`, 'video/mp4', fresh), duration: Math.round(s.duration), title_roman: s.title_roman, hook: s.hook, lines: s.lines });
    const srt_url = await putFile(`${base}/captions-ur.srt`, Buffer.from(srt, 'utf8'), 'text/plain; charset=utf-8', fresh);
    // Hindi file ka upload fail ho to bhi video ready (sirf Hindi file nahi)
    const srt_hi_url = srtHi ? await putFile(`${base}/captions-hi.srt`, Buffer.from(srtHi, 'utf8'), 'text/plain; charset=utf-8', fresh).catch((e) => (log('hindi: KHABARDAR — file storage mein nahi gayi', String(e.message).slice(0, 160)), '')) : '';
    const frameUrls = [];
    for (const [i, f] of frames.entries()) frameUrls.push(await putFile(`${base}/frame-${i}.jpg`, `file:${path.join(dir, f)}`, 'image/jpeg', fresh));
    const size = (await fsp.stat(path.join(dir, r.final))).size;
    // silent: jin boli jane wali lines ki awaaz render ke waqt nahi utri (lib/render.js voiceHoles, zyada se zyada
    // SILENT_MAX): video aur us ke Shorts mein woh jumle sirf music par chalte hain. Dashboard video par likhta hai.
    const silent = r.silent || [];
    log(`render: ${Math.round(r.duration)}s, ${Math.round(size / 1e6)} MB, ${r.shots} shots, ${shortsOut.length} shorts, music ${r.music ? `"${r.music.title}"` : 'nahi'}${silent.length ? `, KHABARDAR — ${silent.length} line khamosh (${silent.join(', ')})` : ''}`);
    return {
      final_url, shorts: shortsOut, srt_url, srt_hi_url, ...(hindi ? { hindi } : {}), frames: frameUrls, chapters, duration: Math.round(r.duration), intro_dur: r.introDur, bism_dur: r.bismDur || 0, cold_dur: Math.round(r.coldDur * 100) / 100, size_mb: Math.round(size / 1e6),
      timeline: final.map((t) => ({ id: t.id, start: Math.round(t.start * 100) / 100, end: Math.round(t.end * 100) / 100 })),
      music: r.music?.title || '', music_credit: r.music?.credit || '', shots: r.shots, captions: settings.video.captions, fx, silent,
    };
  }, keepDir);
}

module.exports = { renderAll, withoutTips, brandOf, MOCK_INTRO };
