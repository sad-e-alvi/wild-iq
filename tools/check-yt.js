'use strict';
/**
 * check-yt.js — YouTube module (2026-12-22): API (MOCK) ytPage / reject / auto ka darwaza, aur teen pages (public/youtube.js)
 * browser ke baghair (vm). tools/check.js isay "check-yt" ke naam se chalata hai.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const fail = (m) => {
  throw new Error(`check-yt: ${m}`);
};

/** youtube.js ke pages, app.js ke chhote madadgaar stubs ke saath */
function pages(data, ytd = null, extra = {}) {
  const ROOT = path.join(__dirname, '..');
  const ctx = vm.createContext({
    document: { addEventListener() {} },
    location: { origin: 'https://wild.example', search: '', pathname: '/', hash: '' },
    history: { replaceState() {} },
    state: { view: 'youtube', yt: data, ytd, ytc: extra.comments || null, data: { settings: { channel: { name: 'Wild IQ' } } } },
    URLSearchParams,
  });
  const stubs = [
    "const esc = (s) => String(s ?? '').replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' })[c]);",
    'const ico = (n) => `<i data-i="${n}"></i>`;',
    "const fmtN = (n) => String(Math.round(n || 0));",
    "const fmtDur = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;",
    "const fmtDate = (d) => String(d || '').slice(5, 10);",
    "const fmtDateTime = (d) => String(d || '').slice(0, 16);",
    "const ampm = (x) => x;",
    "const ago = () => '1 min ago';",
    'const toast = () => {}; const render = () => {}; const refresh = async () => {}; const ask = async () => true; const api = async () => ({});',
  ].join('\n');
  vm.runInContext(`${stubs}\n${fs.readFileSync(path.join(ROOT, 'public', 'youtube.js'), 'utf8')}`, ctx);
  return {
    overview: vm.runInContext('renderYouTube()', ctx),
    setup: vm.runInContext('renderYtSetup()', ctx),
    history: vm.runInContext('renderYtHistory()', ctx),
    comments: vm.runInContext('renderYtComments()', ctx),
    actions: vm.runInContext('Object.keys(YT_ACTIONS)', ctx),
    detail: vm.runInContext("ytDetail('Akeli Short upload — Public hogi 2026-12-22T23:00:00.000Z')", ctx),
    card: vm.runInContext("ytDetailsCard({ status: 'published' }, { settings: { youtube: { mode: 'api' } } })", ctx), // video ke page ka "YouTube details"
  };
}

