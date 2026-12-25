'use strict';
/**
 * ytmodule.js — dashboard ka "YouTube" hissa (malik 2026-12-22): Overview (channel + har video ki ginti), Setup (Google
 * connect → Private test upload → automatic scheduling on), History (har upload / comment / ghalti).
 *
 * Kuch naya schedule nahi: lambi video ka waqt wohi jo dashboard ka hai (video.date + settings.schedule.video_time,
 * PKT, steps/publish.js slotFor); Approve se pehle kabhi upload nahi (publish sirf Approve ya auto mode se chalta hai).
 * Upload private + publishAt = YouTube khud us waqt Public karta hai. Comment Public hone ke baad (cron), pin malik ka.
 *
 * db: yt:history (aakhri 200), yt:overview (aakhri sync), settings.youtube.test (Private test upload ka nateeja).
 */
const { db } = require('./db');
const YT = require('./youtube');
const { log, todayPK, addDays, MOCK, UserError } = require('./core');

const HISTORY = 'yt:history';
const OVERVIEW = 'yt:overview';

/** History mein ek line: { at, kind: upload|test|comment|live|error|connect, video, title, yt, url, ok, detail } */
async function record(e) {
  const row = { at: new Date().toISOString(), ok: true, ...e, detail: String(e.detail || '').slice(0, 600) };
  await db.update(HISTORY, (list) => [row, ...(Array.isArray(list) ? list : [])].slice(0, 200), []).catch((x) => log('yt history', x.message));
  return row;
}
const history = async () => (await db.get(HISTORY)) || [];

/** Lambi video ka YouTube waqt (wohi jo publish karega): ISO + PKT ka likha hua */
function slotOf(video, settings) {
  const { slotFor } = require('../steps/publish');
  const date = video.date >= todayPK() ? video.date : todayPK();
  try {
    return slotFor(date, settings.schedule?.video_time || '19:00');
  } catch {
    return '';
  }
}

/**
 * Overview ka "Next uploads" (malik 2026-12-23: "is screen pr pta chaly k jo video honi uski konsi video lgi, bn hogi
 * tou uska naam ajye, ni hogi tou likha ajye koi video ni publish ni hogi"): aaj se `days` din ke har waqt (lambi video
 * ka waqt video wale din, Shorts ke waqt roz) par kya lagega. Kuch schedule NAHI karta, sirf parhta hai.
 *   state: scheduled (YouTube par upload ho chuki, us waqt khud Public) · waiting (tayyar, malik ka Approve baqi) ·
 *          making (ban rahi hai) · failed (ruk gayi) · manual (Approved, upload haath se) · empty (koi video nahi)
 *   empty lambi video ka note: paused (Daily video band) · robot (us din ka subah 6 baje wala run abhi aana hai) · ''
 * Tayyar Shorts ka waqt andaza hai: wohi agla khaali waqt jo Approve dabane par publish.js freeShortSlot dega.
 */
