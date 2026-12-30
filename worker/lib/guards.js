'use strict';
/**
 * guards.js — chhoti "rok" jo owner ka paisa aur waqt bachati hain (2026-12-14, dashboard ke audit se).
 * Robot (worker/run.js) aur dashboard ki API (api/index.js) dono yahi istemal karte hain.
 *
 *   A. Awaaz ke characters: script par jitne lagenge utne baqi na hon to awaaz shuru hi nahi hoti (needVoiceBudget);
 *      dashboard ka "Retry" / "Redo voice" / "Rewrite script" bhi record badalne se pehle yahi dekhta hai (needRetryBudget);
 *      dashboard ko sach batane ke liye costInfo (kitne baqi, ek video / ek Short par kitne). Hisaab sakht hai: jitne
 *      characters bheje jate hain (lafz + lehje ke tags) utne hi gine jate hain, ek ke badle ek — koi "hissa" / factor
 *      nahi. ElevenLabs ka meter DER SE (ghanton tak) chalta hai, is liye pichhle 3 ghante mein bani HAR awaaz (kisi bhi
 *      record ki) ke bheje hue characters "baqi" se ghata diye jate hain (lateVoice).
 *   B. Awaaz ke baghair "Re-render" / "Redo SEO" chupke se awaaz nahi banata (needVoiceDone);
 *      roz ki video tab nahi banti jab koi aur nayi video ban rahi ho (holdDaily).
 *   C. Schedule "Paused" (settings.schedule.paused): roz ki video nahi banti (holdReason / holdDaily). Wahi rok: jis
 *      din ki video ya roz ka run aap ne "Stop" se roka, aur jab ek video characters kam hone par ruki ho aur characters
 *      ab bhi us ke liye kam hon. Characters aate hi rok khud hat jati hai aur roz ka run pehle wahi video poori karta hai.
 *      Rok ke baad faisla dailyPlan ka hai: us din ki video ke saath kya karna hai (kuch nahi / wahin se dobara / ruki
 *      hui video ko is din ki video bana kar poora karna / nayi video).
 *   D. Jo video ban chuki lekin YouTube par nahi gayi us ki files umar ki wajah se nahi hatti (cleanupMatch).
 *   E. Dashboard ka "Stop": robot har qadam se pehle nishan dekhta hai (stopIfAsked), video par wajah likhi jati hai
 *      (markVideoStopped); robot ne video ko abhi chhua na ho to woh waisi hi rehti hai jaisi thi (keepUndo).
 *   F. Mari hui run ki safai: jo run GitHub par khatam ho chuki us ke kaam aur videos band (closeRun); jis video ka
 *      hukm robot tak pahuncha hi nahi woh pehle wali haalat mein wapas (restoreUnstarted).
 *   G. Purani awaaz par dobara chalna (Re-render, Replace clip, wahi awaaz wala Redo voice): pehli awaaz ki file band
 *      storage mein ho (403 / 404) to record chhoone se pehle inkaar (onOldVoice, voiceFilesWhy).
 *
 * Akeli Short (record par kind: 'short', steps/short.js) schedule se bahar hai. Us par A, B, D aur E waise hi lagte
 * hain jaise video par (wohi make(), wohi buttons; jumlon mein "Short" likha jata hai). C us par nahi lagta aur woh C
 * ko chherti bhi nahi: Short na "aaj ki video" ginti hai, na roz ki video ko rokti hai (holdReason), na Paused se
 * rukti hai. Sirf baari ka usool hai: nayi Short aur nayi video ek saath nahi bantin (dashboard: api/index.js
 * guardRun, 409; schedule se chalne wala roz ka run: waitForShort).
 */
const { UserError, MOCK, log, fmtDate, pkParts, sleep } = require('./core');
const S = require('./state');
const Sys = require('./system');
const { moodTag, estVoiceUsd, audioReusable, reusableLines } = require('./voice');
const { peekUrl, isBlobUrl } = require('./files'); // G. awaaz ki files band storage mein

/* ------------------------------------------------------- A. awaaz ka hisaab */

const CHARS_PER_MIN = 875; // 8-minute video ≈ 7,000 ElevenLabs characters (lafz + har line ka lehje wala tag)
// Ek akeli Short ka andaza: 100–120 Urdu lafz (~520 characters) + har line ka lehje wala tag (9–13 lines x ~30) ≈ 850.
// Number ek hi jagah hai (state.SHORT_EST_CHARS). Pehle yahan 700 tha — 8-minute wali video ke hisaab se nikala hua,
// jis mein lines lambi hoti hain aur tag ka hissa kam; Short ki lines chhoti hain, is liye tag ka hissa zyada.
const SHORT_CHARS = S.SHORT_EST_CHARS;
const textOf = (l) => (l ? l.text_ur || l.text_roman || '' : '');
const num = (n) => Number(n).toLocaleString('en-US');
/** Jumlon mein record ka naam: akeli Short "Short" hai, baqi sab "video" */
const nounOf = (v) => (S.isShort(v) ? 'Short' : 'video');

/** Is script ki awaaz par kitne characters lagenge: har line ke lafz + us ka lehje wala tag (woh bhi ElevenLabs ko jata hai) */
const scriptChars = (lines) =>
  (lines || []).reduce((n, l) => {
    const tag = moodTag(l.mood);
    return n + textOf(l).length + (tag ? tag.length + 1 : 0);
  }, 0);

/** Settings mein chuni hui lambai ki ek video par andazan kitne characters (sau tak gol) */
const videoChars = (settings) => Math.round(((Number(settings?.video?.length_min) || 8) * CHARS_PER_MIN) / 100) * 100;

/**
 * usage (db "usage") → kitne characters baqi. Number na ho to null.
 * strict: ElevenLabs ne abhi jawab nahi diya (error / purana number) to bhi null — robot purane number par video nahi rokta.
 */
function charsLeft(usage, strict = false) {
  if (!usage || !(Number(usage.limit) > 0)) return null;
  if (strict && (usage.error || usage.stale)) return null;
  return Math.max(0, Number(usage.limit) - (Number(usage.used) || 0));
}

/**
 * ElevenLabs ka meter DER SE chalta hai — ghanton tak; bill ek ke badle ek hota hai, lehje ke tags samait. Asli data
 * (2026-12-14): paid test ne 503 characters bheje; foran baad meter sirf 202 barha tha (13,349 → 13,551), aur teen
 * ghante baad taqreeban 524 — yani poore, tags samait. Do nateeje:
 *   1. hisaab sakht hi rehta hai (jitne characters bheje utne gine): "awaaz se pehle aur baad" ka farq kharcha NAHI hai.
 *      Us se koi "hissa" nahi nikala jata — awaaz ke foran baad woh ~0.4 parhta, hisaab dheela ho jata, video kam
 *      characters par shuru hoti aur characters beech mein khatam ho kar sab takes zaya hote.
 *   2. kisi aur paid awaaz ke baad liya gaya "baqi" ka number zyada dikhta hai (meter ne us ke characters abhi poore
 *      nahi gine). Is liye: pichhle METER_LATE.hours (3) ghante mein poori hui HAR awaaz (kisi bhi record ki, Short ki
 *      bhi; audio.made_at aur audio.sent — run.js make likhta hai) ke bheje hue characters "baqi" se ghata diye jate
 *      hain — zaroorat mein jode NAHI jate, baqi se ghat'te hain. Misaal: raat ko do Shorts (805 aur 798) bani, do
 *      ghante baad roz ki video (8,782): 1,603 ghata kar gina jata hai. Meter un mein se kuch gin bhi chuka ho to hisaab
 *      kuch hazaar characters zyada sakht rehta hai — yahi mehfooz taraf hai: ruki hui video ka kuch kharch nahi hota,
 *      beech mein characters khatam hon to bani hui (paid) takes zaya hoti hain.
 * MOCK mein (laptop, check, selftest) meter hilta hi nahi, is liye wahan yeh band hai (ms 0); tools/check.js ise khud kholta hai.
 */