async function all() {
  process.env.MOCK = '1';
  process.env.DX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-yt-'));
  const handler = require('../api/index.js');
  const { Readable } = require('stream');
  const call = async (method, url, body) => {
    const raw = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
    const req = Readable.from(raw.length ? [raw] : []);
    Object.assign(req, { method, url, headers: { 'content-type': 'application/json', host: 'localhost' } });
    const chunks = [];
    let ended;
    const done = new Promise((r) => (ended = r));
    const res = { statusCode: 200, setHeader() {}, getHeader() {}, write: (c) => c != null && chunks.push(Buffer.from(c)), end: (c) => (c != null && chunks.push(Buffer.from(c)), ended()), on() {} };
    await handler(req, res);
    await done;
    const text = Buffer.concat(chunks).toString('utf8');
    let json = {};
    try {
      json = JSON.parse(text || '{}');
    } catch {}
    return { status: res.statusCode, json };
  };
  const S = require('../worker/lib/state');
  const v = await S.createVideo({ date: '2031-01-07', idea: { title_roman: 'Octopus Hearts', category: 'ocean' } }).catch(() => null);
  if (v) await S.patchVideo(v.id, (x) => {
    x.status = 'ready';
    x.script = { title_working: 'Octopus Hearts', lines: [{ id: 'L1', text_roman: 'An octopus has three hearts.' }] };
  });
  // sync (MOCK): channel, 28 din, traffic
  const sy = await call('POST', '/api/youtube/sync', {});
  if (sy.status !== 200 || !sy.json.overview?.channel || (sy.json.overview.daily || []).length < 20 || !(sy.json.overview.traffic || []).length) fail(`sync ka jawab ghalat: ${sy.status} ${JSON.stringify(sy.json).slice(0, 200)}`);
  const ov = await call('GET', '/api/youtube/overview');
  if (!ov.json.setup || !ov.json.schedule || !Array.isArray(ov.json.pending) || !/\/api\/youtube\/callback$/.test(ov.json.redirect)) fail('overview mein setup / schedule / pending / redirect nahi');
  const id = v?.id || ov.json.pending[0]?.id;
  if (id) {
    if (!ov.json.pending.some((x) => x.id === id)) fail('tayyar video "Waiting for approval" mein nahi');
    const rj = await call('POST', `/api/videos/${id}/reject`, { note: 'clip galat' });
    if (rj.status !== 200) fail(`reject nahi hua: ${rj.status}`);
    const after = await call('GET', '/api/youtube/overview');
    const row = after.json.pending.find((x) => x.id === id);
    if (!row?.rejected || row.rejected.note !== 'clip galat') fail('reject ke baad pending row par rejected nahi');
    if (!after.json.history.some((h) => h.kind === 'reject')) fail('reject History mein nahi');
  }
  // pages
  const data = (await call('GET', '/api/youtube/overview')).json;
  const p = pages(data);
  if (!/yts-stats/.test(p.overview) || !/data-act="yt-metric"/.test(p.overview) || !/<svg/.test(p.overview) || !/Where viewers come from/.test(p.overview)) fail('Overview mein stat cards / graph / traffic nahi');
  if (id && !/data-act="approve"/.test(p.overview)) fail('Overview par Approve nahi');
  if (!/data-text="https:\/\/wild\.example\/api\/youtube\/callback"/.test(p.setup) && !/data-text="[^"]*\/api\/youtube\/callback"/.test(p.setup)) fail('Setup par redirect URI copy nahi');
  if ((p.setup.match(/class="yts-step /g) || []).length !== 5) fail('Setup mein 5 qadam nahi');
  if (!/data-act="yt-auto"[^>]*disabled/.test(p.setup) && !data.setup.mock) fail('test ke baghair Auto switch band nahi');
  if (!/yts-hist|events?/.test(p.history)) fail('History page nahi bana');
  for (const a of ['yt-sync', 'yt-test-connection', 'yt-test-upload', 'yt-auto', 'yt-disconnect', 'yt-reject', 'yt-metric']) if (!p.actions.includes(a)) fail(`action ${a} nahi`);
  // Scheduled / Published (malik 2026-12-23: "dono schedule hy", "uper jo public ho gyi wo ani chye"): upload hui video ek hi
  // list mein — waqt aana hai = Scheduled, waqt guzar gaya = Published (Public); page par Published upar, Next uploads sab se neeche
  const mk = async (title, at) => {
    const x = await S.createVideo({ date: '2031-01-07', idea: { title_roman: title, category: 'ocean' } });
    await S.patchVideo(x.id, (r) => {
      r.kind = 'short';
      r.status = 'published';
      r.seo = { titles: [title] };
      r.youtube = { mode: 'api', video_id: `yt-${x.id}`, url: `https://youtu.be/yt-${x.id}`, publish_at: at };
    });
    return x.id;
  };
  const soon = await mk('Goes Public Later', new Date(Date.now() + 3 * 3600e3).toISOString());
  const gone = await mk('Already Public', new Date(Date.now() - 3 * 3600e3).toISOString());
  const d2 = (await call('GET', '/api/youtube/overview')).json;
  const ids = (l) => (l || []).map((x) => x.id);
  if (!ids(d2.scheduled).includes(soon) || ids(d2.published).includes(soon)) fail('aane wali video Scheduled mein nahi / Published mein bhi hai');
  if (!ids(d2.published).includes(gone) || ids(d2.scheduled).includes(gone)) fail('Public ho chuki video Published mein nahi / Scheduled mein bhi hai');
  if (d2.published.find((x) => x.id === gone)?.yt?.privacy !== 'public') fail('waqt guzarne ke baad bhi status Public nahi');
  const p2 = pages(d2);
  const at = (re) => p2.overview.search(re);
  if (!(at(/<h3>Published<\/h3>/) > 0 && at(/<h3>Published<\/h3>/) < at(/<h3>Scheduled<\/h3>/) && at(/<h3>Scheduled<\/h3>/) < at(/<h3>Next uploads<\/h3>/))) fail('page ki tarteeb: Published upar, phir Scheduled, Next uploads sab se neeche — nahi');
  if (/2026-12-22T23/.test(p2.detail) || !/Wed, Dec 23 · 4:00 AM PKT/.test(p2.detail)) fail(`History ka waqt Pakistan ka nahi: ${p2.detail}`);
  // Short ka agla khaali waqt (2026-12-23): apni lambi video ke baad hi, aur do Shorts ek hi waqt par nahi
  const { freeShortSlot, nextShortSlot } = require('../worker/steps/publish');
  const T = ['02:00', '04:00'];
  const now = Date.parse('2031-01-08T05:00:00.000Z'); // 8 Jan subah 10:00 PKT
  const longAt = '2031-01-08T18:00:00.000Z'; // 8 Jan raat 11:00 PKT
  const c1 = freeShortSlot(T, { from: '2031-01-08', after: longAt, taken: [], now });
  const c2 = freeShortSlot(T, { from: '2031-01-08', after: longAt, taken: [c1], now });
  const set = { schedule: { short_times: T } };
  const slots = [
    [c1, '2031-01-08T21:00:00.000Z', 'kati hui Short 1: video ke baad pehla waqt = 9 Jan raat 2:00'],
    [c2, '2031-01-08T23:00:00.000Z', 'kati hui Short 2: 9 Jan subah 4:00'],
    [nextShortSlot(set, now, [c1, c2]), '2031-01-09T21:00:00.000Z', 'akeli Short: dono waqt liye hue → 10 Jan raat 2:00'],
    [nextShortSlot(set, now, []), '2031-01-08T21:00:00.000Z', 'akeli Short, kuch liya nahi → 9 Jan raat 2:00'],
    [nextShortSlot(set, now, [c1]), '2031-01-08T23:00:00.000Z', 'doosri akeli Short pehli wala waqt nahi leti'],
    [nextShortSlot(set, Date.parse('2031-01-08T20:50:00.000Z'), []), '2031-01-08T23:00:00.000Z', '10 minute baad ka waqt nahi → subah 4:00'],
    [freeShortSlot(['13:00', '23:30'], { from: '2031-01-08', after: longAt, now }), '2031-01-08T18:30:00.000Z', 'video ke baad ka waqt usi din'],
    [freeShortSlot(T, { from: '2031-01-08', now: Date.parse('2031-01-07T05:00:00.000Z') }), '2031-01-07T21:00:00.000Z', 'lambi video ka waqt maloom nahi → pehla waqt'],
    [freeShortSlot([], { now }), new Date(now + 25 * 60e3).toISOString(), 'waqt likhe hi nahi → 25 minute baad'],
  ];
  for (const [got, want, why] of slots) if (got !== want) fail(`Short ka waqt ghalat (${why}): ${got}, chahiye ${want}`);
  // Kati Shorts (malik 2026-12-23): aik usi raat, doosri AGLE din — beech ka khaali waqt (subah 4:00) "Create Short" ke liye
  const { cutShortSlot, freeShortSlots } = require('../worker/steps/publish');
  const k1 = cutShortSlot(T, { date: '2031-01-08', longAt, taken: [], now });
  const k2 = cutShortSlot(T, { date: '2031-01-08', longAt, prevAt: k1, taken: [k1], now });
  if (k1 !== '2031-01-08T21:00:00.000Z' || k2 !== '2031-01-09T21:00:00.000Z') fail(`kati Shorts ke waqt: ${k1} ${k2} (chahiye 9 Jan 2:00, 10 Jan 2:00)`);
  // Akeli Short ke chunne wale waqt: agle 6 khaali, liya hua waqt nahi, tarteeb se
  const pickList = freeShortSlots(set, 6, now, [k1]);
  if (pickList.length !== 6 || pickList[0] !== '2031-01-08T23:00:00.000Z' || pickList.includes(k1) || pickList.join() !== [...pickList].sort().join()) fail(`chunne wale waqt: ${pickList.join(', ')}`);
  // Next uploads (2026-12-23): aane wale waqt par kya lagega. "Abhi" = Budh 8 Jan 2031 subah 10:00 PKT
  const YTM = require('../worker/lib/ytmodule');
  const plan = { schedule: { days: ['wed', 'fri', 'sun'], video_time: '23:00', short_times: T, shorts_per_day: 2, paused: false }, youtube: { mode: 'api' } };
  const vids = [
    { id: 'A', date: '2031-01-08', status: 'ready', seo: { titles: ['Long A'] }, render: { shorts: [{ url: 'u1', title_roman: 'Cut 1' }, { url: 'u2', title_roman: 'Cut 2' }] } },
    { id: 'B', kind: 'short', date: '2031-01-07', created_at: '2031-01-07T10:00:00.000Z', status: 'ready', seo: { titles: ['Solo B'] }, render: { shorts: [{ url: 'u3' }] } },
    { id: 'C', kind: 'short', date: '2031-01-07', status: 'published', seo: { titles: ['Solo C'] }, youtube: { mode: 'api', video_id: 'c', shorts: [{ video_id: 'c', publish_at: '2031-01-08T21:00:00.000Z', title: 'Solo C' }] } },
    { id: 'D', kind: 'short', date: '2031-01-07', status: 'ready', yt_review: { rejected_at: '2031-01-07T11:00:00.000Z' }, seo: { titles: ['Rejected D'] }, render: { shorts: [{ url: 'u4' }] } },
  ];
  const nx = YTM.upcoming({ settings: plan, videos: vids, now });
  const got = nx.rows.map((r) => `${r.at.slice(5, 16)} ${r.kind} ${r.state} ${r.title || r.note || '-'}`);
  const want = [
    '01-08T18:00 long waiting Long A', // Budh raat 11:00
    '01-08T21:00 short scheduled Solo C', // Jumerat raat 2:00: upload ho chuki
    '01-08T23:00 short waiting Cut 1', // Long A ki Shorts us ke baad ke khaali waqt
    '01-09T21:00 short waiting Cut 2',
    '01-09T23:00 short waiting Solo B', // akeli Short: agla khaali waqt
    '01-10T18:00 long empty robot', // Juma raat 11:00: abhi bani nahi, robot subah 6 baje banayega
  ];
  if (JSON.stringify(got) !== JSON.stringify(want)) fail(`Next uploads ghalat:\n${got.join('\n')}\nchahiye:\n${want.join('\n')}`);
  if (!nx.auto || nx.paused) fail('Next uploads: auto / paused ghalat');
  const nxP = YTM.upcoming({ settings: { ...plan, schedule: { ...plan.schedule, paused: true } }, videos: [], now });
  if (!nxP.paused || nxP.rows.some((r) => r.state !== 'empty') || nxP.rows.filter((r) => r.kind === 'long').some((r) => r.note !== 'paused') || nxP.rows.length !== 6) fail(`Next uploads (Paused, koi video nahi) ghalat: ${JSON.stringify(nxP.rows.map((r) => [r.at, r.kind, r.state, r.note]))}`);
  if (!/Next uploads/.test(p.overview) || !/yts-upnext/.test(p.overview) || !/New York/.test(p.overview)) fail('Overview par "Next uploads" nahi');
  if (!(data.upcoming?.rows || []).length) fail('API ke jawab mein upcoming nahi');
  await uploadDetails(S, call);
  // YouTube login ki yaad dehani (2026-12-24): 5 din tak chup, phir "soon", 7 din par "over"; app "In production" (7 din baad bhi sync) = chup
  {
    const t0 = Date.parse('2026-12-22T10:00:00Z');
    const at = (days, synced) => YTM.loginReminder({ saved_at: new Date(t0).toISOString(), ok_at: synced ? new Date(t0 + synced * 864e5).toISOString() : '', now: t0 + days * 864e5 })?.state || '-';
    const seen = [at(4.9), at(5.1), at(6.9, 6.8), at(7.1, 6.9), at(8, 7.5), YTM.loginReminder({ saved_at: '' }) || '-'].join(' ');
    if (seen !== '- soon soon over - -') fail(`login ki yaad dehani: ${seen}`);
    // Approve ki rok: sirf jab 7 din guzar chuke AUR Google login na maane (401)
    const gate = (days, err) => YTM.needLogin(new Date(t0).toISOString(), { now: t0 + days * 864e5, ping: async () => { if (err) throw new Error(err); } }).then(() => 'chala', (e) => `ruka ${e.status}`);
    const gates = [await gate(6, 'invalid_grant'), await gate(8, 'YouTube login expire ho gaya (Token has been expired or revoked.)'), await gate(8, ''), await gate(8, 'YouTube login expire ho gaya (503)')].join(', ');
    if (gates !== 'chala, ruka 409, chala, chala') fail(`Approve ki rok: ${gates}`);
  }
  // Comments tab (malik 2026-12-23): logon ke comments, channel ka apna comment list mein nahi; AI write; Send reply
  const cm = await call('GET', '/api/youtube/comments');
  if (cm.status !== 200 || !Array.isArray(cm.json.list) || cm.json.list.length !== 2) fail(`comments ka jawab ghalat: ${cm.status} ${JSON.stringify(cm.json).slice(0, 200)}`);
  const ai = await call('POST', '/api/youtube/comments/ai', { text: 'Wow!', author: '@animal_fan', video: 'mockvid1' });
  if (ai.status !== 200 || !/animal_fan/.test(ai.json.text || '')) fail(`AI write ghalat: ${JSON.stringify(ai.json)}`);
  const rp = await call('POST', '/api/youtube/comments/reply', { parent: 'th1', text: 'Thanks!' });
  if (rp.status !== 200 || !Array.isArray(rp.json.list)) fail('Send reply ghalat');
  const empty = await call('POST', '/api/youtube/comments/reply', { parent: 'th1', text: '  ' });
  if (empty.status !== 400) fail('khaali jawab bhi chala gaya');
  const cp = pages({ ...data, overview: { ...data.overview, countries: [{ country: 'US', views: 40 }], videos: { a: { privacy: 'public', views: 106 } }, daily: [{ day: '2031-01-01', views: 0 }] } }, null, { comments: cm.json });
  if (!/<b>@animal_fan<\/b>/.test(cp.comments)) fail('Comments page par logon ka comment nahi');
  if (/<p class="ytc-text">Which animal fact surprised you the most\?<\/p>/.test(cp.comments)) fail('channel ka apna comment list mein aa gaya');
  if (!/The tree resin one!/.test(cp.comments) || !/Aap ke comment ka jawab/.test(cp.comments)) fail('apne comment par logon ka jawab nahi dikha');
  for (const a of ['data-act="yt-com-ai"', 'data-act="yt-com-send"', 'data-ytc="th1"']) if (!cp.comments.includes(a)) fail(`Comments page par ${a} nahi`);
  if (!/<div class="num">106<\/div>/.test(cp.overview) || !/United States/.test(cp.overview)) fail('Views card 106 / Top countries nahi');
  console.log('check-yt: OK (sync, overview, reject, 3 pages, Short ka khaali waqt, Next uploads, Scheduled / Published, YouTube details)');
}

/**
 * "YouTube details" (malik 2026-12-23: "pta chaly k youtube pr kis kis details video upload hui"): robot jo bhejta hai
 * (steps/publish.js ← lib/ytmeta.js) wohi record par likha jata hai (youtube.sent) aur wohi video ke page par dikhta hai.
 * Lambi video + us ki kati hui Short, thumbnail ki nakami (History mein line, video phir bhi upload), akeli Short.
 */
async function uploadDetails(S, call) {
  const Meta = require('../worker/lib/ytmeta');
  const YT = require('../worker/lib/youtube');
  const YTM = require('../worker/lib/ytmodule');
  const { putFile } = require('../worker/lib/files');
  const { publish } = require('../worker/steps/publish');
  const settings = await S.getSettings();
  const api = { ...settings, youtube: { ...settings.youtube, mode: 'api' }, schedule: { ...settings.schedule, video_time: '23:00', short_times: ['02:00', '04:00'], shorts_per_day: 2 } };
  const real = { up: YT.uploadVideo, th: YT.setThumbnail, cap: YT.uploadCaptions };
  const ups = [];
  YT.uploadVideo = async (o) => (ups.push(o), { id: `yt${ups.length}`, url: `https://youtu.be/yt${ups.length}` });
  YT.setThumbnail = async () => {
    throw new Error('The authenticated user does not have permissions to upload and set custom video thumbnails.');
  };
  YT.uploadCaptions = async () => {};
  try {
    // 1) lambi video + ek kati hui Short
    const lv = await S.createVideo({ date: '2031-01-08', idea: { title_roman: 'Five Ocean Giants', category: 'ocean' } });
    const f = (name) => putFile(`videos/${lv.id}/${name}`, Buffer.alloc(2000, 1), name.endsWith('.jpg') ? 'image/jpeg' : name.endsWith('.srt') ? 'text/plain' : 'video/mp4');
    const [finalUrl, shortUrl, thumbUrl, srtUrl] = [await f('final.mp4'), await f('short-1.mp4'), await f('thumb.jpg'), await f('captions.srt')];
    await S.patchVideo(lv.id, (x) => {
      x.status = 'ready';
      x.seo = { titles: ['First Title', 'Chosen Title'], chosen_title: 1, description: 'Long description.\n#Ocean', tags: ['ocean', 'whale'], category_id: '15', thumbnails: [{ url: thumbUrl }], chosen_thumb: 0, translations: { es: { title: 'Titulo', description: 'Descripcion' } }, shorts: [{ title: 'Whale Heart #Shorts', description: 'A whale heart is huge.' }], pinned_comment: 'Which giant is your favourite?' };
      x.render = { final_url: finalUrl, srt_url: srtUrl, shorts: [{ url: shortUrl, title_roman: 'Whale Heart' }] };
    });
    const before = Meta.details(await S.getVideo(lv.id), api);
    if (!before || before.uploaded || before.kind !== 'long' || before.main.title !== 'Chosen Title' || before.main.category !== 'Pets & Animals' || before.main.languages.join() !== 'Spanish' || !before.has_thumb || !before.has_captions || before.shorts.length !== 1 || before.shorts[0].uploaded || /Full video:/.test(before.shorts[0].description)) fail(`upload se pehle ki details ghalat: ${JSON.stringify(before).slice(0, 400)}`);
    await publish(await S.getVideo(lv.id), api);
    const rec = await S.getVideo(lv.id);
    const [long, cut] = ups;
    if (ups.length !== 2 || long.title !== 'Chosen Title' || long.description !== 'Long description.\n#Ocean' || long.tags.join() !== 'ocean,whale' || long.categoryId !== '15' || long.localizations?.es?.title !== 'Titulo' || !long.publishAt || !/final\.mp4$/.test(long.file)) fail(`lambi video ka upload ghalat: ${JSON.stringify(ups.map((u) => ({ ...u, file: '' }))).slice(0, 400)}`);
    if (cut.title !== 'Whale Heart #Shorts' || cut.description !== 'A whale heart is huge.\nFull video: https://youtu.be/yt1' || cut.tags.join() !== 'ocean,whale' || Date.parse(cut.publishAt) <= Date.parse(long.publishAt)) fail(`kati hui Short ka upload ghalat: ${JSON.stringify({ ...cut, file: '' })}`);
    const sent = rec.youtube?.sent;
    if (rec.status !== 'published' || rec.youtube.video_id !== 'yt1' || !sent || sent.title !== 'Chosen Title' || sent.thumbnail !== 'failed' || !/permissions/.test(sent.thumbnail_error) || sent.captions.join() !== 'English' || sent.languages.join() !== 'es' || rec.youtube.shorts[0]?.sent?.description !== cut.description) fail(`record par bheji hui details nahi: ${JSON.stringify(rec.youtube).slice(0, 500)}`);
    if (!(await YTM.history()).some((h) => h.kind === 'error' && h.video === lv.id && /Thumbnail nahi lagi/.test(h.detail) && /youtube\.com\/verify/.test(h.detail))) fail('thumbnail ki nakami History mein nahi');
    const got = (await call('GET', `/api/videos/${lv.id}`)).json.ytd;
    if (!got || !got.uploaded || !got.main.saved || got.main.thumbnail !== 'failed' || got.main.url !== 'https://youtu.be/yt1' || got.main.public_at !== long.publishAt || !got.shorts[0].uploaded || got.comment.text !== 'Which giant is your favourite?' || got.comment.posted) fail(`API ka ytd ghalat: ${JSON.stringify(got).slice(0, 400)}`);
    const card = pages({}, got).card;
    for (const need of ['YouTube details', 'Chosen Title', 'Long description.', 'Pets &amp; Animals', 'Nahi lagi', 'youtube.com/verify', 'English ki file lag gayi', 'Spanish', 'Which giant is your favourite?', 'Short 1 · Whale Heart #Shorts', 'Full video: https://youtu.be/yt1', 'Open on YouTube', 'Scheduled']) if (!card.includes(need)) fail(`"YouTube details" card mein "${need}" nahi`);
    // 1b) upload ke baad thumbnail chunna (malik 2026-12-23: "approve krdi … schedule wali video mai bhi thumbnail update ho
    //     jye"): chuni hui YouTube par abhi (publish.js sendThumb), record par 'set', History mein line; YouTube mana kare to 'failed'
    const thumb2 = await f('thumb-2.jpg');
    await S.patchVideo(lv.id, (x) => {
      x.seo.thumbnails = [{ url: thumbUrl }, { url: thumb2 }];
    });
    const setTo = [];
    YT.setThumbnail = async (ytId, file) => {
      setTo.push([ytId, fs.readFileSync(file).length]);
    };
    const ch = await call('POST', `/api/videos/${lv.id}/choose`, { thumb_index: 1 });
    const after = await S.getVideo(lv.id);
    if (ch.status !== 200 || ch.json.yt_thumb !== 'set' || setTo.length !== 1 || setTo[0][0] !== 'yt1' || setTo[0][1] !== 2000 || after.seo.chosen_thumb !== 1 || after.youtube.sent.thumbnail !== 'set' || after.youtube.sent.thumbnail_error || after.youtube.sent.title !== 'Chosen Title') fail(`upload ke baad thumbnail nahi badli: ${ch.status} ${JSON.stringify(ch.json).slice(0, 200)} / ${JSON.stringify(setTo)}`);
    if (!(await YTM.history()).some((h) => h.kind === 'thumb' && h.video === lv.id && h.yt === 'yt1')) fail('thumbnail badalne ki History line nahi');
    YT.setThumbnail = async () => {
      throw new Error('forbidden');
    };
    const ch2 = await call('POST', `/api/videos/${lv.id}/choose`, { thumb_index: 0 });
    if (ch2.json.yt_thumb !== 'failed' || ch2.json.yt_error !== 'forbidden' || (await S.getVideo(lv.id)).youtube.sent.thumbnail !== 'failed') fail(`YouTube ke inkaar par: ${JSON.stringify(ch2.json).slice(0, 200)}`);
    // 2) akeli Short: us ki apni details, thumbnail YouTube ki apni
    ups.length = 0;
    const sv = await S.createVideo({ date: '2031-01-08', idea: { title_roman: 'Ant Medicine', category: 'insects' } });
    const sUrl = await putFile(`videos/${sv.id}/short-1.mp4`, Buffer.alloc(2000, 1), 'video/mp4');
    await S.patchVideo(sv.id, (x) => {
      x.kind = 'short';
      x.status = 'ready';
      x.seo = { titles: ['How Ants Use Medicine #Shorts'], description: 'Ants use tree resin.\n#Shorts #Ants', tags: ['ants', 'insects'] };
      x.render = { shorts: [{ url: sUrl, title_roman: 'Ant Medicine' }] };
    });
    const sBefore = pages({}, Meta.details(await S.getVideo(sv.id), api)).card;
    if (!/Not uploaded yet/.test(sBefore) || !/Approve karte hi robot yeh details YouTube par bhejega/.test(sBefore) || !/Shorts ka agla khaali waqt/.test(sBefore)) fail('upload se pehle Short ka card ghalat');
    await publish(await S.getVideo(sv.id), api);
    const sr = await S.getVideo(sv.id);
    if (ups.length !== 1 || ups[0].title !== 'How Ants Use Medicine #Shorts' || ups[0].description !== 'Ants use tree resin.\n#Shorts #Ants' || sr.youtube?.sent?.title !== ups[0].title || sr.youtube.sent.tags.join() !== 'ants,insects') fail(`akeli Short ka upload / record ghalat: ${JSON.stringify(sr.youtube).slice(0, 300)}`);
    const sCard = pages({}, Meta.details(sr, api)).card;
    if (!/YouTube ki apni tasveer/.test(sCard) || !/Is video ke saath YouTube par yeh details gayi hain/.test(sCard) || /Shorts from this video/.test(sCard)) fail('upload ke baad Short ka card ghalat');
    // 3) haath se upload (manual) mein yeh card nahi: wahan upload guide hai; SEO ke baghair bhi nahi
    if (Meta.details({ id: 'x', status: 'ready' }, api) !== null) fail('bina SEO ke details ban gayin');
  } finally {
    YT.uploadVideo = real.up;
    YT.setThumbnail = real.th;
    YT.uploadCaptions = real.cap;
  }
}

module.exports = { all, pages };
if (require.main === module) all().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
