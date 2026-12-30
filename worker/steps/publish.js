'use strict';
/**
 * Qadam 8 — Publish:
 *   youtube.mode = 'api'    → lambi video + aaj ke Shorts YouTube par (private + publishAt = scheduled)
 *   youtube.mode = 'manual' → kuch upload nahi; video "approved" (dashboard ka kit: download + copy-paste)
 */
const path = require('path');
const YT = require('../lib/youtube');
const { downloadTo } = require('../lib/files');
const { withTmp, pkDateTime, todayPK, addDays, pkParts, log, UserError } = require('../lib/core');
const { patchVideo, listVideos, isShort } = require('../lib/state');
const Hist = require('../lib/ytmodule'); // YouTube page ki History (har upload / ghalti)

const Meta = require('../lib/ytmeta'); // upload ki details ek jagah: yahan se jati hain, dashboard ka "YouTube details" wohi dikhata hai
const titleOf = (v) => v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_en || v.idea?.title_roman || '';

/** Aaj ka slot guzar gaya ho to agla din */
function slotFor(date, time, minLeadMin = 20) {
  let d = date;
  let at = pkDateTime(d, time);
  if (at.getTime() < Date.now() + minLeadMin * 60e3) {
    d = addDays(date, 1);
    at = pkDateTime(d, time);
  }
  return at.toISOString();
}

/**
 * Short ka agla KHAALI waqt (PKT), 2026-12-23. `from` din se aage, short_times ki tarteeb mein pehla waqt jo
 *   (a) 20 minute baad ka ho,
 *   (b) `after` ke baad ho — kati hui Short apni lambi video ke Public hone se PEHLE kabhi nahi lagti (video raat 11:00,
 *       Shorts raat 2:00 aur subah 4:00: "aaj raat 2:00" video se pehle hota),
 *   (c) kisi aur Short ne na liya ho (`taken`: ISO waqt) — malik: "aik video ka 2 short bnaounga baki do manual waly add
 *       krunga": kati hui aur akeli Short dono isi se waqt leti hain, is liye do Shorts ek hi waqt par nahi lagti.
 */
function freeShortSlot(times, { from = '', after = '', taken = [], now = Date.now(), days = 30 } = {}) {
  const start = from || pkParts(new Date(now)).date; // `from` na ho to "abhi" wala din
  const min = (t) => Number(String(t).split(':')[0]) * 60 + Number(String(t).split(':')[1]);
  const list = [...new Set((Array.isArray(times) ? times : []).filter((t) => /^\d{1,2}:\d{2}$/.test(String(t || ''))))].sort((a, b) => min(a) - min(b));
  if (!list.length) return new Date(now + 25 * 60e3).toISOString();
  const floor = Math.max(now + 20 * 60e3, Date.parse(after || '') || 0);
  const busy = new Set(taken.map((t) => Date.parse(t)).filter(Boolean));
  for (let k = 0; k < days; k++) {
    for (const t of list) {
      const at = pkDateTime(addDays(start, k), t).getTime();
      if (at > floor && !busy.has(at)) return new Date(at).toISOString();
    }
  }
  return new Date(floor + 5 * 60e3).toISOString();
}

/** Aane wale waqt jo kisi Short (kati hui ya akeli) ne pehle hi le liye hain, ISO */
async function takenShortSlots(now = Date.now()) {
  const out = [];
  for (const v of await listVideos(60)) for (const s of v.youtube?.shorts || []) if (s?.publish_at && Date.parse(s.publish_at) > now) out.push(s.publish_at);
  return out;
}

/**
 * Lambi video se kati Short ka waqt (malik 2026-12-23: "long video k din dono short usi din … k aik dusra?" — faisla:
 * aik usi raat, doosra agle din). prevAt = isi video ki pichhli Short ka waqt: ho to us ke AGLE din ka pehla khaali waqt,
 * warna lambi video ke baad ka pehla khaali waqt. Beech ke khaali waqt malik ki "Create Short" Shorts ke liye.
 */
function cutShortSlot(times, { date = '', longAt = '', prevAt = '', taken = [], now = Date.now() } = {}) {
  if (prevAt) return freeShortSlot(times, { from: addDays(pkParts(new Date(prevAt)).date, 1), after: longAt, taken, now });
  return freeShortSlot(times, { from: date, after: longAt, taken, now });
}
/** Akeli Short ke liye agle n khaali waqt (Approve par malik chunta hai) */
function freeShortSlots(settings, n = 6, now = Date.now(), taken = []) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const at = freeShortSlot(settings.schedule?.short_times, { taken: [...taken, ...out], now });
    if (out.includes(at)) break;
    out.push(at);
  }
  return out;
}

