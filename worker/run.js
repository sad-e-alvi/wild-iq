'use strict';
/**
 * run.js — robot ka main. GitHub Actions isko chalata hai (env DX_ACTION ...), laptop par: node worker/run.js --action make --video <id>
 *
 * Actions:
 *   daily      roz subah: purani files saaf, aaj video ka din hai to topic → poori video (approve mode: ready; auto mode: upload bhi)
 *   topics     sirf naye ideas (America ki chalti hui Shorts + lambi video ke)
 *   make       ek video banao: --video <id> (dobara/aage se), ya --idea <id> (aaj ke ideas se), ya --topic "apna topic"
 *   short      akeli Short (9:16, 35–50 sec), schedule se bahar: --idea <id> (suggested list se) ya --topic "apna topic".
 *              Record par kind: 'short'; us ka dobara chalna / clip badalna "make" aur "reshoot" hi karte hain (steps/short.js)
 *   publish    --video <id>: YouTube par (api mode) ya approved (manual)
 *   reshoot    --video <id> --line L7 (ya kai: L29,L34,L35): un lines ki clip badal kar dobara render
 *   analytics  views/watch time → weights
 *   brand      intro/outro aur Shorts ke do end card dobara banao (logo badla ho to)
 *   check      "Test connections": har service ko asli key se ping (koi video nahi, koi paisa nahi)
 *   selftest   MOCK=1: poora flow nakli AI/awaaz/clips + asli ffmpeg (koi key, koi paisa nahi). --topic short = sirf akeli Short
 *   demo       muft demo video: pehle se bani asli awaaz (voicetest ki take) par asli clips + asli render. Awaaz ki koi
 *              request nahi, video ka record kahin nahi (steps/demo.js). --from: line files ke raste, comma se (ikhtiyari)
 */
process.env.TZ = process.env.TZ || 'UTC';
const path = require('path');
const { ENV, MOCK, todayPK, addDays, fmtDate, log, UserError, withTmp, ROOT, uid } = require('./lib/core');
const { db } = require('./lib/db');
const { putFile, cleanup, needStorage, STORE, peekUrl } = require('./lib/files');
const S = require('./lib/state');
const Sys = require('./lib/system');
const G = require('./lib/guards'); // chhoti rok: awaaz ka hisaab, Paused, Stop, ek waqt mein ek video
const { notify } = require('./lib/notify');
const Keys = require('./lib/keys'); // Settings → Keys ki keys: har run ke shuru mein (main)
const { findIdeas } = require('./steps/topics');
const { research } = require('./steps/research');
const { writeScript } = require('./steps/script');
const { makeVoice } = require('./steps/voice');
const { pickVisuals, scenePlan } = require('./steps/visuals');
const { clipFit } = require('./lib/clipfit');
const NeedClips = require('./lib/needclips');
const { renderAll } = require('./steps/render');
const { seoStep, makeSeo } = require('./steps/seo');
const Keep = require('./lib/seokeep'); // rakha hua SEO isi script ka hai? (seoOrKeep)
const Publish = require('./steps/publish'); // publish, scheduleLeftoverShorts (module ke zariye: tools/check.js inhein badal kar ginta hai)
const { updateAnalytics } = require('./steps/analytics');
const Trend = require('./lib/trending'); // America mein is waqt chalti hui animal Shorts → hamari Shorts ke ideas
const Short = require('./steps/short'); // akeli Short ke apne qadam (research, script, render, seo)

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] || '' : '';
};
const ACTION = ENV.DX_ACTION || arg('action') || 'daily';
const OPT = { video: ENV.DX_VIDEO || arg('video'), idea: ENV.DX_IDEA || arg('idea'), topic: ENV.DX_TOPIC || arg('topic'), line: ENV.DX_LINE || arg('line'), from: ENV.DX_FROM || arg('from') };
let JOB = ENV.DX_JOB || arg('job'); // dashboard ka job id (Activity); na ho to main() khud banata hai
const RUN_URL = ENV.GITHUB_RUN_ID ? `https://github.com/${ENV.GITHUB_REPOSITORY}/actions/runs/${ENV.GITHUB_RUN_ID}` : '';

const STEPS = ['research', 'script', 'voice', 'visuals', 'render', 'seo'];
// Ek video par do run (make(); money review 2026-12-15, finding 5)
const TWO_RUNS = 'Is video par robot ka ek aur kaam pehle se chal raha hai (ya qataar mein hai), is liye yeh kaam ruk gaya — awaaz do dafa na bane. Video ko kuch nahi hua.';
const TAKEN = 'Is video par ab robot ka doosra kaam chal raha hai, is liye yeh kaam ruk gaya (awaaz do dafa na bane). Jo awaaz is kaam ne banayi woh storage mein hai.';

/**
 * Video ke ek qadam ki haalat / note likho (robot ki "progress" wali likhai).
 * Dashboard ka "Stop" isi run ke dauran video par nishan laga chuka ho (stopped_at — make() shuru mein use khaali karta
 * hai, is liye jo nishan yahan dikhe woh isi run ka hai): robot ki likhai use nahi mitati. Naya qadam "running" nahi
 * likha jata aur video "failed / Aap ne rok diya" hi rehti hai — warna GitHub ke run rokne se pehle ke chand second
 * mein video wapas "running" ho jati. (Likhai parh kar likhti hai: jo nishan robot ke parhne ke BAAD laga woh phir bhi
 * mit sakta hai — us surat mein kaam ka nishan bachta hai aur guards.closeRun usi se wajah wapas likhta hai.)
 */
async function setStep(id, name, patch) {
  return S.patchVideo(id, (v) => {
    if (patch.status === 'running' && v.stopped_at) return;
    v.steps[name] = { ...(v.steps[name] || {}), ...patch };
    if (patch.status === 'running') {
      delete v.steps[name].budget; // pichhli dafa characters kam the (guards.budgetStuck): ab qadam dobara chal raha hai
      v.step = name;
      v.status = 'running';
    }
  });
}
const noteStep = (id, name) => async (stage, text) => setStep(id, name, { note: `${stage}: ${text}` });
/** Qadam ka waqt log ke liye: "3.2 min" */
const minutes = (ms) => `${(Math.max(0, Number(ms) || 0) / 60e3).toFixed(1)} min`;

/** Telegram aur job ka jumla jab script malik ki manzoori ka intezar kare */
const REVIEW_NOTE = 'Script tayyar hai — dashboard (Today) par parh kar "Approve script" dabayein. Approve ke baad hi awaaz banegi.';
/**
 * Script ban gayi aur malik ki manzoori nahi (Contract 3): video "review" par, step "script" — awaaz se pehle, koi paisa
 * nahi laga. Isi script ke liye pehli dafa poochha ja raha ho to Telegram ("Script tayyar hai — approve karein") aur
 * asked_at. edits (malik ki "Edit line") rehti hain. Wapas: record (status 'review') — make() yahin khatam.
 */
async function askReview(video, settings) {
  // make() record ko pehle "running" karta hai, is liye status nahi, asked_at dekhte hain ("Rewrite script" review mitata hai)
  const first = !video.review?.asked_at;
  const now = new Date().toISOString();
  const v = await S.patchVideo(video.id, (x) => {
    x.status = 'review';
    x.step = 'script';
    x.error = '';
    const r = x.review || {};
    x.review = { ...r, asked_at: first ? now : r.asked_at, approved_at: '', by: '', hash: '', edits: Array.isArray(r.edits) ? r.edits : [] };
  });
  const chars = G.voiceNeed(v, settings);
  log(`script: manzoori ka intezar (${v.script?.lines?.length || 0} lines, awaaz ke ≈ ${chars} characters) — awaaz nahi bani, koi paisa nahi laga`);
  if (first) await notify('review', v, { chars, usd: require('./lib/voice').estVoiceUsd(chars) });
  return v;
}

/**
 * SEO banao; na ban sake aur video ka pichhla SEO mojood ho (dobara bani video: script wohi hai) to wohi rakho.
 * 2026-12-08: clips badal kar video theek ban gayi, lekin Gemini ka free quota khatam tha — sirf SEO ke AI jawab ki
 * wajah se poori video "failed" dikhi, jab ke us ke titles, description aur thumbnails pehle se theek the.
 * same = rakha hua SEO isi script ka hai (lib/seokeep.js plan). Script badal gayi ho ("Rewrite script") to pichhla SEO
 * purani script ka hai (titles, chapters, Shorts ka matn) — woh kabhi nahi rakha jata: plainFn(e) (steps/seo.js makeSeo
 * sirf script se, AI ke baghair) nayi script ka saada SEO banata hai; woh bhi na bane, ya pehli dafa ho aur plainFn na
 * ho, to ghalti upar (video "failed", seo se Retry muft hai).
 */
async function seoOrKeep(video, makeFn, same = true, plainFn = null) {
  try {
    return await makeFn();
  } catch (e) {
    if (same && video.seo?.titles?.length) {
      log(`seo: naya SEO nahi bana (${e.message}) — pichhle titles, description aur thumbnails rakhe gaye`);
      return video.seo;
    }
    if (!plainFn) throw e;
    try {
      return await plainFn(e);
    } catch (e2) {
      log(`seo: script se saada SEO bhi nahi bana (${e2.message})`);
      throw e;
    }
  }
}

/**
 * Clips ya render se dobara ("Re-render", "Replace clip"), aur "Redo voice" jab awaaz wahi rahegi (guards.onOldVoice:
 * phir purani files hi lagti hain), se PEHLE, record chhoone se pehle: video ki pehli awaaz ki
 * file sach mein khulti hai? 2026-12-14 ki jaanch: 12-08, 12-10 aur 12-12 ki teen videos ki awaaz purane Vercel Blob
 * mein band hai (har link 403). Un par render har line ki jagah khamoshi rakh kar bina awaaz ki video "ready" kar deta
 * aur asli video ka link mit jata; "Replace clip" un ki sab lines ki clips bhi naye sire se chunta.
 * Ek chhoti request (guards.voiceFilesWhy → files.peekUrl): 403 / 404 = inkaar. Dashboard ne record "queued" kar ke
 * qadam khaali kiye the to pehle wali haalat (video.undo, guards.keepUndo) wapas — kuch nahi badalta. Network ki ghalti /
 * waqt khatam = rok nahi (render khud koshish karta hai: lib/render.js voiceHoles). Store khul jaye to link khulta hai aur
 * rok khud hat jati hai. Dashboard ki API yahi jaanch record "queued" karne se PEHLE karti hai (api/index.js
 * refuseLockedVoice); yeh robot wali us ke peeche ki rok hai (laptop / GitHub se seedha chala kaam, ya API ko jawab na mila).
 */
async function needVoiceFiles(video, peek = peekUrl) {
  const { why, status, url } = await G.voiceFilesWhy(video, peek);
  if (!why) return;
  await S.patchVideo(video.id, (v) => {
    if (v.status !== 'queued') return; // robot seedha chala (dashboard ka hukm nahi): record ko kisi ne chhua hi nahi
    const was = v.undo;
    delete v.undo;
    if (was && ['ready', 'approved', 'published', 'failed', 'review'].includes(was.status)) Object.assign(v, { status: was.status, step: was.step, error: was.error, stopped_at: was.stopped_at, steps: was.steps });
    else Object.assign(v, { status: 'failed', error: why });
  });
  log(`awaaz ki jaanch: ${String(url).slice(0, 90)} → ${status} — kaam nahi hua, record pehle jaisa`);
  throw new UserError(why, 409);
}