function upcoming({ settings = {}, videos = [], now = Date.now(), days = 3 } = {}) {
  const { pkParts, pkDateTime } = require('./core');
  const { isVideoDay, isShort } = require('./state');
  const { freeShortSlot, cutShortSlot } = require('../steps/publish');
  const sch = settings.schedule || {};
  const ok = (t) => /^\d{1,2}:\d{2}$/.test(String(t || ''));
  const vt = ok(sch.video_time) ? sch.video_time : '19:00';
  const times = (Array.isArray(sch.short_times) ? sch.short_times : []).filter(ok);
  const today = pkParts(new Date(now)).date;
  const titleOf = (v) => v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_en || v.idea?.title_roman || '';
  const rows = new Map();
  /** khana banao / bharo; bhara hua khana (scheduled) kisi kam pakki cheez se nahi badalta */
  const put = (kind, ms, fill = null) => {
    const k = `${kind}:${ms}`;
    const old = rows.get(k);
    if (!old) rows.set(k, { at: new Date(ms).toISOString(), kind, state: 'empty', video: '', title: '', note: '', ...(fill || {}) });
    else if (fill && old.state === 'empty') rows.set(k, { ...old, ...fill });
  };
  for (let k = 0; k < days; k++) {
    const d = addDays(today, k);
    if (isVideoDay(settings, d) && pkDateTime(d, vt).getTime() > now) put('long', pkDateTime(d, vt).getTime());
    for (const t of times) if (pkDateTime(d, t).getTime() > now) put('short', pkDateTime(d, t).getTime());
  }
  // agli lambi video ka waqt hamesha dikhe, `days` se aage ho to bhi
  if (![...rows.values()].some((r) => r.kind === 'long')) {
    for (let k = days; k < days + 8; k++) {
      if (!isVideoDay(settings, addDays(today, k))) continue;
      put('long', pkDateTime(addDays(today, k), vt).getTime());
      break;
    }
  }
  const live = videos.filter((v) => v && !v.replaced);
  const taken = [];
  // 1) pakki cheez: YouTube par upload ho chuki, waqt aana baqi
  for (const v of live) {
    const y = v.youtube || {};
    if (!isShort(v) && y.video_id && Date.parse(y.publish_at || '') > now) put('long', Date.parse(y.publish_at), { state: 'scheduled', video: v.id, title: titleOf(v), url: y.url || '' });
    for (const s of y.shorts || []) {
      if (!s?.video_id || !(Date.parse(s.publish_at || '') > now)) continue;
      put('short', Date.parse(s.publish_at), { state: 'scheduled', video: v.id, title: s.title || titleOf(v), url: s.url || '' });
      taken.push(s.publish_at);
    }
  }
  // 2) lambi video jo abhi YouTube par nahi gayi: tayyar / ban rahi / ruki hui — apne din ke waqt par
  const STATE = { ready: 'waiting', approved: 'manual', failed: 'failed', queued: 'making', running: 'making', review: 'making' };
  const waitingLong = [];
  for (const v of live) {
    if (isShort(v) || v.youtube?.video_id || !STATE[v.status] || v.yt_review?.rejected_at) continue;
    let d = v.date >= today ? v.date : today;
    if (pkDateTime(d, vt).getTime() < now + 20 * 60e3) {
      if (v.status !== 'ready') continue; // guzre hue waqt ki adhoori video: kisi aane wale waqt par nahi
      d = addDays(d, 1); // tayyar video ka waqt guzar gaya → Approve par agla din (publish.js slotFor)
    }
    const ms = pkDateTime(d, vt).getTime();
    put('long', ms, { state: STATE[v.status], video: v.id, title: titleOf(v) });
    if (v.status === 'ready' && rows.get(`long:${ms}`)?.video === v.id) waitingLong.push({ v, d, ms });
  }
  // 3) tayyar Shorts ka andaza: pehle tayyar lambi video ki kati hui Shorts (us video ke baad), phir akeli Shorts (purani pehle)
  const guess = (v, title, opt, cut = null) => {
    if (!times.length) return '';
    const at = cut ? cutShortSlot(times, { ...cut, taken, now }) : freeShortSlot(times, { ...opt, taken, now });
    put('short', Date.parse(at), { state: 'waiting', video: v.id, title });
    taken.push(at);
    return at;
  };
  for (const { v, d, ms } of waitingLong.sort((a, b) => a.ms - b.ms)) {
    let prevAt = ''; // kati Shorts: aik usi raat, agli agle din (publish.js cutShortSlot)
    (v.render?.shorts || []).slice(0, Number(sch.shorts_per_day) || 2).forEach((s, i) => {
      if (s?.url) prevAt = guess(v, v.seo?.shorts?.[i]?.title || s.title_roman || titleOf(v), null, { date: d, longAt: new Date(ms).toISOString(), prevAt }) || prevAt;
    });
  }
  for (const v of live.filter((x) => isShort(x) && x.status === 'ready' && !x.youtube?.video_id && !x.yt_review?.rejected_at && x.render?.shorts?.[0]?.url).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))) guess(v, titleOf(v), {});
  // khaali lambi video: kyun khaali hai
  const out = [...rows.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 12);
  for (const r of out) {
    if (r.kind !== 'long' || r.state !== 'empty') continue;
    const day = pkParts(new Date(r.at)).date;
    r.note = sch.paused ? 'paused' : pkDateTime(day, '06:00').getTime() > now ? 'robot' : '';
  }
  return { rows: out, paused: Boolean(sch.paused), auto: settings.youtube?.mode === 'api' };
}

/**
 * Sync: channel ki ginti, 28 din ki roz ki ginti, traffic sources, aur har uploaded video ki haalat + ginti. Dashboard
 * (Netlify 10 s) aur cron dono chalate hain: 4 sawal, saath saath. Jo na mile woh khaali (purana rehta hai).
 */