/** Akeli Short ka waqt: short_times mein se agla khaali waqt (PKT) */
const nextShortSlot = (settings, now = Date.now(), taken = []) => freeShortSlot(settings.schedule?.short_times, { taken, now });

async function uploadLong(video, settings, dir) {
  const seo = video.seo;
  const meta = Meta.longMeta(video, settings);
  const title = meta.title;
  if (!title) throw new UserError('Is video ka title nahi bana (SEO adhoora hai). "Redo SEO" chala kar dobara Approve karein.');
  const file = path.join(dir, 'final.mp4');
  await downloadTo(video.render.final_url, file);
  const publishAt = slotFor(video.date >= todayPK() ? video.date : todayPK(), settings.schedule.video_time);
  const up = await YT.uploadVideo({ file, ...meta, publishAt });
  const sent = Meta.sentOf(meta, { thumbnail: 'none', captions: [] }); // jo sach mein gaya (record par youtube.sent)
  await Hist.record({ kind: 'upload', video: video.id, title, yt: up.id, url: up.url, detail: `Lambi video upload — Public hogi ${publishAt}` });
  const thumb = seo.thumbnails?.[seo.chosen_thumb || 0];
  if (thumb?.url) {
    const tf = path.join(dir, 'thumb.jpg');
    await downloadTo(thumb.url, tf).then(() => YT.setThumbnail(up.id, tf)).then(() => {
      sent.thumbnail = 'set';
    }, async (e) => {
      // video upload ho chuki: thumbnail ki nakami usay nahi rokti, lekin malik ko History mein saaf nazar aaye
      log('thumbnail set', e.message);
      sent.thumbnail = 'failed';
      sent.thumbnail_error = String(e.message || e).slice(0, 200);
      await Hist.record({ kind: 'error', ok: false, video: video.id, title, yt: up.id, url: up.url, detail: `Thumbnail nahi lagi (video upload ho gayi). Aksar wajah: channel ka phone verify nahi hua — youtube.com/verify par ek dafa verify karein, phir yeh thumbnail YouTube Studio mein laga dein. YouTube ka jawab: ${String(e.message || e).slice(0, 200)}` }).catch(() => {});
    });
  }
  if (video.render.srt_url) {
    const sf = path.join(dir, 'captions.srt');
    await downloadTo(video.render.srt_url, sf).then(() => YT.uploadCaptions(up.id, sf, 'en', 'English')).then(() => sent.captions.push('English'), (e) => log('captions', e.message));
  }
  if (video.render.srt_hi_url) {
    // Hindi subtitles (2026-12-18, lib/hindi.js): wohi alfaaz Devanagari mein, doosri zuban ki file
    const hf = path.join(dir, 'captions-hi.srt');
    await downloadTo(video.render.srt_hi_url, hf).then(() => YT.uploadCaptions(up.id, hf, 'hi', 'Hindi')).then(() => sent.captions.push('Hindi'), (e) => log('captions hi', e.message));
  }
  return { ...up, publish_at: publishAt, title, sent };
}

async function uploadShort(video, i, settings, dir, publishAt) {
  const s = video.render.shorts[i];
  const meta = Meta.cutShortMeta(video, i, settings); // description ke aakhir mein lambi video ka link ("Full video: …")
  const file = path.join(dir, `short-${i + 1}.mp4`);
  await downloadTo(s.url, file);
  const up = await YT.uploadVideo({ file, ...meta, publishAt });
  await Hist.record({ kind: 'upload', video: video.id, title: meta.title, yt: up.id, url: up.url, detail: `Short ${i + 1} upload — Public hogi ${publishAt}` });
  return { ...up, publish_at: publishAt, title: meta.title, sent: Meta.sentOf(meta) };
}

/**
 * Akeli Short (record par kind: 'short', steps/short.js) ka API-mode upload. Us ki ek hi file hai (render.shorts[0]) aur
 * title / description us ke apne (seo.titles, seo.description). Yeh schedule se bahar hai, is liye video_time /
 * short_times ka intezar nahi: 25 minute baad ka waqt. (API mode abhi chala nahi — Google ka audit baqi hai.)
 */