/** Ek video poori banao (jo qadam ho chuke, chhor do; --from <step> se wahan se dobara) */
async function make(videoId, { from = '', voiceChecked = false, quietClips = false } = {}) {
  let video = await S.getVideo(videoId);
  if (!video) throw new UserError(`Video ${videoId} nahi mili.`);
  // "Stop" robot ke is video ko haath lagane se pehle hi dab chuka ho (storage ki jaanch / safai ke dauran): record ko
  // "running" nahi karte aur pehle wali haalat (undo) nahi mitate — tayar video waisi hi rehti hai jaisi thi
  await G.stopIfAsked(JOB, video.id);
  // Ek video par do run kabhi saath nahi (money review 2026-12-15, finding 5): pehle is kaam par video ka nishan (dashboard
  // aur doosra run isi se dekhte hain), phir dekho isi video par koi aur kaam to nahi chal raha ya qataar mein — ho to yeh
  // run record ko haath lagaye baghair ruk jata hai. Pehle dono chalte: awaaz do dafa, aur ek run ki adhoori awaaz doosre
  // ki poori par. Dono bilkul ek lamhe shuru hon to dono rukte hain (owner ka Retry phir chalta hai) — dono kabhi nahi.
  // Laptop / check ka seedha make() (koi kaam nahi) yeh nahi dekhta.
  if (JOB) {
    await Sys.patchJob(JOB, { video_id: video.id }).catch(() => {});
    if (await Sys.videoBusy(video.id, JOB)) throw new UserError(TWO_RUNS, 409);
  }
  const settings = await S.getSettings();
  const start = from ? STEPS.indexOf(from) : -1;
  G.needVoiceDone(video, from); // "Re-render" / "Redo SEO" awaaz ke baghair: chupke se awaaz nahi banti
  // Purani awaaz par dobara chalna (clips / render se, ya "Redo voice" jab awaaz wahi rahegi aur purani files hi lagengi)
  // aur un files ka storage band: record chhoone se pehle inkaar (guards.onOldVoice)
  if (G.onOldVoice(video, from, settings) && !voiceChecked) await needVoiceFiles(video);
  let mine = ''; // record par is run ka run_url (neeche, record "running" karte waqt)
  const fns = {
    research: async (v) => ({ research: await research(v, settings) }),
    // script ke foran baad clip check (lib/clipfit.js): jis line ki nayi clip nahi woh line dobara — awaaz se pehle (2026-12-21)
    script: async (v) => ({ script: await clipFit(v, await writeScript(v, settings), settings) }),
    // "n/t lines" sirf dashboard ke liye hai: database ka ek jhatka is likhai par aaye to qadam na toote (awaaz ke
    // qadam mein is se ab tak ki paid recording zaya ho jati thi — 2026-12-14 ki jaanch). Sirf record hi mit gaya ho
    // (dashboard se Delete: patchVideo ka UserError 404) to qadam rukta hai, warna baqi takes ke paise bekaar lagte.
    // Doosra callback (keep): takes ke paise lagne ke baad kuch toote to jo lines rakhi ja chuki hain woh pehle record
    // par likhi jati hain (audio.partial) — agli dafa sirf baqi lines ke paise lagte hain (steps/voice.js makeVoice).
    // HAR take se pehle dashboard ka "Stop" dekha jata hai (beforeTake; money review 2026-12-15, finding 3, aur doosri
    // jaanch F4: pehli take se pehle bhi — akeli Short ki ekli take bhi). Pehle robot poori awaaz bana kar clips se pehle
    // rukta tha (~7,000 characters "Stop" ke baad bhi). Ab jo take ban rahi thi woh mehfooz hoti hai (har take ke baad
    // record par) aur agli shuru nahi hoti; "Retry" sirf baqi lines record karta hai. Awaaz poori ho jaye to clips se
    // pehle stopIfAsked rokta hai. redo: "Redo voice" (from voice) — poori awaaz chune hue model ki ho tabhi rakhi jati hai.
    voice: async (v) => ({
      audio: await makeVoice(
        v,
        settings,
        async (n, t) => {
          await setStep(v.id, 'voice', { note: `${n}/${t} lines` }).catch((e) => {
            if (e.user) throw e;
          });
        },
        // Doosra run is video par aa gaya (run_url badla) ya awaaz ka qadam poora likha ja chuka: kuch nahi likhte, aur
        // UserError par takes ruk jati hain (steps/voice.js save) — ek run ki adhoori awaaz doosre ki poori par na aaye
        // (money review 2026-12-15, finding 5)
        (audio) =>
          S.patchVideo(v.id, (x) => {
            if (x.steps?.voice?.status === 'done' || (x.run_url || '') !== mine) throw new UserError(TAKEN, 409);
            x.audio = audio;
          }),
        {
          redo: from === 'voice',
          beforeTake: async () => {
            if (await Sys.jobStopped(JOB).catch(() => false)) throw new UserError(Sys.STOP_JOB, 409);
          },
        },
      ),
    }),
    // manzar: AI tasveerein + jagah ki photos + ayat / hadees / naam ke card (steps/visuals.js, package B 2026-12-18)
    // clips, phir har quiz ke har option (jaanwar) ki apni chalti clip (lib/quizclips.js forScript → visuals.quizzes):
    // sab milein to us quiz ke options likhai ke dabbe nahi, chalte khane hain (render.js panels). Na milein → purana
    // quiz look; video phir bhi banti hai. Lambi video aur akeli Short dono.
    visuals: async (v) => {
      const visuals = await pickVisuals(v, (n, t) => setStep(v.id, 'visuals', { note: `${n}/${t} lines` }).catch(() => {}), settings);
      return { visuals: await require('./lib/quizclips').forScript(v, visuals).catch((e) => (log('quiz clips: nahi chuni ja sakin —', String(e.message).slice(0, 200)), visuals)) };
    },
    render: async (v) => ({ render: await renderAll(v, settings, noteStep(v.id, 'render'), ACTION === 'selftest') }),
    // script wohi ho to owner ke faisle aur likhai rehte hain (steps/seo.js seoStep); naye titles sirf "Redo SEO" (from seo) par.
    // SEO na bane: script wohi ho to pichhla SEO; script badli ho ya pehli dafa ho to sirf script se (pichhli script ka kabhi nahi)
    seo: async (v) => {
      const opts = { redo: from === 'seo', scriptNew: start >= 0 && start <= STEPS.indexOf('script') };
      return { seo: await seoOrKeep(v, () => seoStep(v, settings, opts), Keep.plan(v, opts).same, (e) => makeSeo(v, settings, { fallback: true, ai: false, why: e.message })) };
    },
  };
  // Akeli Short (record par kind: 'short'): wahi chhe qadam, lekin research, script, render aur seo Short ke apne
  // (steps/short.js). Awaaz aur clips ka code wahi hai. Is liye Retry, Redo voice aur Replace clip is par bhi chalte hain.
  const short = S.isShort(video);
  if (short) {
    Object.assign(fns, {
      research: async (v) => ({ research: await Short.research(v, settings) }),
      script: async (v) => {
        const r = await Short.writeScript(v, settings);
        // clips kam: ghalti ke saath script jati hai (lib/needclips.js) — topic (r.idea) bhi, warna woh kho jata
        const script = await clipFit(v, r.script, settings).catch((e) => {
          if (e.clips && r.idea) e.clips.idea = r.idea;
          throw e;
        });
        return { ...r, script };
      }, // { script, idea }: apne likhe topic ki category script se bharti hai
      render: async (v) => ({ render: await Short.render(v, settings, noteStep(v.id, 'render'), ACTION === 'selftest') }),
      seo: async (v) => ({ seo: await Short.seo(v, settings, { redo: from === 'seo' }) }),
    });
  }
  const dataKey = { research: 'research', script: 'script', voice: 'audio', visuals: 'visuals', render: 'render', seo: 'seo' };
  const started = await S.patchVideo(video.id, (v) => {
    v.status = 'running';
    v.error = '';
    v.stopped_at = ''; // pichhli dafa "Stop" hua tha to woh nishan ab nahi
    delete v.wait; // Cloudflare ki muft tasveeron ka intezar (wait 'neurons') khatam: ab dobara chal rahi hai
    delete v.wait_until;
    delete v.undo; // robot ne kaam shuru kar diya: "Stop" ab video ko pehle wali haalat mein wapas nahi le ja sakta
    if (RUN_URL) v.run_url = RUN_URL;
  });
  mine = started.run_url || ''; // awaaz ki likhai (keep) isi se pehchanti hai ke record ab bhi is run ka hai
  await Sys.patchJob(JOB, { video_id: video.id, detail: `${short ? 'Short: ' : ''}${video.idea?.title_roman || ''}`.slice(0, 140) }).catch(() => {});
  for (const [i, name] of STEPS.entries()) {
    video = await S.getVideo(videoId);
    // awaaz: adhoori awaaz (audio.partial) 'done' nahi — qadam phir chalta hai aur sirf baqi lines banti hain (guards.voiceDone)
    const done = name === 'voice' ? G.voiceDone(video) : video.steps[name]?.status === 'done' && video[dataKey[name]];
    if (done && (start < 0 || i < start)) continue;
    // Script ki manzoori (Contract 3, Settings → Review, default ON): awaaz se PEHLE malik har line parhta hai. Manzoor na
    // ho to video "review" par rukti hai — koi awaaz, koi paisa nahi; "Approve script" (api) make(id, { from: 'voice' })
    // chalata hai. from 'voice' = malik ka apna hukm (Approve / Redo voice). selftest (nakli, muft) kabhi nahi rukta.
    if (name === 'voice' && G.approvalOn(settings) && ACTION !== 'selftest' && from !== 'voice' && !G.scriptApproved(video)) return askReview(video, settings);
    // aage ke qadam purane ho gaye
    if (start >= 0 && i >= start) await S.patchVideo(video.id, (v) => STEPS.slice(i).forEach((n) => (v.steps[n] = {})));
    await G.stopIfAsked(JOB, video.id); // dashboard se "Stop": agla qadam shuru nahi hota
    log(`== ${name} (${video.id})`);
    const t0 = Date.now();
    const now = await setStep(video.id, name, { status: 'running', at: new Date().toISOString(), error: '', note: '' });
    // "Stop" ka nishan isi lamhe video par laga (upar ki jaanch ke baad): setStep ne qadam "running" nahi likha — qadam shuru bhi nahi hota
    if (now?.stopped_at) throw new UserError(Sys.STOP_JOB, 409);
    try {
      // characters kam hon to awaaz shuru hi nahi hoti (aur "awaaz ka hisaab" ki pehli log line: meter awaaz se pehle).
      // budget.sent = jo characters ElevenLabs ko jayenge (pehle wali awaaz chale to 0); budget.usage = us waqt ka meter
      const budget = name === 'voice' ? await G.needVoiceBudget(video, settings, undefined, { redo: from === 'voice' }) : null;
      const patch = await fns[name](video);
      // Awaaz waqai record hui: record par likho kitne characters gaye aur kab (audio.sent, audio.made_at). ElevenLabs ka
      // meter der se (ghanton tak) chalta hai, is liye agle 3 ghante mein jo bhi awaaz ka hisaab ho (kisi bhi record ka)
      // woh in characters ko bhi "baqi" se ghatata hai (guards.lateVoice). Pehle wali awaaz chali ho (kuch nahi
      // bheja) to yeh dono waise hi rehte hain jaise the. makeVoice khud yeh dono likhta hai (adhoori awaaz par bhi,
      // har take ke saath ginti — steps/voice.js); yahan sirf tab jab us ne na likhe hon.
      const recorded = Boolean(patch.audio && Number(patch.audio.sent) > 0 && patch.audio.made_at);
      if (budget?.sent && patch.audio && !recorded) patch.audio = { ...patch.audio, sent: budget.sent, made_at: new Date().toISOString() };
      // Awaaz: record ab bhi is run ka hai? (wahi jaanch jo takes ki likhai — keep — karti hai.) makeVoice ki aakhri likhai
      // TAKEN par '' de kar awaaz wapas kar deti hai; pehle yahan woh awaaz doosre run ke record par likh di jati (doosri
      // jaanch 2026-12-15, F7). Ab kuch nahi likhte: TAKEN upar jata hai aur catch bhi kuch nahi likhta.
      await S.patchVideo(video.id, (v) => {
        if (name === 'voice' && (v.run_url || '') !== mine) throw new UserError(TAKEN, 409);
        Object.assign(v, patch);
        if (['script', 'visuals'].includes(name)) delete v.need_clips; // clips mil gayi: purani "Clips chahiye" fehrist khatam
      });
      await setStep(video.id, name, { status: 'done', ms: Date.now() - t0, note: '' });
      // Likha hua waqai record par hai? 2026-12-22, pehli asli Short: visuals likhe gaye, phir ek purani parhai par bani
      // likhai ne unhein mita diya — render ko koi clip na mili aur poori video kaali bani (db.js ka sync token ab yeh
      // rokta hai; yeh doosri hifazat hai). Na mile to dobara likho; teen dafa na ho to qadam nakam — kaali video nahi.
      const key = dataKey[name];
      for (let k = 0; patch[key] && k < 4; k++) {
        const chk = await S.getVideo(video.id);
        if (chk?.[key] && chk.steps?.[name]?.status === 'done') break;
        if (k === 3) throw new Error(`${name} ka nateeja database mein nahi tika (3 koshishein). Dobara "Retry" dabayein.`);
        log(`KHABARDAR: ${name} ka nateeja record par nahi mila (koshish ${k + 1}) — dobara likh rahe hain`);
        await new Promise((r) => setTimeout(r, 500 * (k + 1)));
        await S.patchVideo(video.id, (v) => {
          if (name === 'voice' && (v.run_url || '') !== mine) throw new UserError(TAKEN, 409);
          Object.assign(v, patch);
          v.steps[name] = { ...(v.steps[name] || {}), status: 'done', ms: Date.now() - t0, note: '' };
        });
      }
      log(`== ${name} (${video.id}) done · ${minutes(Date.now() - t0)}`); // har qadam ke minute (drawer bhi steps[name].ms dikhata hai)
      if (name === 'voice') {
        const after = await Sys.voiceUsage(true).catch(() => null); // dashboard ka "Voice credits" taza
        // doosri log line (meter awaaz ke baad): sirf maloomat — meter der se chalta hai, yeh number kharcha nahi
        if (budget?.sent) G.meterNote({ sent: recorded ? Number(patch.audio.sent) : budget.sent, before: budget.usage, after });
      }
    } catch (e) {
      log(`!! ${name} failed:`, e.message);
      log(`== ${name} (${video.id}) failed · ${minutes(Date.now() - t0)}`);
      // record ab doosre run ka hai (awaaz ki likhai ne dekha): us par is run ki nakami nahi likhte — woh run apni haalat likhta hai
      if (e.message === TAKEN) throw e;
      // dashboard se "Stop" ke baad qadam toota (run rokte waqt, ya rukne se pehle): yeh nakami nahi, wajah "Aap ne rok diya" hi rahe
      const stopped = await Sys.jobStopped(JOB).catch(() => false);
      // characters kam hone par ruka (e.budget: guards.needVoiceBudget): qadam par nishan, taake roz ka run jaane ke yeh
      // video characters ka intezar kar rahi hai (guards.budgetStuck) — kisi aur wajah se ruki awaaz yeh nishan nahi pati
      let budget = e.budget && !stopped ? { budget: { ...e.budget, at: new Date().toISOString() } } : {};
      // ElevenLabs ne khud mana kiya (402 "credits khatam", awaaz beech mein): yeh bhi characters ki rok hai — wahi nishan,
      // zaroorat = sirf baqi lines (jo ban chuki woh record par: audio.partial). Pehle nishan nahi lagta tha: video na
      // ruki gini jati na poori hoti, aur agle video-din nayi video poore paison par banti (money review 2026-12-15, finding 9)
      if (!stopped && !e.budget && name === 'voice' && e.status === 402) {
        const rec = await S.getVideo(video.id).catch(() => null);
        const q = await G.quotaBudget(rec || video, settings).catch(() => null);
        if (q) {
          budget = { budget: { ...q, at: new Date().toISOString() } };
          log(`awaaz: ElevenLabs ne characters khatam kahe — video characters ka intezar karegi (baqi ${q.need} characters${q.over ? '; poore plan se bhi zyada: intezar nahi' : ''})`);
        }
      }
      await setStep(video.id, name, { status: 'failed', ms: Date.now() - t0, error: stopped ? Sys.stopText(video) : e.message, ...budget });
      await S.patchVideo(video.id, (v) => {
        v.status = 'failed';
        v.error = stopped ? Sys.stopText(v) : `${name}: ${e.message}`;
        if (stopped) v.stopped_at = v.stopped_at || new Date().toISOString();
        // clips kam thin: kaunsi lines, kitni clips, links aur AI ki likhai — dashboard ka "Clips chahiye" (lib/needclips.js)
        if (!stopped && e.clips) v.need_clips = NeedClips.build(v, e.clips);
        // Cloudflare ki aaj ki muft tasveerein khatam (steps/visuals.js: e.wait 'neurons', e.until = agli 00:00 UTC): agla
        // roz ka run ise wahin se poora karta hai, aur yeh "do dafa" (resumed) ki ginti mein nahi aata (guards.dailyPlan)
        if (!stopped && e.wait) {
          v.wait = String(e.wait);
          v.wait_until = String(e.until || '');
        }
      });
      if (stopped) throw new UserError(Sys.STOP_JOB, 409);
      if (e.wait === 'neurons') await notify('info', `${video.idea?.title_roman || video.id}: ${G.HOLD_NEURONS}`);
      else if (!(quietClips && e.clips)) await notify('failed', video, name, e.message); // quietClips: robot abhi doosra mauzu azmaega (autoShort)
      throw e;
    }
  }
  video = await S.patchVideo(videoId, (v) => {
    v.status = 'ready';
    v.step = 'done';
    v.ready_at = new Date().toISOString();
  });
  // Short topic ko "ban chuka" nahi karti: wohi topic suggested list mein rehta hai aur us par lambi video ban sakti hai
  if (!short) await S.markDone(video.idea?.title_roman);
  await notify('ready', video);
  if (settings.mode === 'auto' && ACTION !== 'selftest') {
    log('auto mode: publish');
    await Publish.publish(video, settings);
    await notify('published', await S.getVideo(videoId));
  }
  return video;
}