const METER_LATE = { hours: 3, ms: MOCK ? 0 : 3 * 3600e3 };

/**
 * Pichhle METER_LATE.ms mein poori hui SAB awaazein (videos = taza records, Shorts samait; har record ki apni aakhri
 * awaaz): { chars (un ke bheje hue characters ka majmua), n (kitni awaazein), ids } — koi na ho to null.
 * Thora aage ka waqt bhi (do machinon ki ghari ka farq) taza hi gina jata hai.
 */
function lateVoice(videos, now = Date.now()) {
  if (!(METER_LATE.ms > 0)) return null;
  const fresh = (videos || []).filter((v) => {
    const age = now - Date.parse(v?.audio?.made_at || '');
    return Number(v?.audio?.sent) > 0 && age < METER_LATE.ms && age > -METER_LATE.ms;
  });
  return fresh.length ? { chars: fresh.reduce((n, v) => n + Number(v.audio.sent), 0), n: fresh.length, ids: fresh.map((v) => v.id || '?') } : null;
}
/** lateVoice ke characters (0 = kuch nahi) */
const lateChars = (videos, now) => lateVoice(videos, now)?.chars || 0;

/** "L baqi hain" — meter ke number (raw) se late ghata kar; kuch ghataya gaya ho to saaf likha jata hai ke meter kitne dikhata hai */
const leftSay = (raw, late = 0) =>
  `${num(Math.max(0, raw - late))} baqi hain${late > 0 ? ` (meter ${num(raw)} dikhata hai; pichhle ${METER_LATE.hours} ghante mein bani awaaz ke ${num(late)} characters us mein se ghata kar gine — meter der se update hota hai)` : ''}`;

/**
 * Dashboard (/api/state → cost): confirm aur notice mein asli number dikhane ke liye. Awaaz ke kharche ka yahi ek
 * thikana hai — ek video aur ek akeli Short dono ka (state.short_cost isi ka purana naam hai: { chars: short, usd: short_usd }).
 * video / short ANDAZE hain (video_estimate / short_estimate: button dabane se pehle ke liye — lambai x 875, yani 8
 * minute par 7,000, aur Short 850): robot ka hisaab script ke apne characters ginta hai, is liye script ban'ne ke baad
 * asli number videos[].voice_need hai (= script_chars). Koi "hissa" / factor nahi: jitne bheje jate hain utne hi lagte hain.
 * late: pichhle 3 ghante mein bani har awaaz ke characters, jo meter shayad abhi poore nahi dikhata (lateChars). left meter ka
 * apna number rehta hai (dashboard ka meter wahi dikhata hai); "kaafi hain?" (enough_*) late ghata kar — jaise robot ginta hai.
 */
function costInfo(settings, usage, late = 0) {
  const left = charsLeft(usage);
  const video = videoChars(settings);
  const now = left == null ? null : Math.max(0, left - late);
  return {
    left, // characters baqi (meter ka number); null = number nahi mila
    late, // pichhle 3 ghante mein bani har awaaz ke characters (meter der se update hota hai): robot left - late ginta hai. 0 = kuch nahi
    stale: Boolean(usage?.stale), // true = purana number (ElevenLabs ne abhi jawab nahi diya)
    at: usage?.at || '', // yeh number kab liya gaya
    reset_at: usage?.reset_at || '', // naye characters kab aate hain
    minutes: Number(settings?.video?.length_min) || 8,
    video, // chuni hui lambai ki ek video par andazan
    video_usd: estVoiceUsd(video),
    video_estimate: true, // andaza hai: asli number script ban'ne ke baad videos[].voice_need
    short: SHORT_CHARS, // ek akeli Short par andazan
    short_usd: estVoiceUsd(SHORT_CHARS),
    short_estimate: true,
    enough_video: now == null ? null : now >= video,
    enough_short: now == null ? null : now >= SHORT_CHARS,
  };
}

/**
 * Pehle wali awaaz hi chalegi (wahi awaaz, wahi model, wahi tareeqa, wahi lafz) → kuch kharch nahi hota. Usool yahan
 * nahi likha: yeh lib/voice.js ka audioReusable hai, WOHI function jis se awaaz ka qadam (steps/voice.js makeVoice)
 * faisla karta hai — is liye "kuch nahi lagega" aur "dobara record hoga" kabhi alag nahi ho sakte. (Pehle yahan us ki
 * naqal thi; makeVoice mein "paragraph tareeqa" wali shart aayi to naqal peeche reh gayi.)
 * opts.redo: "Redo voice" ka hisaab (make from voice) — wahan awaaz usi model ki honi chahiye jo ab chuna hua hai.
 */
const voiceReused = audioReusable; // (video, settings, opts) — wohi function, naqal nahi

/**
 * Is record ki awaaz banne par meter se kitne characters lagenge, ek ke badle ek: sirf woh lines jo record hongi.
 * Pehle wali awaaz poori chale (voiceReused) to 0. Adhoore record (audio.partial) ki rakhi hui lines (lib/voice.js
 * reusableLines: wahi lafz, wahi narrator, wahi model) dobara nahi lagtin — un ke paise lag chuke. Robot ka hisaab
 * (needVoiceBudget), roz ki rok (holdReason) aur dashboard ka voice_need teeno yahi parhte hain. opts.redo: "Redo voice"
 * ka hisaab (dashboard ka redo_need) — poori awaaz kisi aur model se bani ho to poori script.
 * Hadd (maloom, jaan boojh kar): jo lines sirf storage ki fehrist (partial.json) mein hain, record par nahi, yeh unhein
 * nahi ginta — hisaab zyada aata hai (mehfooz taraf); awaaz ka qadam khud un lines ko dobara record nahi karta.
 */
function voiceNeed(video, settings, opts = {}) {
  if (voiceReused(video, settings, opts)) return 0;
  const kept = reusableLines(video, settings);
  return scriptChars((video?.script?.lines || []).filter((l) => !kept.has(l.id)));
}

/**
 * Awaaz ke qadam se pehle: script par jitne characters lagenge utne baqi hain? Kam hon to yahin ruk jao — ElevenLabs
 * ko ek bhi request nahi jati, research aur script record par rehte hain, aur characters aane ke baad "Retry" wahin se
 * chalta hai. (Pehle: awaaz ke saare takes ban kar hi upload hote the; beech mein characters khatam → sab zaya.)
 * Hisaab sakht hai, ek ke badle ek: need = script ke characters (lafz + lehje ke tags), jo ElevenLabs ko jate hain —
 * koi hissa / factor nahi. "Baqi" = meter ka number, us mein se pichhle 3 ghante mein bani har awaaz ke
 * characters GHATA kar (late: meter der se chalta hai — lateVoice; na diya jaye to taza records se khud
 * nikalta hai). Misaal (2026-12-15 subah ki roz ki video): 8,782 chahiye the, meter par 25,808 baqi → kaafi.
 * Baqi ka number na mile (key ko "User: Read" nahi, ElevenLabs ne jawab nahi diya) to rok nahi lagti.
 * Log mein pehli "awaaz ka hisaab" line yahin likhi jati hai (meter awaaz se pehle); doosri meterNote likhta hai.
 * Inkaar wali ghalti par e.budget = { need, left, late } hota hai: make() isi se video par nishan lagata hai
 * (steps.voice.budget) ke yeh video characters ka intezar kar rahi hai. early: dashboard ne pehle hi poochha
 * (needRetryBudget) — kaam shuru hi nahi hua, is liye jumle ka aakhri hissa alag hai.
 * Wapas: { need, left, raw, late, sent, usage } — left = raw - late (jis se muqabla hua); raw = meter ka apna number;
 * sent = jo characters jayenge (pehle wali awaaz chale to 0); usage = awaaz se PEHLE ka meter (meterNote ke liye).
 */