async function publishSolo(video, settings) {
  if (video.youtube?.video_id) return { mode: 'api', video_id: video.youtube.video_id, url: video.youtube.url, shorts: 0 }; // pehle hi upload ho chuki
  const s = video.render?.shorts?.[0];
  if (!s?.url) throw new UserError('Is Short ki file Storage se hata di gayi hai, is liye upload nahi ho sakti.');
  return withTmp(async (dir) => {
    const meta = Meta.soloMeta(video, settings);
    const title = meta.title;
    const file = path.join(dir, 'short-1.mp4');
    await downloadTo(s.url, file);
    // dashboard ke Shorts ke waqt (Settings → Schedule → short_times) mein se agla jo 20 minute baad ho — naya schedule nahi
    const taken = await takenShortSlots().catch(() => []);
    // malik ka chuna hua waqt (Approve ki list, video.yt_pick) — abhi bhi khaali aur 20 minute se aage ho to wohi
    const pick = String(video.yt_pick || '');
    const publishAt = Date.parse(pick) > Date.now() + 20 * 60e3 && !taken.some((t) => Date.parse(t) === Date.parse(pick)) ? new Date(pick).toISOString() : nextShortSlot(settings, Date.now(), taken);
    const up = await YT.uploadVideo({ file, ...meta, publishAt });
    const sent = Meta.sentOf(meta);
    await Hist.record({ kind: 'upload', video: video.id, title, yt: up.id, url: up.url, detail: `Akeli Short upload — Public hogi ${publishAt}` });
    await patchVideo(video.id, (v) => {
      v.youtube = { ...(v.youtube || {}), mode: 'api', video_id: up.id, url: up.url, publish_at: publishAt, sent, shorts: [{ video_id: up.id, url: up.url, publish_at: publishAt, title }] };
      v.status = 'published';
      v.published_at = new Date().toISOString();
    });
    return { mode: 'api', video_id: up.id, url: up.url, shorts: 1 };
  });
}

async function publish(video, settings) {
  if (settings.youtube.mode !== 'api') {
    await patchVideo(video.id, (v) => {
      v.status = 'approved';
      v.approved_at = new Date().toISOString();
      v.youtube = { mode: 'manual', shorts: (v.render?.shorts || []).map(() => ({ mode: 'manual' })) };
    });
    return { mode: 'manual' };
  }
  if (isShort(video)) return publishSolo(video, settings).catch(async (e) => {
    await Hist.record({ kind: 'error', ok: false, video: video.id, title: titleOf(video), detail: e.message });
    throw e;
  }); // akeli Short: lambi video hai hi nahi
  return withTmp(async (dir) => {
    const date = video.date >= todayPK() ? video.date : todayPK();
    // pehle se upload (Retry / do dafa Approve) = dobara nahi: duplicate upload kabhi nahi
    const long = video.youtube?.video_id ? { id: video.youtube.video_id, url: video.youtube.url, publish_at: video.youtube.publish_at } : await uploadLong(video, settings, dir).catch(async (e) => {
      await Hist.record({ kind: 'error', ok: false, video: video.id, title: titleOf(video), detail: e.message });
      throw e;
    });
    await patchVideo(video.id, (v) => {
      v.youtube = { ...(v.youtube || {}), mode: 'api', video_id: long.id, url: long.url, publish_at: long.publish_at, ...(long.sent ? { sent: long.sent } : {}), shorts: v.youtube?.shorts || [] };
      v.status = 'published';
      v.published_at = new Date().toISOString();
    });
    // aaj ke Shorts (shorts_per_day) usi video se
    const fresh = { ...video, youtube: { video_id: long.id, url: long.url, publish_at: long.publish_at } };
    const shortsDone = video.youtube?.shorts || [];
    const times = settings.schedule.short_times || ['13:00', '21:30'];
    const taken = await takenShortSlots().catch(() => []);
    let n = 0;
    let prevAt = shortsDone.map((s) => s?.publish_at || '').filter(Boolean).sort().pop() || '';
    for (let i = 0; i < (video.render.shorts || []).length && n < (settings.schedule.shorts_per_day || 2); i++) {
      if (shortsDone[i]?.video_id || !video.render.shorts[i].url) continue; // file Storage se hat chuki ho to chhor do
      try {
        const up = await uploadShort(fresh, i, settings, dir, cutShortSlot(times, { date, longAt: long.publish_at, prevAt, taken }));
        taken.push(up.publish_at);
        prevAt = up.publish_at;
        await patchVideo(video.id, (v) => {
          v.youtube.shorts = v.youtube.shorts || [];
          v.youtube.shorts[i] = { video_id: up.id, url: up.url, publish_at: up.publish_at, title: up.title, sent: up.sent };
        });
        n++;
      } catch (e) {
        log('short upload', i, e.message);
        await Hist.record({ kind: 'error', ok: false, video: video.id, title: titleOf(video), detail: `Short ${i + 1}: ${e.message}` });
      }
    }
    return { mode: 'api', video_id: long.id, url: long.url, shorts: n };
  });
}