/**
 * Malik ki apni script ("Paste your script", 2026-12-20): API ne matn db "own:<id>" mein rakha (dispatch ke inputs
 * chhote hote hain). Category / idea us ke title se (topics ka wohi sawal jo apne topic par), title malik ka; matn
 * video record par (own_script) — script ka qadam (steps/script.js ownScript) usi se lines banata hai.
 */
async function startOwn(key, date = todayPK()) {
  const own = await db.get(key);
  if (!own?.text) throw new UserError('Aap ki script nahi mili (purani ho gayi). Dobara paste karein.');
  const pack = await findIdeas({ date, customTopic: own.title });
  const idea = { ...pack.ideas[0], title_roman: own.title, own: true };
  await G.stopIfAsked(JOB);
  await takeDay(date);
  const v = await S.createVideo({ date, idea, source: 'own' });
  await S.patchVideo(v.id, (x) => {
    x.own_script = { title: own.title, text: own.text, at: own.at || '' };
  });
  await db.del(key);
  return S.getVideo(v.id);
}

/** Idea se nayi video record */
async function startFromIdea({ ideaId, topic, idea = null, date = todayPK(), source = 'daily' }) {
  if (String(ideaId || '').startsWith('own:')) return startOwn(ideaId, date);
  if (idea) {
    // queue se aaya poora idea
  } else if (ideaId) {
    const packs = await db.getMany((await db.keys('ideas:')).map((k) => k));
    idea = packs.flatMap((p) => p?.ideas || []).find((i) => i.id === ideaId) || null;
    if (!idea) throw new UserError('Yeh idea nahi mila (purana ho gaya). Naye ideas dhoondein.');
  } else {
    const pack = await findIdeas({ date, customTopic: topic });
    idea = pack.ideas[0];
  }
  await G.stopIfAsked(JOB); // topic dhoondte hue "Stop" dab gaya: naya record nahi banta, purani video "replaced" nahi hoti
  await takeDay(date); // usi din ki purani (ready/failed) video ko replace karo
  return S.createVideo({ date, idea, source });
}

/**
 * Us din ki jagah ek aur video le rahi hai (nayi, ya characters ki wajah se ruki hui jo ab poori hogi): us din ki purani
 * video (ready / failed) "replaced". keepId = jo video khud us din ki ban rahi hai (use nahi chherte). Upload ho chuki /
 * approve ho chuki video ko bhi nahi; aur jis par robot kaam kar raha ho us par inkaar (409): chalti video ko "replaced"
 * kar ke doosri shuru nahi karte.
 */
async function takeDay(date, keepId = '') {
  const old = await S.videoForDate(date);
  if (!old || old.id === keepId || ['published', 'approved'].includes(old.status)) return;
  if (await Sys.videoBusy(old.id, JOB)) throw new UserError(G.TODAY_BUSY, 409);
  await S.patchVideo(old.id, (v) => {
    v.replaced = true;
  });
}

/**
 * guards.dailyPlan ka 'carry': kisi aur din ki video jo characters kam hone par ruki thi, nayi video ki jagah poori hoti
 * hai. Us ki research aur script ban chuki hain; sirf awaaz se aage ka kaam baqi hai. Woh is din ki video ban jati hai
 * (date badalti hai, pehli tareekh date_was mein rehti hai), is liye is din koi doosri video nahi banti: roz ka run din
 * mein do dafa chalta hai, aur doosra run "aaj ki video pehle se hai" dekhta hai.
 */
async function carryOver(stuck, date) {
  await G.stopIfAsked(JOB); // "Stop" dab chuka ho: kisi video ko "replaced" nahi karte, ruki hui video ko nahi chherte
  await takeDay(date, stuck.id);
  // adhoori awaaz wali video (guards.partialStuck, characters ki rok nahi): yeh bhi "wahin se dobara" hai aur ginti mein
  // aata hai (resumed) — do dafa ke baad robot ise khud nahi chalata, warna har video-din yahi ruki video chalti
  const partial = !G.budgetStuck(stuck) && G.partialStuck(stuck);
  const why = partial ? `adhoori awaaz (${(stuck.audio.lines || []).filter((a) => a && a.url).length} lines rakhi hain, sirf baqi lines ke characters lagenge)` : 'characters aa gaye';
  log(`roz ki video: ${why} — nayi video ki jagah ruki hui video ${stuck.id} wahin se poori hoti hai${stuck.date === date ? '' : ` (${stuck.date} ki thi, ab ${date} ki video)`}; is din nayi video nahi banegi`);
  await S.patchVideo(stuck.id, (v) => {
    if (partial) v.resumed = (v.resumed || 0) + 1;
    if (v.date === date) return;
    v.date_was = v.date_was || v.date;
    v.date = date;
  });
  return make(stuck.id);
}

/**
 * Akeli Short ka naya record (kind: 'short'). Topic: suggested list ka idea (ideaId), poora idea (idea), ya apna likha
 * topic. Schedule se bahar: us din ki lambi video ko "replaced" nahi karta, aur apne likhe topic ke liye naye ideas
 * nahi dhoondta (findIdeas us din ki suggested list badal deta hai) — topic jaisa likha waisa hi research ko jata hai,
 * us ki category script ka qadam bharta hai.
 */
async function startShort({ ideaId = '', topic = '', idea = null, style = '', date = todayPK() } = {}) {
  let source = 'idea';
  let ownKey = '';
  let own = null; // malik ki apni likhi hui Short (dashboard: "Paste your script" → Create Short; steps/short.js writeOwn)
  if (!idea && String(ideaId).startsWith('own:')) {
    own = await db.get(ideaId);
    if (!own?.text) throw new UserError('Aap ki script nahi mili (purani ho gayi). Dobara paste karein.');
    topic = require('./lib/ownshort').parseOwn(own.text, own.title).title;
    ownKey = ideaId;
    ideaId = '';
  }
  if (!idea && ideaId) {
    idea = await Trend.ideaById(ideaId);
    if (!idea) throw new UserError('Yeh idea nahi mila (purana ho gaya). Naye ideas dhoondein.');
  }
  if (!idea) {
    const title = String(topic || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!title) throw new UserError('Short ka topic likhein ya list se chunein.');
    idea = { id: `s-${uid(3)}`, title_roman: title, title_en: title, category: '', kind: 'evergreen', angle: '', why_now: '', hook: '', search_terms: [], score: 0, custom: true, ...(own ? { own: true } : {}) };
    source = own ? 'own' : 'custom';
  }
  await G.stopIfAsked(JOB); // record banne se pehle "Stop" dab gaya (storage ki jaanch ke dauran): naya record nahi banta
  idea = require('./lib/segments').withStyle(idea, style); // malik ka chuna hua andaz (dashboard: Create Short); khaali = Auto
  const v = await S.createVideo({ date, idea, source, kind: 'short' });
  if (!own) return v;
  await S.patchVideo(v.id, (x) => {
    x.own_script = { title: idea.title_roman, text: own.text, at: own.at || '' };
  });
  await db.del(ownKey);
  return S.getVideo(v.id);
}

