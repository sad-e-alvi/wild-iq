'use strict';
/**
 * tools/check.js ka hissa: socialFlow — worker/lib/social.js (Facebook / Instagram / TikTok par ek click; Deep Explorer TV se
 * copy 2026-12-19, is channel ke naam aur captions ke saath: music nahi to music ka credit nahi).
 * Nakli Meta / TikTok (net.fetch badla hua): har request ka shape, waqt, haalat aur dobara na chalna. Koi asli post nahi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Soc = require('../worker/lib/social');
const { db } = require('../worker/lib/db');
const S = require('../worker/lib/state');

const fail = (m) => {
  throw new Error(`socialFlow: ${m}`);
};
const eq = (a, b, m) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const PK = (d, t) => Date.UTC(...d.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))), Number(t.split(':')[0]) - 5, Number(t.split(':')[1])); // PKT → ms
const TUE = '2026-12-22';
const WED = '2026-12-23';
const settings = { channel: { name: 'Sadaa-e-Alvi' }, schedule: { days: ['tue', 'thu', 'sat'], video_time: '19:00', short_times: ['13:00', '21:30'], shorts_per_day: 2 } };

/** Nakli Meta + TikTok: har request yaad, jawab script ke mutabiq */
function fakeNet() {
  const calls = [];
  const opt = { igStatus: 'FINISHED', igError: null, n: 0 };
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetch = async (url, o = {}) => {
    const u = new URL(String(url));
    const m = (o.method || 'GET').toUpperCase();
    const body = o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : typeof o.body === 'string' ? JSON.parse(o.body) : o.body ? { bytes: o.body.length } : {};
    calls.push({ m, host: u.host, path: u.pathname, q: Object.fromEntries(u.searchParams), body, headers: o.headers || {} });
    const n = ++opt.n;
    if (u.host === 'graph.facebook.com') {
      if (/\/videos$/.test(u.pathname)) return json(200, { id: `v${n}` });
      if (/\/video_reels$/.test(u.pathname)) return json(200, body.upload_phase === 'start' ? { video_id: `r${n}`, upload_url: `https://rupload.facebook.com/video-upload/v99/r${n}` } : { success: true });
      if (/\/media$/.test(u.pathname)) return json(200, { id: `c${n}` });
      if (/\/media_publish$/.test(u.pathname)) return opt.igError ? json(400, { error: opt.igError }) : json(200, { id: `m${n}` });
      if (m === 'DELETE') return json(200, { success: true });
      if (u.searchParams.get('fields') === 'status_code,status') return json(200, { status_code: opt.igStatus });
      if (u.searchParams.get('fields') === 'permalink') return json(200, { permalink: 'https://www.instagram.com/reel/x/' });
    }
    if (u.host === 'rupload.facebook.com') return json(200, { success: true });
    if (u.host === 'open.tiktokapis.com' && u.pathname.endsWith('/inbox/video/init/')) return json(200, { data: { publish_id: `p${n}`, upload_url: 'https://open-upload.tiktokapis.com/up' }, error: { code: 'ok' } });
    if (u.host === 'open.tiktokapis.com' && u.pathname === '/v2/oauth/token/') return json(200, { access_token: 'tt-new', refresh_token: 'ttr-new', expires_in: 86400, open_id: 'o1' });
    if (u.host === 'open-upload.tiktokapis.com' && m === 'PUT') return json(201, {});
    return json(404, { error: { message: `fake: ${url}` } });
  };
  return { calls, opt, fetch };
}