/**
 * Jin dinon video nahi: pichli videos ke bache hue Shorts schedule karo (api mode). Wapas: kitne.
 */
async function scheduleLeftoverShorts(settings, date = todayPK()) {
  if (settings.youtube.mode !== 'api') return 0;
  // akeli Short (kind: 'short') kisi video ka "bacha hua" Short nahi: woh khud hi upload hoti hai
  const vids = (await listVideos(20)).filter((v) => v.status === 'published' && v.youtube?.video_id && (v.render?.shorts || []).length && !isShort(v));
  const times = settings.schedule.short_times || ['13:00', '21:30'];
  const taken = await takenShortSlots().catch(() => []);
  let n = 0;
  return withTmp(async (dir) => {
    for (const v of vids) {
      let prevAt = (v.youtube.shorts || []).map((s) => s?.publish_at || '').filter(Boolean).sort().pop() || '';
      for (let i = 0; i < v.render.shorts.length && n < (settings.schedule.shorts_per_day || 2); i++) {
        if (v.youtube.shorts?.[i]?.video_id || !v.render.shorts[i].url) continue; // file Storage se hat chuki ho to chhor do
        try {
          const up = await uploadShort(v, i, settings, dir, cutShortSlot(times, { date, longAt: v.youtube.publish_at, prevAt, taken }));
          taken.push(up.publish_at);
          prevAt = up.publish_at;
          await patchVideo(v.id, (x) => {
            x.youtube.shorts = x.youtube.shorts || [];
            x.youtube.shorts[i] = { video_id: up.id, url: up.url, publish_at: up.publish_at, title: up.title, sent: up.sent };
          });
          n++;
        } catch (e) {
          log('leftover short', v.id, i, e.message);
        }
      }
      if (n >= (settings.schedule.shorts_per_day || 2)) break;
    }
    return n;
  });
}

/**
 * YouTube par ja chuki lambi video ki thumbnail badalna (malik 2026-12-23: "glti sy mai thumbnail bnana bhul gya approve
 * krdi … schedule wali video mai bhi thumbnail update ho jye"). Chuni hui thumbnail (seo.chosen_thumb) YouTube par; record
 * par youtube.sent.thumbnail ('set' | 'failed') aur History mein ek line. Kabhi throw nahi karta: { ok, error }.
 * Wahan se: "New thumbnails" (run.js remakeThumbs, nayi banne ke baad) aur thumbnail chunna (api videos/<id>/choose).
 */
async function sendThumb(video) {
  const ytId = video?.youtube?.video_id;
  const thumb = video?.seo?.thumbnails?.[video.seo.chosen_thumb || 0];
  if (!ytId || !thumb?.url || isShort(video)) return { ok: false, error: 'YouTube id ya thumbnail nahi' };
  const title = video.seo?.titles?.[video.seo?.chosen_title || 0] || video.id;
  const url = video.youtube.url || `https://youtu.be/${ytId}`;
  const mark = (fields) => patchVideo(video.id, (v) => {
    if (v.youtube) v.youtube.sent = { ...(v.youtube.sent || {}), ...fields };
  }).catch((e) => log('thumbnail record', e.message));
  try {
    await withTmp(async (dir) => {
      const tf = path.join(dir, 'thumb.jpg');
      await downloadTo(thumb.url, tf);
      await YT.setThumbnail(ytId, tf);
    });
  } catch (e) {
    const error = String(e.message || e).slice(0, 200);
    log('thumbnail set', error);
    await mark({ thumbnail: 'failed', thumbnail_error: error });
    await Hist.record({ kind: 'error', ok: false, video: video.id, title, yt: ytId, url, detail: `Nayi thumbnail YouTube par nahi lagi. Aksar wajah: channel ka phone verify nahi hua — youtube.com/verify par ek dafa verify karein, phir thumbnail dobara chunein. YouTube ka jawab: ${error}` }).catch(() => {});
    return { ok: false, error };
  }
  await mark({ thumbnail: 'set', thumbnail_error: '', thumbnail_at: new Date().toISOString() });
  await Hist.record({ kind: 'thumb', video: video.id, title, yt: ytId, url, detail: 'Thumbnail badli — dashboard se chuni hui thumbnail YouTube par lag gayi' }).catch(() => {});
  log(`thumbnail: YouTube ${ytId} par lag gayi (${video.id})`);
  return { ok: true };
}

module.exports = { publish, sendThumb, scheduleLeftoverShorts, slotFor, freeShortSlot, nextShortSlot, cutShortSlot, freeShortSlots, takenShortSlots };