async function sync({ videos = [] } = {}) {
  if (!YT.connected()) return { connected: false };
  const end = todayPK();
  const start = addDays(end, -27);
  const ids = videos.flatMap((v) => [v.youtube?.video_id, ...(v.youtube?.shorts || []).map((s) => s?.video_id)]).filter(Boolean);
  const old = (await db.get(OVERVIEW)) || {};
  const errors = [];
  const take = (what, p) => p.catch((e) => (errors.push(`${what}: ${String(e.message).slice(0, 160)}`), null));
  const [channel, daily, traffic, info, geo] = await Promise.all([take('channel', YT.myChannel()), take('analytics', YT.channelDaily(start, end)), take('traffic', YT.trafficSources(start, end)), take('videos', YT.videoInfo([...new Set(ids)].slice(0, 100))), take('countries', YT.countries(start, end))]);
  const out = {
    synced_at: new Date().toISOString(),
    login_ok_at: channel ? new Date().toISOString() : old.login_ok_at || '', // Google ne login maana (synced_at nakami par bhi likha jata hai)
    range: { start, end },
    channel: channel || old.channel || null,
    daily: daily || old.daily || [],
    traffic: traffic || old.traffic || [],
    countries: geo || old.countries || [],
    videos: { ...(old.videos || {}), ...(info || {}) },
    errors,
  };
  await db.set(OVERVIEW, out);
  if (errors.length) log(`youtube sync: ${errors.join(' | ')}`);
  return out;
}
const overview = async () => (await db.get(OVERVIEW)) || null;

/* ---------------------------------------------------------------- Comments (malik 2026-12-23) */
// "comment bhi show hony chye isy mai click yahi AI write k jawab de skun" — YouTube page ka Comments tab: channel ki
// sab videos ke naye comments, har ek ke neeche "AI write" (mashwara, malik badal sakta hai) aur "Send reply".
// Jawab sirf malik ke "Send reply" dabane par jata hai: robot khud kabhi jawab nahi bhejta.

/** YouTube video id → dashboard ki video (lambi video, us ki kati hui Shorts, akeli Short) */
function videoMap(videos) {
  const m = new Map();
  for (const v of videos || []) {
    const title = v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_en || v.idea?.title_roman || '';
    if (v.youtube?.video_id) m.set(v.youtube.video_id, { id: v.id, title, short: v.kind === 'short' });
    (v.youtube?.shorts || []).forEach((s, i) => s?.video_id && s.video_id !== v.youtube?.video_id && m.set(s.video_id, { id: v.id, title: s.title || v.seo?.shorts?.[i]?.title || title, short: true }));
  }
  return m;
}

/** Comments tab ka data: { list, fetched_at, channel } — har comment ke saath us ki video ka naam */
async function comments({ videos = [] } = {}) {
  if (!YT.connected()) return { connected: false, list: [] };
  const ov = (await db.get(OVERVIEW)) || {};
  let channel = ov.channel || null;
  if (!channel?.id) channel = await YT.myChannel();
  const raw = await YT.listComments(channel?.id || '', 60);
  const map = videoMap(videos);
  const info = ov.videos || {};
  const list = raw.map((c) => {
    const v = map.get(c.video);
    return { ...c, title: v?.title || info[c.video]?.title || 'YouTube video', dash: v?.id || '', short: Boolean(v?.short), url: `https://www.youtube.com/watch?v=${c.video}&lc=${c.id}`, answered: c.mine || (c.replies || []).some((r) => r.mine) };
  });
  return { connected: true, list, fetched_at: new Date().toISOString(), channel: { id: channel?.id || '', title: channel?.title || '' } };
}

/** AI ka mashwara (jata nahi): video ke script ke facts se, saada English, chhota */
async function commentAi({ text, author = '', video = '', videos = [] }) {
  const c = String(text || '').trim();
  if (!c) throw new UserError('Comment khaali hai.', 400);
  if (MOCK) return `Thanks ${String(author).replace(/^@/, '') || 'friend'}! Glad you enjoyed it. More animal facts are coming soon!`;
  const dash = videos.find((v) => v.youtube?.video_id === video || (v.youtube?.shorts || []).some((s) => s?.video_id === video));
  const title = dash?.seo?.titles?.[dash.seo?.chosen_title || 0] || dash?.idea?.title_en || '';
  const facts = (dash?.script?.lines || []).map((l) => l.text_roman || l.text_ur).filter(Boolean).join(' ').slice(0, 3000);
  const { llmJson } = require('./llm');
  const r = await llmJson({
    kind: 'reply',
    system: 'You write replies from a friendly animal-facts YouTube channel (Wild IQ) to viewer comments. Reply in simple, warm English, 1–2 sentences, max 220 characters, in the language of the comment if it is not English. Rules: talk only about what the video says (the video facts below); never invent a new fact, number or link; never encourage touching, feeding or keeping wild animals; for a bite, sting, a sick pet or any health question say kindly to ask a vet or doctor (and in an emergency to call local emergency services); never argue, never insult, no politics or religion; a spam or rude comment gets a short polite thank-you only. Return JSON: {"reply":"..."}',
    prompt: `Video title: ${title}\nVideo facts: ${facts || '(not known)'}\nComment by ${author}: "${c.slice(0, 1500)}"`,
    temperature: 0.6,
  });
  const out = String(r?.data?.reply || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!out) throw new UserError('AI ne jawab nahi diya — dobara dabayein.', 503);
  return out;
}