async function needVoiceBudget(video, settings, getUsage = () => Sys.voiceUsage(true), { early = false, late = null, redo = false } = {}) {
  // need = sirf woh lines jo record hongi (voiceNeed): adhoore record ki rakhi hui lines dobara nahi lagtin; pehle wali
  // awaaz poori chale to 0 — kuch nahi maanga jata
  const need = voiceNeed(video, settings, { redo });
  if (!need) return { need: 0, left: null, raw: null, late: 0, sent: 0, usage: null };
  const noun = nounOf(video);
  const usage = await Promise.resolve().then(getUsage).catch(() => null);
  const raw = charsLeft(usage, true);
  const head = `awaaz ka hisaab (awaaz se pehle): is ${noun} ko ${num(need)} characters chahiyen (lafz + lehje ke tags, ek ke badle ek)`;
  if (raw == null) {
    log(`${head}; meter ka taza number nahi mila, is liye rok nahi lagi`);
    return { need, left: null, raw: null, late: 0, sent: need, usage };
  }
  let lv = null; // kin records ki awaaz (sirf log ke liye)
  if (late == null) {
    lv = METER_LATE.ms > 0 ? lateVoice(await S.listVideos(40).catch(() => [])) : null;
    late = lv?.chars || 0;
  }
  const left = Math.max(0, raw - late);
  const lateWhy = late > 0 ? `, us mein se ${num(late)} ghata kar (${lv ? `pichhle ${METER_LATE.hours} ghante ki ${lv.n} awaaz: ${lv.ids.join(', ')}; ` : ''}meter der se update hota hai) ${num(left)} gine` : '';
  log(`${head}; meter par ${num(raw)} baqi${lateWhy} → ${left >= need ? 'kaafi' : 'KAM: awaaz shuru nahi hogi'}`);
  if (left < need) {
    const reset = usage.reset_at ? ` Naye characters ${fmtDate(pkParts(new Date(usage.reset_at)).date)} ko aate hain.` : '';
    const rest = early
      ? `Kaam shuru nahi hua, ${noun} waisi hi hai jaisi thi.${reset} Characters aane ke baad dobara dabayein.`
      : `Awaaz shuru nahi hui, kuch kharch nahi hua.${reset} Characters aane ke baad "Retry" dabayein — script wahi rahegi.`;
    // over: poore plan (usage.limit) se bhi zyada chahiyen — yeh video characters ka intezar nahi karti (budgetStuck), warna har video-din ruka rehta
    throw Object.assign(new UserError(`Awaaz ke characters kam hain: is ${noun} ko ${num(need)} chahiyen, ${leftSay(raw, late)}. ${rest}`, 402), { budget: { need, left, late, over: need > Number(usage.limit) } });
  }
  return { need, left, raw, late, sent: need, usage };
}

/**
 * Dashboard ka "Retry" / "Redo voice" / "Rewrite script" (api/index.js), record badalne SE PEHLE: yeh hukm awaaz
 * banwayega aur characters kam hain? To yahin inkaar (402) — warna tayar (ready) video ke qadam khaali ho jate aur robot
 * use awaaz par "failed" chhor deta. Wohi hisaab jo robot awaaz se pehle karta hai (needVoiceBudget), taza meter ke saath.
 *   from clips / render / seo        awaaz nahi banti: kuch nahi dekhna
 *   from voice, ya "Retry" jab awaaz baqi ho   isi script ka hisaab (pehle wali awaaz chal jaye to kuch nahi lagta)
 *   from research / script, ya "Retry" jab script ka qadam baqi ho   script dobara likhi jayegi: maujooda script ke
 *                                    characters hi us ka andaza hain, aur purani awaaz kaam nahi aayegi
 * Script abhi bani hi na ho to yahan kuch nahi rukta: asli hisaab robot awaaz ke qadam par karta hai. Meter ka number
 * ek ghante se purana ho (dashboard ke paas ElevenLabs ki key na ho to wohi purana number milta hai) to bhi nahi rukta.
 */
async function needRetryBudget(video, settings, from = '', getUsage = () => Sys.voiceUsage(true)) {
  if (!video?.script?.lines?.length) return null;
  const at = STEP_ORDER.indexOf(from);
  const voiceAt = STEP_ORDER.indexOf('voice');
  if (at > voiceAt) return null;
  if (at < 0 && voiceDone(video)) return null;
  const rewrite = at >= 0 ? at < voiceAt : video.steps?.script?.status !== 'done';
  const fresh = async () => {
    const u = await getUsage();
    return u && Date.now() - new Date(u.at || 0).getTime() < USAGE_FRESH_MS ? u : null;
  };
  return needVoiceBudget(rewrite ? { ...video, audio: null } : video, settings, fresh, { early: true, redo: from === 'voice' });
}

/**
 * Awaaz ke qadam ke BAAD ki log line — sirf maloomat (awaaz se pehle ki line needVoiceBudget likhta hai). before / after
 * = awaaz se pehle aur baad ka "usage", sent = jo characters ElevenLabs ko gaye.
 * Kharcha = sent, ek ke badle ek. Meter ka foran baad wala number kharcha NAHI hai: meter der se update hota hai
 * (METER_LATE ka note) — is liye line meter ke do number (pehle / ab baqi) deti hai, un ka farq nahi likhti. Is line se
 * kuch napa nahi jata, kuch yaad nahi rakha jata, aur hisaab nahi badalta. Wapas: likhi hui line.
 */
function meterNote({ sent, before, after }) {
  const fresh = (u) => Boolean(u) && Number(u.limit) > 0 && !u.error && !u.stale;
  const head = `awaaz ka hisaab (awaaz ke baad): ${num(sent)} characters bheje gaye — kharcha yahi hai (ek ke badle ek)`;
  const line = fresh(after)
    ? `${head}. Meter abhi ${num(charsLeft(after))} baqi dikhata hai${fresh(before) ? ` (awaaz se pehle ${num(charsLeft(before))})` : ''} — sirf maloomat: ElevenLabs ka meter der se update hota hai, is liye yeh farq kharcha nahi`
    : `${head}. Meter ka taza number nahi mila`;
  log(line);
  return line;
}

/* ----------------------------------------------- B. ek waqt mein ek kaam */