/**
 * Robot ki apni roz ki Short (malik 2026-12-30: "wild mai ai khud he wo video ya shorot dhond kr bnaye"). Sirf jab
 * settings.auto_short.on (Ideas page ka switch; shuru mein band — har Short ~850 characters leti hai). Mauzu: aaj ki
 * "Trending in the USA" fehrist ka sab se upar wala (lib/trending.js). Muft clip na mile to agla mauzu, AUTO_TRIES tak;
 * dono par na mile to pehla mauzu malik se clips maangta hai (dashboard: "Clips needed"). Upload malik ka Publish hi karta hai.
 * Nahi banti jab: Paused, aaj ban chuki, AUTO_WAITING Shorts upload ka intezar kar rahi hon, characters kam, ya run ka waqt kam.
 * Kabhi throw nahi karta sirf "Stop" par. Wapas { video_id, note }.
 */
const AUTO_TRIES = 2;
const AUTO_WAITING = 3;
const AUTO_MIN_LEFT = 45 * 60e3; // ek Short ~15 minute; awaaz ki aakhri had (jobDeadline) se itna pehle
async function autoShort(settings, date, pack, io = {}) {
  if (settings.auto_short?.on !== true) return { video_id: '', note: '' };
  const no = (why) => (log(`khud ki Short: aaj nahi — ${why}`), { video_id: '', note: `Robot ki apni Short aaj nahi bani: ${why}` });
  if (settings.schedule?.paused) return no('schedule Paused hai.');
  if ((await S.getRun(date).catch(() => null))?.auto_short) return { video_id: '', note: '' }; // aaj ban chuki
  const waiting = (await S.listVideos(40)).filter((v) => S.isShort(v) && !v.replaced && ['ready', 'approved'].includes(v.status) && !v.youtube?.video_id);
  if (waiting.length >= AUTO_WAITING) return no(`${waiting.length} Shorts pehle se bani hui hain, pehle un par Publish dabayein.`);
  const end = require('./lib/core').jobDeadline();
  if (end && end - Date.now() < AUTO_MIN_LEFT) return no('is run mein waqt kam reh gaya, kal banegi.');
  const usage = await (io.usage || (() => Sys.voiceUsage(true)))().catch(() => null);
  const cost = G.costInfo(settings, usage, G.lateChars(await S.listVideos(40)));
  if (cost.left == null) return no('awaaz ke characters ka number nahi mila (ElevenLabs), is liye robot ne khud kuch kharch nahi kiya.');
  if (cost.enough_short === false) return no(`awaaz ke characters kam hain (${cost.left} baqi, ek Short ko ~${cost.short} chahiyen).`);
  const Seg = require('./lib/segments');
  const ideas = (pack?.ideas || []).slice(0, AUTO_TRIES).map((i) => Seg.withStyle(i, Seg.styleFor(i))); // andaz topic ke hisab se
  if (!ideas.length) return no(pack?.note || 'koi mauzu nahi mila.');
  await G.waitForShort({ myJob: JOB });
  const makeIt = io.make || make;
  const tried = [];
  for (const idea of ideas) {
    await G.stopIfAsked(JOB);
    const v = await S.createVideo({ date, idea, source: 'auto', kind: 'short' });
    await S.setRun(date, { auto_short: v.id }); // din mein ek hi, chahe yeh ruk bhi jaye (awaaz do dafa na bane)
    log(`khud ki Short: "${idea.title_en}" (America: ${idea.trend?.views || 0} views, ${idea.trend?.days || 0} din)`);
    try {
      const done = await makeIt(v.id, { quietClips: true });
      // pehla mauzu clips par ruka tha: us ka khaali record chhup jaye (awaaz nahi bani thi, kuch zaya nahi)
      for (const id of tried) await S.patchVideo(id, (x) => (x.replaced = true)).catch(() => {});
      return { video_id: v.id, note: `Robot ne khud Short banayi: "${idea.title_en}"${done?.status === 'review' ? ' (script aap ki manzoori ke intezar mein)' : ' — dekh kar Publish dabayein'}.` };
    } catch (e) {
      if (e.message === Sys.STOP_JOB) throw e;
      if (!e.clips) return no(`"${idea.title_en}": ${String(e.message).slice(0, 200)}`);
      tried.push(v.id);
    }
  }
  for (const id of tried.slice(1)) await S.patchVideo(id, (x) => (x.replaced = true)).catch(() => {});
  await S.setRun(date, { auto_short: tried[0] });
  const first = await S.getVideo(tried[0]).catch(() => null);
  if (first && !io.make) await notify('failed', first, 'script', first.error || 'clips chahiye');
  return no(`"${ideas[0].title_en}" ki muft clips nahi milin. "Clips needed" mein clips dein.`);
}

/**
 * Roz ka kaam. date sirf test deta hai (tools/check.js); robot hamesha aaj ka din leta hai.
 *
 * Script EK DIN PEHLE (malik ka faisla, 2026-12-18): roz subah ka run (~6 baje PKT) KAL ki video ki research + script
 * banata hai jab kal upload ka din ho (video ki date = upload ka din). Script approval ON (default) ho to script ban kar
 * video "review" par rukti hai — malik din mein kabhi bhi "Approve script" dabaye, video usi waqt banti hai. OFF ho to
 * poori video ek din pehle. Upload ke din: video abhi bhi review mein ho to Telegram par yaad-dihani; us din ki video
 * hai hi nahi (kal ka run nakam, ya schedule abhi badla) to pehle wahi banti hai (purana raasta). schedule.day_before:
 * false = sirf usi din (purane tests; Settings mein nahi dikhta).
 * Hifazat wahi: ek run-din mein ek hi NAYI video (made_new), ruki hui video awaaz ke baad zyada se zyada do dafa wahin
 * se, kabhi doosri paid awaaz nahi; Cloudflare ke neurons par ruki video (wait 'neurons') agle run mein wahin se — do
 * dafa ki ginti ke baghair.
 */
async function daily(date = todayPK()) {
  let settings = await S.getSettings();
  const tomorrow = addDays(date, 1);
  // Paused, aap ki roki hui video, characters kam, koi aur video abhi ban rahi ho, ya us din ki video do dafa khud dobara
  // chal kar bhi ruki rahi → is run mein us din ki video nahi banti ('' = koi rok nahi, ya us din ki video pehle se hai);
  // baqi kaam (safai, stats) chalta hai
  // Rok parhi hi na ja sake (database ka jhatka, code ki ghalti) to rok BAND rehti hai: is run mein roz ki video nahi
  // banti, wajah ka jumla kaam par (guards.holdFailed). Pehle '' milta tha — har rok chupke se hat jati aur paid video
  // ban jati (money review 2026-12-15, finding 8). Din ka agla run dobara dekhta hai.
  // Kal ki video ke liye bhi wahi rok, aur aaj ka "Stop" kiya hua roz ka run (run.stopped) us par bhi lagta hai.
  const holdFor = async (day) =>
    S.isVideoDay(settings, day)
      ? G.holdDaily(settings, day, { myJob: JOB, ...(day === date ? {} : { run: await S.getRun(date) }) }).catch((e) => (log('rok ki jaanch nahi ho saki', e.message), G.holdFailed(e)))
      : '';
  // EK hi faisla, do hisson mein: rok (holdFor → guards.holdReason) tay karti hai ke yeh run us din ki video par kaam kar
  // bhi sakta hai ya nahi; kar sakta ho to guards.dailyPlan tay karta hai kya (main ki 2026-12-14 wali jaanch): 'skip'
  // ban chuki / ban rahi hai · 'review' script malik ki manzoori ke intezar mein (awaaz kabhi khud nahi) · 'resume' awaaz
  // par ya us ke baad ruki thi (characters kam hone par ruki bhi): nayi nahi banti, wahi video wahin se dobara (do dafa
  // tak; neurons wali ginti ke baghair) · 'wait' do dafa chal kar bhi ruki, ya aap ne roki thi: robot khud kuch nahi karta
  // · 'later' Cloudflare ke neurons abhi wapas nahi aaye · 'carry' kisi aur din ki video jo characters ka intezar kar rahi
  // thi (ya jis ki adhoori awaaz rakhi hai: guards.partialStuck), is din ki video ban kar wahin se poori hoti hai · 'new'
  // nayi video. (us din ki video = state.videoForDate: akeli Short is mein nahi ginti) · 'hold' ruki hui video ka pata
  // hi na chala: is run mein kuch nahi. Ruki hui video ka pata na chale (database ka jhatka) to 'hold': nayi video NAHI
  // banti — warna intezar wali video (characters ya adhoori awaaz) chhor kar naye paise lagte (finding 8 ka doosra hissa)
  const dayPlan = async (day) => {
    const video = await S.videoForDate(day);
    let waiting = null;
    try {
      waiting = await G.budgetWaiting(video);
    } catch (e) {
      log('ruki hui video', e.message);
      return { video, waiting: null, plan: 'hold', why: G.holdFailed(e) };
    }
    return { video, waiting, plan: G.dailyPlan(video, waiting) };
  };
  const before = await S.getRun(date).catch(() => null); // is din ka pichhla run (din mein do dafa chalta hai)
  let madeNew = before?.made_new || ''; // is run-din mein pehle hi shuru hui nayi video (ek din mein ek hi)
  /**
   * Ek din (aaj, ya kal = upload ka din) ki video ka kaam: rok, faisla, kaam. Wapas { made, hold, plan }.
   * first: aaj ka din (jaisa pehle tha). Kal ke din par nayi video tabhi jab is run-din mein koi nayi shuru na hui ho.
   */
  const dayWork = async (day, hold, first) => {
    const label = day === date ? 'aaj ki video' : `kal (${day}) ki video`;
    // Akeli Short abhi ban rahi ho to pehle woh poori ho, phir video (rok nahi, sirf baari: guards.waitForShort — Short
    // kabhi din ki video ko chhurwati nahi). Intezar sirf tab jab yeh run video banane ya dobara chalane wala ho.
    // Intezar ke dauran haalat badal sakti hai (aap ne Paused kiya, video par Retry dabaya): is liye rok dobara dekhi jati hai.
    if (!hold && ['new', 'carry', 'resume'].includes((await dayPlan(day)).plan) && (await G.waitForShort({ myJob: JOB }))) {
      settings = await S.getSettings();
      hold = await holdFor(day);
    }
    if (hold) return { made: null, hold, plan: 'hold' };
    const { video: existing, waiting, plan, why } = await dayPlan(day);
    let made = null;
    try {
      if (plan === 'hold') {
        hold = why;
      } else if (plan === 'skip') log(`${label} pehle se hai: ${existing.id} (${existing.status})`);
      else if (plan === 'review') {
        log(`${label} ${existing.id}: script malik ki manzoori ka intezar kar rahi hai — awaaz nahi banti`);
        if (day === date && existing.review?.reminded !== date) {
          // upload ka din aa gaya aur script abhi approve nahi hui: phone par yaad-dihani (din mein ek dafa)
          await notify('review_reminder', existing);
          await S.patchVideo(existing.id, (x) => {
            x.review = { ...(x.review || {}), reminded: date };
          }).catch((e) => log('review', e.message));
        }
      } else if (plan === 'wait' || plan === 'later') {
        // (aam taur par yeh wajah upar "hold" ban kar aati hai — guards.holdReason: HOLD_STOPPED / HOLD_TRIED / HOLD_NEURONS.
        // Yahan tabhi pahunchte hain jab rok parhi na ja saki; tab bhi na dobara, na nayi video, aur kaam par wohi jumla)
        hold = G.holdReason({ settings, today: existing }) || (plan === 'later' ? G.HOLD_NEURONS : G.HOLD_TRIED);
        log(`${label} ${existing.id} "${existing.step}" par ruki hai aur robot use abhi khud nahi chalata (${plan === 'later' ? 'Cloudflare ke neurons kal' : existing.stopped_at ? 'aap ne roki thi' : 'do dafa dobara chal kar bhi ruki'}): nayi video bhi nahi banti`);
      } else if (plan === 'resume') {
        await needStorage();
        await G.stopIfAsked(JOB); // "Stop" dab chuka ho: ginti nahi barhti, video ko nahi chherte
        const neurons = existing.wait === 'neurons'; // tasveeron ke muft neurons par ruki thi: ginti mein nahi
        const n = (existing.resumed || 0) + (neurons ? 0 : 1);
        await S.patchVideo(existing.id, (x) => {
          x.resumed = n;
        });
        log(`${label} ${existing.id} "${existing.step}" par ruki thi — nayi nahi banti, wahi video wahin se dobara (${neurons ? 'neurons wapas aa gaye, ginti ke baghair' : `${n}/2`})`);
        made = await make(existing.id);
      } else if (!first && madeNew) {
        log(`is din ek nayi video (${madeNew}) pehle hi shuru ho chuki — ${label} kal ke run mein banegi (ek din mein ek hi nayi video)`);
      } else if (plan === 'carry') {
        // Rok hat chuki hai (characters aa gaye, ya un ka number maloom nahi): nayi video ki jagah woh video poori hoti
        // hai jo characters ka intezar kar rahi thi, aur is din doosri nahi banti. Queue ka topic agle video-din ke liye rehta hai.
        await needStorage();
        madeNew = waiting.id;
        await S.setRun(date, { made_new: waiting.id });
        made = await carryOver(waiting, day);
      } else {
        await needStorage(); // storage band ho to topic queue mein hi rahe aur awaaz na bane
        // pehle woh topic jo aap ne queue mein rakha; warna robot khud chunta hai. Topic queue se tabhi nikalta hai jab
        // video ka record ban jaye: run beech mein ruke ya "Stop" ho (topic dhoondne mein ek minute lagta hai) to topic gum na ho
        const next = (await Sys.getQueue().catch(() => []))[0] || null;
        const v = await startFromIdea({ date: day, source: next ? 'queue' : 'daily', idea: next?.idea || null, topic: next && !next.idea ? next.title : '' });
        if (next) await Sys.queueRemove(next.id).catch((e) => log('queue', e.message));
        madeNew = v.id;
        await S.setRun(date, { made_new: v.id });
        made = await make(v.id);
      }
    } catch (e) {
      // Cloudflare ki aaj ki muft tasveerein khatam (make() ne record par wait 'neurons' likha): yeh run ki nakami nahi
      if (e.wait !== 'neurons') throw e;
      hold = G.HOLD_NEURONS;
      log(`${label}: ${hold}`);
    }
    return { made, hold, plan };
  };
  let hold = await holdFor(date);
  await S.setRun(date, { started_at: new Date().toISOString(), run_url: RUN_URL, action: 'daily' });
  try {
    // Vercel Blob (1 GB) par 7 din; GitHub par jagah ki hadd nahi, is liye 30 din — owner ko dekhne aur upload karne ka waqt mile.
    // GitHub par jo video ban chuki lekin YouTube par nahi gayi (ready / approved) us ki files umar se nahi hatti (guards.cleanupMatch).
    const removed = await cleanup('videos/', STORE === 'github' ? 30 : 7, await G.cleanupMatch(STORE).catch(() => () => false)).catch((e) => (log('cleanup', e.message), []));
    if (removed.length) {
      log(`cleanup: ${removed.length} purani files hat gayin`);
      await S.forgetFiles(removed).catch((e) => log('cleanup', e.message)); // dashboard toota hua player na dikhaye
    }
    const vday = S.isVideoDay(settings, date);
    let res = { made: null, hold: '', plan: '' };
    if (vday) {
      res = await dayWork(date, hold, true);
      hold = res.hold;
    } else {
      log('aaj video ka din nahi; sirf Shorts');
      const n = await Publish.scheduleLeftoverShorts(settings, date).catch((e) => (log('shorts', e.message), 0));
      if (n) log(`${n} Shorts schedule hue`);
    }
    // Ruke hue video-din par bache hue Shorts schedule nahi hote (main jaisa: woh sirf un dinon ke liye hain jo video
    // ke din nahi). Us din ki video baad mein ban sakti hai (Retry, characters aa gaye, doosra kaam khatam) aur apne
    // Shorts unhi waqton par lagati hai — do Shorts ek hi waqt par na lagen.
    if (hold) log(`aaj ki video is run mein nahi bani: ${hold}`);
    // Kal upload ka din ho to kal ki script AAJ (malik ka faisla): sirf jab aaj ka din apni jagah theek ho (aaj video ka
    // din nahi, ya aaj ki video ban chuki / ban rahi / manzoori ke intezar mein) aur is run ne aaj koi video nahi chalayi
    let next = { made: null, hold: '', plan: '' };
    const early = settings.schedule?.day_before !== false;
    if (early && !res.made && !hold && (!vday || ['skip', 'review'].includes(res.plan)) && S.isVideoDay(settings, tomorrow)) {
      next = await dayWork(tomorrow, await holdFor(tomorrow), false);
      if (next.hold) log(`kal (${tomorrow}) ki video is run mein shuru nahi hui: ${next.hold}`);
    }
    const made = res.made || next.made;
    await updateAnalytics().catch((e) => log('analytics', e.message));
    // America mein is waqt kya chal raha hai (muft): Ideas page ki fehrist roz taza; switch ON ho to pehle mauzu par Short
    const trend = await Trend.findTrending({ settings, videos: await S.listVideos(60).catch(() => []), date });
    const auto = await autoShort(settings, date, trend).catch((e) => {
      if (e.message === Sys.STOP_JOB) throw e;
      log('khud ki Short', e.message);
      return { video_id: '', note: '' };
    });
    await S.setRun(date, { finished_at: new Date().toISOString(), ok: true, video_id: made?.id || '' });
    // Ruka hua din kamyabi nahi: kaam "done" hi rehta hai (robot ne apna kaam kiya) lekin nishan (held) aur wajah (note)
    // ke saath — Activity aur Today dono dikhate hain (main → finishJob; /api/state jobs[].held, today.hold).
    // Script manzoori ke intezar mein: rok nahi, sirf note (Today par "Script waiting for approval").
    const notes = [hold ? `Aaj ki video nahi bani. ${hold}` : '', next.hold ? `Kal (${fmtDate(tomorrow)}) ki video shuru nahi hui. ${next.hold}` : '', made?.status === 'review' ? REVIEW_NOTE : '', auto.note].filter(Boolean);
    return { job_note: notes.join(' '), held: Boolean(hold || next.hold), video_id: made?.id || auto.video_id || '', status: made?.status || '' };
  } catch (e) {
    await S.setRun(date, { finished_at: new Date().toISOString(), ok: false, error: e.message });
    throw e;
  }
}