/** Malik ka jawab YouTube par (History mein line) */
async function commentReply({ parent, text, video = '', title = '' }) {
  const t = String(text || '').trim();
  if (!parent || !t) throw new UserError('Jawab khaali hai.', 400);
  if (t.length > 2000) throw new UserError('Jawab bohat lamba hai (2000 harf tak).', 400);
  const r = await YT.replyComment(parent, t);
  await record({ kind: 'comment', video, title, detail: `Comment ka jawab diya: "${t.slice(0, 140)}"` }).catch(() => {});
  return r;
}

/**
 * Publish ke baad (cron, din mein 4 dafa): jo video YouTube par Public ho chuki → record par live_at, channel ka comment
 * (seo.pinned_comment) ek dafa, History mein line. YouTube ne rad ki ho (processing fail / rejected) to History mein ghalti.
 */
async function afterPublish({ listVideos, patchVideo, settings }) {
  if (!YT.connected() || settings?.youtube?.mode !== 'api') return { checked: 0 };
  const vids = (await listVideos(40)).filter((v) => v.youtube?.mode === 'api' && v.youtube?.video_id && !v.youtube?.live_at);
  if (!vids.length) return { checked: 0 };
  const info = await YT.videoInfo(vids.map((v) => v.youtube.video_id));
  let live = 0;
  for (const v of vids) {
    const i = info[v.youtube.video_id];
    const title = v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_en || '';
    if (!i) continue;
    if (['failed', 'rejected'].includes(i.upload)) {
      if (v.youtube.error_seen !== i.upload) {
        await record({ kind: 'error', ok: false, video: v.id, title, yt: v.youtube.video_id, url: v.youtube.url, detail: `YouTube: ${i.upload}${i.reason ? ` (${i.reason})` : ''}` });
        await patchVideo(v.id, (x) => {
          x.youtube.error_seen = i.upload;
        });
      }
      continue;
    }
    if (i.privacy !== 'public') continue;
    live++;
    const text = String(v.seo?.pinned_comment || '').trim();
    let comment = '';
    let why = '';
    if (text) {
      try {
        comment = (await YT.postComment(v.youtube.video_id, text)).id;
      } catch (e) {
        why = String(e.message).slice(0, 200);
      }
    }
    await patchVideo(v.id, (x) => {
      x.youtube.live_at = new Date().toISOString();
      if (comment) x.youtube.comment_id = comment;
    });
    await record({ kind: 'live', video: v.id, title, yt: v.youtube.video_id, url: v.youtube.url, detail: 'Public ho gayi' });
    if (text) await record({ kind: 'comment', ok: Boolean(comment), video: v.id, title, yt: v.youtube.video_id, url: v.youtube.url, detail: comment ? 'Comment lag gaya — YouTube Studio mein Pin karein' : `Comment nahi laga: ${why}` });
  }
  return { checked: vids.length, live };
}

/**
 * Private test upload (Setup ka step 4): sab se nayi bani hui video / Short ki file, Private, subscribers ko khabar nahi,
 * schedule nahi. Kamyab ho to settings.youtube.test = { ok, video_id, url, at } — tab hi automatic scheduling on hoti hai.
 */
