'use strict';
/**
 * Qadam 9 — Seekhna: YouTube se views / watch time → har video par save; category weights (0.6–1.6) → agle topics mein istemal.
 *
 * 2026-12-30: weights ab SHORTS se bante hain. Pehle sirf lambi videos ginti thin; un ke views 2, 24, 36 the, is liye
 * "predators" 0.6 (kam banao) ho gaya jab ke black panther (1,232) aur honey badger (948) sab se zyada chalne wali Shorts
 * thin. Lambi videos tab ginti mein aati hain jab un ke apne views kisi baat ka saboot hon (LONG_MIN).
 */
const YT = require('../lib/youtube');
const { db } = require('../lib/db');
const { listVideos, patchVideo, isShort } = require('../lib/state');
const { todayPK, addDays, log, clamp } = require('../lib/core');

const MIN_DAYS = 2; // is se nayi Short ka faisla jaldi hai
const LAST_SHORTS = 40;
const LAST_LONG = 15;
const LONG_MIN = 100; // lambi videos ke ausat views is se kam = un se kuch nahi seekhte
const DOUBT = 2; // itni "aam" videos ka wazan har category par: ek hi Short se faisla nahi palat'ta

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

/**
 * videos → { category: weight }. Har video ka number = aadha us ke views, aadha us ka dekha gaya hissa (avp), dono apni
 * qism ke ausat ke muqable mein (1 = aam). Wood ants: views bohat, magar log 33% par chhor gaye — woh "achhi" nahi.
 */
function learnWeights(videos, now = Date.now()) {
  const old = (at) => at && now - Date.parse(at) > MIN_DAYS * 864e5;
  const wentAt = (v) => v.published_at || v.youtube?.publish_at || v.youtube?.at || v.date;
  const shorts = [];
  const long = [];
  for (const v of videos || []) {
    const cat = v.idea?.category;
    if (!cat) continue;
    if (v.analytics?.views > 0 && old(wentAt(v))) (isShort(v) ? shorts : long).push({ cat, views: v.analytics.views, avp: v.analytics.avp || 0 });
    // lambi video se kati Shorts: apne views (updateAnalytics)
    if (!isShort(v)) for (const s of v.youtube?.shorts || []) if (s?.stats?.views > 0 && old(s.publish_at)) shorts.push({ cat, views: s.stats.views, avp: s.stats.avp || 0 });
  }
  const rows = [];
  const add = (list) => {
    if (list.length < 3) return;
    const views = mean(list.map((x) => x.views)) || 1;
    const avp = mean(list.map((x) => x.avp).filter((x) => x > 0));
    for (const x of list) {
      const v = Math.min(3, x.views / views);
      rows.push({ cat: x.cat, n: x.avp > 0 && avp ? (v + x.avp / avp) / 2 : v });
    }
  };
  add(shorts.slice(0, LAST_SHORTS));
  if (mean(long.slice(0, LAST_LONG).map((x) => x.views)) >= LONG_MIN) add(long.slice(0, LAST_LONG));
  const out = {};
  for (const cat of new Set(rows.map((r) => r.cat))) {
    const mine = rows.filter((r) => r.cat === cat).map((r) => r.n);
    out[cat] = Math.round(clamp((mine.reduce((s, x) => s + x, 0) + DOUBT) / (mine.length + DOUBT), 0.6, 1.6) * 100) / 100;
  }
  return out;
}

async function updateAnalytics() {
  if (!YT.connected()) return { skipped: 'YouTube juri nahi' };
  const vids = (await listVideos(60)).filter((v) => v.youtube?.video_id && v.status === 'published');
  if (!vids.length) return { videos: 0 };
  const cuts = (v) => (isShort(v) ? [] : (v.youtube?.shorts || []).filter((s) => s?.video_id && s.video_id !== v.youtube.video_id));
  const ids = [...new Set(vids.flatMap((v) => [v.youtube.video_id, ...cuts(v).map((s) => s.video_id)]))].slice(0, 200);
  const [stats, an] = await Promise.all([YT.videoStats(ids).catch((e) => (log('stats', e.message), {})), YT.analytics(ids, addDays(todayPK(), -90), todayPK()).catch((e) => (log('analytics', e.message), {}))]);
  for (const v of vids) {
    const s = stats[v.youtube.video_id] || {};
    const a = an[v.youtube.video_id] || {};
    await patchVideo(v.id, (x) => {
      x.analytics = { views: s.views ?? a.views ?? x.analytics?.views ?? 0, likes: s.likes ?? a.likes ?? 0, comments: s.comments ?? 0, avd: a.avd ?? x.analytics?.avd ?? 0, avp: a.avp ?? x.analytics?.avp ?? 0, subs: a.subs ?? 0, updated_at: new Date().toISOString() };
      for (const c of cuts(x)) {
        const cs = stats[c.video_id];
        const ca = an[c.video_id];
        if (cs || ca) c.stats = { views: cs?.views ?? ca?.views ?? c.stats?.views ?? 0, avp: ca?.avp ?? c.stats?.avp ?? 0 };
      }
    });
  }
  const weights = learnWeights(await listVideos(60));
  if (Object.keys(weights).length) await db.set('weights', weights);
  log(`analytics: ${vids.length} videos, weights ${JSON.stringify(weights)}`);
  return { videos: vids.length, weights };
}

module.exports = { updateAnalytics, learnWeights };