async function brand() {
  const F = require('./lib/ffmpeg');
  const R = require('./lib/render');
  const { downloadTo } = require('./lib/files');
  F.need();
  const settings = await S.getSettings();
  await withTmp(async (dir) => {
    const fonts = await F.fonts();
    let logoFile = '';
    let logoFix = '';
    if (settings.channel.logo_url) logoFile = await downloadTo(settings.channel.logo_url, path.join(dir, 'logo' + (/\.svg/i.test(settings.channel.logo_url) ? '.svg' : '.png'))).catch(() => '');
    if (!logoFile) {
      // Logo ka link nahi khula (2026-12-14: purana Vercel Blob band) ya logo laga hi nahi: repo wala logo (brand/logo.*).
      // Use storage mein rakh kar setting mein likh do, taake dashboard, thumbnails aur videos sab ek hi logo dekhen.
      const local = ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => require('fs').existsSync(f));
      if (local) {
        logoFile = local;
        logoFix = await putFile(`brand/logo-${Date.now().toString(36)}${path.extname(local)}`, `file:${local}`).catch((e) => (log('brand logo', e.message), ''));
      }
    }
    const logo = await R.logoPng(dir, logoFile, 512);
    const mark = await R.logoMark(dir, logoFile, 512); // video ke kone wala gol logo
    await R.makeIntro(dir, { logo, mark, name: settings.channel.name, tagline: settings.channel.tagline, out: 'intro.mp4', font: fonts.bold });
    await R.makeOutro(dir, { logo, mark, name: settings.channel.name, tease: settings.channel.end_tease, out: 'outro.mp4', font: fonts.bold });
    // File ka naam wahi rehta hai (chalti hui video bhi naya hi uthaye), lekin link mein ?v=<waqt>: browser 30 din
    // purani copy yaad rakhta hai — is ke baghair dashboard purana intro dikhata raha (2026-12-08).
    const stamp = Date.now();
    const intro_url = `${await putFile('brand/intro.mp4', `file:${path.join(dir, 'intro.mp4')}`, 'video/mp4')}?v=${stamp}`;
    const outro_url = `${await putFile('brand/outro.mp4', `file:${path.join(dir, 'outro.mp4')}`, 'video/mp4')}?v=${stamp}`;
    // Shorts ka end card (khara, outro ki zubaan mein), dono qismon ka; jo na bane us ki setting khaali = purana saada card
    const ends = await shortEnds(dir, { logo, name: settings.channel.name, stamp });
    // Bismillah ka card aur teen namoone ke card (ayat, hadees, naam): sirf dekhne ke liye (har video apne card khud banati hai)
    // Hacky Tips: Bismillah aur ayat / hadees ke namoone nahi banate (Islami hissa hata, 2026-12-21)
    await S.saveSettings({ channel: { intro_url, outro_url, short_end_url: ends.video, short_end_solo_url: ends.solo, brand_at: new Date().toISOString(), ...(logoFix ? { logo_url: logoFix } : {}) } });
    // chand frames ki tasveerein (video khole baghair design dekhne ke liye)
    for (const f of (await require('fs').promises.readdir(dir)).filter((x) => /^brand_preview_.+\.jpg$/.test(x)).sort()) {
      log(`brand preview: ${await putFile(`brand/preview/${stamp}-${f.replace('brand_preview_', '')}`, `file:${path.join(dir, f)}`, 'image/jpeg')}`);
    }
    if (mark) log(`brand preview: ${await putFile(`brand/preview/${stamp}-mark.png`, `file:${mark}`, 'image/png')}`);
    log(`brand: Hacky Tips look (bulb, brush, paper plane; kaala, peela #FFC814, safed) — naam settings se: "${settings.channel.name}"`);
    log(`brand: intro/outro ban gaye — logo ${logoFix ? `repo wala (${logoFix})` : logoFile ? settings.channel.logo_url : '(nahi, sirf naam)'} | ${intro_url} | ${outro_url}`);
    log(`brand: Short ke end card — lambi video wali Shorts: ${ends.video || 'NAHI BANA (saada card)'} | akeli Short: ${ends.solo || 'NAHI BANA (saada card)'}`);
  });
}

/**
 * Short ke end card (brandfx.shortEnd, 1080x1920, ~3.4 sec) bana kar storage mein rakho: { video, solo } → link
 * (?v=<stamp>, browser purani copy na dikhaye) ya '' jab na bana. Line card mein hi likhi hai (brandfx.SHORT_END_LINES),
 * is liye har qisam ki apni file. Kuch bhi fail ho to '' aur log mein KHABARDAR: Short phir purana saada card lagati hai.
 * brand action dono banata hai; selftest sirf woh qisam jo us ka render jorega (prefix alag, asli files na badlein).
 */
async function shortEnds(dir, { logo, name, stamp, kinds = ['video', 'solo'], prefix = 'brand/short-end' }) {
  const out = { video: '', solo: '' };
  for (const kind of kinds) {
    try {
      const file = `short_end_${kind}.mp4`;
      await require('./lib/brandfx').shortEnd(dir, { logo, name, kind, out: file });
      out[kind] = `${await putFile(`${prefix}-${kind}.mp4`, `file:${path.join(dir, file)}`, 'video/mp4')}?v=${stamp}`;
    } catch (e) {
      log(`brand: KHABARDAR — Short ka end card (${kind}) nahi bana (${String(e.message).slice(0, 300)}) — Shorts purana saada card lagayengi`);
    }
  }
  return out;
}

/*
 * Naye look ke namoone (brand action aur selftest): Bismillah ka card (brandfx.bismillah, us ke preview frames) aur
 * teen card PNG → brand_preview_look_<qisam>.jpg. Ayat ka namoona Surah Al-Fatiha 1:1 (Bismillah — wohi harf jo
 * brandfx.BISMILLAH mein), Urdu tarjuma Fateh Muhammad Jalandhari; hadees ka card sirf kitab, number aur darja.
 */
