'use strict';
/**
 * Qadam 9 — Seekhna: YouTube se views / watch time → har video par save; category weights (0.6–1.6) → agle topics mein istemal.
 */
const YT = require('../lib/youtube');
const { db } = require('../lib/db');
const { listVideos, patchVideo, isShort } = require('../lib/state');
const { todayPK, addDays, log, clamp } = require('../lib/core');

async function updateAnalytics() {
  if (!YT.connected()) return { skipped: 'YouTube juri nahi' };
  const vids = (await listVideos(60)).filter((v) => v.youtube?.video_id && v.status === 'published');
  if (!vids.length) return { videos: 0 };
  const ids = vids.map((v) => v.youtube.video_id);
  const [stats, an] = await Promise.all([YT.videoStats(ids).catch((e) => (log('stats', e.message), {})), YT.analytics(ids, addDays(todayPK(), -90), todayPK()).catch((e) => (log('analytics', e.message), {}))]);
  for (const v of vids) {
    const s = stats[v.youtube.video_id] || {};
    const a = an[v.youtube.video_id] || {};
    await patchVideo(v.id, (x) => {
      x.analytics = { views: s.views ?? a.views ?? x.analytics?.views ?? 0, likes: s.likes ?? a.likes ?? 0, comments: s.comments ?? 0, avd: a.avd ?? x.analytics?.avd ?? 0, avp: a.avp ?? x.analytics?.avp ?? 0, subs: a.subs ?? 0, updated_at: new Date().toISOString() };
    });
  }
  // category weights: kam se kam 2 din purani videos, aakhri 15
  const fresh = await listVideos(60);
  // akeli Shorts ke views lambi videos se bilkul alag hote hain: woh ginti mein aati hain (upar), weights mein nahi
  const aged = fresh.filter((v) => !isShort(v) && v.analytics?.views && v.published_at && Date.now() - new Date(v.published_at).getTime() > 2 * 864e5).slice(0, 15);
  const weights = {};
  if (aged.length >= 3) {
    const avg = aged.reduce((s, v) => s + v.analytics.views, 0) / aged.length;
    const byCat = {};
    for (const v of aged) (byCat[v.idea?.category] ||= []).push(v.analytics.views);
    for (const [cat, arr] of Object.entries(byCat)) weights[cat] = Math.round(clamp(arr.reduce((s, x) => s + x, 0) / arr.length / (avg || 1), 0.6, 1.6) * 100) / 100;
    await db.set('weights', weights);
  }
  log(`analytics: ${vids.length} videos, weights ${JSON.stringify(weights)}`);
  return { videos: vids.length, weights };
}

module.exports = { updateAnalytics };