async function testUpload({ listVideos, getSettings, saveSettings, downloadTo, withTmp }) {
  const vids = await listVideos(40);
  const pick = vids.find((v) => v.render?.shorts?.[0]?.url) || vids.find((v) => v.render?.final_url);
  if (!pick) throw new Error('Test ke liye koi bani hui video ya Short nahi mili. Pehle ek Short banayein.');
  const url = pick.render?.shorts?.[0]?.url || pick.render.final_url;
  const settings = await getSettings();
  const path = require('path');
  return withTmp(async (dir) => {
    const file = path.join(dir, 'test.mp4');
    await downloadTo(url, file);
    try {
      const up = await YT.uploadVideo({ file, title: `${settings.channel?.name || 'Wild IQ'} — private test upload`, description: 'Private test upload from the dashboard. You can delete this video in YouTube Studio.', tags: [], categoryId: '15', notify: false });
      const test = { ok: true, video_id: up.id, url: up.url, at: new Date().toISOString() };
      await saveSettings({ youtube: { test } });
      await record({ kind: 'test', video: pick.id, title: 'Private test upload', yt: up.id, url: up.url, detail: 'Private test kamyab — ab automatic scheduling on kar sakte hain' });
      return test;
    } catch (e) {
      await saveSettings({ youtube: { test: { ok: false, at: new Date().toISOString(), error: String(e.message).slice(0, 300) } } });
      await record({ kind: 'error', ok: false, video: pick.id, title: 'Private test upload', detail: String(e.message) });
      throw e;
    }
  });
}

/**
 * YouTube ka login khatam hone se PEHLE yaad dehani (malik 2026-12-24: "sath din pury hony sy phly muujhe dashbaord pr msg
 * dedo kiya krna hy"). Google ki app "Testing" par ho to login Connect ke 7 din baad khatam hota hai. Wapas:
 * null (kuch nahi kehna) | { state: 'soon' | 'over', expires_at }. App "In production" ho to 7 din baad bhi sync chalti
 * rehti hai: tab (ok_at khatam hone ke waqt ke baad ka) us login par phir kabhi message nahi.
 */
const LOGIN_DAYS = 7;
const REMIND_DAYS = 2;
function loginReminder({ saved_at = '', ok_at = '', now = Date.now() }) {
  const from = Date.parse(saved_at);
  if (!from) return null;
  const end = from + LOGIN_DAYS * 864e5;
  if (now < end - REMIND_DAYS * 864e5 || Date.parse(ok_at) > end + 36e5) return null;
  return { state: now < end ? 'soon' : 'over', expires_at: new Date(end).toISOString() };
}
/** Dashboard ke liye: overview sirf tab parha jata hai jab message ka waqt ho (har poll par database ka kharch nahi) */
async function loginNote(saved_at, now = Date.now()) {
  if (!loginReminder({ saved_at, now })) return null;
  return loginReminder({ saved_at, ok_at: (await db.get(OVERVIEW).catch(() => null))?.login_ok_at, now });
}
/**
 * Approve se pehle (API mode): login khatam ho chuka ho to upload nakaam hoti — yahin rok, video "ready" hi rehti hai
 * (malik 2026-12-24: "kch block krdo"). Tareekh par bharosa nahi: 7 din ke baad Google se poocha jata hai, login chalta
 * ho to Approve nahi rukta; Google ka jawab na aaye (network) to bhi nahi.
 */
async function needLogin(saved_at, { now = Date.now(), ping = () => (YT.resetToken(), YT.accessToken()) } = {}) {
  if (loginReminder({ saved_at, now })?.state !== 'over') return;
  try {
    await ping();
  } catch (e) {
    if (/invalid_grant|expired or revoked/i.test(e.message)) throw new UserError('YouTube ka login khatam ho chuka hai, is liye Approve ruka hai. Upar "Connect again" dabayein, phir dobara Approve karein. Video mehfooz hai.', 409);
  }
}

/** Setup ke qadam aur haalat (Setup page): kis cheez ka set hona baqi */
function setupState({ keys = {}, settings = {}, scopes = null }) {
  const has = (n) => Boolean(keys[n]);
  const test = settings.youtube?.test || null;
  return {
    client: has('YT_CLIENT_ID') && has('YT_CLIENT_SECRET'),
    connected: has('YT_REFRESH_TOKEN') && YT.connected(),
    channel: settings.youtube?.channel_title ? { id: settings.youtube.channel_id || '', title: settings.youtube.channel_title } : null,
    scopes: scopes ? { ok: YT.SCOPES.every((s) => scopes.includes(s)), missing: YT.SCOPES.filter((s) => !scopes.includes(s)) } : null,
    test,
    auto: settings.youtube?.mode === 'api',
    mock: MOCK,
  };
}

module.exports = { needLogin, loginReminder, loginNote, record, history, sync, overview, comments, commentAi, commentReply, videoMap, afterPublish, testUpload, setupState, slotOf, upcoming, HISTORY, OVERVIEW };