const LOOK_SAMPLES = {
  ayah: { ref: '1:1', surah_no: 1, ayah_from: 1, ayah_to: 1, surah_name: 'Al-Fatiha', translator: 'Fateh Muhammad Jalandhari', urdu: '\u0634\u0631\u0648\u0639 \u0627\u0644\u0644\u06C1 \u06A9\u0627 \u0646\u0627\u0645 \u0644\u06D2 \u06A9\u0631 \u062C\u0648 \u0628\u0691\u0627 \u0645\u06C1\u0631\u0628\u0627\u0646 \u0646\u06C1\u0627\u06CC\u062A \u0631\u062D\u0645 \u0648\u0627\u0644\u0627 \u06C1\u06D2' },
  hadith: { book: 'bukhari', book_name: 'Sahih Bukhari', number: 1, grade: 'Sahih', grader: 'Imam Bukhari' },
  name: { name: 'Hazrat Yusuf (AS)', sub: 'Allah ke Nabi' },
};
async function lookPreviews(dir, { bismillah = true } = {}) {
  const B = require('./lib/brandfx');
  const sharp = require('sharp');
  if (bismillah) await B.bismillah(dir, { out: 'bismillah_preview.mp4' });
  const size = { w: B.W, h: B.H };
  const specs = { ayah: B.ayahSpec({ ...LOOK_SAMPLES.ayah, arabic: B.BISMILLAH }, size), hadith: B.hadithSpec(LOOK_SAMPLES.hadith, size), name: B.nameSpec(LOOK_SAMPLES.name, size) };
  for (const [kind, spec] of Object.entries(specs)) {
    const png = path.join(dir, `look_sample_${kind}.png`);
    const made = await B.cardPng(spec, png);
    await sharp(png).jpeg({ quality: 90 }).toFile(path.join(dir, `brand_preview_look_${kind}.jpg`));
    log(`selftest: look — ${kind} card "${spec.title}"${made.pango.length ? ` (Pango: ${made.pango.join(', ')})` : ''}${made.fallback.length ? ` KHABARDAR SVG se: ${made.fallback.join(', ')}` : ''} → brand_preview_look_${kind}.jpg`);
  }
  // Bismillah chaar tareeqon se (SVG / Pango, Amiri Quran / Amiri): harakat kis mein harf ke qareeb — dekh kar font chunein
  await B.bismCompare(dir).then(() => log('selftest: look — Bismillah ka muqabla (1 SVG Amiri Quran, 2 Pango Amiri Quran, 3 Pango Amiri, 4 SVG Amiri) → brand_preview_look_bismcheck.jpg'), (e) => log(`selftest: look — KHABARDAR Bismillah ka muqabla nahi bana: ${String(e.message).slice(0, 200)}`));
}

/**
 * selftest: AI tasveer jaisa shot (code se bani garm tasveer, asli planShot / runShot: harkat + garm rang + vignette) par
 * captions — sunehra naam, (AS) aur ﷺ (Amiri ka \\fn switch, render.js honorFont) → brand_preview_look_captions.jpg
 */
async function selftestCaptions(dir) {
  const R = require('./lib/render');
  const C = require('./lib/captions');
  const F = require('./lib/ffmpeg');
  const B = require('./lib/brandfx');
  const fonts = await F.fonts();
  Object.assign(fonts, await R.fxFont(fonts));
  const pic = path.join(dir, 'look_pic.png');
  const svg = `${B.open(1920, 1080)}<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B4A6B"/><stop offset="0.55" stop-color="#D9A55B"/><stop offset="1" stop-color="#5A3A1C"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#s)"/><circle cx="1400" cy="330" r="90" fill="#F6E3A1"/><path d="M0,820 Q480,700 960,800 T1920,760 L1920,1080 L0,1080 Z" fill="#3A2614"/></svg>`;
  await require('sharp')(Buffer.from(svg)).png().toFile(pic);
  const job = await R.planShot({ dir, src: { kind: 'image', file: 'look_pic.png', ai: true, warm: true }, dur: 3, out: 'look_shot.mp4', size: R.SIZES.wide, index: 0, font: fonts.bold });
  await R.runShot(job);
  const tl = [{ id: 'L1', start: 0, end: 3, text_roman: 'Hazrat Yusuf (AS) ne kaha, aur Rasool Allah \uFDFA ne farmaya', text_ur: '' }];
  await require('fs').promises.writeFile(path.join(dir, 'look_caps.ass'), C.buildAss(tl, { lang: 'roman', fontBold: fonts.boldFamily, capLong: fonts.capLong, honor: fonts.honor, fx: false }), 'utf8');
  await F.run(['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-t', '3', ...F.ENC_A, 'look_silence.m4a'], dir);
  await F.run(['-i', 'look_shot.mp4', '-i', 'look_silence.m4a', '-filter_complex', `[0:v]subtitles=look_caps.ass:fontsdir=${fonts.dir}[v]`, '-map', '[v]', '-map', '1:a', '-shortest', ...F.ENC_V(23), ...F.ENC_A, 'look_captions.mp4'], dir);
  await R.frameAt(dir, 'look_captions.mp4', 1.5, 'brand_preview_look_captions.jpg');
  log(`selftest: look — AI tasveer + captions (naam sunehra, (AS), ﷺ font ${fonts.honor || 'Amiri (system)'}) → brand_preview_look_captions.jpg`);
}

/** selftest ke liye: repo ka logo (brand/logo.*) brand action ki tarah 512 px PNG mein; na ho to '' (card sirf naam ke saath) */
async function selftestLogo(dir) {
  const local = ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => require('fs').existsSync(f));
  return local ? (await require('./lib/render').logoPng(dir, local, 512)) || '' : '';
}

async function reshoot(videoId, lineId) {
  const video = await S.getVideo(videoId);
  if (!video?.visuals) throw new UserError('Is video ke clips abhi bane nahi.');
  await G.stopIfAsked(JOB, videoId); // "Stop" pehle hi dab chuka ho: clip khaali nahi hoti, video waisi hi rehti hai jaisi thi
  G.needVoiceDone(video, 'visuals'); // awaaz ke baghair clip nahi badalti: line khaali karne se pehle hi inkaar
  await needVoiceFiles(video); // awaaz ki files band storage mein (12-14 se pehle ki videos): line khaali karne se pehle inkaar
  // lineId: ek line ("L29") ya kai, comma se ("L29,L34") — sab ek hi render mein badalti hain
  const ids = new Set(String(lineId || '').split(',').map((s) => s.trim()).filter(Boolean));
  await S.patchVideo(videoId, (v) => {
    delete v.undo; // clip hat rahi hai: ab "Stop" video ko pehle wali haalat mein wapas nahi le ja sakta
    for (const l of v.visuals.lines.filter((x) => ids.has(x.id))) {
      // line ke sab shots naye aayein
      // AI clip (from = us ki tasveer): tasveer bhi hat-ti hai, warna wahi tasveer aur wahi clip dobara aati
      l.rejected = [...new Set([...(l.rejected || []), l.url, ...(l.shots || []).flatMap((s) => [s.url, s.from])].filter(Boolean))];
      l.url = '';
      l.shots = [];
    }
  });
  return make(videoId, { from: 'visuals', voiceChecked: true });
}

/**
 * EK DAFA, sirf haath se (action "photos"; malik 2026-12-23: Amazon video ke eel hisse ki koi clip nahi, AI ke paise
 * nahi — "bs isi ko complete k liye images laga rhy … next bar images use ni krni"). Chuni hui lines par Commons ki
 * asli photos (lib/photofill.js: sirf CC0 / PD / CC BY, Gemini ki aankh), phir render + seo. Theek photos 3 se kam
 * hon to record nahi chhua jata. Dashboard par is ka koi button nahi.
 */
async function photoFill(videoId, lineId, term, { dry = false } = {}) {
  const video = await S.getVideo(videoId);
  if (!video?.visuals) throw new UserError('Is video ke clips abhi bane nahi.');
  await G.stopIfAsked(JOB, videoId);
  G.needVoiceDone(video, 'visuals');
  await needVoiceFiles(video);
  const have = new Set((video.visuals.lines || []).map((l) => l.id));
  const ids = String(lineId || '').split(',').map((s) => s.trim()).filter((x) => have.has(x));
  if (!ids.length) throw new UserError('Lines nahi mili (--line L58,L59).');
  if (!String(term || '').trim()) throw new UserError('Janwar ka naam chahiye (--topic "electric eel").');
  const PF = require('./lib/photofill');
  const photos = await PF.goodPhotos(String(term).trim());
  if (dry) return { job_note: `Sirf jaanch (dry): ${photos.length} theek photos — ${photos.slice(0, 12).map((p) => `${p.title} (${p.licence}, ${p.w}x${p.h}, ${p.quality}/10)`).join(' · ')}` }; // record nahi chhua
  if (photos.length < 3) throw new UserError(`Sirf ${photos.length} theek photos mili (kam az kam 3 chahiye) — video waisi hi hai.`);
  log(`photos: ${photos.length} theek photos, ${ids.length} lines par`);
  await S.patchVideo(videoId, (v) => {
    delete v.undo; // tasveerein lag gayi: ab "Stop" pehle wali haalat mein wapas nahi le ja sakta
    PF.apply(v, ids, photos, String(term).trim());
  });
  return make(videoId, { from: 'render', voiceChecked: true });
}

/**
 * EK DAFA, sirf haath se (action "clipfill"; malik 2026-12-23, Black panther Short: "kahi na kahi sy tou mil jyengy
 * dhndo"): janwar ke kai naamon par gehri talash (lib/clipfill.js: Pixabay ke 3 safhe + Commons, aankh sirf janwar
 * dekhti hai), theek clips chuni hui lines par (--line khaali = Short / video ki sab lines), phir render + seo. Theek
 * clips 3 se kam hon to record nahi chhua jata. --from dry: sirf talash + aankh. Dashboard par is ka koi button nahi.
 */
async function clipFill(videoId, lineId, topic, { dry = false } = {}) {
  const video = await S.getVideo(videoId);
  if (!video?.script?.lines?.length) throw new UserError(`Video ${videoId} nahi mili ya us ki script nahi.`);
  await G.stopIfAsked(JOB, videoId);
  G.needVoiceDone(video, 'visuals');
  await needVoiceFiles(video);
  const have = new Set(video.script.lines.map((l) => l.id));
  const ids = String(lineId || '').trim() ? String(lineId).split(',').map((s) => s.trim()).filter((x) => have.has(x)) : [...have];
  if (!ids.length) throw new UserError('Lines nahi mili (--line L1,L2).');
  const CF = require('./lib/clipfill');
  const clips = await CF.goodClips(topic);
  if (dry) return { job_note: `Sirf jaanch (dry): ${clips.length} theek clips — ${clips.slice(0, 12).map((c) => `${c.id} (${c.quality}/10)`).join(' · ')}` }; // record nahi chhua
  // poori video par 3 clips chahiyen; chuni hui lines (--line) par 1 bhi kaafi (2026-12-23: black panther ki asli kali clip sirf 1)
  const least = String(lineId || '').trim() ? 1 : 3;
  if (clips.length < least) throw new UserError(`Sirf ${clips.length} theek clips mili (kam az kam ${least} chahiye) — video waisi hi hai.`);
  log(`clipfill: ${clips.length} theek clips, ${ids.length} lines par`);
  await S.patchVideo(videoId, (v) => {
    delete v.undo; // clips lag gayi: ab "Stop" pehle wali haalat mein wapas nahi le ja sakta
    CF.apply(v, ids, clips, String(topic));
    v.steps.visuals = { ...(v.steps.visuals || {}), status: 'done', note: 'clipfill', error: '' };
  });
  // quiz ke khane (har option ki chalti clip) — aam visuals qadam ki tarah (make → quizclips.forScript); na banein to dabbe
  const now = await S.getVideo(videoId);
  const withQuiz = await require('./lib/quizclips').forScript(now, now.visuals).catch((e) => (log('quiz clips: nahi chuni ja sakin —', String(e.message).slice(0, 200)), now.visuals));
  if (withQuiz?.quizzes) {
    await S.patchVideo(videoId, (v) => {
      v.visuals = { ...v.visuals, quizzes: withQuiz.quizzes };
    });
  }
  return make(videoId, { from: 'render', voiceChecked: true });
}

/**
 * Bani hui Short mein quiz jorna (dashboard ka "Add quiz" → make --from quiz; steps/short.js addQuiz). Script ke shuru
 * mein ek nayi line aati hai aur awaaz "adhoori" likhi jati hai, phir wahi make(): awaaz (sirf nayi line record hoti
 * hai) → clips (sirf nayi line + quiz ke khane) → render. SEO (title, description) wahi rehta hai. Nayi line na ban sake
 * to record nahi chhua jata (main() "queued" Short ko pehle wali haalat mein wapas karta hai).
 */