const STEP_ORDER = ['research', 'script', 'voice', 'visuals', 'render', 'seo'];
const NO_VOICE_YET = 'Is video ki awaaz abhi bani nahi, is liye sirf yeh hissa dobara nahi ban sakta. "Retry" dabayein: video wahin se banegi jahan ruki thi (us mein awaaz ke characters lagenge).';
const NO_VOICE_YET_SHORT = 'Is Short ki awaaz abhi bani nahi, is liye sirf yeh hissa dobara nahi ban sakta. "Retry" dabayein: Short wahin se banegi jahan ruki thi (us mein awaaz ke characters lagenge).';
const TODAY_BUSY = 'Is din ki video par robot abhi kaam kar raha hai. Us ke khatam hone ke baad (ya Activity mein "Stop" daba kar) nayi video shuru karein.';

/** Kya is video (ya akeli Short) ki awaaz ban chuki hai? (make() isi shart par awaaz ka qadam chhorta hai) */
// Adhoori awaaz (audio.partial) kabhi 'done' nahi, chahe qadam 'done' likha ho (do run ek video par: ek ki adhoori awaaz
// doosre ki poori par aa sakti thi — money review 2026-12-15, finding 5): make() awaaz ka qadam phir chalata hai (sirf baqi
// lines), aur Re-render / Redo SEO / Replace clip 409 dete hain
const voiceDone = (video) => Boolean(video?.steps?.voice?.status === 'done' && video.audio && video.audio.partial !== true);

/**
 * "Re-render" (from render), "Redo SEO" (from seo) aur clips se dobara (from visuals) muft kaam hain. Lekin make() har
 * adhoora qadam chala deta hai: video awaaz se pehle fail hui ho to "Re-render" chupke se awaaz bhi banata (paise).
 * Is liye: awaaz ke baad wale qadam se dobara tabhi, jab awaaz ban chuki ho. Warna saaf inkaar (409).
 * Akeli Short par bhi yahi usool (us ke qadam wahi chhe hain).
 */
function needVoiceDone(video, from) {
  if (!from || STEP_ORDER.indexOf(from) <= STEP_ORDER.indexOf('voice')) return;
  if (!voiceDone(video)) throw new UserError(S.isShort(video) ? NO_VOICE_YET_SHORT : NO_VOICE_YET, 409);
}

const HOLD_PAUSED = 'Schedule "Paused" hai, is liye roz ki video khud nahi banti. Settings → Schedule mein Resume karein, ya Ideas se "Create now" dabayein.';
const HOLD_STARTING = 'Ek aur nayi video abhi shuru ho rahi hai.';
const HOLD_STOPPED = 'Is din ki video aap ne rok di thi. Us par "Retry" dabayein, ya Ideas se "Create now" se nayi video banayein.';
const HOLD_RUN_STOPPED = 'Aaj ka roz ka run aap ne rok diya tha, is liye aaj ki video khud nahi banegi. Banani ho to "Create today\'s video" ya Ideas se "Create now" dabayein.';
// us din ki video awaaz ke baad ruki thi aur roz ke run ne use do dafa wahin se dobara chalaya (dailyPlan: 'wait')
const HOLD_CLIPS = 'Is din ki video aap ki clips ka intezar kar rahi hai. Video khol kar clips poori karein aur "Build with my clips" dabayein.';
const HOLD_TRIED = 'Is din ki video do dafa khud dobara chalane par bhi ruki rahi, is liye robot ab ise khud nahi chalata aur nayi video bhi nahi banata (awaaz ke paise dobara lagte). Us par "Retry" dabayein, ya Ideas se "Create now" se nayi video banayein.';
const USAGE_FRESH_MS = 60 * 60e3; // is se purana "baqi" ka number roz ki video nahi rokta
// Cloudflare ki aaj ki muft tasveerein (neurons) khatam ho gayin (steps/visuals.js: e.wait 'neurons', e.until): video
// wahin ruki rehti hai aur agla roz ka run (neurons 05:00 PKT par naye) use wahin se poora karta hai — "do dafa" ki ginti mein nahi
const HOLD_NEURONS = 'Cloudflare ki aaj ki muft tasveerein khatam ho gayin. Video tasveeron ke qadam par ruki hai: kal subah ka roz ka run use wahin se poora karega (awaaz dobara nahi banegi).';

/* ----------------------------------------------- script approval (Contract 3) */
// Script banne ke baad, awaaz se PEHLE malik script parhta hai (Settings → Review, default ON). Haalat: status 'review',
// step 'script', video.review = { asked_at, approved_at, by, hash, edits: [{ line, at, by, from, to }] }. Approve hash ke
// saath hota hai (script ki lines ka nishan): script badle ("Rewrite script") to purani manzoori nahi chalti.

/** Script ki lines ka nishan (id + text_ur + text_roman): manzoori isi script ki hai? */
function scriptHash(script) {
  const lines = (script?.lines || []).map((l) => `${l.id}\u0001${l.text_ur || ''}\u0001${l.text_roman || ''}`).join('\u0002');
  return require('crypto').createHash('sha256').update(lines).digest('hex').slice(0, 16);
}
/** Is video ki maujooda script malik ne approve ki hai? */
const scriptApproved = (v) => Boolean(v?.review?.approved_at) && v.review.hash === scriptHash(v.script);
/** Approval ka switch (Settings → Review): default ON */
const approvalOn = (settings) => settings?.review?.script_approval !== false;

/**
 * Jo video characters kam hone ki wajah se awaaz par ruki hai: script ban chuki, awaaz ka qadam needVoiceBudget ke inkaar
 * par ruka (make() nishan lagata hai: steps.voice.budget = { need, left, at }; qadam dobara chale ya "Retry" dabe to
 * nishan hat jata hai). Awaaz kisi aur wajah se ruki ho (ElevenLabs ki ghalti, aap ka "Stop") to yeh nahi ginti — woh
 * videos roz ki video ko nahi roktin. Akeli Short bhi nahi: woh schedule se bahar hai. Aap ki roki hui video bhi nahi
 * (stopped_at): robot use kabhi khud nahi chalata.
 * ElevenLabs ka apna inkaar bhi yahi nishan pata hai (awaaz beech mein "credits khatam", 402 — quotaBudget; money review
 * 2026-12-15, finding 9): pehle woh video na ruki gini jati na poori hoti, agle video-din nayi video poore paison par banti.
 * Jis video ko poore plan (usage.limit) se bhi zyada characters chahiyen (budget.over) woh nahi ginti: us ke liye
 * characters kabhi "aa" nahi sakte, warna har video-din ruka rehta.
 */
const budgetStuck = (v) => Boolean(v) && !S.isShort(v) && v.status === 'failed' && !v.replaced && !v.stopped_at && v.steps?.voice?.status === 'failed' && Boolean(v.steps.voice.budget) && !v.steps.voice.budget.over && Boolean(v.script?.lines?.length);

/**
 * Kisi din ki lambi video jis ki awaaz beech mein ruki aur bani hui lines record par rakhi hain (audio.partial, kam az
 * kam ek line ki file) — characters ke ilawa kisi wajah se (ElevenLabs ki ghalti, job ka waqt, upload, mari hui run).
 * Un lines ke paise lag chuke: roz ka run nayi video ki jagah ise poora karta hai (dailyPlan 'carry'; sirf baqi lines ke
 * characters), lekin zyada se zyada do dafa (resumed — carryOver bhi ek dafa ginta hai), phir sirf aap ka "Retry".
 * Characters wala nishan (steps.voice.budget) ho to faisla budgetStuck ka hai. Money review 2026-12-15, finding 9.
 */