async function socialFlow() {
  const keep = { fetch: Soc.net.fetch, sleep: Soc.wait.sleep, auth: await db.get(Soc.AUTH) };
  const id = `20261222-soc${Math.random().toString(36).slice(2, 6)}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sadaa-soc-'));
  const f0 = path.join(dir, 's0.mp4');
  const f1 = path.join(dir, 's1.mp4');
  fs.writeFileSync(f0, Buffer.alloc(3000, 1));
  fs.writeFileSync(f1, Buffer.alloc(5000, 2));
  const video = {
    id, date: TUE, status: 'approved',
    render: { final_url: '/gh/11.sig/videos/x/final.mp4?v=1', music_credit: '', shorts: [{ url: f0, title_roman: 'Raaz 1' }, { url: f1, title_roman: 'Raaz 2' }] },
    seo: { titles: ['Hazrat Yusuf (AS) Ka Khwab - Sabr Ka Inaam'], chosen_title: 0, description: 'Lambi description\n\nSources: Surah Yusuf 12:4\n\n#IslamicStories #Urdu #Quran', hashtags: ['#IslamicStories', '#Urdu', '#Quran'], shorts: [{ title: 'Gyarah sitaron ka khwab #Shorts', description: 'Hazrat Yusuf (AS) ne bachpan mein khwab dekha.\nHazrat Yusuf …\n#Shorts #Quran' }, { title: 'Sabr ka inaam #Shorts', description: 'Poori video channel par.' }] },
  };
  try {
    // ---- waqt
    const t = Soc.slotTimes(video, settings, PK(TUE, '10:00'));
    eq([t.long, ...t.shorts], [PK(TUE, '19:00'), PK(TUE, '21:30'), PK(WED, '13:00')], 'waqt subah 10 baje');
    const late = Soc.slotTimes(video, settings, PK(TUE, '20:00'));
    eq([late.long, ...late.shorts], [PK(TUE, '20:00'), PK(TUE, '21:30'), PK(WED, '13:00')], 'video ka waqt guzar gaya: long abhi');
    const near = Soc.slotTimes(video, settings, PK(TUE, '18:55'));
    eq(near.long, PK(TUE, '18:55'), '10 minute se kam baqi: abhi');
    const solo = Soc.slotTimes({ kind: 'short', render: { shorts: [{ url: 'x' }] } }, settings, PK(TUE, '14:00'));
    eq([solo.long, ...solo.shorts], [null, PK(TUE, '21:30')], 'akeli Short: agla Short ka waqt');
    // 2026-12-21: jahan / jis din 7 baje lambi video nahi, wahan Short 2 ka waqt 7 PM (9:30 PM nahi)
    const igT = Soc.slotTimes(video, settings, PK(TUE, '10:00'), 'instagram');
    eq(igT.shorts, [PK(TUE, '19:00'), PK(WED, '13:00')], 'Instagram: lambi video nahi jati, Short 7 PM');
    const ttT = Soc.slotTimes(video, settings, PK(TUE, '10:00'), 'tiktok');
    eq(ttT.shorts, [PK(TUE, '19:00'), PK(WED, '13:00')], 'TikTok: Short 7 PM');
    const soloWed = Soc.slotTimes({ kind: 'short', render: { shorts: [{ url: 'x' }] } }, settings, PK(WED, '14:00'));
    eq(soloWed.shorts, [PK(WED, '19:00')], 'Facebook, lambi video ke baghair din: Short 7 PM');
    const moved = { ...settings, schedule: { ...settings.schedule, days: ['wed'] } };
    const soloMoved = Soc.slotTimes({ kind: 'short', render: { shorts: [{ url: 'x' }] } }, moved, PK(WED, '14:00'));
    eq(soloMoved.shorts, [PK(WED, '21:30')], 'din badla (wed lambi video ka din): wahan 9:30 PM');
    const soloTueMoved = Soc.slotTimes({ kind: 'short', render: { shorts: [{ url: 'x' }] } }, moved, PK(TUE, '14:00'));
    eq(soloTueMoved.shorts, [PK(TUE, '19:00')], 'din badla (tue ab lambi video ka din nahi): 7 PM');

    // ---- accounts: kabhi token bahar nahi
    const auth = { meta: { page: { id: 'p1', name: 'Sadaa Page', token: 'PAGE-SECRET' }, ig: { id: 'ig1', username: 'sadaa' } }, tiktok: { open_id: 'o1', name: 'Sadaa', access_token: 'TT-SECRET', refresh_token: 'TTR-SECRET', expires_at: new Date(Date.now() + 864e5).toISOString() } };
    const shown = JSON.stringify(Soc.accountsOf(auth));
    if (/SECRET/.test(shown)) fail('accountsOf ne token diya');
    eq(Soc.connected(auth), ['facebook', 'instagram', 'tiktok'], 'teeno jure');
    eq(Soc.connected({ meta: { page: { id: 'p1', token: 'x' } } }), ['facebook'], 'sirf Facebook (Instagram jura nahi)');
    if (!Soc.accountsOf({ meta: { page: { id: 'p1', token: 'x' } } }).instagram.why) fail('Instagram ke na jurne ki wajah');

    // ---- plan
    const rows = Soc.planRows(video, settings, auth, PK(TUE, '10:00'));
    eq(rows.map((r) => r.id), ['facebook-long', 'instagram-s0', 'tiktok-s0', 'facebook-s0', 'facebook-s1', 'instagram-s1', 'tiktok-s1'], 'plan ki lines (Instagram / TikTok Short 7 PM, Facebook 9:30 PM)');
    const iso = (t) => new Date(t).toISOString();
    eq(rows.filter((r) => r.piece === 'short' && r.index === 0).map((r) => `${r.platform} ${r.at}`), [`instagram ${iso(PK(TUE, '19:00'))}`, `tiktok ${iso(PK(TUE, '19:00'))}`, `facebook ${iso(PK(TUE, '21:30'))}`], 'Short 1 ka waqt har jagah');
    eq(Soc.planRows(video, settings, { meta: auth.meta }, PK(TUE, '10:00')).length, 5, 'TikTok ke baghair 5 lines');
    // 4 Shorts wali purani video, setting 2: sirf pehle 2 (malik 12-19: "jis ki 4 short bni usko 2 krna")
    const four = { ...video, render: { ...video.render, shorts: [...video.render.shorts, { url: f0 }, { url: f1 }] } };
    const two = { ...settings, schedule: { ...settings.schedule, shorts_per_video: 2 } };
    eq(Soc.planRows(four, two, auth, PK(TUE, '10:00')).map((r) => r.id), ['facebook-long', 'instagram-s0', 'tiktok-s0', 'facebook-s0', 'facebook-s1', 'instagram-s1', 'tiktok-s1'], '4 Shorts, setting 2: sirf 2');
    eq(Soc.planRows(four, settings, auth, PK(TUE, '10:00')).length, 13, 'setting na ho: sab 4');
    eq(Soc.planRows({ ...video, render: { ...video.render, shorts: [{ url: '' }, { url: f1 }] } }, settings, auth, PK(TUE, '10:00')).filter((r) => r.piece === 'short').length, 3, 'file ke baghair Short nahi');

    // ---- matn
    const ig = Soc.textFor(video, settings, { platform: 'instagram', piece: 'short', index: 0 }).text;
    if (/#shorts/i.test(ig)) fail(`Instagram matn mein #Shorts: ${ig}`);
    if (!/Full video on YouTube: Sadaa-e-Alvi/.test(ig) || /\n\n\n|undefined|CC BY/.test(ig) || (ig.match(/#/g) || []).length > 5) fail(`Short ka matn (music nahi to credit bhi nahi, 5 hashtag tak): ${ig}`);
    eq(Soc.capTags('a #1 #2 #3 #4 #5 #6 #7', 5), 'a #1 #2 #3 #4 #5', 'Instagram: 5 hashtag');
    const fbS = Soc.textFor(video, settings, { platform: 'facebook', piece: 'short', index: 1 }).text;
    if (/Poori video channel par/.test(fbS)) fail('YouTube wali line Facebook par');
    const withLink = Soc.textFor({ ...video, youtube: { url: 'https://youtu.be/abc12345' } }, settings, { platform: 'instagram', piece: 'short', index: 0 }).text;
    if (!withLink.includes('https://youtu.be/abc12345') || ig.includes('youtu')) fail(`YouTube link caption mein: ${withLink}`);
    eq(Soc.textFor(video, settings, { platform: 'facebook', piece: 'long', index: 0 }).title, video.seo.titles[0], 'long ka title');
    eq(Soc.ttChunks(30 * 1048576), { chunk: 30 * 1048576, count: 1 }, 'TikTok 30 MB: ek hissa');
    eq(Soc.ttChunks(100 * 1048576), { chunk: 10 * 1048576, count: 10 }, 'TikTok 100 MB: 10 hisse');

    // ---- connect ka state
    const st = Soc.makeState('meta', Date.now());
    if (!Soc.goodState(st, 'meta') || Soc.goodState(st, 'tiktok') || Soc.goodState(`${st}x`, 'meta') || Soc.goodState(st, 'meta', Date.now() + 16 * 60e3)) fail('connect ka state');

    // ---- asli rasta (nakli Meta / TikTok)
    const net = fakeNet();
    Soc.net.fetch = net.fetch;
    Soc.wait.sleep = async () => {};
    await db.set(Soc.AUTH, auth);
    await S.saveVideo(JSON.parse(JSON.stringify({ ...video, status: 'ready' })));
    await Soc.create(id, { settings, now: PK(TUE, '10:00') }).then(() => fail('approve se pehle plan bana'), (e) => (e.status === 409 ? null : fail(`approve: ${e.message}`)));
    await S.saveVideo(JSON.parse(JSON.stringify(video)));
    const base = 'https://sadaa.example';
    await Soc.create(id, { settings, by: 'test', now: PK(TUE, '10:00') });
    await Soc.create(id, { settings, now: PK(TUE, '10:00') }).then(() => fail('do dafa plan'), (e) => (e.status === 409 ? null : fail(e.message)));
    let plan = await Soc.work(id, { now: PK(TUE, '10:00'), base, settings });
    const by = (p) => Object.fromEntries(p.rows.map((r) => [r.id, r.status]));
    eq(by(plan), { 'facebook-long': 'scheduled', 'instagram-s0': 'prepared', 'tiktok-s0': 'waiting', 'facebook-s0': 'scheduled', 'facebook-s1': 'scheduled', 'instagram-s1': 'waiting', 'tiktok-s1': 'waiting' }, 'click ke baad');
    const vid = net.calls.find((c) => c.path === '/p1/videos');
    eq([vid.body.file_url, vid.body.published, vid.body.scheduled_publish_time, vid.body.access_token], [`${base}/gh/11.sig/videos/x/final.mp4?v=1`, 'false', String(PK(TUE, '19:00') / 1000), 'PAGE-SECRET'], 'Facebook long video ki request');
    const fin = net.calls.filter((c) => c.path === '/p1/video_reels' && c.body.upload_phase === 'finish');
    eq(fin.map((c) => [c.body.video_state, c.body.scheduled_publish_time]), [['SCHEDULED', String(PK(TUE, '21:30') / 1000)], ['SCHEDULED', String(PK(WED, '13:00') / 1000)]], 'Facebook Reels schedule');
    const rup = net.calls.find((c) => c.host === 'rupload.facebook.com');
    eq([rup.headers.authorization, rup.headers.file_url, rup.headers.offset, rup.headers.file_size, rup.body.bytes], ['OAuth PAGE-SECRET', undefined, '0', '3000', 3000], 'Reel ke bytes khud bhejte hain (file_url se rang ulta aaya tha)');
    const cont = net.calls.find((c) => c.path === '/ig1/media');
    eq([cont.body.media_type, cont.body.video_url, /#shorts/i.test(cont.body.caption)], ['REELS', f0, false], 'Instagram container');
    if (net.calls.some((c) => c.host.includes('tiktok'))) fail('TikTok waqt se pehle gaya');

    // dobara chalao: kuch dobara nahi jata
    let before = net.calls.length;
    await Soc.work(id, { now: PK(TUE, '10:05'), base, settings });
    eq(net.calls.length, before, 'dobara chalane par koi request nahi');

    // shaam ka cron (7 baje se pehle wala ghanta; 2026-12-21 se Instagram / TikTok ki Short 7 PM)
    await Soc.tick({ now: PK(TUE, '18:35'), base });
    plan = await Soc.getPlan(id);
    eq([by(plan)['instagram-s0'], by(plan)['tiktok-s0'], by(plan)['instagram-s1'], by(plan)['tiktok-s1']], ['posted', 'draft', 'prepared', 'waiting'], 'raat 9 baje ka cron');
    const init = net.calls.find((c) => c.path === '/v2/post/publish/inbox/video/init/');
    eq(init.body.source_info, { source: 'FILE_UPLOAD', video_size: 3000, chunk_size: 3000, total_chunk_count: 1 }, 'TikTok init');
    const put = net.calls.find((c) => c.m === 'PUT');
    eq([put.headers['content-range'], put.body.bytes], ['bytes 0-2999/3000', 3000], 'TikTok file');
    if (plan.rows.find((r) => r.id === 'instagram-s0').link !== 'https://www.instagram.com/reel/x/') fail('Instagram ka link');
    before = net.calls.length;
    await Soc.tick({ now: PK(TUE, '18:50'), base });
    eq(net.calls.length, before, 'doosra cron: kuch dobara nahi');

    // TikTok "Done", Facebook ki line Cancel (Facebook se hatao) aur Retry
    plan = await Soc.rowAct(id, 'tiktok-s0', 'done', { now: PK(TUE, '21:30') });
    eq(by(plan)['tiktok-s0'], 'done', 'TikTok Done');
    const reel1 = (await Soc.getPlan(id)).rows.find((r) => r.id === 'facebook-s1').ext.video_id;
    plan = await Soc.rowAct(id, 'facebook-s1', 'cancel', { now: PK(TUE, '22:00') });
    eq([by(plan)['facebook-s1'], net.calls.at(-1).m, net.calls.at(-1).path], ['cancelled', 'DELETE', `/${reel1}`], 'Facebook cancel: Facebook se bhi hata');
    plan = await Soc.rowAct(id, 'facebook-s1', 'retry', { now: PK(TUE, '22:00'), base, settings });
    eq(by(plan)['facebook-s1'], 'scheduled', 'Facebook retry');
    await Soc.rowAct(id, 'facebook-long', 'cancel', { now: PK(TUE, '20:00') }).then(() => fail('post ho chuki line cancel hui'), (e) => (e.status === 409 ? null : fail(e.message)));

    // Instagram: token khatam → Failed (saaf wajah) → Retry
    net.opt.igError = { code: 190, message: 'Session expired' };
    await Soc.tick({ now: PK(WED, '13:10'), base });
    plan = await Soc.getPlan(id);
    const bad = plan.rows.find((r) => r.id === 'instagram-s1');
    if (bad.status !== 'failed' || !/Connect/.test(bad.error)) fail(`token khatam: ${bad.status} ${bad.error}`);
    if (by(plan)['tiktok-s1'] !== 'draft') fail('ek line fail: baaki chalti rahein');
    net.opt.igError = null;
    plan = await Soc.rowAct(id, 'instagram-s1', 'retry', { now: PK(WED, '13:15'), base, settings });
    eq(by(plan)['instagram-s1'], 'posted', 'Instagram retry');

    // caption baad mein badla (YouTube link save hua): purana container chhor kar naya, phir post
    const idL = `${id}l`;
    await S.saveVideo({ ...JSON.parse(JSON.stringify(video)), id: idL });
    await Soc.create(idL, { settings, now: PK(TUE, '10:00') });
    await Soc.work(idL, { now: PK(TUE, '10:00'), base, settings });
    const c0 = (await Soc.getPlan(idL)).rows.find((r) => r.id === 'instagram-s0').ext.container;
    await S.patchVideo(idL, (x) => (x.youtube = { url: 'https://youtu.be/abc12345' }));
    await Soc.work(idL, { now: PK(TUE, '18:35'), base, settings });
    const rowL = (await Soc.getPlan(idL)).rows.find((r) => r.id === 'instagram-s0');
    const lastCont = net.calls.filter((c) => c.path === '/ig1/media').at(-1);
    if (rowL.status !== 'posted' || rowL.ext.container === c0 || !lastCont.body.caption.includes('https://youtu.be/abc12345')) fail(`naya caption: ${rowL.status} ${rowL.ext.container} ${c0}`);
    await db.del(Soc.KEY(idL));
    await S.deleteVideo(idL);
    // Instagram abhi tayyar kar raha ho: prepared rehti hai, agli baari post
    const id2 = `${id}b`;
    await S.saveVideo({ ...JSON.parse(JSON.stringify(video)), id: id2 });
    await Soc.create(id2, { settings, now: PK(TUE, '18:40') });
    net.opt.igStatus = 'IN_PROGRESS';
    plan = await Soc.work(id2, { now: PK(TUE, '18:40'), base, settings, until: Date.now() + 50 });
    if (plan.rows.find((r) => r.id === 'instagram-s0').status !== 'prepared') fail('IN_PROGRESS: prepared');
    net.opt.igStatus = 'FINISHED';
    plan = await Soc.work(id2, { now: PK(TUE, '19:10'), base, settings });
    eq(plan.rows.find((r) => r.id === 'instagram-s0').status, 'posted', 'agli baari post');
    // kisi aur ke haath mein (working, lock) line: chhui nahi jati
    await db.update(Soc.KEY(id2), (p) => Object.assign(p.rows.find((r) => r.id === 'tiktok-s1'), { status: 'working', prev: 'waiting', lock_until: new Date(PK(WED, '13:30')).toISOString() }), null);
    before = net.calls.filter((c) => c.m === 'PUT').length;
    await Soc.work(id2, { now: PK(WED, '13:05'), base, settings });
    eq(net.calls.filter((c) => c.m === 'PUT').length, before, 'working line par doosra kaam nahi');
    if (JSON.stringify(Soc.pubPlan(await Soc.getPlan(id2))).includes('lock_until')) fail('pubPlan mein andar ki cheez');
    // pehle sirf TikTok jura, baad mein Facebook / Instagram: wohi button naye accounts ki lines jorta hai, purani nahi chherta
    const id3 = `${id}c`;
    await S.saveVideo({ ...JSON.parse(JSON.stringify(video)), id: id3 });
    await db.set(Soc.AUTH, { tiktok: auth.tiktok });
    const p1 = await Soc.create(id3, { settings, now: PK(TUE, '10:00') });
    eq(p1.rows.map((r) => r.id), ['tiktok-s0', 'tiktok-s1'], 'sirf TikTok');
    await db.update(Soc.KEY(id3), (p) => (p.rows[0].status = 'draft'), null);
    await db.set(Soc.AUTH, auth);
    const p2 = await Soc.create(id3, { settings, now: PK(TUE, '18:00') });
    eq(p2.rows.map((r) => r.id).sort(), ['facebook-long', 'facebook-s0', 'facebook-s1', 'instagram-s0', 'instagram-s1', 'tiktok-s0', 'tiktok-s1'], 'baad mein Facebook / Instagram');
    eq(p2.rows.find((r) => r.id === 'tiktok-s0').status, 'draft', 'purani line wahi');
    await Soc.create(id3, { settings, now: PK(TUE, '18:00') }).then(() => fail('kuch naya nahi phir bhi plan badla'), (e) => (e.status === 409 ? null : fail(e.message)));
    await db.del(Soc.KEY(id3));
    await S.deleteVideo(id3);
    // views: Facebook video_insights, Instagram insights, TikTok list se title par milana
    net.calls.length = 0;
    const origFetch = net.fetch;
    Soc.net.fetch = async (url, o = {}) => {
      const u = new URL(String(url));
      if (u.pathname.endsWith('/video_insights')) return { ok: true, status: 200, json: async () => ({ data: [{ name: u.searchParams.get('metric'), values: [{ value: u.searchParams.get('metric') === 'total_video_views' ? 500 : 70 }] }] }) };
      if (u.pathname.endsWith('/insights')) return { ok: true, status: 200, json: async () => ({ data: [{ name: 'views', total_value: { value: 40 } }] }) };
      if (u.pathname === '/v2/video/list/') return { ok: true, status: 200, json: async () => ({ data: { videos: [{ id: 'tt9', title: 'Gyarah sitaron ka khwab', video_description: 'Gyarah sitaron ka khwab ...', view_count: 333, create_time: Math.floor(PK(TUE, '21:00') / 1000), share_url: 'https://www.tiktok.com/@x/video/tt9' }] }, error: { code: 'ok' } }) };
      return origFetch(url, o);
    };
    const vp = await Soc.refreshViews(id, { now: PK(WED, '20:00'), force: true });
    const vv = Object.fromEntries(vp.rows.map((r) => [r.id, r.views]));
    eq([vv['facebook-long'], vv['instagram-s0'], vv['tiktok-s0']], [500, 40, 333], 'views: Facebook long, Instagram, TikTok');
    if (vp.rows.find((r) => r.id === 'tiktok-s0').ext.tt_id !== 'tt9') fail('TikTok id yaad nahi rakha');
    if (!('views' in Soc.pub(vp.rows[0]))) fail('pub mein views nahi');
    // comments: Facebook + Instagram parhna, apna jawab pehchanna, jawab bhejna, overview
    const sent = [];
    Soc.net.fetch = async (url, o = {}) => {
      const u = new URL(String(url));
      const m = (o.method || 'GET').toUpperCase();
      if (m === 'GET' && u.pathname.endsWith('/comments') && u.host === 'graph.facebook.com') {
        if (u.pathname.startsWith('/c') || u.pathname.includes('/m')) return { ok: true, status: 200, json: async () => ({ data: [{ id: 'ic1', text: 'is it true?', username: 'viewer1', timestamp: new Date(PK(WED, '19:00')).toISOString(), replies: { data: [] } }, { id: 'ic2', text: 'mera apna', username: 'sadaa', timestamp: new Date(PK(WED, '19:10')).toISOString() }] }) };
        return { ok: true, status: 200, json: async () => ({ data: [{ id: 'fc1', message: 'Kya yeh sach hai?', from: { id: 'u9', name: 'Ali' }, created_time: new Date(PK(WED, '18:00')).toISOString(), comments: { data: [{ from: { id: 'p1' } }] } }, { id: 'fc2', message: 'wah', from: { id: 'u8', name: 'Sara' }, created_time: new Date(PK(WED, '18:30')).toISOString(), comments: { data: [] } }] }) };
      }
      if (m === 'POST' && /\/(comments|replies)$/.test(u.pathname)) {
        sent.push({ path: u.pathname, body: Object.fromEntries(o.body) });
        return { ok: true, status: 200, json: async () => ({ id: 'r1' }) };
      }
      return origFetch(url, o);
    };
    const cm = await Soc.refreshComments(id, { now: PK(WED, '20:00'), force: true });
    const byId = Object.fromEntries(cm.list.map((x) => [x.id, x]));
    if (!byId.fc1?.replied || byId.fc2?.replied || !byId.ic1 || byId.ic2) fail(`comments: ${JSON.stringify(cm.list.map((x) => [x.id, x.replied]))}`);
    await Soc.replyComment(id, 'ic1', 'Ji haan, sach hai.');
    eq([sent[0]?.path, sent[0]?.body.message], ['/ic1/replies', 'Ji haan, sach hai.'], 'Instagram jawab');
    await Soc.replyComment(id, 'fc2', 'Shukriya!');
    eq(sent[1]?.path, '/fc2/comments', 'Facebook jawab');
    if (!(await Soc.getComments(id)).list.find((x) => x.id === 'fc2').replied) fail('jawab ke baad replied nahi');
    await Soc.replyComment(id, 'fc2', '  ').then(() => fail('khaali jawab gaya'), () => null);
    const ov = await Soc.overview(PK(WED, '20:00'));
    const row = ov.videos.find((x) => x.id === id);
    if (!row || row.total !== row.facebook + row.instagram + row.tiktok || !ov.comments.some((x) => x.video_id === id)) fail('overview');
    await db.del(Soc.CKEY(id));
    Soc.net.fetch = origFetch;
    // koi account nahi: 428
    await db.set(Soc.AUTH, {});
    await Soc.create(id2, { settings }).then(() => fail('bina account plan'), (e) => (e.status === 428 || e.status === 409 ? null : fail(e.message)));
    await db.del(Soc.KEY(id2));
    await S.deleteVideo(id2);
    console.log('social: plan, waqt, Facebook schedule, Instagram container/publish, TikTok draft, cancel/retry/done, lock — theek');
  } finally {
    Soc.net.fetch = keep.fetch;
    Soc.wait.sleep = keep.sleep;
    if (keep.auth) await db.set(Soc.AUTH, keep.auth);
    else await db.del(Soc.AUTH);
    await db.del(Soc.KEY(id)).catch(() => {});
    await S.deleteVideo(id).catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { socialFlow };