async function addQuiz(videoId) {
  const video = await S.getVideo(videoId);
  if (!video) throw new UserError(`Video ${videoId} nahi mili.`);
  if (!S.isShort(video)) throw new UserError('Quiz sirf akeli Short mein jurta hai.');
  await G.stopIfAsked(JOB, videoId); // "Stop" pehle hi dab chuka ho: script nahi badalti
  await needVoiceFiles(video); // purani lines ki awaaz ki files khulni chahiyen: warna Short dobara nahi ban sakti
  const r = await Short.addQuiz(video, await S.getSettings());
  await S.patchVideo(videoId, (v) => {
    delete v.undo; // script badal gayi: ab "Stop" Short ko pehle wali haalat mein wapas nahi le ja sakta
    v.script = r.script;
    v.audio = r.audio;
    for (const n of ['voice', 'visuals', 'render']) v.steps[n] = {};
  });
  return make(videoId, { voiceChecked: true });
}

/**
 * Sirf thumbnails dobara (dashboard: "New thumbnails" → make --from thumbs). Wahi lafz (seo.thumbnails[].text), nayi
 * tasveerein asli clips se (lib/thumb.js realFrames). Koi AI, awaaz ya render nahi: muft. Video ki haalat wahi rehti hai.
 */
async function remakeThumbs(videoId, { dry = false } = {}) {
  const video = await S.getVideo(videoId);
  if (!video?.seo || !video.visuals) throw new UserError('Is video ka SEO / clips abhi bane nahi.');
  const old = video.seo.thumbnails || [];
  const texts = [0, 1, 2].map((i) => old[i]?.text || old[0]?.text || video.seo.titles?.[0] || '');
  const { thumbs, kept } = await require('./steps/seo').makeThumbs({ video, settings: await S.getSettings(), texts, keep: old, dry });
  if (kept || !thumbs.length) throw new UserError('Nayi thumbnails nahi ban sakin — pichhli wahi hain (log dekhein).');
  // dry ("--from thumbsdry"): sirf run ke artifact "thumbnails" mein — record, storage aur YouTube jaise the waise
  if (dry) {
    log(`thumbs (dry): ${thumbs.length} thumbnails sirf artifact mein — ${thumbs.map((t) => `${t.layout} "${t.text}"`).join(' | ')}`);
    return { id: videoId, thumbs: thumbs.length, dry: true };
  }
  await S.patchVideo(videoId, (v) => {
    v.seo.thumbnails = thumbs;
    if ((v.seo.chosen_thumb || 0) >= thumbs.length) v.seo.chosen_thumb = 0;
  });
  log(`thumbs: ${thumbs.length} nayi thumbnails (${thumbs.map((t) => t.layout).join(', ')}) — ${video.id}`);
  // video YouTube par ja chuki (Scheduled / Public): chuni hui nayi thumbnail wahan bhi (malik 2026-12-23)
  if (video.youtube?.video_id) {
    const r = await require('./steps/publish').sendThumb(await S.getVideo(videoId));
    return { id: videoId, thumbs: thumbs.length, job_note: r.ok ? `${thumbs.length} nayi thumbnails bani — chuni hui YouTube par bhi lag gayi. Doosri pasand ho to us par click karein: woh bhi YouTube par chali jayegi.` : `${thumbs.length} nayi thumbnails bani, lekin YouTube ne nahi li (${r.error}). Aksar wajah: channel ka phone verify nahi — youtube.com/verify, phir thumbnail par dobara click karein.` };
  }
  return { id: videoId, thumbs: thumbs.length };
}