const partialStuck = (v) => Boolean(v) && !S.isShort(v) && v.status === 'failed' && !v.replaced && !v.stopped_at && !voiceDone(v) && v.audio?.partial === true && (v.audio.lines || []).some((a) => a && a.url) && !v.steps?.voice?.budget && (v.resumed || 0) < 2 && Boolean(v.script?.lines?.length);

/** Roz ka run jise nayi video ki jagah poora kar sakta hai: characters ka intezar karti, ya adhoori awaaz wali */
const waitable = (v) => budgetStuck(v) || partialStuck(v) || neuronStuck(v);

/** Cloudflare ki muft tasveerein khatam hone par ruki lambi video (make() record par wait: 'neurons' likhta hai) */
const neuronStuck = (v) => Boolean(v) && !S.isShort(v) && v.status === 'failed' && !v.replaced && !v.stopped_at && v.wait === 'neurons';
/** Neurons wali video ab chal sakti hai? (wait_until — agli 00:00 UTC — guzar chuki, ya pata nahi) */
const neuronsBack = (v, now = Date.now()) => !v?.wait_until || !(Date.parse(v.wait_until) > now);

/**
 * ElevenLabs ne awaaz ke beech khud mana kiya (UserError 402 "credits khatam"): make() isi se steps.voice.budget likhta
 * hai — jaise apni jaanch (needVoiceBudget) ke inkaar par. need = baqi lines (voiceNeed: jo lines record par rakhi gayin
 * woh dobara nahi lagtin). video = record jaisa ab hai (adhoori awaaz ke saath).
 */
async function quotaBudget(video, settings, getUsage = () => Sys.voiceUsage(true)) {
  const need = voiceNeed(video, settings);
  const usage = await Promise.resolve().then(getUsage).catch(() => null);
  const limit = Number(usage?.limit) || 0;
  return { need, left: charsLeft(usage, true), late: 0, over: limit > 0 && need > limit, by: 'elevenlabs' };
}

/**
 * Roz ki rok parhi hi na ja saki (database ka jhatka, code ki ghalti): rok BAND rehti hai — roz ki video nahi banti.
 * Pehle yahan '' milta tha, yani har rok (Paused, aap ka "Stop", characters, do dafa ruki) chupke se hat jati aur paid
 * video ban jati (money review 2026-12-15, finding 8). Din ka agla run (ya button) dobara dekhta hai. Robot (kaam ka
 * note), API ("Create today's video" ka 409) aur /api/state (today.hold) teeno yahi jumla dete hain.
 */
const holdFailed = (e) => `Roz ki video ki jaanch (Paused, Stop, characters) nahi ho saki (${String(e?.message || e || 'pata nahi').replace(/\s+/g, ' ').trim().slice(0, 160)}), is liye roz ki video abhi nahi banti — din ka agla run dobara dekhega (ya thori dair baad "Create today's video" dabayein).`;

/**
 * Roz ka run us din ki video ke saath kya kare. 2026-12-14 ki jaanch (chaar alag jaanchne walon ne yahi paya): pehli run
 * ki video awaaz ke BAAD ruk jaye (clips, render ya SEO par, ya run hi kat jaye) to din ki doosri run usay "video
 * nahi" samajh kar nayi video bana deti thi — naya topic, nayi awaaz, taqreeban 7,000 characters dobara.
 *   'skip'   = video chal rahi hai ya ban chuki: kuch nahi
 *   'resume' = ruki hui video wahin se dobara (bane hue qadam rehte hain, awaaz dobara nahi banti). Characters kam hone
 *              par awaaz se pehle ruki hui us din ki video bhi isi mein aati hai (step "voice")
 *   'wait'   = robot khud kuch nahi karta, malik ka "Retry": do dafa dobara chala kar bhi ruki (holdReason: HOLD_TRIED),
 *              ya aap ne use "Stop" se roka tha (HOLD_STOPPED) — aap ki roki hui video robot kabhi khud nahi chalata
 *   'carry'  = nayi video ki jagah woh video poori hoti hai jo kisi AUR din characters kam hone par ruki thi
 *              (waiting: budgetStuck), ya jis ki awaaz beech mein ruki aur bani hui lines rakhi hain (partialStuck) —
 *              us ki research aur script ban chuki hain; woh is din ki video ban jati hai.
 *              Yeh bhi "wahin se dobara" hi hai, sirf video kisi aur din ki hai (alag raasta nahi)
 *   'new'    = nayi video (koi video nahi, ya woh research / script par ruki thi: wahan koi paisa nahi laga aur naya
 *              topic chalne ka zyada imkaan rakhta hai)
 * Yeh sirf record dekhta hai, aur rok ke BAAD aata hai: rok (holdReason) tay karti hai ke run us din ki video par kaam
 * kar bhi sakta hai ya nahi; kar sakta ho to yeh tay karta hai kya. Robot (run.js daily) isi par chalta hai, aur
 * holdReason isi ko parh kar jaanta hai ke characters wali rok kis video ki hai aur "wait" ko rok banata hai — taake
 * robot ka faisla aur dashboard ka jumla (today.hold) kabhi alag na hon.
 *   v = us din ki lambi video (ya null) · waiting = kisi aur din ki video jo characters ka intezar kar rahi hai (ya null)
 */
//   'review' = script malik ki manzoori ka intezar kar rahi hai (status 'review'): robot is ki awaaz KABHI khud nahi
//              banata, aur is din ki nayi video bhi nahi (upload ke din sirf Telegram par yaad-dihani)
//   'later'  = Cloudflare ki muft tasveerein khatam (wait 'neurons'): neurons wapas aane (wait_until) tak kuch nahi; phir
//              'resume' — jo "do dafa" ki ginti mein NAHI aata
function dailyPlan(v, waiting = null, now = Date.now()) {
  const fresh = waitable(waiting) && waiting.id !== v?.id && (!neuronStuck(waiting) || neuronsBack(waiting, now)) ? 'carry' : 'new'; // nayi video banni ho to: pehle intezar wali (ya adhoori awaaz wali) video
  if (!v || v.replaced) return fresh;
  if (v.status === 'review') return 'review';
  if (['running', 'ready', 'approved', 'published'].includes(v.status)) return 'skip';
  if (v.status !== 'failed') return fresh;
  if (v.stopped_at) return 'wait'; // aap ne roka tha: na dobara, na nayi (holdReason pehle hi HOLD_STOPPED deta hai)
  if (Object.keys(v.need_clips?.got || {}).length) return 'wait'; // malik is ki clips de raha hai (lib/needclips.js): na dobara, na nayi (HOLD_CLIPS)
  if (v.wait === 'neurons') return neuronsBack(v, now) ? 'resume' : 'later';
  const paid = v.steps?.voice?.status === 'done' || (v.audio?.lines || []).some((a) => a && a.url);
  if (!paid && !['voice', 'visuals', 'render', 'seo'].includes(v.step)) return fresh;
  return (v.resumed || 0) >= 2 ? 'wait' : 'resume';
}

