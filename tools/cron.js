'use strict';
/**
 * tools/cron.js — dashboard ke roz ke kaam GitHub Actions par (2026-12-21: dashboard Netlify par, jahan aik jawab sirf 10 s).
 * Wohi kaam jo /api/cron aur /api/social-tick karte the: Instagram / TikTok / Facebook ki jo post ka waqt aa gaya.
 * Roz ki video yahan se nahi: woh run.yml ka apna cron (01:00 UTC) chalata hai.
 * Chalao: node tools/cron.js morning|day|night   (env: KV_REST_API_URL, KV_REST_API_TOKEN, KEYS_SECRET, APP_URL)
 */
const Keys = require('../worker/lib/keys');
const Social = require('../worker/lib/social');

(async () => {
  const which = process.argv[2] || 'day';
  await Keys.loadKeys({ maxAge: 60e3 }).catch(() => {});
  const base = Social.baseUrl(null);
  const out = await Social.tick({ base, ...(which === 'morning' ? { until: Date.now() + 40e3 } : {}) });
  console.log('social tick', which, JSON.stringify(out || {}).slice(0, 500));
  // YouTube (lib/ytmodule.js): jo video Public ho gayi us par comment + History, phir channel / videos ki ginti taza
  const YT = require('../worker/lib/youtube');
  if (YT.connected()) {
    const S = require('../worker/lib/state');
    const M = require('../worker/lib/ytmodule');
    const settings = await S.getSettings();
    const after = await M.afterPublish({ listVideos: S.listVideos, patchVideo: S.patchVideo, settings }).catch((e) => ({ error: e.message }));
    const synced = await M.sync({ videos: await S.listVideos(60) }).catch((e) => ({ error: e.message }));
    console.log('youtube', JSON.stringify(after), synced?.error || `sync ${synced?.synced_at || ''} ${(synced?.errors || []).join(' | ')}`);
  }
})().catch((e) => {
  console.error('cron ghalti:', e.message);
  process.exit(1);
});