async function selftest() {
  process.env.MOCK = '1';
  const mock = require('./lib/mock');
  const F = require('./lib/ffmpeg');
  // selftest nakli awaaz ki setting aur nakli video likhta hai: asli database par kabhi nahi (run.yml bhi tokens nahi deta)
  if (require('./lib/db').USE_REDIS) throw new UserError('selftest asli database par nahi chalta (KV tokens hata kar chalayein).');
  log(`selftest: ffmpeg ${F.available() ? 'OK' : 'NAHI'} (asli render ${F.available() ? 'hoga' : 'skip'})`);
  // "short-quiz": akeli Short jis ki pehli line quiz hai (jaanwar options) — chalte khanon (render.js panels) ka muft test
  // "short-tf": True or False? (sui wala paimana), "short-vs": Who Wins? (do khane) — har ek apne rang ke saath
  // lambi video ke quiz: "long-animal" (3 khane saath saath), "long-vs" (2 khane), "long-tf" (paimana)
  const LONG_TEST = { 'long-animal': ['4', 'animal'], 'long-vs': ['5', 'versus'], 'long-tf': ['6', 'truefalse'] }[OPT.topic];
  if (LONG_TEST) process.env.MOCK_QUIZ = LONG_TEST[0];
  const QUIZ_TEST = { 'short-quiz': ['1', 'quiz'], 'short-tf': ['2', 'truefalse'], 'short-vs': ['3', 'versus'] }[OPT.topic];
  if (QUIZ_TEST) process.env.MOCK_QUIZ = QUIZ_TEST[0];
  // "short-addquiz": quiz ke baghair bani Short, phir us mein quiz jorna (addQuiz: nayi line "L0", sirf us ki awaaz) — asli render
  if (OPT.topic === 'short' || OPT.topic === 'short-addquiz' || QUIZ_TEST) return selftestShort(mock, QUIZ_TEST ? QUIZ_TEST[1] : '', OPT.topic === 'short-addquiz'); // sirf akeli Short (lambi video nahi banti)
  const channel = {};
  const name = (await S.getSettings()).channel.name; // naam hamesha settings se (kabhi likha hua nahi)
  if (F.available()) {
    // Naya look (2026-12-18): bahar ka (Canva) intro ab nahi — video ka apna intro, Bismillah aur outro brandfx se bante
    // hain aur un ke preview frames (brand_preview_intro_*, _bismillah_*, _outro_*) artifact mein aate hain.
    // Shorts ka end card: asli brandfx (sharp + ffmpeg) se, brand action jaisa; video ki dono Shorts ise jorti hain
    // (renderShort). .tmp/selftest mein banta hai: card aur us ke preview frames artifact mein aate hain.
    await withTmp(async (dir) => {
      const ends = await shortEnds(dir, { logo: await selftestLogo(dir), name, stamp: Date.now(), kinds: ['video'], prefix: 'brand/selftest-short-end' });
      if (ends.video) channel.short_end_url = ends.video;
      // naye look ke card (ayat, hadees, naam) aur AI tasveer par captions: brand_preview_look_*.jpg
      await lookPreviews(dir, { bismillah: false }).catch((e) => log(`selftest: look — KHABARDAR card nahi bane: ${String(e.message).slice(0, 300)}`));
      await selftestCaptions(dir).catch((e) => log(`selftest: look — KHABARDAR captions ka frame nahi bana: ${String(e.message).slice(0, 300)}`));
    }, true);
  }
  await S.saveSettings({ voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' }, video: { length_min: 1 }, channel });
  const v = await S.createVideo({ date: todayPK(), idea: LONG_TEST ? { ...mock.IDEAS[0], segment: LONG_TEST[1] } : mock.IDEAS[0], source: 'selftest' });
  const out = await make(v.id);
  if (F.available()) await selftestShortFrame(out).catch((e) => log(`selftest: look — KHABARDAR Short ka frame nahi bana: ${String(e.message).slice(0, 200)}`));
  const summary = { id: out.id, status: out.status, lines: out.script?.lines.length, audio_sec: out.audio?.total_dur, visuals: out.visuals?.lines.filter((x) => x.url).length, shots: out.render?.shots, music: out.render?.music, intro_sec: out.render?.intro_dur, duration: out.render?.duration, size_mb: out.render?.size_mb, shorts: out.render?.shorts?.length, short_secs: out.render?.shorts?.map((s) => s.duration), short_end_card: channel.short_end_url ? 'brand wala' : 'NAHI BANA (saada)', titles: out.seo?.titles, thumbs: out.seo?.thumbnails?.length, final: out.render?.final_url };
  console.log('SELFTEST OK', JSON.stringify(summary, null, 1));
  return summary;
}

/**
 * selftest --topic short: akeli Short ka muft test (nakli AI/awaaz/clips, asli ffmpeg). Files .tmp/selftest mein rehti
 * hain: short_solo.mp4 (Short), ssolo_caps.ass (captions + bare number), frame_solo.jpg — run.yml inhein artifact mein rakhta hai.
 */
/** selftest: pehli Short ke end card ka frame (naya look) → brand_preview_look_short.jpg (.tmp/selftest) */
async function selftestShortFrame(out) {
  const dir = path.join(ROOT, '.tmp', 'selftest');
  const file = path.join(dir, 'short_1.mp4');
  if (!require('fs').existsSync(file)) return log('selftest: look — short_1.mp4 nahi mili (Short ka frame nahi)');
  const dur = (await require('./lib/ffmpeg').probe(file, dir)).dur || 0;
  await require('./lib/render').frameAt(dir, 'short_1.mp4', Math.max(0, dur - 1.2), 'brand_preview_look_short.jpg');
  log(`selftest: look — Short ka end card (${out.render?.shorts?.length || 0} Shorts) → brand_preview_look_short.jpg`);
}

async function selftestShort(mock, segment = '', thenQuiz = false) {
  // akeli Short ka end card ("Subscribe zaroor karein"): asli brandfx se, brand action jaisa; renderShort ise jorta hai
  const channel = {};
  if (require('./lib/ffmpeg').available()) {
    await withTmp(async (dir) => {
      const ends = await shortEnds(dir, { logo: await selftestLogo(dir), name: (await S.getSettings()).channel.name, stamp: Date.now(), kinds: ['solo'], prefix: 'brand/selftest-short-end' });
      if (ends.solo) channel.short_end_solo_url = ends.solo;
    }, true);
  }
  await S.saveSettings({ voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' }, channel });
  const v = await startShort({ idea: segment ? { ...mock.IDEAS[0], segment } : mock.IDEAS[0] }); // segment: quiz ki qism (lib/segments.js forVideo)
  let out = await make(v.id);
  if (thenQuiz) out = await addQuiz(v.id); // wahi Short dobara: shuru mein quiz, baqi lines / awaaz / clips wahi
  const summary = { id: out.id, kind: out.kind, status: out.status, lines: out.script?.lines.length, words: out.script?.words, voice_chars: out.script?.voice_chars, audio_sec: out.audio?.total_dur, visuals: out.visuals?.lines.filter((x) => x.url).length, shots: out.render?.shots, music: out.render?.music, duration: out.render?.duration, size_mb: out.render?.size_mb, numbers: out.render?.fx?.pops?.length, short_end_card: channel.short_end_solo_url ? 'brand wala' : 'NAHI BANA (saada)', title: out.seo?.titles?.[0], hashtags: out.seo?.hashtags, description: out.seo?.description, file: out.render?.shorts?.[0]?.url };
  console.log('SELFTEST OK', JSON.stringify(summary, null, 1));
  return summary;
}

/** make() script ki manzoori par ruka: kaam "done" hai, Activity ka note batata hai ke ab malik ki baari hai */
const reviewNote = (v) => (v?.status === 'review' ? { ...v, job_note: REVIEW_NOTE } : v);

/**
 * "quick": dashboard ka aik lamba hukm (Netlify par aik jawab sirf 10 s — api/index.js slowOnHost) yahan, wohi api handler
 * bina had chalta hai. Hukm db "quick:<nonce>" mein (--line). Yahan password ki zaroorat nahi (koi server nahi, sirf yeh run).
 */
async function quick() {
  const key = `quick:${OPT.line || ''}`;
  const t = OPT.line ? await db.get(key) : null;
  if (!t) throw new UserError('Yeh hukm nahi mila (1 din se purana?). Dashboard se dobara dabayein.');
  await db.del(key).catch(() => {});
  const { Readable } = require('stream');
  const handler = require('../api/index.js');
  const raw = t.m === 'POST' ? Buffer.from(JSON.stringify(t.body || {})) : Buffer.alloc(0);
  const req = Readable.from(raw.length ? [raw] : []);
  Object.assign(req, { method: t.m, url: `/api/${t.p}${t.q ? `?${t.q}` : ''}`, headers: { 'content-type': 'application/json', host: 'robot' } });
  const chunks = [];
  let ended;
  const done = new Promise((r) => (ended = r));
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, write: (c) => c != null && chunks.push(Buffer.from(c)), end: (c) => (c != null && chunks.push(Buffer.from(c)), ended()), on() {} };
  await handler(req, res);
  await done;
  let out = {};
  try {
    out = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {}
  if (res.statusCode >= 400) throw new UserError(out.error || `Nahi hua (${res.statusCode}).`);
  log(`quick: ${t.m} ${t.p} → ${res.statusCode}`);
  return { job_note: 'Ho gaya' };
}

async function work() {
  switch (ACTION) {
    case 'quick':
      return quick();
    case 'daily':
      return daily();
    case 'topics': {
      // pehle America ki chalti hui Shorts (khud kabhi nakam nahi hoti), phir lambi video ke ideas
      await Trend.findTrending({ settings: await S.getSettings(), videos: await S.listVideos(60) });
      return findIdeas({ customTopic: OPT.topic });
    }
    case 'make': {
      await needStorage(); // naya record banane aur purani video ko "replaced" karne se pehle
      const v = OPT.video ? await S.getVideo(OPT.video) : await startFromIdea({ ideaId: OPT.idea, topic: OPT.topic, source: OPT.idea ? 'idea' : OPT.topic ? 'custom' : 'manual' });
      if (!v) throw new UserError(`Video ${OPT.video} nahi mili.`);
      if (OPT.from === 'quiz') return reviewNote(await addQuiz(v.id)); // bani hui Short mein quiz (dashboard: "Add quiz")
      if (OPT.from === 'thumbs' || OPT.from === 'thumbsdry') return remakeThumbs(v.id, { dry: OPT.from === 'thumbsdry' }); // sirf thumbnails, asli clips se (dashboard: "New thumbnails"; thumbsdry = sirf dekhne ke liye)
      return reviewNote(await make(v.id, { from: OPT.from }));
    }
    case 'short': {
      // Akeli Short, schedule se bahar: us din ki video ko na rokti hai na us ki jagah leti hai (kind: 'short')
      await needStorage(); // storage band ho to na record bane na awaaz
      const v = OPT.video ? await S.getVideo(OPT.video) : await startShort({ ideaId: OPT.idea, topic: OPT.topic, style: /^style:/.test(OPT.line) ? OPT.line.slice(6) : '' }); // andaz "line" input mein aata hai ("style:versus"): run.yml mein naya input nahi chahiye
      if (!v) throw new UserError(`Video ${OPT.video} nahi mili.`);
      if (!S.isShort(v)) throw new UserError('Yeh Short nahi, lambi video hai. Is ke liye action "make" chalayein.');
      return reviewNote(await make(v.id, { from: OPT.from }));
    }
    case 'publish': {
      const v = await S.getVideo(OPT.video);
      if (!v || !['ready', 'approved', 'published'].includes(v.status)) throw new UserError('Video abhi tayar nahi.');
      const settings = await S.getSettings();
      const r = await Publish.publish(v, settings);
      await notify(r.mode === 'api' ? 'published' : 'kit', await S.getVideo(v.id));
      return r;
    }
    case 'reshoot':
      await needStorage(); // warna video ki awaaz download na hone par "ready" video "failed" ho jati hai
      return reshoot(OPT.video, OPT.line);
    case 'clipfill':
      // ek dafa ka kaam, sirf haath se (clipFill upar): dashboard ki fehrist mein jaan boojh kar nahi
      await needStorage();
      return reviewNote(await clipFill(OPT.video, OPT.line, OPT.topic, { dry: OPT.from === 'dry' }));
    case 'photos':
      // ek dafa ka kaam, sirf haath se (photoFill upar): dashboard ki fehrist mein jaan boojh kar nahi
      await needStorage();
      return reviewNote(await photoFill(OPT.video, OPT.line, OPT.topic, { dry: OPT.from === 'dry' })); // --from dry: sirf dhoondo + aankh, record nahi
    case 'analytics':
      return updateAnalytics();
    case 'yttest': {
      // YouTube page → Setup → "Private test upload" (lib/ytmodule.js): ffmpeg nahi chahiye
      const r = await require('./lib/ytmodule').testUpload({ listVideos: S.listVideos, getSettings: S.getSettings, saveSettings: S.saveSettings, downloadTo: require('./lib/files').downloadTo, withTmp });
      return { job_note: `Private test upload ho gaya: ${r.url}` };
    }
    case 'brand':
      return brand();
    case 'check': {
      // music ki apni copiyan (lib/music.js ensureCopies, 2026-12-17): site band ho to bhi agli video mein music
      if (!MOCK) await require('./lib/music').ensureCopies(require('os').tmpdir()).catch((e) => log('music: copiyan nahi bani —', e.message));
      const { failed } = await require('./steps/check').checkAll();
      if (failed.length) throw new UserError(`Yeh connection nahi chale: ${failed.join(', ')}. Dashboard → Settings → System mein wajah dekhein.`);
      return null;
    }
    case 'voicetest':
      return require('./steps/voicetest').voiceTest();
    case 'cliptest': {
      // Sirf dekhne ke liye: video ki har line ka manzar ka naqsha (qism, mehfooz prompt, jagah ki talash) log mein —
      // koi tasveer nahi banti, koi kharch nahi, kuch save nahi hota (steps/visuals.js scenePlan).
      const v = await S.getVideo(OPT.video);
      if (!v?.script) throw new UserError(`Video ${OPT.video} nahi mili ya us ki script nahi.`);
      await scenePlan(v);
      return null;
    }
    case 'selftest':
      return selftest();
    case 'demo':
      // Sirf haath se (GitHub → Actions): dashboard ki ijazat wali fehrist mein jaan boojh kar nahi. Muft: awaaz pehle se bani hai.
      return require('./steps/demo').demo({ from: OPT.from });
    default:
      throw new UserError(`Action "${ACTION}" nahi pehchana.`);
  }
}

/** Har run: job "running" → kaam → "done"/"failed" (dashboard ka Activity), aur robot ki sehat (keys, ffmpeg) */
/** GitHub se poochho: yeh run abhi chal raha hai ya khatam? { status, conclusion } ya null (pata nahi chala) */
async function githubRun(id, token) {
  const res = await fetch(`https://api.github.com/repos/${ENV.GITHUB_REPOSITORY}/actions/runs/${id}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'sad-e-alvi' } }).catch(() => null);
  return res && res.ok ? res.json() : null;
}

/**
 * Jo run beech mein ruk gaya (GitHub par cancel, 150 min ki had, runner band) woh apna job aur apni video "Running"
 * chhor jata hai — dashboard ghanton "chal raha hai" dikhata rehta hai. Har run ke shuru mein: jin job / video ka run
 * GitHub par khatam ho chuka hai unhein "failed" kar do (guards.closeRun: wajah "Aap ne rok diya" rehti hai agar us run
 * par "Stop" dabaya gaya tha). Jo run abhi chal raha hai, ya jis ka pata na chale, woh waisa hi rehta hai.
 * (2026-12-08: ek cancel ki hui run ne video aur job dono "Running" chhor diye the.)
 * Phir, GitHub ke token ke baghair bhi: jis video ko dashboard ke hukm ne "queued" kiya tha lekin robot us tak pahuncha
 * hi nahi (us ka koi chalta / qataar wala kaam nahi raha), woh pehle wali haalat mein wapas (guards.restoreUnstarted) —
 * warna roz ka run aaj ki tayar video ko "replaced" kar ke nayi banata. Yeh roz ke run (daily) se pehle chalta hai.
 * Wapas: kitni mari hui runs band huin.
 */
async function closeDeadRuns({ token = ENV.GH_RUN_TOKEN, me = RUN_URL, runState = githubRun } = {}) {
  let closed = 0;
  if (token) {
    const stuck = (x) => x.status === 'running' && x.run_url && x.run_url !== me;
    const urls = [...(await Sys.listJobs()).filter(stuck), ...(await S.listVideos(60)).filter(stuck)].map((x) => x.run_url);
    for (const url of [...new Set(urls)].slice(0, 8)) {
      const id = /\/runs\/(\d+)/.exec(url)?.[1];
      const run = id ? await runState(id, token) : null;
      if (run?.status !== 'completed') continue;
      await G.closeRun(url, run.conclusion);
      closed++;
      log(`safai: ruka hua run ${id} (${run.conclusion}) — us ka job / video "failed" kar diya`);
    }
  }
  const back = await G.restoreUnstarted();
  if (back.length) log(`safai: ${back.join(', ')} — hukm robot tak pahuncha hi nahi tha, video pehle wali haalat mein wapas`);
  return closed;
}

async function main() {
  // Keys page ki keys (db "keys", tale mein — lib/keys.js) sab se pehle: har value ka `::add-mask::` PEHLE, phir env
  // (sirf jahan env mein pehle se value na ho). Is se pehle koi log nahi, taake koi key GitHub ke log mein khuli na aaye.
  const keyLoad = await Keys.loadKeys().catch((e) => ({ secret: '', set: [], env: [], locked: [], error: e.message }));
  // Telegram ke "Dashboard kholein" link ke liye dashboard ka pata (dashboard khud db "app" mein likhta hai: api rememberAppUrl)
  if (!ENV.APP_URL) ENV.APP_URL = (await db.get('app').catch(() => null))?.url || '';
  log(`action=${ACTION} ${JSON.stringify(OPT)} mock=${MOCK} date=${todayPK()}`);
  log(Keys.loadNote(keyLoad));
  const track = ACTION !== 'selftest';
  if (track) {
    await Sys.saveHealth({ ffmpeg: require('./lib/ffmpeg').available(), run_url: RUN_URL, keystore: keyLoad }).catch((e) => log('health', e.message));
    // Kaam dashboard se roka ja chuka ho ("Stop") to robot kuch nahi karta. Dashboard "Stopping…" dikha raha ho (GitHub
    // ne run nahi roki thi) to ab kaam band likh do; video ko robot ne chhua nahi, woh waisi hi rehti hai jaisi thi.
    const mine = JOB ? (await Sys.listJobs().catch(() => [])).find((j) => j.id === JOB) : null;
    if (mine?.stopped) {
      if (mine.status === 'running') await Sys.finishJob(JOB, { ok: false }).catch(() => {});
      await G.markVideoStopped(OPT.video).catch(() => {});
      return log('rok: yeh kaam dashboard se rok diya gaya tha — robot ne kuch nahi kiya');
    }
    // video_id pehle lamhe se (--video): warna haath se chalaya hua "make --video <id>" chand second "nayi video shuru ho rahi hai" dikhta
    JOB = await Sys.startJob({ id: JOB, action: ACTION, detail: OPT.topic ? `${ACTION === 'short' ? 'Short: ' : ''}${OPT.topic}` : '', run_url: RUN_URL, video_id: OPT.video || '' }).catch((e) => (log('job', e.message), JOB));
    for (const m of await S.migrateSettings().catch((e) => (log('settings', e.message), []))) log(`settings: ${m}`);
    await closeDeadRuns().catch((e) => log('safai', e.message));
  }
  try {
    const out = await work();
    if (track) await Sys.finishJob(JOB, { ok: true, note: out?.job_note || '', held: Boolean(out?.held) }).catch(() => {});
    return out;
  } catch (e) {
    if (track) await Sys.finishJob(JOB, { ok: false, error: e.message }).catch(() => {});
    // Robot video ko haath lagane se pehle hi gir gaya (storage ki jaanch, awaaz ke baghair Re-render): dashboard ke hukm ne
    // jo video "queued" ki thi woh pehle wali haalat mein wapas — warna woh agle run tak "queued" dikhti rehti
    if (track) await G.restoreUnstarted().then((back) => back.length && log(`safai: ${back.join(', ')} — robot ne video ko chhua nahi, pehle wali haalat mein wapas`), () => {});
    // aap ne khud roka (dashboard ka "Stop"): yeh robot ki nakami nahi, is liye run laal ("failed") nahi dikhti
    if (track && e.message === Sys.STOP_JOB) return log('rok: dashboard se "Stop" — robot ruk gaya');
    throw e;
  }
}

if (require.main === module) {
  main()
    .then(() => {
      log('done');
      process.exit(0);
    })
    .catch((e) => {
      console.error('FAILED:', e.message);
      if (!e.user) console.error(e.stack);
      process.exit(1);
    });
}

// dailyPlan: roz ka run us din ki video ke saath kya kare — faisla guards.js mein hai (holdReason bhi wohi parhta hai)
module.exports = { make, autoShort, daily, dailyPlan: G.dailyPlan, startFromIdea, startShort, brand, reshoot, addQuiz, selftest, closeDeadRuns, seoOrKeep, setStep, STEPS };
module.exports.needVoiceFiles = needVoiceFiles; // tools/check.js (renderPreflight)
module.exports.shortEnds = shortEnds; // tools/check.js (Short ka end card)
module.exports.lookPreviews = lookPreviews; // tools/check-look.js (naye look ke namoone)
module.exports.LOOK_SAMPLES = LOOK_SAMPLES;