/**
 * Roz ki video (action "daily") is waqt kyun na bane: wajah ka jumla, ya '' = banao. Robot ka baqi kaam (safai, stats)
 * phir bhi hota hai. Dashboard ka "Create now" (action "make") in mein se kisi se nahi rukta.
 *   - schedule "Paused" hai (C)
 *   - dashboard se ek nayi video abhi shuru ho rahi hai aur us ka record abhi bana nahi (warna ek din mein do videos, do dafa awaaz)
 *   - is din ki video par koi aur kaam chal raha hai (retry / Replace clip)
 *   - is din ki video, ya is din ka roz ka run, aap ne "Stop" se roka tha: robot usi din khud dobara shuru nahi karta
 *     (roz ka run din mein do dafa chalta hai — doosra run aap ka "Stop" bekaar kar deta aur awaaz ke characters lagte)
 *   - jis video par yeh run awaaz banwayega woh characters kam hone par ruki hai (budgetStuck) aur characters ab bhi US
 *     video ke liye kam hain (us ki apni script ke characters, ek ke badle ek) — warna har video-din ek aur topic kharch
 *     hota aur ek aur adhoori video banti. Kaunsi video: dailyPlan batata hai — 'carry' = kisi aur din ki ruki hui video
 *     (nayi video ki jagah wahi banegi), 'resume' / 'wait' = us din ki apni video agar wohi intezar mein ho. Us din ki
 *     apni video awaaz ke BAAD ruki ho (wahin se dobara chalna muft hai) to kisi aur video ka intezar use nahi rokta.
 *     Characters aate hi (baqi >= us ki zaroorat) yeh rok khud hat jati hai aur roz ka run wahi ruki hui video poori
 *     karta hai. "Baqi" = meter ka number, pichhle 3 ghante mein bani har awaaz (late) ghata kar. Baqi ka number na mile ya ek
 *     ghante se purana ho to rok nahi lagti.
 *   - us din ki video awaaz ke baad ruki thi aur roz ka run use do dafa wahin se dobara chala chuka (dailyPlan: 'wait'):
 *     robot ab khud kuch nahi karta — na use teesri dafa chalata hai, na nayi video banata hai (HOLD_TRIED)
 * Yeh hissa kuch parhta nahi (sab cheezein di jati hain): robot aur dashboard ka /api/state dono isi se poochte hain.
 *   today = us din ki video (ya null) · videos = taza lambi videos · jobs = chalte / qataar wale kaam · usage = db "usage"
 *   run = us din ke run ka record (run.stopped: roz ka run aap ne roka tha) · late = lateChars (meter par abhi na aaye characters)
 * Akeli Short in mein se kisi wajah ko paida nahi karti: woh "us din ki video" nahi (roki hui Short us din ki video ko
 * nahi rokti), us ka kaam (action "short") "nayi video shuru ho rahi hai" nahi ginta, aur awaaz par ruki Short
 * characters wali rok nahi lagati. Chalti Short ke liye roz ka run sirf apni baari ka intezar karta hai (waitForShort).
 */
function holdReason({ settings, today = null, videos = [], jobs = [], usage = null, run = null, myJob = '', late = 0 }) {
  if (S.isShort(today)) today = null; // akeli Short kabhi "us din ki video" nahi
  if (today && !today.replaced && ['running', 'ready', 'approved', 'published', 'review'].includes(today.status)) return ''; // us din ki video pehle se hai (ya us ki script manzoori ka intezar kar rahi hai): rokne ko kuch nahi
  if (settings.schedule?.paused) return HOLD_PAUSED;
  const active = jobs.filter((j) => ['queued', 'running'].includes(j.status) && j.id !== myJob);
  if (active.some((j) => j.action === 'make' && !j.video_id)) return HOLD_STARTING;
  if (today && active.some((j) => j.video_id === today.id)) return TODAY_BUSY;
  if (today && !today.replaced && today.status === 'failed' && today.stopped_at) return HOLD_STOPPED;
  if (run?.stopped) return HOLD_RUN_STOPPED;
  // Rok ke baad ka faisla dailyPlan ka hai; yahan use sirf yeh jaanne ke liye parha jata hai ke yeh run kis video ki awaaz
  // banwayega: 'carry' = kisi aur din ki ruki hui video, 'resume' / 'wait' = us din ki apni (agar wohi intezar mein ho).
  const waiting = waitingOf(videos, today);
  const plan = dailyPlan(today, waiting);
  const stuck = plan === 'carry' ? waiting : plan !== 'new' && budgetStuck(today) ? today : null;
  const raw = stuck ? charsLeft(usage, true) : null;
  if (raw != null && Date.now() - new Date(usage.at || 0).getTime() < USAGE_FRESH_MS) {
    // sirf baqi lines (voiceNeed: adhoore record ki rakhi hui lines dobara nahi lagtin; pehle wali awaaz chale to 0)
    const need = voiceNeed(stuck, settings);
    // (kaafi hon to rok khud hat gayi: roz ka run isi video ko poora karta hai — run.js daily, dailyPlan)
    // Poore plan (usage.limit) se bhi zyada chahiyen: characters kabhi kaafi nahi honge — rok nahi (warna har video-din
    // ruka rehta). Robot ki apni jaanch phir inkaar karti hai aur nishan par "over" likhti hai: woh video phir intezar
    // mein nahi ginti (budgetStuck) aur agle video-din nayi video banti hai.
    if (need > 0 && need <= Number(usage.limit) && Math.max(0, raw - late) < need) {
      const reset = usage.reset_at ? ` Naye characters ${fmtDate(pkParts(new Date(usage.reset_at)).date)} ko aate hain.` : '';
      return `Awaaz ke characters kam hain: ${leftSay(raw, late)}, aur ruki hui video ko ${num(need)} chahiyen.${reset} Characters aate hi roz ka run pehle wahi video poori karega (ya us par "Retry" dabayein); tab tak roz ki video khud nahi banegi.`;
    }
  }
  return plan === 'wait' ? (Object.keys(today?.need_clips?.got || {}).length ? HOLD_CLIPS : HOLD_TRIED) : plan === 'later' ? HOLD_NEURONS : '';
}

/**
 * Kisi AUR din ki lambi video jo characters ka intezar kar rahi hai, ya jis ki adhoori awaaz rakhi hai (waitable; taza
 * videos mein sab se nayi), ya null. today = us din ki apni video
 */
const waitingOf = (videos, today = null) => (videos || []).find((v) => waitable(v) && v.id !== today?.id) || null;

/**
 * Robot (aur "Create today's video" ka button) ke liye: zaroori cheezein parh kar holdReason.
 * ElevenLabs se tabhi poochte hain jab koi video characters ki wajah se ruki ho. run: null = "roz ka run roka tha" ko na
 * gino (aap ne khud "Create today's video" dabaya: yeh aap ka naya hukm hai).
 */
async function holdDaily(settings, date, { myJob = '', getUsage = () => Sys.voiceUsage(true), run } = {}) {
  const [jobs, today, recent, runRec] = await Promise.all([Sys.activeJobs(), S.videoForDate(date), S.listVideos(60), run === undefined ? S.getRun(date) : run]);
  // pichhli 30 LAMBI videos (state.videoForDate jaisa): bohat si akeli Shorts ruki hui video ko is khirki se bahar na dhakel dein
  const videos = recent.filter((v) => !S.isShort(v)).slice(0, 30);
  const usage = videos.some(waitable) ? await Promise.resolve().then(getUsage).catch(() => null) : null;
  // late: pichhle 3 ghante ki har awaaz, kisi bhi record ki — Short ki bhi (Short ke foran baad roz ki video: meter abhi Short ke characters nahi dikhata)
  return holdReason({ settings, today, videos, jobs, usage, run: runRec, myJob, late: lateChars(recent) });
}

/**
 * Roz ke run ke liye (run.js daily → dailyPlan ka 'carry'): kisi aur din ki lambi video jo characters ka intezar kar rahi
 * hai (taza 30 mein se sab se nayi), ya null. today = us din ki apni video (woh is mein nahi ginti).
 */
const budgetWaiting = async (today = null) => waitingOf((await S.listVideos(60)).filter((v) => !S.isShort(v)).slice(0, 30), today);

/* ------------------------------------- Short pehle, roz ki video us ke baad */

const SHORT_WAIT = { every: 20e3, max: 20 * 60e3 }; // kitni dair baad dobara dekhna, zyada se zyada kitna intezar (tools/check.js chhota karta hai)
const SHORT_FIRST = 'Pehle Short poori ho rahi hai; us ke baad aaj ki video shuru hogi.';

/**
 * Roz ki video shuru karne se pehle: koi nayi akeli Short abhi ban rahi ho (kaam "short", chalta ya qataar mein) to us
 * ke khatam hone ka intezar. Yeh rok nahi, sirf baari hai — Short schedule se bahar hai aur roz ki video ko kabhi
 * nahi rokti: Short poori hote hi video shuru hoti hai, aur `max` ke baad bhi Short chal rahi ho (atki hui) to video
 * phir bhi shuru ho jati hai. Din ki video is wajah se kabhi nahi chhoot'ti.
 * Dono ek saath kyun nahi:
 *   1. awaaz ka hisaab (needVoiceBudget) har kaam sirf apne liye karta hai. Dono saath chalein to dono "characters kaafi
 *      hain" sun kar shuru ho jate hain aur characters beech mein khatam ho jate hain (jo awaaz ban chuki woh zaya);
 *   2. do run ek hi waqt "jobs" / "index" likhein to ek likhai gum ho sakti hai (db.update parh kar likhta hai): kaam
 *      hamesha "running" dikhta, ya nayi video list se ghayab ho jati aur doosra roz ka run us din ki ek aur video banata.
 * Dashboard yahi usool dono taraf lagata hai (api/index.js guardRun: 409). Yeh hissa us run ke liye hai jo schedule
 * se khud chalta hai: us ka kaam robot ke jaagne par hi banta hai (GitHub par 2–3 minute baad), is liye dashboard us
 * dauran Short ko mana nahi kar sakta. Short ka run kabhi intezar nahi karta (warna dono ek doosre ka intezar karte).
 * Intezar ke dauran "Stop" dab jaye to stopIfAsked rok deta hai. Wapas: kitne ms intezar hua (0 = koi Short nahi thi).
 */
async function waitForShort({ myJob = '', every = SHORT_WAIT.every, max = SHORT_WAIT.max } = {}) {
  const busy = async () => (await Sys.activeJobs().catch(() => [])).find((j) => j.action === 'short' && j.id !== myJob) || null;
  let job = await busy();
  if (!job) return 0;
  const t0 = Date.now();
  log(`roz ki video: ek Short ban rahi hai (${job.detail || job.id}) — pehle woh poori ho, phir video`);
  await Sys.patchJob(myJob, { note: SHORT_FIRST }).catch(() => {});
  while (job && Date.now() - t0 < max) {
    await sleep(every);
    await stopIfAsked(myJob);
    job = await busy();
  }
  await Sys.patchJob(myJob, (j) => (j.note === SHORT_FIRST ? { note: '' } : {})).catch(() => {});
  const sec = Math.round((Date.now() - t0) / 1000);
  log(job ? `roz ki video: ${sec}s baad bhi Short chal rahi hai — video ab shuru (din ki video nahi chhoot'ti)` : `roz ki video: Short poori ho gayi (${sec}s intezar) — video ab shuru`);
  return Math.max(1, Date.now() - t0);
}

/* ------------------------------------------------------- D. roz ki safai */

const videoIdOf = (p) => (/(?:^|\/)videos\/([\w-]+)\//.exec(String(p || '')) || [])[1] || '';

/** Jo videos — aur akeli Shorts — ban chuki hain lekin abhi YouTube par nahi gayin (ready / approved) */
async function waitingIds() {
  return new Set((await S.listVideos(300)).filter((v) => ['ready', 'approved'].includes(v.status)).map((v) => v.id));
}

/**
 * Roz ki safai kin files ko hata sakti hai: final video, Shorts aur awaaz. GitHub storage par (jagah ki hadd nahi) us
 * video ki files nahi hatti jo abhi upload nahi hui — warna 30 din baad woh chupke se gum ho jati aur dobara ban bhi
 * nahi sakti (awaaz gayi). Vercel Blob par (1 GB) purana usool: sirf umar.
 */
async function cleanupMatch(store) {
  const old = (p) => /\/(final|short-\d+)\.mp4$|\/audio\//.test(p);
  if (store !== 'github') return old;
  const waiting = await waitingIds();
  return (p) => old(p) && !waiting.has(videoIdOf(p));
}

/* --------------------------------------------------------------- E. Stop */

/**
 * Dashboard ke "Retry" / "Re-render" / "Replace clip" video ko "queued" karte hain aur kuch qadam khaali kar dete hain.
 * Robot ke kaam shuru karne se pehle "Stop" ho jaye to video theek waisi honi chahiye jaisi thi (tayar video "failed" na
 * dikhe). Is liye button dabate waqt pehle wali haalat record par rakhi jati hai (video.undo); robot jaise hi video ko
 * haath lagata hai (make / reshoot) use hata deta hai.
 */
function keepUndo(v) {
  if (v.status === 'queued' && v.undo) return; // pichhla hukm robot tak pahuncha hi nahi tha: us se pehle wali haalat hi asli hai
  v.undo = { status: v.status, step: v.step || '', error: v.error || '', stopped_at: v.stopped_at || '', steps: JSON.parse(JSON.stringify(v.steps || {})), ...(v.need_clips ? { need_clips: v.need_clips } : {}) }; // need_clips: "Build with my clips" ruk jaye to di hui clips wapas dikhein
}

/**
 * "queued" video ko button dabane se pehle wali haalat (undo) mein wapas le jao — record ko wahin badalta hai.
 * Sirf tab jab robot ne use chhua na ho (status "queued", undo mojood, aur undo ki haalat pehchani hui). Wapas: true = wapas gayi.
 */
function putBack(v) {
  const was = v.status === 'queued' ? v.undo : null;
  if (!was || !['ready', 'approved', 'published', 'failed', 'review'].includes(was.status)) return false;
  Object.assign(v, { status: was.status, step: was.step, error: was.error, stopped_at: was.stopped_at, steps: was.steps, ...(was.need_clips ? { need_clips: was.need_clips } : {}) });
  delete v.undo;
  return true;
}

/**
 * Roki hui video par wajah likho. Jo video ban chuki (ready / approved / published) use nahi chherte.
 * Robot ne video ko abhi chhua hi na ho (status "queued" aur undo mojood) to video pehle wali haalat mein wapas jati hai.
 * Wapas: { restored } (true = video waisi hi hai jaisi button dabane se pehle thi).
 */
async function markVideoStopped(videoId) {
  let restored = false;
  if (!videoId) return { restored };
  await S.patchVideo(videoId, (v) => {
    if (!['queued', 'running'].includes(v.status)) return;
    restored = putBack(v);
    if (restored) return;
    delete v.undo;
    const say = Sys.stopText(v); // akeli Short par "is Short ka kaam", warna "is video ka kaam"
    v.status = 'failed';
    v.error = say;
    v.stopped_at = new Date().toISOString();
    for (const st of Object.values(v.steps || {})) {
      if (st.status === 'running') Object.assign(st, { status: 'failed', error: say });
    }
  });
  return { restored };
}

/** Robot, har qadam se pehle: dashboard se "Stop" dabaya gaya ho to agla qadam shuru nahi hota */
async function stopIfAsked(jobId, videoId) {
  if (!(await Sys.jobStopped(jobId).catch(() => false))) return;
  await markVideoStopped(videoId).catch(() => {});
  throw new UserError(Sys.STOP_JOB, 409);
}

/* ------------------------------------------------ F. mari hui run ki safai */

/**
 * Jo run GitHub par khatam ho chuki (cancel, 150 minute ki had, runner band, ffmpeg install fail) us ke "running" reh
 * gaye kaam aur videos "failed" kar do. Wajah: us run par dashboard se "Stop" dabaya gaya tha → "Aap ne rok diya",
 * warna "Run beech mein ruk gaya". "Stop" us run ke KISI bhi kaam ke nishan se pehchana jata hai — chahe woh kaam pehle
 * hi "failed" likha ja chuka ho — ya video ke apne nishan (stopped_at) se. Sirf chalte kaam dekhna kaafi nahi tha: Stop
 * kaam ko foran "failed" likh deta hai, aur video par laga nishan robot ki apni likhai (parh kar likhna) usi lamhe mita
 * sakti hai — tab video par "Run beech mein ruk gaya" likha jata aur us din ka roz ka run nayi video bana deta.
 * Robot (run.js closeDeadRuns, har run ke shuru mein) aur dashboard (api/index.js closeIfDead) dono yahi bulate hain.
 * Wapas: kitne kaam / videos band hue.
 */
async function closeRun(url, conclusion = '') {
  if (!url) return 0;
  const why = `Run beech mein ruk gaya (${conclusion || 'band'}). Dobara chalayein.`;
  const jobs = (await Sys.listJobs()).filter((j) => j.run_url === url);
  const asked = jobs.some((j) => j.stopped);
  let n = 0;
  for (const j of jobs.filter((x) => x.status === 'running')) {
    await Sys.finishJob(j.id, { ok: false, error: why });
    n++;
  }
  for (const v of (await S.listVideos(60)).filter((x) => x.status === 'running' && x.run_url === url)) {
    await S.patchVideo(v.id, (x) => {
      const stop = asked || Boolean(x.stopped_at); // dashboard ke "Stop" se ruki run: wajah wahi rahe
      const say = stop ? Sys.stopText(x) : why;
      if (stop && !x.stopped_at) x.stopped_at = new Date().toISOString();
      x.status = 'failed';
      x.error = say;
      for (const st of Object.values(x.steps || {})) {
        if (st.status === 'running') Object.assign(st, { status: 'failed', error: say });
      }
    });
    n++;
  }
  return n;
}

/**
 * Dashboard ke hukm ("Retry" / "Re-render" / "Replace clip") ne video ko "queued" kiya, lekin robot us tak pahuncha hi
 * nahi (kaam atak gaya, storage ki jaanch fail hui, ffmpeg install nahi hua). Aisi video hamesha "queued" rehti — aur
 * agla roz ka run aaj ki TAYAR video ko "replaced" kar ke nayi banata (awaaz ke paise dobara). Is liye: jo video
 * "queued" hai, jis par pehle wali haalat (undo) rakhi hai, aur jis ka koi chalta / qataar wala kaam nahi, woh pehle
 * wali haalat mein wapas jati hai. Robot har run ke shuru mein (run.js closeDeadRuns: roz ke run se pehle), robot ka
 * kaam video ko chhue baghair gir jaye tab, aur dashboard mari hui run band karte waqt.
 * Wapas: wapas gayi videos ke ids.
 */
async function restoreUnstarted() {
  const busy = new Set((await Sys.activeJobs(40)).map((j) => j.video_id).filter(Boolean));
  const back = [];
  for (const v of (await S.listVideos(60)).filter((x) => x.status === 'queued' && x.undo && !busy.has(x.id))) {
    let ok = false;
    await S.patchVideo(v.id, (x) => {
      ok = putBack(x);
    }).catch(() => {});
    if (ok) back.push(v.id);
  }
  return back;
}

/* ------------------------------------------- G. awaaz ki files band storage mein */

/**
 * Yeh dobara chalna pehle se bani awaaz ki files par chalega? Clips ya render se ("Replace clip", "Re-render"), aur
 * "Redo voice" jab awaaz wahi rehti hai (wahi narrator, model aur lafz: makeVoice purani files hi rakhta hai, kuch record
 * nahi hota). 2026-12-15, fix/render-preflight ki doosri jaanch: "Redo voice" is jaanch se bach nikalta tha — 12-08 /
 * 12-10 / 12-12 ki videos (awaaz purane Vercel Blob mein, 403) par woh clips dobara chunta, render har awaaz par 403
 * khata aur tayyar video "failed" ho jati.
 */
function onOldVoice(video, from, settings) {
  return ['visuals', 'render'].includes(from) || (from === 'voice' && voiceReused(video, settings, { redo: true }));
}

/**
 * Video ki pehli awaaz ki file abhi khulti hai? Ek chhoti request (files.peekUrl; API apna peek deta hai).
 * Wapas { why, status, url }: why '' = khulti hai, link hi nahi, ya pata nahi chala (network, waqt khatam: rok nahi).
 * 403 / 404 = band ya nahi mili → why = malik ke liye wajah. Robot (run.js needVoiceFiles) aur dashboard ki API
 * (Re-render / Replace clip / Redo voice, record "queued" karne se pehle) dono yahi parhte hain.
 */
async function voiceFilesWhy(video, peek = peekUrl) {
  const url = (video?.audio?.lines || []).find((a) => a && a.url)?.url;
  if (!url) return { why: '', status: 0, url: '' }; // link hi nahi: renderAll ki apni saaf rok ("awaaz ki files Storage se hata di gayi hain")
  const status = await peek(url);
  if (status !== 403 && status !== 404) return { why: '', status, url };
  const noun = nounOf(video);
  const old = isBlobUrl(url);
  const why = `Is ${noun} ki awaaz ki files ${old ? 'purane storage (Vercel Blob) mein band hain' : 'storage mein nahi milin'} (${status}), is liye yeh dobara nahi ban sakti. Kuch nahi badla: ${noun} waisi hi hai jaisi thi.${old ? ' Purana storage khulne ke baad dobara dabayein.' : ''}`;
  return { why, status, url };
}

module.exports = {
  onOldVoice, voiceFilesWhy, voiceNeed,
  CHARS_PER_MIN, SHORT_CHARS, METER_LATE, scriptChars, videoChars, charsLeft, lateChars, costInfo, voiceReused, needVoiceBudget, needRetryBudget, lateVoice, meterNote, nounOf,
  NO_VOICE_YET, NO_VOICE_YET_SHORT, TODAY_BUSY, HOLD_PAUSED, HOLD_STARTING, HOLD_STOPPED, HOLD_RUN_STOPPED, HOLD_TRIED, HOLD_CLIPS, HOLD_NEURONS, scriptHash, scriptApproved, approvalOn, neuronStuck, neuronsBack, voiceDone, needVoiceDone, budgetStuck, partialStuck, quotaBudget, holdFailed, dailyPlan, holdReason, holdDaily, budgetWaiting,
  SHORT_WAIT, SHORT_FIRST, waitForShort,
  videoIdOf, waitingIds, cleanupMatch,
  keepUndo, markVideoStopped, stopIfAsked,
  closeRun, restoreUnstarted,
};
