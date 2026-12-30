'use strict';
/**
 * Jaldi check (laptop par, bina keys): har JS file ka syntax + MOCK mein poora flow (topics → seo) local .data mein.
 *   node tools/check.js
 * ffmpeg na ho to render nakli hota hai; asli render GitHub Actions ka "selftest" karta hai.
 */
process.env.MOCK = '1';
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) {
      if (!/node_modules|\.data|\.git|\.tmp/.test(f)) walk(p);
    } else if (/\.js$/.test(f)) files.push(p);
  }
};
walk(ROOT);
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) {
    bad++;
    console.log('SYNTAX', path.relative(ROOT, f), r.stderr.split('\n')[0]);
  }
}
console.log(`syntax: ${files.length} files, ${bad} ghalat`);
if (bad) process.exit(1);

/**
 * Dashboard ke button aur robot ke kaam video ka record kabhi kharab na karein.
 * (2026-12-08: "Replace clip" ne asli video ka poora record ek lafz "queued" se badal diya tha — script, clips, titles sab gaye.)
 */
/** Dashboard ki API ko seedha bulao (server ke baghair) */
function apiCall(method, url, body) {
  const api = require('../api/index.js');
  return new Promise((resolve, reject) => {
    const res = { statusCode: 200, setHeader() {}, end(b) { (res.statusCode < 400 ? resolve : reject)(res.statusCode < 400 ? JSON.parse(b) : new Error(`${method} ${url}: ${res.statusCode} ${b}`)); } };
    api({ method, url, headers: {}, body: body || {} }, res);
  });
}

/**
 * Storage page: hisaab sahi ho; files hatane se video ka record salamat rahe aur sirf links khaali hon;
 * jis video par robot kaam kar raha ho us ki files na hatein; istemal wali logo file na hate; awaaz hatne ke baad khamosh video na bane.
 */
async function storage(S, run, id) {
  const { db } = require('../worker/lib/db');
  const { putFile, pathOf } = require('../worker/lib/files');
  const fail = (m) => {
    throw new Error(`storage: ${m}`);
  };
  if (pathOf('https://x.public.blob.vercel-storage.com/videos/a-1/final.mp4?v=k2') !== 'videos/a-1/final.mp4' || pathOf('/files/brand/my%20logo.png?v=1') !== 'brand/my logo.png') fail('link se rasta ghalat nikla');
  const logoWas = (await S.getSettings()).channel.logo_url;
  await S.saveSettings({ channel: { logo_url: await putFile('brand/logo-check.png', Buffer.from('logo'), 'image/png') } });
  // Shorts ke end card bhi istemal wali files hain: "Old logo, intro & outro files" hatane par na jayein
  const cards = [await putFile('brand/short-end-video.mp4', Buffer.from('card'), 'video/mp4'), await putFile('brand/short-end-solo.mp4', Buffer.from('card'), 'video/mp4')];
  await S.saveSettings({ channel: { short_end_url: `${cards[0]}?v=1`, short_end_solo_url: `${cards[1]}?v=1` } });
  await putFile('brand/logo-old-check.png', Buffer.from('old logo'), 'image/png');
  await putFile('checks/ping.txt', Buffer.from('ping'), 'text/plain; charset=utf-8');
  await db.update('jobs', (list) => (Array.isArray(list) ? list : []).filter((j) => j.video_id !== id), []);
  await S.patchVideo(id, (v) => {
    v.status = 'running';
  });

  const before = await apiCall('GET', '/api/storage');
  const row = before.videos.find((v) => v.id === id);
  if (!row || !row.record || !row.parts.voice || row.size < row.parts.voice || before.used < row.size) fail(`video ki files ka hisaab ghalat: ${JSON.stringify(row)}`);
  const group = (s, key) => s.groups.find((g) => g.key === key) || { files: 0 };
  if (group(before, 'brand').del !== false || !group(before, 'brand').files || !group(before, 'brand-old').del || !group(before, 'tests').del) fail(`groups ghalat: ${JSON.stringify(before.groups)}`);

  const refused = (body) => apiCall('POST', '/api/storage/delete', body).then(() => false, () => true);
  if (!(await refused({ video: id }))) fail('chalti hui video ki files hat gayin');
  if (!(await refused({ group: 'brand' }))) fail('istemal wali logo / intro / outro files hat gayin');
  await S.patchVideo(id, (v) => {
    v.status = 'ready';
  });
  const old = await apiCall('POST', '/api/storage/delete', { group: 'brand-old' });
  await apiCall('POST', '/api/storage/delete', { group: 'tests' });
  const gone = await apiCall('POST', '/api/storage/delete', { video: id });
  if (gone.files !== row.files || gone.bytes !== row.size || !old.files) fail(`hatai hui files ka hisaab ghalat: ${JSON.stringify(gone)}`);

  const rec = await S.getVideo(id);
  const miss = !rec ? 'record' : ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
  if (miss) fail(`files hatane se video ka ${miss} gum ho gaya`);
  if (!rec.files_deleted_at || rec.audio.lines.some((a) => a.url) || rec.render.final_url || (rec.seo.thumbnails || []).some((t) => t.url)) fail('hati hui files ke links record mein reh gaye');
  const after = await apiCall('GET', '/api/storage');
  if (after.videos.some((v) => v.id === id) || after.used !== before.used - row.size - old.bytes - group(before, 'tests').size) fail('files hatane ke baad hisaab nahi badla');
  if (!group(after, 'brand').files || group(after, 'brand-old').files || group(after, 'tests').files) fail(`hatane ke baad groups ghalat: ${JSON.stringify(after.groups)}`);
  const { listFiles, delFiles } = require('../worker/lib/files');
  if ((await listFiles('brand/short-end')).length !== 2) fail('Shorts ke end card "purani files" ke saath hat gaye');
  await delFiles(cards);
  await S.saveSettings({ channel: { short_end_url: '', short_end_solo_url: '' } });
  const again = await run.make(id, { from: 'render' }).then(() => '', (e) => e.message);
  if (!/awaaz ki files/.test(again)) fail(`awaaz ki files hatne ke baad bhi render chal gaya: ${again}`);

  await apiCall('POST', '/api/storage/delete', { group: 'brand-old' }).catch(() => {});
  await S.saveSettings({ channel: { logo_url: logoWas || '' } });
  console.log(`storage: hisaab sahi (${row.files} files, ${Math.round(row.size / 1e3)} KB hati), record salamat, chalti video aur istemal wali files mehfooz`);
}

async function buttons(S, run, id, pack) {
  const { db } = require('../worker/lib/db');
  require('child_process').spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye; neeche hum khud chalate hain
  const call = apiCall;
  const intact = async (after, status) => {
    const rec = await S.getVideo(id);
    const miss = !rec ? 'record' : ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
    if (miss) throw new Error(`"${after}" ke baad video ka ${miss} gum ho gaya`);
    if (status && rec.status !== status) throw new Error(`"${after}" ke baad status ${rec.status} hai, ${status} hona tha`);
    return rec;
  };
  const line = (await intact('make')).visuals.lines[0].id;
  // Asli robot apna kaam poora kar ke dashboard ka job "done" karta hai (run.js main). Yahan robot ka hissa seedha chalta
  // hai, is liye job hum band karte hain — warna agla button "Robot abhi is video par kaam kar raha hai" (409) sunta hai.
  const jobsDone = async () => {
    const Sys = require('../worker/lib/system');
    for (const j of await Sys.activeJobs()) if (j.video_id === id) await Sys.finishJob(j.id, { ok: true });
  };

  await db.set('check-tmp', { a: 1 });
  const kept = await db.update('check-tmp', (x) => (x.b = 'queued'));
  await db.del('check-tmp');
  if (kept?.a !== 1 || kept.b !== 'queued') throw new Error('db.update ne record ki jagah lafz likh diya');

  await call('POST', `/api/videos/${id}/choose`, { title_index: 1 });
  await intact('choose title');
  // "Edit" → Save (title, description): sirf chuna hua title badle (title_index saath jata hai), baqi titles aur record salamat
  const titlesWas = (await intact('choose title')).seo.titles;
  await call('POST', `/api/videos/${id}/choose`, { title_index: 1, title: '  Mera apna title  ' });
  await call('POST', `/api/videos/${id}/choose`, { description: 'Meri apni description' });
  await call('POST', `/api/videos/${id}/choose`, { title: '   ' }); // khaali title: purana rehta hai
  let rec = await intact('edit title / description', 'ready');
  if (rec.seo.chosen_title !== 1 || rec.seo.titles[1] !== 'Mera apna title' || rec.seo.titles[0] !== titlesWas[0] || rec.seo.titles[2] !== titlesWas[2] || rec.seo.description !== 'Meri apni description') throw new Error(`"Edit" ka record ghalat: ${JSON.stringify({ chosen: rec.seo.chosen_title, titles: rec.seo.titles, description: rec.seo.description })}`);
  await call('POST', `/api/videos/${id}/reshoot`, { line });
  await intact('Replace clip (dashboard)', 'queued');
  await run.reshoot(id, line);
  await intact('Replace clip (robot)', 'ready');
  await jobsDone();
  // Replace clip, kai lines ek hi hukm mein ("L2,L3,L4": ek render; zyada se zyada 20, koi line do dafa nahi).
  // Ghalat list par inkaar (400) aur record jaisa tha waisa; sahi list poori ki poori robot ko jati hai, robot sirf
  // unhi lines ki clip hatata hai aur baqi lines ko nahi chherta.
  {
    const cp = require('child_process');
    const was = (await intact('make')).visuals.lines;
    const pics = was.filter((l) => !l.type || l.type === 'scene'); // card / jagah ki lines Replace clip mein nahi badalti (package B)
    if (pics.length < 22) throw new Error(`Replace clip: check ki video mein 22 manzar wali lines nahi (${pics.length})`);
    const many = pics.slice(1, 21).map((l) => l.id); // 20 lines: hadd ke andar ki sab se bari list
    const other = pics[21].id; // list se bahar ki line
    const list = many.join(',');
    const bad = [
      ['', /line ghalat/], ['L2,', /line ghalat/], [',L2', /line ghalat/], ['L2, L3', /line ghalat/], ['l2', /line ghalat/], ['L2;L3', /line ghalat/], ['L2,,L3', /line ghalat/],
      [`${many[0]},${many[1]},${many[0]}`, /do dafa/],
      [[was[0].id, ...many].join(','), /zyada se zyada 20/],
      ['L99999', /is video mein nahi: L99999/], [`${many[0]},L99999`, /is video mein nahi: L99999/],
    ];
    for (const [b, re] of bad) {
      const got = await call('POST', `/api/videos/${id}/reshoot`, { line: b }).then(() => 'chal gaya', (e) => e.message);
      if (!/ 400 /.test(got) || !re.test(got)) throw new Error(`Replace clip: ghalat lines "${b.slice(0, 30)}" par sahi inkaar nahi aaya (${got})`);
    }
    if ((await intact('Replace clip (ghalat lines)', 'ready')).undo) throw new Error('Replace clip: inkaar ke bawajood video ka record badla');
    // har badalne wali line (aur ek na badalne wali) ko ek link: laptop par nakli clips ka link khaali hota hai
    const fake = (n) => `/files/check-many-${n}.jpg`;
    await S.patchVideo(id, (x) => {
      for (const l of x.visuals.lines.filter((v) => many.includes(v.id) || v.id === other)) Object.assign(l, { url: fake(l.id), kind: 'image', shots: [{ kind: 'image', url: fake(l.id) }] });
    });
    const sent = [];
    const spawnWas = cp.spawn;
    cp.spawn = (cmd, args) => (sent.push(args), { unref() {} });
    const r = await call('POST', `/api/videos/${id}/reshoot`, { line: list }).finally(() => (cp.spawn = spawnWas));
    const arg = (name) => (sent[0] || [])[(sent[0] || []).indexOf(`--${name}`) + 1];
    if (!r.ok || !r.job || sent.length !== 1 || arg('action') !== 'reshoot' || arg('video') !== id || arg('line') !== list) throw new Error(`Replace clip: kai lines ka hukm robot ko poora nahi gaya: ${JSON.stringify(sent[0])}`);
    await intact('Replace clip, kai lines (dashboard)', 'queued');
    await run.reshoot(id, list);
    const now = (await intact('Replace clip, kai lines (robot)', 'ready')).visuals.lines;
    const of = (lid) => now.find((l) => l.id === lid);
    if (many.some((lid) => of(lid).url === fake(lid) || !(of(lid).rejected || []).includes(fake(lid)))) throw new Error('Replace clip: list ki har line ki clip nahi badli');
    if (of(other).url !== fake(other) || (of(other).rejected || []).includes(fake(other))) throw new Error('Replace clip: list se bahar ki line ki clip bhi badal gayi');
    await S.patchVideo(id, (x) => {
      x.visuals.lines = x.visuals.lines.map((l) => (many.includes(l.id) || l.id === other ? was.find((w) => w.id === l.id) : l));
    });
    await jobsDone();
  }
  // "Re-render", "Rewrite script", "Redo voice", "Redo SEO" (retry from render / script / voice / seo): Today ke card aur
  // har video ke drawer se
  // "New clips" (retry from visuals, 2026-12-17): clips dobara, awaaz wahi — record ki audio harf ba harf wahi rehni chahiye
  for (const from of ['visuals', 'render', 'script', 'voice', 'seo']) {
    const audioBefore = from === 'visuals' ? JSON.stringify((await S.getVideo(id)).audio) : '';
    await call('POST', `/api/videos/${id}/retry`, { from });
    rec = await intact(`retry from ${from} (dashboard)`, 'queued');
    const cleared = run.STEPS.slice(run.STEPS.indexOf(from)).every((n) => !rec.steps[n].status) && run.STEPS.slice(0, run.STEPS.indexOf(from)).every((n) => rec.steps[n].status === 'done');
    if (!cleared) throw new Error(`retry from ${from}: us qadam se aage ke qadam khaali nahi hue / pehle wale chhere gaye`);
    await run.make(id, { from });
    await intact(`retry from ${from} (robot)`, 'ready');
    if (from === 'visuals' && JSON.stringify((await S.getVideo(id)).audio) !== audioBefore) throw new Error('"New clips" (retry from visuals) ne awaaz badal di');
    await jobsDone();
  }
  // "Retry from failed step" (from khaali): render par ruki video wahin se chalti hai — sirf fail hua qadam khaali hota hai,
  // awaaz aur clips wahi rehte hain. Phir awaaz ke baghair "Re-render": dashboard woh button dikhata hi nahi (voice_done
  // false), aur API bhi 409 deta hai — record jaisa tha waisa.
  {
    const audioWas = JSON.stringify((await intact('retry (pehle)')).audio);
    await S.patchVideo(id, (x) => {
      x.status = 'failed';
      x.step = 'render';
      x.error = 'render: check ki nakli nakami';
      x.steps.render = { status: 'failed', error: 'check ki nakli nakami' };
      x.steps.seo = {};
    });
    await call('POST', `/api/videos/${id}/retry`, {});
    rec = await intact('retry from failed step (dashboard)', 'queued');
    if (rec.steps.render.status || rec.steps.voice.status !== 'done' || rec.steps.visuals.status !== 'done' || JSON.stringify(rec.audio) !== audioWas) throw new Error(`"Retry from failed step": sirf ruka hua qadam khaali hona tha: ${JSON.stringify(Object.fromEntries(Object.entries(rec.steps).map(([k, s]) => [k, s.status || ''])))}`);
    await run.make(id);
    await intact('retry from failed step (robot)', 'ready');
    await jobsDone();
    const stepsWas = JSON.stringify((await S.getVideo(id)).steps);
    await S.patchVideo(id, (x) => {
      x.steps.voice.status = 'failed';
    });
    const sum = (await call('GET', '/api/state')).videos.find((x) => x.id === id);
    const no = await call('POST', `/api/videos/${id}/retry`, { from: 'render' }).then(() => 'chal gaya', (e) => e.message);
    if (sum.voice_done !== false || !/ 409 /.test(no) || !/awaaz abhi bani nahi/.test(no) || (await S.getVideo(id)).status !== 'ready') throw new Error(`awaaz ke baghair "Re-render": voice_done ${sum.voice_done}, jawab ${no}`);
    await S.patchVideo(id, (x) => {
      x.steps = JSON.parse(stepsWas);
    });
  }
  await guardButtons(S, id); // Stop, Pause / Resume, upload guide ke tick: jaise dashboard dabata hai
  await intact('Stop / Pause / upload guide', 'ready');
  await shortOnly(S, run, id, pack); // "Create Short": usi din akeli Short banne se is video ka record jaisa tha waisa rahe
  await intact('Create Short', 'ready');
  await shortButtons(S, run, pack); // akeli Short ke page ke baqi button
  await intact('Short ke buttons', 'ready');
  await run.startFromIdea({ idea: pack.ideas[1] || pack.ideas[0], date: (await S.getVideo(id)).date, source: 'check' });
  if (!(await intact('usi din ki nayi video')).replaced) throw new Error('purani video "replaced" nahi hui');
  await call('POST', `/api/videos/${id}/approve`);
  await intact('approve', 'approved');
  const listed = (await S.listVideos(60)).find((x) => x.id === id);
  if (!listed) throw new Error('video Library ki list mein nahi rahi');
  await otherDay(S, run, pack); // kisi aur din ki video bhi poori ho sake (drawer ke Approve aur "Mark as uploaded")

  // kharab record (video ki jagah lafz) Library mein na dikhe aur khud hat jaye
  await db.set('video:check-broken', 'queued');
  await db.update('index', (ix) => ['check-broken', ...ix], []);
  if ((await S.listVideos(60)).some((x) => !x || !x.id)) throw new Error('kharab record Library mein aa gaya');
  if ((await db.get('index', [])).includes('check-broken')) throw new Error('kharab record index se nahi hata');
  if (await S.patchVideo('check-broken', (x) => x).then(() => true, () => false)) throw new Error('gum video par patch ne naya record bana diya');
  console.log('buttons: choose, edit title / description, replace clip (ek line aur 20 lines ek saath), retry (render, script, voice, seo, ruke hue qadam se; awaaz ke baghair Re-render 409), Stop, Pause / Resume, upload guide ke tick, Short ke buttons (Mark done aur Undo), replace video, approve, kisi aur din ki video (Mark as uploaded aur Undo) — record salamat');
}

/**
 * Flow guards aur upload guide ke button, theek waise jaise dashboard unhein dabata hai (public/app.js, public/video.js),
 * aur us din ki video (id, ready) ka record jaisa tha waisa:
 *   Stop — qataar mein lage "Re-render" par: kaam "Stopped", video waisi hi jaisi thi, jawab ka jumla (note) saath;
 *   Pause / Resume — Settings ka switch (schedule.paused): plan ke khaali video-dinon par nishan, Resume par saaf;
 *   upload guide — video ke saath aati hai (GET /api/videos/:id → guide, /api/state → upload_guide); us ke "ek dafa wale"
 *   tick server par rehte hain aur dashboard poori list bhejta hai (settings.youtube.setup_done), list poori badalti hai;
 *   awaaz ka kharcha (/api/state cost) jis se dashboard ka har confirm number leta hai.
 * (Robot wala hissa — rukna, Paused mein roz ka run, awaaz ka hisaab — flowGuards mein hai.)
 */
async function guardButtons(S, id) {
  const fail = (m) => {
    throw new Error(`buttons (Stop / Pause / upload guide): ${m}`);
  };
  const refused = (p) => p.then(() => '', (e) => e.message);
  const was = await S.getSettings();
  try {
    // ---- Stop: "Re-render" dabaya, robot ke shuru hone se pehle patti ka "Stop"
    const before = await S.getVideo(id);
    const sent = await apiCall('POST', `/api/videos/${id}/retry`, { from: 'render' });
    let st = await apiCall('GET', '/api/state');
    let job = st.jobs.find((j) => j.id === sent.job);
    if (!job || job.status !== 'queued' || !job.can_stop || job.video_id !== id) fail(`"Re-render" ka kaam roka nahi ja sakta: ${JSON.stringify(job)}`);
    if (!/pehle hi|kaam kar raha/.test(await refused(apiCall('POST', `/api/videos/${id}/retry`, { from: 'seo' })))) fail('chalte kaam ke dauran doosra hukm chal gaya');
    const stop = await apiCall('POST', `/api/jobs/${sent.job}/stop`);
    if (!stop.ok || stop.stopping || !stop.restored || stop.voice_lost || !/waisi hi hai jaisi thi/.test(stop.note)) fail(`Stop ka jawab ghalat: ${JSON.stringify(stop)}`);
    const rec = await S.getVideo(id);
    if (rec.status !== before.status || rec.undo || rec.stopped_at || JSON.stringify(rec.steps) !== JSON.stringify(before.steps)) fail(`Stop ke baad video waisi nahi rahi: ${rec.status} ${JSON.stringify(rec.steps)}`);
    st = await apiCall('GET', '/api/state');
    job = st.jobs.find((j) => j.id === sent.job);
    const sum = st.videos.find((v) => v.id === id);
    if (job.status !== 'failed' || !job.stopped || job.can_stop || !/rok diya/.test(job.error) || sum.stopped || sum.status !== 'ready') fail(`Stop ke baad kaam / khulasa ghalat: ${JSON.stringify(job)}`);
    if (!/ 409 /.test(await refused(apiCall('POST', `/api/jobs/${sent.job}/stop`)))) fail('ruka hua kaam dobara "Stop" hua');
    if (!/ 404 /.test(await refused(apiCall('POST', '/api/jobs/nahi-hai/stop')))) fail('gum kaam par Stop ka jawab 404 nahi');

    // ---- awaaz ka kharcha: dashboard ka voiceCost() yahi number parhta hai
    const c = st.cost || {};
    if (!(c.video > 0) || !(c.short > 0) || !('left' in c) || !('enough_video' in c) || !('enough_short' in c) || !(sum.script_chars > 0) || sum.voice_done !== true) fail(`cost / script_chars / voice_done nahi aaye: ${JSON.stringify(c)} ${sum.script_chars} ${sum.voice_done}`);

    // ---- Pause / Resume (Settings → Schedule ka switch; Today aur Calendar ka "Resume")
    let saved = await apiCall('PUT', '/api/settings', { schedule: { paused: true } });
    st = await apiCall('GET', '/api/state');
    if (saved.settings.schedule.paused !== true || JSON.stringify(saved.settings.schedule.days) !== JSON.stringify(was.schedule.days)) fail('Pause ne schedule ki baqi cheezein badal din');
    if (st.plan.some((p) => p.video_day && !p.video_id && !p.paused) || st.plan.some((p) => p.paused && (p.video_id || p.queued)) || !st.plan.some((p) => p.paused)) fail(`Paused mein plan ghalat: ${JSON.stringify(st.plan.map((p) => [p.date, p.video_day, p.video_id, p.paused]))}`);
    saved = await apiCall('PUT', '/api/settings', { schedule: { paused: false } });
    st = await apiCall('GET', '/api/state');
    if (saved.settings.schedule.paused !== false || st.plan.some((p) => p.paused) || st.today.hold) fail('Resume ke baad bhi rok baqi hai');

    // ---- upload guide: video ke saath aati hai; ek dafa wale tick poori list ke taur par jate hain
    const guideOf = async () => (await apiCall('GET', `/api/videos/${id}`)).guide;
    await apiCall('PUT', '/api/settings', { youtube: { setup_done: [] } }); // koi tick nahi (kisi pichhle imtihan ke tick na ginein)
    let g = await guideOf();
    const step = (x) => g.steps.find((s) => s.id === x);
    if (!g || !g.ready || g.video_id !== id || g.ticks.browser !== `dx-kit-${id}` || !Array.isArray(g.legacy[2]) || !step('uploaded') || step('uploaded').save !== 'auto' || step('title').save !== 'browser' || step('ch-phone').save !== 'settings') fail(`guide ki shakal ghalat: ${JSON.stringify(g && { ready: g.ready, ticks: g.ticks })}`);
    if (st.upload_guide?.video_id !== st.today.video?.id) fail('/api/state ki upload_guide aaj ki video ki nahi');
    const left0 = g.left.setup;
    await apiCall('PUT', '/api/settings', { youtube: { setup_done: ['ch-phone'] } });
    g = await guideOf();
    if (!step('ch-phone').done || !g.can.custom_thumbnail || g.can.advanced || g.left.setup !== left0 - 1) fail('"Verify your phone number" ka tick guide mein nahi aaya');
    await apiCall('PUT', '/api/settings', { youtube: { setup_done: ['ch-phone', 'ch-advanced'] } });
    g = await guideOf();
    if (!g.can.advanced || g.left.setup !== left0 - 2 || !/^Pin/.test(step('pin')?.title || 'Pin')) fail('"Advanced features" ka tick guide mein nahi aaya');
    await apiCall('PUT', '/api/settings', { youtube: { setup_done: ['ch-advanced'] } }); // ek tick hataya: list poori badalti hai, judti nahi
    g = await guideOf();
    if (step('ch-phone').done || g.can.custom_thumbnail || !g.can.advanced || g.left.setup !== left0 - 1) fail('tick hatane par list poori nahi badli');
    if ((await S.getSettings()).youtube.mode !== was.youtube.mode) fail('tick ne YouTube ka mode badal diya');
  } finally {
    await S.saveSettings({ schedule: { paused: Boolean(was.schedule.paused) }, youtube: { setup_done: Array.isArray(was.youtube.setup_done) ? was.youtube.setup_done : [] } });
  }
}

/** Robot ka hissa check mein seedha chalta hai, is liye us video ke dashboard wale jobs yahan band hote hain (warna agla button 409 sunta hai) */
async function jobsDoneFor(videoId) {
  const Sys = require('../worker/lib/system');
  for (const j of await Sys.activeJobs()) if (j.video_id === videoId) await Sys.finishJob(j.id, { ok: true });
}

/**
 * Akeli Short ke page (drawer) ke woh button jo shortOnly() nahi dabata: "Redo voice" aur "Rewrite script" (retry from
 * voice / script) aur Today ke card wala "Mark done" (link ke baghair). Record Short hi rahe aur poora rahe.
 */
async function shortButtons(S, run, pack) {
  const fail = (m) => {
    throw new Error(`buttons (Short): ${m}`);
  };
  const sv = await run.startShort({ ideaId: pack.ideas[0].id });
  await run.make(sv.id);
  const whole = async (after, status) => {
    const rec = await S.getVideo(sv.id);
    const miss = !rec ? 'record' : ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
    if (miss) fail(`"${after}" ke baad Short ka ${miss} gum ho gaya`);
    if (rec.kind !== 'short' || rec.render.kind !== 'short' || rec.render.final_url || rec.status !== status) fail(`"${after}" ke baad: kind ${rec.kind}, status ${rec.status} (${status} hona tha)`);
    return rec;
  };
  for (const from of ['voice', 'script']) {
    await apiCall('POST', `/api/videos/${sv.id}/retry`, { from });
    await whole(`retry from ${from} (dashboard)`, 'queued');
    await run.make(sv.id, { from });
    await whole(`retry from ${from} (robot)`, 'ready');
    await jobsDoneFor(sv.id);
  }
  await apiCall('POST', `/api/videos/${sv.id}/manual-done`, { kind: 'short', index: 0 });
  const rec = await whole('Mark done (link ke baghair)', 'published');
  const st = await apiCall('GET', '/api/state');
  const sum = st.videos.find((x) => x.id === sv.id);
  if (rec.youtube.url || rec.youtube.shorts[0].manual_url !== 'done' || !sum.short.uploaded || sum.short.youtube_url || st.shorts_pending.some((x) => x.video_id === sv.id)) fail(`"Mark done" (link ke baghair) ka record / khulasa ghalat: ${JSON.stringify(rec.youtube)}`);
  // "Undo" (ghalti se dab gaya): Short wapas "upload honi hai" mein, record poora; phir link ke saath "Mark as uploaded"
  // (akeli Short ki upload guide ka qadam) aur us ka Undo — link bhi hat jata hai. Nishan na ho to inkaar (409).
  await apiCall('POST', `/api/videos/${sv.id}/manual-undo`, { kind: 'short', index: 0 });
  await whole('Undo (Mark done)', 'ready');
  if (!(await apiCall('GET', '/api/state')).shorts_pending.some((x) => x.video_id === sv.id && x.standalone)) fail('"Undo" ke baad Short "Shorts to upload" mein wapas nahi aayi');
  await apiCall('POST', `/api/videos/${sv.id}/manual-done`, { kind: 'short', index: 0, url: 'https://youtube.com/shorts/dQw4w9WgXcQ' });
  if ((await whole('Mark as uploaded (link ke saath)', 'published')).youtube.url !== 'https://youtube.com/shorts/dQw4w9WgXcQ') fail('Short ka YouTube link save nahi hua');
  const guide = (await apiCall('GET', `/api/videos/${sv.id}`)).guide;
  if (!guide?.ready || !guide.steps.find((s) => s.id === 'uploaded')?.done || guide.steps.some((s) => s.group === 'shorts' || s.id === 'thumbnail')) fail('akeli Short ki upload guide ghalat (uploaded done nahi, ya lambi video ke qadam aa gaye)');
  await apiCall('POST', `/api/videos/${sv.id}/manual-undo`, { kind: 'short', index: 0 });
  const back = await whole('Undo (Mark as uploaded)', 'ready');
  if (back.youtube.url || back.youtube.video_id || back.published_at || back.youtube.shorts[0].manual_url) fail(`"Undo" ke baad link / nishan reh gaya: ${JSON.stringify(back.youtube)}`);
  const twice = await apiCall('POST', `/api/videos/${sv.id}/manual-undo`, { kind: 'short', index: 0 }).then(() => '', (e) => e.message);
  if (!/ 409 /.test(twice) || !/nishan nahi tha/.test(twice)) fail(`nishan ke baghair "Undo" par sahi inkaar nahi: ${twice}`);
  await apiCall('DELETE', `/api/videos/${sv.id}`);
}

/**
 * Jo video aaj ki nahi (pichhle din ki, "Waiting for you" mein) woh bhi poori ho sake: Approve → "Mark as uploaded".
 * Aaj ki video aur plan par koi asar na ho.
 */
async function otherDay(S, run, pack) {
  const { addDays, todayPK } = require('../worker/lib/core');
  const fail = (m) => {
    throw new Error(`buttons (kisi aur din ki video): ${m}`);
  };
  const before = await apiCall('GET', '/api/state');
  const old = await S.createVideo({ date: addDays(todayPK(), -2), idea: pack.ideas[2] || pack.ideas[0], source: 'check' });
  await run.make(old.id);
  let st = await apiCall('GET', '/api/state');
  const sum = st.videos.find((x) => x.id === old.id);
  if (!sum || sum.status !== 'ready' || sum.is_short || st.today.video?.id !== before.today.video?.id) fail(`ban'ne ke baad: ${sum?.status}, aaj ki video ${st.today.video?.id} (pehle ${before.today.video?.id})`);
  await apiCall('POST', `/api/videos/${old.id}/approve`);
  let rec = await S.getVideo(old.id);
  if (rec.status !== 'approved' || rec.youtube?.mode !== 'manual') fail(`approve ke baad status ${rec.status}`);
  await apiCall('POST', `/api/videos/${old.id}/manual-done`, { kind: 'long', url: 'https://youtu.be/dQw4w9WgXcQ' });
  rec = await S.getVideo(old.id);
  const miss = ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
  if (miss || rec.status !== 'published' || rec.youtube.url !== 'https://youtu.be/dQw4w9WgXcQ' || rec.youtube.video_id !== 'dQw4w9WgXcQ' || !rec.published_at) fail(`"Mark as uploaded" ke baad: ${miss ? `${miss} gum` : JSON.stringify({ status: rec.status, youtube: rec.youtube })}`);
  st = await apiCall('GET', '/api/state');
  if (st.today.video?.id !== before.today.video?.id || st.today.video?.status !== before.today.video?.status || JSON.stringify(st.plan) !== JSON.stringify(before.plan)) fail('aaj ki video ya plan badal gaya');
  // "Undo" (upload guide ke qadam "uploaded" aur Shorts ke saath): "Mark as uploaded" wapas → "Ready to upload", link hat
  // jata hai, record poora; lambi video ki ek Short ka "Mark done" wapas; nishan na ho to inkaar (409).
  const refused = (p) => p.then(() => '', (e) => e.message);
  const guide = async () => (await apiCall('GET', `/api/videos/${old.id}`)).guide;
  if (!(await guide()).steps.find((s) => s.id === 'uploaded').done) fail('guide mein "uploaded" done nahi (link save hua tha)');
  await apiCall('POST', `/api/videos/${old.id}/manual-undo`, { kind: 'long' });
  rec = await S.getVideo(old.id);
  const gone = ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
  if (gone || rec.status !== 'approved' || rec.youtube.url || rec.youtube.video_id || rec.published_at || rec.youtube.mode !== 'manual') fail(`"Undo" ke baad: ${gone ? `${gone} gum` : JSON.stringify({ status: rec.status, youtube: rec.youtube })}`);
  if ((await guide()).steps.find((s) => s.id === 'uploaded').done) fail('"Undo" ke baad bhi guide mein "uploaded" done hai');
  const again = await refused(apiCall('POST', `/api/videos/${old.id}/manual-undo`, { kind: 'long' }));
  if (!/ 409 /.test(again) || !/nishan nahi tha/.test(again)) fail(`nishan ke baghair "Undo" par sahi inkaar nahi: ${again}`);
  if (!(rec.render.shorts || []).length) fail('check ki video mein Shorts nahi');
  await apiCall('POST', `/api/videos/${old.id}/manual-done`, { kind: 'short', index: 0 });
  const stepOf = async () => (await guide()).steps.find((s) => s.id === 'short-1');
  if (!(await stepOf())?.done || (await stepOf()).index !== 0) fail('guide mein Short 1 "done" nahi hui');
  await apiCall('POST', `/api/videos/${old.id}/manual-undo`, { kind: 'short', index: 0 });
  rec = await S.getVideo(old.id);
  if ((await stepOf()).done || rec.youtube.shorts[0].manual_url || rec.status !== 'approved') fail(`Short ka "Undo" nahi laga: ${JSON.stringify(rec.youtube.shorts[0])}`);
  if (!/ 409 /.test(await refused(apiCall('POST', `/api/videos/${old.id}/manual-undo`, { kind: 'short', index: 0 })))) fail('nishan ke baghair Short ka "Undo" chal gaya');
  await apiCall('DELETE', `/api/videos/${old.id}`);
}

/* ---------------------------------------------------------------- Short only */
/**
 * "Short only" — akeli Short (record par kind: 'short', worker/steps/short.js), schedule se bahar. buttons() ke beech
 * se chalta hai (id = us din ki lambi video, ready). Yeh dekhta hai:
 *   dashboard ka hukm (job "Short: <topic>", dobara dabane par 409, topic ke baghair / gum idea par ghalti);
 *   robot ka poora flow nakli AI ke saath (sirf Short: lambi video, intro, shuru ka sawal, mohar, thumbnail nahi);
 *   us din ki lambi video ka record jaisa tha waisa, "aaj ki video" aur plan mein wohi, topic "ban chuka" nahi hota;
 *   Short par Retry, Replace clip, title/description badalna, "Mark done", API-mode upload, ruki hui run ki safai;
 *   aur jis din Short bani ho us din daily() phir bhi apni lambi video banata hai aur Short ko nahi chherta.
 */
async function shortOnly(S, run, id, pack) {
  const { db } = require('../worker/lib/db');
  const Sys = require('../worker/lib/system');
  const Short = require('../worker/steps/short');
  const R = require('../worker/lib/render');
  const { hasLatin, hasDigits } = require('../worker/lib/urdu');
  const { addDays } = require('../worker/lib/core');
  require('child_process').spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye; neeche hum khud chalate hain
  const fail = (m) => {
    throw new Error(`short: ${m}`);
  };
  const refused = (body) => apiCall('POST', '/api/run', body).then(() => 'chal gaya', (e) => e.message);
  const jobOf = async (jid) => (await Sys.listJobs(10)).find((j) => j.id === jid);
  // Asli robot apna kaam poora kar ke dashboard ka job "done" karta hai (run.js main); yahan robot ka hissa seedha chalta
  // hai, is liye job hum band karte hain — warna agla button "Robot abhi is ... par kaam kar raha hai" (409) sunta hai.
  const jobsDone = async (vid) => {
    for (const j of await Sys.activeJobs()) if (j.video_id === vid) await Sys.finishJob(j.id, { ok: true });
  };
  const idea = pack.ideas[0];
  const long = await S.getVideo(id);
  const longWas = JSON.stringify(long);
  const doneWas = JSON.stringify(await S.doneTopics());
  const ideasWas = JSON.stringify(await db.get(`ideas:${long.date}`));
  const settings = await S.getSettings();

  // 1) dashboard ka hukm
  await db.update('jobs', (list) => (Array.isArray(list) ? list : []).filter((j) => j.action !== 'short'), []);
  const r1 = await apiCall('POST', '/api/run', { action: 'short', idea: idea.id });
  const j1 = await jobOf(r1.job);
  if (!j1 || j1.action !== 'short' || j1.status !== 'queued' || j1.detail !== `Short: ${idea.title_roman}`.slice(0, 140)) fail(`idea wala hukm: job ghalat ${JSON.stringify(j1)}`);
  if (!/ 409 /.test(await refused({ action: 'short', topic: 'Doosra topic' }))) fail('ek Short chalte hue doosri ka hukm 409 nahi hua');
  await Sys.finishJob(r1.job, { ok: true });
  if (!/ 400 /.test(await refused({ action: 'short' })) || !/ 400 /.test(await refused({ action: 'short', topic: '   ' }))) fail('topic ke baghair Short ka hukm chal gaya');
  if (!/ 404 /.test(await refused({ action: 'short', idea_id: 'nahi-hai' }))) fail('gum idea par Short ka hukm chal gaya');
  const r2 = await apiCall('POST', '/api/run', { action: 'short', topic: '  Titanic ka   aakhri ghanta ' });
  const j2 = await jobOf(r2.job);
  if (j2?.detail !== 'Short: Titanic ka aakhri ghanta') fail(`likhe hue topic ka job ghalat: ${JSON.stringify(j2)}`);
  await Sys.finishJob(r2.job, { ok: true });

  // andaz (Create Short ka chunao): job ke naam mein, ghalat andaz chup chaap Auto
  const r3 = await apiCall('POST', '/api/run', { action: 'short', topic: 'Cheetah', style: 'versus' });
  const j3 = await jobOf(r3.job);
  if (j3?.detail !== 'Short: Cheetah (Who Wins?)') fail(`andaz wala job ghalat: ${JSON.stringify(j3)}`);
  await Sys.finishJob(r3.job, { ok: true });
  const r4 = await apiCall('POST', '/api/run', { action: 'short', topic: 'Cheetah', style: 'nahi-hai' });
  if ((await jobOf(r4.job))?.detail !== 'Short: Cheetah') fail('ghalat andaz job ke naam mein aa gaya');
  await Sys.finishJob(r4.job, { ok: true });

  // 2) robot: suggested list ke idea se Short
  const sv = await run.startShort({ ideaId: idea.id });
  if (sv.kind !== 'short' || sv.date !== long.date || sv.idea.id !== idea.id || sv.source !== 'idea') fail(`naya record ghalat: ${JSON.stringify({ kind: sv.kind, date: sv.date, source: sv.source })}`);
  const out = await run.make(sv.id);
  const steps = run.STEPS.map((n) => out.steps[n]?.status).join(' ');
  if (out.status !== 'ready' || steps !== 'done done done done done done' || out.kind !== 'short') fail(`Short nahi bani: ${out.status} | ${steps}`);
  const sc = out.script;
  const n = sc.lines.length;
  if (sc.kind !== 'short' || n < 6 || n > 13 || sc.words < Short.WORDS.low || sc.words > Short.WORDS.high || sc.lines.some((l, i) => l.id !== `L${i + 1}` || !l.text_ur || hasLatin(l.text_ur) || hasDigits(l.text_ur))) fail(`script ghalat: ${n} lines, ${sc.words} lafz`);
  if (sc.shorts.length !== 1 || sc.shorts[0].from !== 'L1' || sc.shorts[0].to !== `L${n}` || sc.chapters.length || !sc.hook || !(sc.voice_chars > sc.chars) || sc.title_working.length > 60) fail(`script ka dhancha ghalat: ${JSON.stringify({ shorts: sc.shorts, hook: sc.hook, chars: sc.chars, voice_chars: sc.voice_chars })}`);
  if (out.audio.lines.length !== n || out.audio.chars !== sc.chars || out.visuals.lines.length !== n) fail('awaaz / clips ki lines script jitni nahi');
  const rd = out.render;
  const fx = rd.fx;
  const pops = fx.pops.map((p) => `${p.line}:${p.num || p.text}`).join(',');
  if (rd.kind !== 'short' || rd.final_url || rd.srt_url || rd.intro_dur !== 0 || rd.cold_dur !== 0 || rd.shorts.length !== 1 || rd.shorts[0].lines.length !== n || rd.timeline.length !== n || rd.timeline[0].start !== 0) fail(`render sirf Short nahi: ${JSON.stringify({ kind: rd.kind, final: rd.final_url, intro: rd.intro_dur, shorts: rd.shorts.length })}`);
  if (!(rd.duration >= 20 && rd.duration <= 55) || rd.duration !== rd.shorts[0].duration) fail(`Short ki lambai ghalat: ${rd.duration}s`);
  if (fx.by !== 'rules' || fx.cold.lines.length || fx.cold.text || fx.stamps.length || pops !== 'L2:12,L5:111') fail(`khaas cheezein ghalat (sirf bare number hone chahiyen): ${fx.by} cold=${fx.cold.lines} stamps=${fx.stamps.length} pops=${pops}`);
  const seo = out.seo;
  const tags = seo.hashtags || [];
  if (seo.kind !== 'short' || seo.titles.length !== 1 || !seo.titles[0] || seo.titles[0].length > 60 || /#/.test(seo.titles[0]) || seo.thumbnails.length) fail(`seo ka title / thumbnails ghalat: ${JSON.stringify(seo.titles)} thumbs ${seo.thumbnails.length}`);
  if (tags[0] !== '#Shorts' || tags.length < 3 || tags.length > 5 || seo.text.split('\n').length !== 2 || !seo.description.startsWith(seo.text) || !seo.description.endsWith(tags.join(' ')) || /poori video/i.test(seo.description)) fail(`seo ki description / hashtags ghalat: ${JSON.stringify({ tags, description: seo.description })}`);
  if (seo.shorts.length !== 1 || seo.shorts[0].title !== seo.titles[0] || seo.shorts[0].description !== seo.description || seo.description !== seo.auto_description) fail('seo.shorts[0] Short ke title / description jaisa nahi');

  // 3) us din ki lambi video par koi asar nahi; topic "ban chuka" nahi hota; suggested list wahi
  if (JSON.stringify(await S.getVideo(id)) !== longWas) fail('Short banne se us din ki lambi video ka record badal gaya');
  if (JSON.stringify(await S.doneTopics()) !== doneWas) fail('Short ne topic ko "ban chuka" likh diya (us par lambi video nahi ban sakegi)');
  if (JSON.stringify(await db.get(`ideas:${long.date}`)) !== ideasWas) fail('Short banne se suggested topics ki list badal gayi');
  if ((await S.videoForDate(long.date))?.id !== id) fail('videoForDate ne Short ko us din ki video gin liya');
  let st = await apiCall('GET', '/api/state');
  if (st.today.video?.id !== id || st.plan[0].video_id !== id) fail(`aaj ki video / plan mein Short aa gayi: today ${st.today.video?.id}, plan ${st.plan[0].video_id}`);
  const sum = st.videos.find((x) => x.id === sv.id);
  if (!sum || sum.is_short !== true || sum.idea_id !== idea.id || sum.chars !== out.audio.chars || sum.duration !== rd.duration || sum.short?.title !== seo.titles[0] || sum.short.description !== seo.description || sum.short.hashtags.join(' ') !== tags.join(' ') || sum.short.uploaded !== false || sum.short.voice_chars !== sc.voice_chars || !(sum.short.voice_usd > 0)) fail(`/api/state mein Short ka khulasa ghalat: ${JSON.stringify(sum)}`);
  const longSum = st.videos.find((x) => x.id === id);
  if (longSum.is_short !== false || longSum.short !== null) fail('lambi video ke khulase par Short ka nishan');
  const pend = st.shorts_pending.find((x) => x.video_id === sv.id);
  if (!pend || pend.standalone !== true || pend.index !== 0 || pend.title !== seo.titles[0] || pend.description !== seo.description || pend.from !== '' || st.shorts_pending[0].video_id !== sv.id) fail(`"Shorts to upload" mein akeli Short nahi / ghalat: ${JSON.stringify(pend)}`);
  if (st.short_cost?.chars !== S.SHORT_EST_CHARS || !(st.short_cost.usd > 0)) fail(`short_cost ghalat: ${JSON.stringify(st.short_cost)}`);

  // 4) dashboard ke button Short par: record salamat aur Short hi rahe
  const intact = async (after, status) => {
    const rec = await S.getVideo(sv.id);
    const miss = !rec ? 'record' : ['idea', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
    if (miss) fail(`"${after}" ke baad Short ka ${miss} gum ho gaya`);
    if (rec.kind !== 'short' || rec.render.kind !== 'short' || rec.render.final_url || rec.seo.kind !== 'short') fail(`"${after}" ke baad record Short nahi raha`);
    if (status && rec.status !== status) fail(`"${after}" ke baad status ${rec.status} hai, ${status} hona tha`);
    return rec;
  };
  await apiCall('POST', `/api/videos/${sv.id}/choose`, { title: 'Mera title', description: 'Meri description' });
  let rec = await intact('title / description', 'ready');
  if (rec.seo.titles[0] !== 'Mera title' || rec.seo.shorts[0].title !== 'Mera title' || rec.seo.shorts[0].description !== 'Meri description') fail('badla hua title / description seo.shorts[0] mein nahi gaya');
  await apiCall('POST', `/api/videos/${sv.id}/retry`, { from: 'render' });
  await intact('retry (dashboard)', 'queued');
  await run.make(sv.id, { from: 'render' });
  rec = await intact('retry (robot)', 'ready');
  await jobsDone(sv.id);
  if (rec.seo.titles[0] !== 'Mera title' || rec.seo.description !== 'Meri description' || rec.seo.shorts[0].description !== 'Meri description') fail('dobara render par malik ka title / description badal gaya');
  const line = rec.visuals.lines[1].id;
  await apiCall('POST', `/api/videos/${sv.id}/reshoot`, { line });
  await intact('Replace clip (dashboard)', 'queued');
  await run.reshoot(sv.id, line);
  rec = await intact('Replace clip (robot)', 'ready');
  await jobsDone(sv.id);
  if (rec.audio.lines.some((a, i) => a.url !== out.audio.lines[i].url)) fail('Replace clip par awaaz dobara bani');
  if (JSON.stringify(await S.getVideo(id)) !== longWas) fail('Short ke buttons se us din ki lambi video ka record badal gaya');

  // 5) "Mark done": akeli Short upload ho gayi → published, "Shorts to upload" se nikal jati hai
  await apiCall('POST', `/api/videos/${sv.id}/manual-done`, { kind: 'short', index: 0, url: 'https://youtube.com/shorts/AbC123xyz_0' });
  rec = await intact('Mark done', 'published');
  if (rec.youtube.video_id !== 'AbC123xyz_0' || !rec.youtube.shorts[0].manual_url || !rec.published_at) fail(`"Mark done" ka record ghalat: ${JSON.stringify(rec.youtube)}`);
  st = await apiCall('GET', '/api/state');
  if (st.shorts_pending.some((x) => x.video_id === sv.id) || st.videos.find((x) => x.id === sv.id).short.uploaded !== true || st.today.video?.id !== id) fail('"Mark done" ke baad bhi Short upload ki list mein hai / aaj ki video badal gayi');

  // 6) apna likha topic: naye ideas nahi dhoondta, category script se bharti hai; API mode mein apni hi file upload hoti hai
  if (!(await run.startShort({ topic: '  ' }).then(() => false, () => true))) fail('khaali topic par Short ka record ban gaya');
  const tv = await run.startShort({ topic: '  Titanic ka   aakhri ghanta ' });
  if (tv.kind !== 'short' || tv.idea.title_roman !== 'Titanic ka aakhri ghanta' || !tv.idea.custom || tv.source !== 'custom') fail(`likhe hue topic ka record ghalat: ${JSON.stringify(tv.idea)}`);
  const tout = await run.make(tv.id);
  if (tout.status !== 'ready' || tout.idea.title_roman !== 'Titanic ka aakhri ghanta' || tout.idea.category !== 'prophets' || !tout.idea.title_en) fail(`likhe hue topic ki Short: ${tout.status}, category "${tout.idea.category}"`);
  if (JSON.stringify(await db.get(`ideas:${long.date}`)) !== ideasWas) fail('likhe hue topic ne suggested topics ki list badal di');
  const YT = require('../worker/lib/youtube');
  const { putFile } = require('../worker/lib/files');
  const realUpload = YT.uploadVideo;
  const ups = [];
  YT.uploadVideo = async (o) => {
    ups.push(o);
    return { id: 'ytShort12345', url: 'https://youtu.be/ytShort12345' };
  };
  try {
    const fileUrl = await putFile(`videos/${tv.id}/short-1.mp4`, Buffer.alloc(2000, 1), 'video/mp4');
    await S.patchVideo(tv.id, (x) => {
      x.render.shorts[0].url = fileUrl;
    });
    const pr = await require('../worker/steps/publish').publish(await S.getVideo(tv.id), { ...settings, youtube: { ...settings.youtube, mode: 'api' } });
    const pv = await S.getVideo(tv.id);
    if (pr.mode !== 'api' || ups.length !== 1 || ups[0].title !== tout.seo.titles[0] || ups[0].description !== tout.seo.description || !/short-1\.mp4$/.test(ups[0].file)) fail(`API mode: Short ka upload ghalat: ${JSON.stringify(ups.map((u) => ({ title: u.title, file: u.file })))}`);
    if (pv.status !== 'published' || pv.kind !== 'short' || pv.youtube.video_id !== 'ytShort12345' || pv.youtube.shorts[0].video_id !== 'ytShort12345' || !pv.seo || !pv.render) fail(`API mode: upload ke baad record ghalat: ${JSON.stringify(pv.youtube)}`);
  } finally {
    YT.uploadVideo = realUpload;
  }
  await apiCall('DELETE', `/api/videos/${tv.id}`);
  if ((await S.getVideo(tv.id)) || (await S.listVideos(60)).some((x) => x.id === tv.id)) fail('Short delete nahi hui');

  // 7) ruki hui run ki safai: Short bhi "failed" hoti hai aur Short hi rehti hai
  const dead = await run.startShort({ topic: 'check: ruki hui Short' });
  await S.patchVideo(dead.id, (x) => {
    x.status = 'running';
    x.run_url = 'https://github.com/x/y/actions/runs/333';
  });
  await run.closeDeadRuns({ token: 't', me: 'https://github.com/x/y/actions/runs/444', runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
  const deadNow = await S.getVideo(dead.id);
  if (deadNow.status !== 'failed' || deadNow.kind !== 'short') fail(`ruki hui Short: ${deadNow.status} / ${deadNow.kind}`);
  await S.deleteVideo(dead.id);

  // 8) chhote hisse: lambi awaaz par beech ki lines nikalti hain (hook, jawab aur sawal rehte hain); AI na chale to upload text script se
  const fake = Array.from({ length: 10 }, (_, i) => ({ id: `L${i + 1}`, audio_dur: 6 }));
  const fit = Short.fitLines(fake);
  if (fit.dropped.join(',') !== 'L8,L7' || fit.lines.map((l) => l.id).join(',') !== 'L1,L2,L3,L4,L5,L6,L9,L10' || fit.lines.reduce((t, l) => t + R.lineDur(l), 0) > 52 || Short.fitLines(fake.slice(0, 4)).dropped.length) fail(`lambi Short ki lines ghalat katin: ${fit.dropped} | ${fit.lines.map((l) => l.id)}`);
  const plain = Short.cleanSeo({}, out, settings);
  if (plain.title !== sc.title_working || plain.hashtags[0] !== '#Shorts' || plain.hashtags.length < 2 || plain.text.split('\n').length !== 2 || !plain.text) fail(`AI ke baghair upload text ghalat: ${JSON.stringify(plain)}`);
  const messy = Short.cleanSeo({ title: 'Titanic ka sach #Shorts #viral', description: 'Pehli line #tag\nPoori video channel par\nDoosri line?\nTeesri', hashtags: ['shorts', '#Titanic 1912', 'Urdu Facts', '#a', '#b', '#c', '#d'], tags: ['a'] }, out, settings);
  if (messy.title !== 'Titanic ka sach' || messy.text !== 'Pehli line\nDoosri line?\nTeesri' || messy.hashtags.join(' ') !== '#Shorts #Titanic1912 #UrduFacts #a #b') fail(`AI ka kharab jawab saaf nahi hua: ${JSON.stringify(messy)}`);
  // AI ke bure jawab (nakli AI ko badal kar): lambi script → ek dafa aur; phir bhi lambi → beech ki lines nikalti hain;
  // bohat chhoti → ghalti (awaaz se pehle); upload text na bane → script se; research mein facts kam → lambi video wali research
  const mock = require('../worker/lib/mock');
  const realLlm = mock.llm;
  const draft = { idea, research: out.research };
  try {
    const asked = [];
    const twice = (kind) => {
      const r = realLlm(kind);
      if (kind === 'shortscript') r.data.lines = [...r.data.lines.slice(0, 8), ...r.data.lines]; // 18 lines: bohat lambi
      return r;
    };
    mock.llm = (kind, o) => {
      if (kind === 'shortscript') asked.push(o.prompt);
      return kind === 'shortscript' && asked.length === 1 ? twice(kind) : realLlm(kind, o);
    };
    const fixed = (await Short.writeScript(draft, settings)).script;
    if (asked.length !== 2 || !/previous answer had \d+ Urdu words/.test(asked[1]) || /previous answer/.test(asked[0]) || fixed.lines.length !== n || fixed.words !== sc.words) fail(`lambi script par dobara nahi poocha / behtar jawab nahi liya: ${asked.length} sawal, ${fixed.lines.length} lines`);
    mock.llm = (kind, o) => (kind === 'shortscript' ? twice(kind) : realLlm(kind, o));
    const cutDown = (await Short.writeScript(draft, settings)).script;
    const secs = cutDown.lines.map((l) => l.section);
    if (cutDown.words > Short.WORDS.high || cutDown.lines.length < 7 || secs[0] !== 'hook' || secs[secs.length - 2] !== 'payoff' || secs[secs.length - 1] !== 'outro' || cutDown.lines.some((l, i) => l.id !== `L${i + 1}`) || cutDown.shorts[0].to !== `L${cutDown.lines.length}`) fail(`lambi script theek nahi kati: ${cutDown.words} lafz, ${secs.join(' ')}`);
    mock.llm = (kind, o) => {
      const r = realLlm(kind, o);
      if (kind === 'shortscript') r.data.lines = r.data.lines.slice(0, 3);
      return r;
    };
    const tiny = await Short.writeScript(draft, settings).then(() => 'ban gayi', (e) => e.message);
    if (!/sirf 3 lines/.test(tiny)) fail(`teen line ki script par ghalti nahi aayi: ${tiny}`);
    mock.llm = (kind, o) => {
      if (kind === 'shortseo') throw new Error('AI masroof');
      return realLlm(kind, o);
    };
    const bare = await Short.seo({ ...out, seo: null }, settings);
    if (bare.titles[0] !== sc.title_working || bare.hashtags[0] !== '#Shorts' || !bare.description.includes(sc.comment_question) || bare.thumbnails.length) fail(`AI ke baghair seo ghalat: ${JSON.stringify(bare.titles)} ${bare.description}`);
    let researched = 0;
    mock.llm = (kind, o) => {
      const r = realLlm(kind, o);
      if (kind === 'research' && ++researched === 1) r.data.facts = r.data.facts.slice(0, 2);
      return r;
    };
    const full = await Short.research({ idea }, settings);
    if (researched !== 2 || full.light || full.facts.length < 5) fail(`kam facts par lambi video wali research nahi chali: ${researched} sawal, ${full.facts.length} facts`);
    mock.llm = realLlm;
    const lite = await Short.research({ idea }, settings);
    if (!lite.light || lite.facts.length < 4 || !lite.title_check) fail('halki research ka record ghalat');
  } finally {
    mock.llm = realLlm;
  }

  // 9) jis din Short bani ho us din daily() apni lambi video phir bhi banata hai; Short jaisi thi waisi; plan mein lambi video
  const day = Array.from({ length: 7 }, (_, i) => addDays('2099-01-05', i)).find((d) => S.isVideoDay(settings, d));
  if (!day) console.log('  short: settings mein koi video ka din nahi — daily() wala hissa nahi chala');
  else {
    const wipe = async () => {
      for (const x of (await S.listVideos(500)).filter((v) => v.date === day)) await apiCall('DELETE', `/api/videos/${x.id}`);
      await db.del(`run:${day}`);
      await db.del(`ideas:${day}`);
    };
    const queueWas = await Sys.getQueue();
    await wipe(); // pichhle (adhoore) check ki bachi hui cheezein
    try {
      const ds = await run.startShort({ ideaId: idea.id, date: day });
      await run.make(ds.id);
      const shortWas = JSON.stringify(await S.getVideo(ds.id));
      if (await S.videoForDate(day)) fail('Short us din ki video gin li gayi (daily() us din video nahi banata)');
      await run.daily(day);
      const made = await S.videoForDate(day);
      if (!made || S.isShort(made) || !['ready', 'approved'].includes(made.status) || !made.render?.timeline?.length || made.render.kind === 'short') fail(`Short wale din daily() ne apni lambi video nahi banayi: ${made?.id} ${made?.status}`);
      if (JSON.stringify(await S.getVideo(ds.id)) !== shortWas) fail('daily() ne us din ki Short ka record badal diya');
      const plan = S.weekPlan(await S.getSettings(), await S.listVideos(60), day, []);
      if (plan[0].video_id !== made.id || !plan[0].video_day) fail(`plan mein us din ki video ghalat: ${plan[0].video_id} (lambi video ${made.id}, Short ${ds.id})`);
      await run.daily(day); // dobara: us din ki video ban chuki hai, doosri nahi banti
      const onDay = (await S.listVideos(60)).filter((v) => v.date === day);
      if (onDay.filter((v) => !S.isShort(v)).length !== 1 || onDay.filter((v) => S.isShort(v)).length !== 1) fail(`daily() dobara chalne par us din ${onDay.length} records hain (1 video + 1 Short hone chahiyen)`);
      // ek din mein bohat si Shorts (30 se zyada records) bhi us din ki video ko chhupa na dein — warna daily() doosri video banata (awaaz ka kharcha)
      for (let i = 0; i < 31; i++) await S.createVideo({ date: day, idea, source: 'check', kind: 'short' });
      if ((await S.videoForDate(day))?.id !== made.id) fail('31 Shorts ke baad us din ki video nahi mili (daily() doosri video bana deta)');
      await run.daily(day);
      if ((await S.listVideos(60)).filter((v) => v.date === day && !S.isShort(v)).length !== 1) fail('31 Shorts ke baad daily() ne us din ki doosri video bana di');
    } finally {
      await wipe();
      if (queueWas.length) await db.set('queue', queueWas);
    }
  }
  if (JSON.stringify(await S.getVideo(id)) !== longWas) fail('Short ke test ke baad us din ki lambi video ka record badal gaya');
  console.log(`short: akeli Short ${rd.duration}s (${n} lines, ${sc.words} lafz, awaaz ${sc.chars} chars / tags samait ${sc.voice_chars}, ${fx.pops.length} bare number) — us din ki video, plan aur topics par koi asar nahi; retry, replace clip, mark done, API upload, daily() theek`);
}

/** Asli (non-mock) AI request ki body: MOCK mein yeh rasta nahi chalta, is liye yahan seedha. */
function llmBodies() {
  const { geminiParts, claudeParts } = require('../worker/lib/llm');
  const img = { image: { mime: 'image/jpeg', data: 'AAAA' } };
  for (const parts of [null, undefined, [], [{ text: 'x' }, img]]) {
    const g = geminiParts('p', parts);
    const c = claudeParts('p', parts);
    const n = 1 + (parts || []).length;
    if (g.length !== n || c.length !== n || g[0].text !== 'p' || c[0].text !== 'p') throw new Error(`llm parts galat (${JSON.stringify(parts)})`);
  }
  console.log('llm: request body null/[]/tasveer ke saath theek');
}

/**
 * Awaaz ka paragraph tareeqa (settings.voice.paragraphs — BAND, aur band hi rehna hai: owner ko 2026-12-14 ke test mein
 * farq nahi laga; sirf asli `true` ise chalata hai): saath wali lines ek hi input mein boli jati hain aur harfon ke waqt se
 * wapas alag hoti hain. MOCK mein yeh rasta nahi chalta, is liye yahan nakli fetch ke saath: dono tareeqon ki request body,
 * harfon ke waqt se har line ka waqt, khamoshi par kaat, aur waqt na mile to dobara record kiye baghair andaza.
 * Saath, jo HAR video mein chalta hai (purana tareeqa): take ki kaat ka kharab waqt (NaN) par rukna aur der se lagi kaat ka
 * wakfe mein wapas jana (lineCuts) — selftest in tak nahi pohanchta (MOCK mein ek take = ek line). Aur voicetest ka kharcha
 * (hadd 560) aur us ka input "from".
 */
async function voiceParagraphs() {
  const V = require('../worker/lib/voice');
  const St = require('../worker/steps/voice');
  const VT = require('../worker/steps/voicetest');
  const { hasLatin, hasDigits } = require('../worker/lib/urdu');
  const fail = (m) => {
    throw new Error(`voice: ${m}`);
  };
  const L = (section, mood, text) => ({ section, mood, text });
  const lines = [
    L('hook', 'calm', 'پہلی بات۔'), L('hook', 'curious', 'دوسری بات، ذرا لمبی۔'), L('hook', 'mysterious', 'تیسری بات۔'), L('hook', 'mysterious', 'چوتھی بات؟'),
    L('intro', 'serious', 'پانچویں بات۔'), L('intro', 'shocked', 'چھٹی بات!'), L('intro', 'calm', 'ساتویں بات۔'),
    ...Array.from({ length: 7 }, (_, i) => L('body1', 'calm', `آگے کی بات نمبر ${'ا'.repeat(i + 1)}۔`)),
  ];

  // 1) paragraphs: ek hi section + mood ka ek hi khandaan; tez mood (shocked) apna paragraph; 4 lines par nayi saans
  const paras = JSON.stringify(V.paragraphsOf(lines));
  if (paras !== '[[0,1,2,3],[4],[5],[6],[7,8,9,10],[11,12,13]]') fail(`paragraphs ghalat bante hain: ${paras}`);
  if (V.paraMood([lines[0], lines[1]]) !== 'calm' || V.paraMood([lines[1], lines[0], lines[1]]) !== 'curious') fail('paragraph ka mood: zyada wala, barabar hon to pehla');

  // 2) request body: purana tareeqa harf ba harf pehle jaisa; paragraph tareeqe mein ek tag + lines ek saath
  const old = V.dialogueBody({ voiceId: 'v1', lines: lines.slice(0, 2), model: 'eleven_v4', settings: { stability: 1 }, prev: 'x'.repeat(150), next: 'y'.repeat(150) }).body;
  const wasOld = { inputs: [{ text: '[clear, friendly narration] پہلی بات۔', voice_id: 'v1' }, { text: '[curious, engaging narration] دوسری بات، ذرا لمبی۔', voice_id: 'v1' }], model_id: 'eleven_v4', language_code: 'en', settings: { stability: 1, similarity: 0.8 }, previous_text: 'x'.repeat(100), future_text: 'y'.repeat(100) };
  if (JSON.stringify(old) !== JSON.stringify(wasOld)) fail(`purane tareeqe ki request badal gayi: ${JSON.stringify(old)}`);
  const v3 = V.dialogueBody({ voiceId: 'v1', lines: lines.slice(0, 2), model: 'eleven_v3', prev: 'x', next: 'y', paragraphs: true });
  if (v3.body.inputs.length !== 1 || v3.body.inputs[0].text !== '[clear, friendly narration] پہلی بات۔ دوسری بات، ذرا لمبی۔' || 'previous_text' in v3.body || 'similarity' in v3.body.settings) fail(`paragraph ki request ghalat: ${JSON.stringify(v3.body)}`);

  // 3) poora rasta nakli fetch ke saath (ttsLines live:true): body jati hai, jawab se har LINE ka waqt banta hai
  const real = global.fetch;
  const sent = [];
  let answer = (body) => VT.fakeDialogue(body.inputs);
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    sent.push({ url: String(url), key: opt.headers['xi-api-key'], body });
    const j = { audio_base64: Buffer.alloc(900, 7).toString('base64'), ...answer(body) };
    return { ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) };
  };
  const quiet = console.log;
  try {
    console.log = () => {};
    const ask = (paragraphs, ls = lines.slice(0, 7)) => V.ttsLines({ voiceId: 'v1', lines: ls, model: 'eleven_v4', strict: true, paragraphs, tries: 1, raw: true, live: true });
    const a = await ask(false);
    const b = await ask(true);
    if (!/text-to-dialogue\/with-timestamps/.test(sent[0].url) || !sent[0].key || sent[0].body.inputs.length !== 7 || sent[1].body.inputs.length !== 4) fail(`request ghalat gayi: ${sent.map((s) => s.body.inputs.length)}`);
    // pehla paragraph: calm, curious, mysterious, mysterious → ek hi tag, jo zyada lines ka hai
    if (sent[1].body.inputs[0].text !== `[low, mysterious narration] ${lines.slice(0, 4).map((l) => l.text).join(' ')}` || sent[1].body.inputs[2].text !== '[surprised, emphatic narration] چھٹی بات!') fail(`paragraph ka text / tag ghalat: ${sent[1].body.inputs.map((x) => x.text).join(' | ')}`);
    if (a.by !== 'segments' || b.by !== 'alignment' || a.raw.audio_base64 !== undefined || b.sent !== sent[1].body.inputs.reduce((n, x) => n + Array.from(x.text).length, 0)) fail(`jawab ghalat parha gaya: ${a.by} / ${b.by} / ${b.sent}`);
    // harfon ka waqt: nakli jawab mein har harf 62 ms, tag 0 ms, jumle ke baad 0.42 s; L2 pehle paragraph ki doosri line hai
    const fake = VT.fakeDialogue(sent[1].body.inputs);
    const at = (text) => {
      const i = fake.alignment.characters.join('').indexOf(text);
      return [fake.alignment.character_start_times_seconds[i], fake.alignment.character_end_times_seconds[i + text.length - 1]];
    };
    lines.slice(0, 7).forEach((l, i) => {
      const [s, e] = at(l.text);
      if (!b.segments[i] || Math.abs(b.segments[i].start - s) > 1e-6 || Math.abs(b.segments[i].end - e) > 1e-6) fail(`L${i + 1} ka waqt harfon se nahi mila: ${JSON.stringify(b.segments[i])} (chahiye ${s}-${e})`);
    });
    if (!St.goodTimes(b.segments) || b.segments[1].start - b.segments[0].end < 0.4) fail('lines ka waqt seedha aage nahi barhta / jumle ke baad ka wakfa nahi dikha');

    // khamoshi par kaat: kaat wakfe ke aakhir se 60 ms pehle; khamoshi na ho to hisaab wali jagah (tight); door ki khamoshi nahi
    const sil = [];
    let last = 0;
    for (const s of fake.sounds) {
      if (s.start - last >= 0.07) sil.push({ start: last, end: s.start });
      last = s.end;
    }
    const snap = St.snapCuts(b.segments, sil, fake.total);
    snap.cuts.forEach((c) => {
      if (c.tight || !c.sil || Math.abs(c.cut - (c.sil.end - 0.06)) > 1e-6 || c.cut < c.window[0] || c.cut > c.window[1]) fail(`kaat khamoshi par nahi lagi: ${JSON.stringify(c)}`);
    });
    if (!St.goodTimes(snap.segments) || snap.segments[0].start !== b.segments[0].start) fail('kaat ke baad waqt ghalat');
    const none = St.snapCuts([{ start: 0, end: 2 }, { start: 2.1, end: 4 }], [{ start: 2.6, end: 2.9 }, { start: 5, end: Infinity }], 6);
    if (!none.cuts[0].tight || none.cuts[0].sil || Math.abs(none.cuts[0].cut - 2.05) > 1e-6) fail(`khamoshi na ho to hisaab wali jagah par kaat honi chahiye: ${JSON.stringify(none.cuts[0])}`);
    const nearby = St.snapCuts([{ start: 0, end: 2 }, { start: 2.1, end: 4 }], [{ start: 1.7, end: 1.9 }], 6);
    if (nearby.cuts[0].tight || Math.abs(nearby.cuts[0].cut - 1.84) > 1e-6) fail(`qareeb ki khamoshi (0.3 s ke andar) par kaat honi chahiye: ${JSON.stringify(nearby.cuts[0])}`);
    // andaze wala waqt (harfon ka waqt na mila): door tak dekho aur jumle ka lamba wakfa lo, "،" ka chhota wakfa nahi
    const rough = St.snapCuts([{ start: 0, end: 3 }, { start: 3, end: 6 }], [{ start: 2.85, end: 2.95 }, { start: 3.9, end: 4.35 }], 7, 1.2);
    if (rough.cuts[0].tight || Math.abs(rough.cuts[0].cut - 4.29) > 1e-6) fail(`andaze wale waqt par jumle ka wakfa nahi liya: ${JSON.stringify(rough.cuts[0])}`);

    // API khaali jagah / na dikhne wale jor badal de to bhi line milti hai
    answer = (body) => {
      const f = VT.fakeDialogue(body.inputs);
      const keep = f.alignment.characters.map((c, i) => i).filter((i) => !(f.alignment.characters[i] === ' ' && i % 2));
      const pickAt = (arr) => keep.map((i) => arr[i]);
      return { voice_segments: f.voice_segments, alignment: { characters: pickAt(f.alignment.characters), character_start_times_seconds: pickAt(f.alignment.character_start_times_seconds), character_end_times_seconds: pickAt(f.alignment.character_end_times_seconds) } };
    };
    if ((await ask(true)).by !== 'alignment') fail('khaali jagah badalne par harfon ka waqt nahi mila');

    // waqt na mile: dobara record NAHI (ek hi request), andaza paragraph ke waqt se; woh bhi na ho to take harfon ke hisaab se
    const before = sent.length;
    answer = (body) => ({ ...VT.fakeDialogue(body.inputs), alignment: null });
    const c = await ask(true);
    if (c.by !== 'share' || sent.length !== before + 1 || !St.goodTimes(c.segments) || Math.abs(c.segments[0].start) > 1e-6) fail(`alignment na ho to paragraph ke waqt se andaza: ${c.by}, ${sent.length - before} requests`);
    answer = (body) => {
      const f = VT.fakeDialogue(body.inputs);
      return { voice_segments: f.voice_segments, alignment: { ...f.alignment, character_start_times_seconds: f.alignment.character_start_times_seconds.map((t) => f.total - t) } };
    };
    if ((await ask(true)).by !== 'share') fail('ulte waqt wali alignment par bharosa kar liya');
    answer = () => ({ voice_segments: [], alignment: null });
    const d = await ask(true);
    if (d.by !== 'none' || d.segments.some(Boolean) || sent.length !== before + 3) fail(`koi waqt na ho to segments khaali hon aur dobara request na jaye: ${d.by}`);
    const even = St.evenSplit(10, ['abcd', 'ab', 'abcd']);
    if (!St.goodTimes(even) || even[1].start !== 4 || even[2].start !== 6 || even[2].end !== 10) fail(`harfon ke hisaab se taqseem ghalat: ${JSON.stringify(even)}`);

    // API zer / zabar gira de ya na dikhne wala jor daal de to bhi line milti hai (harf number se banaye: file mein chhupe harf na hon)
    const ZW = String.fromCharCode(0x200c);
    const PESH = String.fromCharCode(0x64f);
    const said = Array.from(`[x] اڑا${ZW} تھا۔ پھر آیا۔`);
    const tl = V.lineTimes({ characters: said, character_start_times_seconds: said.map((_, i) => i / 10), character_end_times_seconds: said.map((_, i) => (i + 1) / 10) }, [`ا${PESH}ڑا تھا۔`, 'پھر آیا۔']);
    const want = [0.4, 1.3, 1.4, 2.2];
    if (!tl || [tl[0].start, tl[0].end, tl[1].start, tl[1].end].some((t, i) => Math.abs(t - want[i]) > 1e-6)) fail(`zer / zabar ya chhupe jor par line ka waqt ghalat: ${JSON.stringify(tl)}`);

    // ffmpeg ki likhai se khamoshiyan: "e-05" wala chhota number, manfi shuru, aur aakhir tak chalti khamoshi
    const NL = String.fromCharCode(10);
    const sd = St.parseSilences(['[silencedetect @ 0x1] silence_start: 2.26757e-05', '[silencedetect @ 0x1] silence_end: 0.412 | silence_duration: 0.411977', '[silencedetect @ 0x1] silence_start: 3.162', '[silencedetect @ 0x1] silence_end: 3.582 | silence_duration: 0.42', '[silencedetect @ 0x1] silence_start: 12.418'].join(NL));
    if (sd.length !== 3 || sd[0].start > 0.0001 || sd[0].end !== 0.412 || sd[1].start !== 3.162 || sd[1].end !== 3.582 || sd[2].start !== 12.418 || sd[2].end !== Infinity) fail(`khamoshiyan ghalat parhi gayin: ${JSON.stringify(sd)}`);
    const neg = St.parseSilences(`silence_start: -0.0230385${NL}silence_end: 0.4 | silence_duration: 0.423`);
    if (neg.length !== 1 || neg[0].start !== 0 || neg[0].end !== 0.4) fail(`manfi shuru wali khamoshi ghalat: ${JSON.stringify(neg)}`);

    // paragraph ke andar wali lines (aakhri ke siwa) "flow" hain: render un ke baad wakfa nahi daalta
    const ids = [{ id: 'L1' }, { id: 'L2' }, { id: 'L3' }, { id: 'L4' }];
    if (JSON.stringify(St.flowIds(ids, [[0, 1, 2], [3]])) !== '["L1","L2"]' || St.flowIds(ids, null).length || St.flowIds(ids, [[0], [1], [2], [3]]).length) fail('flow: paragraph ke andar wali lines ghalat');

    // purana tareeqa, asli test (2026-12-14) ke number: model ke shuru 4.376 / 8.885 / 11.694 aur wahan ke wakfe (take ki lambai farzi)
    const realSeg = [{ start: 0, end: 4.376 }, { start: 4.376, end: 8.885 }, { start: 8.885, end: 11.694 }, { start: 11.694, end: 14.2 }];
    const realSil = [{ start: 4.064, end: 4.603 }, { start: 8.404, end: 8.923 }, { start: 11.197, end: 11.682 }, { start: 13.95, end: Infinity }];
    const lc = St.lineCuts(realSeg, realSil, 14.2);
    // 4.376 wakfe ke andar mehfooz jagah par hai (aakhir se 227 ms pehle) → nahi hilti. 8.885 agli awaaz se sirf 38 ms pehle →
    // 8.863 (60 ms pehle). 11.694 agli line ki awaaz ke 12 ms ANDAR → 11.622: wakfe mein, agli awaaz se 60 ms pehle.
    if (lc.moved !== 2 || lc.segments[1].start !== 4.376 || Math.abs(lc.segments[2].start - 8.863) > 1e-6 || Math.abs(lc.segments[3].start - 11.622) > 1e-6 || Math.abs(lc.max - 0.072) > 1e-6 || !St.goodTimes(lc.segments) || realSeg[3].start !== 11.694) fail(`der se lagi kaat wakfe mein nahi gayi: ${JSON.stringify(lc)}`);
    // wakfa 50 ms se zyada pehle khatam hua ho (100 ms wala bhi: woh line ke andar ka wakfa ho sakta hai), kaat ke BAAD shuru ho
    // (agli line ke andar), ya lafz ke andar ka chhota band ho → kaat wahi rehti hai jahan model ne di
    for (const [why, sil2] of [['door ka wakfa', [{ start: 10.9, end: 11.3 }]], ['100 ms pehle khatam hua wakfa', [{ start: 11.2, end: 11.594 }]], ['baad ka wakfa', [{ start: 11.8, end: 12.4 }]], ['lafz ke andar ka band', [{ start: 11.56, end: 11.65 }]], ['koi wakfa nahi', []]]) {
      const same = St.lineCuts(realSeg, sil2, 14.2);
      if (same.moved !== 0 || JSON.stringify(same.segments) !== JSON.stringify(realSeg)) fail(`${why}: kaat model ke diye waqt par rehni chahiye: ${JSON.stringify(same.segments)}`);
    }
    // 40 ms der se lagi kaat wapas aati hai (hadd 50 ms); aur line 0.2 s se chhoti na ho jaye to hi
    const late = St.lineCuts(realSeg, [{ start: 11.2, end: 11.654 }], 14.2);
    if (late.moved !== 1 || Math.abs(late.segments[3].start - 11.594) > 1e-6 || Math.abs(late.max - 0.1) > 1e-6) fail(`40 ms der se lagi kaat wapas nahi aayi: ${JSON.stringify(late)}`);
    const tiny = St.lineCuts([{ start: 0, end: 1 }, { start: 1, end: 1.25 }, { start: 1.25, end: 3 }], [{ start: 0.9, end: 1.24 }], 3);
    if (tiny.moved !== 0 || tiny.segments[2].start !== 1.25) fail(`kaat ne pichhli line ko 0.2 s se chhota kar diya: ${JSON.stringify(tiny)}`);
    // line ke aakhir mein lambi bandish (10.00–10.17) + harf ka chhota sa chhootna (10.17–10.21): yeh awaaz pichhli line ki hai,
    // kaat bandish mein nahi jati — chahe 90 ms baad ho (hadd se bahar) ya 30–40 ms baad (awaaz foran phir khamosh ho gayi)
    const stop = (at, sil2) => St.lineCuts([{ start: 0, end: at }, { start: at, end: 14 }], sil2, 14);
    for (const [at, sil2] of [[10.26, [{ start: 10.0, end: 10.17 }, { start: 10.21, end: 10.33 }]], [10.2, [{ start: 10.0, end: 10.17 }, { start: 10.21, end: 10.33 }]], [10.21, [{ start: 10.0, end: 10.17 }, { start: 10.19, end: 10.33 }]]]) {
      const kept = stop(at, sil2);
      if (kept.moved !== 0 || kept.segments[1].start !== at) fail(`aakhri harf ka chhootna agli line mein chala gaya (kaat ${at} → ${kept.segments[1].start})`);
    }
    // wohi kaat, magar awaaz aage chalti rahe (koi aur khamoshi paas nahi) → yeh agli line ka shuru hai: kaat wakfe mein
    const onset = stop(10.2, [{ start: 10.0, end: 10.17 }]);
    if (onset.moved !== 1 || Math.abs(onset.segments[1].start - 10.11) > 1e-6) fail(`agli line ke shuru mein lagi kaat wakfe mein nahi gayi: ${JSON.stringify(onset)}`);

    // NaN / ghayab / ulta waqt: goodTimes inkaar karta hai aur splitTake ffmpeg ko chhue baghair false deta hai (pehle "-ss NaN" jata tha)
    const F = require('../worker/lib/ffmpeg');
    const keepF = { probe: F.probe, run: F.run };
    const ran = [];
    const logged = [];
    const two = [{ id: 'L1' }, { id: 'L2' }];
    try {
      F.probe = async () => ({ dur: 14.2 });
      F.run = async (args) => (ran.push(args.join(' ')), '');
      for (const bad of [[{ start: 0, end: 2 }, { start: NaN, end: 4 }], [{ start: 0, end: NaN }, { start: 2, end: 4 }], [{ start: 0, end: 2 }, { start: '2', end: '4' }], [{ start: 0, end: 2 }, null], [{ start: 0, end: 2 }, { start: 1.9, end: 2.05 }], [{ start: 3, end: 5 }, { start: 2, end: 4 }]]) {
        if (St.goodTimes(bad) || (await St.splitTake('t.mp3', two, bad, '.')) !== false || ran.length) fail(`kharab waqt par take kaati gayi: ${JSON.stringify(bad)} → ${ran.join(' | ')}`);
      }
      if ((await St.splitTake('t.mp3', two, [{ start: 0, end: 2 }, { start: 2, end: 4 }], '.')) !== true || ran.length !== 2 || !/-ss 0\.000 -to 2\.000 .*L1\.mp3$/.test(ran[0]) || !/-ss 2\.000 -to 14\.200 .*L2\.mp3$/.test(ran[1])) fail(`theek waqt par take nahi kati: ${ran.join(' | ')}`);

      // purana tareeqa, poora rasta nakli naap ke saath: kaat hilti hai; naap na ho / kuch na mile → wahi segments, aur log batata hai kaun si baat thi
      console.log = (...a) => logged.push(a.join(' '));
      const via = (scan) => St.lineModeCuts('t.mp3', ids, realSeg, '.', scan);
      const fixed = await via(async () => ({ ok: true, list: realSil, why: '' }));
      if (fixed === realSeg || Math.abs(fixed[2].start - 8.863) > 1e-6 || Math.abs(fixed[3].start - 11.622) > 1e-6 || !logged.some((s) => /3 mein se 2 kaat .* 72 ms/.test(s))) fail(`lineModeCuts ne kaat nahi hilayi / log nahi likha: ${JSON.stringify(fixed)} ${logged.join(' | ')}`);
      if ((await via(async () => ({ ok: true, list: [], why: '' }))) !== realSeg || !logged.some((s) => /koi khamoshi nahi mili/.test(s))) fail('naap hua aur kuch na mila: kaat pehle jaisi + log mein yehi baat');
      if ((await via(async () => ({ ok: false, list: [], why: 'ffmpeg ghalti ke saath band hua (1)' }))) !== realSeg || !logged.some((s) => /naap nahi hua \(ffmpeg ghalti/.test(s))) fail('naap nakaam: kaat pehle jaisi + log mein wajah');
      if ((await via(async () => Promise.reject(new Error('boom')))) !== realSeg) fail('naap toot jaye to kaat pehle jaisi rehni chahiye');
      // asli naap, file ke baghair (laptop par ffmpeg bhi nahi): naap "nahi hua" — adhoora / nakaam naap poora nahi gina jata
      const noScan = await St.scanSilences('nahi-hai.mp3', '.');
      if (noScan.ok !== false || noScan.list.length || !noScan.why || (await St.silences('nahi-hai.mp3', '.')).length) fail(`nakaam naap ko poora maan liya: ${JSON.stringify(noScan)}`);
      if ((await St.lineModeCuts('nahi-hai.mp3', ids, realSeg, '.')) !== realSeg) fail('khamoshi ka naap na ho to kaat pehle jaisi rehni chahiye');
      const holes = [realSeg[0], null];
      if ((await St.lineModeCuts('nahi-hai.mp3', two, holes, '.')) !== holes) fail('adhoore waqt ko lineModeCuts nahi chherta');

      // paragraph tareeqa (band, magar code rakha hai): paraCuts kabhi dobara record nahi karwata —
      // (i) do harf ki line ko bhi andaze mein 0.25 s milta hai; (ii) 0.2 s ki line ginti ki ghalti se radd nahi hoti
      const texts = ['ا'.repeat(100), 'جی', 'ا'.repeat(100)];
      const even3 = St.evenSplit(10, texts);
      if (!St.goodTimes(even3) || Math.abs(even3[1].end - even3[1].start - 0.25) > 1e-9 || Math.abs(even3[2].end - 10) > 1e-9 || Math.abs(even3[0].end - 4.875) > 1e-9) fail(`chhoti line ko andaze mein 0.25 s nahi mila: ${JSON.stringify(even3)}`);
      const three = texts.map((text_ur, i) => ({ id: `L${i + 1}`, text_ur }));
      F.probe = async () => ({ dur: 10 });
      const roughCut = await St.paraCuts('t.mp3', three, { segments: [null, null, null], by: 'none' }, '.', async () => ({ ok: false, list: [], why: 'test' }));
      if (!roughCut || roughCut.by !== 'even' || !St.goodTimes(roughCut.segments)) fail(`chhoti line wali take par paraCuts ne haar maan li (dobara record hota): ${JSON.stringify(roughCut)}`);
      // doosri line 0.35 s ki hai; us ka shuru wakfe ke aakhir (10.28) par jata hai to 0.12 s bachta → aakhir aage kiya jata hai
      const fpSeg = [{ start: 0, end: 10.0 }, { start: 10.05, end: 10.4 }, { start: 12, end: 15 }];
      const fp = St.snapCuts(fpSeg, [{ start: 10.1, end: 10.34 }], 15);
      if (Math.abs(fp.segments[1].start - 10.28) > 1e-6 || !St.goodTimes(fp.segments)) fail(`10.28 par kaat ke baad 0.2 s ki line radd ho gayi: ${JSON.stringify(fp.segments)}`);
      F.probe = async () => ({ dur: 15 });
      const exact = await St.paraCuts('t.mp3', three, { segments: fpSeg, by: 'alignment' }, '.', async () => ({ ok: true, list: [{ start: 10.1, end: 10.34 }], why: '' }));
      if (!exact || exact.by !== 'alignment' || !St.goodTimes(exact.segments)) fail(`paraCuts ne theek waqt wali take radd kar di (dobara record hota): ${JSON.stringify(exact)}`);
      F.probe = async () => ({ dur: 0.5 }); // take hi 0.5 s ki: teen lines ko 0.2 s bhi nahi milta → yahan null theek hai
      if ((await St.paraCuts('t.mp3', three, { segments: [null, null, null], by: 'none' }, '.', async () => ({ ok: true, list: [], why: '' }))) !== null) fail('0.5 s ki take ko teen lines mein baant diya');
    } finally {
      console.log = () => {};
      Object.assign(F, keepF);
    }

    // awaaz tabhi dobara banti hai jab lafz, awaaz, model ya yeh setting badle (khaali script: koi file nahi banti)
    const { makeVoice } = St;
    const settings = (paragraphs) => ({ voice: { voice_id: 'v1', voice_name: 'x', model: 'eleven_v4', ...(paragraphs ? { paragraphs: true } : {}) } });
    const video = (audio) => ({ id: 'check-voice', script: { lines: [] }, audio });
    const first = { voice_id: 'v1', model: 'eleven_v4', lines: [] };
    const on = await makeVoice(video(first), settings(true));
    if ((await makeVoice(video(first), settings(false))) !== first || on === first || on.paragraphs !== true) fail('setting badalne par awaaz dobara banni chahiye, na badle to nahi');
    const off = await makeVoice(video(on), settings(false));
    if ((await makeVoice(video(on), settings(true))) !== on || off === on || 'paragraphs' in off) fail('paragraph setting band karne par awaaz purane tareeqe se dobara banni chahiye');
    // tareeqa band hi rehna hai: sirf asli true ise chalata hai — settings mein "false" / "0" / "true" / 1 aa jaye to bhi band
    for (const junk of ['false', '0', 'true', 1, 'on', {}, []]) {
      const s = settings(false);
      s.voice.paragraphs = junk;
      if ((await makeVoice(video(first), s)) !== first) fail(`settings.voice.paragraphs = ${JSON.stringify(junk)} ne paragraph tareeqa chala diya`);
      if (V.dialogueBody({ voiceId: 'v1', lines: lines.slice(0, 2), model: 'eleven_v4', paragraphs: junk }).paras !== null) fail(`dialogueBody ne paragraphs = ${JSON.stringify(junk)} ko true maan liya`);
      const oldJunk = { ...first, paragraphs: junk }; // record mein bhi sirf asli true = paragraph wali awaaz
      if ((await makeVoice(video(oldJunk), settings(false))) !== oldJunk) fail(`purane record ka paragraphs = ${JSON.stringify(junk)} asli true maan liya gaya`);
    }
    answer = (body) => VT.fakeDialogue(body.inputs);
    const strict = await V.ttsLines({ voiceId: 'v1', lines: lines.slice(0, 7), model: 'eleven_v4', strict: true, paragraphs: 'true', tries: 1, live: true });
    if (strict.by !== 'segments' || strict.inputs !== 7 || strict.paras) fail(`ttsLines ne paragraphs = "true" (lafz) par paragraph bheje: ${strict.inputs} inputs`);
  } finally {
    console.log = quiet;
    global.fetch = real;
  }

  // 4) voicetest ka kharcha: jo bheja jata hai (tags samet) — badle to yahan pata chale
  const P = VT.plan('eleven_v4');
  if (P.total !== 503 || P.total > VT.LIMIT || P.A.inputs.length !== 4 || P.B.inputs.length !== 2 || JSON.stringify(P.B.paras) !== '[[0,1],[2,3]]') fail(`voicetest ka kharcha badal gaya: ${P.A.chars} + ${P.B.chars} = ${P.total} (hadd ${VT.LIMIT}), paragraphs ${JSON.stringify(P.B.paras)}`);
  if (VT.LINES.some((l) => hasLatin(l.text_ur) || hasDigits(l.text_ur))) fail('voicetest ke jumlon mein hindsa ya English harf');

  // 5) voicetest ka input "from": sirf khaali / dry / again. Koi aur lafz (jaise make ka "render") kharch se pehle rukta hai;
  //    aur test ho chuka ho to khaali "from" sirf nateeja batata hai — koi request nahi jati
  const { db } = require('../worker/lib/db');
  const keep = { from: process.env.DX_FROM, mark: await db.get('voicetest'), fetch: global.fetch, log: console.log };
  const heard = [];
  let requests = 0;
  try {
    global.fetch = async () => {
      requests++;
      throw new Error('voicetest ne request bheji');
    };
    console.log = (...a) => heard.push(a.join(' '));
    const tryIt = (from) => {
      process.env.DX_FROM = from;
      return VT.voiceTest().then((out) => ({ out }), (err) => ({ err }));
    };
    await db.del('voicetest');
    for (const from of ['render', 'voice', 'true', 'dry-run', 'again!']) {
      const r = await tryIt(from);
      if (!r.err || r.err.status !== 400 || !r.err.message.includes(`"${from}"`) || requests) fail(`voicetest from="${from}" par nahi ruka: ${r.err ? r.err.message : JSON.stringify(r.out)}`);
    }
    await db.set('voicetest', { v: VT.TEST_V, at: '2026-12-14T10:00:00.000Z', state: 'done', planned: 503, by: 'alignment', files: { 'lines-video': '/gh/1.x/previews/test-lines-video.mp3' } });
    const done = await tryIt('');
    if (!done.out || done.out.already !== true || done.out.spent !== 0 || requests || !heard.some((s) => /dono same lag rahi/.test(s)) || !heard.some((s) => /test-lines-video\.mp3/.test(s))) fail(`ho chuke test par khaali "from" ne nateeja nahi bataya: ${done.err ? done.err.message : JSON.stringify(done.out)}`);
    await db.set('voicetest', { v: VT.TEST_V, at: '2026-12-14T10:00:00.000Z', state: 'failed', planned: 503 });
    const half = await tryIt(' ');
    if (!half.err || half.err.status !== 409 || requests) fail(`adhoore test par khaali "from" ko rukna chahiye (409): ${half.err ? half.err.message : JSON.stringify(half.out)}`);
  } finally {
    console.log = keep.log;
    global.fetch = keep.fetch;
    if (keep.from === undefined) delete process.env.DX_FROM;
    else process.env.DX_FROM = keep.from;
    if (keep.mark) await db.set('voicetest', keep.mark);
    else await db.del('voicetest');
  }
  console.log(`voice: paragraph tareeqa (band; sirf asli true se chalta hai) — body, harfon se waqt, khamoshi par kaat, bina dobara record ke andaza; purane tareeqe ki der se lagi kaat; voicetest ${P.A.chars} + ${P.B.chars} = ${P.total} characters, "from" sirf khaali / dry / again`);
}

/**
 * Paid awaaz kabhi zaya na ho (pre-flight jaanch 2026-12-14, voice-run/R3): takes ke paise lagne ke baad ek upload
 * (ya agli take) toot jaye to jo lines rakhi ja chuki hain woh record par jati hain (audio.partial) aur agli dafa sirf
 * baqi lines record hoti hain. ElevenLabs (mock.tts) aur storage (files.putFile) dono nakli: koi file nahi likhi jati.
 */
async function voiceKeep() {
  const fail = (m) => {
    throw new Error(`voice keep: ${m}`);
  };
  const mock = require('../worker/lib/mock');
  const Fi = require('../worker/lib/files');
  const St = require('../worker/steps/voice');
  const V = require('../worker/lib/voice');
  const G = require('../worker/lib/guards');
  const S = require('../worker/lib/state');
  const Sys = require('../worker/lib/system');
  const run = require('../worker/run');
  const { UserError } = require('../worker/lib/core');
  const Ff = require('../worker/lib/ffmpeg');
  const was = { tts: mock.tts, put: Fi.putFile, find: Fi.findFile, read: Fi.readBytes, upload: { ...St.UPLOAD, pause: [...St.UPLOAD.pause] }, save: { pause: [...St.SAVE.pause] }, log: console.log, usage: Sys.voiceUsage, stopped: Sys.jobStopped, t0: process.env.DX_T0, lines: V.ttsLines, ff: { available: Ff.available, probe: Ff.probe, run: Ff.run, FFMPEG: Ff.FFMPEG } };
  const said = []; // ElevenLabs ko gayi har request ka text (har request = paise)
  let onSay = null; // n-vi request par: ghalti, ya record mitana
  let ttsModel = ''; // ElevenLabs ne kis model se banaya (khali = mock ka apna)
  mock.tts = async (text) => {
    said.push(text);
    if (onSay) await onSay(said.length);
    const r = await was.tts(text);
    return ttsModel ? { ...r, model: ttsModel } : r;
  };
  const puts = []; // har upload ki koshish (rasta)
  const jsons = new Map(); // storage mein rakhi awaaz ki fehrist (partial.json): rasta → bytes
  let refuse = () => null; // (rasta, koshish number) → Error = yeh koshish nakaam
  let hang = () => false; // (rasta) → true = GitHub connection le leta hai aur jawab kabhi nahi deta
  Fi.putFile = async (name, data) => {
    const n = puts.filter((p) => p === name).length + 1;
    puts.push(name);
    if (hang(name)) await new Promise(() => {});
    const e = refuse(name, n);
    if (e) throw e;
    if (name.endsWith('.json')) jsons.set(name, Buffer.from(data));
    return `/files/check-keep/${name}?v=${n}`;
  };
  Fi.findFile = async (name) => (jsons.has(name) ? `/files/check-keep/${name}` : '');
  Fi.readBytes = async (url) => {
    const name = String(url).replace('/files/check-keep/', '');
    return jsons.has(name) ? jsons.get(name) : was.read(url);
  };
  Object.assign(St.UPLOAD, { pause: [1, 1], budget: 60e3 });
  St.SAVE.pause = [1, 1, 1, 1];
  const logs = [];
  console.log = (...a) => logs.push(a.join(' '));
  const made = [];
  const reset = () => {
    said.length = 0;
    puts.length = 0;
    logs.length = 0;
  };
  try {
    const lines = ['ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ'].map((w, i) => ({ id: `L${i + 1}`, section: 'body1', mood: 'calm', text_ur: `یہ لائن نمبر ${w} ہے۔` }));
    const said6 = (ids) => ids.map((id) => lines.find((l) => l.id === id).text_ur).join(' | ');
    const ids = (a) => a.lines.map((x) => x.id).join(',');
    const settings = { voice: { voice_id: 'v1', voice_name: 'x', model: 'eleven_v4' } };
    const video = (audio) => ({ id: 'check-keep', script: { lines }, audio });
    const plenty = async () => ({ used: 0, limit: 1e6, at: new Date().toISOString() });
    const saved = [];
    const keepRec = async (a) => {
      saved.push(JSON.parse(JSON.stringify(a)));
    };
    const failOf = (p) => p.then(() => null, (e) => e);

    // 1) ek upload ek dafa nakaam, phir chal gaya: koi line dobara record nahi, record poora, kuch adhoora nahi likha —
    //    poori awaaz wapas jane se pehle ek dafa record par (partial ke baghair; run.js ki likhai toote to bhi bachi rahe)
    refuse = (name, n) => (name.endsWith('/L3.mp3') && n === 1 ? new Error('GitHub upload: 502 Bad Gateway') : null);
    const full = await St.makeVoice(video(null), settings, null, keepRec);
    if (said.length !== 6 || puts.length !== 7 || ids(full) !== 'L1,L2,L3,L4,L5,L6' || full.lines.some((a) => !a.url) || !full.lines[2].url.endsWith('/L3.mp3?v=2') || 'partial' in full || !logs.some((s) => /L3 ki file 1\. koshish mein nahi rakhi gayi/.test(s))) fail(`ek dafa nakaam upload: ${said.length} requests, ${puts.length} uploads, ${ids(full)}`);
    // har take ke foran baad us ki lines storage mein aur record par (adhoori awaaz): run beech mein kate (GitHub ki 150
    // minute wali had, cancel) to zyada se zyada ek take zaya (money review 2026-12-15, finding 2; pehle sirf aakhir mein)
    if (saved.length !== 6 || saved.slice(0, 5).some((a, i) => a.partial !== true || a.lines.length !== i + 1) || 'partial' in saved[5] || JSON.stringify(saved[5]) !== JSON.stringify(full)) fail(`har take ke baad adhoori awaaz record par nahi gayi, ya poori awaaz aakhir mein nahi likhi gayi: ${saved.map((a) => `${a.partial ? 'adhoori' : 'poori'} ${a.lines.length}`).join(', ')}`);
    if (full.want_model !== 'eleven_v4' || !(full.sent > 0) || !full.made_at) fail(`awaaz par maanga hua model / bheje characters nahi likhe gaye: ${JSON.stringify({ want_model: full.want_model, sent: full.sent })}`);

    // 2) poori bani hui awaaz (kuch nahi badla): wahi record wapas, koi request nahi, koi upload nahi, koi likhai nahi, hisaab 0
    reset();
    saved.length = 0;
    refuse = () => null;
    if ((await St.makeVoice(video(full), settings, null, keepRec)) !== full || said.length || puts.length || saved.length || (await G.needVoiceBudget(video(full), settings, plenty)).need !== 0) fail('poori bani hui awaaz dobara record / upload hui');
    // poori (partial nahi) awaaz ki ek line badli: pehle jaisa poori awaaz dobara — line dar line sirf adhoore record par
    // (purani Blob wali videos ki lines, jin ka store band hai, nayi awaaz mein na mil jayen)
    const edited = { ...video(full), script: { lines: lines.map((l, i) => (i === 2 ? { ...l, text_ur: `${l.text_ur} نیا` } : l)) } };
    const editedNeed = (await G.needVoiceBudget(edited, settings, plenty)).need;
    reset();
    const redone = await St.makeVoice(edited, settings, null, keepRec);
    if (V.reusableLines(edited, settings).size || editedNeed !== G.scriptChars(edited.script.lines) || said.length !== 6 || puts.length !== 6 || redone.lines.length !== 6 || 'partial' in redone || saved.length !== 6 || 'partial' in saved[5]) fail(`poori awaaz ki ek line badalne par baqi lines purani rakh li gayin: ${said.length} requests, hisaab ${editedNeed}`);

    // 3) ek file (L2) har koshish par nakaam: teen koshishen, phir AGLI TAKE NAHI (doosri jaanch 2026-12-15, F1: pehle
    //    takes chalti rehtin — har agli take ke paise, jab ke us ki file bhi shayad na rakhi ja sakti); jo rakha gaya (L1)
    //    record par (partial), aur ghalti saaf wajah ke saath
    reset();
    saved.length = 0;
    refuse = (name) => (/\/L[25]\.mp3$/.test(name) ? new Error('GitHub upload: connection ka masla (ECONNRESET)') : null);
    const e3 = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    const held3 = saved.at(-1);
    if (!e3 || !/^Awaaz beech mein rok di gayi: L2 ki file storage mein nahi rakhi ja saki \(L2: GitHub upload: connection ka masla/.test(e3.message) || !/sirf baqi 5 lines ke characters/.test(e3.message) || said.length !== 2 || !logs.some((s) => /L2 ki file storage mein nahi rakhi ja saki .* agli take shuru nahi ki/.test(s))) fail(`upload har dafa nakaam: takes nahi ruki / wajah nahi: ${said.length} requests, ${e3 && e3.message}`);
    if (puts.filter((p) => p.endsWith('/L2.mp3')).length !== 3 || !held3 || held3.partial !== true || ids(held3) !== 'L1' || held3.lines.some((a) => !a.url) || held3.voice_id !== 'v1') fail(`adhoora record ghalat: ${JSON.stringify(held3)} (L2 ki koshishen ${puts.filter((p) => p.endsWith('/L2.mp3')).length})`);
    // beech ki lines (L2, L5) ke baghair adhoora record (pehle aisa record upload ki nakami se banta tha; ab woh takes rok
    // deti hai, is liye yahan haath se) — agli dafa: "poori awaaz" nahi, hisaab sirf L2 + L5 ka, aur ElevenLabs ko sirf yahi do
    const part = { ...full, partial: true, lines: full.lines.filter((a) => a.id !== 'L2' && a.id !== 'L5') };
    if (V.audioReusable(video(part), settings) || (await G.needVoiceBudget(video(part), settings, plenty)).need !== G.scriptChars([lines[1], lines[4]])) fail('adhoore record par hisaab ne baqi lines se zyada (ya kam) characters maange');
    reset();
    refuse = () => null;
    const whole = await St.makeVoice(video(part), settings, null, keepRec);
    if (said6(['L2', 'L5']) !== said.join(' | ') || [...puts].sort().join(',') !== 'videos/check-keep/audio/L2.mp3,videos/check-keep/audio/L5.mp3') fail(`agli dafa rakhi hui lines bhi dobara record / upload huin: ${said.length} requests, ${puts.join(',')}`);
    if (ids(whole) !== 'L1,L2,L3,L4,L5,L6' || 'partial' in whole || whole.chars !== full.chars || part.lines.some((a) => whole.lines.find((x) => x.id === a.id).url !== a.url)) fail(`agli dafa ki poori awaaz ghalat: ${JSON.stringify(whole)}`);

    // 4) token / ijazat ki ghalti (UserError, 403 foran): dobara koshish nahi (har dafa wahi jawab), agli take nahi (F1:
    //    403 upload ka waqt kabhi khatam nahi karta, pehle baqi saari takes ke paise lagte), pehle ki lines rakhi jati hain
    reset();
    saved.length = 0;
    refuse = (name) => (name.endsWith('/L4.mp3') ? new UserError('GitHub token ko likhne ki ijazat nahi.', 403) : null);
    const e4 = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    if (!e4 || said.length !== 4 || puts.filter((p) => p.endsWith('/L4.mp3')).length !== 1 || ids(saved.at(-1) || { lines: [] }) !== 'L1,L2,L3' || !/^Awaaz beech mein rok di gayi: L4 ki file storage mein nahi rakhi ja saki \(L4: GitHub token ko likhne ki ijazat nahi\.\)/.test(e4.message)) fail(`ijazat ki ghalti: ${said.length} requests, ${puts.length} uploads, rakhi ${ids(saved.at(-1) || { lines: [] })}, ${e4 && e4.message}`);

    // 5) chauthi take par ElevenLabs ruk gaya (credits): pehli teen lines record par, ghalti wohi (402); agli dafa sirf L4–L6
    reset();
    saved.length = 0;
    refuse = () => null;
    let atFour = null; // chauthi request ke waqt record par kya tha
    onSay = (n) => {
      if (n !== 4) return;
      atFour = saved.length ? ids(saved.at(-1)) : '';
      throw new UserError('ElevenLabs ke credits khatam (quota_exceeded). Plan upgrade karein.', 402);
    };
    const e5 = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    onSay = null;
    if (!e5 || e5.status !== 402 || said.length !== 4 || ids(saved.at(-1) || { lines: [] }) !== 'L1,L2,L3' || puts.length !== 3) fail(`beech mein ruki awaaz: ${e5 && e5.message}, requests ${said.length}, rakhi ${saved.length && ids(saved.at(-1))}`);
    // chauthi take ke shuru hone se pehle pehli teen record par thin (run wahin kat jata to bhi teen bachi rehtin)
    if (atFour !== 'L1,L2,L3') fail(`chauthi take se pehle record par "${atFour}" tha (chahiye L1,L2,L3): run beech mein kate to paid takes gum`);
    reset();
    const after5 = await St.makeVoice(video(saved.at(-1)), settings, null, keepRec);
    if (said.join(' | ') !== said6(['L4', 'L5', 'L6']) || ids(after5) !== 'L1,L2,L3,L4,L5,L6') fail(`credits ke baad pehli teen lines dobara record huin: ${said.length} requests`);

    // 6) record likhne mein jhatke (database band): har take ke baad ki likhai ek koshish, aakhri likhai SAVE ki koshishon
    //    tak (Upstash minute bhar band rahe to bhi), aur nakami par wahi fehrist storage mein (partial.json) — money review,
    //    finding 6: pehle do koshishen 5 s ke farq se, phir record par kuch nahi
    reset();
    saved.length = 0;
    let tries = 0;
    refuse = (name) => (name.endsWith('/L6.mp3') ? new Error('GitHub upload: 503') : null);
    await failOf(
      St.makeVoice(video(null), settings, null, async (a) => {
        if (++tries <= 6) throw new Error('Database: connection ka masla');
        await keepRec(a);
      }),
    );
    if (tries !== 7 || saved.length !== 1 || ids(saved[0]) !== 'L1,L2,L3,L4,L5' || saved[0].partial !== true || !puts.some((p) => p.endsWith('/audio/partial.json'))) fail(`database ke jhatkon ke baad adhoori awaaz record par nahi bachi (${tries} koshishen, ${saved.length} likhai)`);
    // database poore run mein band: record par kuch nahi, magar fehrist storage mein — agli dafa sirf L6 (baqi pehle se)
    reset();
    saved.length = 0;
    jsons.clear();
    const e6a = await failOf(
      St.makeVoice(video(null), settings, null, async () => {
        throw new Error('Database: band');
      }),
    );
    const listed = jsons.has('videos/check-keep/audio/partial.json') ? JSON.parse(jsons.get('videos/check-keep/audio/partial.json').toString('utf8')) : null;
    if (!e6a || !listed || listed.partial !== true || ids(listed) !== 'L1,L2,L3,L4,L5' || listed.want_model !== 'eleven_v4' || !logs.some((s) => /awaaz ki fehrist \(5 lines\) storage mein rakhi gayi/.test(s))) fail(`database band: awaaz ki fehrist storage mein nahi rakhi gayi (${listed ? ids(listed) : 'koi nahi'})`);
    reset();
    refuse = () => null;
    const back = await St.makeVoice(video(null), settings, null, keepRec);
    if (said.join(' | ') !== said6(['L6']) || ids(back) !== 'L1,L2,L3,L4,L5,L6' || 'partial' in back || ids(saved.at(-1)) !== 'L1,L2,L3,L4,L5,L6' || !logs.some((s) => /storage wali fehrist/.test(s))) fail(`storage wali fehrist ke baad bhi lines dobara record huin: ${said.length} requests`);
    // fehrist record se purani ho (record par baad mein zyada likha gaya) to record hi chalta hai
    reset();
    const older = await St.makeVoice(video({ ...part, made_at: new Date(Date.now() + 60e3).toISOString() }), settings, null, keepRec);
    if (said.join(' | ') !== said6(['L2', 'L5']) || ids(older) !== 'L1,L2,L3,L4,L5,L6') fail(`purani storage wali fehrist ne naye record ki jagah le li: ${said.length} requests`);
    jsons.clear();
    // upload ka waqt (budget) pehle hi khatam: nayi take shuru hi nahi hoti (us ki file rakhi na ja sakti) — koi paisa nahi
    reset();
    saved.length = 0;
    St.UPLOAD.budget = -1;
    const e6 = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    St.UPLOAD.budget = 60e3;
    if (!e6 || said.length || puts.length || saved.length || !/upload ka waqt/.test(e6.message)) fail(`upload ka waqt khatam hone par bhi takes bani: ${said.length} requests, ${puts.length} uploads (${e6 && e6.message})`);
    // GitHub ka upload latak jaye (connection le leta hai, jawab kabhi nahi deta). ghstore ek waqt mein ek file bhejta hai,
    // to baqi koshishen latki hui ke peeche qataar mein khari rehti hain — har ek waqt ki jaanch se pehle hi guzar chuki.
    // Waqt khatam hote hi un sab ka intezar khatam: jo rakha gaya (L1, L2) woh record par, aur agli take shuru nahi hoti
    // (L3 ki file hi na rakhi ja saki to L4–L6 ke paise zaya hote).
    reset();
    saved.length = 0;
    St.UPLOAD.budget = 300;
    hang = (name) => !/\/L[12]\.mp3$/.test(name);
    let late;
    const t6 = Date.now();
    const e6b = await Promise.race([failOf(St.makeVoice(video(null), settings, null, keepRec)), new Promise((ok) => (late = setTimeout(() => ok('latka'), 10e3)))]);
    clearTimeout(late);
    hang = () => false;
    St.UPLOAD.budget = 60e3;
    if (e6b === 'latka' || !e6b || !/upload ka waqt/.test(e6b.message) || Date.now() - t6 > 5e3) fail(`latke hue upload ke peeche khari koshishen waqt khatam hone par bhi intezar karti rahin (${e6b === 'latka' ? '10 s baad bhi' : e6b && e6b.message})`);
    if (said.length !== 3 || new Set(puts).size !== puts.length || !puts.some((p) => p.endsWith('/L3.mp3')) || saved.at(-1)?.partial !== true || ids(saved.at(-1)) !== 'L1,L2') fail(`latke upload ke baad: ${said.length} requests, ${puts.length} koshishen (${puts.join(',')}), rakhi ${saved.length && ids(saved.at(-1))}`);
    // job ki had (DX_T0 + 140 min, run.yml): had se TAKE_ROOM pehle nayi take nahi — do takes ke baad had paas aa gayi
    reset();
    saved.length = 0;
    onSay = (n) => {
      if (n === 2) process.env.DX_T0 = String(Math.floor((Date.now() + St.TAKE_ROOM - 30e3) / 1000) - 140 * 60); // had 5.5 min baad
    };
    const e6c = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    onSay = null;
    delete process.env.DX_T0;
    if (!e6c || !/job ka waqt khatam hone wala hai/.test(e6c.message) || said.length !== 2 || ids(saved.at(-1) || { lines: [] }) !== 'L1,L2' || saved.at(-1).partial !== true) fail(`job ki had ke paas bhi nayi takes bani: ${said.length} requests (${e6c && e6c.message})`);

    // 6b) chuna hua model (v4) pehli take par na chala, awaaz v3 se bani (ElevenLabs 500/503) aur run ruk gaya: adhoora record
    //     agli dafa kaam aata hai (want_model) — pehle audio.model (v3) ≠ chuna hua (v4) = poori script dobara (finding 1).
    //     MOCK mein model ki jaanch nahi hoti thi, is liye asli (MOCK ke baghair) usool alag process mein.
    reset();
    saved.length = 0;
    ttsModel = 'eleven_v3';
    onSay = (n) => {
      if (n === 4) throw new UserError('ElevenLabs ke credits khatam (quota_exceeded).', 402);
    };
    await failOf(St.makeVoice(video(null), settings, null, keepRec));
    onSay = null;
    const v3part = saved.at(-1);
    if (!v3part || v3part.model !== 'eleven_v3' || v3part.want_model !== 'eleven_v4' || ids(v3part) !== 'L1,L2,L3' || G.voiceNeed(video(v3part), settings) !== G.scriptChars(lines.slice(3))) fail(`v3 se bani adhoori awaaz: ${JSON.stringify(v3part && { model: v3part.model, want_model: v3part.want_model })}, hisaab ${v3part && G.voiceNeed(video(v3part), settings)}`);
    reset();
    const v3whole = await St.makeVoice(video(v3part), settings, null, keepRec);
    ttsModel = '';
    if (said.join(' | ') !== said6(['L4', 'L5', 'L6']) || v3whole.model !== 'eleven_v3' || ids(v3whole) !== 'L1,L2,L3,L4,L5,L6') fail(`v3 wali adhoori awaaz ke baad: ${said.length} requests, model ${v3whole.model}`);
    const real = spawnSync(
      process.execPath,
      [
        '-e',
        `const V = require(${JSON.stringify(path.join(ROOT, 'worker', 'lib', 'voice.js'))});
const lines = [{ id: 'L1', text_ur: 'a' }, { id: 'L2', text_ur: 'b' }, { id: 'L3', text_ur: 'c' }];
const v = (o) => ({ id: 'x', script: { lines }, audio: { voice_id: 'v1', lines: [{ id: 'L1', url: '/f/L1.mp3', text: 'a' }, { id: 'L2', url: '/f/L2.mp3', text: 'b' }], ...o } });
const s = { voice: { voice_id: 'v1', model: 'eleven_v4' } };
console.log(JSON.stringify([
  V.reusableLines(v({ partial: true, model: 'eleven_v3', want_model: 'eleven_v4' }), s).size,
  V.reusableLines(v({ partial: true, model: 'eleven_v4', want_model: 'eleven_v4' }), s).size,
  V.reusableLines(v({ partial: true, model: 'eleven_v3' }), s).size,
  V.reusableLines(v({ partial: true, model: 'eleven_v4', want_model: 'eleven_v3' }), s).size,
  V.audioReusable(v({ model: 'eleven_v3' }), s),
]));`,
      ],
      { encoding: 'utf8', env: { ...process.env, MOCK: '' }, timeout: 30e3 },
    );
    // (chautha: v4 se bani lines, maanga v3 tha, setting ab v4 — lines chune hue model ki hain: kaam aati hain, F3)
    if ((real.stdout || '').trim() !== '[2,2,0,2,false]') fail(`MOCK ke baghair adhoore record ka model: ${(real.stdout || '').trim() || real.stderr} (chahiye [2,2,0,2,false]: maanga hua v4, v3 se bana = kaam aata hai)`);
    // 6d) doosri jaanch 2026-12-15, F2 / F3 (asli usool, MOCK ke baghair): POORI awaaz jo chune hue v4 ki jagah v3 se bani
    //     (model v3, want_model v4) dobara istemal hoti hai — pehle kabhi nahi: qadam "done" likhne se pehle database ka
    //     jhatka, ya Retry, aur poori script dobara. Sirf "Redo voice" (redo) chune hue model se dobara banata hai. Adhoori v3
    //     awaaz ke baad setting hi v3 ho jaye to us ki lines nahi phenki jatin.
    const real2 = spawnSync(
      process.execPath,
      [
        '-e',
        `const V = require(${JSON.stringify(path.join(ROOT, 'worker', 'lib', 'voice.js'))});
const lines = [{ id: 'L1', text_ur: 'a' }, { id: 'L2', text_ur: 'b' }];
const v = (o) => ({ id: 'x', script: { lines }, audio: { voice_id: 'v1', lines: [{ id: 'L1', url: '/f/L1.mp3', text: 'a' }, { id: 'L2', url: '/f/L2.mp3', text: 'b' }], ...o } });
const s4 = { voice: { voice_id: 'v1', model: 'eleven_v4' } };
const s3 = { voice: { voice_id: 'v1', model: 'eleven_v3' } };
const fb = { model: 'eleven_v3', want_model: 'eleven_v4' };
console.log(JSON.stringify([
  V.audioReusable(v(fb), s4),
  V.audioReusable(v(fb), s4, { redo: true }),
  V.audioReusable(v({ model: 'eleven_v4', want_model: 'eleven_v4' }), s4, { redo: true }),
  V.audioReusable(v({ model: 'eleven_v3' }), s4),
  V.audioReusable(v(fb), s3, { redo: true }),
  V.reusableLines(v({ ...fb, partial: true }), s3).size,
  V.reusableLines(v({ ...fb, partial: true }), s4).size,
]));`,
      ],
      { encoding: 'utf8', env: { ...process.env, MOCK: '' }, timeout: 30e3 },
    );
    if ((real2.stdout || '').trim() !== '[true,false,true,false,true,2,2]') fail(`MOCK ke baghair poori v3 awaaz / Redo voice / v3 setting: ${(real2.stdout || '').trim() || real2.stderr} (chahiye [true,false,true,false,true,2,2])`);
    // wahi usool robot ke hisaab mein (MOCK mein bhi: asli model likha ho to MOCK ki chhoot nahi): Retry / roz ka run 0
    // characters maangta hai, "Redo voice" poori script, aur Redo purani files par nahi chalta (onOldVoice)
    const v3full = { ...full, model: 'eleven_v3', want_model: 'eleven_v4', lines: full.lines.map((a) => ({ ...a, model: 'eleven_v3' })) };
    if (G.voiceNeed(video(v3full), settings) !== 0 || G.voiceNeed(video(v3full), settings, { redo: true }) !== G.scriptChars(lines) || G.onOldVoice(video(v3full), 'voice', settings) || !G.onOldVoice(video(full), 'voice', settings) || (await G.needRetryBudget(video(v3full), settings, 'voice', async () => ({ used: 0, limit: 1e6, at: new Date().toISOString() })))?.need !== G.scriptChars(lines)) fail(`v3 se bani poori awaaz ka hisaab: Retry ${G.voiceNeed(video(v3full), settings)}, Redo ${G.voiceNeed(video(v3full), settings, { redo: true })}`);

    // 6c) take ki kaat (ffmpeg) beech mein tooti: kati hui lines rehti hain, baqi kaat ek dafa dobara — take dobara nahi
    //     banti; dobara bhi toote to kati hui lines record par aur agli dafa sirf baqi (finding 7: pehle poori take zaya).
    //     Nakli ffmpeg: probe 12 s, kaat har line ki file likhti hai; khamoshi ka naap nahi hota (koi ffmpeg nahi chalta).
    const Vm = require('../worker/lib/voice');
    let takeReqs = 0;
    let runs = 0;
    let breakAt = new Set();
    Vm.ttsLines = async ({ lines: ls }) => {
      takeReqs++;
      return { buffer: Buffer.from('take'), model: 'eleven_v4', sent: ls.length * 10, segments: ls.map((_, i) => ({ start: i * 2, end: i * 2 + 1.5 })) };
    };
    Object.assign(Ff, {
      available: () => true,
      probe: async () => ({ dur: 12 }),
      run: async (args, cwd) => {
        runs++;
        if (breakAt.has(runs)) throw new Error('ffmpeg: nakli kaat tooti');
        fs.writeFileSync(path.join(cwd, args.at(-1)), 'line');
      },
      FFMPEG: path.join(ROOT, '.data', 'koi-ffmpeg-nahi.exe'),
    });
    St.SPLIT.on = true;
    reset();
    saved.length = 0;
    breakAt = new Set([4]); // L4 ki pehli kaat
    const cut1 = await St.makeVoice(video(null), settings, null, keepRec);
    if (takeReqs !== 1 || runs !== 7 || ids(cut1) !== 'L1,L2,L3,L4,L5,L6' || 'partial' in cut1 || !logs.some((s) => /kaat beech mein tooti .* 3 lines kat chuki/.test(s))) fail(`kaat ek dafa tooti: ${takeReqs} takes, ${runs} kaat, ${ids(cut1)}`);
    reset();
    saved.length = 0;
    takeReqs = 0;
    runs = 0;
    breakAt = new Set([4, 5]); // L4 ki kaat dono dafa
    const ecut = await failOf(St.makeVoice(video(null), settings, null, keepRec));
    const cutPart = saved.at(-1);
    if (!ecut || takeReqs !== 1 || !cutPart || cutPart.partial !== true || ids(cutPart) !== 'L1,L2,L3') fail(`kaat dono dafa tooti: kati hui lines record par nahi (${cutPart ? ids(cutPart) : 'kuch nahi'}, ${ecut && ecut.message})`);
    reset();
    takeReqs = 0;
    runs = 0;
    breakAt = new Set();
    let asked = [];
    Vm.ttsLines = async ({ lines: ls }) => {
      takeReqs++;
      asked = asked.concat(ls.map((l) => l.text));
      return { buffer: Buffer.from('take'), model: 'eleven_v4', sent: ls.length * 10, segments: ls.map((_, i) => ({ start: i * 2, end: i * 2 + 1.5 })) };
    };
    const cut2 = await St.makeVoice(video(cutPart), settings, null, keepRec);
    if (takeReqs !== 1 || asked.join(' | ') !== said6(['L4', 'L5', 'L6']) || ids(cut2) !== 'L1,L2,L3,L4,L5,L6') fail(`tooti kaat ke baad: ${takeReqs} takes, ${asked.length} lines dobara`);
    Vm.ttsLines = was.lines;
    Object.assign(Ff, was.ff);
    St.SPLIT.on = null;

    // 7) asli rasta (run.make): adhoori awaaz record par likhi jati hai, roz ka run usi video ko dobara chalata hai, hisaab sirf
    //    baqi line ka; aur record hi mit jaye (dashboard se Delete) to agli take ke paise nahi lagte
    Sys.voiceUsage = plenty;
    const fresh = async () => {
      const v = await S.createVideo({ date: '1999-12-30', idea: { id: 'check-keep', title_roman: 'Check keep', category: 'questions' }, source: 'check' });
      made.push(v.id);
      await S.patchVideo(v.id, (x) => {
        x.research = { facts: [] };
        x.script = { title_working: 'Check keep', lines };
        x.steps.research = { status: 'done' };
        x.steps.script = { status: 'done' };
      });
      return v.id;
    };
    const id1 = await fresh();
    reset();
    refuse = (name) => (name.endsWith('/L2.mp3') ? new Error('GitHub upload: 502') : null);
    const m1 = await run.make(id1).then(() => 'ban gayi', (e) => e.message);
    const r1 = await S.getVideo(id1);
    const now = await S.getSettings();
    // (F1: L2 ki file na rakhi ja saki to L3–L6 ki takes shuru nahi hotin — record par sirf L1, ghalti par wajah)
    if (!/^Awaaz beech mein rok di gayi: L2 ki file storage mein nahi rakhi ja saki/.test(m1) || said.length !== 2 || r1.status !== 'failed' || r1.steps.voice.status !== 'failed' || r1.audio?.partial !== true || ids(r1.audio) !== 'L1') fail(`run.make ne adhoori awaaz record par nahi likhi / takes nahi ruki: ${said.length} requests, ${m1} / ${JSON.stringify(r1.audio)}`);
    if (run.dailyPlan(r1) !== 'resume' || (await G.needVoiceBudget(r1, now, plenty)).need !== G.scriptChars(lines.slice(1))) fail(`adhoori awaaz wali video: roz ka run ${run.dailyPlan(r1)}, hisaab ${(await G.needVoiceBudget(r1, now, plenty)).need}`);
    reset();
    refuse = () => null;
    const a1 = await St.makeVoice(r1, now, null, keepRec);
    if (said.join(' | ') !== said6(['L2', 'L3', 'L4', 'L5', 'L6']) || ids(a1) !== 'L1,L2,L3,L4,L5,L6') fail(`record wali adhoori awaaz ke baad rakhi hui lines dobara record huin: ${said.length} requests`);
    const id2 = await fresh();
    reset();
    onSay = async (n) => {
      if (n === 2) await S.deleteVideo(id2);
    };
    const m2 = await run.make(id2).then(() => 'ban gayi', (e) => e.message);
    onSay = null;
    if (!/record nahi mila/.test(m2) || said.length !== 2 || (await S.getVideo(id2))) fail(`mitaye gaye record par takes chalti rahin: ${said.length} requests (${m2})`);
    // 7b) doosra run isi video par aa gaya (record ka run_url badla) — money review 2026-12-15, finding 5: is run ki awaaz ki
    //     likhai record par nahi jati, agli take shuru nahi hoti, aur is run ki nakami bhi record par nahi likhi jati
    const id3 = await fresh();
    reset();
    const theirs = { lines: [], partial: true, voice_id: 'v1', want_model: 'eleven_v4', by: 'doosra run' };
    onSay = async (n) => {
      if (n !== 2) return;
      await S.patchVideo(id3, (x) => {
        Object.assign(x, { run_url: 'https://github.com/x/y/actions/runs/999', audio: theirs, status: 'running' });
      });
    };
    const m3 = await run.make(id3).then(() => 'ban gayi', (e) => e.message);
    onSay = null;
    const r3 = await S.getVideo(id3);
    if (!/doosra kaam chal raha hai/.test(m3) || said.length !== 2 || r3.audio?.by !== 'doosra run' || r3.status !== 'running' || r3.steps.voice.status !== 'running') fail(`doosre run ke record par is run ne likha / takes chalti rahin: ${said.length} requests (${m3}), awaaz ${r3.audio?.by || ids(r3.audio || { lines: [] })}, ${r3.status}`);
    // 7d) doosri jaanch 2026-12-15, F7: doosra run AAKHRI take ke dauran aaya — makeVoice ki aakhri likhai (TAKEN) chup
    //     rehti hai aur awaaz wapas deti hai; pehle run.js wohi poori awaaz doosre run ke record par likh deta (aur qadam
    //     "done"). Ab kuch nahi likha jata: record par wohi adhoori awaaz (5 lines) jo is run ne take 5 ke baad likhi thi.
    const id7 = await fresh();
    reset();
    onSay = async (n) => {
      if (n !== 6) return;
      await S.patchVideo(id7, (x) => {
        x.run_url = 'https://github.com/x/y/actions/runs/998';
      });
    };
    const m7 = await run.make(id7).then(() => 'ban gayi', (e) => e.message);
    onSay = null;
    const r7 = await S.getVideo(id7);
    if (!/doosra kaam chal raha hai/.test(m7) || said.length !== 6 || r7.audio?.partial !== true || ids(r7.audio) !== 'L1,L2,L3,L4,L5' || r7.steps.voice.status !== 'running' || r7.status !== 'running') fail(`aakhri take par doosra run: is run ki awaaz us ke record par likhi gayi (${m7}; awaaz ${r7.audio ? `${r7.audio.partial ? 'adhoori' : 'poori'} ${ids(r7.audio)}` : 'koi nahi'}, qadam ${r7.steps.voice.status})`);
    // 7e) doosri jaanch, F4: dashboard ka "Stop" PEHLI take se pehle dekha jata hai — "Stop" ke baad koi take nahi (pehle
    //     onLine take ke BAAD dekhta tha: pehli take ke paise phir bhi lagte). Jawab: 1 = make ka shuru, 2 = awaaz ke qadam
    //     se pehle (stopIfAsked), 3 = pehli take se pehle (beforeTake) → haan
    const id8 = await fresh();
    reset();
    let asks = 0;
    Sys.jobStopped = async () => ++asks > 2;
    const m8 = await run.make(id8).then(() => 'ban gayi', (e) => e.message);
    Sys.jobStopped = was.stopped;
    const r8 = await S.getVideo(id8);
    if (m8 !== Sys.STOP_JOB || said.length || puts.length || (r8.audio && r8.audio.lines?.length) || r8.status !== 'failed' || !r8.stopped_at || r8.steps.voice.status !== 'failed') fail(`"Stop" pehli take se pehle: ${said.length} requests (${m8}), ${r8.status}, stopped_at ${r8.stopped_at || 'nahi'}`);
    // 7f) "Redo voice" (from voice) asli raste par: v4 chuna tha, poori awaaz v3 se bani (model v3, want_model v4). Retry /
    //     roz ka run use rakhta hai (0 requests — F2), "Redo voice" chune hue model se dobara banata hai (6 requests).
    //     "Stop" clips se pehle (awaaz ka qadam "done" ho chuka) taake baqi qadam na chalen.
    const id9 = await fresh();
    Sys.jobStopped = async () => (await S.getVideo(id9))?.steps?.voice?.status === 'done';
    reset();
    const m9a = await run.make(id9).then(() => 'ban gayi', (e) => e.message);
    const wantNow = V.TTS_MODELS.includes(now.voice.model) ? now.voice.model : V.TTS_MODELS[0];
    const other = V.TTS_MODELS.find((m) => m !== wantNow);
    const r9a = await S.getVideo(id9);
    if (m9a !== Sys.STOP_JOB || said.length !== 6 || r9a.steps.voice.status !== 'done' || r9a.audio?.partial || !other) fail(`Redo voice ki tayyari: ${m9a}, ${said.length} requests, qadam ${r9a.steps.voice.status}`);
    await S.patchVideo(id9, (x) => {
      Object.assign(x.audio, { model: other, want_model: wantNow, lines: x.audio.lines.map((a) => ({ ...a, model: other })) });
      x.steps.voice = { status: 'failed' };
      x.status = 'failed';
    });
    reset();
    const m9b = await run.make(id9).then(() => 'ban gayi', (e) => e.message);
    const r9b = await S.getVideo(id9);
    if (m9b !== Sys.STOP_JOB || said.length || r9b.audio?.model !== other || r9b.steps.voice.status !== 'done') fail(`chune hue model ki jagah ${other} se bani poori awaaz Retry par dobara record hui: ${said.length} requests (${m9b}), model ${r9b.audio?.model}`);
    // dashboard (/api/state): Retry 0 lagata hai (voice_need), "Redo voice" poori script (redo_need; voice_reuse false)
    const sum9 = (await apiCall('GET', '/api/state')).videos.find((x) => x.id === id9);
    if (!sum9 || sum9.voice_need !== 0 || sum9.voice_reuse !== false || sum9.redo_need !== G.scriptChars(lines)) fail(`/api/state, ${other} se bani poori awaaz: ${JSON.stringify(sum9 && { voice_need: sum9.voice_need, voice_reuse: sum9.voice_reuse, redo_need: sum9.redo_need })} (chahiye 0 / false / ${G.scriptChars(lines)})`);
    await S.patchVideo(id9, (x) => {
      x.steps.voice = { status: 'failed' };
    });
    reset();
    const m9c = await run.make(id9, { from: 'voice' }).then(() => 'ban gayi', (e) => e.message);
    Sys.jobStopped = was.stopped;
    const r9c = await S.getVideo(id9);
    if (m9c !== Sys.STOP_JOB || said.length !== 6 || r9c.audio?.model !== 'mock' || r9c.audio?.partial || ids(r9c.audio) !== 'L1,L2,L3,L4,L5,L6') fail(`"Redo voice" ne ${other} wali awaaz rakh li / chune hue model se nahi banayi: ${said.length} requests (${m9c}), model ${r9c.audio?.model}`);
    // 7c) adhoori awaaz par qadam "done" likha ho (do run ki takkar): awaaz "done" nahi ginti, aur render (video aur Short)
    //     inkaar karta hai — pehle "ready" video ban jati jis ki lines khamosh hotin
    const half = { ...video(part), id: 'check-keep-half', steps: { voice: { status: 'done' } } };
    const allHalf = { ...half, audio: { ...full, partial: true } };
    const R5 = require('../worker/steps/render');
    const Sh5 = require('../worker/steps/short');
    const why5 = await Promise.all([R5.renderAll(half, settings), R5.renderAll(allHalf, settings), Sh5.render(half, settings)].map((p) => p.then(() => 'ban gaya', (e) => e.message)));
    if (G.voiceDone(half) || G.voiceDone(allHalf) || !/^Is video ki awaaz poori nahi \(2 lines ki awaaz nahi\)/.test(why5[0]) || !/^Is video ki awaaz poori nahi \(adhoori awaaz\)/.test(why5[1]) || !/^Is Short ki awaaz poori nahi/.test(why5[2])) fail(`adhoori awaaz par render: ${why5.join(' | ')} (voiceDone ${G.voiceDone(half)} / ${G.voiceDone(allHalf)})`);

    // 8) asli (ffmpeg wala) rasta ki takes: kuch rakha hua na ho to takes bilkul pehle jaisi (takesOf); rakhi hui line kisi
    //    take mein nahi jati aur koi take us ke aar paar nahi jati (MOCK mein har line alag request hai, is liye yahan seedha)
    const longs = Array.from({ length: 10 }, (_, i) => ({ id: `L${i + 1}`, mood: 'calm', text_ur: 'ب'.repeat(400) }));
    const tids = (takes) => takes.map((t) => t.map((l) => l.id).join('+')).join(' | ');
    const keptL5 = new Map([['L5', {}]]);
    if (tids(St.takesFor(longs)) !== tids(St.takesOf(longs)) || tids(St.takesFor(longs, new Map())) !== 'L1+L2+L3 | L4+L5+L6 | L7+L8+L9 | L10') fail(`kuch rakha na ho to takes badal gayin: ${tids(St.takesFor(longs))}`);
    if (tids(St.takesFor(longs, keptL5)) !== 'L1+L2+L3 | L4 | L6+L7+L8 | L9+L10' || tids(St.takesFor(longs, keptL5, false)) !== 'L1 | L2 | L3 | L4 | L6 | L7 | L8 | L9 | L10') fail(`rakhi hui L5 ke saath takes ghalat: ${tids(St.takesFor(longs, keptL5))}`);

    // 9) roz ke run ki rok (guards.holdReason, int/robot ke usool par: sirf woh video jise characters ki jaanch ne roka —
    //    steps.voice.budget): adhoora record ho to characters sirf baqi lines (L2 + L5) jitne hon to bhi run nahi rukta
    //    (wohi video wahin se chalegi, sirf baqi lines ke paise; guards.voiceNeed) — us din ki apni video ho ya kisi aur din
    //    ki jo is din ki video ban kar poori hogi (dailyPlan 'carry'). Bina adhoore record ke poori script ka hisaab: rok.
    const stuck = (audio) => ({ id: 'check-keep-hold', date: '1999-12-31', status: 'failed', step: 'voice', steps: { voice: { status: 'failed', budget: { need: 1, left: 0, at: new Date().toISOString() } } }, script: { lines }, audio });
    const restNeed = G.scriptChars([lines[1], lines[4]]);
    const fewLeft = { used: 1e6 - (restNeed + 1), limit: 1e6, at: new Date().toISOString() };
    if (restNeed + 1 >= G.scriptChars(lines)) fail('jaanch ka hisaab ghalat: baqi lines poori script jitni');
    if (G.voiceNeed(stuck(part), settings) !== restNeed || G.voiceNeed(stuck(null), settings) !== G.scriptChars(lines) || G.voiceNeed(video(full), settings) !== 0) fail(`voiceNeed: ${G.voiceNeed(stuck(part), settings)} / ${G.voiceNeed(stuck(null), settings)} / ${G.voiceNeed(video(full), settings)}`);
    if (G.holdReason({ settings, today: stuck(part), usage: fewLeft }) !== '' || G.holdReason({ settings, videos: [stuck(part)], usage: fewLeft }) !== '') fail(`adhoori awaaz wali ruki video: baqi lines ke characters hote hue bhi roz ka run ruka`);
    if (!/characters kam hain/.test(G.holdReason({ settings, today: stuck(null), usage: fewLeft })) || !/characters kam hain/.test(G.holdReason({ settings, videos: [stuck(null)], usage: fewLeft }))) fail('poori script ke characters na hon to bhi roz ka run nahi ruka (bina adhoore record ke)');

    // 10) GitHub upload ki ek koshish ka waqt (ghstore.putWait): awaaz ki chhoti file ~1.5 min (pehle har file 15 min, teen
    //     dafa = 45 min tak baqi sab files qataar mein rukti thin), bari file (video) pehle jaisi 15 min
    const GHS = require('../worker/lib/ghstore');
    if (GHS.putWait(0) !== 90e3 || GHS.putWait(120e3) !== 96e3 || GHS.putWait(16e6) !== 890e3 || GHS.putWait(200e6) !== 15 * 60e3) fail(`upload ki koshish ka waqt ghalat: ${[0, 120e3, 16e6, 200e6].map(GHS.putWait).join(', ')}`);
  } finally {
    mock.tts = was.tts;
    Fi.putFile = was.put;
    Fi.findFile = was.find;
    Fi.readBytes = was.read;
    Object.assign(St.UPLOAD, was.upload);
    St.SAVE.pause = was.save.pause;
    St.SPLIT.on = null;
    V.ttsLines = was.lines;
    Object.assign(Ff, was.ff);
    if (was.t0 === undefined) delete process.env.DX_T0;
    else process.env.DX_T0 = was.t0;
    console.log = was.log;
    Sys.voiceUsage = was.usage;
    Sys.jobStopped = was.stopped;
    for (const id of made) await S.deleteVideo(id).catch(() => {});
  }
  console.log('voice keep: har take ke foran baad us ki lines storage aur record par (adhoori); job ki had aur upload ka waqt khatam ho to nayi take nahi; record ki likhai SAVE ki koshishon tak, nakami par fehrist storage mein (partial.json) aur agli dafa wahin se; maanga hua model (want_model) — v3 se bani adhoori awaaz bhi kaam aati hai; tooti kaat ki kati hui lines rehti hain; doosra run record le le to is run ki likhai aur takes band; adhoori awaaz "done" nahi aur us par render nahi; upload ki 3 koshishen (ijazat ki ghalti par 1, waqt ki hadd, latki koshish bhi had par chhooti, ek koshish ~1.5 min); nakaam upload ya ruki take par jo lines rakhi gayin woh record par (partial) aur agli dafa sirf baqi lines record (takes rakhi line ke aar paar nahi) — run.make ke saath bhi; poori awaaz bhi lautne se pehle record par; mitaye record par takes rukti hain; poori bani awaaz baghair request ke wahi, us ki ek line badle to pehle jaisa poori dobara; roz ka run adhoori video ki sirf baqi lines ka hisaab dekhta hai; doosri jaanch: take ki file na rakhi ja sake to agli take nahi, "Stop" pehli take se pehle bhi, aakhri take par doosra run aaye to kuch nahi likha jata, chune hue model ki jagah v3 se bani poori awaaz Retry par rakhi jati hai aur "Redo voice" par dobara (redo_need)');
}

/**
 * Lambi video ki script bohat lambi na ho (2026-12-15: 1,080 lafz chahiye the, 1,475 aaye, awaaz ~8,800 characters).
 * Ek sawal ka jawab apne lafzon se 25% zyada ho to wahi hisse ek dafa chhote mangwaye jate hain; naya jawab tabhi jab
 * har hissa (kahani ka aakhir bhi) us mein ho aur woh 80% se kam na ho — kabhi kaat kar nahi. Nakli AI (mock.llm).
 */
async function scriptLength() {
  const fail = (m) => {
    throw new Error(`script length: ${m}`);
  };
  const mock = require('../worker/lib/mock');
  const { writeScript } = require('../worker/steps/script');
  const realLlm = mock.llm;
  const realLog = console.log;
  const W = 'word';
  const parts = ['hook', 'intro', 'body1', 'body2', 'body3', 'climax', 'outro'];
  // har hissa: `n` lines, har line 15 lafz. Lamba jawab = 2 guna lines
  const answer = (sections, perSection) => ({ data: { lines: sections.flatMap((s) => Array.from({ length: perSection(s) }, () => ({ section: s, text: Array(15).fill(W).join(' '), mood: 'calm', visual: { type: 'scene', scene: 'Hands on a kitchen counter' } }))), shorts: [] } });
  const sectionsIn = (prompt) => /WRITE NOW: ([^\n—]+)/.exec(prompt)[1].split(',').map((s) => s.trim()).filter(Boolean);
  const video = { idea: { title_roman: 'Check script', title_en: 'Check script', category: 'questions', angle: '' }, research: { summary: 's', facts: [] } };
  const settings = { video: { length_min: 8 }, schedule: { shorts_per_day: 2 }, channel: { name: 'Check' } };
  const planOf = () => ({ data: { title_roman: 'Check script', title_en: 'Check script', promise: 'p', parts: parts.map((s) => ({ section: s, heading: s, beats: ['a', 'b'] })) } });
  // onWrite(hisse, "chhota likho" sawal?, sawal number, prompt). oneShot: plan ka sawal toot-ta hai, to ek sawal wala
  // purana rasta (writeOneShot, kind "script") chalta hai: onWrite(sab hisse, …) us ka jawab deta hai
  const run = async (onWrite, { oneShot = false } = {}) => {
    const asks = [];
    mock.llm = (kind, o) => {
      if (kind === 'plan') {
        if (oneShot) throw new Error('plan ka sawal nahi chala');
        return planOf();
      }
      if (kind !== (oneShot ? 'script' : 'write')) return realLlm(kind, o);
      asks.push(o.prompt);
      return onWrite(oneShot ? parts : sectionsIn(o.prompt), /far more than the/.test(o.prompt), asks.length, o.prompt);
    };
    const logs = [];
    console.log = (...a) => logs.push(a.join(' '));
    try {
      const s = await writeScript(video, settings);
      return { s, asks, logs };
    } finally {
      console.log = realLog;
      mock.llm = realLlm;
    }
  };
  const want = 8 * 150; // 150 English words / minute (steps/script.js WPM)
  const secs = (s) => [...new Set(s.lines.map((l) => l.section))].join(',');
  // budgets (steps/script.js): hook 40, intro 15, outro 30, baqi barabar (climax 1.3 guna: 259 / 337) — har hissa ~ budget / 15 lines
  const fit = (s) => ({ hook: 3, intro: 2, outro: 2, climax: 22 })[s] || 17;

  // 1) jawab theek lambai ka: koi doosra sawal nahi
  const a = await run((ss) => answer(ss, fit));
  if (a.asks.some((p) => /far more than/.test(p)) || a.s.words > want * 1.25) fail(`theek lambai par bhi chhota mangwaya (${a.s.words} lafz)`);
  const plainAsks = a.asks.length;

  // 2) har jawab dugna: har sawal ek dafa chhota mangwaya, chhota jawab liya, har hissa wahi (aakhir ka outro bhi)
  const b = await run((ss, short) => answer(ss, (s) => (short ? fit(s) : fit(s) * 2)));
  if (b.asks.length !== plainAsks * 2 || b.s.words > want * 1.25 || b.s.words < want * 0.8 || secs(b.s) !== parts.join(',') || !b.logs.some((l) => /chhota mangwaya: \d+ lafz, yahi liya/.test(l))) fail(`lambi script chhoti nahi hui: ${b.asks.length} sawal, ${b.s.words} lafz, hisse ${secs(b.s)}`);

  // 3) chhote jawab mein aakhri hissa (outro) gum: woh nahi liya jata — kahani ka aakhir lambi script se hi
  const c = await run((ss, short) => answer(short ? ss.filter((s) => s !== 'outro') : ss, (s) => (short ? fit(s) : fit(s) * 2)));
  const last = c.s.lines[c.s.lines.length - 1];
  if (last.section !== 'outro' || secs(c.s) !== parts.join(',') || c.s.lines.filter((l) => l.section === 'outro').length !== fit('outro') * 2) fail(`chhote jawab ne kahani ka aakhir kaat diya: aakhri line ${last.section}, ${c.s.words} lafz`);

  // 4) chhota jawab bohat chhota (80% se kam) ya sawal hi toot gaya: pehla jawab rehta hai, script banti hai
  const d = await run((ss, short) => (short ? answer(ss, () => 1) : answer(ss, (s) => fit(s) * 2)));
  const e = await run((ss, short) => {
    if (short) throw new Error('AI masroof');
    return answer(ss, (s) => fit(s) * 2);
  });
  if (d.s.words !== e.s.words || e.s.words <= c.s.words || secs(d.s) !== parts.join(',') || secs(e.s) !== parts.join(',') || !e.logs.some((l) => /chhota nahi bana \(AI masroof\)/.test(l))) fail(`kharab chhota jawab ya toota sawal: ${d.s.words} / ${e.s.words} lafz (sab pehle jawab: ${c.s.words} se zyada hone chahiye)`);

  // Money review 2026-12-15, finding 4. 5) pehla jawab bohat chhota, dobara likha hua dugna: had us par bhi lagti hai
  //    (pehle "else if" tha — dugna jawab seedha awaaz tak); har sawal ke teen sawal, zyada nahi
  const f = await run((ss, short, n, prompt) => (short ? answer(ss, fit) : /had only/.test(prompt) ? answer(ss, (s) => fit(s) * 2) : answer(ss, () => 1)));
  if (f.s.words > want * 1.25 || f.s.words < want * 0.8 || secs(f.s) !== parts.join(',') || f.asks.length !== plainAsks * 3) fail(`chhote jawab ke baad dugna jawab had ke baghair liya gaya: ${f.s.words} lafz, ${f.asks.length} sawal`);
  // 6) chhota jawab jis mein climax ki 38 mein se 2 lines (baqi lafz outro mein): har hissa kam se kam aadhi lines rakhe
  const g = await run((ss, short) => answer(ss, (s) => (!short ? fit(s) * 2 : s === 'climax' ? 2 : s === 'outro' ? 20 : fit(s))));
  const gClimax = g.s.lines.filter((l) => l.section === 'climax').length;
  if (gClimax !== fit('climax') * 2 || !g.logs.some((l) => /chhota mangwaya: \d+ lafz, pehla rakha/.test(l))) fail(`chhote jawab ne climax kaat diya: climax ki ${gClimax} lines (chahiye ${fit('climax') * 2})`);
  // 7) chhota jawab jis ki aakhri line outro ki nahi (hisse ulte): kahani ka aakhir lambe jawab se
  const h = await run((ss, short) => (short && ss.includes('climax') ? answer([...ss].reverse(), fit) : answer(ss, (s) => (short ? fit(s) : fit(s) * 2))));
  if (h.s.lines[h.s.lines.length - 1].section !== 'outro') fail(`chhote jawab ki aakhri line ${h.s.lines[h.s.lines.length - 1].section} (outro honi chahiye)`);
  // 8) ek sawal wala rasta (plan na chale): dugni script ek dafa chhoti mangwayi, li gayi — do sawal
  const one = await run((ss, short) => answer(ss, (s) => (short ? fit(s) : fit(s) * 2)), { oneShot: true });
  if (one.asks.length !== 2 || one.s.words > want * 1.25 || one.s.words < want * 0.8 || secs(one.s) !== parts.join(',') || !one.logs.some((l) => /chhoti mangwayi: \d+ lafz, yahi li/.test(l))) fail(`ek sawal wali dugni script chhoti nahi hui: ${one.asks.length} sawal, ${one.s.words} lafz`);
  //    chhoti script ka dobara likha hua jawab dugna (had se upar): nahi liya, aur teesra sawal nahi
  const oneShort = await run((ss, short, n, prompt) => answer(ss, (s) => (/had only/.test(prompt) ? fit(s) * 2 : 2)), { oneShot: true });
  if (oneShort.asks.length !== 2 || oneShort.s.words > want * 1.25 || !oneShort.logs.some((l) => /dobara mangwayi script \d+ lafz ki/.test(l))) fail(`ek sawal wali chhoti script ki jagah dugni li gayi: ${oneShort.asks.length} sawal, ${oneShort.s.words} lafz`);
  console.log(`script length: ${want} lafz chahiye — dugne jawab ${e.s.words} → ${b.s.words} (har hissa ek dafa chhota mangwaya); aakhri hissa gum ho, 80% se kam ho ya sawal toote to pehla jawab (kabhi kaat kar nahi); theek lambai par koi doosra sawal nahi; had chhote jawab ke dobara likhe hue jawab par bhi (teen sawal), chhota jawab har hisse ki aadhi lines aur aakhri hissa rakhe; ek sawal wale raste par bhi had (do sawal)`);
}

/**
 * Gemini ka ek model latak jaye ya adhoora jawab de to robot agle model par jaye, poora qadam fail na ho.
 * (2026-12-08: bara model 3 min latka, doosre ka JSON beech mein kata — video script par fail hui.) fetch yahan nakli hai.
 */
async function llmFallthrough() {
  const L = require('../worker/lib/llm');
  const real = global.fetch;
  const calls = [];
  const ok = (obj) => ({ ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj) });
  const answer = (text, finishReason = 'STOP') => ok({ candidates: [{ finishReason, content: { parts: [{ text }] } }] });
  let plan = [];
  global.fetch = async (url) => {
    const u = String(url);
    if (/\/models\?/.test(u)) return ok({ models: ['gemini-9-flash-lite', 'gemini-9-flash', 'gemini-8-flash'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) });
    calls.push(/models\/([^:]+):generateContent/.exec(u)[1]);
    const step = plan[calls.length - 1] || 'good';
    if (step === 'hang') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (step === 'cut') return answer('{"lines":[{"a":1},', 'MAX_TOKENS');
    return answer('{"ok":true}');
  };
  try {
    plan = ['hang', 'cut', 'good'];
    const r = await L.geminiJson({ prompt: 'p' });
    if (!r.data?.ok || calls.length !== 3 || new Set(calls).size !== 3) throw new Error(`llm: latke / adhoore jawab par agla model nahi liya (${calls.join(' → ')})`);
    const slow = calls[0];
    calls.length = 0;
    plan = [];
    await L.geminiJson({ prompt: 'p' });
    if (calls.length !== 1 || calls[0] === slow) throw new Error(`llm: sust model agle sawal mein phir pehle aaya (${calls.join(' → ')})`);
    // models ki tarteeb: aam (list jaisi), quality (bade pehle), aur 'lite' (sirf chhote — cliptest ka from=lite)
    const order = [];
    for (const q of [false, true, 'lite']) order.push((await L.geminiCandidates('k', q)).join(','));
    if (order.join(' | ') !== 'gemini-9-flash-lite,gemini-9-flash,gemini-8-flash | gemini-9-flash,gemini-8-flash,gemini-9-flash-lite | gemini-9-flash-lite') throw new Error(`llm: models ki tarteeb ghalat (aam | quality | lite): ${order.join(' | ')}`);
  } finally {
    global.fetch = real;
  }
  console.log('llm: latka model → agla, adhoora JSON → agla, sust model aakhir mein');

  // Claude na chale (credit khatam) to wohi sawal Gemini se; doosre ki key na ho to asli ghalti wapas
  const asked = [];
  const run = async (p) => {
    asked.push(p);
    if (p === 'claude') throw Object.assign(new Error('Your credit balance is too low'), { status: 400 });
    return { data: { ok: 1 }, model: p };
  };
  const got = await L.withBackup('claude', run, () => true);
  if (got.model !== 'gemini' || asked.join() !== 'claude,gemini') throw new Error(`llm: Claude fail par Gemini nahi chala (${asked.join()})`);
  let threw = '';
  await L.withBackup('claude', run, () => false).catch((e) => (threw = e.message));
  if (!/credit balance/.test(threw)) throw new Error('llm: backup na ho to asli ghalti wapas aani chahiye');
  console.log('llm: Claude fail → Gemini backup');
}

/**
 * Professional SEO (lib/suggest.js, lib/seotext.js) — yeh poora block isi kaam ka hai.
 * (1) YouTube ke search suggestions: achha jawab chhan kar darja pata hai (film / gaane wale nikal jate hain), sawal
 *     waqfe se jate aur cache hote hain; kachra jawab, 429 ya latakna = "kuch nahi mila", video kabhi fail nahi hoti.
 * (2) Description: pehli lines → "Is video mein" → chapters (list wali video mein har cheez ka apna) → credits →
 *     hashtags; lambi ho to credits aur hashtags phir bhi rehte hain. Tags hadd ke andar, asal phrase pehle.
 * (3) Purana record (naye fields ke baghair) aur poore flow ka bana hua record. fetch yahan nakli hai.
 */
async function seoPro(S, id) {
  const Sg = require('../worker/lib/suggest');
  const T = require('../worker/lib/seotext');
  const { db } = require('../worker/lib/db');
  const { hash } = require('../worker/lib/core');
  const fail = (m) => {
    throw new Error(`seo pro: ${m}`);
  };
  const real = global.fetch;
  const urls = [];
  const times = [];
  let mode = 'good';
  const lists = {
    titanic: ['titanic movie', 'titanic story in urdu', 'titanic song', 'Titanic  Ki Kahani', 'ٹائٹینک جہاز کیسے ڈوبا', 'टाइटैनिक जहाज कैसे डूबा', 7, 'x'.repeat(90)],
    'titanic in urdu': ['titanic story in urdu', 'titanic documentary in urdu', 'titanic drawing'],
    'titanic movie facts': ['titanic movie facts in urdu'],
    'zz cache probe': ['zz cache probe ki kahani'],
    'ایم ایچ 370': ['ایم ایچ 370 کی کہانی', 'ایم ایچ 370 فلم'],
  };
  const text = (body, status = 200) => Promise.resolve({ ok: status < 400, status, text: async () => body });
  global.fetch = (url, opts = {}) => {
    urls.push(String(url));
    times.push(Date.now());
    const q = decodeURIComponent(/[?&]q=([^&]*)/.exec(String(url))[1]);
    if (mode === 'hang') return new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    if (mode === 'html') return text('<html><body>Our systems have detected unusual traffic</body></html>');
    if (mode === 'shape') return text('{"error":{"code":403}}');
    if (mode === 'busy') return text('Too Many Requests', 429);
    return text(JSON.stringify([q, lists[q] || [], [], { 'google:suggestsubtypes': [] }]));
  };
  const quick = { cache: false, gap: 0, timeout: 40 };
  const five = ['seed ek', 'seed do', 'seed teen', 'seed chaar', 'seed paanch'];
  const video = {
    idea: { title_en: '5 haunted places in Pakistan', title_roman: 'Pakistan Ki 5 Khaufnak Jagahein', search_terms: ['Haunted places Pakistan'], category: 'history' },
    script: { title_working: 'Pakistan Ki 5 Khaufnak Jagahein' },
    visuals: { subjects: [{ name: 'Mohenjo-daro', lines: 3 }, { name: 'Kot Diji Fort', lines: 5 }] },
  };
  try {
    // achha jawab
    const got = await Sg.lookup(['titanic', 'titanic in urdu'], { ...quick, topic: 'RMS Titanic' });
    const seen = got.found.map((f) => f.text).join(' | ');
    if (seen !== 'titanic story in urdu | titanic documentary in urdu | titanic ki kahani | ٹائٹینک جہاز کیسے ڈوبا | टाइटैनिक जहाज कैसे डूबा') fail(`suggestions ki chhanai / darja ghalat: ${seen}`);
    if (got.asked !== 2 || got.failed !== 0 || JSON.stringify(got.scripts) !== '{"latin":3,"urdu":1,"hindi":1}') fail(`ginti ghalat: ${JSON.stringify({ ...got, found: 0 })}`);
    if (!/ds=yt/.test(urls[0]) || !/client=firefox/.test(urls[0]) || !/gl=PK/.test(urls[0]) || !/[?&]q=titanic(&|$)/.test(urls[0]) || !/q=titanic%20in%20urdu/.test(urls[1])) fail(`sawal ka link ghalat: ${urls.slice(0, 2).join(' , ')}`);
    // mauzu khud film ke baare mein ho to "movie" wala phrase rehta hai
    if ((await Sg.lookup(['titanic movie facts'], quick)).found[0]?.text !== 'titanic movie facts in urdu') fail('mauzu ka apna lafz NOISE samjha gaya');
    // waqfa: do sawalon ke beech gap
    const t0 = times.length;
    await Sg.lookup(['gap ek', 'gap do'], { ...quick, gap: 60 });
    if (times[t0 + 1] - times[t0] < 50) fail(`sawalon ke beech waqfa nahi (${times[t0 + 1] - times[t0]} ms)`);
    // cache: wohi sawal dobara net par nahi jata; nakam jawab cache nahi hota
    const key = `yts:${hash('zz cache probe|en|PK')}`;
    await db.del(key);
    const n0 = urls.length;
    const first = await Sg.lookup(['zz cache probe'], { gap: 0, timeout: 40 });
    const again = await Sg.lookup(['zz cache probe'], { gap: 0, timeout: 40 });
    await db.del(key);
    if (urls.length !== n0 + 1 || first.asked !== 1 || again.asked !== 0 || again.found[0]?.text !== 'zz cache probe ki kahani') fail(`cache nahi chala (${urls.length - n0} sawal, dobara ${again.asked})`);
    // AI ke diye hue Urdu / Hindi likhai ke naam: us likhai ke asli phrases jurte hain (film wala nahi), ginti har likhai ki
    const base = { found: [{ text: 'mh370 mystery in urdu', seed: 'mh370', pos: 0, score: 15 }], asked: 1, failed: 0, scripts: { latin: 1, urdu: 0, hindi: 0 }, seeds: ['mh370'], competitors: [] };
    const more = await Sg.addScripts(base, { urdu: 'ایم ایچ 370', hindi: 'एमएच 370' }, { ...quick, real: true });
    if (more.found.map((f) => f.text).join(' | ') !== 'mh370 mystery in urdu | ایم ایچ 370 کی کہانی' || JSON.stringify(more.scripts) !== '{"latin":1,"urdu":1,"hindi":0}' || more.asked !== 3 || more.seeds.length !== 3) fail(`Urdu / Hindi likhai ke phrases ghalat: ${JSON.stringify(more)}`);
    if (!T.tags({ d: { main_phrase: 'mh370 mystery in urdu' }, video: {}, settings: {}, search: more }).includes('ایم ایچ 370 کی کہانی')) fail('Urdu likhai ka asli phrase tags mein nahi');
    const n1 = urls.length;
    if ((await Sg.addScripts(base, { urdu: 'mh370', hindi: '' }, { ...quick, real: true })) !== base || (await Sg.addScripts({ ...base, found: [], failed: 2 }, { urdu: 'ایم ایچ 370' }, { ...quick, real: true })).asked !== 1 || urls.length !== n1) fail('Latin naam ya pehle se nakam talash par bhi sawal gaya');
    // kachra, ghalat shakal, 429, latakna: null → do lagataar nakamiyon par ruk jata hai, kuch throw nahi hota
    for (mode of ['html', 'shape', 'busy', 'hang']) {
      if ((await Sg.ask('titanic', { timeout: 40 })) !== null) fail(`${mode}: nakam jawab null nahi`);
      const n = urls.length;
      const r = await Sg.lookup(five, quick);
      if (r.found.length || r.failed !== 2 || r.asked !== 2 || urls.length !== n + 2) fail(`${mode}: do nakamiyon par nahi ruka (${JSON.stringify({ ...r, found: r.found.length })})`);
      const st = await Sg.searchTerms(video, { channel: {} }, { ...quick, real: true });
      if (st.found.length || !st.seeds.length || !Array.isArray(st.competitors) || !/none could be fetched/.test(Sg.promptBlock(st))) fail(`${mode}: searchTerms "kuch nahi mila" nahi bola`);
      const kept = await Sg.addScripts(base, { urdu: 'ایم ایچ 370', hindi: 'एमएच 370' }, { ...quick, real: true });
      if (kept.found.length !== 1 || kept.failed !== 2) fail(`${mode}: Urdu / Hindi likhai ki nakam talash ne pehle wale phrases bigaar diye`);
    }
    mode = 'good';
  } finally {
    global.fetch = real;
  }
  const seeds = Sg.seedsFor(video);
  if (seeds.join(' | ') !== 'haunted places pakistan | pakistan ki khaufnak jagahein | haunted places pakistan in urdu | kot diji fort | kot diji fort ki | mohenjo-daro | pakistan ki 5 khaufnak | haunted places in pakistan') fail(`seeds ghalat: ${seeds.join(' | ')}`);
  const bare = Sg.seedsFor({ idea: { title_roman: 'Raat 3 Baje Ki Awazein', title_en: 'Why is winter shrinking in Pakistan?' }, script: null }).join(' | ');
  if (bare !== 'why is winter shrinking | raat baje ki awazein | why is winter shrinking in urdu | raat 3 baje ki | raat baje ki' || Sg.seedsFor({}).length) fail(`seeds (adhoora record) ghalat: ${bare}`);
  const one = Sg.seedsFor({ idea: { title_en: 'Why did the Titanic sink?', search_terms: ['Titanic sinking'] }, script: { title_working: 'Titanic Kyun Dooba? 160 Minute Ki Kahani' } }).join(' | ');
  if (one !== 'titanic sinking | titanic kyun dooba | titanic sinking in urdu | titanic sinking ki | why did the titanic sink') fail(`seeds (ek mauzu) ghalat: ${one}`);
  // 2026-12-14 ki asli azmaish: video ek wazahat hai ("Raat 3 Baje Ki Awazein"), idea ka research wala lafz "true horror
  // stories" tha aur script ne title badal diya tha — us lafz par sawal nahi jata, video ke apne title par jata hai
  const night = {
    idea: { title_roman: 'Raat 3 Baje Ki Sachi Kahaniyan', title_en: 'True Horror Stories at 3 AM', search_terms: ['true horror stories Pakistan', 'paracusia'], category: 'waqiat' },
    script: { title_working: 'Raat 3 Baje Ki Awazein Kyun Aati Hain?', title_en: 'Why Do We Hear Noises at 3 AM?', title_changed: true, promise: 'Raat ko sunai dene wali awazon ki science: paracusia, neend aur dimagh', chapters: [{ line: 'L1', label: 'Raat ki dastak' }, { line: 'L9', label: 'Paracusia kya hai' }], lines: [], shorts: [] },
    visuals: { subjects: [{ name: 'Sigmund Freud', lines: 2 }, { name: 'Paracusia', lines: 3 }] },
  };
  const nightSeeds = Sg.seedsFor(night).join(' | ');
  if (nightSeeds !== 'why do we hear noises | raat baje ki awazein | why do we hear noises in urdu | paracusia | paracusia ki | sigmund freud | raat 3 baje ki | raat baje ki') fail(`seeds (title badla hua) ghalat: ${nightSeeds}`);
  const noEn = Sg.seedsFor({ ...night, script: { ...night.script, title_en: '' } }).join(' | ');
  if (/horror|stories/.test(noEn) || !noEn.startsWith('raat baje ki awazein | paracusia')) fail(`seeds: badle hue title par idea ka angrezi title istemal hua: ${noEn}`);
  // jis suggestion mein video ke apne title ka lafz ho woh aam phrase se upar aata hai
  global.fetch = (url) => Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify(['q', ['true horror stories urdu', 'raat ko awazein kyun aati hain'], [], {}]) });
  try {
    const ranked = (await Sg.lookup(['kuch bhi'], { cache: false, gap: 0, timeout: 40, topic: 'raat baje awazein noises' })).found.map((f) => f.text).join(' | ');
    if (ranked !== 'raat ko awazein kyun aati hain | true horror stories urdu') fail(`video ke apne lafz wala suggestion upar nahi aaya: ${ranked}`);
  } finally {
    global.fetch = real;
  }
  const block = Sg.promptBlock({ found: [{ text: 'kot diji fort history in urdu' }], scripts: { latin: 1, urdu: 0, hindi: 0 }, competitors: [{ title: 'Ek Title', channel: 'Kisi Ka Channel', ratio: 2.9 }] });
  if (!/REAL SEARCHES/.test(block) || !/1\. kot diji fort history in urdu/.test(block) || !/\[2\.9x\] Ek Title — Kisi Ka Channel/.test(block)) fail(`prompt ka hissa ghalat:\n${block}`);
  // prompt tak rasta: searchTerms(video) ke baad prompts.seo usi video ke idea par REAL SEARCHES jorta hai; us se pehle
  // ya kisi doosre idea par nahi (steps/seo.js ki AI wali line aur prompts.seo ka signature is liye waise ke waise hain)
  const P = require('../worker/lib/prompts');
  const pv = { idea: { ...video.idea }, script: { title_working: 'X', promise: 'Is video ka wada', lines: [], chapters: [{ line: 'L1', label: 'Pehla hissa' }, { line: 'L2', label: 'Doosra hissa' }], shorts: [] } };
  const ask = (idea) => P.seo({ idea, script: pv.script, channel: { name: 'Sad e Alvi' } });
  const before = ask(pv.idea);
  await Sg.searchTerms(pv, { channel: {} });
  const after = ask(pv.idea);
  const NONE = /REAL SEARCHES: none could be fetched today/;
  const LIST = /REAL SEARCHES — [^\n]*\n1\. mh370 mystery in urdu\n/;
  if (!NONE.test(before) || LIST.test(before) || !LIST.test(after) || NONE.test(after) || !/TITLES THAT WORKED/.test(after) || LIST.test(ask({ ...pv.idea })) || !NONE.test(Sg.promptFor(null))) fail('talash ka block prompt tak nahi pahuncha / ghalat video par pahuncha');
  for (const k of ['phrases', 'main_pick', 'topic_phrase', 'secondary_phrases', 'titles', 'description', 'learn', 'line_urdu', 'spellings', 'tags', 'topic_urdu', 'topic_hindi', 'hindi_title', 'hindi_description', 'hashtags', 'thumb_texts', 'playlist', 'pinned_comment', 'shorts', 'end_tease']) if (!after.includes(`"${k}":`)) fail(`seo ke prompt mein "${k}" nahi`);
  // thumbnail ab video ki apni tasveeron se (makeThumbs): SEO ka sawal manzar (thumb_scenes) nahi maangta (2026-12-18)
  if (after.includes('"thumb_scenes":')) fail('seo ke prompt mein ab bhi thumb_scenes');
  // phrases ke saath video ka wada aur us ke hisse; har phrase par faisla; title ka qaida (chipka hua phrase title nahi); purana sakht qaida nahi
  for (const must of ['THIS VIDEO (judge every search against it): Is video ka wada', 'ITS PARTS: Pehla hissa · Doosra hissa', 'give every one of them an entry in "phrases"', 'When in doubt, false', 'it does not describe the video', 'A search phrase pasted in the way it was typed is not a title', 'No two titles share three words in a row', 'within its first 40 characters', "EVERY title has two parts joined by ' - ' or ' | ', one part in English and one part in Roman Urdu", 'the small words and, the, of, in, ki, ka, ke, aur are written small inside a title', 'titles is an array of exactly three plain strings: never objects', '"titles":["title 1","title 2","title 3"]', '(a plain string; always fill it in)']) if (!after.includes(must)) fail(`seo ke prompt mein yeh nahi: ${must}`);
  if (/"hindi":\{|Plane Vanished in 1 Second/.test(after)) fail('seo ke prompt mein purani shakal (hindi ka object / sirf angrezi wali misal) reh gayi');
  if (/begins with the main phrase|same words, same order|"main_phrase"/.test(after)) fail('seo ke prompt mein purana qaida (title asal phrase se shuru ho) reh gaya');
  const where = ['4. malaysia plane missing story', 'THIS VIDEO (judge every search against it)', 'ITS PARTS:', 'SEARCHES THIS VIDEO ANSWERS:', 'MAIN PHRASE:', 'TITLES THAT WORKED', 'Audience:', 'Return JSON:'].map((x) => after.indexOf(x));
  if (where.some((x, i) => x < 0 || (i && x <= where[i - 1]))) fail(`seo ke prompt ki tarteeb ghalat (video ka wada phrases ke foran baad hona chahiye): ${where}`);
  const changed = P.seo({ idea: { title_roman: 'Idea Ka Title', title_en: 'The Idea Title', category: 'questions' }, script: { title_working: 'Script Ka Title', title_en: 'The Script Title', title_changed: true, lines: [], chapters: [], shorts: [] }, channel: { name: 'X' } });
  if (!changed.includes('WORKING TITLE: "Script Ka Title" (English: "The Script Title")') || changed.includes('The Idea Title')) fail('seo ke prompt mein script ka angrezi title nahi (idea wala dikha)');
  console.log('seo pro: suggestions — chhanai, darja, waqfa, cache; kachra / 429 / timeout = "kuch nahi mila"; prompt tak rasta');

  // ---- asal phrase sach ho, titles insaan ke likhe hue (lib/seotitles.js): 2026-12-14 ki asli azmaishon wale waqiat
  const Ti = require('../worker/lib/seotitles');
  const chan = { channel: { name: 'Sad e Alvi' } };
  const nightSearch = { found: ['true horror stories pakistan', 'true horror stories urdu', 'raat ke samay bhoot', 'raat ke samay mein bhoot', 'stockwell academy', 'raat 3 baje ki awaz'].map((text, pos) => ({ text, seed: 's', pos })), competitors: [{ title: 'x', channel: 'Stockwell Academy', ratio: 2 }] };
  const no = (list) => list.map((n) => ({ n, delivered: false, why: 'another kind of video' }));
  // pehli azmaish: search ka phrase chhote huroof mein teeno titles mein chipka hua
  const PASTED = ['true horror stories urdu - Raat 3 Baje Ki Khofnak Awazein', 'Raat 3 Baje Ki Awazein aur true horror stories urdu ka sach', 'Kyun Sunai Deti Hai Raat 3 Baje Dastak - true horror stories urdu'];
  // doosri azmaish: dobara mangne par teeno titles sirf angrezi mein ("And Why" samet)
  const ENGLISH = ['Raat 3 Baje Ki Awaaz And Why It Echoes in Empty Rooms', 'Infrasound Waves Create The Ghost Noises You Hear at Night', 'Freud And Jung Explained The Dark Mystery Behind Midnight Knocks'];
  // channel ka andaz: har title mein ek hissa Roman Urdu, ek angrezi, " - " ya " | " se jure
  const GOOD = ['Raat 3 Baje Ki Awazein - Ghost or Brain Trick?', 'Why Do We Hear Noises at 3 AM? - Science Ka Jawab', 'Paracusia Explained | Neend Mein Dastak Kyun Sunai Deti Hai'];
  const TIDY = ['Raat 3 Baje ki Awazein - Ghost or Brain Trick?', 'Why Do We Hear Noises at 3 AM? - Science ka Jawab', 'Paracusia Explained | Neend Mein Dastak Kyun Sunai Deti Hai']; // andar ke "ki", "ka" chhote
  const pick = (d) => Ti.choosePhrase({ d, search: nightSearch, video: night, settings: chan });
  // (1) jis phrase par AI ne "deti hai" nahi kaha woh asal phrase nahi banta; AI ki apni imandar wording banti hai
  const p1 = pick({ phrases: no([1, 2, 3, 4, 5, 6]), main_pick: 2, topic_phrase: 'Raat 3 Baje Ki Awazein' });
  if (p1.main !== 'raat 3 baje ki awazein' || p1.from !== 'ai' || p1.rejected?.text !== 'true horror stories urdu' || !/did not mark/.test(p1.rejected.why) || p1.refused.length !== 6) fail(`jo phrase video nahi deti woh rad nahi hua: ${JSON.stringify(p1)}`);
  // (2) AI ghalti se "deti hai" keh de: phir bhi rad, kyun ke us mein video ke apne mauzu ka koi lafz nahi; channel ka naam kabhi nahi
  const p2 = pick({ phrases: [{ n: 2, delivered: true, why: 'x' }, ...no([1, 3, 4, 5, 6])], main_pick: 2, topic_phrase: 'raat ko awazein kyun aati hain' });
  const p3 = pick({ phrases: [{ n: 5, delivered: 'true', why: 'x' }], main_pick: 5, topic_phrase: 'raat ki awazein' });
  if (p2.from !== 'ai' || !/topic words/.test(p2.rejected?.why || '') || p3.from !== 'ai' || !/channel/.test(p3.rejected?.why || '')) fail(`ghalat "deti hai" / channel ka naam rad nahi hua: ${JSON.stringify([p2, p3])}`);
  // (3) jis suggestion ko video sach mein deti hai (AI ka faisla + video ka apna lafz) woh asal phrase banta hai: chuna hua pehle, warna doosra "deti hai" wala
  const p4 = pick({ phrases: [{ n: 6, delivered: true, why: 'x' }, ...no([1, 2, 3, 4, 5])], main_pick: 6, topic_phrase: 'x y' });
  const p5 = pick({ phrases: [{ n: 6, delivered: true, why: 'x' }, ...no([1, 2, 3, 4, 5])], main_pick: 2, topic_phrase: 'x y' });
  if (p4.main !== 'raat 3 baje ki awaz' || p4.from !== 'youtube' || p4.rejected || p5.main !== 'raat 3 baje ki awaz' || p5.from !== 'youtube' || p5.rejected?.text !== 'true horror stories urdu' || p5.delivered.join() !== 'raat 3 baje ki awaz') fail(`sach wala suggestion asal phrase nahi bana: ${JSON.stringify([p4, p5])}`);
  // (4) AI ki apni wording bhi rad hua phrase ho, ya jawab purani shakal ka ho (faisle ke baghair): script ka apna title
  const p6 = pick({ phrases: no([1, 2, 3, 4, 5, 6]), main_pick: 0, topic_phrase: 'true horror stories urdu' });
  const p7 = pick({ main_phrase: 'true horror stories urdu' });
  if (p6.from !== 'script' || p6.main !== 'raat 3 baje ki awazein' || p7.from !== 'script' || !p7.rejected || pick({ main_phrase: 'Raat Ki Awazein' }).from !== 'ai' || pick({}).from !== 'script') fail(`script wala sahara ghalat: ${JSON.stringify([p6, p7])}`);

  // (5) titles ki jaanch: chhota harf, chipka hua phrase, jo wada video nahi deti, dono zubanein, dohraye hue 3 lafz
  const ctx = { found: nightSearch.found.map((f) => f.text), banned: Ti.bannedRuns({ ...p1, vocab: Ti.vocabulary(night) }) };
  const banned = ctx.banned.map((b) => b.join(' ')).join(' | ');
  if (banned !== 'true horror | true horror stories pakistan | raat ke samay bhoot | raat ke samay mein bhoot | stockwell academy') fail(`mana wade ghalat (video ke apne lafz "raat 3 baje ki awaz" mana nahi hone chahiye): ${banned}`);
  const faults = [PASTED[0], PASTED[1], '3 baje raat ko kya hota hai', 'True Horror Stories - Raat 3 Baje Ki Awazein', 'Stockwell Academy Jaisi Kahani - Raat Ki Dastak', GOOD[0], 'Raat 3 Baje Ki Awaz Kyun Aati Hai? - The Science of Night Noises', 'X', ENGLISH[0], 'Infrasound Waves Create The Ghost Noises - You Hear Them at Night', 'Raat 3 Baje Ki Awazein - Bhoot Ya Dimagh Ka Khel?', GOOD[1], GOOD[2]].map((t) => Ti.titleFault(t, ctx));
  if (!/lower-case/.test(faults[0]) || !/pasted in as it was typed \("true horror stories urdu"\)/.test(faults[1]) || !/lower-case/.test(faults[2]) || !/promises "true horror"/.test(faults[3]) || !/promises "stockwell academy"/.test(faults[4]) || faults[5] || faults[6] || faults[7] !== 'too short' || !/has no " - " or " \| "/.test(faults[8]) || !/no Roman Urdu part/.test(faults[9]) || !/no English part/.test(faults[10]) || faults[11] || faults[12]) fail(`title ki jaanch ghalat: ${JSON.stringify(faults)}`);
  // channel ke apne maane hue titles paas hote hain; doosri azmaish ke teeno angrezi titles rad
  for (const t of ['Sardi Kahan Gayi? - Why Pakistan\'s Winter is Shrinking', 'Sabr Ka Inaam Kya Hai? - What the Quran Says About Patience', 'Hazrat Nuh (AS) ki Kashti - The Story of the Great Flood']) if (Ti.titleFault(t, {})) fail(`channel ka apna title rad ho gaya: ${t} — ${Ti.titleFault(t, {})}`);
  // clickbait / khauf ke lafz (prompts.js BANNED_WORDS) wala title rad, chahe baqi sab theek ho; "Raazi" jaisa lafz nahi
  for (const t of ['239 People Vanished in the Sky - MH370 Ka Raaz | Real Story', 'Shocking Truth of the Kaaba - Kaaba Ki Kahani', "You Won't Believe This - Hazrat Musa Ka Waqia"]) if (!/clickbait \/ fear word/.test(Ti.titleFault(t, {}))) fail(`clickbait wala title rad nahi hua: ${t} — ${Ti.titleFault(t, {})}`);
  if (Ti.titleFault('Allah Se Raazi Raho - Be Content With What You Have', {})) fail('"Raazi" (raaz nahi) wala title rad ho gaya');
  if (ENGLISH.some((t) => !/English part and a Roman Urdu part|all English/.test(Ti.titleFault(t, {})))) fail(`sirf angrezi wale titles rad nahi hue: ${JSON.stringify(ENGLISH.map((t) => Ti.titleFault(t, {})))}`);
  if (!/pasted/.test(Ti.titleFault('Raat Ko kot diji fort Mein Kya Hota Hai - The Story', { found: ['kot diji fort'] })) || Ti.titleFault('Kot Diji Fort Mein Raat Ko Kya Hota Hai - The Story', { found: ['kot diji fort', 'kot diji fort history in urdu'] }) || Ti.sharedRun('MH370 Ka Raaz Kya Hai?', 'Aakhir: MH370 ka raaz khul gaya') !== 'mh370 ka raaz' || Ti.sharedRun(GOOD[0], GOOD[1]) || Ti.sharedRun(GOOD[1], GOOD[2])) fail('chipka hua 3 lafzon ka phrase / dohraye hue 3 lafz nahi pakre gaye');
  const pair = Ti.pickTitles(['Sabr Ka Inaam Kya Hai? - The Full Story', 'Aakhir Sabr Ka Inaam Mil Gaya | A True Story', 'Samandar Ne Kya Wapas Kiya? - What the Ocean Returned'].map((title) => ({ title, by: 'ai' })), { found: [] });
  if (pair.kept.map((k) => k.title).join(' | ') !== 'Sabr Ka Inaam Kya Hai? - The Full Story | Samandar Ne Kya Wapas Kiya? - What the Ocean Returned' || !/repeats three words in a row from another title \("sabr ka inaam"\)/.test(pair.rejected[0]?.why || '')) fail(`dohraya hua title rad nahi hua: ${JSON.stringify(pair)}`);
  // chhoti si safai: title ke andar and / the / of / in / ki / ka / ke / aur chhote; hisse ka pehla lafz jaisa hai
  const tidy = [ENGLISH[0], 'Freud And Jung - The Dark Mystery Of The Night', 'MH370 Ka Raaz | The Story Of A Lost Plane', 'Kya Hua? The Truth Of It: The End', 'RAAT KI AWAZ AUR SACH'].map(Ti.tidyTitle).join(' # ');
  if (tidy !== 'Raat 3 Baje ki Awaaz and Why It Echoes in Empty Rooms # Freud and Jung - The Dark Mystery of the Night # MH370 ka Raaz | The Story of A Lost Plane # Kya Hua? The Truth of It: The End # RAAT ki AWAZ aur SACH') fail(`title ki safai ghalat: ${tidy}`);
  // AI title object ki shakal mein de to bhi us ke asli lafz parhe jate hain ("[object Object]" nahi)
  const shapes = [{ title: 'A B', angle: 'question' }, { text: 'C D' }, { value: 'E F' }, { angle: 'number', headline: 'G H' }, { angle: 'x', t: 'Sab Se Lamba Matn' }, ['I J'], 'K  L', null, 7, {}].map(Ti.titleText).join('|');
  if (shapes !== 'A B|C D|E F|G H|Sab Se Lamba Matn|I J|K L|||') fail(`title ka matn object se ghalat parha gaya: ${shapes}`);

  // (6) poora rasta: AI ne phrase chipka diya → teeno titles rad → AI se EK dafa aur (sirf titles, wajah ke saath) → achhe titles
  const asks = [];
  const again = (titles) => async (req) => {
    asks.push(req);
    return { data: { titles } };
  };
  const d1 = { phrases: [{ n: 6, delivered: true, why: 'x' }, ...no([1, 2, 3, 4, 5])], main_pick: 2, topic_phrase: 'raat 3 baje ki awazein', titles: [...PASTED], secondary_phrases: ['true horror stories pakistan', 'raat ko awazein kyun aati hain'], tags: ['True Horror Stories Urdu', 'paracusia'] };
  await Ti.settle(d1, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  if (d1.titles.join(' | ') !== TIDY.join(' | ') || d1.main_phrase !== 'raat 3 baje ki awaz' || d1.checked.phrase.from !== 'youtube' || d1.checked.titles.asked !== 2 || d1.checked.titles.by.join() !== 'retry,retry,retry' || d1.checked.titles.rejected.length !== 3 || d1.secondary_phrases.join() !== 'raat ko awazein kyun aati hain' || d1.tags.join() !== 'paracusia') fail(`chipke hue titles ke baad ka nateeja ghalat: ${JSON.stringify(d1)}`);
  if (asks.length !== 1 || asks[0].kind !== 'seo' || !asks[0].prompt.includes(`"${PASTED[0]}": starts with a lower-case letter`) || !asks[0].prompt.includes('a search phrase pasted in as it was typed') || !asks[0].prompt.includes('THE MAIN PHRASE (words viewers type for this topic): raat 3 baje ki awaz') || !asks[0].prompt.includes('No two titles share three words in a row') || !asks[0].prompt.includes("EVERY title has two parts joined by ' - ' or ' | '") || !asks[0].prompt.includes('exactly three plain strings') || !/"titles":\[/.test(asks[0].prompt)) fail(`dobara poochhne wala prompt ghalat:\n${asks[0]?.prompt}`);
  // doosri azmaish wala waqia: pehla jawab objects ki shakal mein (achhe titles) → koi rad nahi, dobara sawal nahi
  const calls0 = asks.length;
  const dObj = { topic_phrase: 'raat ki awazein', titles: [{ title: GOOD[0], angle: 'question' }, { angle: 'claim', text: GOOD[1] }, { angle: 'number', headline: GOOD[2] }] };
  await Ti.settle(dObj, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  if (dObj.titles.join(' | ') !== TIDY.join(' | ') || dObj.checked.titles.asked !== 1 || dObj.checked.titles.rejected.length || asks.length !== calls0) fail(`objects ki shakal wale titles nahi parhe gaye: ${JSON.stringify(dObj)}`);
  // objects mein kharab titles: rad hue title apne asli lafzon ke saath likhe jate hain; dobara ke sirf-angrezi titles bhi rad → script ke titles
  const dBad = { topic_phrase: 'raat ki awazein', titles: PASTED.map((title) => ({ title, angle: 'x' })) };
  await Ti.settle(dBad, { video: night, settings: chan, search: nightSearch, ask: again(ENGLISH.map((title) => ({ title }))) });
  const SCRIPT = ['Why Do We Hear Noises at 3 AM? - Raat 3 Baje ki Awazein Kyun Aati Hain?', 'Raat 3 Baje ki Awazein Kyun Aati Hain? | Why Do We Hear Noises at 3 AM?', 'Raat 3 Baje ki Awazein Kyun Aati Hain?'];
  if (dBad.checked.titles.rejected.map((r) => r.title).join(' | ') !== [...PASTED, ...ENGLISH].join(' | ') || /object Object/.test(JSON.stringify(dBad)) || dBad.titles.join(' | ') !== SCRIPT.join(' | ') || dBad.checked.titles.by.join() !== 'script,script,script' || !dBad.checked.titles.rejected.slice(3).every((r) => /English part and a Roman Urdu part|all English/.test(r.why))) fail(`kharab titles (objects) ka nateeja ghalat: ${JSON.stringify(dBad.checked.titles)} → ${JSON.stringify(dBad.titles)}`);
  // dobara bhi chipke hue (ya AI na chale): script ke apne titles, channel ke andaz mein — qadam kabhi fail nahi hota
  const d2 = { phrases: no([1, 2, 3, 4, 5, 6]), main_pick: 0, topic_phrase: 'raat 3 baje ki awazein', titles: [...PASTED] };
  await Ti.settle(d2, { video: night, settings: chan, search: nightSearch, ask: again(PASTED) });
  if (d2.titles.join(' | ') !== SCRIPT.join(' | ') || d2.checked.titles.by.join() !== 'script,script,script' || d2.main_phrase !== 'raat 3 baje ki awazein' || d2.checked.phrase.from !== 'ai') fail(`script ke titles wala sahara ghalat: ${JSON.stringify(d2)}`);
  const d3 = { titles: [GOOD[0], PASTED[1], GOOD[1]], topic_phrase: 'raat ki awazein' };
  await Ti.settle(d3, { video: night, settings: chan, search: nightSearch, ask: async () => { throw new Error('AI masroof'); } });
  if (d3.titles.join(' | ') !== [TIDY[0], TIDY[1], SCRIPT[0]].join(' | ') || d3.checked.titles.by.join() !== 'ai,ai,script') fail(`ek kharab title ki jagah script ka title nahi aaya: ${JSON.stringify(d3)}`);
  // achhe titles par dobara sawal nahi; ajeeb jawab par bhi throw nahi
  const calls = asks.length;
  const d4 = { phrases: [{ n: 6, delivered: true, why: 'x' }], main_pick: 6, titles: [...GOOD] };
  await Ti.settle(d4, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  if (asks.length !== calls || d4.checked.titles.asked !== 1 || d4.checked.titles.by.join() !== 'ai,ai,ai' || d4.titles.join() !== TIDY.join()) fail('achhe titles par bhi AI se dobara poochha gaya');
  // ghalat wada sirf titles mein nahi hota: description ki line, "Is video mein", tags aur hashtag se bhi nikalta hai.
  // Hindi title SIRF tab hat-ta hai jab AI ka pehla title ghalat wade / chipke hue phrase ki wajah se rad hua ho
  const HI = { hindi_title: 'रात 3 बजे की आवाज़ें क्यों आती हैं?', hindi_description: 'इस वीडियो में…' };
  const d5 = { phrases: [{ n: 2, delivered: true, why: 'x' }, ...no([1, 3, 4, 5, 6])], main_pick: 2, topic_phrase: 'raat 3 baje ki awazein', titles: [...GOOD], description: 'true horror stories urdu: raat 3 baje ki awazein ka sach.\nraat ko dastak kyun sunai deti hai, science ka jawab.\n\nSad e Alvi par har hafte nayi kahani.', learn: ['True horror stories Pakistan se', 'Paracusia kya hai'], hashtags: ['#TrueHorrorStories', '#Paracusia', '#UrduDocumentary'], ...HI, tags: ['true horror', 'neend'] };
  await Ti.settle(d5, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  if (d5.description !== 'Raat ko dastak kyun sunai deti hai, science ka jawab.\n\nSad e Alvi par har hafte nayi kahani.' || d5.learn.join() !== 'Paracusia kya hai' || d5.hashtags.join() !== '#Paracusia,#UrduDocumentary' || d5.hindi_title !== HI.hindi_title || d5.hindi_dropped || d5.tags.join() !== 'neend' || d5.main_phrase !== 'raat 3 baje ki awazein' || d5.checked.titles.asked !== 1 || asks.length !== calls) fail(`ghalat wada baqi jawab se nahi nikla (ya achha Hindi title hat gaya): ${JSON.stringify(d5)}`);
  const d6 = { topic_phrase: 'raat ki awazein', titles: [...GOOD], description: 'true horror stories pakistan ka sach.', hindi: { title: 'शीर्षक', description: 'x' }, phrases: no([1]) };
  await Ti.settle(d6, { video: night, settings: chan, search: nightSearch });
  if (d6.description !== 'Raat ko sunai dene wali awazon ki science: paracusia, neend aur dimagh' || !d6.hindi) fail(`description ki sab lines hat jayen to script ka wada nahi aaya / Hindi bila wajah hata: ${JSON.stringify(d6)}`);
  // pehla title sirf chhote harf ya objects ki wajah se rad ho (wada theek) to Hindi rehta hai; ghalat wade par rad ho to hat-ta hai, wajah ke saath
  const d7 = { topic_phrase: 'raat ki awazein', titles: [GOOD[0].toLowerCase(), GOOD[1], GOOD[2]], ...HI };
  await Ti.settle(d7, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  const d8 = { phrases: no([1, 2]), topic_phrase: 'raat ki awazein', titles: ['True Horror Stories - Raat ki Awazein ka Sach', GOOD[1], GOOD[2]], ...HI };
  await Ti.settle(d8, { video: night, settings: chan, search: nightSearch, ask: again(GOOD) });
  if (d7.hindi_title !== HI.hindi_title || T.hindiWhy(d7) || d8.hindi_title !== undefined || !d8.hindi_dropped || !/pehla title rad hua/.test(T.hindiWhy(d8))) fail(`Hindi title ka qaida ghalat: ${JSON.stringify([d7.hindi_title, d8.hindi_title, T.hindiWhy(d8)])}`);
  if ((await Ti.settle(null)) !== null || !(await Ti.settle({}, {})).checked || (await Ti.settle({ titles: 'x', phrases: 'y' }, { video: {}, settings: null, search: null })).checked.phrase.from !== 'script' || (await Ti.settle({ titles: [{ title: 'Sirf Ek' }] }, {})).titles.join() !== 'Sirf Ek') fail('ajeeb jawab par settle ghalat');
  console.log('seo pro: asal phrase sach wala (AI ka faisla + video ka apna lafz; channel ka naam nahi); titles: objects parhe jate hain, chipke hue / chhote harf / sirf angrezi / dohraye hue rad → ek dafa aur → script ke titles; chhote lafz chhote');

  // ---- description, chapters, tags
  const ids = Array.from({ length: 16 }, (_, i) => `L${i + 1}`);
  const settings = { channel: { name: 'Sad e Alvi', handle: '@sadealvi' } };
  const long = {
    ...video,
    script: { ...video.script, lines: ids.map((x) => ({ id: x })), chapters: [{ line: 'L1', label: 'Shuruaat' }, { line: 'L3', label: 'Pehli jagah' }, { line: 'L7', label: 'Doosri jagah' }, { line: 'L11', label: 'Teesri jagah' }, { line: 'L15', label: 'Aakhri baat' }] },
    research: { sources: ['https://en.wikipedia.org/wiki/Kot_Diji_Fort', 'https://example.org/b'] },
    visuals: { ...video.visuals, sources: ['Wikimedia Commons', 'Pixabay'], photo_credits: ['Kot Diji — A. Khan, CC BY-SA 4.0'] },
    render: { timeline: ids.map((x, i) => ({ id: x, start: i * 20, end: i * 20 + 20 })), chapters: '0:00 Purana', music_credit: 'Music: "Dark Fog" Kevin MacLeod (incompetech.com), CC BY 4.0' },
  };
  const d = {
    main_phrase: 'Kot Diji Fort History in Urdu',
    secondary_phrases: ['kot diji fort ki kahani', 'pakistan ki khofnak jagah', 'haunted places in pakistan'],
    description: 'Kot Diji Fort history in Urdu: raat ko yahan <kya> hota hai?\nPakistan ki khofnak jagah aur haunted places in Pakistan ki asal kahani.\n\n\n\nIs qile ki deewaron ke peeche kya hai.\nSad e Alvi par har hafte nayi kahani.',
    learn: ['Kot Diji Fort raat ko band kyun hota hai', 'Mohenjo-daro ka aakhri din', 'Hiran Minar kis ki yaad mein bana'],
    line_urdu: 'کوٹ ڈیجی قلعہ: رات کو یہاں کیا ہوتا ہے؟',
    tags: ['urdu documentary', 'haunted places', 'kot diji fort', 'Kot Diji Fort History In Urdu', 'pakistan, khofnak'],
    spellings: ['khaufnak jagah', 'khofnak jaga', 'kot deji fort'],
    topic_urdu: 'کوٹ ڈیجی قلعہ',
    topic_hindi: 'कोट डीजी किला',
    hashtags: ['#KotDijiFort', 'Urdu Documentary', '#Shorts', '#kotdijifort', '#Pakistan', '#Extra'],
  };
  const plain = T.chaptersBlock(long);
  if (plain !== '00:00 Shuruaat\n00:40 Pehli jagah\n02:00 Doosri jagah\n03:20 Teesri jagah\n04:40 Aakhri baat') fail(`chapters (aam video) ghalat:\n${plain}`);
  // list wali video: har cheez ka apna chapter, us ke waqt par; baqi chapters wahi
  const listed = { ...long, render: { ...long.render, fx: { items: [{ line: 'L3', n: 1, name: 'KOT DIJI FORT', sub: 'Khairpur' }, { line: 'L8', n: 2, name: 'mohenjo-daro', sub: '' }, { line: 'L12', n: 3, name: 'Hiran Minar', sub: 'Sheikhupura' }, { line: 'L99', n: 4, name: 'Ghalat line' }] } } };
  const items = T.chaptersBlock(listed);
  if (items !== '00:00 Shuruaat\n00:40 1. Kot Diji Fort (Khairpur)\n02:20 2. Mohenjo-daro\n03:40 3. Hiran Minar (Sheikhupura)\n04:40 Aakhri baat') fail(`chapters (list wali video) ghalat:\n${items}`);
  if (T.titleCase('MH370 KA RAAZ') !== 'MH370 Ka Raaz' || T.titleCase('lal-shahbaz (qalandar)') !== 'Lal-Shahbaz (Qalandar)') fail('titleCase ghalat');
  const two = T.chaptersBlock({ ...long, render: { ...long.render, fx: { items: listed.render.fx.items.slice(0, 2) } } });
  if (two !== plain) fail('do cheezon wali video list nahi: chapters script ke rehne chahiye');
  const far = T.chapterList({ ...listed, script: { ...long.script, chapters: [{ line: 'L1', label: 'Shuruaat' }] } }).map((c) => `${c.line}:${c.label}`).join(' | ');
  if (far !== 'L1:Shuruaat | L3:1. Kot Diji Fort (Khairpur) | L8:2. Mohenjo-daro | L12:3. Hiran Minar (Sheikhupura)') fail(`cheez ka apna chapter nahi bana: ${far}`);
  // fehrist ke beech ka aur usi naam ka script wala chapter hat jata hai; card ke bare huroof ("RAAT 1:21") aam likhai mein
  const caps = T.chapterList({ ...long, script: { ...long.script, chapters: [{ line: 'L1', label: 'Shuruaat' }, { line: 'L5', label: 'Beech ka hissa' }, { line: 'L14', label: 'Hiran Minar' }, { line: 'L16', label: 'Aakhri baat' }] }, render: { ...long.render, fx: { items: [{ line: 'L3', n: 1, name: 'KOT DIJI FORT', sub: 'RAAT 1:21' }, { line: 'L8', n: 2, name: 'NASA KA RAAZ', sub: 'REUNION, 2015' }, { line: 'L10', n: 3, name: 'HIRAN MINAR' }] } } }).map((c) => c.label).join(' | ');
  if (caps !== 'Shuruaat | 1. Kot Diji Fort (Raat 1:21) | 2. Nasa Ka Raaz (Reunion, 2015) | 3. Hiran Minar | Aakhri baat') fail(`list wali video ke chapters (beech wale / bare huroof) ghalat: ${caps}`);
  // YouTube ka qaida: 00:00 se shuru, kam se kam 3, har chapter kam se kam 10 second (qareeb wala gir jata hai); 3 se kam = koi chapters nahi
  const close = T.chaptersBlock({ ...long, script: { ...long.script, chapters: [{ line: 'L2', label: 'A' }, { line: 'L3', label: 'B' }, { line: 'L5', label: 'C' }, { line: 'L9', label: 'D' }] }, render: { timeline: ids.map((x, i) => ({ id: x, start: i * 4, end: i * 4 + 4 })) } });
  if (close !== '00:00 A\n00:16 C\n00:32 D') fail(`chapters ka qaida (00:00 / 10 second) ghalat:\n${close}`);
  if (T.chaptersBlock({ ...long, script: { ...long.script, chapters: long.script.chapters.slice(0, 2) } }) !== '' || T.chaptersBlock({ render: { chapters: '0:00 X\n1:00 Y' } }) !== '' || T.chaptersBlock({ render: { chapters: '0:00 X\n1:00 Y\n12:30 Z' } }) !== '00:00 X\n01:00 Y\n12:30 Z') fail('teen se kam chapters / purane record ke chapters ghalat');

  const tagsOf = (a) => a.reduce((n, t) => n + T.tagCost(t), 0);
  const hs = T.hashtags(d).join(' ');
  if (hs !== '#KotDijiFort #UrduDocumentary #Pakistan') fail(`hashtags ghalat: ${hs}`);
  const desc = T.description({ d, video: listed, settings });
  const want = ['Kot Diji Fort history in Urdu: raat ko yahan kya hota hai?\nPakistan ki khofnak jagah', 'kahani.\n\nIs qile', d.line_urdu, 'Is video mein:\n• Kot Diji Fort raat ko band kyun hota hai', '00:40 1. Kot Diji Fort (Khairpur)', 'Subscribe: https://youtube.com/@sadealvi', 'Sources:\nhttps://en.wikipedia.org/wiki/Kot_Diji_Fort', 'Footage: Wikimedia Commons, Pixabay', 'Photos (Wikimedia Commons): Kot Diji — A. Khan, CC BY-SA 4.0', long.render.music_credit];
  let at = -1;
  for (const w of want) {
    const i = desc.indexOf(w, at + 1);
    if (i < 0) fail(`description mein yeh nahi (ya tarteeb ghalat): ${JSON.stringify(w)}\n${desc}`);
    at = i;
  }
  if (!desc.startsWith('Kot Diji Fort history in Urdu') || !desc.endsWith(`\n\n${hs}`) || /[<>]/.test(desc) || /undefined|null|\n{3}/.test(desc)) fail(`description ki shakal ghalat:\n${desc}`);
  // bohat lambi: hadd ke andar, aur licence ke credits + hashtags phir bhi poore
  const big = T.description({ d: { ...d, description: 'lambi baat '.repeat(700) }, video: { ...listed, visuals: { ...listed.visuals, photo_credits: Array.from({ length: 60 }, (_, i) => `Tasveer ${i} — Kisi Ka Naam, CC BY-SA 4.0`) } }, settings });
  if (big.length > T.LIMITS.description_keep || big.length > T.LIMITS.description || !big.endsWith(hs) || !big.includes(long.render.music_credit) || !big.includes('Photos (Wikimedia Commons): Tasveer 0') || !big.includes('Sources:\nhttps://en.wikipedia.org') || !big.includes('00:40 1. Kot Diji Fort') || !big.includes('Subscribe: https://')) fail(`lambi description: hadd ${big.length} / credits ya chapters kat gaye`);
  // credits hi bohat lambe hon: phir bhi hadd ke andar, credits aur hashtags poore, upar ka hissa katta hai
  const heavy = { ...listed, research: { sources: Array.from({ length: 6 }, (_, i) => `https://example.org/${i}/${'x'.repeat(690)}`) } };
  const tight = T.description({ d, video: heavy, settings });
  if (tight.length > T.LIMITS.description_keep || !tight.endsWith(hs) || !tight.includes(heavy.research.sources[5]) || !tight.includes(long.render.music_credit) || !tight.includes('00:40 1. Kot Diji Fort') || tight.includes('Sad e Alvi par har hafte')) fail(`lambe credits wali description ghalat (${tight.length}):\n${tight.slice(0, 500)}`);
  // channel ka link: handle @ ke baghair ya poore link ki shakal mein likha ho to bhi sahi
  const linkOf = (handle) => T.channelLink({ channel: { handle } });
  if (linkOf('sadealvi') !== 'https://youtube.com/@sadealvi' || linkOf(' https://www.youtube.com/@Abc ') !== 'https://youtube.com/@Abc' || linkOf('channel/UC123') !== 'https://youtube.com/channel/UC123' || linkOf('') !== '' || T.channelLink(null) !== '') fail('channel ka link ghalat');
  // Hindi ka title + description (ADD LANGUAGE): sirf sahi likhai mein ho to; us mein bhi chapters, credits aur hashtags
  const tr = T.translations({ d: { ...d, hindi: { title: 'कोट डीजी किला: रात को यहाँ क्या होता है?', description: 'इस वीडियो में कोट डीजी किले की <कहानी> है।\nजानिए रात को यहाँ जाना क्यों मना है।' }, english: { title: 'کوٹ ڈیجی', description: 'x' } }, video: listed, settings });
  if (Object.keys(tr).join() !== 'hi' || tr.hi.title !== 'कोट डीजी किला: रात को यहाँ क्या होता है?' || !tr.hi.description.startsWith('इस वीडियो में कोट डीजी किले की कहानी है।\nजानिए') || !tr.hi.description.includes('00:40 1. Kot Diji Fort') || !tr.hi.description.includes('Subscribe: https://youtube.com/@sadealvi') || !tr.hi.description.includes(long.render.music_credit) || !tr.hi.description.endsWith(hs) || tr.hi.description.length > T.LIMITS.description_keep) fail(`Hindi ka title / description ghalat: ${JSON.stringify(tr)}`);
  const en = T.translations({ d: { hindi: { title: 'Roman mein likha hua', description: 'x' }, english: { title: `${'Kot Diji Fort '.repeat(9)}ends here`, description: 'An English line.' } }, video: {}, settings: {} });
  if (Object.keys(en).join() !== 'en' || en.en.title.length > T.LIMITS.title || /\s$/.test(en.en.title) || en.en.description !== 'An English line.') fail(`ghalat likhai wala tarjuma nahi ruka / title hadd se bahar: ${JSON.stringify(en)}`);
  // Hindi ke seedhe fields (prompt yahi mangta hai: hindi_title, hindi_description) aur khaali hone ki wajah, jo log mein jati hai
  const flat = T.translations({ d: { hindi_title: 'रात 3 बजे की आवाज़', hindi_description: 'इस वीडियो में…' }, video: {}, settings: {} });
  const whys = [{}, { hindi_title: '' }, { hindi_title: 'Raat ki awaz' }, { hindi_title: 'रात' }, { hindi_dropped: true }, { hindi: 'रात की आवाज़' }].map(T.hindiWhy);
  if (flat.hi?.title !== 'रात 3 बजे की आवाज़' || flat.hi.description !== 'इस वीडियो में…' || whys[0] !== 'AI ne diya hi nahi' || whys[1] !== 'AI ne khaali chhora' || !/Hindi likhai mein nahi likha: "Raat ki awaz"/.test(whys[2]) || whys[3] || !/hata diya/.test(whys[4]) || whys[5] || !/hindi — — \(AI ne diya hi nahi\)$/.test(T.report({ translations: {} }, { d: {} })[5]) || !T.translations({ d: { hindi: 'रात की आवाज़' }, video: {}, settings: {} }).hi) fail(`Hindi ke fields / khaali hone ki wajah ghalat: ${JSON.stringify([flat, whys])}`);
  // chapter ke naam description mein saade huroof mein ("Lehreiñ" → "Lehrein"); Urdu / Hindi likhai nahi chhedi jati
  const oddNames = T.chaptersBlock({ ...long, script: { ...long.script, chapters: [{ line: 'L1', label: 'Shuruaat' }, { line: 'L3', label: 'Infrasound: Ghair-Marai Lehreiñ' }, { line: 'L7', label: 'Qila—e—Moallā ‘Khās’' }, { line: 'L11', label: 'قلعہ کی کہانی' }] } });
  if (oddNames !== "00:00 Shuruaat\n00:40 Infrasound: Ghair-Marai Lehrein\n02:00 Qila-e-Moalla 'Khas'\n03:20 قلعہ کی کہانی") fail(`chapter ke naam saade huroof mein nahi: ${oddNames}`);

  const tg = T.tags({ d, video: long, settings });
  const low = tg.map((t) => t.toLowerCase());
  // tarteeb: asal phrase → doosre hijje (tags ka asal kaam) → Urdu / Hindi likhai → doosre phrases → AI ke tags → cheezon ke naam → channel
  if (tg.slice(0, 7).join(' | ') !== `Kot Diji Fort History in Urdu | khaufnak jagah | khofnak jaga | kot deji fort | ${d.topic_urdu} | ${d.topic_hindi} | kot diji fort ki kahani` || T.tags({ d: { main_phrase: 'x', tags: ['a', 'ab', 'x'.repeat(90)] }, video: {}, settings: {} }).join('|') !== `ab|${'x'.repeat(60)}`) fail(`tags ki tarteeb / safai ghalat: ${tg.join(' | ')}`);
  if (tg[0] !== 'Kot Diji Fort History in Urdu' || tg.indexOf('urdu documentary') < 7 || tg[tg.length - 1] !== 'Sad e Alvi' || new Set(low).size !== tg.length || tg.some((t) => /[,#"<>]/.test(t)) || !tg.includes('pakistan khofnak') || !tg.includes('khofnak jaga') || !tg.includes(d.topic_urdu) || !tg.includes(d.topic_hindi) || !tg.includes('Mohenjo-daro')) fail(`tags ghalat: ${tg.join(' | ')}`);
  if (T.tagCost('ab cd') !== 8 || T.tagCost('abcd') !== 5 || tagsOf(tg) > T.LIMITS.tags_keep) fail(`tags ki ginti ghalat: ${tagsOf(tg)}`);
  const many = T.tags({ d: { ...d, tags: Array.from({ length: 80 }, (_, i) => `bahut lamba tag number ${i} jo jagah leta hai`), spellings: Array.from({ length: 8 }, (_, i) => `khofnak jagah ka hijja ${i}`) }, video: long, settings });
  if (tagsOf(many) > T.LIMITS.tags_keep || tagsOf(many) > T.LIMITS.tags || many[0] !== 'Kot Diji Fort History in Urdu' || many[many.length - 1] !== 'Sad e Alvi' || !many.includes('khofnak jagah ka hijja 0') || !many.includes(d.topic_urdu) || !many.includes(d.topic_hindi)) fail(`bohat tags: hadd ${tagsOf(many)} / zaroori tag kat gaye: ${many.join(' | ')}`);

  // purana record / adhoora AI jawab: naye fields ke baghair bhi wohi purani cheezein, koi "undefined" nahi, koi throw nahi
  const old = T.description({ d: { description: 'Purani line', hashtags: ['#A', '#B', '#C', '#D'] }, video: { render: { chapters: '0:00 X\n1:00 Y\n2:30 Z' } }, settings: { channel: {} } });
  if (old !== 'Purani line\n\n00:00 X\n01:00 Y\n02:30 Z\n\nAisi aur videos ke liye channel Subscribe karein.\n\n#A #B #C') fail(`purane record ki description ghalat:\n${old}`);
  const st = T.searchTerms({ d: { main_phrase: 'Kot Diji Fort  History' }, search: { found: [{ text: 'kot diji fort history', seed: 's', pos: 0, score: 9 }] } });
  if (st.main !== 'kot diji fort history' || st.from !== 'youtube' || st.found[0].score !== undefined || T.searchTerms({ d: { main_phrase: 'apna phrase' }, search: { found: [] } }).from !== 'ai') fail(`search_terms ghalat: ${JSON.stringify(st)}`);
  const none = T.proFields({ d: {}, video: {}, settings: {}, search: null });
  if (none.tags.length || none.hashtags.length || none.search_terms.main !== '' || none.search_terms.found.length || none.learn.length || Object.keys(none.translations).length || T.chapterList({}).length || T.description({ d: null, video: null, settings: null }) !== 'Aisi aur videos ke liye channel Subscribe karein.') fail(`khaali jawab par ghalat: ${JSON.stringify(none)}`);
  if (require('../worker/steps/seo').buildDescription({ d, video: listed, settings }) !== desc) fail('seo.buildDescription aur seotext.description alag hain');

  // poore flow ka record: purane naam sab maujood, naye saath. Yahan robot ka apna matn parkha jata hai: is se pehle ka
  // koi test title / description badal chuka ho to woh ab dobara banne par rehta hai (lib/seokeep.js; neeche seoKeep)
  const stored = await S.getVideo(id);
  const v = { ...stored, seo: { ...stored.seo, titles: stored.seo.auto_titles || stored.seo.titles, description: stored.seo.auto_description ?? stored.seo.description } };
  const seo = v.seo;
  for (const k of ['titles', 'chosen_title', 'description', 'tags', 'hashtags', 'playlist', 'pinned_comment', 'thumbnails', 'chosen_thumb', 'shorts', 'end_tease']) if (seo[k] == null) fail(`poore flow ke seo mein "${k}" nahi`);
  if (seo.search_terms?.main !== 'hazrat yusuf ka khwab' || seo.search_terms.found.length !== 4 || seo.tags[0] !== 'hazrat yusuf ka khwab' || !seo.tags.includes('surah yusuf ki kahani') || seo.tags.some((t) => /mh370/i.test(t)) || seo.tags[seo.tags.length - 1].toLowerCase() !== 'sadaa-e-alvi' || tagsOf(seo.tags) > T.LIMITS.tags_keep || seo.hashtags.length !== 3 || seo.learn.length !== 3 || seo.search_terms.from !== 'ai' || seo.learn[0] !== 'Hazrat Yusuf (AS) ne kya khwab dekha' || !/\p{Script=Devanagari}/u.test(seo.translations?.hi?.title || '') || !seo.translations.hi.description.endsWith('#HazratYusuf #IslamicVideo #Islam') || seo.translations.en) fail(`poore flow ka seo ghalat: ${JSON.stringify({ st: seo.search_terms, tags: seo.tags, hashtags: seo.hashtags, learn: seo.learn, tr: seo.translations })}`);
  const credit = '\nSources:\nSurah Yusuf 12:4\nSahih Bukhari 1 (Sahih)\nTafsir Ibn Kathir\nIbn Kathir, Qasas al-Anbiya\nhttps://en.wikipedia.org/wiki/Joseph_in_Islam\n' + `${T.QURAN_CREDIT}\n`; // phir AI tasveeron ki line (MOCK video mein AI ke manzar hain) aur NO_HOLY_PICTURE
  if (!seo.description.startsWith('Hazrat Yusuf (AS) ka khwab Quran mein') || !/Is video mein:\n• /.test(seo.description) || !/\n00:00 Ek khwab\n/.test(seo.description) || !seo.description.includes('\nحضرت یوسف علیہ السلام کا خواب') || !seo.description.includes(credit) || !seo.description.includes(`\n${T.NO_HOLY_PICTURE}\n`) || !seo.description.includes('AI se bani khayali tasveerein') || !seo.description.endsWith('#HazratYusuf #IslamicVideo #Islam') || /KA RAAZ|Mystery/i.test(seo.description) || seo.description.length > T.LIMITS.description_keep || seo.category_id !== '27') fail(`poore flow ki description ghalat:\n${seo.description}`);
  // poore flow mein jaanch ka nateeja record par; aur log ki woh lines jin se asli run ka SEO us ke log se parkha ja sake
  if (seo.title_notes?.asked !== 1 || seo.title_notes.by.join() !== 'ai,ai,ai' || seo.search_terms.delivered.length !== 0 || seo.search_terms.rejected !== null || !seo.titles[0].includes('Hazrat Yusuf (AS)') || seo.titles.some((t) => Ti.titleFault(t, { found: seo.search_terms.found.map((f) => f.text) }))) fail(`poore flow mein titles / phrase ki jaanch ka nateeja ghalat: ${JSON.stringify({ notes: seo.title_notes, st: seo.search_terms })}`);
  const rep = T.report(seo, { d: { line_urdu: 'اردو کا جملہ' }, video: v });
  if (rep.length !== 6 || rep.some((l) => l.length > 360 || /\n/.test(l)) || !rep[0].includes('1: Hazrat Yusuf (AS) ka khwab Quran mein') || !rep[1].startsWith('seo: description — 2: ') || !rep[2].includes('اردو کا جملہ') || !rep[2].includes('Surah Yusuf ki ayat kya kehti hai') || !rep[3].includes('00:00 Ek khwab | ') || !rep[4].startsWith(`seo: tags (${seo.tags.length}, `) || !rep[4].endsWith(seo.tags.join(', ')) || !rep[5].includes('#HazratYusuf #IslamicVideo #Islam') || !/\p{Script=Devanagari}/u.test(rep[5])) fail(`log ki lines ghalat:\n${rep.join('\n')}`);
  const longRep = T.report({ description: `${'lamba '.repeat(120)}\ndoosri line`, tags: [], hashtags: [] }, {});
  if (longRep[0].length !== 360 || !longRep[0].endsWith('…') || !longRep[1].endsWith('doosri line') || T.report(null).length !== 6) fail('log ki lambi line nahi kati / khaali record par ghalat');
  console.log(`seo pro: description ${seo.description.length} huroof (chapters ${T.chaptersBlock(v).split('\n').length}), tags ${seo.tags.length} (${tagsOf(seo.tags)}/${T.LIMITS.tags} huroof), list wali video ke chapters, purana record, log ki lines`);
  await uploadKit(S, v, listed);
  await seoKeep(S, id);
}

/**
 * Upload guide (lib/uploadkit.js) — isi block ka doosra hissa. Har video ke liye YouTube Studio ke qadam tarteeb se:
 * ids kabhi na badlein (tick inhi se yaad rehte hain), har qadam mein paste karne ka matn / file wohi ho jo record
 * mein hai, YouTube ki har baat ke saath us ka safha (src) ho, kisi hint mein views / rank ka wada na ho, guide wohi
 * kahe jo channel abhi kar sakta hai (Advanced features / phone verify ke tick se pehle aur baad), purani checklist
 * ke 7 tick naye qadmon par lagein, ek dafa wali settings tick ke baad "done" aayein, Shorts na hon / record purana
 * ho / files hat chuki hon / akeli Short ho to bhi naqsha bane, aur API ise video ke saath de.
 */
async function uploadKit(S, rec, listed) {
  const K = require('../worker/lib/uploadkit');
  const fail = (m) => {
    throw new Error(`upload guide: ${m}`);
  };
  const stored = await S.getSettings();
  const settings = { ...stored, channel: { ...stored.channel, handle: '' } }; // naya channel: koi tick nahi, handle abhi nahi likha (default handle 2026-12-18 se laga hai)
  const ready = { ...settings, video: { ...settings.video, synthetic_label: false }, youtube: { ...settings.youtube, setup_done: ['ch-phone', 'ch-advanced'] } }; // phone verify + Advanced features on
  const gh = (n, name) => `/gh/${n}.abcdef0123456789/videos/${rec.id}/${name}?v=1`;
  const full = {
    ...rec,
    date: '2026-12-20',
    render: { ...rec.render, final_url: gh(11, 'final.mp4'), size_mb: 126, srt_url: gh(12, 'captions-ur.srt'), shorts: [0, 1, 2].map((i) => ({ ...rec.render.shorts[i % rec.render.shorts.length], url: gh(20 + i, `short-${i + 1}.mp4`), duration: i === 2 ? 75 : 45 })) },
    seo: { ...rec.seo, chosen_title: 2, chosen_thumb: 1, thumbnails: [1, 2, 3].map((n) => ({ url: gh(30 + n, `thumb-${n}.jpg`), text: `HOOK ${n}` })), shorts: [0, 1, 2].map((i) => rec.seo.shorts[i % rec.seo.shorts.length]) },
    youtube: { mode: 'manual', shorts: [] },
  };
  const morning = { now: '2026-12-20T05:00:00Z' }; // 10:00 PKT: video (19:00) aur Shorts (13:00, 21:30) se pehle
  const g = K.uploadGuide(full, ready, morning);
  const ids = g.steps.map((s) => s.id);
  const idsOf = (guide) => guide.steps.map((s) => s.id).join(' ');
  const byId = (guide, id) => guide.steps.find((s) => s.id === id);
  const val = (guide, id, kind = 'copy') => byId(guide, id)?.items.find((x) => x.kind === kind)?.[kind === 'copy' || kind === 'pick' ? 'text' : 'url'];
  if (!g.ready || g.v !== K.GUIDE_V || g.video_id !== rec.id || g.ticks.browser !== `dx-kit-${rec.id}` || g.ticks.settings !== 'youtube.setup_done' || !g.can.advanced || !g.can.custom_thumbnail) fail(`sar ghalat: ${JSON.stringify({ ...g, steps: 0 })}`);

  // har qadam ki shakal; YouTube ki baat wale har qadam ke saath YouTube ka safha; kisi hint mein wada nahi
  const groupIds = g.groups.map((x) => x.id);
  const PROMISE = /guarantee|pakka|viral|views (aayenge|milenge|barhenge|ayenge|badhenge)|rank (karegi|karega|hogi|hoga|ho jayegi)|trending par|zaroor (dekhenge|aayenge)|100x|top par/i;
  const OWN = ['ch-handle', 'file', 'uploaded']; // dashboard ke apne qadam: in mein YouTube ki koi baat nahi
  const shape = (guide) => {
    for (const s of guide.steps) {
      if (!/^[a-z][a-z0-9-]*$/.test(s.id) || !guide.groups.some((x) => x.id === s.group) || !s.title || !s.hint || /\n/.test(s.hint) || s.hint.length > 300 || !Array.isArray(s.items) || !['browser', 'settings', 'auto'].includes(s.save)) fail(`qadam ki shakal ghalat: ${JSON.stringify(s)}`);
      if ((s.save !== 'browser') !== (typeof s.done === 'boolean') || (s.once && s.group !== 'setup') || (s.group === 'setup' && !s.once)) fail(`qadam ka tick / group ghalat: ${JSON.stringify(s)}`);
      for (const it of s.items) if (!['copy', 'file', 'link', 'pick'].includes(it.kind) || !it.label || !(it.kind === 'copy' || it.kind === 'pick' ? it.text : it.url)) fail(`qadam "${s.id}" ki cheez khaali / ghalat: ${JSON.stringify(it)}`);
      if (!Array.isArray(s.src) || s.src.some((u) => !/^https:\/\/support\.google\.com\/youtube\/answer\/\d+$/.test(u)) || (s.src.length === 0) !== OWN.includes(s.id)) fail(`qadam "${s.id}" ke saath YouTube ka safha nahi (ya ghalat): ${JSON.stringify(s.src)}`);
      if (PROMISE.test(`${s.title} ${s.hint} ${s.items.map((x) => x.label).join(' ')}`)) fail(`qadam "${s.id}" mein views / rank ka wada: ${s.hint}`);
    }
  };
  shape(g);
  if (g.steps.some((s) => s.missing)) fail(`poore record par kisi qadam ko missing kaha: ${g.steps.filter((s) => s.missing).map((s) => s.id)}`);
  if (new Set(ids).size !== ids.length || new Set(groupIds).size !== groupIds.length || groupIds.join() !== K.GROUPS.map((x) => x.id).join()) fail(`ids / groups dohraye ya be-tarteeb: ${ids.join(' ')} | ${groupIds.join(' ')}`);
  // ids: yeh list badle to purane tick kho jate hain — naya qadam jorna theek hai, naam badalna nahi
  const WANT = 'ch-handle ch-phone ch-advanced ch-audience ch-defaults ch-country file studio title description thumbnail playlist audience altered tags language category comments leave captions endscreen checks visibility uploaded pin lang-hi ab-test day-one short-1 short-2 short-3';
  if (ids.join(' ') !== WANT) fail(`qadmon ki ids / tarteeb badal gayi:\n  ab:    ${ids.join(' ')}\n  pehle: ${WANT}`);
  if (g.steps.filter((s) => s.optional).map((s) => s.id).join(' ') !== 'leave endscreen lang-hi ab-test') fail(`optional qadam badal gaye: ${g.steps.filter((s) => s.optional).map((s) => s.id).join(' ')}`);
  for (const [i, list] of Object.entries(g.legacy)) if (!list.length || list.some((x) => !ids.includes(x) || byId(g, x).save !== 'browser')) fail(`purani checklist ki line ${i} ka qadam nahi mila: ${list}`);
  if (Object.keys(g.legacy).join() !== '0,1,2,3,4,5,6') fail('purani checklist ki 7 lines poori nahi');

  // paste / download wohi jo record mein hai; chunne wale option wohi jo YouTube ke safhon par likhe hain
  const seen = { title: val(g, 'title'), description: val(g, 'description'), tags: val(g, 'tags'), playlist: val(g, 'playlist'), pin: val(g, 'pin'), hindi: val(g, 'lang-hi'), file: val(g, 'file', 'file'), thumbnail: val(g, 'thumbnail', 'file'), captions: val(g, 'captions', 'file'), visibility: val(g, 'visibility', 'pick'), audience: val(g, 'audience', 'pick'), altered: val(g, 'altered', 'pick'), language: val(g, 'language', 'pick'), category: val(g, 'category', 'pick'), comments: val(g, 'comments', 'pick'), tests: byId(g, 'ab-test').items.filter((x) => x.kind === 'file').map((x) => x.url).join() };
  const want = { title: full.seo.titles[2], description: full.seo.description, tags: full.seo.tags.join(', '), playlist: full.seo.playlist, pin: full.seo.pinned_comment, hindi: full.seo.translations.hi.title, file: full.render.final_url, thumbnail: full.seo.thumbnails[1].url, captions: full.render.srt_url, visibility: 'Schedule → Dec 20, 2026 · 7:00 PM (Pakistan time)', audience: "No, it's not 'Made for Kids'", altered: 'Yes', language: 'Urdu', category: 'Education', comments: 'On', tests: full.seo.thumbnails.map((t) => t.url).join() };
  for (const k of Object.keys(want)) if (seen[k] !== want[k]) fail(`"${k}" ka matn / file record wala nahi:\n  ${JSON.stringify(seen[k])}\n  ${JSON.stringify(want[k])}`);
  if (byId(g, 'lang-hi').items.find((x) => x.label === 'Hindi description')?.text !== full.seo.translations.hi.description || val(g, 'lang-hi', 'pick') !== 'Hindi → "Title and description" → Add') fail('Hindi description record wali nahi / rasta ghalat');

  // NAYA CHANNEL (koi tick nahi): guide woh nahi kehti jo channel abhi kar nahi sakta — comment sirf likhna (pin nahi),
  // A/B test / doosri zuban / Shorts ka Related video nahi, thumbnail se pehle phone verify, chapters ka sach
  const fresh = K.uploadGuide(full, settings, morning);
  shape(fresh);
  if (fresh.can.advanced || fresh.can.custom_thumbnail || idsOf(fresh) !== WANT.replace(' lang-hi ab-test', '')) fail(`naye channel ki guide ghalat: ${JSON.stringify(fresh.can)} ${idsOf(fresh)}`);
  if (byId(fresh, 'pin').title !== 'Post the first comment' || /More → Pin/.test(byId(fresh, 'pin').hint) || byId(g, 'pin').title !== 'Pin the comment' || !/More → Pin/.test(byId(g, 'pin').hint) || val(fresh, 'pin') !== full.seo.pinned_comment) fail('pin wala qadam Advanced features ke tick ke mutabiq nahi');
  if (!/phone number verify/.test(byId(fresh, 'thumbnail').hint) || /phone/.test(byId(g, 'thumbnail').hint) || val(fresh, 'thumbnail', 'file') !== full.seo.thumbnails[1].url) fail('thumbnail wala qadam phone verify ke tick ke mutabiq nahi');
  if (!/chapters tab bante hain/.test(byId(fresh, 'description').hint) || /chapters tab/.test(byId(g, 'description').hint) || !/00:00 /.test(full.seo.description)) fail('description ke hint mein chapters ka sach nahi');
  if (byId(fresh, 'short-1').items.some((x) => x.kind === 'pick' && /Related video/.test(x.label)) || /Related video/.test(byId(fresh, 'short-1').hint) || byId(fresh, 'short-1').src.length !== 1) fail('naye channel par Shorts ka Related video dikha');
  const onlyPhone = K.uploadGuide(full, { ...settings, youtube: { ...settings.youtube, setup_done: ['ch-phone'] } }, morning);
  if (!onlyPhone.can.custom_thumbnail || onlyPhone.can.advanced || byId(onlyPhone, 'ab-test') || /phone/.test(byId(onlyPhone, 'thumbnail').hint)) fail('sirf phone verify wali guide ghalat');

  // title ka hint: "log yeh likhte hain" sirf tab, jab phrase YouTube ke suggestions se ho aur title mein maujood ho
  // (nakli SEO ka phrase AI ka hai: yahan YouTube ka suggestion maan kar)
  const typedTitle = { ...full, seo: { ...full.seo, chosen_title: 0, search_terms: { ...full.seo.search_terms, main: 'hazrat yusuf ka khwab', from: 'youtube' }, titles: ['Hazrat Yusuf Ka Khwab - The Dream That Came True', ...full.seo.titles.slice(1)] } };
  const hintOf = (video) => byId(K.uploadGuide(video, ready, morning), 'title').hint;
  if (!hintOf(typedTitle).includes('"hazrat yusuf ka khwab"') || hintOf(full) !== 'Title ke khane mein yeh paste karein.' || hintOf({ ...typedTitle, seo: { ...typedTitle.seo, search_terms: { ...typedTitle.seo.search_terms, from: 'ai' } } }) !== 'Title ke khane mein yeh paste karein.') fail(`title ka hint ghalat: ${hintOf(typedTitle)} | ${hintOf(full)}`);
  // Altered content: har video ka sach — Settings ka label on ho, ya video ke andar AI ki tasveer ho → Yes; warna No.
  // (package B, 2026-12-18: video ke manzar AI se bante hain, is liye check ki MOCK video par bhi Yes)
  const yes1 = K.uploadGuide(full, { ...ready, video: { ...ready.video, synthetic_label: true } }, morning);
  const yes2 = K.uploadGuide({ ...full, visuals: { lines: [{ id: 'L1', source: 'Pixabay', shots: [{ source: 'fal', credit: 'AI image' }] }] } }, ready, morning);
  const real = K.uploadGuide({ ...full, visuals: { lines: [{ id: 'L1', source: 'Wikimedia Commons', credit: 'A. Khan, CC BY-SA 4.0', shots: [{ source: 'Pixabay', credit: 'Pixabay' }] }] }, seo: { ...full.seo, thumbnails: full.seo.thumbnails.map((t) => ({ ...t, ai: true })) } }, ready, morning);
  if (val(yes1, 'altered', 'pick') !== 'Yes' || val(yes2, 'altered', 'pick') !== 'Yes' || val(real, 'altered', 'pick') !== 'No' || !/^Yes chunein/.test(byId(yes1, 'altered').hint) || !/^No chunein/.test(byId(real, 'altered').hint) || !/^Yes chunein/.test(byId(g, 'altered').hint)) fail('Altered content ka jawab ghalat (AI thumbnail se Yes nahi banta; video ke andar ki AI tasveer se banta hai)');

  // waqt guzar jaye to "abhi"; teesra Short agle din
  const night = K.uploadGuide(full, ready, { now: '2026-12-20T17:00:00Z' }); // 22:00 PKT
  // Shorts video ke BAAD (2026-12-18): video 7 PM → pehli Short 9:30 PM; video ka waqt guzar gaya ho to abhi ke baad se
  if (val(night, 'visibility', 'pick') !== 'Public' || byId(night, 'short-1').title !== 'Short 1 · Dec 21, 2026 · 1:00 PM' || byId(g, 'short-1').title !== 'Short 1 · Dec 20, 2026 · 9:30 PM' || byId(g, 'short-2').title !== 'Short 2 · Dec 21, 2026 · 1:00 PM' || byId(g, 'short-3').title !== 'Short 3 · Dec 21, 2026 · 9:30 PM' || byId(night, 'short-3').title !== 'Short 3 · Dec 22, 2026 · 1:00 PM') fail(`waqt ghalat: ${val(night, 'visibility', 'pick')} | ${byId(night, 'short-1').title} | ${g.steps.filter((s) => s.group === 'shorts').map((s) => s.title).join(' | ')}`);
  // Shorts: file, title aur description record se; "Related video" = lambi video ka title; 1 minute se lamba ho to khabardar
  const s1 = byId(g, 'short-1');
  const s3 = byId(g, 'short-3');
  if (s1.save !== 'auto' || s1.done || s1.index !== 0 || val(g, 'short-1', 'file') !== full.render.shorts[0].url || s1.items.filter((x) => x.kind === 'copy' && x.label !== 'Tags').map((x) => x.text).join('|') !== `${full.seo.shorts[0].title}|${full.seo.shorts[0].description}` || s1.items.find((x) => x.kind === 'pick' && /Related video/.test(x.label))?.text !== full.seo.titles[2] || !s1.items.some((x) => x.label === 'Audience') || !s1.items.some((x) => x.label === 'Playlists')) fail(`Short ka qadam ghalat: ${JSON.stringify(s1)}`);
  if (/1 minute/.test(s1.hint) || !/1 minute se lamba/.test(s3.hint) || !s3.src.some((u) => /15424877$/.test(u)) || s1.src.some((u) => /15424877$/.test(u))) fail('1 minute se lambe Short ki khabardari ghalat');
  const up = K.uploadGuide({ ...full, youtube: { mode: 'manual', url: 'https://youtu.be/abc12345', shorts: [{ manual_url: 'done' }] } }, ready, morning);
  if (!byId(up, 'uploaded').done || byId(g, 'uploaded').done || byId(g, 'uploaded').items.length || val(up, 'uploaded', 'link') !== 'https://youtu.be/abc12345' || !byId(up, 'short-1').done || byId(up, 'short-2').done) fail('link save hone / Short done hone ke baad naqsha nahi badla');

  // ek dafa wali settings: tick (settings.youtube.setup_done) ke baad done; handle likhne par khud done
  const onceIds = fresh.steps.filter((s) => s.once && s.save === 'settings').map((s) => s.id);
  const ticked = K.uploadGuide(full, { ...settings, channel: { ...settings.channel, handle: '@sadealvi' }, youtube: { ...settings.youtube, setup_done: onceIds } }, morning);
  if (onceIds.join(' ') !== 'ch-phone ch-advanced ch-audience ch-defaults ch-country' || fresh.left.setup !== 6 || g.left.setup !== 4 || byId(fresh, 'ch-handle').done || byId(fresh, 'ch-handle').save !== 'auto' || ticked.left.setup !== 0 || ticked.steps.some((s) => s.once && !s.done) || idsOf(ticked) !== WANT) fail(`ek dafa wali settings ka tick nahi chala: ${onceIds.join(' ')} | ${fresh.left.setup} → ${ticked.left.setup}`);
  // tick ka rasta: PUT /api/settings { youtube: { setup_done } } — baqi settings salamat, guide mein done
  const before = await S.getSettings();
  await apiCall('PUT', '/api/settings', { youtube: { setup_done: ['ch-phone'] } });
  const after = await S.getSettings();
  const viaApi = await apiCall('GET', `/api/videos/${rec.id}`);
  await S.saveSettings({ youtube: { setup_done: before.youtube.setup_done || [] } });
  if (after.youtube.mode !== before.youtube.mode || after.channel.name !== before.channel.name || !viaApi.guide.steps.find((s) => s.id === 'ch-phone').done || viaApi.guide.steps.find((s) => s.id === 'ch-advanced').done || !viaApi.guide.can.custom_thumbnail || viaApi.guide.can.advanced) fail('settings.youtube.setup_done ka tick API se nahi laga / doosri settings badal gayin');

  // list wali video: wohi qadam (us ke chapters description mein hain); Shorts ke baghair: Shorts ka hissa hi nahi
  const lg = K.uploadGuide({ ...full, render: { ...full.render, fx: { ...full.render.fx, items: listed.render.fx.items } } }, ready, morning);
  if (idsOf(lg) !== WANT) fail('list wali video ke qadam alag ho gaye');
  const noShorts = K.uploadGuide({ ...full, render: { ...full.render, shorts: [] }, seo: { ...full.seo, shorts: [] } }, ready, morning);
  if (noShorts.steps.some((s) => s.group === 'shorts') || noShorts.groups.some((x) => x.id === 'shorts') || idsOf(noShorts) !== WANT.replace(/ short-\d/g, '')) fail(`Shorts ke baghair wali video ka naqsha ghalat: ${idsOf(noShorts)}`);

  // purana record (naye fields, captions, settings ke baghair) aur hati hui files: naqsha phir bhi bane, wajah ke saath
  const blob = 'https://x.public.blob.vercel-storage.com/videos/20261208-0d4f';
  const old = K.uploadGuide({ id: '20261208-0d4f', date: '2026-12-08', seo: { titles: ['Purana Title'], description: 'Purani description', tags: ['a', 'b c'], hashtags: [], playlist: 'P', pinned_comment: 'C?', thumbnails: [{ url: `${blob}/thumb-1.jpg`, text: 't' }], shorts: [] }, render: { final_url: `${blob}/final.mp4`, shorts: [{ url: `${blob}/short-1.mp4`, title_roman: 'Purana Short' }] } }, undefined, morning);
  if (!old.ready || idsOf(old) !== WANT.replace(' lang-hi ab-test', '').replace(' short-2 short-3', '') || val(old, 'title') !== 'Purana Title' || byId(old, 'title').hint !== 'Title ke khane mein yeh paste karein.' || /chapters/.test(byId(old, 'description').hint) || val(old, 'tags') !== 'a, b c' || val(old, 'thumbnail', 'file') !== `${blob}/thumb-1.jpg` || byId(old, 'captions').missing !== 'No captions file' || byId(old, 'captions').items.length || val(old, 'short-1') !== 'Purana Short #Shorts' || byId(old, 'short-1').title !== 'Short 1' || val(old, 'visibility', 'pick') !== 'Public' || val(old, 'altered', 'pick') !== 'No' || /undefined|null|NaN/.test(JSON.stringify(old.steps))) fail(`purane record ka naqsha ghalat: ${JSON.stringify(old.steps)}`);
  const gone = K.uploadGuide({ ...full, files_deleted_at: '2026-12-25T00:00:00Z', render: { ...full.render, final_url: '', srt_url: '', shorts: full.render.shorts.map((s) => ({ ...s, url: '' })) } }, ready, morning);
  if (byId(gone, 'file').missing !== 'Video file deleted (Storage)' || byId(gone, 'file').items.length || byId(gone, 'short-1').missing !== 'Short file deleted (Storage)' || byId(gone, 'captions').missing !== 'Captions file deleted (Storage)') fail('hati hui files ki wajah nahi batayi');
  const empty = K.uploadGuide({ id: 'x-1', seo: null }, settings);
  if (empty.ready || empty.steps.length || !empty.why || K.uploadGuide(null, null).ready) fail('SEO ke baghair wali video par naqsha ban gaya');
  // jis cheez ka matn hi nahi (playlist, pin wala comment, tags) us ka qadam nahi banta; description na ho to wajah
  const bare = K.uploadGuide({ ...full, seo: { ...full.seo, playlist: '', pinned_comment: ' ', tags: [], description: '' } }, ready, morning);
  if (['playlist', 'pin', 'tags'].some((x) => byId(bare, x)) || byId(bare, 'description').missing !== 'No description' || byId(bare, 'description').items.length) fail('khaali matn wale qadam ghalat');
  // playlist (owner, 2026-12-17: "ya na ho har video mai alg playlist aye"): har category paanch pakki playlists mein se ek
  // mein; purane record par AI ka apna naam ("Ajeeb mulk, ajeeb qanoon") guide mein pakke naam se badalta hai; anjaan
  // category par record wala naam
  const CAT = require('../worker/lib/categories');
  if (CAT.PLAYLISTS.length !== 8 || new Set(CAT.CATEGORIES.map((c) => CAT.playlistOf(c.id))).size !== 8 || CAT.CATEGORIES.some((c) => !CAT.PLAYLISTS.includes(CAT.playlistOf(c.id)))) fail('har category aath pakki playlists mein se ek mein nahi');
  const aiNamed = (category) => val(K.uploadGuide({ ...full, idea: { ...full.idea, category }, seo: { ...full.seo, playlist: 'Ajeeb mulk, ajeeb qanoon' } }, ready, morning), 'playlist');
  if (aiNamed('gk') !== 'Islami Duniya aur Science' || aiNamed('battles') !== 'Islami Tareekh aur Heroes' || aiNamed('nai_category') !== 'Ajeeb mulk, ajeeb qanoon' || full.seo.playlist !== CAT.playlistOf(full.idea.category)) fail(`playlist pakki paanch mein se nahi: ${aiNamed('gk')} / ${aiNamed('battles')} / ${full.seo.playlist}`);
  // akeli Short (kind: 'short', steps/short.js ki shakal): us ki apni file, schedule nahi; thumbnail, subtitles ki file,
  // end screen, A/B test, doosri zuban aur "Shorts" ka hissa nahi (Advanced features on hon tab bhi); 1 minute se lambi ho to khabardar
  const solo = K.uploadGuide({ id: '20261215-ab12', kind: 'short', date: '2026-12-15', seo: { kind: 'short', titles: ['Raat 3 Baje Ki Awaz #Shorts'], chosen_title: 0, description: 'Do lines.\nMusic: x\n#Shorts #Raaz', tags: [], hashtags: ['#Shorts'], playlist: '', pinned_comment: '', thumbnails: [{ url: gh(51, 'thumb-1.jpg') }, { url: gh(52, 'thumb-2.jpg') }], translations: { hi: { title: 'शीर्षक', description: 'x' } }, shorts: [{ title: 'Raat 3 Baje Ki Awaz #Shorts', description: 'x' }] }, render: { kind: 'short', final_url: '', srt_url: '', shorts: [{ url: gh(50, 'short-1.mp4'), duration: 75 }] }, youtube: { mode: 'manual', shorts: [{ manual_url: 'https://youtube.com/shorts/abc' }] } }, ready, morning);
  shape(solo);
  if (solo.steps.filter((s) => !s.once).map((s) => s.id).join(' ') !== 'file studio title description audience altered language category comments leave checks visibility uploaded day-one' || val(solo, 'file', 'file') !== gh(50, 'short-1.mp4') || byId(solo, 'file').title !== 'Download the Short' || val(solo, 'visibility', 'pick') !== 'Public' || !/1 minute se lamba/.test(byId(solo, 'checks').hint) || /1 minute/.test(byId(g, 'checks').hint) || !byId(solo, 'uploaded').done || val(solo, 'uploaded', 'link') !== 'https://youtube.com/shorts/abc' || solo.groups.some((x) => ['elements', 'shorts'].includes(x.id))) fail(`akeli Short ka naqsha ghalat: ${JSON.stringify(solo.steps.map((s) => [s.id, s.title]))}`);

  // API: video ke saath guide (drawer) aur aaj ki video ke saath (Today)
  const one = await apiCall('GET', `/api/videos/${rec.id}`);
  const state = await apiCall('GET', '/api/state');
  if (one.video?.id !== rec.id || one.guide?.video_id !== rec.id || !one.guide.steps.some((s) => s.id === 'title') || (state.today.video ? state.upload_guide?.video_id !== state.today.video.id : state.upload_guide !== null)) fail('API ne video ke saath guide nahi di');
  console.log(`upload guide: ${g.steps.length} qadam ${g.groups.length} hisson mein (${fresh.left.setup} ek dafa wale, ${g.steps.filter((s) => s.optional).length} optional); naye channel par ${fresh.steps.length} (Advanced features ke tick se pehle pin / A-B test / Related video nahi), har qadam ke saath YouTube ka safha, purani 7 lines → naye qadam, Shorts ke baghair / purana record / hati hui files / akeli Short, API`);
  // Channel ki ek dafa wali settings video ke baghair (uploadkit.channelSetup, 2026-12-18): har video ki guide ke "setup"
  // qadmon se harf ba harf wahi, aur /api/state.channel_setup mein (Settings → Publishing ka card)
  for (const [st, guide] of [[settings, fresh], [ready, g]]) if (JSON.stringify(K.channelSetup(st)) !== JSON.stringify(guide.steps.filter((s) => s.once))) fail('channelSetup guide ke ek dafa wale qadmon jaisa nahi');
  const nowSet = await S.getSettings();
  const cs = state.channel_setup;
  if (!cs || JSON.stringify(cs.steps) !== JSON.stringify(K.channelSetup(nowSet)) || cs.total !== 6 || cs.done !== cs.steps.filter((s) => s.done).length || cs.steps.map((s) => s.id).join(' ') !== 'ch-handle ch-phone ch-advanced ch-audience ch-defaults ch-country') fail(`/api/state.channel_setup ghalat: ${JSON.stringify(cs && { done: cs.done, total: cs.total })}`);
  // har video ki guide ka data channelSetup ke baad bhi wahi: ek pakke record par purane uploadkit.js ke nateeje ka sha1
  // (2026-12-18, package D: sirf "altered" aur "category" ke hint badle — AI tasveerein, Education / category 27)
  const crypto = require('crypto');
  // 2026-12-20: Short ke qadam mein Tags, Thumbnail, Playlists, Audience, Altered, remixing, Visibility (Deep Explorer ee15561) — fresh/phone/all naye, solo/empty wahi
  const golden = { fresh: 'e900137f434fc686fbc10a84ffeced7102d24abd', phone: '757af1e64a301ca469a1f3cf44f785e6e7cff7a7', all: '5fd24ebcc4913ae8126a1fe51dbb43a521bc2e81', solo: '62e8f65f95b4a5ddb56194d6417866db5c6d0611', empty: 'da6f33722d87762db702c85b2fe230d6f62992ad' };
  const fx = guideFixture(K, require('../worker/lib/state').DEFAULT_SETTINGS);
  for (const [k, sha] of Object.entries(golden)) if (crypto.createHash('sha1').update(JSON.stringify(fx[k])).digest('hex') !== sha) fail(`video ki guide ka data badal gaya (${k})`);
  console.log(`channel setup: 6 qadam video ke baghair (channelSetup = guide ka "setup"), /api/state.channel_setup ${cs.done}/${cs.total}, ${Object.keys(golden).length} pakke records par video ki guide harf ba harf pehle jaisi`);
  guidePopup(full, ready, g);
}

/** Ek pakka record (lambi video + akeli Short) aur channel ki kai haalatein: upload guide ka poora nateeja (sha1 upar) */
function guideFixture(K, DEF) {
  const gh = (n, name) => `/gh/${n}.abcdef0123456789/videos/20261220-fx01/${name}?v=1`;
  const video = {
    id: '20261220-fx01', date: '2026-12-20', status: 'approved', idea: { category: 'questions' },
    seo: { titles: ['MH370 Ka Raaz - The Plane That Vanished', 'Second Title - Doosra', 'Third Title - Teesra'], chosen_title: 1, chosen_thumb: 0, description: 'Do lines.\n00:00 Shuru\n01:10 Raaz\n#Raaz', tags: ['mh370', 'mh370 urdu'], hashtags: ['#Raaz'], playlist: 'Raaz aur Mysteries', pinned_comment: 'Aap kya sochte hain?', search_terms: { main: 'mh370', from: 'youtube' }, thumbnails: [1, 2, 3].map((n) => ({ url: gh(30 + n, `thumb-${n}.jpg`), text: `HOOK ${n}` })), translations: { en: { title: 'English title', description: 'English description' }, hi: { title: 'हिंदी शीर्षक', description: 'x' } }, shorts: [{ title: 'Short one #Shorts', description: 'Poori video channel par.' }, { title: 'Short two #Shorts', description: 'Poori video channel par.' }] },
    render: { final_url: gh(11, 'final.mp4'), size_mb: 126, srt_url: gh(12, 'captions-ur.srt'), srt_hi_url: gh(13, 'captions-hi.srt'), shorts: [{ url: gh(20, 'short-1.mp4'), duration: 45, title_roman: 'Short one' }, { url: gh(21, 'short-2.mp4'), duration: 75, title_roman: 'Short two' }] },
    visuals: { lines: [{ id: 'L1', credit: 'AI image' }] },
    youtube: { mode: 'manual', shorts: [{ manual_url: 'https://youtube.com/shorts/abc' }] },
  };
  const solo = { id: '20261220-fx02', kind: 'short', date: '2026-12-20', seo: { titles: ['Raat 3 Baje #Shorts'], chosen_title: 0, description: 'Do lines.\n#Shorts', tags: [], hashtags: ['#Shorts'], playlist: '', pinned_comment: '' }, render: { kind: 'short', final_url: '', shorts: [{ url: gh(50, 'short-1.mp4'), duration: 40 }] }, youtube: { mode: 'manual', shorts: [] } };
  const set = (done, handle = '') => ({ ...DEF, channel: { ...DEF.channel, handle }, schedule: { ...DEF.schedule, video_time: '19:00', short_times: ['13:00', '21:30'], shorts_per_day: 2 }, youtube: { ...DEF.youtube, setup_done: done } });
  const now = { now: '2026-12-20T05:00:00Z' };
  return {
    fresh: K.uploadGuide(video, set([]), now),
    phone: K.uploadGuide(video, set(['ch-phone']), now),
    all: K.uploadGuide(video, set(['ch-phone', 'ch-advanced', 'ch-audience', 'ch-defaults', 'ch-country'], '@sadealvi'), now),
    solo: K.uploadGuide(solo, set(['ch-phone', 'ch-advanced']), now),
    empty: K.uploadGuide({ id: 'x' }, set([]), now),
  };
}

/**
 * Upload guide ka banner aur popup (public/video.js, 2026-12-18: YouTube ke rang, "Open upload guide" se popup) — browser
 * ke baghair: video.js ek vm mein chalti hai, app.js ke chhote helpers (esc, curTitle, …) usi file se, ico nakli. Dekhta
 * hai: banner mein sirf ginti, agla qadam aur button (koi qadam nahi); popup mein har qadam ek dafa, har tick wala qadam
 * apne data-act / data-where ke saath, "Mark as uploaded" aur Settings wala button wahi; agla qadam = pehla baqi zaroori
 * qadam (ek dafa wali settings nahi); tick ke baad ginti aur agla qadam badlein aur SIRF us hisse ka HTML badle (polling
 * isi par sirf badla hissa badalti hai); poora hua hissa ek line, "Show" se khulta hai; Studio ka rasta pills (aakhri
 * gehri); YouTube ka link laal button.
 */
function guidePopup(full, ready, g) {
  const vm = require('vm');
  const fail = (m) => {
    throw new Error(`guide popup: ${m}`);
  };
  const appSrc = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  const helper = (name) => {
    const line = appSrc.split(/\r?\n/).find((l) => l.startsWith(`const ${name} = `));
    if (!line) fail(`app.js mein ${name} nahi mila`);
    return line;
  };
  const store = new Map();
  const ctx = vm.createContext({
    URL, // browser ka URL (vm mein apne aap nahi hota)
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    state: { data: { settings: ready, today: { video: full }, upload_guide: g }, drawer: full, guide: g, kitOpen: {}, draft: {}, busy: new Set(), picks: {} },
  });
  vm.runInContext(['esc', 'curTitle', 'dl', 'badge', 'isShort', 'draftOf'].map(helper).join('\n') + "\nconst ico = (n, cls = '') => `<svg class=\"ico ${cls}\" data-i=\"${n}\"></svg>`;", ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'video.js'), 'utf8'), ctx);
  const run = (code) => vm.runInContext(code, ctx);
  const count = (html, re) => (html.match(re) || []).length;
  const prog = (html) => (/<b>(\d+) of (\d+)<\/b>steps done/.exec(html) || []).slice(1).join('/');
  const need = g.steps.filter((s) => !s.once && !s.optional).length;

  // banner: ginti, agla qadam, ek button; koi qadam nahi
  for (const [where, inDrawer] of [['p', false], ['d', true]]) {
    const b = run(`guideCard(state.data.today.video, state.data, ${inDrawer})`);
    if (count(b, /data-act="guide-open"/g) !== 1 || !b.includes(`data-where="${where}"`) || !b.includes(`data-id="${full.id}"`) || !/class="card kit yt-banner"/.test(b) || /kit-tick|kit-step/.test(b) || prog(b) !== `0/${need}` || !/Next step<\/span><b>1\. Download the video<\/b>/.test(b) || !/class="yt-mark/.test(b)) fail(`banner (${where}) ghalat: ${b.slice(0, 400)}`);
  }
  // popup ke hisse
  const parts = () => run("guideParts(state.drawer, state.guide, 'd')");
  const p0 = parts();
  const html0 = p0.groups.map((x) => x.html).join('');
  run('state.kitOpen = Object.fromEntries(state.guide.groups.map((x) => [x.id, true]))'); // band hisse bhi khule: har qadam gino
  const htmlAll = parts().groups.map((x) => x.html).join('');
  run('state.kitOpen = {}');
  // har video ka qadam popup mein ek dafa; channel ki ek dafa wali settings popup mein NAHI (malik, 2026-12-18: "one time
  // setup yaha tou ni ayega"), un ki jagah ek line + "Open channel setup" (Settings → Publishing)
  for (const s of g.steps) {
    const n = count(htmlAll, new RegExp(`class="kit-step[^"]*" data-step="${s.id}"`, 'g'));
    if (n !== (s.once ? 0 : 1)) fail(`qadam ${s.id} popup mein ${n} dafa (${s.once ? 'ek dafa wali setting: 0' : '1'} chahiye)`);
    const tick = new RegExp(`data-act="kit-tick" data-id="${full.id}" data-step="${s.id}" data-save="${s.save}" data-where="d"`);
    if (!s.once && s.save !== 'auto' && !tick.test(htmlAll)) fail(`qadam ${s.id} ka tick button (data-act / data-where) nahi`);
  }
  const onceAll = g.steps.filter((s) => s.once);
  const line0 = p0.groups[0];
  if (line0?.id !== 'setup-line' || !line0.html.includes(`Channel setup: ${onceAll.filter((s) => s.done).length} of ${onceAll.length} done`) || !/data-act="kit-go" data-go="#settings\/publishing" data-k="channel-setup">Open channel setup</.test(line0.html) || p0.groups.some((x) => x.id === 'setup')) fail(`popup ke upar channel setup ki line nahi / hissa abhi bhi popup mein: ${line0?.html?.slice(0, 200)}`);
  if (!/data-act="manual-done" data-id=/.test(html0) || !/input type="url" data-yt-link data-draft="link\|/.test(html0)) fail('"Mark as uploaded" / link ki jagah popup mein nahi');
  if (p0.current !== 'file' || count(html0, /class="kit-step[^"]* current"/g) !== 1 || !/data-step="file" aria-current="step"/.test(html0) || !p0.head.includes('id="guideTitle"') || prog(p0.head) !== `0/${need}`) fail(`agla qadam / sar ghalat: ${p0.current}`);
  // pills: "Settings → Channel → …" ki har cheez ek pill, aakhri (chunne wali) gehri; YouTube ka link laal
  const pills = (it) => run(`guideItem(${JSON.stringify(it)})`).replace(/<span class="sep"[^]*?<\/span><\/span>|<span class="crumb">/g, '');
  if (pills({ kind: 'pick', label: 'Settings → Channel → Basic info → Country/region', text: 'Your own country (Pakistan)' }) !== '<div class="kit-pick yt-path"><span class="pill">Settings</span><span class="pill">Channel</span><span class="pill">Basic info</span><span class="pill">Country/region</span><b class="pill last">Your own country (Pakistan)</b></div>' || pills({ kind: 'pick', label: 'Audience', text: "No, it's not 'Made for Kids'" }) !== '<div class="kit-pick yt-path"><span class="pill">Audience</span><b class="pill last">No, it&#39;s not &#39;Made for Kids&#39;</b></div>') fail(`Studio ka rasta pills nahi: ${run("guideItem({ kind: 'pick', label: 'A → B', text: 'C' })")}`);
  if (!/class="btn sm yt" href="https:\/\/studio\.youtube\.com"/.test(html0) || /class="btn sm yt" href="\/gh\//.test(htmlAll)) fail('Open YouTube Studio laal button nahi (ya file ka button laal)');

  // tick: ginti aur agla qadam badlein, aur sirf usi hisse ka HTML (baqi hisse harf ba harf wahi)
  const tick = (id) => run(`(() => { const k = state.guide.ticks.browser; kitSave(k, [...kitTicks(state.guide), ${JSON.stringify(id)}]); })()`);
  const diff = (a, b) => a.groups.filter((x, i) => b.groups[i]?.html !== x.html).map((x) => x.id).join(' ');
  tick('title');
  const p1 = parts();
  if (diff(p0, p1) !== 'details' || p1.current !== 'file' || prog(p1.head) !== `1/${need}` || prog(run('guideCard(state.data.today.video, state.data, false)')) !== `1/${need}`) fail(`"Title" ke tick ne ghalat hisse badle: ${diff(p0, p1)} / ${p1.current}`);
  tick('file');
  const p2 = parts();
  if (diff(p1, p2) !== 'upload' || p2.current !== 'studio') fail(`"Download" ke tick ke baad: ${diff(p1, p2)} / ${p2.current}`);
  tick('studio');
  const p3 = parts();
  const up = p3.groups.find((x) => x.id === 'upload').html;
  if (p3.current !== 'description' || !/kit-group folded/.test(up) || /kit-step/.test(up) || !/data-act="kit-fold" data-id="[^"]+" data-k="upload" aria-expanded="false"/.test(up) || diff(p2, p3) !== 'upload details') fail(`poora hua hissa ek line nahi bana: ${up.slice(0, 300)} / ${diff(p2, p3)}`);
  run("state.kitOpen.upload = true");
  if (count(parts().groups.find((x) => x.id === 'upload').html, /class="kit-step/g) !== 2) fail('band hissa "Show" se nahi khula');
  run("state.kitOpen = {}");
  // Settings → Publishing ka card (/api/state ka channel_setup): har ek dafa wala qadam number ke saath, tick wahi
  // kit-tick (save 'settings', data-where "s"), ginti "X of 6"; popup ki line bhi isi ginti se (Settings mein tick ke baad taza)
  const cs = (done) => ({ steps: onceAll.map((s) => ({ ...s, done: done.includes(s.id) || (s.id === 'ch-handle' && s.done) })) });
  const half = ['ch-phone', 'ch-advanced', 'ch-audience'];
  run(`state.data.channel_setup = ${JSON.stringify(cs(half))}`);
  const card = run('channelSetupCard(state.data)');
  const csDone = cs(half).steps.filter((s) => s.done).length;
  if (!/id="channelSetup"/.test(card) || !card.includes('YouTube channel setup (one time)') || prog(card) !== `${csDone}/${onceAll.length}` || count(card, /class="kit-step/g) !== onceAll.length) fail(`Settings ka channel setup card ghalat: ${card.slice(0, 300)}`);
  onceAll.forEach((s, i) => {
    if (s.save !== 'auto' && !new RegExp(`data-act="kit-tick" data-id="" data-step="${s.id}" data-save="settings" data-where="s" aria-pressed="${half.includes(s.id)}"[^>]*>${half.includes(s.id) ? '<svg' : i + 1}`).test(card)) fail(`card mein ${s.id} ka tick (number ${i + 1}) nahi`);
  });
  if (!parts().groups[0]?.html.includes(`Channel setup: ${csDone} of ${onceAll.length} done`)) fail('popup ki line Settings ke tick ke saath nahi badli');
  // sab ek dafa wali settings ho jayen: popup mein koi line nahi; ginti / agla qadam par asar nahi
  run(`state.data.channel_setup = ${JSON.stringify(cs(onceAll.map((s) => s.id)))}`);
  const allSet = parts();
  if (allSet.groups.some((x) => ['setup', 'setup-line'].includes(x.id)) || allSet.current !== 'description' || prog(allSet.head) !== `3/${need}`) fail('saari ek dafa wali settings ho kar bhi popup mein line / ginti badli');
  run('delete state.data.channel_setup'); // na ho to popup guide ke apne ek dafa wale qadam ginta hai
  if (!parts().groups[0]?.html.includes(`Channel setup: ${onceAll.filter((s) => s.done).length} of ${onceAll.length} done`)) fail('channel_setup ke baghair popup ki line guide ke qadmon se nahi');
  // sab qadam ho jayen: koi agla qadam nahi, banner "All steps done"
  run(`state.guide = ${JSON.stringify(g)}; kitSave(state.guide.ticks.browser, state.guide.steps.filter((s) => s.save === 'browser').map((s) => s.id)); state.guide.steps.forEach((s) => { if (s.save === 'auto') s.done = true; }); state.data.upload_guide = state.guide;`);
  const done = parts();
  const bDone = run('guideCard(state.data.today.video, state.data, false)');
  if (done.current || /class="kit-step[^"]* current"/.test(done.groups.map((x) => x.html).join('')) || !/All steps done/.test(bDone) || prog(bDone) !== `${need}/${need}`) fail('sab ho kar bhi agla qadam / banner ghalat');
  console.log(`guide popup: banner (ginti + agla qadam + "Open upload guide"), popup ke ${p0.groups.length} hisse, har tick button wahi, tick sirf apna hissa badalta hai, poora hissa ek line, pills, laal Studio button`);
}

/**
 * Owner ke faisle aur likhai dobara chalne par mehfooz (lib/seokeep.js, steps/seo.js seoStep) — isi block ka teesra
 * hissa. 2026-12-14: dashboard se title badla, phir "Redo voice" dabaya — title wapas robot ka ho gaya (seo ka qadam
 * har dafa naye titles, chosen_title: 0, nayi description aur chosen_thumb deta tha).
 * (1) Saaf hisaab: rakhi hui description ke andar sirf chapters ke waqt aur credits taza hote hain; owner ki likhai ki
 *     pehchan (robot ke matn se alag); "choose" se pehle robot ka matn yaad, reset / khaali description = robot ka
 *     matn wapas; kis run mein kya hota hai; "Redo SEO" par owner ki likhai aur chunao wapas rakhna.
 * (2) Asli rasta (API + robot, poore flow ki video par): Re-render, Replace clip aur Redo voice par owner ka title,
 *     description, chuna hua title aur thumbnail rehte hain aur AI se kuch nahi poochha jata; "Redo SEO" par robot ka
 *     sab kuch naya, owner ki likhai phir bhi rehti hai aur log mein likha jata hai; AI na chale to pichhla SEO
 *     (seoOrKeep); script badle to sab naya; purana record (nishan ke baghair); Shorts ka matn.
 */
async function seoKeep(S, id) {
  const K = require('../worker/lib/seokeep');
  const T = require('../worker/lib/seotext');
  const Seo = require('../worker/steps/seo');
  const run = require('../worker/run');
  const mock = require('../worker/lib/mock');
  const fail = (m) => {
    throw new Error(`seo keep: ${m}`);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- (1) saaf hisaab
  const ids = Array.from({ length: 16 }, (_, i) => `L${i + 1}`);
  const chan = { channel: { name: 'Sad e Alvi', handle: '@sadealvi' } };
  const MUSIC = 'Music: "Dark Fog" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0)';
  const every = (sec) => ids.map((x, i) => ({ id: x, start: i * sec, end: i * sec + sec }));
  const base = {
    idea: { title_roman: 'Pakistan Ki 5 Khaufnak Jagahein', category: 'history' },
    script: { lines: ids.map((x) => ({ id: x, section: 'body', text_roman: `line ${x}` })), chapters: [{ line: 'L1', label: 'Shuruaat' }, { line: 'L3', label: 'Pehli jagah' }, { line: 'L7', label: 'Doosri jagah' }, { line: 'L11', label: 'Teesri jagah' }, { line: 'L15', label: 'Aakhri baat' }] },
    research: { sources: ['https://en.wikipedia.org/wiki/Kot_Diji_Fort'] },
    visuals: { sources: ['Wikimedia Commons', 'Pixabay'], photo_credits: ['Kot Diji — A. Khan, CC BY-SA 4.0'] },
    render: { timeline: every(20), music_credit: MUSIC },
  };
  const d = { description: 'Pehli line.\nDoosri line.', line_urdu: 'اردو کی لائن', learn: ['Ek', 'Do'], hashtags: ['#A', '#B', '#C'] }; // (tarteeb lib/seokeep.js AI_KEEP wali)
  const auto = T.description({ d, video: base, settings: chan });
  // dobara render ke baad: waqt badle (har line 30 second), clips badle (naya photo, Wikimedia ki clip nahi), music badla
  const later = { ...base, visuals: { sources: ['Pixabay'], photo_credits: ['Naya — B. Ali, CC BY 4.0'] }, render: { timeline: every(30), music_credit: 'Music: "Other" by Kevin MacLeod (incompetech.com)' } };
  const autoLater = T.description({ d, video: later, settings: chan });
  if (!auto.includes('00:40 Pehli jagah') || !autoLater.includes('01:00 Pehli jagah') || !auto.includes(MUSIC)) fail(`check ki description ki shakal badal gayi:\n${auto}`);
  const ref = (text, video, oldAuto) => K.refreshDescription(text, { video, oldAuto });
  // owner ne pehli line aur ek chapter ka naam badla: us ke lafz rehte hain, chapters ke waqt aur credits naye
  const mine = auto.replace('Pehli line.', 'Owner ki apni pehli line.').replace('00:40 Pehli jagah', '00:40 Kot Diji ka qila');
  const r1 = ref(mine, later, auto);
  if (r1.text !== autoLater.replace('Pehli line.', 'Owner ki apni pehli line.').replace('01:00 Pehli jagah', '01:00 Kot Diji ka qila') || r1.changed.join(' | ') !== 'chapters ke waqt | footage ka credit | photos ka credit | music ka credit') fail(`owner ki description ke chapters / credits taza nahi hue (${r1.changed.join(' | ')}):\n${r1.text}`);
  // owner ne sirf matn badla (chapters robot ke): chapters ki lines poori nayi; kuch na badla ho to matn jaisa tha waisa
  const r2 = ref(auto.replace('Pehli line.', 'Owner.'), later, auto);
  const r3 = ref(mine, base, auto);
  if (r2.text !== autoLater.replace('Pehli line.', 'Owner.') || r2.changed[0] !== 'chapters' || r3.text !== mine || r3.changed.length) fail(`robot ke chapters wali / bina tabdeeli wali description ghalat: ${r2.changed.join(' | ')} / ${r3.changed.join(' | ')}`);
  // owner ne ek chapter hata diya (ginti alag): us ke chapters nahi chhede jate, credits phir bhi taza
  const r4 = ref(mine.replace('02:00 Doosri jagah\n', ''), later, auto);
  if (!r4.text.includes('00:40 Kot Diji ka qila\n03:20 Teesri jagah') || !/chapters nahi chhede/.test(r4.changed[0]) || !r4.text.includes('Footage: Pixabay\nPhotos (Wikimedia Commons): Naya — B. Ali, CC BY 4.0')) fail(`owner ke apne chapters chhede gaye / credits taza nahi: ${r4.changed.join(' | ')}`);
  // credit jis ki ab zaroorat nahi (photo / music gaya) hat jata hai; sources aur hashtags rehte hain
  const r5 = ref(mine, { ...base, visuals: { sources: [], photo_credits: [] }, render: { timeline: every(20), music_credit: '' } }, auto);
  if (/^(Footage|Photos|Music)/m.test(r5.text) || !r5.text.endsWith(`Sources:\nhttps://en.wikipedia.org/wiki/Kot_Diji_Fort\n${T.NO_HOLY_PICTURE}\n\n#A #B #C`) || r5.changed.length !== 3) fail(`be-zaroorat credits nahi hate (${r5.changed.join(' | ')}):\n${r5.text}`);
  // nayi zaroori line (robot ke pichhle matn mein thi hi nahi): hashtags se pehle / sources ke baad / aakhir mein
  const CRED = `Footage: Wikimedia Commons, Pixabay\nPhotos (Wikimedia Commons): Kot Diji — A. Khan, CC BY-SA 4.0\n${MUSIC}`;
  for (const [text, want] of [['Sirf owner ka matn.\n\n#A #B', `Sirf owner ka matn.\n\n${CRED}\n\n#A #B`], ['Matn.\n\nSources:\nhttps://a.example/x\n\n#A', `Matn.\n\nSources:\nhttps://a.example/x\n${CRED}\n\n#A`], ['Sirf matn', `Sirf matn\n\n${CRED}`]]) {
    const got = ref(text, base, 'Robot ka matn.\n\n#A #B').text;
    if (got !== want) fail(`nayi credit line ghalat jagah:\n${got}`);
  }
  // jo credit robot ke matn mein tha aur owner ne khud hataya: wapas nahi aata (log mein likha jata hai)
  const r6 = ref(mine.split('\n').filter((l) => !l.startsWith('Music: ')).join('\n'), later, auto);
  if (/^Music: /m.test(r6.text) || !r6.changed.some((c) => /music ka credit owner ne hataya/.test(c))) fail(`owner ka hataya hua credit wapas aa gaya: ${r6.changed.join(' | ')}`);
  // hadd: jo tabdeeli description ko 4,900 huroof se lamba kare woh nahi hoti; owner ka matn nahi katta
  const tight = `${'x'.repeat(4880)}\nFootage: Pixabay`;
  const r7 = ref(tight, base);
  if (r7.text !== tight || r7.changed.length !== 3 || !r7.changed.every((c) => /lambi ho jati/.test(c))) fail(`hadd se lambi description: ${r7.text.length} / ${r7.changed.join(' | ')}`);
  // purana record (robot ka pichhla matn maloom nahi): naam jaise hain waise, waqt aur credits naye = robot ki nayi description
  if (ref(auto, later).text !== autoLater || K.timesRun(['a', '00:00 x', '01:00 y']) !== null || K.timesRun(['a', '00:00 x', '01:00 y', '1:02:03 z', 'b']).join() !== '1,4') fail('purane record ki description taza nahi hui / chapters ki pehchan ghalat');

  // owner ki likhai ki pehchan: jo robot ke matn (auto_*) se alag hai. "choose" se pehle robot ka matn yaad rakha jata hai
  const seo = { titles: ['A - Ek', 'B - Do', 'C - Teen'], chosen_title: 0, description: auto, thumbnails: [{}, {}, {}], chosen_thumb: 0 };
  K.beforeEdit(seo, { title_index: 1, title: 'Owner Ka - Title' });
  if (!same(seo.auto_titles, ['A - Ek', 'B - Do', 'C - Teen']) || seo.auto_description !== auto || seo.titles[1] !== 'B - Do' || !same(K.ownerEdits(seo), { titles: {}, description: null })) fail('robot ka matn yaad nahi rakha gaya');
  seo.titles[1] = 'Owner Ka - Title';
  seo.chosen_title = 1;
  seo.description = 'Owner ki description';
  if (!same(K.ownerEdits(seo), { titles: { 1: 'Owner Ka - Title' }, description: 'Owner ki description' })) fail(`owner ki likhai nahi pehchani gayi: ${JSON.stringify(K.ownerEdits(seo))}`);
  // khaali title par kuch nahi hota (dashboard khaali title save nahi karta); reset us number par jo is request ke baad chuna hua hoga
  K.beforeEdit(seo, { title: '   ' });
  K.beforeEdit(seo, { title_index: 2, reset: 'title' });
  if (seo.titles[1] !== 'Owner Ka - Title' || seo.auto_titles[1] !== 'B - Do') fail('khaali title / doosre number ke reset ne owner ka title hata diya');
  K.beforeEdit(seo, { reset: 'title' });
  if (!same(seo.titles, ['A - Ek', 'B - Do', 'C - Teen'])) fail(`reset se robot ka title wapas nahi aaya: ${seo.titles}`);
  // khaali description (khana khaali kar ke Save) = robot ka matn; body mein bhi wohi, taake route khaali na likhe
  const blank = { description: ' \n ' };
  K.beforeEdit(seo, blank);
  if (seo.description !== auto || blank.description !== auto) fail('khaali description par robot ka matn wapas nahi aaya');
  seo.description = 'Phir owner ki';
  K.beforeEdit(seo, { reset: ['title', 'description'] });
  if (seo.description !== auto) fail('reset: description nahi chala');
  // ajeeb shaklein: koi throw nahi; robot ka matn hi na ho to khaali description khaali rehti hai
  const noAuto = { titles: [], description: '' };
  for (const [s, b] of [[null, {}], [{}, null], [{ titles: 'x' }, { reset: 'title' }], [noAuto, { description: '' }]]) K.beforeEdit(s, b);
  if (noAuto.description !== '' || !same(K.ownerEdits(null), { titles: {}, description: null })) fail('ajeeb record par ghalat');

  // kis run mein kya: pehli dafa / script wohi / "Redo SEO" / script isi run mein likhi gayi / script ka nishan alag / khaali seo
  const key = K.scriptKey(base);
  const rec0 = { script: base.script, seo: { titles: ['x'], key } };
  const plans = [K.plan({ script: base.script }), K.plan(rec0), K.plan(rec0, { redo: true }), K.plan(rec0, { scriptNew: true }), K.plan({ ...rec0, script: { lines: [{ id: 'L1', section: 'body', text_roman: 'kuch aur' }] } }), K.plan({ ...rec0, seo: { titles: [] } })].map((p) => `${p.old ? 'old' : 'new'}:${p.same}:${p.redo}`).join(' ');
  if (plans !== 'new:false:false old:true:false old:true:true old:false:false old:false:false new:false:false' || key !== require('../worker/lib/fx').keyOf(base.script.lines)) fail(`run ka faisla ghalat: ${plans}`);
  // purana record (nishan ke baghair): "script wohi hai" jab tak script pichhli mukammal run ke baad na likhi gayi ho
  const keyless = (at, ready) => K.plan({ script: base.script, seo: { titles: ['x'] }, steps: { script: { at } }, ready_at: ready }).same;
  if (!keyless('2026-12-12T02:00:00Z', '2026-12-12T03:00:00Z') || keyless('2026-12-14T02:00:00Z', '2026-12-12T03:00:00Z') || !keyless('2026-12-14T02:00:00Z', '') || !keyless(undefined, undefined)) fail('purane record par "script wohi hai" ka faisla ghalat');

  // "Redo SEO": robot ke naye seo par owner ka likha hua title / description aur chunao wapas
  const oldSeo = { titles: ['R1', 'Owner 2', 'R3'], auto_titles: ['R1', 'R2', 'R3'], chosen_title: 1, description: mine, auto_description: auto, thumbnails: [1, 2, 3], chosen_thumb: 2 };
  const fresh = (titles = ['N1', 'N2', 'N3'], thumbs = [1, 2, 3]) => K.stamp({ titles: [...titles], chosen_title: 0, description: autoLater, thumbnails: thumbs, chosen_thumb: 0 }, { d, video: later });
  const c1 = fresh();
  const kept1 = K.carry(c1, oldSeo, { video: later });
  if (kept1.join() !== 'title 2,description' || !same(c1.titles, ['N1', 'Owner 2', 'N3']) || !same(c1.auto_titles, ['N1', 'N2', 'N3']) || c1.chosen_title !== 1 || c1.chosen_thumb !== 2 || c1.description !== r1.text || c1.auto_description !== autoLater || c1.key !== key || !same(c1.ai, d)) fail(`"Redo SEO" par owner ki likhai wapas nahi rakhi gayi: ${JSON.stringify({ kept1, titles: c1.titles, chosen: [c1.chosen_title, c1.chosen_thumb] })}`);
  // chuna hua title robot ka tha: wohi matn naye titles mein ho to woh, warna pehla; chuna hua thumbnail na rahe to pehla
  const robotPick = { ...oldSeo, titles: ['R1', 'R2', 'R3'], chosen_title: 2, description: auto };
  const c2 = fresh();
  const c3 = fresh(['N1', 'R3', 'N3'], [1, 2]);
  if (K.carry(c2, robotPick, { video: later }).length || c2.chosen_title !== 0 || c2.chosen_thumb !== 2 || c2.description !== autoLater || K.carry(c3, robotPick, { video: later }).length || c3.chosen_title !== 1 || c3.chosen_thumb !== 0) fail(`"Redo SEO" par robot ke chune hue title / thumbnail ka faisla ghalat: ${JSON.stringify([c2.chosen_title, c2.chosen_thumb, c3.chosen_title, c3.chosen_thumb])}`);
  // AI ke jawab ka woh hissa jo record par rehta hai: sirf jis se description, doosri zuban ka matn aur Shorts dobara jurte hain
  if (Object.keys(K.aiOf({ description: 'x', titles: ['a'], thumb_scenes: ['s'], hindi_title: '', learn: ['l'], shorts: [{ title: 't' }], phrases: [1] })).join() !== 'description,learn,shorts' || !same(K.aiOf(null), {})) fail('seo.ai mein ghalat hisse');
  console.log('seo keep: rakhi hui description mein sirf chapters ke waqt aur credits taza (naam owner ke, hataya hua credit wapas nahi, hadd); owner ki likhai ki pehchan; reset; run ka faisla; "Redo SEO" par wapas rakhna');

  // ---- (2) asli rasta: API + robot, poore flow ki video par
  const settings = await S.getSettings();
  const choose = (body) => apiCall('POST', `/api/videos/${id}/choose`, body);
  const label = (l) => l.replace(/^\S+\s+/, '');
  const time = (l) => l.split(' ')[0];
  const realLlm = mock.llm;
  const realLog = console.log;
  let asked = 0; // SEO ke AI sawal
  let answer = null; // nakli AI ka jawab badalne ke liye: function (data), ya 'boom' = AI masroof
  mock.llm = (kind, ...rest) => {
    const out = realLlm(kind, ...rest);
    if (kind === 'seo') {
      asked++;
      if (answer === 'boom') throw new Error('AI masroof');
      if (answer) answer(out.data);
    }
    return out;
  };
  try {
    // shuru: pichhle tests ki koi likhai / chunao ho to robot ka matn wapas (reset ka rasta bhi yahi hai)
    for (const i of [2, 1, 0]) await choose({ title_index: i, reset: 'title' });
    await choose({ reset: 'description', thumb_index: 0 });
    let rec = await S.getVideo(id);
    const robot = { titles: [...rec.seo.titles], description: rec.seo.description, thumbs: JSON.stringify(rec.seo.thumbnails) };
    if (rec.seo.chosen_title !== 0 || rec.seo.chosen_thumb !== 0 || !same(rec.seo.titles, rec.seo.auto_titles) || rec.seo.description !== rec.seo.auto_description || rec.seo.key !== K.scriptKey(rec) || !rec.seo.ai?.description || rec.seo.thumbnails.length !== 3) fail(`poore flow ke record par robot ka matn / nishan nahi: ${JSON.stringify({ ...rec.seo, description: 0, auto_description: 0, ai: Object.keys(rec.seo.ai || {}) })}`);

    // owner ka kaam, dashboard ke raste se: title 2 chuna aur badla, description ki pehli line aur ek chapter ka naam badla, thumbnail 3 chuna
    const OWN = 'Mera Apna Title - MH370 ki Aakhri Raat';
    const rows = robot.description.split('\n');
    const at = K.timesRun(rows);
    if (!at) fail(`poore flow ki description mein chapters nahi:\n${robot.description}`);
    rows[0] = 'Owner ki apni pehli line: us raat kya hua tha?';
    rows[at[0] + 1] = `${time(rows[at[0] + 1])} Owner ka rakha hua naam`;
    const ownDesc = rows.join('\n');
    await choose({ title_index: 1, title: `  ${OWN} ` });
    await choose({ description: ownDesc });
    await choose({ thumb_index: 2 });
    rec = await S.getVideo(id);
    if (rec.seo.titles[1] !== OWN || rec.seo.chosen_title !== 1 || rec.seo.chosen_thumb !== 2 || rec.seo.description !== ownDesc || !same(rec.seo.auto_titles, robot.titles) || rec.seo.auto_description !== robot.description || !same(K.ownerEdits(rec.seo), { titles: { 1: OWN }, description: ownDesc })) fail(`"choose" ke baad record ghalat: ${JSON.stringify({ titles: rec.seo.titles, auto: rec.seo.auto_titles, chosen: [rec.seo.chosen_title, rec.seo.chosen_thumb] })}`);

    // har dobara chalne ke baad: owner ka title, us ka chunao, chuna hua thumbnail, wohi thumbnails; description mein owner ki
    // line aur us ka rakha hua chapter ka naam, chapters ke waqt aur credits naye; robot ka matn saath taza; AI se koi sawal nahi
    const keptAfter = async (what, n0) => {
      const v = await S.getVideo(id);
      const s = v.seo;
      const got = s.description.split('\n');
      const span = K.timesRun(got);
      const now = T.chaptersBlock(v).split('\n');
      if (v.status !== 'ready' || asked !== n0) fail(`${what}: video ${v.status}, AI se ${asked - n0} sawal (koi nahi hona chahiye tha)`);
      if (!same(s.titles, [robot.titles[0], OWN, robot.titles[2]]) || s.chosen_title !== 1 || s.chosen_thumb !== 2 || JSON.stringify(s.thumbnails) !== robot.thumbs || !same(s.auto_titles, robot.titles)) fail(`${what}: owner ka title / chunao / thumbnails nahi rahe: ${JSON.stringify({ titles: s.titles, chosen: [s.chosen_title, s.chosen_thumb] })}`);
      if (got[0] !== rows[0] || !span || span[1] - span[0] !== now.length || got.slice(span[0], span[1]).some((l, i) => time(l) !== time(now[i]) || label(l) !== (i === 1 ? 'Owner ka rakha hua naam' : label(now[i])))) fail(`${what}: owner ki description nahi rahi / chapters ke waqt taza nahi (${now.join(' | ')}):\n${s.description}`);
      if (s.auto_description !== Seo.buildDescription({ d: s.ai, video: v, settings }) || !s.auto_description.startsWith('Hazrat Yusuf (AS) ka khwab Quran mein') || s.key !== K.scriptKey(v)) fail(`${what}: robot ki description dobara nahi juri:\n${s.auto_description}`);
      const credit = (v.visuals.photo_credits || []).length ? `Photos (Wikimedia Commons): ${v.visuals.photo_credits.join(' · ')}` : '';
      if ([s.description, s.auto_description, s.translations.hi.description].some((t) => (credit ? !t.includes(credit) : /^Photos \(/m.test(t)))) fail(`${what}: photos ka credit clips ke mutabiq nahi (${credit || 'koi nahi'}):\n${s.description}`);
      if (s.shorts.length !== v.render.shorts.length || !s.shorts.length || s.shorts.some((x) => !x.title || !x.description.includes(`\n${OWN}\n`) || !/#Shorts/.test(x.description))) fail(`${what}: Shorts ka matn ghalat: ${JSON.stringify(s.shorts)}`);
      return v;
    };
    // Re-render: pehli line lambi (us ke baad ke sab chapters aage), aur clips ke credits badle hue
    const wasTimes = T.chaptersBlock(rec);
    await S.patchVideo(id, (x) => {
      x.audio.lines[0].dur = Number(x.audio.lines[0].dur) + 7;
      x.visuals.photo_credits = ['Naya Photo — Check Ka Naam, CC BY-SA 4.0'];
    });
    let n0 = asked;
    await run.make(id, { from: 'render' });
    rec = await keptAfter('Re-render', n0);
    if (T.chaptersBlock(rec) === wasTimes || !rec.seo.description.includes('Photos (Wikimedia Commons): Naya Photo')) fail('Re-render: check ka waqt / credit badla hi nahi (yeh test kuch nahi parakh raha)');
    await S.patchVideo(id, (x) => {
      x.audio.lines[0].dur = Number(x.audio.lines[0].dur) - 7;
    });
    // Replace clip: clips dobara chune jate hain (credits un ke mutabiq), pehli line wapas apni lambai par
    await run.reshoot(id, rec.visuals.lines[0].id);
    rec = await keptAfter('Replace clip', n0);
    // Redo voice (2026-12-14: isi par badla hua title wapas robot ka ho gaya tha)
    await run.make(id, { from: 'voice' });
    rec = await keptAfter('Redo voice', n0);

    // "Redo SEO": robot ka sab kuch naya (titles, description, thumbnails ke lafz); owner ka likha hua title aur description
    // phir bhi rehte hain, chunao bhi — aur log mein likha jata hai
    answer = (data) => {
      data.titles = data.titles.map((t) => t.split(' - ').reverse().join(' - '));
      data.description = `Naya robot matn. ${data.description}`;
      data.thumb_texts = ['NAYA EK', 'NAYA DO', 'NAYA TEEN'];
    };
    const logged = [];
    console.log = (...a) => (logged.push(a.join(' ')), realLog(...a));
    await run.make(id, { from: 'seo' });
    console.log = realLog;
    rec = await S.getVideo(id);
    let s = rec.seo;
    if (asked === n0 || rec.status !== 'ready') fail('Redo SEO: AI se naya jawab nahi maanga gaya');
    if (s.titles[1] !== OWN || s.chosen_title !== 1 || s.chosen_thumb !== 2 || s.auto_titles.includes(OWN) || s.auto_titles.some((t, i) => t === robot.titles[i]) || s.titles[0] !== s.auto_titles[0] || s.titles[2] !== s.auto_titles[2]) fail(`Redo SEO: titles ghalat: ${JSON.stringify({ titles: s.titles, auto: s.auto_titles, chosen: s.chosen_title })}`);
    if (s.description.split('\n')[0] !== rows[0] || !s.description.includes(' Owner ka rakha hua naam\n') || !s.auto_description.startsWith('Naya robot matn. Hazrat Yusuf (AS) ka khwab Quran mein') || !s.thumbnails.every((t) => /^NAYA /.test(t.text)) || !s.shorts.every((x) => x.description.includes(`\n${OWN}\n`))) fail(`Redo SEO: owner ki description nahi rahi / robot ka matn aur thumbnails naye nahi: ${JSON.stringify({ first: s.description.split('\n')[0], auto: s.auto_description.slice(0, 40), thumbs: s.thumbnails.map((t) => t.text) })}`);
    if (!logged.some((l) => /"Redo SEO" — owner ka haath se likha hua title 2, description rakha gaya/.test(l))) fail('Redo SEO: log mein nahi likha ke owner ki likhai rakhi gayi');

    // robot ka matn wapas: description ka khana khaali kar ke Save; title "reset" se (khaali title par kuch nahi hota)
    await choose({ description: '' });
    await choose({ title_index: 1, title: '   ' });
    rec = await S.getVideo(id);
    if (rec.seo.description !== rec.seo.auto_description || !rec.seo.description.startsWith('Naya robot matn.') || rec.seo.titles[1] !== OWN) fail('khaali description par robot ka matn nahi aaya / khaali title ne owner ka title hata diya');
    await choose({ title_index: 1, reset: 'title' });
    rec = await S.getVideo(id);
    if (!same(rec.seo.titles, rec.seo.auto_titles) || rec.seo.chosen_title !== 1 || !same(K.ownerEdits(rec.seo), { titles: {}, description: null })) fail('reset: title se robot ka title wapas nahi aaya');

    // AI na chale ("Redo SEO" par): pichhla SEO jaisa tha waisa (run.js seoOrKeep), video phir bhi ready
    await choose({ title_index: 2, title: OWN });
    const before = JSON.stringify((await S.getVideo(id)).seo);
    answer = 'boom';
    n0 = asked;
    await run.make(id, { from: 'seo' });
    answer = null;
    rec = await S.getVideo(id);
    if (asked === n0 || rec.status !== 'ready' || JSON.stringify(rec.seo) !== before || rec.seo.titles[2] !== OWN) fail('AI na chale to pichhla SEO jaisa tha waisa nahi raha');

    // script badli, magar is run mein nahi (pichhli run adhoori rahi thi): nishan se pata chalta hai → sab naya
    const moved = { ...rec, script: { ...rec.script, lines: rec.script.lines.map((l, i) => (i === 3 ? { ...l, text_roman: `${l.text_roman} (badli hui line)` } : l)) } };
    n0 = asked;
    const neu = await Seo.seoStep(moved, settings, {});
    if (asked === n0 || neu.titles.includes(OWN) || neu.chosen_title !== 0 || neu.chosen_thumb !== 0 || neu.key === rec.seo.key || neu.key !== K.scriptKey(moved) || neu.description !== neu.auto_description) fail(`badli hui script par purane faisle reh gaye: ${JSON.stringify({ titles: neu.titles, chosen: [neu.chosen_title, neu.chosen_thumb] })}`);

    // purana record (nishan, AI ka jawab aur robot ka matn rakhe baghair: is tabdeeli se pehle ki video). Script us ke
    // baad nahi likhi gayi → titles aur description jaise hain waise, chapters ke waqt naye, AI se koi sawal nahi;
    // script pichhli mukammal run ke baad likhi gayi ho → sab naya
    const bare = Object.fromEntries(Object.entries(rec.seo).filter(([k]) => !['key', 'ai', 'auto_titles', 'auto_description'].includes(k)));
    const oldRec = { ...rec, seo: { ...bare, description: rec.seo.auto_description }, render: { ...rec.render, timeline: rec.render.timeline.map((x, i) => (i ? { ...x, start: x.start + 10, end: x.end + 10 } : x)) }, steps: { ...rec.steps, script: { ...rec.steps.script, at: '2026-12-01T00:00:00Z' } }, ready_at: '2026-12-01T01:00:00Z' };
    n0 = asked;
    const o1 = await Seo.seoStep(oldRec, settings, {});
    const o1rows = o1.description.split('\n');
    const o1at = K.timesRun(o1rows);
    if (asked !== n0 || !same(o1.titles, rec.seo.titles) || o1.chosen_title !== 2 || o1.key !== K.scriptKey(oldRec) || !same(o1.auto_titles, o1.titles) || !o1at || !same(o1rows.slice(o1at[0], o1at[1]), T.chaptersBlock(oldRec).split('\n')) || o1.description === rec.seo.auto_description || o1.description !== o1.auto_description || JSON.stringify(o1.thumbnails) !== JSON.stringify(rec.seo.thumbnails) || o1.shorts.length !== rec.render.shorts.length) fail(`purana record: titles / description nahi rahe ya chapters taza nahi hue:\n${o1.description}`);
    const o2 = await Seo.seoStep({ ...oldRec, steps: { ...oldRec.steps, script: { ...oldRec.steps.script, at: '2026-12-02T00:00:00Z' } } }, settings, {});
    if (asked === n0 || o2.titles.includes(OWN) || o2.chosen_title !== 0) fail('purana record: script baad mein likhi gayi thi, phir bhi purane titles rahe');

    // "Rewrite script" (make from script): script isi run mein dobara likhi gayi → sab naya, chunao pehle par
    await choose({ description: ownDesc });
    await run.make(id, { from: 'script' });
    rec = await S.getVideo(id);
    s = rec.seo;
    if (rec.status !== 'ready' || s.titles.includes(OWN) || s.chosen_title !== 0 || s.chosen_thumb !== 0 || s.description !== s.auto_description || !same(s.titles, s.auto_titles) || s.key !== K.scriptKey(rec) || !s.description.startsWith('Hazrat Yusuf (AS) ka khwab Quran mein')) fail(`Rewrite script ke baad purane faisle reh gaye: ${JSON.stringify({ titles: s.titles, chosen: [s.chosen_title, s.chosen_thumb] })}`);
  } finally {
    mock.llm = realLlm;
    console.log = realLog;
  }
  console.log('seo keep: Re-render / Replace clip / Redo voice par owner ka title, description, chuna hua title aur thumbnail rahe (AI se koi sawal nahi, chapters aur credits taza); Redo SEO par robot ka sab naya aur owner ki likhai phir bhi rahi; reset; AI na chale to pichhla SEO; script badle to sab naya; purana record');
}

/**
 * Tasveer par camera ki harkat (render.js photoMove / moveFilter / splitShots, 2026-12-14). Owner: "videos mein clips
 * kam hain, zyada images hi zoom out ho rahi". Yahan: lagataar do shots ek hi qisam ke nahi, saaton harkatein aati
 * hain, wahi shot → wahi harkat, safar frame ka 10–16%, khirki kabhi tasveer se bahar nahi (kaala kinara nahi) aur har
 * frame par hamwar chalti hai, ek hi tasveer wali lambi line ke do framing (doosra kam az kam 1.2 guna qareeb), mohar
 * ka waqfa wahin se jahan pichhla shot ruka, aur ffmpeg ki ibaarat mein "+-" nahi. ffmpeg yahan nahi chalta: zoompan
 * ka hisaab (poore pixel par khirki) yahin dohraya gaya hai; asli shakal GitHub ka selftest dikhata hai.
 */
function photoMotion() {
  const R = require('../worker/lib/render');
  const { FPS } = require('../worker/lib/ffmpeg');
  const { photoMove, moveFilter, seedOf, shotMove } = R.splitShots;
  const fail = (m) => {
    throw new Error(`harkat: ${m}`);
  };

  // 1) line ke shots: do manzar → do shots (pehle jaisa); ek hi tasveer aur 5 sec ya zyada → usi ke do framing
  const img = { kind: 'image', file: 'a1.jpg', start: 0 };
  const img2 = { kind: 'image', file: 'a2.jpg', start: 0 };
  const vid = { kind: 'video', file: 'a3.mp4', start: 8 };
  const shape = (srcs, D) => R.splitShots(srcs, D).map((p) => `${p.src.file || p.src.kind}${p.src.cut ? '+cut' : ''}:${p.dur.toFixed(2)}`).join(' ');
  const shapes = [shape([img], 4.9), shape([img], 6), shape([img, img2], 3.2), shape([img, img2], 3), shape([vid], 9), shape([{ kind: 'none' }], 9), shape([img, vid], 8.5), shape([img], 3)].join(' | ');
  const wantShapes = 'a1.jpg:4.90 | a1.jpg:3.00 a1.jpg+cut:3.00 | a1.jpg:1.60 a2.jpg:1.60 | a1.jpg:3.00 | a3.mp4:9.00 | none:9.00 | a1.jpg:4.27 a3.mp4:4.23 | a1.jpg:3.00';
  if (shapes !== wantShapes) fail(`line ke shots ghalat:\n  mile    ${shapes}\n  chahiye ${wantShapes}`);
  if (img.cut !== undefined || R.splitShots([img], 6)[0].src !== img) fail('splitShots ne line ki apni src badal di (mohar ka waqfa isi ko dobara dikhata hai)');

  // 2) ffmpeg ki ibaarat: do misalein lafz ba lafz (yahi GitHub par chalti hain)
  const ex1 = moveFilter({ z0: 1, z1: 1.15, cx0: 0.5, cx1: 0.55217, cy0: 0.5, cy1: 0.4687 }, 120, R.SIZES.wide).join(',');
  const want1 = "scale=4800:2700:force_original_aspect_ratio=increase:flags=lanczos,crop=4800:2700,format=yuv444p,zoompan=z='iw/(2*floor(iw/(2*(1.0000+0.1500*min(on/120,1))))+0.25)':x='(0.50000+0.05217*min(on/120,1))*iw-floor(iw/zoom)/2':y='(0.50000-0.03130*min(on/120,1))*ih-floor(ih/zoom)/2':d=122:s=1920x1080:fps=30,format=yuv420p";
  const ex2 = moveFilter({ z0: 1.15, z1: 1.15, cx0: 0.56522, cx1: 0.43478, cy0: 0.5, cy1: 0.5 }, 90, R.SIZES.tall).join(',');
  const want2 = "scale=2700:4800:force_original_aspect_ratio=increase:flags=lanczos,crop=2700:4800,format=yuv444p,zoompan=z='ih/(2*floor(ih/(2*1.1500))+0.25)':x='(0.56522-0.13044*min(on/90,1))*iw-floor(iw/zoom)/2':y='0.50000*ih-floor(ih/zoom)/2':d=92:s=1080x1920:fps=30,format=yuv420p";
  if (ex1 !== want1 || ex2 !== want2) fail(`ffmpeg ka filter badal gaya:\n  ${ex1}\n  ${ex2}`);

  // 3) zoompan jaisa hisaab: zoom 1–10 mein, khirki = trunc(iw/zoom), x/y poore pixel. Har frame par: khirki tasveer ke
  //    andar (zoompan ko khud rokna na pare), lamba rukh juft (markaz na hile), aur qadam hamwar (achanak chhalang nahi)
  const play = (m, dur, size) => {
    const n = Math.max(1, Math.round(dur * FPS));
    const zp = moveFilter(m, n, size).find((f) => f.startsWith('zoompan='));
    const expr = (k) => new RegExp(`[=:]${k}='([^']+)'`).exec(zp)[1];
    const fn = (k) => {
      const e = expr(k);
      if (/\+-|--|-\+|\+\+|NaN|undefined|Infinity|\d[eE][+-]?\d/.test(e) || (e.match(/\(/g) || []).length !== (e.match(/\)/g) || []).length) fail(`ffmpeg ki ibaarat kharab (${k}): ${e}`);
      return new Function('iw', 'ih', 'on', 'zoom', `const { floor, min } = Math; return ${e};`);
    };
    const [fz, fx, fy] = ['z', 'x', 'y'].map(fn);
    const iw = size.w * 2.5;
    const ih = size.h * 2.5;
    const seen = [];
    for (let on = 0; on <= n; on++) {
      const zoom = Math.min(10, Math.max(1, fz(iw, ih, on, 1)));
      const w = Math.trunc(iw * (1 / zoom));
      const h = Math.trunc(ih * (1 / zoom));
      const xr = fx(iw, ih, on, zoom);
      const yr = fy(iw, ih, on, zoom);
      const where = `${m.name} (${m.level}) frame ${on}/${n}: zoom ${zoom.toFixed(4)} khirki ${w}x${h} x ${xr.toFixed(2)} y ${yr.toFixed(2)}`;
      if ((iw >= ih ? w : h) % 2) fail(`khirki ka lamba rukh taaq — ${where}`);
      if (xr < -1e-6 || xr > iw - w + 1e-6 || yr < -1e-6 || yr > ih - h + 1e-6) fail(`khirki tasveer se bahar (kaala kinara / jhatka) — ${where}`);
      seen.push({ w, h, x: Math.trunc(xr), y: Math.trunc(yr) });
      const [c, b, a] = seen.slice(-3).reverse();
      const bend = (k) => Math.abs(c[k] - 2 * b[k] + a[k]);
      if (a && (bend('w') > 4 || bend('h') > 4 || bend('x') > 3 || bend('y') > 3)) fail(`harkat hamwar nahi — ${where}`);
    }
    // shuru aur aakhir wahi framing jo harkat mein likha hai (±2 pixel: poore pixel ki wajah se)
    const end = (s, z, cx, cy) => Math.abs(s.w - iw / z) <= 2.5 && Math.abs(s.h - ih / z) <= 2.5 && Math.abs(s.x + s.w / 2 - cx * iw) <= 1.5 && Math.abs(s.y + s.h / 2 - cy * ih) <= 1.5;
    if (!end(seen[0], m.z0, m.cx0, m.cy0) || !end(seen[n], m.z1, m.cx1, m.cy1)) fail(`shuru / aakhir ka framing ghalat: ${JSON.stringify(m)} → ${JSON.stringify([seen[0], seen[n]])}`);
  };

  let shots = 0;
  for (const tall of [false, true]) {
    const size = tall ? R.SIZES.tall : R.SIZES.wide;
    const seedFor = (k) => seedOf(tall ? `s1_${k}` : k); // render.js mein Short ke shot ka number aisa hi hota hai
    // 4) nayi tasveeron ka silsila: 400 shots, 1.6 se 7.2 sec
    let prev = null;
    let before = null; // prev se pehle wala shot
    const count = {};
    for (let k = 0; k < 400; k++) {
      const dur = 1.6 + ((k * 37) % 113) * 0.05; // 113 alag lambaiyan (har ek ka apna zoom aur safar)
      const m = photoMove({ seed: seedFor(k), dur, tall, prev });
      if (JSON.stringify(m) !== JSON.stringify(photoMove({ seed: seedFor(k), dur, tall, prev }))) fail('wahi shot dobara → harkat badal gayi');
      if (prev && m.group === prev.group) fail(`lagataar do shots ek hi qisam ke: ${prev.name} → ${m.name} (shot ${k})`);
      if (before && m.group === before.group) fail(`teen shots mein ek qisam do dafa: ${before.name} → ${prev.name} → ${m.name} (shot ${k})`);
      const amount = Math.min(1, Math.max(0.45, dur / 3.6));
      const zm = (m.z0 + m.z1) / 2;
      const travel = Math.max(Math.abs(m.z1 - m.z0), Math.abs(m.cx1 - m.cx0) * zm, Math.abs(m.cy1 - m.cy0) * zm) / amount;
      if (m.level !== 'wide' || travel < 0.1 || travel > 0.165) fail(`safar ${travel.toFixed(3)} (10–16% hona chahiye): ${JSON.stringify(m)}`);
      count[m.name] = (count[m.name] || 0) + 1;
      play(m, dur, size);
      before = prev;
      prev = m;
      shots++;
    }
    if (Object.keys(count).sort().join(',') !== 'down,drift,in,left,out,right,up' || Object.values(count).some((c) => c < 25)) fail(`saaton harkatein nahi aayin / barabar nahi: ${JSON.stringify(count)}`);

    // 5) wahi tasveer dobara: cut ke saath → qareebi framing; bina cut (mohar ka waqfa) → wahin se aage; qareeb ke baad phir cut → uchhal nahi
    for (let k = 0; k < 80; k++) {
      const dur = 2.5 + ((k * 7) % 31) * 0.1; // 2.5 se 5.5 sec
      const first = photoMove({ seed: seedFor(k), dur, tall });
      const second = photoMove({ seed: seedFor(k + 1), dur, tall, prev: first, same: true, cut: true });
      if (second.level !== 'close' || second.group === first.group || Math.min(second.z0, second.z1) < first.z1 * 1.2 - 1e-9 || Math.max(second.z0, second.z1) > 1.56) fail(`doosra framing ghalat: ${JSON.stringify(first)} → ${JSON.stringify(second)}`);
      play(second, dur, size);
      const hold = photoMove({ seed: seedFor(k + 2), dur: 3, tall, prev: second, same: true });
      if (hold.name !== 'hold' || hold.z0 !== second.z1 || hold.cx0 !== second.cx1 || hold.cy0 !== second.cy1 || hold.cx1 !== hold.cx0 || hold.cy1 !== hold.cy0 || !(hold.z1 > hold.z0) || hold.z1 - hold.z0 > 0.0401) fail(`mohar ka waqfa wahin se shuru nahi hua jahan pichhla shot ruka: ${JSON.stringify(second)} → ${JSON.stringify(hold)}`);
      play(hold, 3, size);
      const holdWide = photoMove({ seed: seedFor(k + 2), dur: 3, tall, prev: first, same: true });
      if (holdWide.name !== 'hold' || holdWide.z0 !== first.z1 || holdWide.cx0 !== first.cx1 || holdWide.cy0 !== first.cy1) fail(`khule shot ke baad mohar ka waqfa uchhal gaya: ${JSON.stringify(first)} → ${JSON.stringify(holdWide)}`);
      play(holdWide, 3, size);
      if (photoMove({ seed: seedFor(k + 3), dur: 6, tall, prev: second, same: true, cut: true }).name !== 'hold') fail('qareebi framing ke baad phir cut: tasveer uchhlegi');
      const alone = photoMove({ seed: seedFor(k), dur, tall, cut: true });
      if (alone.level !== 'close' || Math.min(alone.z0, alone.z1) < (tall ? 1.22 : 1.28) - 1e-9) fail(`pehla hissa na bane to doosra seedha qareebi framing hona chahiye: ${JSON.stringify(alone)}`);
      play(alone, dur, size);
      shots += 4;
    }

    // 6) makeShot ka jor (shotMove): shots usi tarteeb mein jaise render.js banata hai — line ke hisse splitShots se,
    //    number k (Short mein s<n>_k). Mohar ka waqfa pichhli line ki aakhri src hi leta hai (wahi object).
    const A = { kind: 'image', file: 'A.jpg', start: 0 };
    const B = { kind: 'image', file: 'B.jpg', start: 0 };
    const C = { kind: 'image', file: 'C.jpg', start: 0 };
    const D = { kind: 'image', file: 'D.jpg', start: 0 };
    const V = { kind: 'video', file: 'V.mp4', start: 0 };
    const film = (lines) => {
      const out = [];
      for (const [srcs, sec] of lines) {
        for (const part of R.splitShots(srcs, sec)) {
          const m = shotMove(part.src, size, part.dur, tall ? `s2_${out.length}` : out.length);
          if (m) play(m, part.dur, size);
          out.push(m);
        }
      }
      return out;
    };
    const story = [[[A], 4], [[A], 3], [[B], 6], [[B], 3], [[V], 4], [[B], 4], [[C, D], 6], [[D], 3], [[{ kind: 'none' }], 3], [[D], 3], [[A], 4]];
    const f = film(story);
    const startsAt = (m, p) => m && m.name === 'hold' && m.z0 === p.z1 && m.cx0 === p.cx1 && m.cy0 === p.cy1;
    const fresh = (m, ...not) => m && m.name !== 'hold' && m.level === 'wide' && !not.some((p) => p.group === m.group);
    const told = () => f.map((m) => (m ? `${m.name}${m.level === 'close' ? '*' : ''}` : '-')).join(' ');
    if (f.length !== 13) fail(`render jaise silsile mein ${f.length} shots (13 hone chahiye): ${told()}`);
    if (!fresh(f[0]) || !startsAt(f[1], f[0])) fail(`mohar ka waqfa pichhle shot se nahi jura: ${told()}`);
    if (!fresh(f[2], f[0]) || !f[3] || f[3].level !== 'close' || f[3].name === 'hold' || Math.min(f[3].z0, f[3].z1) < f[2].z1 * 1.2 - 1e-9 || f[3].group === f[2].group || f[3].group === f[0].group) fail(`lambi tasveer ke do framing ghalat: ${told()}`);
    if (!startsAt(f[4], f[3]) || f[4].level !== 'close') fail(`qareebi framing ke baad mohar ka waqfa uchhal gaya: ${told()}`);
    if (f[5] !== null || !fresh(f[6], f[3], f[2])) fail(`clip ke baad tasveer: nayi harkat honi chahiye, pichhli do qismon se alag: ${told()}`);
    if (!fresh(f[7], f[6], f[3]) || !fresh(f[8], f[7], f[6]) || !startsAt(f[9], f[8])) fail(`do tasveeron wali line / udhaar ki tasveer ghalat: ${told()}`);
    if (f[10] !== null || !fresh(f[11], f[8], f[7]) || !fresh(f[12], f[11], f[8])) fail(`khaali screen ke baad tasveer ghalat: ${told()}`);
    // naya render (number 0) pichhle render ko bhool jata hai: aakhri shot A tha, naya bhi A se shuru — phir bhi nayi harkat
    const again = film(story);
    if (JSON.stringify(again) !== JSON.stringify(f)) fail('wahi video dobara → harkatein badal gayin (pichhle render ki yaad reh gayi)');
    if (JSON.stringify(f[0]) !== JSON.stringify(photoMove({ seed: seedOf(tall ? 's2_0' : 0), dur: 4, tall }))) fail('render ka pehla shot saaf shuru nahi hua (pichhle render ki yaad)');
    // harkat na chale (purana zoom / saada shot) to woh tasveer bhi bhula di jati hai
    if (shotMove({ ...A, old: true }, size, 3, 50) !== null || shotMove(A, size, 3, 51).name === 'hold' || shotMove({ ...A, plain: true }, size, 3, 52) !== null || shotMove(A, size, 3, 53).name === 'hold') fail('nakaam shot ke baad wahi tasveer "hold" ban gayi');
    shots += 2 * f.filter(Boolean).length;
  }
  console.log(`harkat: ${shots} shots ka hisaab — saaton harkatein, teen shots mein koi qisam do dafa nahi, khirki hamesha tasveer ke andar aur hamwar; lambi tasveer ke do framing, mohar ka waqfa bina uchhal, clip aur naye render ke baad nayi harkat`);
}

/**
 * Storage band ho to video shuru hi na ho (2026-12-14: Vercel ne muft hadd par poora store band kar diya, har link
 * 403 "Your store is blocked"). Awaaz ke paise tab zaya hote hain jab awaaz ban jaye aur file na rakhi ja sake.
 */
async function storageGuard() {
  const Fi = require('../worker/lib/files');
  const fail = (m) => {
    throw new Error(`storage rok: ${m}`);
  };
  const res = (status, body) => ({ ok: status < 400, status, text: async () => body });
  const good = await Fi.storageCheck({ blob: true, write: async () => 'https://x/checks/alive.txt?v=1', read: async () => res(200, 'ok') });
  if (!good.ok) fail('chalti storage ko band kaha');
  const blocked = await Fi.storageCheck({ blob: true, write: async () => 'https://x/checks/alive.txt?v=1', read: async () => res(403, 'Your store is blocked\n') });
  if (blocked.ok || blocked.why !== '403 Your store is blocked') fail(`band store nahi pakra: ${JSON.stringify(blocked)}`);
  const noWrite = await Fi.storageCheck({ blob: true, write: async () => { throw new Error('Vercel Blob: This store has been suspended.'); }, read: async () => res(200, 'ok') });
  if (noWrite.ok || !/suspended/.test(noWrite.why)) fail('likhne ki nakami nahi pakri');
  const local = await Fi.storageCheck({ blob: false, write: async () => { throw new Error('x'); } });
  if (!local.ok) fail('laptop ki local files par bhi roka');
  // do runs ek saath (2026-12-14): har jaanch ki apni file, kaam ke baad hata di jati hai; "nahi mili" (404) par ek dafa aur, band store par nahi
  const names = [];
  const gone = [];
  let reads = 0;
  const twice = { blob: true, waitMs: 0, write: async (n) => (names.push(n), `https://x/${n}?v=1`), del: async (u) => gone.push(...u) };
  const race = await Fi.storageCheck({ ...twice, read: async () => (reads++ ? res(200, 'ok') : res(404, 'Not Found')) });
  const again = await Fi.storageCheck({ ...twice, read: async () => res(200, 'ok') });
  if (!race.ok || !again.ok || reads !== 2) fail(`404 par dobara nahi dekha: ${JSON.stringify(race)} (${reads} dafa parha)`);
  if (names.length !== 3 || names[0] !== names[1] || names[2] === names[0] || names.some((n) => !/^checks\/alive-[a-z0-9]+-[a-z0-9]+\.txt$/.test(n))) fail(`jaanch ki file ka naam: ek jaanch mein wahi, har nayi jaanch mein alag hona chahiye: ${names}`);
  if (gone.length !== 2 || !gone.every((u) => /checks\/alive-/.test(u))) fail(`jaanch ki file kaam ke baad nahi hati: ${gone}`);
  let tries = 0;
  const still = await Fi.storageCheck({ blob: true, waitMs: 0, write: async (n) => `https://x/${n}`, read: async () => (tries++, res(404, 'Not Found')) });
  const fast = await Fi.storageCheck({ blob: true, waitMs: 0, write: async (n) => `https://x/${n}`, read: async () => (tries++, res(403, 'blocked')) });
  if (still.ok || fast.ok || tries !== 3) fail(`nakami par ghalat ginti: 404 par 2 dafa aur 403 par 1 dafa parhna tha, kul ${tries}`);
  await Fi.needStorage(); // yahan Blob token nahi: guzar jana chahiye
  console.log('storage rok: band store aur likhne ki nakami pakri jati hai, chalti storage guzar jati hai');
}

/**
 * GitHub storage (lib/ghstore.js, 2026-12-14): rasta ↔ release / file ka naam, link aur us ka dastakhat, aur dashboard
 * ka /gh/ rasta ghalat dastakhat par kuch na khole. GitHub se asli baat cheet yahan nahi hoti (MOCK): woh "check"
 * action aur asli run dikhate hain.
 */
async function ghStore() {
  const G = require('../worker/lib/ghstore');
  const Fi = require('../worker/lib/files');
  const fail = (m) => {
    throw new Error(`github storage: ${m}`);
  };
  if (G.ON || Fi.STORE !== 'local') fail('test mode mein asli storage chalu hai');
  const a = G.place('videos/20261212-7fdd/audio/L7.mp3');
  const b = G.place('brand/intro.mp4');
  const c = G.place('previews/abc-eleven_v4.mp3');
  if (a.tag !== 'dx-20261212-7fdd' || a.asset !== 'audio__L7.mp3' || b.tag !== 'dx-files' || b.asset !== 'brand__intro.mp4' || c.asset !== 'previews__abc-eleven_v4.mp3') fail(`jagah ghalat: ${JSON.stringify([a, b, c])}`);
  for (const x of [a, b, c]) if (G.pathFrom(x.tag, x.asset) !== x.path) fail(`naam se rasta wapas nahi bana: ${x.path}`);
  const url = G.urlOf(879746678, 'videos/20261212-7fdd/final.mp4');
  const p = G.parse(`${url}?v=k2`);
  if (!p || p.id !== '879746678' || p.path !== 'videos/20261212-7fdd/final.mp4' || !G.goodSig(p.id, p.sig)) fail(`link wapas nahi parha gaya: ${url}`);
  if (G.goodSig('879746679', p.sig) || G.goodSig(p.id, 'x') || G.goodSig(p.id, '')) fail('ghalat dastakhat maan liya');
  if (!G.isUrl(`https://dx.vercel.app${url}`) || G.isUrl('/files/videos/a/final.mp4') || Fi.isGhUrl('https://x.public.blob.vercel-storage.com/gh/1.a/x')) fail('link ki pehchan ghalat');
  if (Fi.pathOf(`${url}?v=k2`) !== 'videos/20261212-7fdd/final.mp4' || !Fi.isGhUrl(url) || Fi.isLocalUrl(url) || Fi.isBlobUrl(url)) fail('files.js link ko nahi pehchana');
  if (Fi.mimeOf('final.mp4?v=1') !== 'video/mp4') fail('file ki qism');
  // dashboard: ghalat dastakhat → 403; sahi dastakhat lekin storage juri nahi (test mode) → 503. Login ke baghair.
  const st = (u) => apiCall('GET', u).then(() => 200, (e) => Number(/: (\d{3}) /.exec(e.message)?.[1]));
  if ((await st(`/api/index?route=gh/879746678.AAAAAAAAAAAAAAAA/videos/x/final.mp4`)) !== 403) fail('ghalat dastakhat par 403 nahi');
  if ((await st(`/api/index?route=${url.slice(1)}`)) !== 503) fail('storage ke baghair 503 nahi');
  console.log('github storage: rasta, naam, link aur dastakhat theek; ghalat link nahi khulta');
}

/**
 * Video ke andar ki khaas cheezein (lib/fx.js, 2026-12-09): shuru ka sawal logo se pehle, bare number, "SACH ya AFSANA"
 * ki mohar. Yahan: AI ka ulta seedha jawab saaf ho, mohar hamesha kahani ke aakhir mein lage aur andaze se na lage,
 * AI na chale to seedhe qaide, waqt (captions / chapters) cold open ke saath sahi rahe, aur ASS file mein har cheez
 * apne lamhe par ho. Asli shakal GitHub ka selftest dikhata hai (ffmpeg + libass).
 */
function videoFx() {
  const FX = require('../worker/lib/fx');
  const C = require('../worker/lib/captions');
  const R = require('../worker/lib/render');
  const fail = (m) => {
    throw new Error(`fx: ${m}`);
  };
  const L = (n, section, text, card = '') => ({ id: `L${n}`, section, text_roman: text, text_ur: text, mood: 'calm', visual: { card } });
  const lines = [
    L(1, 'hook', 'Kya aap jante hain ke is qile mein raat ko jana kyun mana hai?'),
    L(2, 'hook', 'Aaj ki video mein paanch jaghein hain.'),
    L(3, 'intro', 'Chaliye shuru karte hain.'),
    L(4, 'body1', 'Yeh qila satrah so pachasi mein bana tha.', '1785'),
    L(5, 'body1', 'Yahan ke log kehte hain ke raat ko cheekhein aati hain.'),
    L(6, 'body1', 'Lekin kya yeh sach hai?'),
    L(7, 'cta', 'Channel ko subscribe karein.'),
    L(8, 'body2', 'Is shehar mein chalees hazaar log rehte the.', '40,000 PEOPLE'),
    L(9, 'body2', 'Phir yeh achanak veeran ho gaya.', 'JULY 2015'),
    L(10, 'outro', 'Aap ka kya khayal hai?'),
  ];
  const ai = FX.cleanFx(
    {
      cold_text: 'raat ko jana {kyun} mana hai?',
      numbers: [
        { line: 'L4', num: '1785', unit: '', say: 'satrah so pachasi' },
        { line: 'L4', num: '99', unit: 'DOBARA', say: 'x' }, // ek line par ek hi number
        { line: 'L8', num: '40,000', unit: 'log', say: 'chalees hazaar log' },
        { line: 'L5', num: 'BOHAT', unit: '', say: 'cheekhein' }, // hindsa nahi → nahi
        { line: 'L77', num: '5', unit: '', say: '' }, // aisi line hai hi nahi
      ],
      stamps: [
        { line: 'L4', claim: 'raat ko cheekhein?', verdict: 'AFSANA', why: 'Only local tales.' }, // kahani ke beech ki line → aakhir (L6)
        { line: 'L6', claim: 'DOOSRI MOHAR', verdict: 'sach', why: '' }, // usi kahani par doosri → nahi
        { line: 'L8', claim: '40,000 LOG REHTE THE', verdict: 'sach', why: 'Census estimate.' },
        { line: 'L9', claim: 'SHAYAD', verdict: 'maybe', why: '' }, // faisla sach/afsana ke ilawa → nahi
        { line: 'L1', claim: 'HOOK PAR MOHAR', verdict: 'sach', why: '' }, // hook par kabhi nahi
        { line: 'L10', claim: 'OUTRO PAR MOHAR', verdict: 'afsana', why: '' },
      ],
    },
    lines,
    { myths: true }, // mohar sirf "Islamic Myths vs Facts" (myths_facts) ki video mein (2026-12-18)
  );
  const got = `${ai.cold_text} | ${ai.numbers.map((n) => `${n.line}:${n.num}:${n.unit}:${n.share}`).join(' ')} | ${ai.stamps.map((s) => `${s.after}:${s.verdict}:${s.claim}`).join(' ')}`;
  // share: line ke kis hisse par number bola jata hai ("satrah so pachasi" 39 mein se 9wen harf par = 0.23)
  const want = 'RAAT KO JANA KYUN MANA HAI? | L4:1785::0.23 L8:40,000:LOG:0.35 | L6:afsana:RAAT KO CHEEKHEIN? L9:sach:40,000 LOG REHTE THE';
  if (got !== want) fail(`AI ka jawab saaf nahi hua:\n  mila  ${got}\n  chahiye ${want}`);
  // aam video (myths nahi): AI mohar de bhi to nahi li jati; ayat / hadith / naam ke card wali line par bara number nahi
  const plainFx = FX.cleanFx({ stamps: [{ line: 'L8', claim: '40,000 LOG REHTE THE', verdict: 'sach', why: 'x' }], numbers: [{ line: 'L8', num: '40,000', unit: 'log', say: 'chalees hazaar log' }] }, lines.map((l) => (l.id === 'L8' ? { ...l, visual: { type: 'ayah' } } : l)));
  if (plainFx.stamps.length || plainFx.numbers.length) fail(`aam video mein mohar, ya ayat ki line par number: ${JSON.stringify(plainFx)}`);
  const cards = ['2500 BCE', '1785 - 1795', '33.5 METERS', 'JULY 2015', '8 MARCH 2014 · 1:19 AM', ''].map((c) => JSON.stringify(FX.cardPop(c))).join(' ');
  if (cards !== '{"num":"2500","unit":"BCE"} {"num":"1785-1795","unit":""} {"num":"33.5","unit":"METERS"} {"text":"JULY 2015"} {"text":"8 MARCH 2014 1:19 AM"} null') fail(`script ke card se number ghalat: ${cards}`);

  // naqsha: AI ke saath / AI ke baghair (seedhe qaide: mohar kabhi nahi, bara sawal nahi, card wale number)
  const dur = (id) => ({ L1: 5.2, L2: 3 })[id] || 4;
  const plan = FX.buildPlan(lines, ai, dur, 'k1');
  const rules = FX.buildPlan(lines, null, dur, 'k1');
  const show = (p) => `${p.by} cold=${p.cold.lines.join('+')}:${p.cold.text ? 'text' : '-'} pops=${p.pops.map((x) => `${x.line}:${x.num || x.text}`).join(',')} stamps=${p.stamps.map((s) => s.after).join(',')}`;
  if (show(plan) !== 'ai cold=L1:text pops=L4:1785,L8:40,000,L9:JULY 2015 stamps=L6,L9') fail(`naqsha ghalat: ${show(plan)}`);
  if (show(rules) !== 'rules cold=L1:- pops=L4:1785,L8:40,000,L9:JULY 2015 stamps=') fail(`AI ke baghair naqsha ghalat: ${show(rules)}`);
  if (FX.coldLines(lines, () => 2).join('+') !== 'L1+L2' || FX.coldLines(lines.slice(0, 3), () => 9).length) fail('shuru ki lines ghalat (chhoti pehli line ke saath doosri; bohat chhoti video mein koi nahi)');
  if (FX.keyOf(lines) === FX.keyOf(lines.map((l, i) => (i === 4 ? { ...l, text_roman: 'badli hui line' } : l))) || FX.keyOf(lines) !== FX.keyOf(lines.map((l) => ({ ...l })))) fail('script badalne par naqshe ka nishan nahi badla / bina badle badal gaya');

  // render ki lines: cold + bara sawal pehli line par, number, aur mohar ka waqfa kahani ke baad (script ki line nahi)
  const rows = FX.applyFx(lines.map((l) => ({ ...l, audio_dur: dur(l.id), shots: [] })), plan);
  const ids = rows.map((r) => `${r.id}${r.cold ? '*' : ''}${r.big ? '!' : ''}${r.pop ? '#' : ''}${r.stamp ? `=${r.stamp.verdict}` : ''}`).join(' ');
  if (ids !== 'L1*! L2 L3 L4# L5 L6 S-L6=afsana L7 L8# L9# S-L9=sach L10') fail(`render ki lines ghalat: ${ids}`);
  if (rows.find((r) => r.id === 'S-L6').text_roman || R.lineDur(rows.find((r) => r.id === 'S-L6')) !== C.STAMP_DUR || R.lineDur(rows[0]) !== R.snap(5.2 + R.GAP)) fail('mohar ke waqfe / line ki lambai ghalat');
  R.setPauses(rows); // asli render ki tarah: har line ke baad ka apna waqfa (voiceJoins neeche isi qaide ko jaanchta hai)

  // waqt: body mein lines ek ke baad ek; poori video mein cold logo (5s) se pehle, baqi us ke baad; mohar ka waqfa list mein nahi
  let t = 0;
  const body = rows.map((r) => {
    const row = { id: r.id, start: t, end: t + R.lineDur(r), gap: R.gapOf(r), text_roman: r.text_roman, text_ur: r.text_ur, cold: Boolean(r.cold), big: r.big, pop: r.pop, stamp: r.stamp };
    t = row.end;
    return row;
  });
  const fin = R.finalTimes(body, 5);
  const at = (id) => fin.find((x) => x.id === id);
  const coldDur = body[0].end;
  if (fin.length !== lines.length || at('L1').start !== 0 || Math.abs(at('L2').start - (coldDur + 5)) > 1e-6 || Math.abs(at('L7').start - at('L6').end - C.STAMP_DUR) > 1e-6) fail(`poori video ka waqt ghalat: ${JSON.stringify(fin.map((x) => [x.id, x.start]))}`);
  const chapters = C.chaptersText([{ line: 'L1', label: 'Sawal' }, { line: 'L4', label: 'Qila' }, { line: 'L8', label: 'Shehar' }], fin, 0);
  // L4 = cold 5.57 + logo 5 + L2 3.5 + L3 4.5 (dono ke baad naya hissa: 0.5s) = 18.57s ; L8 = … + mohar ka waqfa 3s = 38.83s
  if (chapters !== '0:00 Sawal\n0:18 Qila\n0:38 Shehar') fail(`chapters ghalat: ${chapters.replace(/\n/g, ' / ')}`);
  if ((C.buildSrt(fin, 'roman').match(/-->/g) || []).length !== lines.length) fail('SRT mein mohar ka waqfa aa gaya ya koi line reh gayi');

  // ASS: captions teh 1 par, khaas cheezein apne lamhe par; fx:false par sirf captions; Shorts mein bara sawal nahi jata
  const ass = C.buildAss(body, { lang: 'roman', fontBold: 'Noto Sans', fxFont: 'Anton', fxAnton: true });
  const ev = ass.split('\n').filter((x) => x.startsWith('Dialogue:'));
  const fxEv = ev.filter((x) => x.includes(',Fx,'));
  const has = (re) => fxEv.some((x) => re.test(x));
  if (/NaN|undefined|Infinity/.test(ass) || !ass.includes('Style: Fx,Anton,')) fail('ASS mein NaN / undefined ya Fx style nahi');
  if (ev.filter((x) => x.includes(',Cap,')).some((x) => !x.startsWith('Dialogue: 1,'))) fail('captions teh 1 par nahi (kaali chadar un par aa jayegi)');
  // 26 harf se lamba sawal do lines mein: pehli safed, doosri sunehri
  if (!has(/^Dialogue: 2,0:00:00\.15,.*&HFFFFFF&.*\}RAAT KO JANA$/) || !has(/^Dialogue: 2,0:00:00\.27,.*&H5AC2E2&.*\}KYUN MANA HAI\?$/)) fail('shuru ka bara sawal ASS mein nahi');
  const l4 = body.find((x) => x.id === 'L4');
  const popAt = C.assTime(l4.start + 0.23 * (l4.end - l4.start - l4.gap) - 0.2); // l4.gap: usi hisse ki agli line se pehle 0.2s
  if (!has(new RegExp(`^Dialogue: 2,${popAt.replace(/\./g, '\\.')},.*\\}1785$`))) fail(`number apne lamhe (${popAt}) par nahi: ${fxEv.find((x) => x.endsWith('}1785'))}`);
  if (!has(/\}40,000$/) || !has(/\}LOG$/) || !has(/\}JULY 2015$/)) fail('number / unit / tareekh ASS mein nahi');
  const s6 = body.find((x) => x.id === 'S-L6');
  const hit = C.assTime(s6.start + C.STAMP_HIT);
  const stamp6 = fxEv.filter((x) => x.includes(`,${hit},`));
  if (stamp6.length !== 2 || !stamp6.some((x) => x.endsWith('}AFSANA')) || !stamp6.some((x) => /\\p1\}m -\d+ -\d+ l /.test(x)) || !stamp6.every((x) => x.includes('&H303BFF&'))) fail(`AFSANA ki mohar (${hit}) ghalat: ${JSON.stringify(stamp6)}`);
  if (!has(/\}TRUE$/) || !fxEv.some((x) => x.endsWith('}TRUE') && x.includes('&H58D034&')) || fxEv.filter((x) => x.endsWith('}TRUE OR MYTH?')).length !== 2 || !has(/\}RAAT KO CHEEKHEIN\?$/)) fail('SACH ki mohar / sawal ki patti / baat ASS mein nahi');
  if (fxEv.filter((x) => x.startsWith('Dialogue: 0,')).length !== 3) fail('kaali chadar: bara sawal + do mohar = 3 honi chahiye');
  if (C.buildAss(body, { lang: 'roman', fx: false }).includes(',Fx,,')) fail('fx:false par bhi khaas cheezein aa gayin');
  if (C.buildAss(body, { lang: 'none', fxFont: 'Anton', fxAnton: true }).includes(',Cap,,') || !C.buildAss(body, { lang: 'none' }).includes('}AFSANA')) fail('captions band hon to bhi khaas cheezein rehni chahiye, captions nahi');
  const sh = C.buildAss(body.map(({ big, ...x }) => x), { lang: 'roman', shorts: true, fxFont: 'Anton', fxAnton: true });
  if (/NaN|undefined/.test(sh) || !sh.includes('PlayResX: 1080') || sh.includes('KYUN MANA HAI?') || !sh.includes('}AFSANA') || !sh.includes('}1785')) fail('Shorts ki ASS ghalat (bara sawal nahi jana chahiye; number aur mohar jani chahiye)');
  if (C.twoLines('PILOT KE AAKHRI LAFZ: GOOD NIGHT', 26).join(' / ') !== 'PILOT KE AAKHRI / LAFZ: GOOD NIGHT' || C.twoLines('CHHOTA SAWAL?', 26).length !== 1) fail('lambe lafz do lines mein nahi bate');
  console.log(`fx: shuru ka sawal logo se pehle, ${plan.pops.length} bare number, ${plan.stamps.length} mohar (kahani ke aakhir mein, andaze se nahi); waqt aur ASS theek`);
}

/**
 * Fehrist wali video (lib/fx.js items, 2026-12-14): "5 khaufnak jagahein" jaisi video mein har cheez ke elaan wali line
 * par number card ("01 · KOT DIJI FORT") aur jab tak us ki baat ho kone mein "1/3 · NAAM". Yahan: ghalat / adhoori
 * ginti par koi card nahi (screen par ghalat number se behtar), AI ke baghair bole hue elaan se pehchan, card apni
 * line par akela (us par bara number nahi), tag subscribe wali line aur ikhtitam par nahi, aur ASS mein har cheez apne
 * lamhe par. Asli shakal GitHub ka selftest dikhata hai (nakli script ab 3 cheezon ki fehrist hai).
 *
 * Usool (jaanch ke baad, usi din): card sirf wahan jahan number BOLA gaya ho. Kaun si line kis number par hai yeh
 * script ki elaan wali lines batati hain ("Number aik: …" / "نمبر ایک، …", lib/list.js), AI sirf naam deta hai. Is
 * liye yahan yeh bhi: elaan ki pehchan (roman aur Urdu), har ghalat ginti ki wajah (khala, ulti ginti, dohraya hua,
 * anjana number, hook / ikhtitam mein elaan, 10 se zyada), AI ki adhoori fehrist se ghalat "x/N" na bane, aur Shorts
 * mein card hook ke title ke neeche.
 */
function listFx() {
  const FX = require('../worker/lib/fx');
  const C = require('../worker/lib/captions');
  const fail = (m) => {
    throw new Error(`fehrist: ${m}`);
  };
  const LS = require('../worker/lib/list');
  // ur = awaaz wali Urdu likhai (na di jaye to roman hi; elaan phir bhi roman se pehchana jata hai)
  const L = (n, section, text, card = '', ur = text) => ({ id: `L${n}`, section, text_roman: text, text_ur: ur, mood: 'calm', visual: { card } });
  const lines = [
    L(1, 'hook', 'Pakistan ki teen jaghein jahan raat ko koi nahi jata.'),
    L(2, 'hook', 'Aakhri jagah sab se khaufnak hai.'),
    L(3, 'intro', 'Chaliye shuru karte hain.'),
    L(4, 'body1', 'Number aik: Kot Diji ka qila.', '1', 'نمبر ایک، کوٹ ڈیجی کا قلعہ۔'),
    L(5, 'body1', 'Yeh qila satrah so pachasi mein bana tha.', '1785'),
    L(6, 'body1', 'Log kehte hain yahan raat ko cheekhein aati hain.'),
    L(7, 'cta', 'Channel ko subscribe karein.'),
    L(8, 'body2', 'Number do: Mohenjo-daro.', '', 'نمبر دو، موئن جو دڑو۔'),
    L(9, 'body2', 'Yahan chalees hazaar log rehte the.', '40,000'),
    L(10, 'climax', 'Number teen: Hiran Minar.', '', 'نمبر تین، ہرن مینار۔'),
    L(11, 'climax', 'Yeh minar ek hiran ki yaad mein bana.'),
    L(12, 'outro', 'Aap ka kya khayal hai?'),
    L(13, 'outro', 'Comment mein zaroor batayein.'),
  ];
  const swap = (id, text, ur = text, section) => lines.map((l) => (l.id === id ? { ...l, text_roman: text, text_ur: ur, section: section || l.section } : l));

  // ---- elaan wali line ki pehchan (lib/list.js announced): roman aur Urdu dono, hindse, Arabi huroof, "Number one"
  const A = (ro, ur = ro) => {
    const a = LS.announced({ text_roman: ro, text_ur: ur });
    return a ? `${a.n}${a.short ? '' : '+'}${a.rest ? `:${a.rest}` : ''}` : '-';
  };
  const seenA = [
    A('Number aik: Kot Diji ka qila.'), A('', 'نمبر پانچ، شاہی قلعہ۔'), A('Number 7: Shahi Qila', 'نمبر ۷، شاہی قلعہ'), A('Pehla', 'نمبر ايك، كوٹ'), A('Number one: X', 'نمبر ون، ایکس'),
    A('Number do: X', 'نمبر تین، ایکس'), A('Number terah: Hiran Minar.'), // roman aur Urdu alag / anjana number (aage ":" hai) → 0
    A('Number teen par hai Hiran Minar jo Sheikhupura mein Mughal badshah Jahangir ne banwaya tha.'), // lamba jumla, number pehchana → elaan (+ = chhota nahi)
    A('Number plate ke baghair gaari chalana is mulk mein bohat bara jurm mana jata hai.'), A('Is ka number aik hai.'), A('Numbers ka khel.'), // elaan nahi
  ].join(' | ');
  if (seenA !== '1:kot diji ka qila | 5 | 7:shahi qila | 1 | 1:x | 0:x | 0 | 3+:par hai hiran minar jo sheikhupura mein mughal badshah jahangir ne banwaya tha | - | - | -') fail(`elaan wali line ki pehchan ghalat: ${seenA}`);
  // aam jumla jo "Number" se shuru hota hai elaan nahi: number ka lafz anjana ho to elaan sirf tab jab us ke baad ":" / "،" / dash ho
  const plainA = [A('Number plate zaroori hai.'), A('Number plate se police ko pehla suraagh mila.'), A('نمبر پلیٹ ضروری ہے۔', 'نمبر پلیٹ ضروری ہے۔'), A('Number terah, Hiran Minar.'), A('', 'نمبر تیرہ، ہرن مینار۔'), A('Number ek dushman America tha.')].join(' | ');
  if (plainA !== '- | - | - | 0 | 0 | 1:dushman america tha') fail(`"Number" se shuru hone wale aam jumle ki pehchan ghalat: ${plainA}`);
  // elaan se pehle ek jorne wala lafz (aur / ab / phir) ho to bhi elaan; koi aur lafz ho to nahi
  const fillA = [A('Aur number do: Mohenjo-daro.'), A('Ab number teen: Hiran Minar.', 'اب نمبر تین، ہرن مینار۔'), A('', 'اور نمبر دو، موئن جو دڑو۔'), A('Phir number chaar, Shahi Qila'), A('Lekin number do: X'), A('Aur phir number do: X')].join(' | ');
  if (fillA !== '2:mohenjo daro | 3:hiran minar | 2 | 4:shahi qila | - | -') fail(`"Aur number do: …" jaisi line ki pehchan ghalat: ${fillA}`);
  // cut = woh jagah jahan se cheez ka naam shuru hota hai (script se ginti hatani pare to sirf sira kat-ta hai)
  const cutOf = (ro, ur) => {
    const a = LS.announced({ text_roman: ro, text_ur: ur });
    return `${ro.slice(a.cut.roman)} / ${ur.slice(a.cut.urdu)}`;
  };
  const cuts = [cutOf('Number aik: Kot Diji ka qila.', 'نمبر ایک، کوٹ ڈیجی کا قلعہ۔'), cutOf('Aur number do - Mohenjo-daro.', 'اور نمبر دو: موئن جو دڑو۔'), cutOf('Number teen.', 'نمبر تین۔')].join(' | ');
  if (cuts !== 'Kot Diji ka qila. / کوٹ ڈیجی کا قلعہ۔ | Mohenjo-daro. / موئن جو دڑو۔ |  / ') fail(`elaan ka sira kaatne ki jagah ghalat: ${cuts}`);

  // ---- boli hui fehrist (spokenList): poori aur theek ho to cheezein, warna khaali aur wajah
  const sp = (ls) => {
    const r = LS.spokenList(ls);
    return r.items.length ? r.items.map((x) => `${x.line}:${x.n}`).join(' ') : `nahi(${r.shaped}): ${r.why}`;
  };
  if (sp(lines) !== 'L4:1 L8:2 L10:3') fail(`boli hui fehrist ghalat: ${sp(lines)}`);
  const eleven = Array.from({ length: 11 }, (_, i) => L(i + 1, `body${i + 1}`, `Number ${['aik', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau', 'das', 'gyarah'][i]}: Cheez.`));
  const badLists = {
    'ginti mein khala (1, 2, 4)': [swap('L10', 'Number chaar: Hiran Minar.', 'نمبر چار، ہرن مینار۔'), /L10 par number 4 bola gaya, 3 aana tha/],
    'ulti ginti (3, 2, 1)': [swap('L4', 'Number teen: Kot Diji ka qila.').map((l) => (l.id === 'L10' ? { ...l, text_roman: 'Number aik: Hiran Minar.', text_ur: 'Number aik: Hiran Minar.' } : l)), /L4 par number 3 bola gaya, 1 aana tha/],
    'dohraya hua elaan': [[...lines.slice(0, 11), L(14, 'climax', 'Number aik: dobara wohi.'), ...lines.slice(11)], /L14 par number 1 bola gaya, 4 aana tha/],
    'sirf do elaan': [lines.filter((l) => l.id !== 'L10'), /2 elaan hain/],
    'gyarah cheezein': [eleven, /11 elaan hain; fehrist 3 se 10/],
    'teesri cheez ka elaan ikhtitam ke hisse mein (wahan dekha nahi jata) → sirf do': [swap('L10', 'Number teen: Hiran Minar.', 'نمبر تین، ہرن مینار۔', 'outro'), /2 elaan hain/],
    'anjana number': [swap('L10', 'Number terah: Hiran Minar.'), /L10 elaan jaisi line hai lekin number samajh nahi aaya/],
    'roman aur Urdu alag': [swap('L8', 'Number do: Mohenjo-daro.', 'نمبر تین، موئن جو دڑو۔'), /L8 .*roman mein number 2 hai aur Urdu mein 3/],
    // teesra jaiza F8 (jaiza lene wale ki line): number sirf roman / captions mein, awaaz (text_ur) koi number nahi bolti
    'elaan sirf roman mein (awaaz number nahi bolti)': [swap('L4', 'Number aik: Kot Diji ka qila.', 'کوٹ ڈیجی کا قلعہ۔'), /L4 ka elaan sirf roman mein hai/],
    // bina nishan ka jumla jo ginti se AAGE ka number bole agli cheez ka elaan ho sakta hai: saath koi aur ulajhan ho to kuch nahi
    'aam jumla + bina nishan ka "Number chaar …"': [[...lines.slice(0, 9), L(14, 'body2', 'Number ek dushman America tha.'), ...lines.slice(9, 11), L(15, 'climax', 'Number chaar Shahi Qila'), ...lines.slice(11)], /L14 par number 1 bola gaya, 3 aana tha/],
  };
  for (const [why, [ls, re]] of Object.entries(badLists)) if (!re.test(sp(ls)) || LS.spokenList(ls).items.length) fail(`${why}: card nahi banne chahiye the aur wajah likhi jani thi — ${sp(ls)}`);
  // hook / taaruf / subscribe wali line / ikhtitam ki "Number …" line jhalak ya sawal hai: fehrist us se nahi tooti.
  // Cheez ke hisse ka aam jumla bhi nahi torta: "Number plate zaroori hai." (number ka lafz nahi) aur "Number ek dushman
  // America tha." (number ke baad nishan nahi, aur sikhayi hui shakal wale elaan akele poori ginti hain).
  const stillGood = {
    'hook mein jhalak': swap('L2', 'Number teen aap ke hosh ura dega.'),
    'ikhtitam mein sawal': swap('L13', 'Number aik par aap ki kya raye hai?'),
    'subscribe wali line': swap('L7', 'Number do se pehle channel ko subscribe karein.'),
    'cheez ke hisse mein "Number plate …"': [...lines.slice(0, 5), L(14, 'body1', 'Number plate zaroori hai.'), ...lines.slice(5)],
    'cheez ke hisse mein "Number ek dushman …"': [...lines.slice(0, 9), L(14, 'body2', 'Number ek dushman America tha.'), ...lines.slice(9)],
  };
  for (const [why, ls] of Object.entries(stillGood)) if (sp(ls) !== 'L4:1 L8:2 L10:3') fail(`${why}: fehrist rehni chahiye thi — ${sp(ls)}`);
  // bina nishan ka elaan ("Number chaar Shahi Qila") akela ho to elaan hi hai: chaar cheezein
  const fourth = [...lines.slice(0, 11), L(15, 'climax2', 'Number chaar Shahi Qila', '', 'نمبر چار شاہی قلعہ'), ...lines.slice(11)];
  if (sp(fourth) !== 'L4:1 L8:2 L10:3 L15:4' || LS.spokenList(fourth).clean !== 3 || LS.spokenList(stillGood['cheez ke hisse mein "Number ek dushman …"']).shaped !== 4) fail(`bina nishan ka chautha elaan / clean ki ginti ghalat: ${sp(fourth)}`);
  const plain = lines.filter((l) => !/^Number/.test(l.text_roman));
  if (sp(plain) !== 'nahi(0): ') fail(`aam video: ${sp(plain)}`);

  // ---- AI sirf naam deta hai (itemNames): saaf Latin bare huroof; ginti ki koi baat yahan nahi
  const good = [
    { line: 'L4', n: 1, name: 'kot diji {fort}', sub: 'sindh, pakistan' },
    { line: 'L8', n: 2, name: 'Mohenjo-daro', sub: 'MOHENJO-DARO' }, // chhoti line naam hi ho → khaali
    { line: 'L10', n: 3, name: 'Hiran Minar', sub: 'Sheikhupura' },
  ];
  const show = (items) => items.map((x) => `${x.line}:${x.n}:${x.name}:${x.sub}`).join(' | ');
  const want = 'L4:1:KOT DIJI FORT:SINDH, PAKISTAN | L8:2:MOHENJO-DARO: | L10:3:HIRAN MINAR:SHEIKHUPURA';
  const names = FX.itemNames([...good, { line: 'L99', n: 4, name: 'KUCH' }, { line: 'L5', n: 9, name: 'موئن جو دڑو' }, { line: 'L4', n: 1, name: 'DOBARA' }], lines);
  if (show(names) !== want) fail(`AI ke naam saaf nahi hue: ${show(names)}`);
  // zer-zabar wale huroof apne saade harf (point: "Muñecas" → "MU ECAS" nahi), terhe quotes aur lambi dash seedhe
  const accents = FX.itemNames([{ line: 'L4', n: 1, name: 'Isla de las Muñecas', sub: 'Réunion, 1857–1859' }, { line: 'L8', n: 2, name: 'Château d’If', sub: 'Øresund, Straße' }, { line: 'L10', n: 3, name: 'THE VERY LONG NAME OF A HAUNTED PLACE IN SINDH' }], lines);
  if (show(accents) !== "L4:1:ISLA DE LAS MUNECAS:REUNION, 1857-1859 | L8:2:CHATEAU D'IF:ORESUND, STRASSE | L10:3:THE VERY LONG NAME OF A:") fail(`naam ki safai (zer-zabar / lamba naam) ghalat: ${show(accents)}`);
  const pop = FX.cleanFx({ numbers: [{ line: 'L5', num: '1857–1859', unit: 'saal', say: 'x' }], stamps: [{ line: 'L5', claim: 'Réunion ka “raaz”?', verdict: 'sach', why: 'It’s recorded.' }] }, lines, { myths: true }); // mohar sirf Myths vs Facts ki video mein
  if (pop.numbers[0].num !== '1857-1859' || pop.stamps[0].claim !== 'REUNION KA "RAAZ"?' || pop.stamps[0].why !== "It's recorded.") fail(`number / mohar ki likhai ki safai ghalat: ${JSON.stringify(pop)}`);

  // ---- fehrist ki cheezein (listItems): line aur number SCRIPT se, naam AI se → mauzu se → elaan ke lafzon se
  const subjectOf = (id) => ({ L5: 'Kot Diji Fort', L10: 'Hiran Minar', L11: 'Hiran Minar' })[id] || '';
  const items = (ls, ns, so) => show(FX.listItems(ls, ns, so));
  if (items(lines, names) !== want) fail(`fehrist ghalat: ${items(lines, names)}`);
  // AI ki adhoori fehrist (3 mein se 2) → phir bhi teeno cheezein: ginti script ki hai, "2/2" kabhi nahi
  if (items(lines, names.slice(0, 2), subjectOf) !== 'L4:1:KOT DIJI FORT:SINDH, PAKISTAN | L8:2:MOHENJO-DARO: | L10:3:HIRAN MINAR:') fail(`AI ki adhoori fehrist: ${items(lines, names.slice(0, 2), subjectOf)}`);
  // AI ka naam kisi aur line par, ya us ka number bole hue number se alag → woh naam nahi liya jata
  const off = [{ ...names[0], line: 'L5' }, { ...names[1], n: 3 }, names[2]];
  if (items(lines, off, subjectOf) !== 'L4:1:KOT DIJI FORT: | L8:2:MOHENJO DARO: | L10:3:HIRAN MINAR:SHEIKHUPURA') fail(`ghalat jagah / ghalat number wala AI naam: ${items(lines, off, subjectOf)}`);
  if (items(lines, [], undefined) !== 'L4:1:KOT DIJI KA QILA: | L8:2:MOHENJO DARO: | L10:3:HIRAN MINAR:') fail(`AI aur mauzu ke baghair naam: ${items(lines, [])}`);
  // script mein elaan nahi (aam kahani, "72 din barf mein zinda") → AI kuch bhi kahe, koi card nahi; ginti ghalat → koi card nahi
  if (FX.listItems(plain, names).length || FX.listItems(badLists['ginti mein khala (1, 2, 4)'][0], names).length || FX.listItems(badLists['anjana number'][0], names).length) fail('bole hue elaan ke baghair / ghalat ginti par AI ki fehrist se card ban gaye');
  if (items(stillGood['hook mein jhalak'], names) !== want) fail(`hook mein "Number …" wali jhalak ke saath card nahi bane: ${items(stillGood['hook mein jhalak'], names)}`);
  if (FX.FX_V !== 1) fail(`FX_V ${FX.FX_V}: fehrist ke liye naqshe ka number nahi badalna (purani videos ke mohar aur number dobara tay ho jate)`);

  // naqsha: elaan wali line par bara number nahi (AI ka diya hua bhi nahi, script ka card bhi nahi)
  const ai = FX.cleanFx({ cold_text: 'TEEN KHAUFNAK JAGHEIN', numbers: [{ line: 'L4', num: '1', unit: '', say: 'aik' }, { line: 'L5', num: '1785', unit: '', say: 'satrah so pachasi' }], stamps: [{ line: 'L5', claim: 'RAAT KO CHEEKHEIN?', verdict: 'afsana', why: 'Only local tales.' }], items: good }, lines, { myths: true }); // mohar: Myths vs Facts ki video
  const plan = FX.buildPlan(lines, ai, () => 4, 'k1', subjectOf);
  const rules = FX.buildPlan(lines, null, () => 4, 'k1', subjectOf);
  if (show(plan.items) !== want || plan.pops.map((p) => p.line).join() !== 'L5,L9') fail(`naqsha ghalat: ${show(plan.items)} / pops ${plan.pops.map((p) => p.line)}`);
  if (show(rules.items) !== 'L4:1:KOT DIJI FORT: | L8:2:MOHENJO DARO: | L10:3:HIRAN MINAR:' || rules.pops.map((p) => p.line).join() !== 'L5,L9') fail(`AI ke baghair naqsha ghalat: ${show(rules.items)} / pops ${rules.pops.map((p) => p.line)}`);
  // aam video (koi elaan nahi): naqsha bilkul pehle jaisa — items ka khaana hi nahi (render.fx harf ba harf wohi)
  const plainPlan = FX.buildPlan(plain, { ...ai, items: names }, () => 4, 'k1');
  if ('items' in plainPlan || Object.keys(plainPlan).join() !== 'v,key,by,cold,pops,stamps' || Object.keys(FX.buildPlan(plain, null, () => 4, 'k1')).join() !== 'v,key,by,cold,pops,stamps') fail(`aam video (koi elaan nahi) ke naqshe mein fehrist ka khaana aa gaya: ${Object.keys(plainPlan).join()}`);

  // render ki lines: @ = number card, ~ = kone ka tag, # = bara number. Tag subscribe wali line aur ikhtitam par nahi; mohar ke waqfe par rehta hai.
  const rows = FX.applyFx(lines.map((l) => ({ ...l, audio_dur: 3.65, shots: [] })), plan);
  const ids = rows.map((r) => `${r.id}${r.cold ? '*' : ''}${r.big ? '!' : ''}${r.item ? `@${r.item.n}` : ''}${r.tag ? `~${r.tag.n}` : ''}${r.pop ? '#' : ''}${r.stamp ? `=${r.stamp.verdict}` : ''}`).join(' ');
  if (ids !== 'L1*! L2 L3 L4@1~1 L5~1# L6~1 S-L6~1=afsana L7 L8@2~2 L9~2# L10@3~3 L11~3 L12 L13') fail(`render ki lines ghalat: ${ids}`);
  if (JSON.stringify(rows.find((r) => r.id === 'L8').item) !== '{"n":2,"total":3,"name":"MOHENJO-DARO","sub":""}') fail(`card ki maloomat ghalat: ${JSON.stringify(rows.find((r) => r.id === 'L8').item)}`);
  if (FX.applyFx(lines, { ...plan, items: undefined }).some((r) => r.item || r.tag)) fail('purane naqshe (items ke baghair) par card ban gaya');

  // ASS: har line 4 sec, mohar ka waqfa 3 sec → L4 12s par, L8 31s par, L10 39s par
  let t = 0;
  const body = rows.map((r) => {
    const row = { id: r.id, start: t, end: t + (r.stamp ? 3 : 4), text_roman: r.text_roman, text_ur: r.text_ur, cold: Boolean(r.cold), big: r.big, pop: r.pop, stamp: r.stamp, item: r.item, tag: r.tag };
    t = row.end;
    return row;
  });
  const fxOf = (ass) => ass.split('\n').filter((x) => x.startsWith('Dialogue:') && x.includes(',Fx,'));
  const ass = C.buildAss(body, { lang: 'roman', fontBold: 'Noto Sans', fxFont: 'Anton', fxAnton: true });
  const ev = fxOf(ass);
  const has = (re) => ev.some((x) => re.test(x));
  const sec = (x) => x.split(':').reduce((n, v) => n * 60 + Number(v), 0);
  const upsideDown = (list) => list.find((x) => !(sec(x.split(',')[1]) < sec(x.split(',')[2])));
  if (/NaN|undefined|Infinity/.test(ass) || upsideDown(ev)) fail(`ASS mein NaN / ulta waqt: ${upsideDown(ev)}`);
  // number ITEM_HIT par apni jagah lagta hai: event line ke 0.04s baad shuru, aur card ITEM_SHOW tak
  const at = (s) => C.assTime(s).replace(/\./g, '\\.');
  if (!has(new RegExp(`^Dialogue: 3,${at(12.04)},${at(12.04 + C.ITEM_SHOW)},.*&H5AC2E2&.*\\\\t\\(0,${Math.round((C.ITEM_HIT - 0.04) * 1000)},.*\\}01$`))) fail(`number "01" apne lamhe par nahi: ${ev.find((x) => x.endsWith('}01'))}`);
  if (!has(/\}02$/) || !has(/\}03$/) || has(/\}1$/)) fail('02 / 03 ka card nahi, ya elaan wali line par bara number "1" bhi aa gaya');
  if (!has(new RegExp(`^Dialogue: 2,${at(12 + C.ITEM_HIT + 0.08)},.*\\\\move\\(.*&HFFFFFF&.*\\}KOT DIJI FORT$`)) || !has(/\\fsp\d+.*\}SINDH, PAKISTAN$/)) fail('naam / jagah ki line card mein nahi');
  if (!has(new RegExp(`^Dialogue: 2,${at(12 + C.ITEM_HIT - 0.04)},.*\\\\fscx3\\\\t\\(0,300,.*\\\\p1\\}m -210 -3 l 210 -3 210 3 -210 3`))) fail(`lakeer nahi: ${ev.find((x) => x.includes('fscx3'))}`);
  // dandiyan: 1/3 par ek sunehri + do madham; 3/3 par do safed + ek sunehri
  const ticks = (s) => ev.filter((x) => x.includes(`,${C.assTime(s + C.ITEM_HIT + 0.34)},`) && x.includes('\\p1')).map((x) => `${/\\c(&H\w+&)/.exec(x)[1]}${/\\1a&H(\w+)&/.exec(x)[1]}x${(x.match(/m /g) || []).length}`).join(' ');
  if (ticks(12) !== '&H5AC2E2&00x1 &HFFFFFF&99x2' || ticks(39) !== '&HFFFFFF&33x2 &H5AC2E2&00x1') fail(`ginti ki dandiyan ghalat: "${ticks(12)}" / "${ticks(39)}"`);
  if (ev.filter((x) => x.startsWith('Dialogue: 0,')).length !== 5) fail('kaali chadar: bara sawal + ek mohar + teen card = 5 honi chahiye');
  // kone ka tag: card ke jate hi (ITEM_SHOW − 0.11s) se us cheez ki aakhri line tak; mohar ke waqfe (24–27s) par bhi; subscribe wali line par nahi
  const tagFrom = (s) => C.assTime(s + 0.04 + C.ITEM_SHOW - 0.15);
  const tag = (label) => ev.filter((x) => x.endsWith(`}${label}`)).map((x) => x.split(',').slice(1, 3).join('-')).join(' ');
  if (tag('1/3') !== `${tagFrom(12)}-${C.assTime(27)}` || tag('2/3') !== `${tagFrom(31)}-${C.assTime(39)}` || tag('3/3') !== `${tagFrom(39)}-${C.assTime(47)}`) fail(`kone ka tag ghalat waqt par: ${tag('1/3')} | ${tag('2/3')} | ${tag('3/3')}`);
  // tag ki shakal: sunehri dabba (56,48) 64 uncha, us se juri kaali patti jo naam ke bilkul barabar hai (Anton ke
  // huroof ki asli chaurai: "KOT DIJI FORT" = 2.881 × fs → 221 + dono taraf 22), naam patti ke beech mein
  const bar = (x, w, color) => new RegExp(`^Dialogue: 2,.*\\\\pos\\(${x},48\\).*${color}.*\\\\p1\\}m 0 0 l ${w} 0 ${w} 64 0 64`);
  if (!has(bar(56, 90, '&H5AC2E2&')) || !has(bar(146, 265, '&H000000&\\\\1a&H5C&')) || ev.filter((x) => x.startsWith('Dialogue: 3,') && x.includes('\\pos(279,75)') && x.endsWith('}KOT DIJI FORT')).length !== 1) fail(`kone ke tag ka dabba / patti / naam ghalat: ${ev.filter((x) => x.includes(',48)') || (x.includes('\\pos(') && x.endsWith('}KOT DIJI FORT'))).slice(0, 3).join(' || ')}`);
  // bohat chhoti line: card line se bahar nahi jata; Shorts: card hai, kone ka tag nahi (wahan logo hota hai); doosra font: NaN nahi
  const tiny = fxOf(C.buildAss([{ id: 'L1', start: 10, end: 11.2, text_roman: 'Number aik: X.', item: { n: 1, total: 3, name: 'X', sub: 'Y' }, tag: { n: 1, total: 3, name: 'X' } }], { lang: 'roman', fxFont: 'Anton', fxAnton: true }));
  if (upsideDown(tiny) || tiny.some((x) => sec(x.split(',')[2]) > 11.2 + 1e-6) || !tiny.some((x) => x.endsWith('}01'))) fail(`chhoti line ka card ghalat: ${JSON.stringify(tiny.map((x) => x.split(',').slice(1, 3)))}`);
  const sh = C.buildAss(body.map(({ big, tag: _t, ...x }) => x), { lang: 'roman', shorts: true, fxFont: 'Anton', fxAnton: true });
  const shTag = C.buildAss(body.map(({ big, ...x }) => x), { lang: 'roman', shorts: true, fxFont: 'Anton', fxAnton: true });
  if (/NaN|undefined/.test(sh) || !sh.includes('}01') || !sh.includes('}KOT DIJI FORT') || shTag.includes('}1/3') || upsideDown(fxOf(sh))) fail('Shorts ki ASS ghalat (card jana chahiye, kone ka tag nahi)');
  const long = C.buildAss([{ id: 'L1', start: 0, end: 4, item: { n: 12, total: 12, name: 'THE VERY LONG NAME OF A PLACE', sub: 'KHYBER PAKHTUNKHWA, 1857' }, tag: { n: 12, total: 12, name: 'THE VERY LONG NAME OF A PLACE' } }], { lang: 'none', shorts: true, fxFont: 'Noto Sans', fxAnton: false });
  if (/NaN|undefined|Infinity/.test(long + C.buildAss(body, { lang: 'none', fxFont: 'Noto Sans', fxAnton: false })) || !long.includes('}THE VERY LONG') || !long.includes('}12')) fail('lamba naam / doosra font: ASS ghalat');
  // Shorts: upar hook ka title 3 lines tak ho sakta hai (~505px par khatam). Card ek tay shuda lakeer se latakta hai:
  // number bara aate waqt (140%) bhi 540px se upar nahi jata, aur sab se lamba dhaancha (do line ka naam + chhoti
  // line) 1200px se pehle khatam hota hai (captions ~1230px se shuru).
  const tall = fxOf(C.buildAss([{ id: 'L1', start: 0, end: 4, item: { n: 4, total: 5, name: 'SHAHI QILA KA SHEESH MAHAL', sub: 'LAHORE, PUNJAB' } }], { lang: 'none', shorts: true, fxFont: 'Anton', fxAnton: true }));
  const numEv = tall.find((x) => x.endsWith('}04')) || '';
  const numY = Number((/\\pos\(540,(\d+)\)/.exec(numEv) || [])[1]);
  const numFs = Number((/\\fs(\d+)/.exec(numEv) || [])[1]);
  const numTop = numY + 0.062 * numFs - 0.7 * 0.496 * numFs; // huroof ka beech − 140% bare number ki aadhi unchai
  const lowest = Math.max(...tall.filter((x) => x.includes('\\p1') && !x.startsWith('Dialogue: 0,')).map((x) => Number(/\\pos\(\d+,(\d+)\)/.exec(x)[1])));
  if (!(numTop >= 540 && numTop < 600) || !(lowest + 9 <= 1200) || tall.filter((x) => /\}(SHAHI QILA KA|SHEESH MAHAL)$/.test(x)).length !== 2) fail(`Shorts mein card ki jagah ghalat: number ka upar ka sira ${Math.round(numTop)}px (540 se neeche hona chahiye), dandiyan ${lowest}px par`);
  // naam khaali (AI ne nahi diya, elaan mein sirf number): sirf number, lakeer, dandiyan aur "2/5" ka dabba — khaali patti nahi
  const bare = fxOf(C.buildAss([{ id: 'L1', start: 0, end: 4, item: { n: 2, total: 5, name: '', sub: '' }, tag: { n: 2, total: 5, name: '' } }, { id: 'L2', start: 4, end: 8, tag: { n: 2, total: 5, name: '' } }], { lang: 'none', fxFont: 'Anton', fxAnton: true }));
  if (/NaN|undefined|Infinity/.test(bare.join('\n')) || !bare.some((x) => x.endsWith('}02')) || !bare.some((x) => x.endsWith('}2/5')) || bare.some((x) => (x.endsWith('}') && !x.endsWith('{\\p0}')) || x.includes('\\move(') || x.includes('&H5C&'))) fail(`naam ke baghair card / tag ghalat: ${bare.join(' || ').slice(0, 400)}`);

  // card ki halki awaaz: dhamak ITEM_HIT par; awaaz wali line ki lambai nahi badalti
  const snd = FX.itemSoundSpec();
  if (/NaN|undefined/.test(JSON.stringify(snd)) || snd.inputs.length !== 3 || !snd.graph.includes('amix=inputs=3:') || !snd.graph.includes(`adelay=${Math.round(C.ITEM_HIT * 1000)},`) || !snd.graph.endsWith('[a]') || !snd.mix.includes('duration=first')) fail(`card ki awaaz ka naqsha ghalat: ${JSON.stringify(snd)}`);
  console.log(`fehrist: ${plan.items.length} cheezon ke number card sirf bole hue elaan par (AI sirf naam deta hai), adhoori / ghalat ginti par kuch nahi (${Object.keys(badLists).length} qismein), kone ka tag, Shorts mein hook ke neeche; ASS aur awaaz ka naqsha theek`);
}

/**
 * Awaaz ke jor ke woh raaste jo selftest mein kabhi nahi chalte — ffmpeg ke baghair (F.run / F.probe yahan nakli hain):
 * (1) safai ka hisaab: file badle, bohat chhota nateeja ya ffmpeg ki ghalti ho to asli rahe, aur log mein ginti ke kitni
 * lines se 0.05s se kam kati; (2) music ki file hi na khule (naya aur purana dono mix nakaam) to video na ruke: us hisse
 * mein sirf awaaz — aur awaaz ka mix bhi na bane to ghalti aaye (khamosh video nahi).
 */
async function voiceGuards() {
  const R = require('../worker/lib/render');
  const F = require('../worker/lib/ffmpeg');
  const real = { run: F.run, probe: F.probe, log: console.log };
  const said = [];
  let runs = [];
  const fail = (m) => {
    throw new Error(`awaaz ke jor: ${m}`);
  };
  try {
    console.log = (...a) => said.push(a.join(' '));
    const durs = { 'L1.mp3': 4, 'L1_t.wav': 3.5, 'L2.mp3': 3, 'L2_t.wav': 2.98, 'L3.mp3': 2, 'L3_t.wav': 0.5, 'L4.mp3': 3 };
    F.probe = async (file) => ({ dur: durs[file] });
    F.run = async (args) => {
      runs.push(args);
      if (args.includes('L4.mp3') || args.includes('bad.mp3')) throw new Error('nakli ghalti: Invalid data found when processing input');
      return '';
    };
    // (1) L1 se 0.5s kati, L2 se sirf 0.02s (ginti mein), L3 ka nateeja asli ke 30% se kam aur L4 par ffmpeg ki ghalti → dono asli
    const rows = ['L1', 'L2', 'L3', 'L4'].map((id) => ({ id, afile: `${id}.mp3`, audio_dur: durs[`${id}.mp3`] }));
    await R.tidyVoice('.', [...rows, { id: 'S-L4', stamp: { claim: 'X', verdict: 'sach' }, hold: 3 }]);
    const got = rows.map((r) => `${r.afile}:${r.audio_dur}:${r.tidy}`).join(' ');
    if (got !== 'L1_t.wav:3.5:0.5 L2_t.wav:2.98:0.02 L3.mp3:2:undefined L4.mp3:3:undefined') fail(`safai ke baad lines ghalat: ${got}`);
    const first = runs.find((a) => a.includes('L1.mp3') && a.includes('pcm_s16le')) || []; // siron ke naap (silencedetect) wala hukm nahi
    if (first[first.indexOf('-af') + 1] !== R.tidyFilter() || first[first.length - 1] !== 'L1_t.wav' || !first.includes('pcm_s16le')) fail(`safai ka ffmpeg hukm ghalat: ${first.join(' ')}`);
    const tidyLine = said.find((x) => x.includes('awaaz ki safai')) || '';
    if (!/2 lines se 0\.5s khamoshi kati \(sab se zyada 0\.50s, L1; 1 lines se 0\.05s se kam\); 2 line jaisi thi waisi \(/.test(tidyLine)) fail(`safai ki log line ghalat: ${tidyLine}`);

    // (2) music ki file nahi khulti: pehle ek satah wala mix, phir purana, phir sirf awaaz (music ke baghair) — aur do khabarein
    runs = [];
    said.length = 0;
    const out = await R.mixAudio('.', { voice: 'v.m4a', music: 'bad.mp3', dur: 12.5, out: 'mix.m4a', lifts: [[3, 6]] });
    const mixes = runs.filter((a) => a[a.length - 1] === 'mix.m4a');
    const graph = (a) => (a || [])[(a || []).indexOf('-filter_complex') + 1] || '';
    const alone = mixes[2] || [];
    if (out !== 'mix.m4a' || mixes.length !== 3 || !graph(mixes[0]).includes("volume=volume='0.0588*(1+0.995*(") || !graph(mixes[1]).includes('sidechaincompress=threshold=0.035:ratio=4:attack=150:release=4000')) fail(`mix ki tarteeb ghalat (ek satah → purana → sirf awaaz): ${mixes.map((a) => a.join(' ')).join(' /// ')}`);
    if (alone.includes('bad.mp3') || alone.includes('-filter_complex') || alone[alone.indexOf('-af') + 1] !== 'apad=whole_dur=12.500,atrim=0:12.500') fail(`music ki file kharab ho to sirf awaaz wala mix nahi bana: ${alone.join(' ')}`);
    if (said.filter((x) => x.includes('KHABARDAR')).length !== 2 || !said.some((x) => x.includes('KHABARDAR — music nahi lag saki (mix.m4a: nakli ghalti') && x.endsWith('is hisse mein sirf awaaz'))) fail(`music na lagne ki khabar log mein nahi: ${said.join(' | ')}`);
    F.run = async () => {
      throw new Error('nakli ghalti: sab nakaam');
    };
    if (await R.mixAudio('.', { voice: 'v.m4a', music: 'bad.mp3', dur: 5, out: 'mix.m4a' }).then(() => true, () => false)) fail('awaaz ka mix bhi na bane to ghalti aani chahiye (khamosh video nahi)');
  } finally {
    F.run = real.run;
    F.probe = real.probe;
    console.log = real.log;
  }
  console.log('awaaz ke jor (ffmpeg ke baghair): safai ka hisaab aur kam kati lines ki ginti; music ki file na khule to us hisse mein sirf awaaz');
}

/**
 * Awaaz ke jor (2026-12-14, malik: "ek line bol kar doosri line mein jhatka lagta hai"). Yahan sirf hisaab: har line ke
 * baad ka waqfa, safai ka filter aur us ka faisla, music ki satah ka naqsha (ibarat JS mein chala kar), aur captions /
 * number ka waqt line ke apne waqfe ke saath. Asli awaaz GitHub ka selftest banata hai (ffmpeg).
 */
function voiceJoins() {
  const C = require('../worker/lib/captions');
  const R = require('../worker/lib/render');
  const fail = (m) => {
    throw new Error(`awaaz ke jor: ${m}`);
  };
  // 1) waqfa: usi hisse mein 0.2s, naya hissa / aakhri line 0.5s, logo (cold ke baad) aur mohar se pehle purana 0.35s
  const row = (id, section, extra = {}) => ({ id, section, audio_dur: 4, ...extra });
  const rows = R.setPauses([row('L1', 'hook', { cold: true }), row('L2', 'hook', { cold: true }), row('L3', 'hook'), row('L4', 'intro'), row('L5', 'body1'), row('L6', 'body1'), { id: 'S-L6', section: 'body1', stamp: { claim: 'X', verdict: 'sach' }, hold: 3 }, row('L7', 'body2'), row('L8', 'body2')]);
  const gaps = rows.map((r) => `${r.id}:${r.stamp ? '-' : r.gap}`).join(' ');
  if (gaps !== 'L1:0.2 L2:0.35 L3:0.5 L4:0.5 L5:0.2 L6:0.35 S-L6:- L7:0.2 L8:0.5') fail(`waqfa ghalat: ${gaps}`);
  const by = (id) => rows.find((r) => r.id === id);
  if (R.lineDur(by('L1')) !== R.snap(4.2) || R.lineDur(by('L3')) !== R.snap(4.5) || R.lineDur(by('L6')) !== R.snap(4.35) || R.lineDur(by('S-L6')) !== 3 || R.gapOf(by('S-L6')) !== 0) fail('line ki lambai apne waqfe ke saath nahi');
  if (R.lineDur({ audio_dur: 4 }) !== R.snap(4 + R.GAP) || R.lineDur({ audio_dur: 0.4, gap: 0.2 }) !== R.snap(1.2)) fail('waqfa tay na ho to purana 0.35s / kam se kam 1.2s nahi raha');
  // number card wali line (a.item — fehrist ka elaan): poori line kam se kam 2.6s. 1.4s ka elaan → waqfa 1.2s; 3s ka → apna
  // aam waqfa; 0.8s ka → 1.5s se zyada nahi; 2.3s ka, naye hisse se pehle → 0.5s (jo waise milta us se kam nahi)
  const item = { n: 1, total: 3, name: 'X' };
  const cards = R.setPauses([row('L1', 'a', { item, audio_dur: 1.4 }), row('L2', 'a', { item, audio_dur: 3 }), row('L3', 'a', { item, audio_dur: 0.8 }), row('L4', 'a', { item, audio_dur: 2.3 }), row('L5', 'b'), row('L6', 'b')]);
  const cardGaps = cards.map((r) => `${r.gap}/${R.lineDur(r)}`).join(' ');
  if (cardGaps !== '1.2/2.6 0.2/3.2 1.5/2.3 0.5/2.8 0.2/4.2 0.5/4.5') fail(`number card wali line ka waqfa ghalat: ${cardGaps}`);
  if (R.pauseNote(rows) !== 'render: lines ke beech waqfa — 3 jagah 0.2s (usi hisse mein), 3 jagah 0.5s (naya hissa), 2 jagah 0.35s (logo / mohar se pehle)' || !R.pauseNote(cards).endsWith(' 1 jagah 0.2s (usi hisse mein), 1 jagah 0.5s (naya hissa), 0 jagah 0.35s (logo / mohar se pehle), 4 number card wali lines (poori line 2.6s tak): L1 1.2s, L2 0.2s, L3 1.5s, L4 0.5s')) fail(`waqfe ki log line ghalat: ${R.pauseNote(rows)} / ${R.pauseNote(cards)}`);
  // timeline ka waqfa (captions / bare number isi par chalte hain) = line ke aakhir ki asli khamoshi: 1.2s tak barhai gayi
  // chhoti line mein 0.6s (us ka waqfa 0.2s hai), card wali line mein 1.2s; frames par gol hone se kam ho to waqfe se kam nahi
  const about = (a, b) => Math.abs(a - b) < 1e-6;
  if (!about(R.quietOf({ audio_dur: 0.6, gap: 0.2 }, 1.2), 0.6) || !about(R.quietOf({ audio_dur: 4, gap: 0.2 }, 4.2), 0.2) || R.quietOf({ audio_dur: 4.02, gap: 0.2 }, 4.2) !== 0.2 || R.quietOf({ stamp: {}, hold: 3 }, 3) !== 0 || !about(R.quietOf(cards[0], R.lineDur(cards[0])), 1.2)) fail('timeline ka waqfa line ki asli khamoshi nahi');
  // Short ki aakhri boli hui line ke baad end card aata hai: wahan 0.5s (beech wala 0.2s nahi) — line ki nakal par, asli line
  // jaisi thi; had mein jagah kam ho to utna hi; aakhir mein mohar ho, ya waqfa pehle se lamba ho (card wali line), to jaisa hai
  const sp = [row('L1', 'a', { gap: 0.2 }), row('L2', 'a', { gap: 0.2 })];
  const st = R.shortTail(sp, 3);
  if (st.length !== 2 || st[1].gap !== 0.5 || R.lineDur(st[1]) !== R.snap(4.5) || sp[1].gap !== 0.2 || st[0] !== sp[0]) fail('Short ki aakhri line ka waqfa 0.5s nahi hua / asli line badal gayi');
  if (!about(R.shortTail(sp, 0.1)[1].gap, 0.3) || R.shortTail(sp, -1)[1].gap !== 0.2 || R.shortTail([...sp, { id: 'S-L2', stamp: { claim: 'X', verdict: 'sach' }, hold: 3 }])[1].gap !== 0.2 || R.shortTail([cards[0]])[0].gap !== 1.2 || R.shortTail([]).length) fail('Short ki aakhri line: had / mohar / lambe waqfe ka qaida ghalat');

  // 2) safai: sirf siron par, ulta kar ke aakhir; pehli / aakhri oonchi awaaz se pehle ke 30ms asli awaaz ke rehte hain aur dono
  //    fade unhi par parte hain (siron par kul khamoshi wohi 0.05s / 0.08s); bohat chhota nateeja ya asli ke 30% se kam → asli file
  const f = R.tidyFilter();
  const cutF = 'silenceremove=start_periods=1:start_threshold=0.00562:start_silence=0.03,asetpts=PTS-STARTPTS';
  if (f !== `aformat=sample_rates=44100:channel_layouts=stereo,${cutF},areverse,${cutF},afade=t=in:st=0:d=0.03,areverse,afade=t=in:st=0:d=0.008,adelay=20|20,apad=pad_dur=0.05` || /stop_periods|\+-|--/.test(f)) fail(`safai ka filter ghalat: ${f}`);
  if (R.TIDY.keep < R.TIDY.fadeOut || R.TIDY.keep < R.TIDY.fadeIn || R.TIDY.keep > R.TIDY.lead) fail('safai: fade asli awaaz ke rakhe hue hisse se lamba hai (bolne wali awaaz par parega)');
  if (!R.tidyOk(5, 4.4) || !R.tidyOk(1.7, 0.83) || R.tidyOk(5, 1.4) || R.tidyOk(0.6, 0.35) || !R.tidyOk(0, 1) || R.tidyOk(5, 0)) fail('safai ka faisla ghalat (0.4s se chhoti ya asli ke 30% se kam ho to asli file; chhoti line + lamba thehrao saaf hona chahiye)');

  // 3) music ki satah: awaaz se 20 dB neeche (napi hui), sirf mohar ke waqfe mein +6 dB; naap na mile to tay shuda
  const plain = R.bedPlan({ voiceDb: -20, musicDb: -15, lifts: [], dur: 100 });
  if (plain.filter !== 'volume=0.0562' || !plain.measured) fail(`satah ghalat: ${plain.filter}`);
  if (R.bedPlan({ voiceDb: null, musicDb: -15 }).filter !== 'volume=0.0588' || R.bedPlan({ voiceDb: -20, musicDb: -15, vol: 0.12 }).filter !== 'volume=0.0482') fail('naap ke baghair / Shorts ki satah ghalat');
  if (R.bedPlan({ voiceDb: -5, musicDb: -50 }).bed !== R.BED.max || R.bedPlan({ voiceDb: -55, musicDb: -3 }).bed !== R.BED.min) fail('satah had ke andar nahi rahi');
  const lift = R.bedPlan({ voiceDb: -20, musicDb: -15, lifts: [[30, 33], [50, 50.9], [-1, 2]], dur: 100 });
  const want = "volume=volume='0.0562*(1+0.995*(min(max((t-30.000)/0.5,0),1)*min(max((33.000-t)/0.6,0),1)+min(max((t-0.000)/0.5,0),1)*min(max((2.000-t)/0.6,0),1)))':eval=frame";
  if (lift.filter !== want || lift.wins.length !== 2) fail(`waqfon wali ibarat ghalat (chhota waqfa nahi, manfi shuru 0 par):\n  mila  ${lift.filter}`);
  const expr = /volume='([^']+)'/.exec(lift.filter)[1];
  if (/\+-|--|[^0-9a-z.()*+/,-]/.test(expr) || expr.split('(').length !== expr.split(')').length) fail(`ibarat mein ffmpeg ke liye ghalat nishan: ${expr}`);
  const at = (t) => Function('t', 'min', 'max', `return ${expr}`)(t, Math.min, Math.max); // wahi hisaab jo ffmpeg karega
  const near = (a, b) => Math.abs(a - b) < 1e-3;
  if (!near(at(29), 0.0562) || !near(at(30.25), 0.0562 * (1 + 0.995 / 2)) || !near(at(31.5), 0.0562 * 1.995) || !near(at(32.7), 0.0562 * (1 + 0.995 / 2)) || !near(at(33.5), 0.0562) || !near(at(60), 0.0562)) fail(`satah waqt ke saath ghalat: ${[29, 30.25, 31.5, 32.7, 33.5].map((t) => at(t).toFixed(4))}`);

  // 4) captions aur bare number line ke apne waqfe ke saath: tukre bolne wale hisse par, aakhri tukra line ke aakhir tak
  const text = 'Yahan ke log kehte hain ke raat ko cheekhein aati hain.';
  // 2026-12-18 (captionStyle): har tukre ki do tahein (saya + likhai) aur shuru mein tags — yahan sirf likhai wali, tags ke baghair
  const cap = (l) => C.buildAss([l], { lang: 'roman', fontBold: 'Noto Sans', fx: false }).split('\n').filter((x) => x.includes(',Cap,') && !x.includes('\\1a&HFF&')).map((x) => x.split(',').slice(1, 3).join('→') + ' ' + x.split(',,').pop().replace(/\{[^}]*\}/g, ''));
  const line = { id: 'L5', start: 10, end: 14.2, text_roman: text, text_ur: text };
  const mid = (span) => C.assTime(10 + (span * 'Yahan ke log kehte hain ke'.length) / text.length);
  const withGap = cap({ ...line, gap: 0.2 }).join(' | ');
  const old = cap(line).join(' | ');
  // shuru ke waqt wohi; 2026-12-18 se tukra agle tukre ke shuru par / line ke aakhir par khatam (pehle 0.05 s pehle: har
  // tukre par ek frame ki jhapak) — captionStyle yeh alag se jaanchta hai
  if (withGap !== `0:00:10.00→${mid(4)} Yahan ke log kehte hain ke | ${mid(4)}→0:00:14.20 raat ko cheekhein aati hain.`) fail(`captions line ke waqfe ke saath nahi: ${withGap}`);
  if (!old.includes(`| ${mid(4.2)}→`) || !old.endsWith('raat ko cheekhein aati hain.')) fail(`waqfa na ho to captions pehle jaisi nahi: ${old}`);
  const pop = (l) => C.buildAss([{ ...l, pop: { num: '1785', unit: '', share: 0.4 } }], { lang: 'none', fxFont: 'Anton', fxAnton: true }).split('\n').find((x) => x.endsWith('}1785')).split(',')[1];
  if (pop({ ...line, gap: 0.5 }) !== C.assTime(10 + 0.4 * 3.7 - 0.2) || pop(line) !== C.assTime(10 + 0.4 * 3.85 - 0.2)) fail(`bara number line ke apne waqfe ke hisaab se nahi: ${pop({ ...line, gap: 0.5 })} / ${pop(line)}`);
  console.log(`awaaz ke jor: waqfa ${R.PAUSE.line}s / ${R.PAUSE.part}s (logo aur mohar se pehle ${R.GAP}s), safai siron par, music ek satah par (mohar ke waqfe mein +${R.BED.lift} dB), captions awaaz ke saath`);
}

/**
 * Cancel hui ya beech mein ruki run apna job aur video "Running" na chhore; jo run abhi chal rahi hai usay na chhera
 * jaye. (2026-12-08: cancel ki hui run ke baad dashboard "Running" dikhata raha.) GitHub ka jawab yahan nakli hai.
 */
async function deadRuns(S, run) {
  const Sys = require('../worker/lib/system');
  const url = (n) => `https://github.com/x/y/actions/runs/${n}`;
  const v = await S.createVideo({ date: '2000-01-01', idea: { title_roman: 'check: ruki hui run' }, source: 'check' });
  await S.patchVideo(v.id, (x) => {
    x.status = 'running';
    x.run_url = url(111);
    x.steps.script = { status: 'running' };
  });
  const job = await Sys.startJob({ action: 'make', run_url: url(111) });
  const find = async () => ({ video: await S.getVideo(v.id), job: (await Sys.listJobs()).find((x) => x.id === job) });
  await run.closeDeadRuns({ token: 't', me: url(222), runState: async () => ({ status: 'in_progress' }) });
  let now = await find();
  if (now.video.status !== 'running' || now.job.status !== 'running') throw new Error('safai: chalti hui run ko chhera');
  await run.closeDeadRuns({ token: 't', me: url(222), runState: async () => null });
  now = await find();
  if (now.video.status !== 'running') throw new Error('safai: GitHub ne jawab nahi diya, phir bhi video failed kar di');
  await run.closeDeadRuns({ token: 't', me: url(222), runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
  now = await find();
  if (now.video.status !== 'failed' || now.video.steps.script.status !== 'failed' || now.job.status !== 'failed') throw new Error('safai: ruki hui run ka job / video "failed" nahi hua');
  await S.deleteVideo(v.id);
  console.log('safai: ruki hui run ka job aur video failed; chalti hui run salamat');
}

/**
 * Chhoti rok (worker/lib/guards.js — 2026-12-14, dashboard ke audit se). Har ek ka imtihan:
 *   A. awaaz ke characters kam hon to awaaz shuru hi na ho (ek bhi request nahi), script mehfooz, baad mein Retry chale
 *   B. awaaz ke baghair "Re-render" / "Redo SEO" na chale; ek video par ek waqt mein ek run; ek waqt mein ek nayi video
 *   C. Paused: roz ki video na bane, hafte ke plan mein nishan; "Create now" chale
 *   D. jo video abhi YouTube par nahi gayi us ki files umar se na hatein
 *   E. Stop: kaam aur video par "rok diya" likha jaye, safai use na badle, Retry nishan hata de; run foran na ruke to
 *      kaam "Stopping…" (video masroof) rahe; qataar mein laga Replace clip rokne par video waisi hi rahe
 *   F. YouTube ke baghair "Update stats" na chale; "Mark as uploaded" / Short "Mark done" wapas ho sake
 * ElevenLabs ka baqi number, GitHub ka jawab aur robot ki keys yahan nakli hain.
 */
async function flowGuards(S, run, pack) {
  const { db } = require('../worker/lib/db');
  const { todayPK } = require('../worker/lib/core');
  const Sys = require('../worker/lib/system');
  const G = require('../worker/lib/guards');
  const GH = require('../worker/lib/github');
  const mock = require('../worker/lib/mock');
  const { moodTag } = require('../worker/lib/voice');
  require('child_process').spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye
  const fail = (m) => {
    throw new Error(`rok: ${m}`);
  };
  /** API ko is code aur is baat ke saath inkaar karna chahiye */
  const must = async (what, p, code, re) => {
    const got = await p.then(() => 'chal gaya (inkaar hona tha)', (e) => (e.message.includes(`: ${code} `) && re.test(e.message) ? '' : e.message));
    if (got) fail(`${what}: ${got}`);
  };
  const jobOf = async (id) => (await Sys.listJobs()).find((j) => j.id === id);
  const state = () => apiCall('GET', '/api/state');
  /** naya button video ka record na bigare (buttons() wala usool) */
  const whole = async (id, after) => {
    const rec = await S.getVideo(id);
    const miss = !rec ? 'record' : ['idea', 'research', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
    if (miss) fail(`"${after}" ke baad video ka ${miss} gum ho gaya`);
    return rec;
  };
  const keep = { jobs: await db.get('jobs', []), schedule: (await S.getSettings()).schedule, worker: await db.get('worker'), usage: await db.get('usage'), run: await S.getRun(todayPK()), voiceUsage: Sys.voiceUsage, jobStopped: Sys.jobStopped, tts: mock.tts, cancel: GH.cancel };
  // Pichhla imtihan beech mein mar gaya ho (laptop band, waqt ki hadd) to us ke nishan is imtihan ko na bigarein:
  // Paused, roka hua roz ka run, is imtihan ki tareekhon wali bachi hui videos.
  keep.schedule = { ...keep.schedule, paused: false };
  if (keep.run) keep.run.stopped = false;
  await S.saveSettings({ schedule: keep.schedule });
  if (keep.run) await db.set(`run:${todayPK()}`, keep.run);
  for (const old of (await S.listVideos(200)).filter((x) => x.source === 'check' && ['2000-01-02', '2000-01-03'].includes(x.date))) await S.deleteVideo(old.id);
  const settings = await S.getSettings();
  const made = [];
  const RUN = (n) => `https://github.com/x/y/actions/runs/${n}`;
  const everyDay = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']; // aaj jo bhi din ho, video ka din ho
  await db.set('jobs', []); // pichhle imtihanon ke kaam yahan "robot masroof hai" na kehlwayein; aakhir mein wapas rakhte hain
  try {
    // ---- A. awaaz ka hisaab
    if (G.scriptChars([{ text_ur: 'ابج', mood: 'calm' }, { text_roman: 'de', mood: '' }]) !== 3 + moodTag('calm').length + 1 + 2) fail('script ke characters ka hisaab ghalat (lafz + lehje ka tag)');
    if (G.videoChars({ video: { length_min: 8 } }) !== 7000 || G.videoChars({ video: { length_min: 5 } }) !== 4400 || G.videoChars({}) !== 7000) fail('ek video ke andazan characters ghalat');
    const c1 = G.costInfo({ video: { length_min: 8 } }, { used: 99000, limit: 100000 });
    if (c1.left !== 1000 || c1.enough_video !== false || c1.enough_short !== true || c1.video !== 7000 || c1.short !== 850) fail(`costInfo ghalat: ${JSON.stringify(c1)}`); // 850 = state.SHORT_EST_CHARS (pehle yahan 700 tha)
    const c0 = G.costInfo({ video: { length_min: 8 } }, { error: 'x' });
    if (c0.left !== null || c0.enough_video !== null || c0.enough_short !== null) fail('baqi ka number na ho to bhi costInfo ne "kaafi / kam" keh diya');

    let spoke = 0; // nakli ElevenLabs ko kitni requests gayin
    mock.tts = (...a) => (spoke++, keep.tts(...a));
    Sys.voiceUsage = async () => ({ used: 99990, limit: 100000, reset_at: '2027-01-05T00:00:00.000Z', at: new Date().toISOString() });
    const v2 = await S.createVideo({ date: '2000-01-02', idea: pack.ideas[0], source: 'check' });
    made.push(v2.id);
    const why = await run.make(v2.id).then(() => 'ban gayi', (e) => e.message);
    let rec = await S.getVideo(v2.id);
    if (!/Awaaz ke characters kam hain/.test(why) || !/Jan 5, 2027/.test(why)) fail(`characters kam the, phir bhi: ${why}`);
    if (spoke || rec.audio || rec.status !== 'failed' || rec.steps.voice.status !== 'failed' || !rec.script?.lines?.length || !rec.research) fail(`characters kam hone par awaaz shuru hui ya script gayi (requests ${spoke}, status ${rec.status})`);
    const need = G.scriptChars(rec.script.lines);
    // qadam par nishan: yeh video characters kam hone par ruki (roz ki video ki rok sirf aisi video se lagti hai)
    const mark = rec.steps.voice.budget;
    if (mark?.need !== need || mark.left !== 10 || !mark.at || !G.budgetStuck(rec)) fail(`characters kam hone par ruki video par nishan (steps.voice.budget) nahi / ghalat: ${JSON.stringify(mark)}`);
    const asked = await G.needVoiceBudget(rec, settings, async () => ({ used: 100000 - need, limit: 100000 }));
    if (asked.need !== need || asked.left !== need) fail('theek utne hi characters baqi hon to bhi roka');
    if ((await G.needVoiceBudget(rec, settings, async () => ({ used: 99990, limit: 100000, stale: true, error: 'x' }))).left !== null) fail('purane number par video roki');
    if ((await G.needVoiceBudget(rec, settings, async () => { throw new Error('x'); })).left !== null) fail('number na milne par video roki');
    // jab tak characters kam hain, roz ka run ek aur video shuru nahi karta (warna har video-din ek topic aur ek adhoori video)
    const usage = (used, at = new Date().toISOString()) => async () => ({ used, limit: 100000, reset_at: '2027-01-05T00:00:00.000Z', at });
    const held = (get, date = '2000-01-09') => G.holdDaily(settings, date, { getUsage: get });
    if (!/characters kam hain: 10 baqi/.test(await held(usage(99990)))) fail('characters kam hain aur pichhli video awaaz par ruki hai, phir bhi roz ki video banti');
    if ((await held(usage(1000))) || (await held(usage(99990, '2020-01-01T00:00:00.000Z'))) || (await held(async () => { throw new Error('x'); }))) fail('characters kaafi / number purana / number nahi mila: roz ki video phir bhi ruki');
    // Rok sirf us video se lagti hai jo characters kam hone par ruki (nishan). Awaaz kisi aur wajah se ruki ho
    // (ElevenLabs ki ghalti) to nahi. Aur muqabla US video ki apni zaroorat se hota hai — pehle "us ki script ya 7,000,
    // jo kam ho" se hota tha: 9,000 wali script 8,000 baqi par bhi roz ki video chalne deti aur har run ek aur adhoori video chhorta.
    const left = (n) => ({ used: 100000 - n, limit: 100000, at: new Date().toISOString() });
    const elseWhy = { ...rec, steps: { ...rec.steps, voice: { status: 'failed', error: 'ElevenLabs: 500' } } };
    const big = { ...rec, script: { ...rec.script, lines: [{ id: 'L1', text_ur: 'ا'.repeat(9000), mood: '' }] } };
    if (G.holdReason({ settings, videos: [elseWhy], usage: left(10) }) || G.budgetStuck(elseWhy)) fail('awaaz kisi aur wajah se ruki thi, phir bhi "characters kam" wali rok lagi');
    const bigHold = G.holdReason({ settings, videos: [big], usage: left(8000) });
    if (!/8,000 baqi hain, aur ruki hui video ko 9,000 chahiyen/.test(bigHold) || G.holdReason({ settings, videos: [big], usage: left(9000) })) fail(`rok ka muqabla video ki apni zaroorat (9,000) se nahi hua: "${bigHold}"`);
    if (G.holdReason({ settings, videos: [rec], usage: left(need) }) || !G.holdReason({ settings, videos: [rec], usage: left(need - 1) })) fail('rok theek us lamhe nahi hatti jab characters video ki zaroorat ke barabar ho jayen');
    let st = await state();
    if (st.cost.left !== 10 || st.cost.enough_video !== false || st.cost.enough_short !== false || st.cost.video !== G.videoChars(settings) || st.cost.short !== 850) fail(`/api/state ka cost ghalat: ${JSON.stringify(st.cost)}`);

    // ---- B. awaaz ke baghair "Re-render" / "Redo SEO" nahi (chupke se awaaz banti)
    if (st.videos.find((x) => x.id === v2.id).voice_done !== false || st.videos.find((x) => x.id === v2.id).script_chars !== need) fail('summary: awaaz ke baghair video ko voice_done kaha / script ke characters ghalat');
    await must('awaaz ke baghair Re-render (dashboard)', apiCall('POST', `/api/videos/${v2.id}/retry`, { from: 'render' }), 409, /awaaz abhi bani nahi/);
    await must('awaaz ke baghair Redo SEO (dashboard)', apiCall('POST', `/api/videos/${v2.id}/retry`, { from: 'seo' }), 409, /awaaz abhi bani nahi/);
    const robotNo = await run.make(v2.id, { from: 'render' }).then(() => 'chal gaya', (e) => e.message);
    if (!/awaaz abhi bani nahi/.test(robotNo) || spoke || (await S.getVideo(v2.id)).status !== 'failed') fail(`awaaz ke baghair Re-render (robot): ${robotNo}`);

    // characters aa gaye: Retry wahin se chalta hai, script wahi; ek video par ek waqt mein ek hi run
    Sys.voiceUsage = async () => ({ used: 1000, limit: 100000, at: new Date().toISOString() });
    const title = rec.script.title_working;
    await apiCall('POST', `/api/videos/${v2.id}/retry`, {});
    await must('chalti video par doosra Retry', apiCall('POST', `/api/videos/${v2.id}/retry`, {}), 409, /abhi is video par kaam/);
    await must('chalti video Delete', apiCall('DELETE', `/api/videos/${v2.id}`), 409, /abhi is video par kaam/);
    const j1 = (await Sys.activeJobs()).find((j) => j.video_id === v2.id);
    await Sys.patchJob(j1.id, { queued_at: new Date(Date.now() - 21 * 60e3).toISOString() });
    if (await Sys.videoBusy(v2.id)) fail('atka hua kaam (21 minute se qataar mein) video ko hamesha ke liye rok raha hai');
    await Sys.patchJob(j1.id, { queued_at: new Date().toISOString() });
    const done2 = await run.make(v2.id);
    if (done2.status !== 'ready' || !spoke || done2.undo || done2.script.title_working !== title || !done2.audio?.lines?.length) fail(`characters aane ke baad Retry: ${done2.status}, requests ${spoke}, undo ${Boolean(done2.undo)}`);
    await Sys.finishJob(j1.id, { ok: true });
    const j2 = await Sys.addJob({ action: 'reshoot', video_id: v2.id });
    await must('chalti video par Replace clip', apiCall('POST', `/api/videos/${v2.id}/reshoot`, { line: done2.visuals.lines[0].id }), 409, /abhi is video par kaam/);
    await Sys.finishJob(j2.id, { ok: true });
    // "Redo voice" nakam ho chuka ho (awaaz ka qadam adhoora) to Replace clip bhi nahi: clip khaali hone se pehle hi inkaar
    // (laptop par nakli clips ka link khaali hota hai, is liye yahan line ko ek link dete hain: woh hatna nahi chahiye)
    const line0 = JSON.stringify(done2.visuals.lines[0]);
    await S.patchVideo(v2.id, (x) => {
      x.steps.voice.status = 'failed';
      Object.assign(x.visuals.lines[0], { url: '/files/check-clip.jpg', kind: 'image', shots: [{ kind: 'image', url: '/files/check-clip.jpg' }] });
    });
    await must('awaaz ke baghair Replace clip (dashboard)', apiCall('POST', `/api/videos/${v2.id}/reshoot`, { line: done2.visuals.lines[0].id }), 409, /awaaz abhi bani nahi/);
    const noShoot = await run.reshoot(v2.id, done2.visuals.lines[0].id).then(() => 'chal gaya', (e) => e.message);
    rec = await S.getVideo(v2.id);
    if (!/awaaz abhi bani nahi/.test(noShoot) || rec.visuals.lines[0].url !== '/files/check-clip.jpg' || rec.visuals.lines[0].shots.length !== 1 || rec.status !== 'ready') fail(`awaaz ke baghair Replace clip (robot): ${noShoot}, video ${rec.status}, clip "${rec.visuals.lines[0].url}"`);
    await S.patchVideo(v2.id, (x) => {
      x.steps.voice.status = 'done';
      x.visuals.lines[0] = JSON.parse(line0);
    });

    // ek waqt mein ek nayi video
    const j3 = await Sys.addJob({ action: 'make', detail: 'check: nayi video' });
    await must('ek video bante hue doosri', apiCall('POST', '/api/run', { action: 'make', topic: 'x' }), 409, /abhi ek video bana raha hai/);
    await must('ek video bante hue daily', apiCall('POST', '/api/run', { action: 'daily' }), 409, /abhi ek video bana raha hai/);
    if (!(await G.holdDaily(settings, todayPK()))) fail('roz ki video us waqt bhi banti jab ek nayi video shuru ho rahi hai');
    await Sys.finishJob(j3.id, { ok: true });
    if (await G.holdDaily(settings, todayPK())) fail('khaali robot par bhi roz ki video ruki');
    const jd = await Sys.startJob({ action: 'daily' });
    await must('roz ke run ke dauran nayi video', apiCall('POST', '/api/run', { action: 'make', topic: 'x' }), 409, /roz ka kaam/);
    await Sys.finishJob(jd, { ok: true });
    const today = await S.videoForDate(todayPK());
    if (today) {
      const j4 = await Sys.addJob({ action: 'reshoot', video_id: today.id });
      await must('aaj ki video par kaam ke dauran nayi video', apiCall('POST', '/api/run', { action: 'make', topic: 'x' }), 409, /Is din ki video par robot abhi kaam/);
      if (!(await G.holdDaily(settings, todayPK()))) fail('roz ki video us waqt bhi banti jab aaj ki video par kaam chal raha hai');
      await Sys.finishJob(j4.id, { ok: true });
    }
    const free = await apiCall('POST', '/api/run', { action: 'make', topic: 'check: khaali robot' });
    if (!free.ok || !free.job) fail('khaali robot par bhi nayi video ruk gayi');
    await Sys.finishJob(free.job, { ok: true });
    const v3 = await S.createVideo({ date: '2000-01-03', idea: pack.ideas[0], source: 'check' });
    made.push(v3.id);
    const j5 = await Sys.addJob({ action: 'make', video_id: v3.id });
    const sf = await run.startFromIdea({ idea: pack.ideas[0], date: '2000-01-03', source: 'check' }).then((x) => (made.push(x.id), 'nayi ban gayi'), (e) => e.message);
    if (!/robot abhi kaam kar raha hai/.test(sf) || (await S.getVideo(v3.id)).replaced) fail(`chalti video "replaced" ho gayi: ${sf}`);
    await Sys.finishJob(j5.id, { ok: true });

    // ---- C. Paused
    await S.saveSettings({ schedule: { days: everyDay, paused: true } });
    const paused = await S.getSettings();
    const list = async () => (await S.listVideos(80)).map((x) => `${x.id}:${x.status}`).sort().join(',');
    const before = await list();
    const dn = await run.daily();
    if ((await list()) !== before) fail('Paused ke bawajood roz ke run ne video banayi / badli');
    if (!/Paused/.test(dn?.job_note || '') || dn.held !== true) fail('Paused: roz ke run ne wajah nahi batayi (Activity ka note) / ruke hue din ka nishan (held) nahi');
    await must('Paused mein "Create today\'s video"', apiCall('POST', '/api/run', { action: 'daily' }), 409, /Paused/);
    st = await state();
    if (!/Paused/.test(st.today.hold) || !st.plan.filter((d) => d.video_day && !d.video_id).every((d) => d.paused === true)) fail(`/api/state: Paused ki wajah (today.hold) ya plan ka nishan nahi: "${st.today.hold}"`);
    const queue = [{ title: 'Queue wala topic', category: 'x' }];
    const planP = S.weekPlan(paused, [], '2000-02-01', queue);
    const planOn = S.weekPlan({ ...paused, schedule: { ...paused.schedule, paused: false } }, [], '2000-02-01', queue);
    if (!planP.every((d) => d.paused === true && !d.queued) || planOn.some((d) => d.paused) || planOn[0].queued !== 'Queue wala topic') fail('hafte ke plan mein Paused ka nishan ghalat');
    const now = await apiCall('POST', '/api/run', { action: 'make', topic: 'check: paused mein create now' });
    if (!now.ok) fail('Paused mein "Create now" bhi ruk gaya');
    await Sys.finishJob(now.job, { ok: true });
    // Resume: koi rok nahi. Aur roz ka run topic queue se tabhi nikalta hai jab video ka record ban chuka ho — run beech
    // mein ruke ya "Stop" ho (topic dhoondne mein ek minute lagta hai) to aap ka rakha hua topic gum na ho.
    await S.saveSettings({ schedule: { days: everyDay, paused: false } });
    if ((await state()).today.hold) fail('Resume ke baad bhi /api/state roz ki video ruki hui bata raha hai');
    const queueWas = ((await db.get('queue', [])) || []).filter((x) => x.id !== 'checkq');
    const item = { id: 'checkq', title: 'check: queue ka topic', category: '', idea: pack.ideas[0], added_at: new Date().toISOString() };
    await db.set('queue', [item]);
    const todayWas = await S.videoForDate(todayPK());
    const create = S.createVideo;
    let inQueue = null;
    S.createVideo = async () => {
      inQueue = (await Sys.getQueue()).some((x) => x.id === item.id);
      throw new Error('check: yahan run ruk gayi');
    };
    const dz = await run.daily().then(() => 'chal gaya', (e) => e.message).finally(() => (S.createVideo = create));
    const stillQueued = (await Sys.getQueue()).some((x) => x.id === item.id);
    await db.set('queue', queueWas);
    if (todayWas) {
      await S.patchVideo(todayWas.id, (x) => {
        x.replaced = Boolean(todayWas.replaced);
      });
    }
    if (!/yahan run ruk gayi/.test(dz) || !inQueue || !stillQueued) fail(`roz ke run ne topic record banne se pehle hi queue se nikal liya: ${dz} (record bante waqt queue mein: ${inQueue}, baad mein: ${stillQueued})`);
    await S.saveSettings({ schedule: keep.schedule });

    // ---- D. jo video abhi upload nahi hui us ki files umar se nahi hatti (GitHub storage)
    const gm = await G.cleanupMatch('github');
    if (gm(`videos/${v2.id}/final.mp4`) || gm(`videos/${v2.id}/audio/L1.mp3`) || gm(`videos/${v2.id}/short-1.mp4`)) fail('na-upload hui (ready) video ki files umar se hat jatin');
    if (!gm('videos/19990101-aaaa/final.mp4') || !gm('videos/19990101-aaaa/short-2.mp4') || !gm('videos/19990101-aaaa/audio/L3.mp3') || gm('videos/19990101-aaaa/thumb-1.jpg')) fail('purani video ki files ka usool badal gaya');
    if (!(await G.cleanupMatch('blob'))(`videos/${v2.id}/final.mp4`)) fail('Vercel Blob par umar ka usool badal gaya');

    // ---- F. "Mark as uploaded" / Short "Mark done" wapas; YouTube ke baghair stats nahi
    await apiCall('POST', `/api/videos/${v2.id}/approve`);
    if ((await G.cleanupMatch('github'))(`videos/${v2.id}/final.mp4`)) fail('approved (na-upload hui) video ki files umar se hat jatin');
    await apiCall('POST', `/api/videos/${v2.id}/manual-done`, { kind: 'long', url: 'https://youtu.be/abcdefgh' });
    if (!(await G.cleanupMatch('github'))(`videos/${v2.id}/final.mp4`)) fail('upload ho chuki video ki files bhi hamesha rehtin');
    let un = (await apiCall('POST', `/api/videos/${v2.id}/manual-undo`, { kind: 'long' })).video;
    if (un.status !== 'approved' || un.youtube.url || un.youtube.video_id || un.published_at) fail(`"Mark as uploaded" wapas nahi hua: ${un.status}`);
    await must('do dafa undo', apiCall('POST', `/api/videos/${v2.id}/manual-undo`, { kind: 'long' }), 409, /nishan nahi tha/);
    await apiCall('POST', `/api/videos/${v2.id}/manual-done`, { kind: 'short', index: 0 });
    un = (await apiCall('POST', `/api/videos/${v2.id}/manual-undo`, { kind: 'short', index: 0 })).video;
    if (un.youtube.shorts[0].manual_url || un.status !== 'approved') fail('Short ka "Mark done" wapas nahi hua');
    await must('Short ka do dafa undo', apiCall('POST', `/api/videos/${v2.id}/manual-undo`, { kind: 'short', index: 0 }), 409, /nishan nahi tha/);
    await whole(v2.id, 'undo');
    await S.patchVideo(v2.id, (x) => {
      x.status = 'published';
      x.youtube = { ...x.youtube, mode: 'api', video_id: 'apiid', url: 'https://youtu.be/apiid' };
    });
    await must('robot ki upload ka undo', apiCall('POST', `/api/videos/${v2.id}/manual-undo`, { kind: 'long' }), 409, /robot ne YouTube par upload/);
    await db.set('worker', { at: new Date().toISOString(), keys: { ytoauth: false } });
    await must('YouTube ke baghair Update stats', apiCall('POST', '/api/run', { action: 'analytics' }), 409, /YouTube abhi juri nahi/);
    await db.set('worker', { at: new Date().toISOString(), keys: { ytoauth: true } });
    const stats = await apiCall('POST', '/api/run', { action: 'analytics' });
    await Sys.finishJob(stats.job, { ok: true });

    // ---- E. Stop
    const posts = [];
    const post = (status) => async (url, opts) => (posts.push(`${opts.method} ${url}`), { status, ok: status < 400, text: async () => '{"message":"Resource not accessible"}' });
    const c202 = await GH.cancel('123', { post: post(202) });
    const c409 = await GH.cancel('123', { post: post(409) });
    const c403 = await GH.cancel('123', { post: post(403) });
    const cBad = await GH.cancel('abc', { post: post(202) });
    if (!c202.ok || c202.gone || !c409.ok || !c409.gone || c403.ok || !/403/.test(c403.why) || cBad.ok || posts.length !== 3 || !/^POST \S+\/actions\/runs\/123\/cancel$/.test(posts[0])) fail(`GitHub cancel: ${JSON.stringify([c202, c409, c403, cBad, posts])}`);

    // Awaaz ke qadam ke dauran "Stop" (review, 2026-12-14): run GitHub par NAHI kaati jati — awaaz ke takes aakhri take ke
    // baad hi mehfooz hote hain, kaat'ne se jitni awaaz ban chuki (paise lag chuke) sab zaya hoti. Sirf nishan lagta hai;
    // robot awaaz mehfooz kar ke agle qadam (clips) se pehle khud rukta hai. Pehle yahan cancelled + voice_lost aata tha.
    let cancels = 0;
    GH.cancel = async (...a) => (cancels++, keep.cancel(...a));
    await S.patchVideo(v2.id, (x) => {
      x.status = 'running';
      x.step = 'voice';
      x.steps.voice = { status: 'running' };
      x.youtube = null;
      x.published_at = '';
    });
    const vj = await Sys.startJob({ action: 'make', run_url: RUN(554), video_id: v2.id });
    const vstop = await apiCall('POST', `/api/jobs/${vj}/stop`);
    rec = await whole(v2.id, 'Stop (awaaz ke dauran)');
    let job = await jobOf(vj);
    if (!vstop.ok || !vstop.stopping || vstop.cancelled || vstop.voice_lost || vstop.restored || cancels || vstop.video_id !== v2.id || !/awaaz ka jo hissa abhi ban raha hai woh poora ho kar mehfooz hoga, phir robot ruk jayega — baqi awaaz nahi banegi/.test(vstop.note) || !/"Retry" par sirf baqi lines banengi/.test(vstop.note)) fail(`awaaz ke dauran Stop ka jawab (GitHub ko ${cancels} dafa kaha gaya): ${JSON.stringify(vstop)}`);
    if (job.status !== 'running' || !job.stopped || job.note !== Sys.STOPPING_VOICE || rec.status !== 'running' || rec.steps.voice.status !== 'running' || rec.stopped_at || !(await Sys.videoBusy(v2.id))) fail(`awaaz ke dauran Stop: kaam ${job.status} "${job.note}", video ${rec.status}`);
    // robot: awaaz ka qadam poora hua (awaaz record par hai), clips se pehle nishan dekh kar rukta hai — awaaz mehfooz rehti hai
    await S.patchVideo(v2.id, (x) => {
      x.steps.voice = { status: 'done' };
    });
    const vhalt = await G.stopIfAsked(vj, v2.id).then(() => 'chalta raha', (e) => e.message);
    await Sys.finishJob(vj, { ok: false, error: vhalt }); // run.js main()
    rec = await whole(v2.id, 'Stop (awaaz ke baad robot ruka)');
    job = await jobOf(vj);
    if (vhalt !== Sys.STOP_JOB || job.status !== 'failed' || job.error !== Sys.STOP_JOB || job.note || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || !G.voiceDone(rec) || !rec.audio.lines.every((a) => a.url)) fail(`awaaz ke baad robot ka rukna: ${vhalt}, kaam ${job.status}, video ${rec.status} "${rec.error}", awaaz ${G.voiceDone(rec)}`);
    // atka hua ("lost") kaam awaaz ke qadam par: us ka robot ab kuch nahi bana raha — yahan run rokne ki koshish hoti hai
    // (aur GitHub kahe "pehle hi khatam" to cancelled nahi, voice_lost nahi)
    await S.patchVideo(v2.id, (x) => {
      Object.assign(x, { status: 'running', step: 'voice', stopped_at: '', error: '' });
      x.steps.voice = { status: 'running' };
    });
    const lj = await Sys.startJob({ action: 'make', run_url: RUN(553), video_id: v2.id });
    await Sys.patchJob(lj, { started_at: new Date(Date.now() - 171 * 60e3).toISOString() });
    GH.cancel = async () => (cancels++, { ok: true, gone: true });
    const lstop = await apiCall('POST', `/api/jobs/${lj}/stop`);
    if (cancels !== 1 || lstop.stopping || lstop.cancelled || lstop.voice_lost || lstop.restored || !/pehle hi kaam nahi kar raha tha/.test(lstop.note) || (await jobOf(lj)).error !== Sys.STOP_JOB || (await S.getVideo(v2.id)).error !== Sys.STOP_VIDEO) fail(`atke hue kaam ka Stop (awaaz ke qadam par): ${JSON.stringify(lstop)}`);

    // Kisi aur qadam (clips) ke dauran "Stop": GitHub run rok deta hai → kaam aur video par abhi likha jata hai
    cancels = 0;
    GH.cancel = async (...a) => (cancels++, keep.cancel(...a));
    await S.patchVideo(v2.id, (x) => {
      Object.assign(x, { status: 'running', step: 'visuals', stopped_at: '', error: '' });
      x.steps.voice = { status: 'done' };
      x.steps.visuals = { status: 'running' };
    });
    const sj = await Sys.startJob({ action: 'make', run_url: RUN(555), video_id: v2.id });
    const cj = await Sys.addJob({ action: 'check' });
    const canStop = async (id) => (await state()).jobs.find((x) => x.id === id).can_stop;
    if ((await canStop(sj)) !== true || (await canStop(cj.id)) !== false || (await canStop(stats.job)) !== false) fail('/api/state: "Stop" ka button ghalat kaam par (can_stop)');
    const stop = await apiCall('POST', `/api/jobs/${sj}/stop`);
    rec = await whole(v2.id, 'Stop');
    job = await jobOf(sj);
    if (!stop.ok || !stop.cancelled || cancels !== 1 || stop.voice_lost || stop.stopping || stop.restored || stop.video_id !== v2.id || stop.note !== 'Robot rok diya gaya.') fail(`Stop ka jawab: ${JSON.stringify(stop)}`);
    if (job.status !== 'failed' || !job.stopped || job.error !== Sys.STOP_JOB) fail(`Stop ke baad kaam: ${JSON.stringify(job)}`);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.steps.visuals.status !== 'failed' || rec.steps.voice.status !== 'done' || rec.steps.script.status !== 'done') fail(`Stop ke baad video: ${rec.status} / ${rec.error}`);
    GH.cancel = keep.cancel;
    st = await state();
    if (st.videos.find((x) => x.id === v2.id).stopped !== true || st.jobs.find((x) => x.id === sj).stopped !== true || st.jobs.find((x) => x.id === sj).can_stop !== false) fail('/api/state mein "stopped" ka nishan nahi');
    // jo video aap ne roki, us din robot khud doosri nahi banata (roz ka run din mein do dafa chalta hai)
    if (!/rok di thi/.test(await held(usage(1000), v2.date))) fail('roki hui video ke din roz ka run nayi video bana deta');
    await must('do dafa Stop', apiCall('POST', `/api/jobs/${sj}/stop`), 409, /pehle hi khatam/);
    await must('gum kaam ka Stop', apiCall('POST', '/api/jobs/nahi-hai/stop'), 404, /nahi mila/);
    await must('chhote kaam ka Stop', apiCall('POST', `/api/jobs/${cj.id}/stop`), 400, /roka nahi ja sakta/);
    await Sys.finishJob(cj.id, { ok: true });
    // robot: roka hua kaam dobara "running" nahi hota aur agla qadam shuru nahi karta
    await Sys.startJob({ id: sj, action: 'make', run_url: RUN(555) });
    if ((await jobOf(sj)).status !== 'failed') fail('roka hua kaam robot ke shuru hone par dobara "running" ho gaya');
    const halt = await G.stopIfAsked(sj, v2.id).then(() => 'chalta raha', (e) => e.message);
    if (halt !== Sys.STOP_JOB) fail(`roke hue kaam ka agla qadam: ${halt}`);
    await G.stopIfAsked(cj.id, v2.id);
    await G.stopIfAsked('', v2.id);
    // robot ne nishan lagne ke foran baad status wapas "running" kar diya ho (race) aur run mar gayi: safai wajah na badle
    await S.patchVideo(v2.id, (x) => {
      x.status = 'running';
      x.run_url = RUN(555);
      x.steps.voice = { status: 'running' };
    });
    await Sys.patchJob(sj, { status: 'running' });
    await run.closeDeadRuns({ token: 't', me: RUN(999), runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
    rec = await S.getVideo(v2.id);
    job = await jobOf(sj);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || rec.steps.voice.error !== Sys.STOP_VIDEO || job.status !== 'failed' || job.error !== Sys.STOP_JOB) fail(`safai ne "Stop" ki wajah badal di: ${rec.error} | ${job.error}`);
    // Retry: wahin se chalti hai, awaaz dobara nahi banti, nishan hat jata hai
    const was = spoke;
    const again = await run.make(v2.id);
    if (again.status !== 'ready' || again.stopped_at || spoke !== was) fail(`Stop ke baad Retry: ${again.status}, nishan "${again.stopped_at}", nayi requests ${spoke - was}`);
    if (await held(usage(1000), v2.date)) fail('video ban chuki, phir bhi roz ka run ruka hua hai');
    // robot ke andar (make): "Stop" ke baad jo qadam toot'ta hai woh nakami nahi likha jata, aur agla qadam shuru nahi hota
    let asks = 0;
    // make() ke shuru mein (video ko haath lagane se pehle), phir research, script, voice se pehle "nahi"; phir (awaaz ka qadam tootne par) "haan"
    Sys.jobStopped = async () => ++asks > 4;
    Sys.voiceUsage = async () => ({ used: 99990, limit: 100000, at: new Date().toISOString() });
    const broke = await run.make(v3.id).then(() => 'ban gayi', (e) => e.message);
    rec = await S.getVideo(v3.id);
    if (broke !== Sys.STOP_JOB || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.steps.voice.error !== Sys.STOP_VIDEO || rec.steps.script.status !== 'done') fail(`Stop ke baad toota hua qadam "nakami" likha gaya: ${broke} | ${rec.error}`);
    // characters kam the lekin aap ne roka: yeh video "characters ka intezar" nahi kar rahi (nishan nahi) — roz ka run ise khud dobara nahi uthata
    if (rec.steps.voice.budget || G.budgetStuck(rec)) fail('roki hui video par "characters kam" ka nishan lag gaya (roz ka run ise khud dobara shuru kar deta)');
    Sys.voiceUsage = async () => ({ used: 1000, limit: 100000, at: new Date().toISOString() });
    const said3 = spoke;
    asks = 0;
    Sys.jobStopped = async () => ++asks > 1; // make() ke shuru mein "nahi" (video "running" hoti hai); awaaz se pehle "haan"
    const halted = await run.make(v3.id).then(() => 'ban gayi', (e) => e.message);
    rec = await S.getVideo(v3.id);
    if (halted !== Sys.STOP_JOB || asks !== 2 || spoke !== said3 || rec.audio || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.steps.voice.status === 'running') fail(`robot "Stop" ke baad bhi agla qadam (awaaz) chala gaya: ${halted}, sawal ${asks}, requests ${spoke - said3}, video ${rec.status}`);
    // topic dhoondte hue "Stop" dab gaya: naya record nahi banta aur us din ki purani video "replaced" nahi hoti
    const count3 = (await S.listVideos(80)).length;
    const sf2 = await run.startFromIdea({ idea: pack.ideas[0], date: v3.date, source: 'check' }).then((x) => (made.push(x.id), 'nayi ban gayi'), (e) => e.message);
    Sys.jobStopped = keep.jobStopped;
    if (sf2 !== Sys.STOP_JOB || (await S.getVideo(v3.id)).replaced || (await S.listVideos(80)).length !== count3) fail(`"Stop" ke baad bhi nayi video ka record bana / purani "replaced" hui: ${sf2}`);

    // Run foran na ruk sake (laptop: run ka number hi nahi / GitHub ne mana kiya): kaam "running" hi rehta hai ("Stopping…")
    // aur video masroof — warna "Retry" doosri run chala deta aur awaaz do dafa banti. Robot agle qadam se pehle khud rukta hai.
    for (const [what, run_url, refuse] of [['laptop', '', null], ['GitHub ne mana kiya', RUN(777), { ok: false, why: '403 Resource not accessible' }]]) {
      await S.patchVideo(v2.id, (x) => {
        x.status = 'running';
        x.run_url = run_url;
        x.steps.seo = { status: 'running' };
      });
      const wj = await Sys.startJob({ action: 'make', run_url });
      await Sys.patchJob(wj, { video_id: v2.id });
      if (refuse) GH.cancel = async () => refuse;
      const ws = await apiCall('POST', `/api/jobs/${wj}/stop`);
      GH.cancel = keep.cancel;
      job = await jobOf(wj);
      rec = await S.getVideo(v2.id);
      if (!ws.stopping || ws.cancelled || ws.voice_lost || job.status !== 'running' || !job.stopped || job.note !== Sys.STOPPING || rec.status !== 'running' || (refuse && !/403/.test(ws.note))) fail(`${what}: Stop ka jawab ${JSON.stringify(ws)}, kaam ${job.status}, video ${rec.status}`);
      await must(`${what}: rukte hue kaam ke dauran Retry`, apiCall('POST', `/api/videos/${v2.id}/retry`, {}), 409, /abhi is video par kaam/);
      if (refuse) {
        // run phir bhi mar gayi aur robot kuch na likh saka: safai dono par "Aap ne rok diya" likhti hai
        await run.closeDeadRuns({ token: 't', me: RUN(999), runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
      } else {
        // robot ka agla qadam: nishan dekh kar rukta hai, phir main() kaam ko "failed" likhta hai
        const halt2 = await G.stopIfAsked(wj, v2.id).then(() => 'chalta raha', (e) => e.message);
        if (halt2 !== Sys.STOP_JOB) fail(`${what}: robot nahi ruka (${halt2})`);
        await Sys.finishJob(wj, { ok: false, error: 'koi aur ghalti' });
      }
      job = await jobOf(wj);
      rec = await S.getVideo(v2.id);
      if (job.status !== 'failed' || job.error !== Sys.STOP_JOB || job.note || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || (await Sys.videoBusy(v2.id))) fail(`${what}: robot ke rukne ke baad kaam ${job.status} "${job.error}", video ${rec.status} "${rec.error}"`);
      await run.make(v2.id);
    }

    // Robot ne video ko abhi chhua hi na ho (kaam qataar mein, ya robot set up ho raha ho): Stop ke baad video theek waisi
    // hi rehti hai jaisi button dabane se pehle thi — tayar video "failed" nahi dikhti, us ke qadam wapas "done".
    const undone = async (what, press, setup = false) => {
      await press();
      const j = (await Sys.activeJobs()).find((x) => x.video_id === v2.id);
      if (!(await S.getVideo(v2.id)).undo) fail(`${what}: button ne pehle wali haalat nahi rakhi (undo)`);
      if (setup) await Sys.patchJob(j.id, { status: 'running', started_at: new Date().toISOString(), run_url: RUN(888) }); // started.js: robot jaag gaya, kaam abhi shuru nahi
      const out = await apiCall('POST', `/api/jobs/${j.id}/stop`);
      const v = await whole(v2.id, `Stop (${what})`);
      const steps = ['render', 'seo'].map((n) => v.steps[n]?.status).join();
      if (!out.restored || out.stopping || out.voice_lost || out.cancelled !== setup || !/waisi hi hai/.test(out.note) || v.status !== 'ready' || v.error || v.undo || v.stopped_at || steps !== 'done,done' || (await jobOf(j.id)).error !== Sys.STOP_JOB) fail(`${what}: Stop ke baad video waisi nahi rahi: ${JSON.stringify(out)}, video ${v.status}, qadam ${steps}`);
      return j;
    };
    const line1 = again.visuals.lines[0].id;
    await undone('qataar mein Replace clip', () => apiCall('POST', `/api/videos/${v2.id}/reshoot`, { line: line1 }));
    const qj = await undone('qataar mein Redo SEO', () => apiCall('POST', `/api/videos/${v2.id}/retry`, { from: 'seo' }));
    await undone('robot set up ho raha tha (Re-render)', () => apiCall('POST', `/api/videos/${v2.id}/retry`, { from: 'render' }), true);
    // hukm robot tak pahuncha hi nahi (GitHub ne mana kiya): video "queued" nahi reh jati, pehle wali haalat mein wapas
    const cp = require('child_process');
    const spawnWas = cp.spawn;
    cp.spawn = () => {
      throw Object.assign(new Error('check: hukm nahi gaya'), { user: true }); // user: API is ghalti ka stack log mein na likhe
    };
    const nogo = await apiCall('POST', `/api/videos/${v2.id}/retry`, { from: 'render' }).then(() => 'chal gaya', (e) => e.message).finally(() => (cp.spawn = spawnWas));
    rec = await whole(v2.id, 'hukm nahi gaya');
    if (!/hukm nahi gaya/.test(nogo) || rec.status !== 'ready' || rec.undo || rec.steps.render.status !== 'done' || (await Sys.videoBusy(v2.id))) fail(`robot ko hukm nahi gaya, phir bhi video "${rec.status}" reh gayi (${nogo})`);
    // robot ne kaam shuru kar diya (yahan: Replace clip poora): pehle wali haalat record se hat jati hai
    await apiCall('POST', `/api/videos/${v2.id}/reshoot`, { line: line1 });
    const rj = (await Sys.activeJobs()).find((x) => x.video_id === v2.id);
    rec = await run.reshoot(v2.id, line1);
    if (rec.status !== 'ready' || rec.undo) fail(`robot ke kaam ke baad bhi pehle wali haalat (undo) record par reh gayi: ${rec.status}`);
    await Sys.finishJob(rj.id, { ok: true });

    // robot ka apna darwaza (alag process — jaise GitHub par): roka hua kaam na "running" hota hai (worker/started.js),
    // na shuru hota hai (worker/run.js ka main)
    const node = (file, args, env = {}) => spawnSync(process.execPath, [path.join(ROOT, 'worker', file), ...args], { encoding: 'utf8', env: { ...process.env, MOCK: '1', ...env }, timeout: 60e3 });
    const robot = (...args) => node('run.js', args);
    const said = (r) => `exit ${r.status}\n${String(r.stdout).slice(-300)}${String(r.stderr).slice(-300)}`;
    let r = node('started.js', [], { DX_JOB: qj.id, GITHUB_RUN_ID: '4242', GITHUB_REPOSITORY: 'x/y' });
    job = await jobOf(qj.id);
    if (r.status !== 0 || job.status !== 'failed' || job.error !== Sys.STOP_JOB || !/\/runs\/4242$/.test(job.run_url || '')) fail(`roka hua kaam robot ke jaagne par "running" ho gaya: ${job.status} "${job.error}" ${job.run_url}, ${said(r)}`);
    r = robot('--action', 'make', '--video', v2.id, '--from', 'seo', '--job', qj.id);
    rec = await whole(v2.id, 'robot ka darwaza');
    job = await jobOf(qj.id);
    if (r.status !== 0 || !/robot ne kuch nahi kiya/.test(r.stdout) || rec.status !== 'ready' || rec.steps.seo.status !== 'done' || job.status !== 'failed' || job.error !== Sys.STOP_JOB) fail(`roka hua kaam robot ne phir bhi chalaya: video ${rec.status}, kaam ${job.status}, ${said(r)}`);
    // dashboard "Stopping…" dikha raha tha (GitHub ne run nahi roki) aur robot ab jaaga: kaam band, video waisi hi
    await apiCall('POST', `/api/videos/${v2.id}/reshoot`, { line: line1 });
    const wj2 = (await Sys.activeJobs()).find((x) => x.video_id === v2.id);
    await Sys.patchJob(wj2.id, { status: 'running', started_at: new Date().toISOString(), run_url: RUN(889) });
    GH.cancel = async () => ({ ok: false, why: '403 Resource not accessible' });
    const ws2 = await apiCall('POST', `/api/jobs/${wj2.id}/stop`);
    GH.cancel = keep.cancel;
    if (!ws2.stopping || ws2.restored || (await S.getVideo(v2.id)).status !== 'queued') fail(`rukta hua kaam (robot abhi jaaga nahi): ${JSON.stringify(ws2)}`);
    r = robot('--action', 'reshoot', '--video', v2.id, '--line', line1, '--job', wj2.id);
    rec = await whole(v2.id, 'robot ka darwaza (Stopping)');
    job = await jobOf(wj2.id);
    if (r.status !== 0 || rec.status !== 'ready' || rec.undo || job.status !== 'failed' || job.error !== Sys.STOP_JOB || job.note) fail(`"Stopping…" wala kaam robot ke jaagne par band nahi hua: video ${rec.status}, kaam ${job.status} "${job.note}", ${said(r)}`);
    // ek video par do run (money review 2026-12-15, finding 5): isi video par ek kaam chal raha hai aur doosre kaam ka robot
    // jaagta hai — woh record ko haath lagaye baghair ruk jata hai (pehle dono chalte: awaaz do dafa)
    const busyA = await Sys.startJob({ action: 'make', run_url: RUN(701), video_id: v2.id });
    const busyB = await Sys.addJob({ action: 'make', video_id: v2.id });
    const before5 = JSON.stringify(await S.getVideo(v2.id));
    r = robot('--action', 'make', '--video', v2.id, '--from', 'seo', '--job', busyB.id);
    job = await jobOf(busyB.id);
    const after5 = JSON.stringify(await S.getVideo(v2.id));
    await Sys.finishJob(busyA, { ok: true });
    if (r.status === 0 || after5 !== before5 || job.status !== 'failed' || !/robot ka ek aur kaam pehle se chal raha hai/.test(job.error || '')) fail(`ek video par doosra run bhi chala (ya record badla): kaam ${job.status} "${job.error}", record ${after5 === before5 ? 'wohi' : 'badla'}, ${said(r)}`);
    // roz ka run jo aaj video nahi banata, Activity mein wajah likhta hai (kaam ka note)
    await S.saveSettings({ schedule: { days: everyDay, paused: true } });
    const dj = await Sys.addJob({ action: 'daily' });
    r = robot('--action', 'daily', '--job', dj.id);
    await S.saveSettings({ schedule: keep.schedule });
    job = await jobOf(dj.id);
    // ruka hua din kamyabi nahi dikhna chahiye: kaam "done" hi hai (nakami nahi) lekin nishan (held) aur wajah (note) ke saath, /api/state mein bhi
    const heldJob = (await state()).jobs.find((x) => x.id === dj.id);
    if (r.status !== 0 || job.status !== 'done' || job.error || job.held !== true || !/Aaj ki video nahi bani.*Paused/.test(job.note || '') || heldJob?.held !== true || heldJob.note !== job.note) fail(`Paused: roz ke run ne Activity mein wajah / ruke hue din ka nishan nahi likha: kaam ${job.status} held ${job.held} "${job.note}", ${said(r)}`);
    // roz ka run roka jaye: aaj ke run ka record band, aur robot aaj khud dobara video shuru nahi karta (doosra roz ka run)
    await S.saveSettings({ schedule: { days: everyDay, paused: false } });
    const dj2 = await Sys.addJob({ action: 'daily' });
    await apiCall('POST', `/api/jobs/${dj2.id}/stop`);
    const runRec = await S.getRun(todayPK());
    if (runRec?.ok !== false || runRec.error !== Sys.STOP_JOB || !runRec.finished_at || !runRec.stopped) fail(`roz ka run roka, lekin aaj ke run ka record khula reh gaya: ${JSON.stringify(runRec)}`);
    if (!/roz ka run aap ne rok diya/.test(await G.holdDaily(settings, todayPK())) || !/roz ka run aap ne rok diya/.test((await state()).today.hold)) fail('roka hua roz ka run: robot aaj khud dobara video shuru kar deta');
    // "Create today's video" aap ka naya hukm hai: rok hat jati hai
    const dj3 = await apiCall('POST', '/api/run', { action: 'daily' });
    if (!dj3.ok || (await S.getRun(todayPK())).stopped || (await state()).today.hold) fail('"Create today\'s video" ke baad bhi roz ka run ruka hua hai');
    await Sys.finishJob(dj3.job, { ok: true });
    // kal ka atka hua roz ka run aaj band kiya jaye to aaj ka schedule nahi rukta
    const dj4 = await Sys.addJob({ action: 'daily' });
    await Sys.patchJob(dj4.id, { queued_at: new Date(Date.now() - 30 * 3600e3).toISOString() });
    const old4 = await apiCall('POST', `/api/jobs/${dj4.id}/stop`);
    if (old4.stopping || (await S.getRun(todayPK())).stopped || (await jobOf(dj4.id)).error !== Sys.STOP_JOB) fail('kal ke atke hue kaam ko band karne se aaj ka roz ka run ruk gaya (ya kaam band nahi hua)');
    await S.saveSettings({ schedule: keep.schedule });
    // rokne ka hukm pahunchne se pehle kaam poora ho gaya: "done", nishan nahi
    const fj = await Sys.startJob({ action: 'make' });
    await Sys.askStop(fj);
    await Sys.finishJob(fj, { ok: true });
    job = await jobOf(fj);
    if (job.status !== 'done' || job.stopped || job.error || job.note) fail('poora ho chuka kaam "stopped" hi dikhta raha');

    // safai: imtihan ki videos aur un ki files
    await apiCall('DELETE', `/api/videos/${v2.id}`);
    if (await S.getVideo(v2.id)) fail('khaali robot par video Delete nahi hui');
    console.log(`rok: awaaz ka hisaab (${need} characters, kam hon to 0 requests), awaaz ke baghair Re-render nahi, ek waqt mein ek video, Paused, na-upload hui video ki files, Stop, undo, stats, ek video par doosra run record chhoone se pehle rukta hai`);
  } finally {
    Sys.voiceUsage = keep.voiceUsage;
    Sys.jobStopped = keep.jobStopped;
    mock.tts = keep.tts;
    GH.cancel = keep.cancel;
    for (const id of made) {
      if (await S.getVideo(id)) await apiCall('DELETE', `/api/videos/${id}`).catch(() => S.deleteVideo(id).catch(() => {}));
    }
    await db.set('jobs', keep.jobs);
    await S.saveSettings({ schedule: keep.schedule });
    for (const [key, was] of [['worker', keep.worker], ['usage', keep.usage], [`run:${todayPK()}`, keep.run]]) await (was == null ? db.del(key) : db.set(key, was));
  }
}

/**
 * Akeli Short aur "rok" ek doosre ko jaanti hain (2026-12-14: feat/short-only aur feat/flow-guards ka jor). Har ek ka imtihan:
 *   A. awaaz ka hisaab Short par bhi, us ke apne characters se (lafz + lehje ke tags): kam hon to 0 requests, script
 *      mehfooz, Retry wahin se; /api/state mein Short ke kharche ka ek hi number (cost.short = 850; short_cost usi ka purana naam)
 *   B. Short par Retry / Redo voice / Replace clip / Delete: wahi "robot masroof hai" aur "awaaz abhi bani nahi" wale inkaar
 *   C. Stop Short par: can_stop, qadmon ke beech rukna, wajah "Aap ne is Short ka kaam rok diya", safai use na badle;
 *      robot ne Short ko chhua na ho to woh waisi hi rahe; roki hui (qataar wali) Short robot banaye hi nahi
 *   D. ek waqt mein ek nayi cheez: video bante hue Short nahi, Short bante hue video nahi (409, dono taraf se)
 *   E. Short schedule se bahar: Paused / roka hua roz ka run / "characters kam" wali rok "Create Short" ko nahi roktin;
 *      roki hui ya awaaz par ruki Short roz ki video ko nahi rokti; roz ka run chalti Short ka sirf intezar karta hai
 *      (Short pehle), phir din ki video banata hai — aur intezar ke baad rok dobara dekhta hai
 *   F. akeli Short ka "Mark done" wapas ho sake; ban chuki (ready) Short ki files umar se na hatein
 *   G. Short ki lines ka 52 second wala faisla awaaz ki safai aur asli waqfon ke BAAD ho (pehle: jo line safai ke baad
 *      aa jati woh bhi nikal jati thi, aur us ki awaaz ke paise lag chuke hote hain); awaaz ka sulook lambi video ke
 *      Shorts jaisa aur har cheez ek hi dafa (safai ek dafa; aakhri line ka lamba waqfa renderShort khud lagata hai)
 *   H. (A ke saath) pehle wali awaaz ka usool ek hi jagah (lib/voice.js audioReusable): awaaz ka qadam aur awaaz ka hisaab
 *      wohi ek function parhte hain; paragraph tareeqa sirf asli true par ginta hai; asli rasta model bhi dekhta hai
 *   I. (A ke saath) Short ki thumbnail nahi banti, woh "ginti wali video" kabhi nahi ginti, aur lambi video wala SEO
 *      ghalti se bulaya jaye to bhi Short ka apna upload text hi rehta hai
 * ElevenLabs ka baqi number aur GitHub ka jawab yahan nakli hain.
 */
async function shortFlow(S, run, pack) {
  const { db } = require('../worker/lib/db');
  const { todayPK, sleep } = require('../worker/lib/core');
  const Sys = require('../worker/lib/system');
  const G = require('../worker/lib/guards');
  const GH = require('../worker/lib/github');
  const Short = require('../worker/steps/short');
  const R = require('../worker/lib/render');
  const mock = require('../worker/lib/mock');
  const { estVoiceUsd } = require('../worker/lib/voice');
  require('child_process').spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye
  const fail = (m) => {
    throw new Error(`short+rok: ${m}`);
  };
  /** API ko is code aur is baat ke saath inkaar karna chahiye */
  const must = async (what, p, code, re) => {
    const got = await p.then(() => 'chal gaya (inkaar hona tha)', (e) => (e.message.includes(`: ${code} `) && re.test(e.message) ? '' : e.message));
    if (got) fail(`${what}: ${got}`);
  };
  const jobOf = async (id) => (await Sys.listJobs()).find((j) => j.id === id);
  const state = () => apiCall('GET', '/api/state');
  const sumOf = async (id) => (await state()).videos.find((x) => x.id === id);
  /** button Short ka record na bigare aur woh Short hi rahe */
  const whole = async (id, after) => {
    const rec = await S.getVideo(id);
    const miss = !rec ? 'record' : ['idea', 'research', 'script', 'audio', 'visuals', 'render', 'seo'].find((k) => !rec[k]);
    if (miss) fail(`"${after}" ke baad Short ka ${miss} gum ho gaya`);
    if (rec.kind !== 'short') fail(`"${after}" ke baad record Short nahi raha`);
    return rec;
  };
  /** asli robot apna kaam poora kar ke dashboard ka job "done" karta hai; yahan hum karte hain */
  const jobsDone = async (vid) => {
    for (const j of await Sys.activeJobs()) if (j.video_id === vid) await Sys.finishJob(j.id, { ok: true });
  };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const SD = '2000-01-05'; // is imtihan ki Shorts ki tareekh
  const VD = ['2098-03-02', '2098-03-03']; // roz ke run wale imtihan ke din
  const everyDay = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']; // har din video ka din
  const RUN = (n) => `https://github.com/x/y/actions/runs/${n}`;
  const now = () => new Date().toISOString();
  const keep = {
    jobs: await db.get('jobs', []), queue: await db.get('queue', []), schedule: (await S.getSettings()).schedule, worker: await db.get('worker'), usage: await db.get('usage'), run: await S.getRun(todayPK()),
    voiceUsage: Sys.voiceUsage, jobStopped: Sys.jobStopped, tts: mock.tts, cancel: GH.cancel, waitForShort: G.waitForShort, wait: { ...G.SHORT_WAIT },
  };
  // Pichhla imtihan beech mein mar gaya ho to us ke nishan is imtihan ko na bigarein: Paused, roka hua roz ka run, bachi hui videos
  keep.schedule = { ...keep.schedule, paused: false };
  if (keep.run) keep.run.stopped = false;
  const drop = async (id) => {
    if (await S.getVideo(id)) await apiCall('DELETE', `/api/videos/${id}`).catch(() => S.deleteVideo(id).catch(() => {}));
  };
  const wipe = async () => {
    for (const x of (await S.listVideos(500)).filter((v) => [SD, ...VD].includes(v.date))) await drop(x.id);
    for (const d of VD) {
      await db.del(`run:${d}`);
      await db.del(`ideas:${d}`);
    }
  };
  await db.set('jobs', []); // pichhle imtihanon ke kaam yahan "robot masroof hai" na kehlwayein; aakhir mein wapas rakhte hain
  await db.set('queue', []);
  await wipe();
  if (keep.run) await db.set(`run:${todayPK()}`, keep.run);
  await S.saveSettings({ schedule: { ...keep.schedule, days: everyDay } });
  const settings = await S.getSettings();
  const idea = pack.ideas[0];
  const made = [];
  const plenty = async () => ({ used: 1000, limit: 100000, at: now() });
  const low = async () => ({ used: 99990, limit: 100000, reset_at: '2027-01-05T00:00:00.000Z', at: now() });
  let spoke = 0; // nakli ElevenLabs ko kitni requests gayin
  mock.tts = (...a) => (spoke++, keep.tts(...a));
  try {
    // ---- A. awaaz ka hisaab Short par, us ke apne characters se
    Sys.voiceUsage = low;
    const s1 = await run.startShort({ ideaId: idea.id, date: SD });
    made.push(s1.id);
    const why = await run.make(s1.id).then(() => 'ban gayi', (e) => e.message);
    let rec = await S.getVideo(s1.id);
    const need = G.scriptChars(rec.script?.lines);
    if (!/Awaaz ke characters kam hain: is Short ko /.test(why) || !why.includes(`${need.toLocaleString('en-US')} chahiyen, 10 baqi hain`) || !/Jan 5, 2027/.test(why)) fail(`characters kam the, phir bhi / jumla ghalat: ${why}`);
    if (spoke || rec.audio || rec.status !== 'failed' || rec.steps.voice.status !== 'failed' || !rec.script?.lines?.length || !rec.research || rec.kind !== 'short') fail(`characters kam hone par Short ki awaaz shuru hui ya script gayi (requests ${spoke}, status ${rec.status})`);
    if (need !== rec.script.voice_chars || !(need > rec.script.chars)) fail(`Short ke characters ka hisaab ek nahi: rok ${need}, script.voice_chars ${rec.script.voice_chars}, sirf lafz ${rec.script.chars}`);
    let st = await state();
    let sum = st.videos.find((x) => x.id === s1.id);
    if (!sum || sum.is_short !== true || sum.voice_done !== false || sum.stopped !== false || sum.script_chars !== need || sum.short.voice_chars !== need || sum.short.voice_usd !== estVoiceUsd(need)) fail(`/api/state: awaaz par ruki Short ka khulasa ghalat: ${JSON.stringify(sum)}`);
    const c = st.cost;
    if (c.short !== 850 || c.short !== S.SHORT_EST_CHARS || c.short !== G.SHORT_CHARS || c.short_usd !== estVoiceUsd(850) || c.left !== 10 || c.enough_short !== false || st.short_cost.chars !== c.short || st.short_cost.usd !== c.short_usd || !(c.video_usd > c.short_usd)) fail(`/api/state: Short ke kharche ka ek number nahi: cost ${JSON.stringify(c)}, short_cost ${JSON.stringify(st.short_cost)}`);
    if (G.costInfo(settings, { used: 100000 - 850, limit: 100000 }).enough_short !== true || G.costInfo(settings, { used: 100000 - 849, limit: 100000 }).enough_short !== false) fail('cost.enough_short ki hadd 850 par nahi');
    // awaaz par ruki Short roz ki video ko nahi rokti. Wohi record lambi video hota to rokta (flowGuards): farq sirf "kind" ka
    const lowNow = await low();
    if (!/characters kam hain/.test(G.holdReason({ settings, videos: [{ ...rec, kind: undefined }], usage: lowNow })) || G.holdReason({ settings, videos: [rec], usage: lowNow }) || (await G.holdDaily(settings, VD[0], { getUsage: low }))) fail('awaaz par ruki Short ne roz ki video rok di (ya wohi record lambi video ho kar bhi nahi rokta)');
    // characters aa gaye: Retry wahin se chalta hai (script wahi), awaaz ab banti hai
    Sys.voiceUsage = plenty;
    const title = rec.script.title_working;
    const r1 = await apiCall('POST', `/api/videos/${s1.id}/retry`, {});
    if (!r1.ok || !r1.job || (await jobOf(r1.job)).action !== 'make') fail(`Short ka Retry: kaam nahi bana (${JSON.stringify(r1)})`);
    const done1 = await run.make(s1.id);
    await jobsDone(s1.id);
    if (done1.status !== 'ready' || !spoke || done1.undo || done1.script.title_working !== title || done1.kind !== 'short' || !done1.audio?.lines?.length) fail(`characters aane ke baad Short ka Retry: ${done1.status}, requests ${spoke}, undo ${Boolean(done1.undo)}`);
    if ((await sumOf(s1.id)).voice_done !== true) fail('ban chuki Short ko voice_done nahi kaha');
    // Awaaz ka hisaab aur awaaz ka qadam EK hi usool parhte hain (lib/voice.js audioReusable): "kuch nahi lagega" aur
    // "dobara record hoga" kabhi alag nahi ho sakte. Paragraph tareeqa (band) sirf asli `true` par ginta hai.
    const Vo = require('../worker/lib/voice');
    const { makeVoice } = require('../worker/steps/voice');
    const paraOn = { ...settings, voice: { ...settings.voice, paragraphs: true } };
    const paraWord = { ...settings, voice: { ...settings.voice, paragraphs: 'true' } };
    const paraAudio = { ...done1, audio: { ...done1.audio, paragraphs: true } };
    if (G.voiceReused !== Vo.audioReusable) fail('rok (guards.voiceReused) aur awaaz ka qadam alag alag usool parh rahe hain');
    if (!G.voiceReused(done1, settings) || !G.voiceReused(done1, paraWord) || G.voiceReused(done1, paraOn) || !G.voiceReused(paraAudio, paraOn) || G.voiceReused(paraAudio, settings) || G.voiceReused({ ...done1, audio: null }, settings)) fail('pehle wali awaaz ka usool ghalat: tareeqa (paragraphs) sirf asli true par ginna chahiye');
    const saidA = spoke;
    const same1 = await makeVoice(done1, settings);
    const free1 = await G.needVoiceBudget(done1, settings, low);
    if (same1 !== done1.audio || spoke !== saidA || free1.need !== 0) fail(`wahi awaaz: qadam ne dobara record kiya ya hisaab ne characters maange (requests ${spoke - saidA}, need ${free1.need})`);
    const paid1 = await G.needVoiceBudget(done1, paraOn, plenty);
    const short1 = await G.needVoiceBudget(done1, paraOn, low).then(() => 'chal gaya', (e) => e.message);
    const new1 = await makeVoice(done1, paraOn);
    if (paid1.need !== need || !/Awaaz ke characters kam hain: is Short ko /.test(short1) || spoke === saidA || new1 === done1.audio || new1.paragraphs !== true) fail(`tareeqa badla: hisaab ne poore characters nahi maange ya qadam ne dobara record nahi kiya (need ${paid1.need}, ${short1}, requests ${spoke - saidA})`);
    // Asli robot (MOCK ke baghair) model bhi dekhta hai — yahan MOCK=1 use nahi dekhta, is liye alag process mein:
    // wahi model → wahi awaaz; doosre model ki awaaz → dobara; anjaana model = pehla (eleven_v4); tareeqa sirf asli true; lafz badle → dobara
    const realRule = () => {
      const V = require('./worker/lib/voice.js');
      const rec = (model, para, text = 'x') => ({ audio: { voice_id: 'v1', model, ...(para ? { paragraphs: true } : {}), lines: [{ id: 'L1', url: 'u', text: 'x' }] }, script: { lines: [{ id: 'L1', text_ur: text }] } });
      const set = (model, para) => ({ voice: { voice_id: 'v1', model, ...(para === undefined ? {} : { paragraphs: para }) } });
      const r = [
        V.audioReusable(rec('eleven_v4'), set('eleven_v4')), V.audioReusable(rec('eleven_v3'), set('eleven_v4')), V.audioReusable(rec('eleven_v4'), set('nahi-hai')),
        V.audioReusable(rec('eleven_v4', true), set('eleven_v4', true)), V.audioReusable(rec('eleven_v4'), set('eleven_v4', true)), V.audioReusable(rec('eleven_v4'), set('eleven_v4', 'true')),
        V.audioReusable(rec('eleven_v4', false, 'y'), set('eleven_v4')), V.audioReusable({ ...rec('eleven_v4'), audio: null }, set('eleven_v4')), V.audioReusable(rec('eleven_v4'), { voice: { voice_id: 'v2', model: 'eleven_v4' } }),
      ];
      console.log(JSON.stringify(r));
    };
    const pr = spawnSync(process.execPath, ['-e', `(${realRule})()`], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, MOCK: '' }, timeout: 30e3 });
    if (pr.status !== 0 || pr.stdout.trim() !== '[true,false,true,true,false,true,false,false,false]') fail(`pehle wali awaaz ka usool (asli rasta, model ke saath): ${pr.stdout.trim()} ${String(pr.stderr).slice(-200)}`);
    // Akeli Short aur thumbnails: Short ki thumbnail banti hi nahi, woh "ginti wali video" kabhi nahi ginti (title mein
    // ginti aur teen asli cheezein hon to bhi), aur lambi video wala SEO ghalti se bulaya jaye to bhi Short ka apna hi rehta hai
    const Seo = require('../worker/steps/seo');
    const counted = {
      ...done1,
      idea: { ...done1.idea, title_roman: 'Pakistan ki 5 khaufnak jagahein', title_en: '5 Haunted Places in Pakistan' },
      script: { ...done1.script, title_working: 'Pakistan Ki 5 Khaufnak Jagahein' },
      visuals: { ...done1.visuals, subjects: [{ name: 'Kot Diji Fort', kind: 'place', lines: 4 }, { name: 'Lahore Fort', kind: 'place', lines: 3 }, { name: 'Hiran Minar', kind: 'place', lines: 3 }] },
    };
    const asLong = Seo.listInfo({ ...counted, kind: undefined });
    if (asLong?.count !== 5 || asLong.items.length !== 3 || Seo.listInfo(counted) !== null) fail(`Short ko ginti wali video gin liya (ya wohi record lambi video ho kar bhi nahi ginta): ${JSON.stringify(asLong)}`);
    const viaLong = await Seo.makeSeo(done1, settings);
    if (done1.seo.kind !== 'short' || done1.seo.thumbnails.length || viaLong.kind !== 'short' || viaLong.thumbnails.length || viaLong.titles.length !== 1 || viaLong.titles[0] !== done1.seo.titles[0] || viaLong.description !== done1.seo.description) fail(`Short ko thumbnails / lambi video wala SEO mil gaya: ${JSON.stringify({ kind: viaLong.kind, thumbs: viaLong.thumbnails.length, titles: viaLong.titles })}`);

    // ---- B. Short par ek waqt mein ek hi run; awaaz ke baghair Re-render / Redo SEO / Replace clip nahi
    const line1 = done1.visuals.lines[0].id;
    const jb = await Sys.addJob({ action: 'make', video_id: s1.id });
    await must('chalti Short par Retry', apiCall('POST', `/api/videos/${s1.id}/retry`, {}), 409, /abhi is Short par kaam/);
    await must('chalti Short par Redo voice', apiCall('POST', `/api/videos/${s1.id}/retry`, { from: 'voice' }), 409, /abhi is Short par kaam/);
    await must('chalti Short par Replace clip', apiCall('POST', `/api/videos/${s1.id}/reshoot`, { line: line1 }), 409, /abhi is Short par kaam/);
    await must('chalti Short Delete', apiCall('DELETE', `/api/videos/${s1.id}`), 409, /abhi is Short par kaam/);
    await Sys.finishJob(jb.id, { ok: true });
    await S.patchVideo(s1.id, (x) => {
      x.steps.voice.status = 'failed';
    });
    if ((await sumOf(s1.id)).voice_done !== false) fail('Short ki awaaz ka qadam adhoora hai, phir bhi voice_done');
    await must('awaaz ke baghair Re-render (Short)', apiCall('POST', `/api/videos/${s1.id}/retry`, { from: 'render' }), 409, /Is Short ki awaaz abhi bani nahi/);
    await must('awaaz ke baghair Redo SEO (Short)', apiCall('POST', `/api/videos/${s1.id}/retry`, { from: 'seo' }), 409, /Is Short ki awaaz abhi bani nahi/);
    await must('awaaz ke baghair Replace clip (Short)', apiCall('POST', `/api/videos/${s1.id}/reshoot`, { line: line1 }), 409, /Is Short ki awaaz abhi bani nahi/);
    const robotNo = await run.make(s1.id, { from: 'render' }).then(() => 'chal gaya', (e) => e.message);
    const shootNo = await run.reshoot(s1.id, line1).then(() => 'chal gaya', (e) => e.message);
    rec = await whole(s1.id, 'awaaz ke baghair inkaar');
    if (robotNo !== G.NO_VOICE_YET_SHORT || shootNo !== G.NO_VOICE_YET_SHORT || rec.status !== 'ready' || rec.undo) fail(`awaaz ke baghair Short par robot: ${robotNo} | ${shootNo} | ${rec.status}`);
    await S.patchVideo(s1.id, (x) => {
      x.steps.voice.status = 'done';
    });

    // ---- C. Stop Short par
    // robot ne Short ko abhi chhua nahi (qataar mein "Redo voice"): Stop ke baad Short theek waisi hi, us ke qadam wapas "done"
    const stepsWas = JSON.stringify((await S.getVideo(s1.id)).steps);
    const rv = await apiCall('POST', `/api/videos/${s1.id}/retry`, { from: 'voice' });
    rec = await S.getVideo(s1.id);
    if (rec.status !== 'queued' || !rec.undo || rec.steps.voice?.status) fail(`Redo voice (Short): ${rec.status}, undo ${Boolean(rec.undo)}`);
    if ((await state()).jobs.find((x) => x.id === rv.job).can_stop !== true) fail('/api/state: Short ke Retry par "Stop" ka button nahi (can_stop)');
    const st1 = await apiCall('POST', `/api/jobs/${rv.job}/stop`);
    rec = await whole(s1.id, 'Stop (qataar mein Redo voice)');
    if (!st1.restored || st1.stopping || st1.voice_lost || st1.video_id !== s1.id || st1.note !== 'Kaam rok diya gaya. Short waisi hi hai jaisi thi.') fail(`qataar mein Redo voice rokne ka jawab: ${JSON.stringify(st1)}`);
    if (rec.status !== 'ready' || rec.undo || rec.stopped_at || rec.error || JSON.stringify(rec.steps) !== stepsWas || (await jobOf(rv.job)).error !== Sys.STOP_JOB) fail(`qataar mein Redo voice rokne par Short waisi nahi rahi: ${rec.status}, qadam ${JSON.stringify(rec.steps)}`);

    // Nayi Short (kaam "short") awaaz ke qadam ke DAURAN roki gayi — asli raste se: robot (make) chal raha hai aur "Stop"
    // theek us waqt dabta hai jab awaaz ki pehli request ja rahi hai. Run GitHub par nahi kaati jati (jo take ban rahi hai
    // us ke paise lag chuke): robot woh take mehfooz karta hai aur agli shuru nahi karta, aur "Retry" sirf baqi lines record
    // karta hai. (Review, 2026-12-14: pehle Stop run kaat deta tha — cancelled + voice_lost. Money review 2026-12-15,
    // finding 3: phir robot poori awaaz bana kar rukta tha — pehli take par Stop ke baad bhi baqi sab takes ke paise.)
    const s2 = await run.startShort({ topic: 'check: roki hui Short', date: SD });
    made.push(s2.id);
    const sj = await Sys.startJob({ action: 'short', detail: 'Short: check: roki hui Short', run_url: RUN(601), video_id: s2.id });
    let cancels = 0;
    GH.cancel = async (...a) => (cancels++, keep.cancel(...a));
    let stop = null;
    let seen = null; // "Stop" dabte waqt record ki haalat
    mock.tts = async (...a) => {
      spoke++;
      if (!stop) {
        if ((await state()).jobs.find((x) => x.id === sj).can_stop !== true) fail('/api/state: chalti Short par "Stop" ka button nahi (can_stop)');
        seen = await S.getVideo(s2.id);
        stop = await apiCall('POST', `/api/jobs/${sj}/stop`);
      }
      return keep.tts(...a);
    };
    Sys.jobStopped = async () => Boolean((await jobOf(sj))?.stopped); // robot apne kaam ka nishan parhta hai (is imtihan mein us ka kaam sj hai)
    const saidS = spoke;
    const haltS = await run.make(s2.id).then(() => 'ban gayi', (e) => e.message);
    mock.tts = (...a) => (spoke++, keep.tts(...a));
    Sys.jobStopped = keep.jobStopped;
    GH.cancel = keep.cancel;
    let job = await jobOf(sj);
    rec = await S.getVideo(s2.id);
    if (!stop?.ok || !stop.stopping || stop.cancelled || stop.voice_lost || stop.restored || cancels || stop.video_id !== s2.id || !/baqi awaaz nahi banegi/.test(stop.note) || seen?.step !== 'voice' || seen.steps.voice.status !== 'running') fail(`Short ke Stop ka jawab (awaaz ke dauran; GitHub ko ${cancels} dafa kaha gaya): ${JSON.stringify(stop)} | ${haltS}`);
    if (job.status !== 'running' || !job.stopped || job.note !== Sys.STOPPING_VOICE) fail(`awaaz ke dauran Stop ke baad Short ka kaam: ${JSON.stringify(job)}`);
    const linesS = rec.script?.lines?.length || 0;
    // MOCK mein har line apni take: Stop pehli take ke dauran = sirf woh ek line bani, mehfooz (adhoori awaaz), clips nahi
    if (haltS !== Sys.STOP_JOB || linesS < 2 || spoke - saidS !== 1 || rec.steps.voice.status !== 'failed' || rec.audio?.partial !== true || rec.audio?.lines?.length !== 1 || !rec.audio.lines.every((a) => a.url) || rec.visuals || rec.steps.visuals?.status) fail(`Stop ke baad robot ne chalti take mehfooz kar ke baqi awaaz nahi roki: ${haltS}, requests ${spoke - saidS}/${linesS}, awaaz ${rec.audio?.lines?.length} (${rec.audio?.partial ? 'adhoori' : 'poori'}), qadam ${rec.steps.voice.status}, clips ${Boolean(rec.visuals)}`);
    await Sys.finishJob(sj, { ok: false, error: haltS }); // run.js main()
    job = await jobOf(sj);
    if (job.status !== 'failed' || !job.stopped || job.error !== Sys.STOP_JOB || job.note) fail(`Stop ke baad Short ka kaam: ${JSON.stringify(job)}`);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_SHORT || !/is Short ka kaam rok diya/.test(rec.error) || !rec.stopped_at || rec.steps.script.status !== 'done' || rec.kind !== 'short') fail(`Stop ke baad Short: ${rec.status} / ${rec.error}`);
    st = await state();
    sum = st.videos.find((x) => x.id === s2.id);
    if (sum.stopped !== true || sum.is_short !== true || st.jobs.find((x) => x.id === sj).stopped !== true || st.jobs.find((x) => x.id === sj).can_stop !== false) fail('/api/state mein roki hui Short ka "stopped" nishan nahi');
    // roki hui Short us din ki video ko nahi rokti. Wohi record lambi video hota to rokta (flowGuards)
    if (!/rok di thi/.test(G.holdReason({ settings, today: { ...rec, kind: undefined } })) || G.holdReason({ settings, today: rec }) || (await G.holdDaily(settings, SD))) fail('roki hui Short ne us din ki video rok di (ya wohi record lambi video ho kar bhi nahi rokta)');
    // robot ne nishan lagne ke foran baad status wapas "running" kar diya ho (race) aur run mar gayi: safai wajah na badle
    await S.patchVideo(s2.id, (x) => {
      Object.assign(x, { status: 'running', run_url: RUN(601) });
      x.steps.voice = { status: 'running' };
    });
    await Sys.patchJob(sj, { status: 'running' });
    await run.closeDeadRuns({ token: 't', me: RUN(999), runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
    rec = await S.getVideo(s2.id);
    job = await jobOf(sj);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_SHORT || rec.steps.voice.error !== Sys.STOP_SHORT || job.status !== 'failed' || job.error !== Sys.STOP_JOB) fail(`safai ne Short ke "Stop" ki wajah badal di: ${rec.error} | ${job.error}`);
    // Retry: wahin se chalti hai, nishan hat jata hai — mehfooz ki hui line dobara nahi banti, sirf baqi lines
    const saidR = spoke;
    const again = await run.make(s2.id);
    if (again.status !== 'ready' || again.stopped_at || again.kind !== 'short' || spoke - saidR !== linesS - 1 || again.audio?.partial || again.audio?.lines?.length !== linesS || (await sumOf(s2.id)).stopped !== false) fail(`Stop ke baad Short ka Retry: ${again.status}, nishan "${again.stopped_at}", awaaz ki nayi requests ${spoke - saidR} (chahiye ${linesS - 1})`);

    // robot ke andar: Short ke qadmon ke beech "Stop" → agla qadam (awaaz) shuru nahi hota, wajah "rok diya"
    const s3 = await run.startShort({ topic: 'check: qadmon ke beech roki', date: SD });
    made.push(s3.id);
    let asks = 0;
    Sys.jobStopped = async () => ++asks > 3; // make() ke shuru mein, research aur script se pehle "nahi"; awaaz se pehle "haan"
    const said3 = spoke;
    const halted = await run.make(s3.id).then(() => 'ban gayi', (e) => e.message);
    rec = await S.getVideo(s3.id);
    if (halted !== Sys.STOP_JOB || spoke !== said3 || rec.audio || rec.status !== 'failed' || rec.error !== Sys.STOP_SHORT || !rec.stopped_at || rec.steps.script.status !== 'done' || rec.steps.voice?.status === 'running') fail(`robot Short ke qadmon ke beech nahi ruka: ${halted}, requests ${spoke - said3}, ${rec.status} "${rec.error}"`);
    // record banne se pehle hi "Stop" (storage ki jaanch ke dauran): naya record nahi banta
    const count3 = (await S.listVideos(500)).length;
    const noRec = await run.startShort({ topic: 'check: record se pehle roki', date: SD }).then((x) => (made.push(x.id), 'record ban gaya'), (e) => e.message);
    Sys.jobStopped = keep.jobStopped;
    if (noRec !== Sys.STOP_JOB || (await S.listVideos(500)).length !== count3) fail(`"Stop" ke baad bhi Short ka naya record bana: ${noRec}`);

    // robot ka apna darwaza (alag process — jaise GitHub par): qataar mein lagi roki hui Short robot banata hi nahi
    // (na record, na awaaz); jo roki nahi gayi woh banti hai aur us ka kaam "Short: …" ke naam se "done" hota hai
    const robot = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'worker', 'run.js'), ...args], { encoding: 'utf8', env: { ...process.env, MOCK: '1' }, timeout: 60e3 });
    const saidOf = (r) => `exit ${r.status}\n${String(r.stdout).slice(-300)}${String(r.stderr).slice(-300)}`;
    const q1 = await apiCall('POST', '/api/run', { action: 'short', topic: 'check: qataar mein roki' });
    const sq = await apiCall('POST', `/api/jobs/${q1.job}/stop`);
    const count4 = (await S.listVideos(500)).length;
    let r = robot('--action', 'short', '--topic', 'check: qataar mein roki', '--job', q1.job);
    job = await jobOf(q1.job);
    if (sq.stopping || sq.restored || sq.video_id || !/abhi shuru nahi hua tha/.test(sq.note) || r.status !== 0 || !/robot ne kuch nahi kiya/.test(r.stdout) || (await S.listVideos(500)).length !== count4 || job.status !== 'failed' || job.error !== Sys.STOP_JOB) fail(`roki hui (qataar wali) Short robot ne phir bhi banayi: ${JSON.stringify(sq)}, kaam ${job.status}, ${saidOf(r)}`);
    const q2 = await apiCall('POST', '/api/run', { action: 'short', topic: 'check: robot ka darwaza' });
    r = robot('--action', 'short', '--topic', 'check: robot ka darwaza', '--job', q2.job);
    job = await jobOf(q2.job);
    const born = job?.video_id ? await S.getVideo(job.video_id) : null;
    if (born) made.push(born.id);
    if (r.status !== 0 || job.status !== 'done' || job.action !== 'short' || job.detail !== 'Short: check: robot ka darwaza' || !born || born.kind !== 'short' || born.status !== 'ready' || born.idea.title_roman !== 'check: robot ka darwaza') fail(`robot ke darwaze se Short nahi bani: kaam ${job?.status} "${job?.detail}", Short ${born?.status}, ${saidOf(r)}`);

    // ---- D. ek waqt mein ek nayi cheez (video ya Short), dono taraf se
    const wantShort = (topic = 'check: masroof robot') => apiCall('POST', '/api/run', { action: 'short', topic });
    const wantVideo = () => apiCall('POST', '/api/run', { action: 'make', topic: 'check: masroof robot' });
    const jm = await Sys.addJob({ action: 'make', detail: 'check: nayi video' });
    await must('video bante hue Short', wantShort(), 409, /abhi ek video bana raha hai\. Us ke khatam hone ke baad nayi Short banayein/);
    await Sys.finishJob(jm.id, { ok: true });
    const jd = await Sys.startJob({ action: 'daily' });
    await must('roz ke kaam ke dauran Short', wantShort(), 409, /roz ka kaam kar raha hai/);
    await Sys.patchJob(jd, { video_id: 'check-lambi-video' }); // roz ke run ne video shuru kar di
    await must('roz ki video bante hue Short', wantShort(), 409, /abhi ek video bana raha hai\. Us ke khatam hone ke baad nayi Short banayein/);
    await Sys.finishJob(jd, { ok: true });
    const js = await Sys.addJob({ action: 'short', detail: 'Short: check' });
    await must('Short bante hue nayi video', wantVideo(), 409, /abhi ek Short bana raha hai\. Us ke khatam hone ke baad nayi video shuru karein/);
    await must('Short bante hue "Create today\'s video"', apiCall('POST', '/api/run', { action: 'daily' }), 409, /abhi ek Short bana raha hai/);
    await must('Short bante hue doosri Short', wantShort(), 409, /pehle se chal raha hai/);
    if (await G.holdDaily(settings, VD[0])) fail('chalti Short ne roz ki video rok di (roz ka run sirf intezar karta hai)');
    // atki hui ("lost") Short kisi ko nahi rokti
    await Sys.patchJob(js.id, { queued_at: new Date(Date.now() - 21 * 60e3).toISOString() });
    const free = await wantVideo();
    if (!free.ok || !free.job) fail('atki hui Short ne nayi video rok di');
    await Sys.finishJob(free.job, { ok: true });
    await Sys.finishJob(js.id, { ok: true });
    // Short ka Retry (kaam "make" + Short ka id) bhi "ek Short ban rahi hai" hai
    const jr = await Sys.addJob({ action: 'make', video_id: s1.id });
    await must('Short ke Retry ke dauran nayi video', wantVideo(), 409, /abhi ek Short bana raha hai\. Us ke khatam hone ke baad nayi video shuru karein/);
    await must('Short ke Retry ke dauran nayi Short', wantShort(), 409, /abhi ek Short bana raha hai\. Us ke khatam hone ke baad nayi Short banayein/);
    await Sys.finishJob(jr.id, { ok: true });
    // Replace clip (kaam "reshoot") nayi cheez nahi banata: aaj ki video par chal raha ho to bhi Short ban sakti hai
    const todayV = await S.videoForDate(todayPK());
    const jx = await Sys.addJob({ action: 'reshoot', video_id: todayV ? todayV.id : 'check-lambi-video' });
    const okS = await wantShort('check: reshoot ke dauran Short');
    if (!okS.ok || (await jobOf(okS.job)).detail !== 'Short: check: reshoot ke dauran Short') fail('aaj ki video ke Replace clip ke dauran Short ruk gayi');
    await Sys.finishJob(okS.job, { ok: true });
    await Sys.finishJob(jx.id, { ok: true });

    // ---- E. Short schedule se bahar: Paused, roka hua roz ka run aur "characters kam" wali rok use nahi roktin
    const stuck = await S.createVideo({ date: SD, idea, source: 'check' }); // characters kam hone par ruki LAMBI video: is se roz ki video rukti hai
    made.push(stuck.id);
    await S.patchVideo(stuck.id, (x) => {
      Object.assign(x, { status: 'failed', script: copy(done1.script) });
      // budget: robot ka nishan ke awaaz characters kam hone par ruki (rok sirf aisi video se lagti hai, kisi aur wajah se ruki awaaz se nahi)
      x.steps = { research: { status: 'done' }, script: { status: 'done' }, voice: { status: 'failed', budget: { need, left: 10, at: now() } } };
    });
    Sys.voiceUsage = low;
    if (!/characters kam hain/.test(await G.holdDaily(settings, VD[0], { getUsage: low }))) fail('awaaz par ruki lambi video aur kam characters: roz ki video phir bhi banti');
    await S.saveSettings({ schedule: { paused: true } });
    await S.setRun(todayPK(), { stopped: true });
    if (!/Paused/.test((await state()).today.hold)) fail('/api/state: Paused ki wajah (today.hold) nahi');
    const ps = await wantShort('check: Paused mein Short');
    if (!ps.ok || (await jobOf(ps.job)).action !== 'short' || (await jobOf(ps.job)).detail !== 'Short: check: Paused mein Short') fail('Paused / roke hue roz ke run / kam characters mein "Create Short" ruk gaya');
    await Sys.finishJob(ps.job, { ok: true });
    await S.saveSettings({ schedule: { paused: false } });
    await S.setRun(todayPK(), { stopped: false });
    await drop(stuck.id);
    Sys.voiceUsage = plenty;

    // Roz ka run aur chalti Short: sirf baari (Short pehle), rok nahi — din ki video phir bhi banti hai
    Object.assign(G.SHORT_WAIT, { every: 15, max: 3000 });
    if ((await G.waitForShort({})) !== 0) fail('koi Short nahi ban rahi thi, phir bhi roz ka run ruka');
    const dayShort = await run.startShort({ ideaId: idea.id, date: VD[0] }); // us din ki ek Short: awaaz par ruki aur roki hui
    made.push(dayShort.id);
    await S.patchVideo(dayShort.id, (x) => {
      Object.assign(x, { status: 'failed', error: Sys.STOP_SHORT, stopped_at: now(), script: copy(done1.script) });
      x.steps = { research: { status: 'done' }, script: { status: 'done' }, voice: { status: 'failed', error: Sys.STOP_SHORT } };
    });
    const shortWas = JSON.stringify(await S.getVideo(dayShort.id));
    const wj = await Sys.addJob({ action: 'short', detail: 'Short: check: chalti Short' });
    let waited = -1;
    G.waitForShort = async (o) => {
      setTimeout(() => Sys.finishJob(wj.id, { ok: true }).catch(() => {}), 60); // intezar shuru hone ke baad Short poori hoti hai
      return (waited = await keep.waitForShort(o));
    };
    const dn = await run.daily(VD[0]);
    const dayVideo = await S.videoForDate(VD[0]);
    if (dayVideo) made.push(dayVideo.id);
    if (!(waited > 0) || !dayVideo || S.isShort(dayVideo) || dayVideo.status !== 'ready' || !dayVideo.render?.timeline?.length || dn.job_note) fail(`chalti Short ke hote hue roz ke run ne intezar nahi kiya / din ki video nahi banayi: intezar ${waited}ms, video ${dayVideo?.id} ${dayVideo?.status}, note "${dn?.job_note}"`);
    if (JSON.stringify(await S.getVideo(dayShort.id)) !== shortWas) fail('roz ke run ne us din ki Short ka record badal diya');
    // intezar ke dauran aap ne Paused kar diya: intezar ke baad rok dobara dekhi jati hai, video nahi banti
    const wj2 = await Sys.addJob({ action: 'short', detail: 'Short: check: chalti Short 2' });
    G.waitForShort = async (o) => {
      setTimeout(() => Sys.finishJob(wj2.id, { ok: true }).catch(() => {}), 40);
      const w = await keep.waitForShort(o);
      await S.saveSettings({ schedule: { paused: true } });
      return w;
    };
    const dp = await run.daily(VD[1]);
    G.waitForShort = keep.waitForShort;
    await S.saveSettings({ schedule: { paused: false } });
    if ((await S.videoForDate(VD[1])) || !/Aaj ki video nahi bani.*Paused/.test(dp?.job_note || '')) fail(`intezar ke dauran Paused hua, phir bhi roz ke run ne video banayi: note "${dp?.job_note}"`);
    // Short atak jaye (us ka kaam khatam hi na ho): hadd ke baad intezar khatam — din ki video kabhi nahi chhoot'ti
    const wj3 = await Sys.addJob({ action: 'short', detail: 'Short: check: atki hui' });
    const t3 = Date.now();
    const w3 = await G.waitForShort({ every: 15, max: 90 });
    if (!(w3 >= 90) || Date.now() - t3 > 15000) fail(`atki hui Short par intezar ki hadd nahi chali: ${w3}ms`);
    // intezar ke dauran Activity mein wajah likhi hoti hai, Short poori hote hi hat jati hai; "Stop" intezar ko rok deta hai.
    // (note likhe jane tak thehro: us ke baad intezar "jobs" mein kuch nahi likhta, is liye neeche ki likhai us se nahi takrati)
    const noted = async (id) => {
      for (let i = 0; i < 150 && (await jobOf(id)).note !== G.SHORT_FIRST; i++) await sleep(20);
      return (await jobOf(id)).note === G.SHORT_FIRST;
    };
    const dj = await Sys.startJob({ action: 'daily' });
    let p = G.waitForShort({ myJob: dj });
    if (!(await noted(dj))) fail(`intezar ke dauran roz ke kaam par wajah nahi likhi (Activity ka note): "${(await jobOf(dj)).note}"`);
    await Sys.finishJob(wj3.id, { ok: true });
    if (!((await p) > 0) || (await jobOf(dj)).note) fail('Short poori hone ke baad bhi roz ke kaam par intezar ka note reh gaya');
    const wj4 = await Sys.addJob({ action: 'short', detail: 'Short: check: Stop ke dauran' });
    p = G.waitForShort({ myJob: dj }).then(() => 'chalta raha', (e) => e.message);
    if (!(await noted(dj))) fail('doosre intezar mein roz ke kaam par wajah nahi likhi');
    await Sys.askStop(dj);
    if ((await p) !== Sys.STOP_JOB) fail('intezar ke dauran "Stop" dabaya, roz ka run phir bhi chalta raha');
    await Sys.finishJob(dj, { ok: false });
    await Sys.finishJob(wj4.id, { ok: true });

    // ---- F. "Mark done" wapas (akeli Short); ban chuki Short ki files umar se nahi hatti
    const files = [`videos/${s1.id}/short-1.mp4`, `videos/${s1.id}/audio/L1.mp3`];
    let gm = await G.cleanupMatch('github');
    if (files.some((f) => gm(f))) fail('ban chuki (ready) Short ki files umar se hat jatin');
    await apiCall('POST', `/api/videos/${s1.id}/manual-done`, { kind: 'short', index: 0, url: 'https://youtube.com/shorts/AbC123xyz_0' });
    gm = await G.cleanupMatch('github');
    if (!files.every((f) => gm(f))) fail('upload ho chuki Short ki files bhi hamesha rehtin');
    let un = (await apiCall('POST', `/api/videos/${s1.id}/manual-undo`, { kind: 'short', index: 0 })).video;
    await whole(s1.id, 'Mark done wapas');
    if (un.status !== 'ready' || un.youtube.url || un.youtube.video_id || un.youtube.shorts[0].manual_url || un.published_at) fail(`Short ka "Mark done" wapas nahi hua: ${un.status} ${JSON.stringify(un.youtube)}`);
    st = await state();
    sum = st.videos.find((x) => x.id === s1.id);
    if (sum.short.uploaded !== false || sum.short.youtube_url || !st.shorts_pending.some((x) => x.video_id === s1.id && x.standalone === true && x.index === 0)) fail('"Mark done" wapas hone ke baad Short "Shorts to upload" mein nahi aayi');
    if ((await G.cleanupMatch('github'))(files[0])) fail('"Mark done" wapas hone ke baad Short ki files phir umar se hat jatin');
    await must('Short ka do dafa undo', apiCall('POST', `/api/videos/${s1.id}/manual-undo`, { kind: 'short', index: 0 }), 409, /nishan nahi tha/);
    // approve ho chuki Short → "Mark as uploaded" (video wala rasta) → wapas: phir "approved"
    await apiCall('POST', `/api/videos/${s1.id}/approve`);
    await apiCall('POST', `/api/videos/${s1.id}/manual-done`, { kind: 'long', url: 'https://youtu.be/abcdefgh' });
    if ((await S.getVideo(s1.id)).status !== 'published') fail('Short par video wale raste ka "Mark as uploaded" nahi chala');
    un = (await apiCall('POST', `/api/videos/${s1.id}/manual-undo`, { kind: 'long' })).video;
    if (un.status !== 'approved' || un.youtube.url || un.youtube.video_id || un.published_at || un.kind !== 'short') fail(`approve shuda Short ka undo: ${un.status} ${JSON.stringify(un.youtube)}`);
    // robot ki apni upload (API mode) yahan se wapas nahi hoti
    await S.patchVideo(s1.id, (x) => {
      x.status = 'published';
      x.youtube = { mode: 'api', video_id: 'apiid', url: 'https://youtu.be/apiid', shorts: [{ video_id: 'apiid', url: 'https://youtu.be/apiid' }] };
    });
    await must('robot ki upload ka undo (Short)', apiCall('POST', `/api/videos/${s1.id}/manual-undo`, { kind: 'short', index: 0 }), 409, /robot ne YouTube par upload/);

    // ---- G. 52 second wala faisla awaaz ki safai aur asli waqfon ke baad
    const part = (i) => (i === 0 ? 'hook' : i === 12 ? 'outro' : i === 11 ? 'payoff' : 'body');
    const raw = (dur) => Array.from({ length: 13 }, (_, i) => ({ id: `L${i + 1}`, section: part(i), audio_dur: dur }));
    const total = (ls) => ls.reduce((t, l) => t + R.lineDur(l), 0);
    const ids = (ls) => ls.map((l) => l.id).join(',');
    const oldRule = total(raw(3.85)); // pehle: kachi lambai + har line ke baad 0.35 s → 54.6 s, ek line nikal jati thi
    const did = { fetch: 0, tidy: 0 };
    const io = (trim) => ({
      fetchAssets: async (dir, ls) => (did.fetch++, ls.map((l) => ({ ...l, srcs: [{ kind: 'none' }], afile: `${l.id}.mp3` }))),
      tidyVoice: async (dir, as) => {
        did.tidy++;
        if (trim == null) throw new Error('check: ffmpeg nahi chala');
        for (const a of as) a.audio_dur = Math.round((a.audio_dur - trim) * 100) / 100;
      },
    });
    const fitA = await Short.prepare('.', raw(3.85), io(0.48)); // asli awaaz par safai har line se ~0.48 s kaat'ti hai
    if (!(oldRule > Short.MAX_SEC) || fitA.dropped.length || fitA.lines.length !== 13 || total(fitA.lines) > Short.MAX_SEC || fitA.lines.some((l) => typeof l.gap !== 'number' || !l.afile)) fail(`safai ke baad aa jane wali line phir bhi nikli: purana hisaab ${oldRule.toFixed(1)}s, nikli "${fitA.dropped}", ab ${total(fitA.lines).toFixed(1)}s`);
    if (fitA.lines[0].gap !== R.PAUSE.part || fitA.lines[1].gap !== R.PAUSE.line || fitA.lines[12].gap !== R.PAUSE.part) fail(`Short ki lines par asli waqfe nahi lage: ${fitA.lines.map((l) => l.gap)}`);
    // Awaaz ka sulook lambi video ke Shorts jaisa, har cheez ek hi dafa: safai ek dafa (do dafa ho to kati hui file dobara
    // kat'ti), aur aakhri line ke baad ka lamba waqfa renderShort khud lagata hai (shortTail) — yahan ke waqfon par woh
    // kuch nahi badalta, yani do dafa nahi lagta
    const tailed = R.shortTail(fitA.lines, 56 - total(fitA.lines));
    if (did.fetch !== 1 || did.tidy !== 1 || tailed.length !== 13 || tailed[12].gap !== R.PAUSE.part || total(tailed) !== total(fitA.lines) || !/9 jagah 0\.2s.*4 jagah 0\.5s.*0 jagah 0\.35s/.test(R.pauseNote(fitA.lines))) fail(`Short ki awaaz ka sulook: files ${did.fetch} dafa, safai ${did.tidy} dafa, aakhri waqfa ${tailed[12]?.gap}, "${R.pauseNote(fitA.lines)}"`);
    // safai na ho sake: kachi lambai par faisla (asli waqfon ke saath) — Short rukti nahi; nikalne ke baad waqfe dobara lagte hain
    const fitB = await Short.prepare('.', raw(3.85), io(null));
    if (ids(fitB.lines) !== 'L1,L2,L3,L4,L5,L6,L7,L8,L9,L10,L12,L13' || fitB.dropped.join() !== 'L11' || total(fitB.lines) > Short.MAX_SEC || fitB.lines[9].gap !== R.PAUSE.part) fail(`safai ke baghair faisla ghalat: nikli "${fitB.dropped}", ${total(fitB.lines).toFixed(1)}s, L10 ka waqfa ${fitB.lines[9].gap}`);
    // sirf waqfon ka farq bhi faisla badalta hai: 3.7 s ki lines purane 0.35 s par 52.9 s banti thin (ek line nikalti), asli waqfon par 51.9 s
    const fitE = Short.fitLines(raw(3.7));
    if (!(total(raw(3.7)) > Short.MAX_SEC) || fitE.dropped.length || total(fitE.lines) > Short.MAX_SEC) fail(`asli waqfon par aa jane wali line phir bhi nikli: "${fitE.dropped}", ${total(fitE.lines).toFixed(1)}s`);
    // bohat lambi awaaz: beech ki lines nikalti hain — pehli line aur aakhri do (jawab, sawal) kabhi nahi; 5 se kam lines kabhi nahi
    const fitC = Short.fitLines(raw(6));
    const fitD = Short.fitLines(raw(12).slice(6));
    if (total(fitC.lines) > Short.MAX_SEC || fitC.lines[0].id !== 'L1' || ids(fitC.lines.slice(-2)) !== 'L12,L13' || fitC.lines.length + fitC.dropped.length !== 13 || !fitC.dropped.length) fail(`lambi Short ki lines ghalat katin: ${ids(fitC.lines)}`);
    if (fitD.lines.length !== 5 || ids(fitD.lines.slice(-2)) !== 'L12,L13' || fitD.dropped.join() !== 'L11,L10') fail(`Short 5 lines se kam ho gayi / aakhri sawal kat gaya: ${ids(fitD.lines)}`);

    console.log(`short+rok: Short ka hisaab ${need} characters (kam hon to 0 requests; andaza ${c.short}), pehle wali awaaz ka ek hi usool (qadam aur hisaab), Short ki thumbnail / ginti nahi, Short par Retry / Replace clip / Delete ki rok, Stop, ek waqt mein ek nayi cheez, schedule ki rok Short par nahi, roz ka run sirf intezar (${waited}ms), Mark done wapas, lines ka faisla safai ke baad (${oldRule.toFixed(1)}s → ${total(fitA.lines).toFixed(1)}s, koi line nahi nikli; safai ek dafa)`);
  } finally {
    Sys.voiceUsage = keep.voiceUsage;
    Sys.jobStopped = keep.jobStopped;
    mock.tts = keep.tts;
    GH.cancel = keep.cancel;
    G.waitForShort = keep.waitForShort;
    Object.assign(G.SHORT_WAIT, keep.wait);
    await db.set('jobs', []);
    for (const id of made) await drop(id);
    await wipe();
    await db.set('jobs', keep.jobs);
    await db.set('queue', keep.queue);
    await S.saveSettings({ schedule: keep.schedule });
    for (const [key, was] of [['worker', keep.worker], ['usage', keep.usage], [`run:${todayPK()}`, keep.run]]) await (was == null ? db.del(key) : db.set(key, was));
  }
}

/**
 * Azaad review ke baad ki durustiyan (2026-12-14, int/robot). Do cheezein apni purani jagah par parkhi jati hain: awaaz ke
 * dauran "Stop" aur "cancelled" ka sach flowGuards (E) aur shortFlow (C) mein, aur ruke hue din ka nishan (held)
 * flowGuards ke "robot ka darwaza" wale hisse mein. Yahan baqi sab, har ek ka imtihan:
 *   2.  awaaz ka hisaab sakht hai, ek ke badle ek (koi "hissa" / factor nahi, kuch napa ya rakha nahi jata); dashboard ke
 *       number saade andaze (cost.video ~7,000, cost.short 850) aur videos[].script_chars = voice_need / voice_reuse;
 *       asli numbers (8,782 bheje, 25,808 baqi; 503 bheje aur meter foran 202 barha); awaaz se pehle aur baad ki log lines
 *       sirf maloomat (meter der se chalta hai); aur isi deri ki wajah se pichhle 3 ghante mein bani HAR awaaz ke
 *       characters "baqi" se ghat'te hain (raat ki Shorts 805 + 798 do ghante pehle: dono) — robot ka hisaab, roz ki video ki rok, cost.late
 *   3.  characters aate hi rok khud hatti hai aur roz ka run nayi video ki jagah pehle ruki hui video poori karta hai
 *       (dailyPlan ka 'carry'; us din doosri nahi banti); "Redo voice" / "Rewrite script" tayar video par characters
 *       kam hon to yahin inkaar
 *   3b. rok aur dailyPlan ek saath (rok pehle, phir dailyPlan: kuch nahi / wahin se dobara / ruki hui video / nayi):
 *       characters wali rok muft dobara chalne ko nahi rokti, aap ka "Stop" pehle aata hai, aur do dafa ke baad robot
 *       ka "ab khud kuch nahi" rok ban kar dikhta hai (HOLD_TRIED); aap ki roki hui video kabhi khud nahi chalti — rok
 *       parhi na ja sake tab bhi (dailyPlan: 'wait')
 *   4.  jis video ka hukm robot tak pahuncha hi nahi woh pehle wali haalat mein wapas — roz ka run use "replaced" nahi karta
 *   5.  "Stop" ka nishan robot ki apni likhai se nahi mitta; mit chuka ho to safai kaam ke nishan se wajah wapas likhti hai
 *   6.  "Stop" robot ke video ko haath lagane se pehle: make() aur reshoot() record ko chhue baghair rukte hain
 *   7.  mari hui run "Create now", Delete aur Retry ko nahi rokti (GitHub se ek sawal; jawab na mile to inkaar hi)
 *   9.  today.hold chalte kaam wali do wajahon ke saath bhi
 *   10. kaam par video ka id pehle lamhe se
 *   13. bache hue Shorts sirf un dinon mein jo video ke din nahi
 *   aur "Shorts to upload" ki poori list (6 par kaat nahi).
 * ElevenLabs ka meter aur GitHub ka jawab yahan nakli hain.
 */
async function reviewFixes(S, run, pack) {
  const { db } = require('../worker/lib/db');
  const { weekdayOf } = require('../worker/lib/core');
  const Sys = require('../worker/lib/system');
  const G = require('../worker/lib/guards');
  const GH = require('../worker/lib/github');
  const Publish = require('../worker/steps/publish');
  const mock = require('../worker/lib/mock');
  const { estVoiceUsd } = require('../worker/lib/voice');
  require('child_process').spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye
  const fail = (m) => {
    throw new Error(`review: ${m}`);
  };
  /** API ko is code aur is baat ke saath inkaar karna chahiye */
  const must = async (what, p, code, re) => {
    const got = await p.then(() => 'chal gaya (inkaar hona tha)', (e) => (e.message.includes(`: ${code} `) && re.test(e.message) ? '' : e.message));
    if (got) fail(`${what}: ${got}`);
  };
  const jobOf = async (id) => (await Sys.listJobs()).find((j) => j.id === id);
  const state = () => apiCall('GET', '/api/state');
  const sumOf = async (id) => (await state()).videos.find((x) => x.id === id);
  const all = async () => (await S.listVideos(500)).map((v) => v.id).sort().join(','); // sab records: "koi nayi video nahi bani" ke liye
  const num = (n) => Number(n).toLocaleString('en-US');
  const now = () => new Date().toISOString();
  const RUN = (n) => `https://github.com/x/y/actions/runs/${n}`;
  const RD = '2000-01-07'; // is imtihan ki videos ki tareekh
  const XD = ['2098-05-05', '2098-05-06', '2098-05-07', '2098-05-08', '2098-05-09', '2098-05-10', '2098-05-11', '2098-05-12', '2098-05-13', '2098-05-14']; // roz ke run wale imtihan ke din
  const everyDay = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']; // har din video ka din
  const robot = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'worker', 'run.js'), ...args], { encoding: 'utf8', env: { ...process.env, MOCK: '1' }, timeout: 60e3 });
  const said = (r) => `exit ${r.status}\n${String(r.stdout).slice(-300)}${String(r.stderr).slice(-300)}`;
  const keep = {
    jobs: await db.get('jobs', []), queue: await db.get('queue', []), settings: await S.getSettings(), worker: await db.get('worker'), usage: await db.get('usage'),
    voiceUsage: Sys.voiceUsage, jobStopped: Sys.jobStopped, tts: mock.tts, cancel: GH.cancel, runEnded: GH.runEnded, leftover: Publish.scheduleLeftoverShorts, stopIfAsked: G.stopIfAsked,
  };
  keep.settings.schedule = { ...keep.settings.schedule, paused: false }; // pichhla imtihan beech mein mar gaya ho to us ka Paused yahan na aaye
  const drop = async (id) => {
    if (await S.getVideo(id)) await apiCall('DELETE', `/api/videos/${id}`).catch(() => S.deleteVideo(id).catch(() => {}));
  };
  const wipe = async () => {
    for (const x of (await S.listVideos(500)).filter((v) => [RD, ...XD].includes(v.date) || XD.includes(v.date_was))) await drop(x.id);
    for (const d of XD) {
      await db.del(`run:${d}`);
      await db.del(`ideas:${d}`);
    }
  };
  await db.set('jobs', []); // pichhle imtihanon ke kaam yahan "robot masroof hai" na kehlwayein; aakhir mein wapas rakhte hain
  await db.set('queue', []);
  await wipe();
  await S.saveSettings({ schedule: { ...keep.settings.schedule, days: everyDay } });
  const settings = await S.getSettings();
  const idea = pack.ideas[0];
  const made = [];
  const plenty = async () => ({ used: 1000, limit: 100000, at: now() });
  const low = async () => ({ used: 99990, limit: 100000, reset_at: '2027-01-05T00:00:00.000Z', at: now() });
  let spoke = 0; // nakli ElevenLabs ko kitni requests gayin
  mock.tts = (...a) => (spoke++, keep.tts(...a));
  let leftovers = 0; // bache hue Shorts kitni dafa schedule karne ko kaha gaya
  Publish.scheduleLeftoverShorts = async () => (leftovers++, 0);
  const newVideo = async (date = RD) => {
    const v = await S.createVideo({ date, idea, source: 'check' });
    made.push(v.id);
    return v;
  };
  /** characters kam hone par ruki hui video: script tak bani, awaaz ka qadam inkaar par ruka */
  const stuckVideo = async (date) => {
    const was = Sys.voiceUsage;
    Sys.voiceUsage = low;
    const v = await newVideo(date);
    const why = await run.make(v.id).then(() => 'ban gayi', (e) => e.message);
    Sys.voiceUsage = was;
    const rec = await S.getVideo(v.id);
    if (!/Awaaz ke characters kam hain/.test(why) || !G.budgetStuck(rec) || rec.audio) fail(`characters kam the, phir bhi video nahi ruki / nishan nahi laga: ${why}`);
    return rec;
  };
  const snap = async (id) => {
    const v = await S.getVideo(id);
    return JSON.stringify([v.status, v.steps, v.undo || null, v.error || '']);
  };
  try {
    Sys.voiceUsage = plenty;
    const b = await run.make((await newVideo()).id); // tayar video: kai hisson mein kaam aati hai
    if (b.status !== 'ready') fail(`buniyadi video nahi bani: ${b.status}`);
    const sent = G.scriptChars(b.script.lines);
    const stepsWas = JSON.stringify(b.steps);
    const L = b.visuals.lines[0].id;
    const line0 = JSON.stringify(b.visuals.lines[0]);

    // ---- 2. awaaz ka hisaab sakht hai (ek ke badle ek); ElevenLabs ka meter der se chalta hai
    // Koi "hissa" / factor nahi: jitne characters bheje jate hain (lafz + tags) utne hi gine jate hain, aur dashboard ke
    // andaze saade rehte hain (video ~7,000, Short 850). "usage" par billed_share jaisi koi cheez ho bhi to us ka asar nahi.
    const junk = { billed_share: { share: 0.4, sent: 5000, billed: 2000, at: now(), video_id: 'x' } };
    const left = (n) => ({ used: 100000 - n, limit: 100000, at: now(), ...junk });
    const c1 = G.costInfo({ video: { length_min: 8 } }, left(7500));
    if (c1.video !== 7000 || c1.short !== 850 || c1.video_usd !== estVoiceUsd(7000) || c1.short_usd !== estVoiceUsd(850) || c1.video_estimate !== true || c1.short_estimate !== true || c1.left !== 7500 || c1.late !== 0 || c1.enough_video !== true || 'billed_share' in c1) fail(`cost: saade andaze, koi factor nahi: ${JSON.stringify(c1)}`);
    if (['BILLED_SHARE', 'SHARE_OK', 'billedShare', 'noteBilled'].some((k) => k in G) || 'saveBilledShare' in Sys) fail('meter ka "hissa" (billed share) abhi bhi code mein hai');
    const fresh = { ...b, audio: null }; // awaaz abhi bani nahi
    // guards.voiceNeed (rel/money-1215 ke merge se: adhoore record ki sirf baqi lines) bhi ek ke badle ek: bina awaaz ke poori script, koi factor nahi
    if (G.voiceNeed(fresh, settings) !== G.scriptChars(fresh.script.lines)) fail(`voiceNeed mein factor: ${G.voiceNeed(fresh, settings)} / ${G.scriptChars(fresh.script.lines)}`);
    const exact = await G.needVoiceBudget(fresh, settings, async () => left(sent), { late: 0 });
    const short1 = await G.needVoiceBudget(fresh, settings, async () => left(sent - 1), { late: 0 }).then(() => 'chal gaya', (e) => e.message);
    if (exact.need !== sent || exact.sent !== sent || exact.left !== sent || exact.raw !== sent || !short1.includes(`${num(sent)} chahiyen, ${num(sent - 1)} baqi hain. Awaaz shuru nahi hui`)) fail(`hisaab ek ke badle ek nahi: zaroorat ${exact.need} (bheje jayenge ${sent}) | ${short1}`);
    // Asli numbers: 2026-12-15 subah ki roz ki video ne 8,782 characters bheje (6,836 lafz + 59 lines ke lehje ke tags),
    // awaaz se pehle meter par 25,808 baqi the. Wahi shakal ki script: 13 lines "calm" (tag 39 + 1) aur 46 "serious" (30 + 1).
    const real = { id: 'check-real', status: 'failed', step: 'voice', steps: {}, audio: null, script: { lines: Array.from({ length: 59 }, (_, i) => ({ id: `L${i + 1}`, mood: i < 13 ? 'calm' : 'serious', text_ur: 'ا'.repeat(i < 58 ? 116 : 108) })) } };
    const realText = real.script.lines.reduce((n, l) => n + l.text_ur.length, 0);
    if (G.scriptChars(real.script.lines) !== 8782 || realText !== 6836) fail(`asli video ki shakal: ${G.scriptChars(real.script.lines)} (lafz ${realText})`);
    const morning = await G.needVoiceBudget(real, settings, async () => left(25808), { late: 0 });
    const edge = await G.needVoiceBudget(real, settings, async () => left(8782), { late: 0 });
    const under = await G.needVoiceBudget(real, settings, async () => left(8781), { late: 0 }).then(() => null, (e) => e);
    // 503 / 202 = 0.40 wala naap kabhi na lage: us se is video ko 3,513 chahiye hote aur 3,600 baqi par awaaz shuru ho kar beech mein tootti
    const notShare = await G.needVoiceBudget(real, settings, async () => left(3600), { late: 0 }).then(() => null, (e) => e);
    if (morning.need !== 8782 || morning.left !== 25808 || morning.sent !== 8782 || edge.left !== 8782 || !under || under.status !== 402 || !under.message.startsWith('Awaaz ke characters kam hain: is video ko 8,782 chahiyen, 8,781 baqi hain. Awaaz shuru nahi hui, kuch kharch nahi hua.') || under.budget?.need !== 8782 || under.budget.left !== 8781 || under.budget.late !== 0 || !notShare?.message.includes('8,782 chahiyen, 3,600 baqi hain')) fail(`asli video (8,782 bheje, 25,808 baqi): ${JSON.stringify({ need: morning.need, left: morning.left })} | ${under?.message} | ${notShare?.message}`);
    // Do log lines, dono sirf maloomat: awaaz se pehle (needVoiceBudget) aur baad (meterNote). Baad wali line meter ke do
    // number deti hai aur saaf kehti hai ke meter der se update hota hai — farq (yahan 202) kabhi nahi likhti, taake koi use
    // kharcha na parhe. Asli numbers (2026-12-14): 503 bheje, foran baad meter 202 barha, teen ghante baad ~524.
    const told = G.meterNote({ sent: 503, before: { used: 13349, limit: 40000 }, after: { used: 13551, limit: 40000 } });
    const toldNo = G.meterNote({ sent: 503, before: { used: 13349, limit: 40000 }, after: { used: 13349, limit: 40000, stale: true, error: 'x' } });
    if (told !== 'awaaz ka hisaab (awaaz ke baad): 503 characters bheje gaye — kharcha yahi hai (ek ke badle ek). Meter abhi 26,449 baqi dikhata hai (awaaz se pehle 26,651) — sirf maloomat: ElevenLabs ka meter der se update hota hai, is liye yeh farq kharcha nahi' || /202/.test(told) || toldNo !== 'awaaz ka hisaab (awaaz ke baad): 503 characters bheje gaye — kharcha yahi hai (ek ke badle ek). Meter ka taza number nahi mila') fail(`awaaz ke baad ki log line: "${told}" | "${toldNo}"`);
    // Robot: awaaz ke foran baad meter 40% hi barha dikhta hai (asli zindagi jaisa). Koi hissa napa / rakha nahi jata aur
    // agla hisaab utna hi sakht rehta hai. Record par likha jata hai kitne characters gaye aur kab (audio.sent, audio.made_at).
    let meter = 20000;
    let spokeAt = -1; // is se zyada requests ho chuki hon to meter barh jata hai (ek dafa)
    const m1 = await newVideo();
    Sys.voiceUsage = async () => {
      if (spokeAt >= 0 && spoke > spokeAt) {
        meter += Math.round(G.scriptChars((await S.getVideo(m1.id)).script.lines) * 0.4);
        spokeAt = -1;
      }
      return { used: meter, limit: 100000, reset_at: '2027-01-05T00:00:00.000Z', at: now() };
    };
    spokeAt = spoke;
    const t1 = Date.now();
    const made1 = await run.make(m1.id);
    const sent1 = G.scriptChars(made1.script.lines);
    const strict = await G.needVoiceBudget({ ...made1, audio: null }, settings, Sys.voiceUsage, { late: 0 });
    if (made1.status !== 'ready' || meter !== 20000 + Math.round(sent1 * 0.4) || (await db.get('usage'))?.billed_share || strict.need !== sent1) fail(`meter ke adhoore number se hissa nikala / rakha gaya, ya hisaab dheela hua: zaroorat ${strict.need} (bheje ${sent1}), usage ${JSON.stringify(await db.get('usage'))}`);
    if (made1.audio.sent !== sent1 || !(new Date(made1.audio.made_at).getTime() >= t1 - 1000) || b.audio.sent !== sent) fail(`record par awaaz ke bheje hue characters / waqt nahi likha: ${JSON.stringify({ sent: made1.audio.sent, made_at: made1.audio.made_at })}`);
    // pehle wali awaaz chale (Re-render): kuch nahi bheja gaya — waqt aur characters wahi rehte hain
    const kept1 = await run.make(m1.id, { from: 'render' });
    if (kept1.audio.made_at !== made1.audio.made_at || kept1.audio.sent !== sent1) fail('awaaz dobara nahi bani, phir bhi us ka waqt badal gaya (agle hisaab mein ghalat ghatai hoti)');
    Sys.voiceUsage = plenty;
    let st = await state();
    const sum1 = st.videos.find((x) => x.id === m1.id);
    if (st.cost.video !== G.videoChars(settings) || st.cost.short !== 850 || st.short_cost.chars !== 850 || st.cost.video_estimate !== true || st.cost.short_estimate !== true || st.cost.late !== 0 || 'billed_share' in st.cost || 'billed_share' in (st.usage || {})) fail(`/api/state: cost saade andaze nahi: ${JSON.stringify(st.cost)}`);
    // voice_need = jo abhi record hona hai (guards.voiceNeed): pehle wali awaaz chale to 0; script_chars poori script
    if (sum1.script_chars !== sent1 || sum1.voice_need !== 0 || sum1.voice_reuse !== true) fail(`/api/state: video ke awaaz wale number ghalat: ${JSON.stringify({ script_chars: sum1.script_chars, voice_need: sum1.voice_need, voice_reuse: sum1.voice_reuse })}`);

    // Meter der se (ghanton tak) chalta hai → kisi aur paid awaaz ke baad "baqi" zyada dikhta hai (Short ke baad roz ki
    // video). Pichhle 3 ghante mein poori hui HAR awaaz (kisi bhi record ki) ke characters "baqi" se ghat'te hain — jo
    // meter gin bhi chuka ho woh bhi: hisaab kuch hazaar zyada sakht, yahi mehfooz taraf. MOCK mein yeh band hai (meter
    // hilta hi nahi); yahan khol kar parakhte hain.
    if (G.METER_LATE.ms !== 0 || G.METER_LATE.hours !== 3 || G.lateChars([{ audio: { sent: 798, made_at: now() } }]) !== 0) fail('MOCK mein meter ki deri wala hisaab band hona chahiye (asli mein 3 ghante)');
    G.METER_LATE.ms = 3 * 3600e3;
    try {
      const T = Date.now();
      const ago = (min) => new Date(T - min * 60e3).toISOString();
      // Raat ki do Shorts (asli numbers: 805 aur 798), do ghante pehle: DONO ginti hain, list mein jahan bhi hon
      const s805 = { id: 's805', kind: 'short', audio: { sent: 805, made_at: ago(125) } };
      const s798 = { id: 's798', kind: 'short', audio: { sent: 798, made_at: ago(120) } };
      const noise = [{ id: 'n1', audio: { sent: 7 } }, { id: 'n2', audio: null }, {}, { id: 'n3', audio: { sent: 0, made_at: ago(1) } }, { id: 'n4', audio: { sent: 5000, made_at: ago(181) } }];
      const lv = G.lateVoice([s805, ...noise, s798], T);
      if (lv?.chars !== 1603 || lv.n !== 2 || lv.ids.join() !== 's805,s798' || G.lateChars([s798, s805], T) !== 1603) fail(`pichhle 3 ghante ki sab awaazein nahi gini: ${JSON.stringify(lv)}`);
      // 3 ghante ki hadd: 179 minute purani ginti hai, 181 minute purani nahi; thora aage ka waqt (ghari ka farq) ginta hai
      const at = (min, sent = 798) => ({ id: `x${min}`, audio: { sent, made_at: ago(min) } });
      if (G.lateChars([at(179)], T) !== 798 || G.lateChars([at(181), at(240, 805)], T) !== 0 || G.lateChars([at(-2)], T) !== 798 || G.lateChars([at(10), at(179, 805), at(181, 5000)], T) !== 1603 || G.lateChars([], T) !== 0 || G.lateChars(null, T) !== 0) fail('3 ghante ki hadd ghalat');
      // Asli video (8,782) do Shorts (805 + 798) ke do ghante baad: meter 10,385 dikhata hai → 8,782 gine → bas kaafi; 10,384 → inkaar
      const ok = await G.needVoiceBudget(real, settings, async () => left(10385), { late: 1603 });
      const no = await G.needVoiceBudget(real, settings, async () => left(10384), { late: 1603 }).then(() => null, (e) => e);
      if (ok.left !== 8782 || ok.raw !== 10385 || ok.late !== 1603 || !no || !no.message.startsWith('Awaaz ke characters kam hain: is video ko 8,782 chahiyen, 8,781 baqi hain (meter 10,384 dikhata hai; pichhle 3 ghante mein bani awaaz ke 1,603 characters us mein se ghata kar gine — meter der se update hota hai). Awaaz shuru nahi hui') || no.budget?.left !== 8781 || no.budget.late !== 1603) fail(`hisaab ne pichhli awaazon ke characters "baqi" se nahi ghataye: ${JSON.stringify(ok && { left: ok.left, late: ok.late })} | ${no?.message}`);
      // late na diya jaye to hisaab khud taza records se nikalta hai: is check mein abhi abhi bani har awaaz ginti hai (b aur m1 bhi)
      const recent = await S.listVideos(40);
      const lateNow = G.lateChars(recent);
      const byHand = recent.filter((v) => v.audio?.made_at && Number(v.audio.sent) > 0 && Date.now() - Date.parse(v.audio.made_at) < 3 * 3600e3).reduce((n, v) => n + Number(v.audio.sent), 0);
      const okAuto = await G.needVoiceBudget(fresh, settings, async () => left(sent + lateNow));
      const noAuto = await G.needVoiceBudget(fresh, settings, async () => left(sent + lateNow - 1)).then(() => 'chal gaya', (e) => e.message);
      if (lateNow !== byHand || !(lateNow >= sent1 + sent) || okAuto.late !== lateNow || okAuto.left !== sent || !/Awaaz ke characters kam hain/.test(noAuto)) fail(`hisaab ne taza awaazon ke characters khud nahi ghataye: late ${lateNow} (hisaab se ${byHand}, kam az kam ${sent1 + sent}), ${JSON.stringify({ late: okAuto.late, left: okAuto.left })} | ${noAuto}`);
      // roz ki video ki rok aur dashboard ka "kaafi hain?" bhi wahi ghata hua number ginte hain
      const waitRec = { id: 'check-wait', status: 'failed', step: 'voice', steps: { voice: { status: 'failed', budget: { need: sent, left: 0, at: now() } } }, script: b.script };
      const heldL = G.holdReason({ settings, videos: [waitRec], usage: left(sent + 100), late: 101 });
      const freeL = G.holdReason({ settings, videos: [waitRec], usage: left(sent + 100), late: 100 });
      const cL = G.costInfo({ video: { length_min: 8 } }, left(7500), 600);
      if (!heldL.startsWith(`Awaaz ke characters kam hain: ${num(sent - 1)} baqi hain (meter ${num(sent + 100)} dikhata hai; pichhle 3 ghante mein bani awaaz ke 101 characters`) || freeL || cL.left !== 7500 || cL.late !== 600 || cL.enough_video !== false || cL.enough_short !== true) fail(`rok / cost ne pichhli awaaz ke characters nahi ghataye: "${heldL}" | "${freeL}" | ${JSON.stringify(cL)}`);
      st = await state();
      if (st.cost.late !== lateNow || st.cost.left !== 99000) fail(`/api/state: cost.late ghalat (left meter ka apna number rehta hai): ${JSON.stringify({ left: st.cost.left, late: st.cost.late, want: lateNow })}`);
    } finally {
      G.METER_LATE.ms = 0;
    }

    // ---- 3. characters ki rok khud hatti hai, aur roz ka run pehle ruki hui video poori karta hai
    const k1 = await stuckVideo(XD[0]);
    Sys.voiceUsage = low;
    st = await state();
    if (!/^Awaaz ke characters kam hain: 10 baqi hain, aur ruki hui video ko /.test(st.today.hold)) fail(`/api/state: characters wali rok today.hold mein nahi: "${st.today.hold}"`);
    const kSum = st.videos.find((x) => x.id === k1.id);
    if (kSum?.waits_for_chars !== true || kSum.voice_need !== G.scriptChars(k1.script.lines) || kSum.voice_done !== false || st.videos.find((x) => x.id === b.id)?.waits_for_chars !== false) fail(`/api/state: characters ka intezar karti video ka nishan (waits_for_chars) ghalat: ${JSON.stringify(kSum && { waits_for_chars: kSum.waits_for_chars, voice_need: kSum.voice_need })}`);
    const listWas = await all();
    const d0 = await run.daily(XD[0]);
    if (d0.held !== true || !/^Aaj ki video nahi bani\. Awaaz ke characters kam hain: 10 baqi hain, aur ruki hui video ko /.test(d0.job_note) || (await all()) !== listWas || !G.budgetStuck(await S.getVideo(k1.id))) fail(`characters kam the: roz ke run ne nayi video banayi / ruki hui ko chhera / wajah nahi batayi: ${JSON.stringify(d0)}`);
    // characters aa gaye: rok khud hat gayi (kisi ne "Retry" nahi dabaya). Agle video-din ka roz ka run nayi video nahi
    // banata — pehle wahi ruki hui video poori karta hai; woh us din ki video ban jati hai. Queue ka topic rehta hai.
    Sys.voiceUsage = plenty;
    if ((await G.holdDaily(settings, XD[1])) || (await state()).today.hold) fail('characters aa gaye, phir bhi roz ki video ruki hui hai');
    await db.set('queue', [{ id: 'checkr', title: 'check: queue ka topic', category: '', idea: pack.ideas[1] || idea, added_at: now() }]);
    const saidK = spoke;
    const d1 = await run.daily(XD[1]);
    let rec = await S.getVideo(k1.id);
    if (d1.held || d1.job_note || rec.status !== 'ready' || rec.date !== XD[1] || rec.date_was !== XD[0] || rec.steps.voice.budget || rec.script.title_working !== k1.script.title_working || !rec.audio?.lines?.length || spoke === saidK) fail(`characters aane ke baad roz ke run ne ruki hui video poori nahi ki: ${rec.status}, din ${rec.date} (pehle ${rec.date_was}), note "${d1.job_note}"`);
    if ((await all()) !== listWas || (await S.videoForDate(XD[1]))?.id !== k1.id || (await S.videoForDate(XD[0])) || (await S.getRun(XD[1]))?.video_id !== k1.id || !(await Sys.getQueue()).some((x) => x.id === 'checkr')) fail('ruki hui video poori karte waqt ek aur video bani / woh us din ki video nahi bani / queue ka topic kharch ho gaya');
    await run.daily(XD[1]); // usi din ka doosra roz ka run: "aaj ki video pehle se hai"
    if ((await all()) !== listWas) fail('ruki hui video poori hone ke baad usi din ek aur video ban gayi');
    await db.set('queue', []);
    // usi din ki ruki hui video: tareekh nahi badalti; us din ki ek aur nakam video "replaced" (din ki jagah ruki hui video ne li)
    const k2 = await stuckVideo(XD[2]);
    const f2 = await newVideo(XD[2]);
    await S.patchVideo(f2.id, (x) => {
      Object.assign(x, { status: 'failed', error: 'render: check' });
    });
    const list2 = await all();
    await run.daily(XD[2]);
    rec = await S.getVideo(k2.id);
    if (rec.status !== 'ready' || rec.date !== XD[2] || rec.date_was || !(await S.getVideo(f2.id)).replaced || (await all()) !== list2) fail(`usi din ki ruki hui video: ${rec.status}, din ${rec.date} / ${rec.date_was}, doosri "replaced" ${(await S.getVideo(f2.id)).replaced}`);
    // baqi ka number maloom na ho (ElevenLabs chup): rok nahi lagti — tab bhi nayi video ki jagah ruki hui video hi poori hoti hai
    const k3 = await stuckVideo(XD[3]);
    Sys.voiceUsage = async () => ({ error: 'ElevenLabs chup', at: now() });
    const list3 = await all();
    await run.daily(XD[3]);
    Sys.voiceUsage = plenty;
    if ((await S.getVideo(k3.id)).status !== 'ready' || (await all()) !== list3) fail('baqi ka number na mila: roz ke run ne ruki hui video chhor kar nayi banayi');
    if (leftovers) fail(`ruke hue video-din / video wale din par bache hue Shorts schedule hue (${leftovers} dafa)`);

    // "Redo voice" / "Rewrite script" tayar video par aur characters kam: yahin inkaar (402), record ko chhue baghair —
    // pehle dashboard qadam khaali kar deta aur robot tayar video ko awaaz par "failed" chhor deta
    Sys.voiceUsage = low;
    const bWas = await snap(b.id);
    const early = new RegExp(`Awaaz ke characters kam hain: is video ko ${num(sent)} chahiyen, 10 baqi hain\\. Kaam shuru nahi hua, video waisi hi hai jaisi thi\\. Naye characters Jan 5, 2027 ko aate hain\\. Characters aane ke baad dobara dabayein\\.`);
    await must('Rewrite script (characters kam)', apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'script' }), 402, early);
    await must('research se dobara (characters kam)', apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'research' }), 402, early);
    if ((await snap(b.id)) !== bWas || (await Sys.videoBusy(b.id))) fail('inkaar ke bawajood tayar video ka record badla / kaam ban gaya');
    // Redo voice jab awaaz wahi rahegi (voice setting nahi badli): kuch nahi lagta, is liye characters kam hon to bhi chalta hai
    const same = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'voice' });
    if (!same.ok || !(await apiCall('POST', `/api/jobs/${same.job}/stop`)).restored || (await snap(b.id)) !== bWas) fail('Redo voice (wahi awaaz, kuch nahi lagta) ruk gaya / Stop ke baad video waisi nahi rahi');
    // voice setting badal gayi: ab Redo voice dobara record karega → characters kam → inkaar; dashboard ko voice_reuse false
    await S.saveSettings({ voice: { voice_id: 'check-doosri-awaaz' } });
    let sumB = await sumOf(b.id);
    if (sumB.voice_reuse !== false || sumB.script_chars !== sent) fail(`voice setting badli: ${JSON.stringify({ voice_reuse: sumB.voice_reuse, script_chars: sumB.script_chars })}`);
    await must('Redo voice (nayi awaaz, characters kam)', apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'voice' }), 402, early);
    await S.saveSettings({ voice: keep.settings.voice });
    sumB = await sumOf(b.id);
    if (sumB.voice_reuse !== true || (await snap(b.id)) !== bWas) fail('voice setting wapas: voice_reuse true nahi hua / record badla');
    // Re-render mein awaaz nahi banti: characters kam hon to bhi chalta hai
    const rr = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'render' });
    if (!rr.ok || !(await apiCall('POST', `/api/jobs/${rr.job}/stop`)).restored || (await snap(b.id)) !== bWas) fail('Re-render (awaaz nahi banti) characters kam hone par ruk gaya');
    // characters ki wajah se ruki video par "Retry": ab bhi kam → inkaar aur record wahi; characters aaye → chalta hai, script wahi
    const k4 = await stuckVideo(RD);
    Sys.voiceUsage = low;
    const k4Was = await snap(k4.id);
    await must('ruki hui video par Retry (characters ab bhi kam)', apiCall('POST', `/api/videos/${k4.id}/retry`, {}), 402, /Awaaz ke characters kam hain: is video ko \S+ chahiyen, 10 baqi hain\. Kaam shuru nahi hua/);
    if ((await snap(k4.id)) !== k4Was || !G.budgetStuck(await S.getVideo(k4.id))) fail('ruki hui video: inkaar ke bawajood record badla');
    Sys.voiceUsage = plenty;
    const go4 = await apiCall('POST', `/api/videos/${k4.id}/retry`, {});
    const done4 = await run.make(k4.id);
    await Sys.finishJob(go4.job, { ok: true });
    if (!go4.ok || done4.status !== 'ready' || done4.script.title_working !== k4.script.title_working || done4.steps.voice.budget) fail(`characters aane ke baad ruki hui video ka Retry: ${done4.status}`);

    // ---- 3b. main ka usool (dailyPlan) aur yeh rok ek saath: us din ki video awaaz ke BAAD ruki ho to roz ka run nayi
    // nahi banata — wahi video wahin se dobara chalti hai (awaaz dobara nahi banti), zyada se zyada do dafa
    const w1 = await run.make((await newVideo(XD[6])).id);
    const failAt = (step, extra = {}) =>
      S.patchVideo(w1.id, (x) => {
        Object.assign(x, { status: 'failed', step, error: `${step}: check`, stopped_at: '', ...extra });
        for (const n of run.STEPS.slice(run.STEPS.indexOf(step))) x.steps[n] = n === step ? { status: 'failed', error: 'check' } : {};
      });
    await failAt('render');
    // (a) characters kam hain aur ek AUR video un ka intezar kar rahi hai: nayi video rukti hai, lekin us din ki apni
    // video ka dobara chalna muft hai (awaaz ban chuki) — woh nahi rukta
    const kw = await stuckVideo(RD);
    Sys.voiceUsage = low;
    if ((await G.holdDaily(settings, XD[6])) || !/characters kam hain/.test(await G.holdDaily(settings, XD[5]))) fail('characters wali rok: us din ki ruki hui video ka muft dobara chalna ruk gaya (ya nayi video nahi ruki)');
    const listW = await all();
    const saidW = spoke;
    const dW = await run.daily(XD[6]);
    rec = await S.getVideo(w1.id);
    if (dW.held || rec.status !== 'ready' || rec.resumed !== 1 || spoke !== saidW || (await all()) !== listW || !G.budgetStuck(await S.getVideo(kw.id))) fail(`awaaz ke baad ruki video: roz ke run ne use wahin se dobara nahi chalaya: ${rec.status}, dobara ${rec.resumed}, awaaz ki requests ${spoke - saidW}`);
    // (b) us din ki video aap ne roki ho: robot use khud dobara nahi chalata ("rok di thi" wali rok pehle aati hai)
    await failAt('visuals', { stopped_at: now(), error: Sys.STOP_VIDEO });
    const dS = await run.daily(XD[6]);
    rec = await S.getVideo(w1.id);
    if (dS.held !== true || !/rok di thi/.test(dS.job_note) || rec.status !== 'failed' || rec.resumed !== 1 || (await all()) !== listW) fail(`aap ki roki hui video robot ne khud dobara chala di: ${rec.status}, dobara ${rec.resumed}, note "${dS.job_note}"`);
    // ...aur tab bhi jab rok ghalti se khaali aaye (holdDaily ne '' diya): dailyPlan khud roki hui video ko kabhi
    // "resume" nahi kehta ('wait'), aur kaam par wohi "rok di thi" wala jumla likha jata hai
    const holdWas = G.holdDaily;
    G.holdDaily = async () => '';
    let dS2;
    try {
      dS2 = await run.daily(XD[6]);
    } finally {
      G.holdDaily = holdWas;
    }
    rec = await S.getVideo(w1.id);
    if (dS2.held !== true || dS2.job_note !== `Aaj ki video nahi bani. ${G.HOLD_STOPPED}` || rec.status !== 'failed' || rec.resumed !== 1 || spoke !== saidW || (await all()) !== listW) fail(`rok khaali aayi to robot ne aap ki roki hui video chala di / nayi banayi: ${rec.status}, dobara ${rec.resumed}, note "${dS2.job_note}"`);
    // rok parhi hi na ja sake (database ka jhatka: holdDaily gira): rok band rehti hai — jumla "jaanch nahi ho saki"
    // (money review 2026-12-15, finding 8; pehle '' milta tha)
    G.holdDaily = async () => {
      throw new Error('check: rok nahi parhi ja saki');
    };
    try {
      dS2 = await run.daily(XD[6]);
    } finally {
      G.holdDaily = holdWas;
    }
    rec = await S.getVideo(w1.id);
    if (dS2.held !== true || dS2.job_note !== `Aaj ki video nahi bani. ${G.holdFailed(new Error('check: rok nahi parhi ja saki'))}` || rec.status !== 'failed' || rec.resumed !== 1 || spoke !== saidW || (await all()) !== listW) fail(`rok parhi na ja saki: ${rec.status}, dobara ${rec.resumed}, note "${dS2.job_note}"`);
    // (c) do dafa dobara chal kar bhi ruki rahi: robot ab khud kuch nahi karta, nayi video bhi nahi — aur yeh rok hai
    // (kaam ka note + held, aur wohi jumla jo /api/state today.hold deta hai), khamosh "done" nahi
    await failAt('render', { resumed: 2 });
    const dT = await run.daily(XD[6]);
    rec = await S.getVideo(w1.id);
    if ((await G.holdDaily(settings, XD[6])) !== G.HOLD_TRIED || dT.held !== true || dT.job_note !== `Aaj ki video nahi bani. ${G.HOLD_TRIED}` || rec.status !== 'failed' || rec.resumed !== 2 || (await all()) !== listW) fail(`do dafa dobara chal chuki video: ${rec.status}, dobara ${rec.resumed}, note "${dT.job_note}"`);
    if (G.holdReason({ settings, today: rec }) !== G.HOLD_TRIED || G.holdReason({ settings, today: { ...rec, resumed: 1 } }) || G.holdReason({ settings, today: { ...rec, stopped_at: now() } }) !== G.HOLD_STOPPED) fail('rok aur dailyPlan ek doosre se alag bol rahe hain (wait / resume / aap ka Stop)');
    // (d) "ruki hui video ko poora karna" dailyPlan ka hi ek faisla hai ('carry'), alag raasta nahi: nayi video banni ho
    // aur kisi aur din ki video characters ka intezar kar rahi ho to wahi. Us din ki apni video ka faisla pehle jaisa.
    // Aap ki roki hui video kabhi nahi chalti: us din ki ho to 'wait', kisi aur din ki intezar wali ho to 'carry' nahi.
    const P = G.dailyPlan;
    const wRec = await S.getVideo(kw.id); // characters ka intezar karti video (kisi aur din ki)
    const paid = { id: 'check-paid', status: 'failed', step: 'render', steps: { voice: { status: 'done' } } };
    const stopAt = now();
    const plans = [P(null, wRec), P({ id: 'r', status: 'ready' }, wRec), P(paid, wRec), P({ ...paid, resumed: 2 }, wRec), P({ id: 's', status: 'failed', step: 'script', steps: {} }, wRec), P({ id: 'q', status: 'queued' }, wRec), P({ ...paid, replaced: true }, wRec), P(wRec, wRec), P(null, { ...wRec, kind: 'short' }), P(null, { ...wRec, replaced: true }), P(null, { ...wRec, steps: { voice: { status: 'failed' } } }), P(null, null), P(null), P({ ...paid, stopped_at: stopAt }, wRec), P({ id: 's', status: 'failed', step: 'script', steps: {}, stopped_at: stopAt }), P({ ...wRec, stopped_at: stopAt }), P(null, { ...wRec, stopped_at: stopAt })].join(' ');
    if (plans !== 'carry skip resume wait carry carry carry resume new new new new new wait wait wait new') fail(`dailyPlan: ruki hui video wala faisla ghalat: ${plans}`);
    if (G.budgetStuck({ ...wRec, stopped_at: stopAt })) fail('aap ki roki hui video "characters ka intezar" gini gayi');
    if ((await G.budgetWaiting())?.id !== kw.id || (await G.budgetWaiting(wRec)) !== null) fail('budgetWaiting: kisi aur din ki ruki hui video nahi mili / us din ki apni video gin li');
    Sys.voiceUsage = plenty;
    await drop(kw.id);

    // ---- 3c. rok parhi hi na ja sake (money review 2026-12-15, finding 8): rok BAND rehti hai — nayi video nahi, koi
    // awaaz nahi; kaam "held" aur wajah. Pehle catch '' deta tha: har rok (Paused, Stop, characters) chupke se hat jati
    // aur paid video ban jati. Wohi jumla "Create today's video" ka 409 aur /api/state today.hold bhi dete hain.
    {
      const holdWas2 = G.holdDaily;
      const waitWas = G.budgetWaiting;
      const reasonWas = G.holdReason;
      const listF = await all();
      const saidF = spoke;
      const boom = (m) => async () => {
        throw new Error(m);
      };
      let dF;
      let dB;
      let stF;
      try {
        G.holdDaily = boom('check: database chup');
        dF = await run.daily(XD[7]);
        G.holdDaily = holdWas2;
        // rok theek parhi gayi lekin ruki hui video ki fehrist na aayi: 'new' nahi (intezar wali video chhor kar naye paise)
        G.budgetWaiting = boom('check: fehrist nahi aayi');
        dB = await run.daily(XD[7]);
        G.budgetWaiting = waitWas;
        G.holdDaily = boom('check: database chup');
        await must("Create today's video (rok parhi na ja saki)", apiCall('POST', '/api/run', { action: 'daily' }), 409, /Roz ki video ki jaanch \(Paused, Stop, characters\) nahi ho saki \(check: database chup\), is liye roz ki video abhi nahi banti/);
        G.holdDaily = holdWas2;
        G.holdReason = () => {
          throw new Error('check: rok ka hisaab gira');
        };
        stF = await state();
      } finally {
        G.holdDaily = holdWas2;
        G.budgetWaiting = waitWas;
        G.holdReason = reasonWas;
      }
      if (dF.held !== true || dF.job_note !== `Aaj ki video nahi bani. ${G.holdFailed(new Error('check: database chup'))}`) fail(`rok parhi na ja saki: roz ka run ruka nahi / wajah nahi batayi: ${JSON.stringify(dF)}`);
      if (dB.held !== true || dB.job_note !== `Aaj ki video nahi bani. ${G.holdFailed(new Error('check: fehrist nahi aayi'))}`) fail(`ruki hui video ki fehrist na aayi: roz ka run ruka nahi: ${JSON.stringify(dB)}`);
      if (spoke !== saidF || (await all()) !== listF || (await S.videoForDate(XD[7]))) fail(`rok parhi na ja saki, phir bhi nayi video bani / awaaz bani (${spoke - saidF} requests)`);
      if (stF.today.hold !== G.holdFailed(new Error('check: rok ka hisaab gira'))) fail(`/api/state: rok ka hisaab gira to today.hold "${stF.today.hold}"`);
      if (!/^Roz ki video ki jaanch \(Paused, Stop, characters\) nahi ho saki \(a b\), is liye roz ki video abhi nahi banti — din ka agla run dobara dekhega \(ya thori dair baad "Create today's video" dabayein\)\.$/.test(G.holdFailed(new Error(' a\n b ')))) fail(`holdFailed ka jumla: ${G.holdFailed(new Error(' a\n b '))}`);
    }

    // ---- 3d. adhoori awaaz wali videos (money review 2026-12-15, finding 9): ElevenLabs ka apna "credits khatam" (402)
    // bhi characters ki rok hai, aur jis video ki awaaz beech mein ruki (bani hui lines rakhi hain) use roz ka run nayi
    // video ki jagah poora karta hai — sirf baqi lines ke characters. Pehle dono chhor di jati thin: agle video-din nayi
    // video poore paison par banti aur paid lines "Retry" ka intezar karti rehtin.
    {
      const ttsWas = mock.tts;
      const breakAfter = (n, err) => {
        let calls = 0;
        mock.tts = (...a) => {
          if (++calls > n) throw err();
          return ttsWas(...a); // (ttsWas khud "spoke" ginta hai)
        };
      };
      const { UserError } = require('../worker/lib/core');
      // (a) 2 lines ke baad ElevenLabs: "credits khatam" (402)
      const qv = await newVideo(RD);
      breakAfter(2, () => new UserError('ElevenLabs ke credits khatam (quota_exceeded). Plan upgrade karein.', 402));
      let whyQ;
      try {
        whyQ = await run.make(qv.id).then(() => 'ban gayi', (e) => e.message);
      } finally {
        mock.tts = ttsWas;
      }
      const qWas = await S.getVideo(qv.id);
      const needQ = G.scriptChars(qWas.script.lines.slice(2));
      const bq = qWas.steps.voice.budget;
      if (!/credits khatam/.test(whyQ) || qWas.audio?.partial !== true || qWas.audio.lines.length !== 2 || bq?.by !== 'elevenlabs' || bq.need !== needQ || bq.over !== false || !G.budgetStuck(qWas)) fail(`ElevenLabs ka 402: video characters ka intezar karti nahi gini gayi: ${whyQ}, ${JSON.stringify({ budget: bq, lines: qWas.audio?.lines?.length, partial: qWas.audio?.partial })}`);
      const sumQ = await sumOf(qv.id);
      if (sumQ.waits_for_chars !== true || sumQ.voice_need !== needQ) fail(`/api/state: ElevenLabs ke 402 wali video: ${JSON.stringify({ waits_for_chars: sumQ.waits_for_chars, voice_need: sumQ.voice_need, want: needQ })}`);
      // characters ab bhi kam: roz ka run nayi video nahi banata (rok: baqi lines ki zaroorat ke saath)
      Sys.voiceUsage = low;
      const listQ = await all();
      const dQ = await run.daily(XD[7]);
      if (dQ.held !== true || !dQ.job_note.includes(`10 baqi hain, aur ruki hui video ko ${num(needQ)} chahiyen`) || (await all()) !== listQ) fail(`402 wali video aur kam characters: roz ke run ne nayi video banayi / wajah ghalat: ${JSON.stringify(dQ)}`);
      // characters aa gaye: wahi video poori hoti hai, sirf baqi lines record hoti hain
      Sys.voiceUsage = plenty;
      const saidQ = spoke;
      const dQ2 = await run.daily(XD[7]);
      const rq = await S.getVideo(qv.id);
      if (dQ2.held || rq.status !== 'ready' || rq.date !== XD[7] || rq.date_was !== RD || spoke - saidQ !== qWas.script.lines.length - 2 || rq.audio.partial || (await all()) !== listQ) fail(`402 wali video characters aane par: ${rq.status}, din ${rq.date}, ${spoke - saidQ} requests (chahiye ${qWas.script.lines.length - 2})`);
      // (b) awaaz kisi aur wajah se beech mein ruki (3 lines ke baad ElevenLabs 500): characters ki rok nahi, lekin agle
      // video-din roz ka run nayi video ki jagah isi ko poora karta hai, sirf baqi lines; yeh ek "dobara" ginta hai
      const pv = await newVideo(RD);
      breakAfter(3, () => new Error('check: ElevenLabs 500'));
      let whyP;
      try {
        whyP = await run.make(pv.id).then(() => 'ban gayi', (e) => e.message);
      } finally {
        mock.tts = ttsWas;
      }
      const pWas = await S.getVideo(pv.id);
      if (!/ElevenLabs 500/.test(whyP) || pWas.audio?.partial !== true || pWas.audio.lines.length !== 3 || pWas.steps.voice.budget || G.budgetStuck(pWas) || !G.partialStuck(pWas) || (await sumOf(pv.id)).waits_for_chars !== false) fail(`adhoori awaaz wali video: ${whyP}, ${JSON.stringify({ lines: pWas.audio?.lines?.length, budget: pWas.steps.voice.budget, stuck: G.partialStuck(pWas) })}`);
      const listP = await all();
      const saidP = spoke;
      const dP8 = await run.daily(XD[8]);
      const rp = await S.getVideo(pv.id);
      if (dP8.held || rp.status !== 'ready' || rp.date !== XD[8] || rp.date_was !== RD || rp.resumed !== 1 || spoke - saidP !== pWas.script.lines.length - 3 || (await all()) !== listP) fail(`adhoori awaaz wali video: roz ke run ne use poora nahi kiya (nayi video / poori awaaz): ${rp.status}, din ${rp.date}, dobara ${rp.resumed}, ${spoke - saidP} requests (chahiye ${pWas.script.lines.length - 3})`);
      // had: do dafa ke baad, aap ki roki hui, Short, ya koi line storage mein nahi — inhein roz ka run nahi uthata
      const P = G.dailyPlan;
      const noFiles = { ...pWas, audio: { ...pWas.audio, lines: pWas.audio.lines.map((a) => ({ ...a, url: '' })) } };
      const pp = [P(null, pWas), P(null, { ...pWas, resumed: 1 }), P(null, { ...pWas, resumed: 2 }), P(null, { ...pWas, stopped_at: now() }), P(null, { ...pWas, kind: 'short' }), P(null, noFiles), P(null, { ...pWas, replaced: true }), P(pWas, pWas)].join(' ');
      if (pp !== 'carry carry new new new new new resume') fail(`dailyPlan, adhoori awaaz wali video: ${pp}`);
      // (c) poore plan (usage.limit) se bhi zyada chahiyen: characters kabhi kaafi nahi honge — rok nahi aur intezar nahi
      // (warna har video-din ruka rehta). Apni jaanch ka inkaar aur ElevenLabs ka 402 dono "over" likhte hain.
      const tiny = async () => ({ used: 0, limit: needQ - 1, at: now() });
      const overE = await G.needVoiceBudget(qWas, settings, tiny).then(() => null, (e) => e);
      const okE = await G.needVoiceBudget(qWas, settings, low).then(() => null, (e) => e);
      if (overE?.budget?.over !== true || okE?.budget?.over !== false || (await G.quotaBudget(qWas, settings, tiny)).over !== true) fail(`"over" ka nishan: ${JSON.stringify({ over: overE?.budget, ok: okE?.budget })}`);
      const overRec = { ...qWas, steps: { ...qWas.steps, voice: { ...qWas.steps.voice, budget: { ...bq, over: true } } } };
      if (G.budgetStuck(overRec) || G.partialStuck(overRec) || P(null, overRec) !== 'new') fail('poore plan se zyada wali video phir bhi intezar mein gini gayi');
      const lowNowQ = { used: 99990, limit: 100000, at: now() };
      if (G.holdReason({ settings, videos: [qWas], usage: { used: 0, limit: needQ - 1, at: now() } }) || !/characters kam hain/.test(G.holdReason({ settings, videos: [qWas], usage: lowNowQ }))) fail('poore plan se zyada chahiyen: roz ki video har video-din ruki rehti (ya aam kam characters par rok nahi lagi)');
    }

    // ---- 3e. doosri jaanch 2026-12-15, F6: din ki do nakaam videos — nayi "replaced" (carry ne kisi aur din ki ruki video
    // is din ki banayi) aur purani wohi ruki video, awaaz ke baad phir ruki. videoForDate pehle nayi (replaced) deta tha,
    // dailyPlan use dekh kar 'new' kehta — nayi video, nayi poori awaaz. Ab replaced ke baghair wali: 'resume' (muft).
    {
      const B = await newVideo(XD[9]);
      await S.patchVideo(B.id, (x) => {
        Object.assign(x, { status: 'failed', step: 'render', date_was: RD, resumed: 1, audio: { lines: [{ id: 'L1', url: '/files/check/L1.mp3', text: 'x' }], voice_id: 'v1' } });
        x.steps.voice = { status: 'done' };
        x.steps.render = { status: 'failed', error: 'check: render toota' };
      });
      const A = await newVideo(XD[9]);
      await S.patchVideo(A.id, (x) => {
        Object.assign(x, { status: 'failed', step: 'script', replaced: true });
      });
      const order = (await S.listVideos(60)).map((v) => v.id);
      if (!(order.indexOf(A.id) >= 0 && order.indexOf(A.id) < order.indexOf(B.id))) fail(`jaanch ki tayyari: nayi video fehrist mein pehle nahi (${order.indexOf(A.id)} / ${order.indexOf(B.id)})`);
      const forDay = await S.videoForDate(XD[9]);
      if (forDay?.id !== B.id || G.dailyPlan(forDay) !== 'resume') fail(`din ki "replaced" video ne ruki hui video chhupa di: videoForDate ${forDay?.id === A.id ? 'replaced wali' : forDay?.id || 'koi nahi'}, roz ka run "${G.dailyPlan(forDay)}" (chahiye resume)`);
      await drop(A.id);
      await drop(B.id);
    }

    // ---- 4. hukm robot tak pahuncha hi nahi: "queued" video pehle wali haalat mein wapas, roz ke run se pehle
    await S.patchVideo(b.id, (x) => {
      x.date = XD[4]; // b ab us din ki tayar video hai
    });
    const q1 = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'seo' });
    await run.closeDeadRuns({ token: '' });
    if ((await S.getVideo(b.id)).status !== 'queued') fail('qataar mein lage taze kaam ki video bhi wapas kar di gayi');
    await Sys.patchJob(q1.job, { queued_at: new Date(Date.now() - 21 * 60e3).toISOString() }); // kaam atak gaya: robot kabhi nahi jaaga
    await run.closeDeadRuns({ token: '' });
    rec = await S.getVideo(b.id);
    if (rec.status !== 'ready' || rec.undo || JSON.stringify(rec.steps) !== stepsWas) fail(`atke hue kaam ki video pehle wali haalat mein wapas nahi gayi: ${rec.status}`);
    const list4 = await all();
    const d4 = await run.daily(XD[4]); // (asli robot mein safai roz ke run se pehle chalti hai: run.js main)
    rec = await S.getVideo(b.id);
    if (rec.replaced || rec.status !== 'ready' || d4.held || (await all()) !== list4) fail('roz ke run ne us din ki tayar video ko "replaced" kar ke nayi banayi (awaaz ke paise dobara)');
    await Sys.finishJob(q1.job, { ok: false, error: 'check' });
    // robot jaaga (started.js: kaam "running" + run ka link) lekin run install mein mar gayi: safai kaam band karti hai aur video wapas
    const q2 = await apiCall('POST', `/api/videos/${b.id}/reshoot`, { line: L });
    await Sys.patchJob(q2.job, { status: 'running', started_at: now(), run_url: RUN(811), note: 'Setting up the robot (1–2 minute)' });
    await run.closeDeadRuns({ token: 't', me: RUN(999), runState: async () => ({ status: 'completed', conclusion: 'failure' }) });
    rec = await S.getVideo(b.id);
    let job = await jobOf(q2.job);
    if (job.status !== 'failed' || !/^Run beech mein ruk gaya \(failure\)/.test(job.error) || rec.status !== 'ready' || rec.undo || JSON.stringify(rec.steps) !== stepsWas) fail(`install mein mari run: kaam ${job.status} "${job.error}", video ${rec.status}`);
    // robot chala lekin video ko chhue baghair gir gaya (yahan: awaaz ke baghair Re-render ka inkaar): usi run ke aakhir mein video wapas
    const q3 = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'render' });
    await S.patchVideo(b.id, (x) => {
      x.steps.voice.status = 'failed';
    });
    let r = robot('--action', 'make', '--video', b.id, '--from', 'render', '--job', q3.job);
    rec = await S.getVideo(b.id);
    job = await jobOf(q3.job);
    if (r.status !== 1 || job.status !== 'failed' || job.error !== G.NO_VOICE_YET || rec.status !== 'ready' || rec.undo || JSON.stringify(rec.steps) !== stepsWas) fail(`robot video ko chhue baghair gira: kaam ${job.status} "${job.error}", video ${rec.status}, ${said(r)}`);

    // ---- 5. "Stop" ka nishan robot ki apni likhai se nahi mitta
    const p1 = await newVideo();
    await S.patchVideo(p1.id, (x) => {
      Object.assign(x, { status: 'running', step: 'voice', research: b.research, script: b.script });
      x.steps = { research: { status: 'done' }, script: { status: 'done' }, voice: { status: 'done' } };
    });
    await run.setStep(p1.id, 'visuals', { status: 'running', at: now(), error: '', note: '' });
    rec = await S.getVideo(p1.id);
    if (rec.status !== 'running' || rec.step !== 'visuals' || rec.steps.visuals.status !== 'running') fail('robot ki aam likhai (qadam "running") nahi chali');
    await G.markVideoStopped(p1.id); // dashboard ka "Stop": GitHub ne run rok di, video par nishan lag gaya
    await run.setStep(p1.id, 'visuals', { note: '3/9 lines' }); // robot ki likhai, run ke marne se pehle ke chand second mein
    await run.setStep(p1.id, 'render', { status: 'running', at: now(), error: '', note: '' });
    rec = await S.getVideo(p1.id);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.step !== 'visuals' || rec.steps.render?.status || rec.steps.visuals.status !== 'failed') fail(`robot ki likhai ne "Stop" ka nishan mita diya: ${rec.status} / ${rec.error} / qadam ${rec.step}`);
    // make(): nishan theek us lamhe laga jab robot agla qadam shuru kar raha tha (us ki jaanch ke baad) → qadam shuru hi nahi hota
    const p0 = await newVideo();
    await S.patchVideo(p0.id, (x) => {
      Object.assign(x, { research: b.research, script: b.script });
      x.steps = { research: { status: 'done' }, script: { status: 'done' } };
    });
    let checks = 0;
    G.stopIfAsked = async (jobId, videoId) => {
      if (++checks === 2) await G.markVideoStopped(videoId); // pehli jaanch make() ke shuru mein; doosri awaaz se pehle: "abhi nahi roka" — aur foran baad nishan
    };
    const saidP = spoke;
    const h0 = await run.make(p0.id).then(() => 'ban gayi', (e) => e.message);
    G.stopIfAsked = keep.stopIfAsked;
    rec = await S.getVideo(p0.id);
    if (h0 !== Sys.STOP_JOB || checks !== 2 || spoke !== saidP || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.steps.voice?.status || rec.audio) fail(`nishan lagne ke baad bhi robot ne qadam (awaaz) shuru kiya: ${h0}, requests ${spoke - saidP}, video ${rec.status}`);
    // Nishan video se mit chuka ho (robot ki likhai ne mita diya) aur kaam pehle hi "failed / rok diya" likha ja chuka ho:
    // safai us run ke KISI bhi kaam ke nishan se wajah wapas likhti hai (pehle sirf chalte kaam dekhe jate the → "Run beech mein ruk gaya")
    const p2 = await newVideo();
    await S.patchVideo(p2.id, (x) => {
      Object.assign(x, { status: 'running', step: 'visuals', run_url: RUN(822) });
      x.steps = { research: { status: 'done' }, visuals: { status: 'running' } };
    });
    const pj = await Sys.startJob({ action: 'make', run_url: RUN(822), video_id: p2.id });
    await Sys.askStop(pj);
    await Sys.markStopped(pj);
    const p3 = await newVideo(); // saath wali run jo kisi ne nahi roki: us ki wajah "Run beech mein ruk gaya" hi rahe
    await S.patchVideo(p3.id, (x) => {
      Object.assign(x, { status: 'running', step: 'script', run_url: RUN(823) });
      x.steps = { script: { status: 'running' } };
    });
    const pk = await Sys.startJob({ action: 'make', run_url: RUN(823), video_id: p3.id });
    await run.closeDeadRuns({ token: 't', me: RUN(999), runState: async () => ({ status: 'completed', conclusion: 'cancelled' }) });
    rec = await S.getVideo(p2.id);
    const rec3 = await S.getVideo(p3.id);
    if (rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at || rec.steps.visuals.error !== Sys.STOP_VIDEO || (await jobOf(pj)).error !== Sys.STOP_JOB) fail(`roki hui run ki safai ne wajah badal di (nishan sirf kaam par tha): "${rec.error}"`);
    if (rec3.status !== 'failed' || !/^Run beech mein ruk gaya \(cancelled\)/.test(rec3.error) || rec3.stopped_at || !/^Run beech mein ruk gaya/.test((await jobOf(pk)).error)) fail(`jo run kisi ne nahi roki us par "rok diya" likha gaya: "${rec3.error}"`);

    // ---- 6. "Stop" robot ke video ko haath lagane se pehle: tayar video waisi hi rehti hai (pehle make() use "running" kar ke pehle wali haalat mita deta tha)
    const o1 = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'seo' });
    Sys.jobStopped = async () => true;
    const h1 = await run.make(b.id, { from: 'seo' }).then(() => 'chal gaya', (e) => e.message);
    rec = await S.getVideo(b.id);
    if (h1 !== Sys.STOP_JOB || rec.status !== 'ready' || rec.undo || rec.stopped_at || JSON.stringify(rec.steps) !== stepsWas) fail(`make() "Stop" ke baad bhi video ko chher gaya: ${h1}, video ${rec.status}`);
    await Sys.finishJob(o1.job, { ok: false, error: h1 });
    await S.patchVideo(b.id, (x) => {
      // laptop par nakli clips ka link khaali hota hai, is liye line ko ek link: woh hatna nahi chahiye
      Object.assign(x.visuals.lines[0], { url: '/files/check-keep.jpg', kind: 'image', shots: [{ kind: 'image', url: '/files/check-keep.jpg' }] });
    });
    const o2 = await apiCall('POST', `/api/videos/${b.id}/reshoot`, { line: L });
    const h2 = await run.reshoot(b.id, L).then(() => 'chal gaya', (e) => e.message);
    Sys.jobStopped = keep.jobStopped;
    rec = await S.getVideo(b.id);
    if (h2 !== Sys.STOP_JOB || rec.status !== 'ready' || rec.undo || rec.visuals.lines[0].url !== '/files/check-keep.jpg' || (rec.visuals.lines[0].rejected || []).includes('/files/check-keep.jpg') || JSON.stringify(rec.steps) !== stepsWas) fail(`reshoot() "Stop" ke baad bhi clip hata gaya: ${h2}, video ${rec.status}, clip "${rec.visuals.lines[0].url}"`);
    await Sys.finishJob(o2.job, { ok: false, error: h2 });
    await S.patchVideo(b.id, (x) => {
      x.visuals.lines[0] = JSON.parse(line0);
    });

    // ---- 7. mari hui run kisi ko nahi rokti (pehle 170 minute tak rokti thi)
    let asked7 = 0;
    let answer7 = async () => ({ ended: false });
    GH.runEnded = async (...a) => (asked7++, answer7(...a));
    const d7 = await newVideo();
    await S.patchVideo(d7.id, (x) => {
      Object.assign(x, { status: 'running', step: 'script', run_url: RUN(831) });
      x.steps = { research: { status: 'done' }, script: { status: 'running' } };
    });
    const j7 = await Sys.startJob({ action: 'make', run_url: RUN(831), video_id: d7.id });
    const wantNew = () => apiCall('POST', '/api/run', { action: 'make', topic: 'check: mari hui run' });
    await must('chalti run: Create now', wantNew(), 409, /abhi ek video bana raha hai/);
    await must('chalti run: Delete', apiCall('DELETE', `/api/videos/${d7.id}`), 409, /abhi is video par kaam/);
    if (asked7 !== 2) fail(`GitHub se ${asked7} dafa poochha gaya (har inkaar se pehle ek dafa hona tha)`);
    answer7 = async () => {
      throw new Error('GitHub chup');
    };
    await must('GitHub ne jawab nahi diya: Create now', wantNew(), 409, /abhi ek video bana raha hai/);
    if ((await jobOf(j7)).status !== 'running' || (await S.getVideo(d7.id)).status !== 'running') fail('GitHub ke jawab ke baghair kaam / video band kar diye gaye');
    answer7 = async () => ({ ended: true, conclusion: 'cancelled' });
    const free7 = await wantNew().catch((e) => ({ ok: false, error: e.message }));
    job = await jobOf(j7);
    rec = await S.getVideo(d7.id);
    if (!free7.ok || job.status !== 'failed' || !/^Run beech mein ruk gaya \(cancelled\)/.test(job.error) || rec.status !== 'failed' || !/^Run beech mein ruk gaya/.test(rec.error) || rec.steps.script.status !== 'failed') fail(`mari hui run ne "Create now" roka / us ka kaam band nahi hua: kaam ${job.status} "${job.error}", video ${rec.status} ${free7.error || ''}`);
    await Sys.finishJob(free7.job, { ok: true });
    const d8 = await newVideo();
    await S.patchVideo(d8.id, (x) => {
      Object.assign(x, { status: 'running', run_url: RUN(832) });
    });
    const j8 = await Sys.startJob({ action: 'make', run_url: RUN(832), video_id: d8.id });
    await apiCall('DELETE', `/api/videos/${d8.id}`);
    if ((await S.getVideo(d8.id)) || (await jobOf(j8)).status !== 'failed') fail('mari hui run wali video Delete nahi hui / us ka kaam band nahi hua');
    // qataar wala kaam (run ka number nahi): GitHub se poochha hi nahi jata, inkaar hota hai
    const before7 = asked7;
    const jq = await Sys.addJob({ action: 'make', detail: 'check: qataar mein' });
    await must('qataar wala kaam: Create now', wantNew(), 409, /abhi ek video bana raha hai/);
    if (asked7 !== before7) fail('qataar wale kaam (run ka number nahi) ke liye bhi GitHub se poochha gaya');
    await Sys.finishJob(jq.id, { ok: true });
    // jis video ka hukm aisi run tak hi pahuncha jo set up mein mar gayi: naya "Retry" chalta hai — purana kaam band, video pehle wali haalat se
    const o7 = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'seo' });
    await Sys.patchJob(o7.job, { status: 'running', started_at: now(), run_url: RUN(833) });
    const again7 = await apiCall('POST', `/api/videos/${b.id}/retry`, { from: 'render' });
    rec = await S.getVideo(b.id);
    if (!again7.ok || (await jobOf(o7.job)).status !== 'failed' || rec.status !== 'queued' || rec.undo?.status !== 'ready' || JSON.stringify(rec.undo.steps) !== stepsWas) fail(`mari hui run ke baad Retry: purana kaam ${(await jobOf(o7.job)).status}, video ${rec.status}, pehle wali haalat ${rec.undo?.status}`);
    if (!(await apiCall('POST', `/api/jobs/${again7.job}/stop`)).restored || JSON.stringify((await S.getVideo(b.id)).steps) !== stepsWas) fail('mari hui run ke baad wale Retry ko rokne par video waisi nahi rahi');
    // "Yeh kaam pehle se chal raha hai" bhi: mari hui run ka kaam nahi rokta, chalti run ka rokta hai
    const jt = await Sys.startJob({ action: 'topics', run_url: RUN(834) });
    const t7 = await apiCall('POST', '/api/run', { action: 'topics' });
    if (!t7.ok || (await jobOf(jt)).status !== 'failed') fail('mari hui run ka kaam "Yeh kaam pehle se chal raha hai" keh kar rokta raha');
    await Sys.finishJob(t7.job, { ok: true });
    answer7 = async () => ({ ended: false });
    const jt2 = await Sys.startJob({ action: 'topics', run_url: RUN(835) });
    await must('chalta hua wohi kaam', apiCall('POST', '/api/run', { action: 'topics' }), 409, /pehle se chal raha hai/);
    await Sys.finishJob(jt2, { ok: true });
    // Awaaz ke dauran "Stop": run zinda ho to intezar (awaaz mehfooz hogi); run khud hi mar chuki ho to intezar nahi —
    // kaam aur video par abhi likha jata hai ("Stopping…" ghanton nahi rehta), aur GitHub ko rokne ko kaha hi nahi jata
    const dv = await newVideo();
    await S.patchVideo(dv.id, (x) => {
      Object.assign(x, { status: 'running', step: 'voice', run_url: RUN(836), research: b.research, script: b.script });
      x.steps = { research: { status: 'done' }, script: { status: 'done' }, voice: { status: 'running' } };
    });
    const jv = await Sys.startJob({ action: 'make', run_url: RUN(836), video_id: dv.id });
    let cancels7 = 0;
    GH.cancel = async () => (cancels7++, { ok: true });
    const alive = await apiCall('POST', `/api/jobs/${jv}/stop`);
    if (!alive.stopping || alive.cancelled || (await jobOf(jv)).status !== 'running' || (await S.getVideo(dv.id)).status !== 'running') fail(`awaaz ke dauran Stop (run zinda): ${JSON.stringify(alive)}`);
    answer7 = async () => ({ ended: true, conclusion: 'failure' });
    const gone = await apiCall('POST', `/api/jobs/${jv}/stop`);
    GH.cancel = keep.cancel;
    rec = await S.getVideo(dv.id);
    job = await jobOf(jv);
    if (gone.stopping || gone.cancelled || gone.voice_lost || cancels7 || !/pehle hi kaam nahi kar raha tha/.test(gone.note) || job.status !== 'failed' || job.error !== Sys.STOP_JOB || rec.status !== 'failed' || rec.error !== Sys.STOP_VIDEO || !rec.stopped_at) fail(`awaaz ke dauran Stop (run mar chuki): ${JSON.stringify(gone)}, kaam ${job.status}, video ${rec.status}, GitHub ko ${cancels7} dafa rokne ko kaha`);
    GH.runEnded = keep.runEnded;
    // github.runEnded: sirf saaf "completed" par "khatam"; har doosra jawab / ghalti = pata nahi (inkaar hi hota hai). Ek request, 6 second.
    const gets = [];
    const get = (status, body) => async (url, opts, what, tries) => (gets.push([url, opts.timeout, tries]), { ok: status < 400, status, json: async () => body });
    const ends = [
      await GH.runEnded('77', { get: get(200, { status: 'completed', conclusion: 'cancelled' }) }),
      await GH.runEnded('77', { get: get(200, { status: 'in_progress', conclusion: null }) }),
      await GH.runEnded('77', { get: get(404, {}) }),
      await GH.runEnded('77', { get: async () => { throw new Error('timeout'); } }),
      await GH.runEnded('abc', { get: get(200, { status: 'completed' }) }),
      await GH.runEnded('77'), // MOCK mein asli request kabhi nahi jati
    ];
    if (JSON.stringify(ends.map((e) => e.ended)) !== '[true,false,false,false,false,false]' || ends[0].conclusion !== 'cancelled' || gets.length !== 3 || !/\/actions\/runs\/77$/.test(gets[0][0]) || gets[0][1] !== 6000 || gets[0][2] !== 1) fail(`github.runEnded: ${JSON.stringify(ends)} | ${JSON.stringify(gets)}`);

    // ---- 9. today.hold: chalte kaam wali do wajahein bhi (pehle /api/state yeh do kabhi nahi dikhata tha)
    await db.set('jobs', []);
    st = await state();
    if (st.today.hold) fail(`today.hold yahan khaali honi thi: "${st.today.hold}"`);
    const s9 = await Sys.addJob({ action: 'make', detail: 'check: nayi video shuru ho rahi hai' });
    if ((await state()).today.hold !== G.HOLD_STARTING) fail(`today.hold: "nayi video shuru ho rahi hai" nahi dikha: "${(await state()).today.hold}"`);
    await Sys.finishJob(s9.id, { ok: true });
    if (st.today.video) {
      const b9 = await Sys.addJob({ action: 'reshoot', video_id: st.today.video.id });
      if ((await state()).today.hold !== G.TODAY_BUSY) fail(`today.hold: "is din ki video par kaam chal raha hai" nahi dikha: "${(await state()).today.hold}"`);
      await Sys.finishJob(b9.id, { ok: true });
    }

    // ---- 10. kaam par video ka id pehle lamhe se
    const a10 = await Sys.startJob({ action: 'make', video_id: 'check-video-a' });
    const dash = await Sys.addJob({ action: 'make', video_id: 'check-video-dash' });
    await Sys.startJob({ id: dash.id, action: 'make', video_id: 'check-video-robot' });
    const bare = await Sys.addJob({ action: 'make' });
    await Sys.startJob({ id: bare.id, action: 'make', video_id: 'check-video-robot' });
    if ((await jobOf(a10)).video_id !== 'check-video-a' || (await jobOf(dash.id)).video_id !== 'check-video-dash' || (await jobOf(dash.id)).status !== 'running' || (await jobOf(bare.id)).video_id !== 'check-video-robot') fail('robot ke kaam par video ka id shuru se nahi likha gaya (ya dashboard ka id badal gaya)');
    // aisa kaam "ek nayi video shuru ho rahi hai" nahi ginta: roz ka run us din ki video nahi chhorta
    if (G.holdReason({ settings, jobs: [await jobOf(a10)] }) || G.holdReason({ settings, jobs: [{ ...(await jobOf(a10)), video_id: '' }] }) !== G.HOLD_STARTING) fail('video ke id wala kaam "nayi video shuru ho rahi hai" gin liya gaya');
    for (const id of [a10, dash.id, bare.id]) await Sys.finishJob(id, { ok: true });
    r = robot('--action', 'make', '--video', 'check-nahi-hai'); // haath se chalaya hua "make --video <id>" (dashboard ka kaam nahi)
    const hand = (await Sys.listJobs()).find((x) => x.action === 'make' && x.by === 'manual' && /check-nahi-hai nahi mili/.test(x.error || ''));
    if (r.status !== 1 || hand?.video_id !== 'check-nahi-hai') fail(`haath se chalaye hue kaam par video ka id nahi: ${JSON.stringify(hand)}, ${said(r)}`);

    // ---- 13. bache hue Shorts: sirf un dinon mein jo video ke din nahi (main jaisa); ruke hue video-din par nahi
    await S.saveSettings({ schedule: { paused: true } });
    const dP = await run.daily(XD[5]);
    await S.saveSettings({ schedule: { paused: false, days: everyDay.filter((d) => d !== weekdayOf(XD[5])) } });
    if (dP.held !== true || leftovers) fail(`Paused video-din par bache hue Shorts schedule hue (${leftovers} dafa)`);
    const dN = await run.daily(XD[5]); // ab yeh din video ka din nahi
    await S.saveSettings({ schedule: { days: everyDay } });
    if (leftovers !== 1 || dN.held || dN.job_note || (await S.videoForDate(XD[5]))) fail(`jo din video ka nahi us din bache hue Shorts schedule nahi hue (${leftovers} dafa) / video ban gayi`);

    // ---- "Shorts to upload": poori list (pehle 6 par kat jati thi: akeli Shorts upar hon to video ke Shorts chupke se nikal jate)
    const longs = [];
    for (let i = 0; i < 4; i++) {
      const v = await newVideo();
      longs.push(v.id);
      await S.patchVideo(v.id, (x) => {
        Object.assign(x, { status: 'approved', render: { shorts: [0, 1].map((n) => ({ url: `/files/check-pending-${i}-${n}.mp4`, title_roman: `Short ${i}-${n}`, hook: 'h', duration: 30 })) }, youtube: { mode: 'manual', shorts: [{ mode: 'manual' }, { mode: 'manual' }] } });
      });
    }
    const pend = (await state()).shorts_pending;
    const firstLong = pend.findIndex((x) => !x.standalone);
    if (pend.filter((x) => longs.includes(x.video_id)).length !== 8 || pend.slice(firstLong).some((x) => x.standalone)) fail(`"Shorts to upload" poori nahi / tarteeb ghalat: ${pend.length} (is imtihan ke ${pend.filter((x) => longs.includes(x.video_id)).length}/8)`);

    console.log(`review: awaaz ka hisaab ek ke badle ek (asli video: 8,782 chahiye, 25,808 baqi = kaafi; 8,781 = inkaar; meter ki deri: pichhle 3 ghante ki har awaaz "baqi" se ghat'ti hai — Shorts 805 + 798 ke baad 10,385 = bas kaafi), characters ki rok khud hatti hai aur roz ka run ruki hui video poori karta hai (dailyPlan: carry), roki hui video kabhi khud nahi, tayar video par Redo voice / Rewrite script ka inkaar, hukm na pahunche to video wapas, Stop ka nishan, mari hui run nahi rokti, today.hold, kaam par video ka id, bache hue Shorts sirf baghair-video dinon mein, Shorts ki poori list (${pend.length})`);
  } finally {
    Sys.voiceUsage = keep.voiceUsage;
    Sys.jobStopped = keep.jobStopped;
    mock.tts = keep.tts;
    GH.cancel = keep.cancel;
    GH.runEnded = keep.runEnded;
    Publish.scheduleLeftoverShorts = keep.leftover;
    G.stopIfAsked = keep.stopIfAsked;
    await db.set('jobs', []);
    for (const id of made) await drop(id);
    await wipe();
    await db.set('jobs', keep.jobs);
    await db.set('queue', keep.queue);
    await S.saveSettings({ schedule: keep.settings.schedule, voice: keep.settings.voice });
    for (const [key, was] of [['worker', keep.worker], ['usage', keep.usage]]) await (was == null ? db.del(key) : db.set(key, was));
  }
}

/**
 * Purane clips ke block (subjectClips, 2026-12-08…17) ke woh hisse jo package B (AI pictures, 2026-12-18) ke baad bhi
 * lagu hain: thumbnails ka naqsha aur lafz (steps/seo.js), AI tasveer ki roshni (lib/thumb.js), manzar ka subject,
 * Wikimedia ke links, purani clip ka "#t=", Cloudflare ki ghalti ki qisam, aur yeh ke thumbnails ke liye AI ab nahi
 * chalta (video ki apni manzar wali tasveerein dobara lagti hain). Stock / Wikipedia / insaan ki tasveer ke raaste hat
 * gaye — un ke test bhi (naye qaide tools/check-scenes.js mein).
 */
function sceneLeftovers() {
  const fail = (msg) => {
    throw new Error(`thumbnails / links: ${msg}`);
  };
  // manzar kis cheez ka hai (purana seo.js)
  const AIimg = require('../worker/lib/aiimage');
  const known = [{ name: 'Lahore Fort' }, { name: 'Sheesh Mahal Lahore Fort' }, { name: 'Kot Diji Fort' }, { name: 'Mohenjo-daro' }];
  const sIs = [AIimg.sceneSubject('The Sheesh Mahal of Lahore Fort at night, one window glowing', known), AIimg.sceneSubject('Mohenjo-daro ruins at dusk', known), AIimg.sceneSubject('a dark forest', known)].join(' | ');
  if (sIs !== 'Sheesh Mahal Lahore Fort | Mohenjo-daro | ') fail(`AI manzar ka subject ghalat: ${sIs}`);
  // thumbnail ke lafz: sirf jagah ka naam ho to hook; naam lafzon mein ho to patti dobara nahi
  const { hookText } = require('../worker/steps/seo');
  const hk = [hookText('KOT DIJI FORT', ['Kot Diji Fort', 'Lahore Fort']), hookText('YAHAN JANA MANA HAI?', ['Kot Diji Fort']), hookText('SHEESH MAHAL LAHORE FORT', ['Sheesh Mahal Lahore Fort'])].join(' | ');
  if (hk !== 'KOT DIJI FORT KI KAHANI | YAHAN JANA MANA HAI? | SHEESH MAHAL LAHORE FORT') fail(`thumbnail ke lafz ghalat: ${hk}`);
  // thumbnails ke liye AI ab nahi chalta (lead, 2026-12-18): canDraw / canDrawFree band, drawImage kuch nahi banata
  if (AIimg.canDraw() || AIimg.canDrawFree()) fail('thumbnail ke liye AI tasveer ka raasta khula hai');
  // andheri AI tasveer roshan hoti hai (had ke andar), roshan wali jaisi hai waisi
  const { aiLift } = require('../worker/lib/thumb');
  const lifts = [aiLift(22), aiLift(45), aiLift(90), aiLift(0)].map((x) => x.toFixed(2)).join(' ');
  if (lifts !== '1.70 1.33 1.00 1.00') fail(`AI tasveer ki roshni ghalat: ${lifts}`);
  // Wikimedia ke links: AI ke liye chhota size, render ke liye tayyar size pehle aur asal file aakhir mein
  const { wmThumb, wmDownloads, clipFile, clipStart } = require('../worker/lib/stock');
  const orig = 'https://upload.wikimedia.org/wikipedia/commons/6/6f/Kot_Diji_-_panoramio.jpg?utm_source=x';
  const sized = (px) => `https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/Kot_Diji_-_panoramio.jpg/${px}px-Kot_Diji_-_panoramio.jpg`;
  if (wmThumb(orig) !== sized(500) || wmThumb(sized(1920)) !== sized(500) || wmThumb('https://cdn.pixabay.com/a/500px-b.jpg') !== 'https://cdn.pixabay.com/a/500px-b.jpg') fail(`Wikimedia ka chhota size ghalat: ${wmThumb(orig)}`);
  if (wmDownloads(orig).join(' ') !== [sized(1280), sized(960), orig].join(' ') || wmDownloads(sized(1920)).join(' ') !== [sized(1920), sized(1280), sized(960)].join(' ')) fail(`Wikimedia ke download ke links ghalat: ${wmDownloads(orig).join(' ')}`);
  // purane records ki clip ka hissa ("…mp4#t=16"): file ek, shuru ka second alag (render.js)
  if (clipFile('px/a.mp4#t=16') !== 'px/a.mp4' || clipStart('px/a.mp4#t=16') !== 16 || clipStart('px/a.mp4') !== 0 || clipFile('px/a.mp4') !== 'px/a.mp4') fail('clip ke hisse ka link ghalat');
  // Cloudflare ki ghalti ki qisam (developers.cloudflare.com/workers-ai/platform/errors)
  const kinds = [
    AIimg.cfWhy({ status: 401, msg: '10000 Authentication error' }),
    AIimg.cfWhy({ status: 400, msg: '5007 No such model @cf/x or task' }),
    AIimg.cfWhy({ status: 403, msg: '5035 This model requires a Workers Paid plan. See pricing for details.' }),
    AIimg.cfWhy({ status: 429, msg: '3040 Capacity temporarily exceeded, please try again.' }),
    AIimg.cfWhy({ status: 429, msg: "3036 You have used up your daily free allocation of 10,000 neurons. Please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage." }),
    AIimg.cfWhy({ status: 400, msg: '5004 Invalid data type for base64 input: x' }),
  ].map((x) => x.kind).join(' ');
  if (kinds !== 'auth model model busy quota input') fail(`Cloudflare ki ghalti ki qisam ghalat: ${kinds}`);
  console.log('thumbnails / links: thumbnails ka naqsha aur lafz, AI tasveer ki roshni, Wikimedia ke links, Cloudflare ki ghalti ki qisam; thumbnail ke liye AI band');
}

/**
 * Waqt ki had (core within) aur fx ke naqshe ka latka sawal (2026-12-15 ki doosri pre-flight jaanch, purane clipPreflight
 * ka hissa (f) — clips ki AI chunai ab nahi hoti, yeh do qaide baqi hain).
 */
async function fxWithin() {
  const fail = (m) => {
    throw new Error(`waqt ki had: ${m}`);
  };
  const cfg = { channel: {} };
  const quiet = async (fn) => {
    const real = console.log;
    const logs = [];
    console.log = (...a) => {
      logs.push(a.join(' '));
      if (process.env.CHECK_LOUD) real(...a);
    };
    try {
      return { res: await fn(), logs };
    } finally {
      console.log = real;
    }
  };
  const line = (n, text) => ({ id: `L${n}`, section: 'body', text_roman: text, text_ur: text, visual: { type: 'scene', scene: `scene ${n}` } });
  const { within } = require('../worker/lib/core');
  const { planFx } = require('../worker/lib/fx');
  const never = () => new Promise(() => {});
  if ((await within(2000, Promise.resolve(7), 'x')) !== 7) fail('within: waqt par aaya jawab nahi lauta');
  const wLate = await within(30, never(), 'nakli sawal').catch((e) => e);
  if (!wLate?.late || !/^nakli sawal: .*intezar chhora/.test(wLate.message)) fail(`within: had par ghalti nahi aayi: ${wLate?.message || wLate}`);
  const wOwn = await within(2000, Promise.reject(Object.assign(new Error('asli ghalti'), { status: 503 })), 'x').catch((e) => e);
  if (wOwn?.late || wOwn?.status !== 503 || wOwn.message !== 'asli ghalti') fail(`within: sawal ki apni ghalti badal gayi: ${wOwn?.message}`);
  const fLines = [1, 2, 3, 4].map((n) => line(n, `Kya yeh sach hai ${n}?`));
  const fVid = { idea: {}, script: { title_working: 'Sach', lines: fLines }, audio: { lines: fLines.map((l) => ({ id: l.id, dur: 4 })) } };
  const tF = Date.now();
  const { res: fLate, logs: fLogs } = await quiet(() => planFx(fVid, cfg, { llm: never, wait: 50 }));
  if (fLate.by !== 'rules' || fLate.cold.lines.join() !== 'L1' || fLate.stamps.length || Date.now() - tF > 5000 || !fLogs.some((x) => /fx: AI se naqsha nahi bana \(fx ka sawal: .*intezar chhora\)/.test(x))) fail(`fx ka latka sawal had par nahi chhora gaya: ${JSON.stringify(fLate)}`);
  const { res: fOk } = await quiet(() => planFx(fVid, cfg, { llm: async () => ({ data: { cold_text: 'KYA YEH SACH HAI', numbers: [], stamps: [] } }), wait: 2000 }));
  if (fOk.by !== 'ai' || fOk.cold.text !== 'KYA YEH SACH HAI') fail(`fx ka waqt par aaya jawab nahi laga: ${JSON.stringify(fOk)}`);
  console.log('waqt ki had: within (waqt par jawab, had par ghalti, apni ghalti wahi) · fx ka latka sawal had par chhor kar seedhe qaide');
}

/**
 * Kai tasveeron wali thumbnails (malik, 2026-12-14: "thumbnail bhi professional lage, us par ek cheez ki image na ho").
 * Ginti wali video ("Pakistan ki 5 khaufnak jagahein") ki pehchan, us ki cheezon ki tasveerein, bare number ke saath ke
 * lafz, AI ke liye har shakal ka prompt aur ek run ka kharch (nayi thumbnails ke test: tools/check-thumbs.js).
 */
function thumbLists() {
  const fail = (m) => {
    throw new Error(`thumbnails: ${m}`);
  };
  const { titleCount, listInfo, listWords, cutWords } = require('../worker/steps/seo');
  const AIimg = require('../worker/lib/aiimage');
  const prompts = require('../worker/lib/prompts');
  // title ki ginti: akela number 3–25 jis ke baad gini jane wali cheez aaye (ya pehle "Top"); waqt, miqdar, tareekh ya
  // naam ka number nahi — ghalat bara number thumbnail par sab se buri ghalti hai
  const counts = [
    ['Pakistan Ki 5 Khaufnak Jagahein'], ['Top 10 Ajeeb Qanoon'], ['PAKISTAN KI 7 KHAUFNAK JAGAHEIN'], ['Haunted Places: Top 5'],
    ['Raat 3 AM Ki Awazein'], ['Apollo 13 Ka Raaz'], ['9/11 Ki Kahani'], ['MH370 Kahan Gaya?'], ['20 Crore Ka Khazana'], ['Titanic 1912 Mein Kyun Dooba'], ['2 Bhai Ki Kahani'], ['The 5th Wonder'],
    ['Raat 3:00 Baje'], ['3.5 Lakh Log'], ['72 Din Barf Mein'], ['MH 17 Ko Kis Ne Giraya?'], ['Chandrayaan 3 Ka Raaz'], ['14 August Ko Kya Hua?'], ['5-Star Hotel Ka Raaz'], ['F-16 Kaise Udta Hai'], [undefined, '', 'Koi Number Nahi'],
  ].map((t) => titleCount(t));
  if (counts.join(' ') !== '5 10 7 5 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0' || titleCount(['Duniya Ke 7 Ajoobe', 'Sirf 5 Jagahein'], 5) !== 5 || titleCount(['Duniya Ke 7 Ajoobe', 'Sirf 5 Jagahein'], 4) !== 7) fail(`title ki ginti ghalat: ${counts.join(' ')}`);
  // ginti wali video ki pehchan. Do raaste: video ki fehrist (render.fx.items) ya title ki ginti + asli cheezein
  // (nakli video: teen jaghein, har ek ki 3–4 lines; Lahore wale hisse ki ek line mein siyasatdan ka zikr)
  const L = (id, section = 'body') => ({ id, section });
  const script = { title_working: 'Pakistan Ki 5 Khaufnak Jagahein', lines: [L('L1', 'hook'), L('L2', 'intro'), ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => L(`L${n}`)), L('L13', 'outro'), L('L14', 'outro')] };
  const img = (url) => ({ kind: 'image', url, source: 'Wikimedia Commons' });
  const vl = (id, subject, shots = [], picked = 'ai') => ({ id, subject, picked, shots });
  const visuals = {
    subjects: [{ name: 'Kot Diji Fort', kind: 'place', lines: 4 }, { name: 'Lahore Fort', kind: 'place', lines: 2 }, { name: 'Sheesh Mahal Lahore Fort', kind: 'place', lines: 1 }, { name: 'Hiran Minar', kind: 'place', lines: 3 }, { name: 'Imran Khan', kind: 'person', lines: 1 }],
    lines: [
      vl('L1', ''), vl('L2', ''),
      vl('L3', 'Kot Diji Fort', [img('k1')]), vl('L4', 'Kot Diji Fort', [img('k2')]), vl('L5', 'Kot Diji Fort', [img('k3')], 'pool'),
      vl('L6', 'Lahore Fort', [img('l1')]), vl('L7', 'Sheesh Mahal Lahore Fort', [img('l2')]), vl('L8', 'Lahore Fort', [img('l3')]), vl('L9', 'Imran Khan', [img('p1')]),
      vl('L10', 'Hiran Minar', [img('wm/Hiran_Minar_site_map.jpg')]), vl('L11', 'Hiran Minar', [img('h1')]), vl('L12', 'Hiran Minar', [{ kind: 'video', url: 'h2.mp4', poster: 'h2p' }]),
      vl('L13', 'Kot Diji Fort', [img('k9')]), vl('L14', ''),
    ],
  };
  const items = [{ line: 'L3', n: 1, name: 'KOT DIJI FORT', sub: 'Sindh' }, { line: 'L6', n: 2, name: 'LAHORE KA QILA', sub: 'Punjab' }, { line: 'L10', n: 3, name: 'HIRAN MINAR', sub: 'Sheikhupura' }];
  const video = { idea: { category: 'history', title_roman: 'Pakistan ki 5 khaufnak jagahein' }, script, visuals, render: { fx: { items }, frames: ['f1', 'f2', 'f3'] } };
  const show = (x) => (x ? `${x.by} ${x.count}: ${x.items.map((i) => `${i.n}.${i.name}=${i.subject}[${i.names.join('+')}](${i.lines.join(',')})`).join(' | ')}` : 'null');
  // (fehrist: har cheez ki lines elaan se agli cheez ke elaan tak, outro se pehle; "LAHORE KA QILA" ka subject us ki lines se)
  const byItems = show(listInfo(video));
  if (byItems !== 'items 5: 1.KOT DIJI FORT=Kot Diji Fort[Kot Diji Fort](L3,L4,L5) | 2.LAHORE KA QILA=Lahore Fort[Lahore Fort+Sheesh Mahal Lahore Fort](L6,L7,L8,L9) | 3.HIRAN MINAR=Hiran Minar[Hiran Minar](L10,L11,L12)') fail(`video ki fehrist se list ghalat: ${byItems}`);
  // fehrist ki cheez ka subject insaan sirf tab jab woh cheez khud wohi insaan ho: jagah ke hisse mein siyasatdan ka zikr zyada ho tab bhi jagah
  const mixed = (name, kinds) => listInfo({ ...video, visuals: { subjects: [{ name: 'Walled City of Lahore', kind: 'place', lines: 1 }, { name: 'Mata Hari', kind: kinds, lines: 2 }, ...visuals.subjects], lines: visuals.lines.map((v) => (v.id === 'L6' ? { ...v, subject: 'Walled City of Lahore' } : ['L7', 'L8'].includes(v.id) ? { ...v, subject: 'Mata Hari' } : v)) }, render: { fx: { items: items.map((x) => (x.n === 2 ? { ...x, name } : x)) } } }).items[1].subject;
  const whose = [mixed('PURANA SHEHAR', 'person'), mixed('MATA HARI', 'person'), mixed('PURANA SHEHAR', 'object')].join(' | ');
  if (whose !== 'Walled City of Lahore | Mata Hari | Mata Hari') fail(`fehrist ki cheez ka subject ghalat (insaan sirf apni cheez ka): ${whose}`);
  const plain = { ...video, idea: { category: 'history', title_roman: 'Pakistan ki khaufnak jagahein' }, script: { ...script, title_working: 'Pakistan Ki Khaufnak Jagahein' } }; // title mein ginti nahi
  if (!show(listInfo(plain)).startsWith('items 3: ')) fail(`title mein ginti na ho to bara number fehrist ki lambai ho: ${show(listInfo(plain))}`);
  const byTitle = { ...video, render: { frames: ['f1'] } }; // fehrist nahi bani
  const titled = show(listInfo(byTitle));
  if (titled !== 'title 5: null.Kot Diji Fort=Kot Diji Fort[Kot Diji Fort](L3,L4,L5,L13) | null.Lahore Fort=Lahore Fort[Lahore Fort+Sheesh Mahal Lahore Fort](L6,L7,L8) | null.Hiran Minar=Hiran Minar[Hiran Minar](L10,L11,L12)') fail(`title se list ghalat: ${titled}`);
  const crowd = { ...byTitle, idea: { category: 'civilization', title_roman: '12 log lapata' }, script: { ...script, title_working: '12 Log Lapata' } }; // 12 log, 3 jaghein: list nahi
  const withSubjects = (subjects) => listInfo({ ...byTitle, visuals: { ...visuals, subjects } });
  const [kot, lahore, sheesh, hiran, khan] = visuals.subjects;
  const nots = [
    listInfo({ ...plain, render: {} }), // ginti hi nahi
    withSubjects([kot, lahore, sheesh]), // sirf do cheezein (Lahore ke do naam ek)
    listInfo(crowd),
    withSubjects([kot, lahore, sheesh, { ...hiran, lines: 2 }]), // teesri jagah ki sirf do lines: list ki cheez nahi
    withSubjects([kot, lahore, sheesh, { ...khan, lines: 3 }]), // teesri "cheez" siyasatdan (video ki 21% lines): list ki cheez nahi
  ];
  const yes = [show(listInfo({ ...crowd, idea: { ...crowd.idea, category: 'gk' } })).startsWith('title 12: '), show(listInfo({ ...video, render: { fx: { items: items.slice(0, 2) } } })).startsWith('title 5: '), show(withSubjects([kot, lahore, sheesh, { ...khan, lines: 4 }])).includes('null.Imran Khan=')]; // (insaan: 4 / 14 = 28% — video usi ke baare mein)
  if (nots.some(Boolean) || yes.includes(false)) fail(`jo list nahi woh list bani / top-10 category, adhoori fehrist ya 25% wale insaan par list nahi bani: ${nots.map(show).join(' ; ')} / ${yes}`);
  // bare number ke saath ke lafz: ginti aur "TOP" nikal jate hain; sirf naam ya prompt ki misal ho to title ke lafz
  const T5 = ['Pakistan Ki 5 Khaufnak Jagahein - Raat Ko Jana Mana'];
  const words = [
    listWords('TOP 5 KHAUFNAK JAGAHEIN', 5),
    listWords('KOT DIJI FORT KI KAHANI', 5, T5, ['Kot Diji Fort']), // hookText ka "… KI KAHANI" (pehle "KA RAAZ?")
    listWords(prompts.LIST_EXAMPLES[0], 5, T5),
    listWords(prompts.LIST_EXAMPLES[1], 5, []),
    listWords('5', 5, []),
    listWords('JAHAN JANA MANA HAI', 5, T5),
    listWords('KOT DIJI FORT', 5, ['5 Haunted Places of Pakistan'], ['Kot Diji Fort']),
    listWords('JAGAHEIN JAHAN RAAT KO JANA MANA', 5, T5), // 4 se zyada lafz: title wale
    listWords('JAGAHEIN JAHAN RAAT KO JANA MANA', 5, []), // title mein bhi nahi: pehle 4
    listWords('', 5, T5), // AI ne lafz hi nahi diye
  ].join(' | ');
  if (words !== 'KHAUFNAK JAGAHEIN | KHAUFNAK JAGAHEIN | KHAUFNAK JAGAHEIN | DEKHIYE | DEKHIYE | JAHAN JANA MANA HAI | HAUNTED PLACES | KHAUFNAK JAGAHEIN | JAGAHEIN JAHAN RAAT KO | KHAUFNAK JAGAHEIN') fail(`list wali thumbnail ke lafz ghalat: ${words}`);
  // lambe lafz poore lafz par kat-te hain (beech se nahi: "…JANA MA")
  const cuts = [cutWords('RAAT KO YAHAN KYUN JANA MANA HAI?'), cutWords('YEH KIS NE BANAYA?'), cutWords('A'.repeat(40)).length, cutWords('  ')].join(' | ');
  if (cuts !== 'RAAT KO YAHAN KYUN JANA MANA | YEH KIS NE BANAYA? | 30 | ') fail(`thumbnail ke lambe lafz ghalat kate: ${cuts}`);
  // Thumbnail ke manzar ka jumla (package B, 2026-12-18; C ki darkhwast): sirf adab wale manzar — koi chehra, koi insaan
  // saamne, koi muqaddas hasti, koi dar / laal teer / ishara nahi; jagah ka naam sirf jab woh safai ke baad bhi poora bache
  const bad = /\b(face|faces|man|men|woman|people|person|figure|terrified|scared|shocked|horror|arrow|circle|points?|pointing|prophet|musa|moses|angel|text|logo|no|never)\b/i;
  const thumbScenes = [
    ...[0, 1, 2, 3].flatMap((i) => ['horror', 'sad', ''].map((mood) => AIimg.defaultScene({ subject: 'Kot Diji Fort', mood, i }))),
    ...[0, 1, 2, 3].map((i) => AIimg.panelScene({ subject: 'Lahore Fort', mood: 'horror', i })),
    AIimg.defaultScene({ subject: 'Prophet Musa (AS)' }), AIimg.defaultScene({ subject: 'a terrified man pointing at a red arrow', i: 1 }), AIimg.panelScene({ subject: 'Hazrat Ali', i: 2 }),
  ];
  const plainOnes = new Set([0, 1, 2].map((i) => AIimg.defaultScene({ i })));
  if (thumbScenes.some((s) => !s || bad.test(s)) || !thumbScenes[0].startsWith('Kot Diji Fort ') || !thumbScenes[12].startsWith('Lahore Fort ') || /musa|ali\b/i.test(thumbScenes.slice(-3).join(' ')) || plainOnes.size !== 3) fail(`thumbnail ke manzar adab wale nahi: ${[...thumbScenes, ...plainOnes].join(' /// ')}`);
  if (bad.test(AIimg.fluxPrompt({ scene: 'Kot Diji Fort at night' })) || !AIimg.fluxPrompt({ scene: 'x', subject: 'Kot Diji Fort', hasRef: true }).includes('Kot Diji Fort')) fail(`probe ka FLUX prompt ghalat: ${AIimg.fluxPrompt({ scene: 'Kot Diji Fort at night' })}`);
  // kharch: andaza raqbe ke hisaab se (CLAUDE.md ke number: 1280x720 ≈ 90, 256 px ≈ 7, 9b ≈ 1,360 + 180) aur upar ki had
  // (har adhoora 512x512 tukra poora). Ek list wala run = teen bari pattiyan + har tasveer wali cheez ki ek chhoti patti.
  const M4 = '@cf/black-forest-labs/flux-2-klein-4b';
  const cost = [AIimg.neurons(M4, 1280, 720, true), AIimg.neurons(M4, 1280, 720), AIimg.neurons(M4, 544, 720, true), AIimg.neurons(M4, 384, 448, true), AIimg.neurons(M4, 256, 256), AIimg.neurons('@cf/black-forest-labs/flux-2-klein-9b', 1280, 720, true), AIimg.neurons('@cf/x/naya-model', 512, 512)].join(' ');
  const tops = [AIimg.neurons(M4, 1280, 720, true, true), AIimg.neurons(M4, 544, 720, true, true), AIimg.neurons(M4, 384, 448, true, true), AIimg.neurons(M4, 512, 512, false, true)].join(' ');
  if (cost !== '97 92 44 22 7 1541 387' || tops !== '162 110 31 26') fail(`AI tasveeron ke kharch ka andaza ghalat: ${cost} / ${tops}`);
  // SEO ka prompt: ginti wali video par lafz number ke baad parhe jate hain (hook nahi); misalein aise mauzu ki jo channel banata nahi
  const rule = prompts.thumbTextsRule({ count: 5 });
  const ask = (list) => prompts.seo({ idea: video.idea, script: { ...script, lines: script.lines.map((l) => ({ ...l, text_roman: 'x' })) }, channel: { name: 'Sad e Alvi' }, list });
  if (!rule.includes('COUNTED LIST video') || !rule.includes('number 5 very big') || !prompts.LIST_EXAMPLES.every((x) => rule.includes(x)) || /KHAUFNAK|JAGAH|HAUNTED/i.test(rule) || !prompts.thumbTextsRule(null).includes('Each makes the viewer want to know') || !ask({ count: 5 }).includes(rule) || ask({ count: 5 }).includes('Each makes the viewer want to know') || !ask(null).includes('Each makes the viewer want to know')) fail(`SEO ke prompt mein thumbnail ke lafzon ka qaida ghalat: ${rule}`);
  console.log(`thumbnails: ginti wali video ki pehchan (fehrist / title), AI ke prompt aur kharch — aam video ≈${3 * AIimg.neurons(M4, 1280, 720, true)} (zyada se zyada ${3 * AIimg.neurons(M4, 1280, 720, true, true)})`);
}

/**
 * SEO, doosra daur (fix/seo-round2) — review ke pakke nikaat, har ek ka test:
 *   B:seo/R2  nayi video ka SEO ka AI sawal na chale (throw, null, list, string): poora SEO sirf script se (seo.by =
 *             'fallback', ek KHABARDAR line, AI ka koi lafz nahi), video ready; "Redo SEO" / agli run use AI wala banati hai
 *   A:run-safety/F3, A:owner-edits/F3  "Rewrite script" ke baad AI na chale: nayi script ka saada SEO, pichhli script ka
 *             kabhi nahi (bina nishan wala purana record bhi); run.js seoOrKeep ke raaste
 *   A:run-safety/F4, F1  koi thumbnail nahi / thumbnail par "Replace clip" se hatayi hui tasveer: naya SEO, owner ki likhai rahe
 *   A:run-safety/F2, A:owner-edits/F4  purane record ke Shorts: Music ki line is render ke track ki, title chuna hua;
 *             robot ke apne chapters ginti badalne par bhi naye
 *   A:owner-edits/F1, F2  title chunne / likhne par Shorts mein wohi title; robot SEO bana raha ho to chunao 409
 *   B:seo/R3–R8  photo credits poore, subjects ki ginti, insaan AI manzar mein nahi, object wale lafz / manzar,
 *             "10 SAB SE …", badle hue title par idea ki ginti nahi
 *   review 3  script badli to pichhle (AI) thumbnails kabhi nahi, hatayi hui tasveer wala bhi nahi; remakeWhy wala naya
 *             SEO AI ke baghair na bane to rakha hua SEO taza (music credit); doosri line par dobara chuni tasveer
 *             "hatayi hui" nahi; khaali / lipta hua AI jawab = saada SEO (fallback)
 */
async function seoRound2(S, run, pack) {
  const Seo = require('../worker/steps/seo');
  const K = require('../worker/lib/seokeep');
  const T = require('../worker/lib/seotext');
  const Titles = require('../worker/lib/seotitles');
  const Sg = require('../worker/lib/suggest');
  const AI = require('../worker/lib/aiimage');
  const mock = require('../worker/lib/mock');
  const { addDays, todayPK } = require('../worker/lib/core');
  const fail = (m) => {
    throw new Error(`seo round2: ${m}`);
  };
  const settings = await S.getSettings();
  const realLlm = mock.llm;
  const realLog = console.log;
  let asked = 0; // SEO ke AI sawal
  let answer = null; // 'boom' = har model nakam (2026-12-08 jaisa); function(data) = AI ka badla hua jawab
  const logged = [];
  mock.llm = (kind, ...rest) => {
    const out = realLlm(kind, ...rest);
    if (kind !== 'seo') return out;
    asked++;
    if (answer === 'boom') throw new Error('Gemini ki free limit khatam (check)');
    return typeof answer === 'function' ? { ...out, data: answer(out.data) } : out;
  };
  console.log = (...a) => (logged.push(a.join(' ')), realLog(...a));
  const warned = () => logged.filter((l) => /seo: KHABARDAR — SEO ka AI jawab nahi mila/.test(l));
  const lineIn = (t) => (x) => String(x.description || '').split('\n').includes(t);
  const id = (await S.createVideo({ date: addDays(todayPK(), -5), idea: pack.ideas[1] || pack.ideas[0], source: 'check' })).id;
  try {
    // ---- B:seo/R2: nayi video, SEO ka AI sawal nakam → video ready, poora SEO sirf script se
    answer = 'boom';
    await run.make(id);
    let v = await S.getVideo(id);
    let s = v.seo;
    const own = Titles.scriptTitles(v);
    const spare = v.script.title_working.split(' ').slice(0, 3).join(' ').toUpperCase(); // R8: video ka apna title, idea ka nahi
    const aiWords = /Quran mein kaise aaya hai|GYARAH SITARE|prophet joseph story islam|sach hua \| Hazrat Yusuf/i; // sirf nakli AI ke SEO jawab ke lafz (lib/mock.js)
    if (v.status !== 'ready' || v.steps.seo.status !== 'done' || s.by !== 'fallback' || asked !== 1 || warned().length !== 1) fail(`AI na chala to nayi video: ${v.status}, by ${s?.by}, ${asked} sawal, ${warned().length} KHABARDAR`);
    if (!s.titles.length || s.titles.some((t) => !own.includes(t)) || s.chosen_title !== 0 || s.key !== K.scriptKey(v) || s.auto_description !== s.description || !s.description.startsWith(v.script.promise) || !s.description.includes(T.chaptersBlock(v))) fail(`saada SEO script se nahi bana: ${JSON.stringify({ titles: s.titles, d: s.description.slice(0, 120) })}`);
    if (aiWords.test(JSON.stringify([s.titles, s.description, s.tags, s.hashtags, s.thumbnails.map((t) => t.text), s.shorts, s.translations, s.learn])) || Object.keys(s.translations).length || s.learn.length) fail(`saade SEO mein AI ke lafz: ${JSON.stringify({ tags: s.tags, shorts: s.shorts })}`);
    if (s.hashtags.length !== 3 || s.hashtags[1] !== '#UrduDocumentary' || s.tags[s.tags.length - 1] !== 'Sadaa-e-Alvi' || s.shorts.length !== v.render.shorts.length || !s.shorts.length || !s.shorts.every((x) => lineIn(s.titles[0])(x) && /#Shorts/.test(x.description)) || s.thumbnails.length !== 3 || s.thumbnails.some((t) => t.text !== spare)) fail(`saade SEO ke hashtags / tags / Shorts / thumbnails: ${JSON.stringify({ h: s.hashtags, t: s.tags, th: s.thumbnails.map((t) => t.text) })}`);
    const fallbackSeo = s;
    // jawab object hi nahi (null, list, string): wohi saada SEO; script wohi ho ("Redo SEO") to ghalti upar (seoOrKeep pichhla rakhta hai)
    // (review 3 / 5: khaali object, ya asal hisse kisi aur khane mein lipte hue — JSON ki shakal bheji nahi jati)
    for (const bad of [null, ['x'], 'kuch', {}, { seo: { titles: ['Lipta Hua - Title'], description: 'Lipti hui description' } }, { titles: [], description: '  ', thumb_texts: [] }]) {
      answer = () => bad;
      const r = await Seo.seoStep({ ...v, seo: null }, settings, {});
      if (r.by !== 'fallback' || r.titles.some((t) => !own.includes(t))) fail(`AI ka jawab ${JSON.stringify(bad)}: saada SEO nahi bana`);
    }
    answer = (data) => ({ description: data.description }); // sirf description: kaam ka hai (titles dobara mange jate hain), "fallback" nahi
    if ((await Seo.seoStep({ ...v, seo: null }, settings, {})).by) fail('sirf description wala AI jawab bhi saada SEO bana');
    answer = () => null;
    const redoBad = await Seo.seoStep(v, settings, { redo: true }).then(() => 'chup', (e) => e.message);
    answer = () => ({});
    const redoEmpty = await Seo.seoStep(v, settings, { redo: true }).then(() => 'chup', (e) => e.message);
    if (!/kisi kaam ka nahi \(null\)/.test(redoBad) || !/kisi kaam ka nahi \(khaali \/ ghalat shakal\)/.test(redoEmpty)) fail(`"Redo SEO" par kharab jawab: ghalti upar nahi gayi (${redoBad} / ${redoEmpty})`);
    // run.js seoOrKeep ka aakhri sahara: makeSeo AI ke baghair (koi sawal nahi), ek KHABARDAR line wajah ke saath
    let n0 = asked;
    logged.length = 0;
    const plain = await Seo.makeSeo(v, settings, { fallback: true, ai: false, why: 'kuch aur toota (check)' });
    if (asked !== n0 || plain.by !== 'fallback' || warned().length !== 1 || !warned()[0].includes('kuch aur toota (check)')) fail('AI ke baghair wala saada SEO ghalat');

    // "Redo SEO" baad mein: AI wala SEO saade SEO ki jagah
    answer = null;
    n0 = asked;
    await run.make(id, { from: 'seo' });
    v = await S.getVideo(id);
    s = v.seo;
    if (v.status !== 'ready' || asked === n0 || s.by || !s.description.startsWith('Hazrat Yusuf (AS) ka khwab Quran mein') || s.titles[0] === fallbackSeo.titles[0]) fail(`"Redo SEO" ne saada SEO nahi badla: ${JSON.stringify({ by: s.by, titles: s.titles })}`);

    // ---- A:owner-edits/F1: title chunna / likhna → lambi video ke Shorts ki description mein wohi title
    const choose = (body) => apiCall('POST', `/api/videos/${id}/choose`, body);
    await choose({ title_index: 1 });
    v = await S.getVideo(id);
    if (v.seo.chosen_title !== 1 || !v.seo.shorts.every(lineIn(v.seo.titles[1])) || v.seo.shorts.some(lineIn(v.seo.titles[0]))) fail(`title 2 chuna, Shorts mein purana title: ${JSON.stringify(v.seo.shorts)}`);
    const OWN = 'Owner Ka Apna Title - The Last Night';
    await choose({ title: OWN });
    v = await S.getVideo(id);
    if (!v.seo.shorts.every(lineIn(OWN)) || v.seo.shorts.some(lineIn(v.seo.auto_titles[1]))) fail('likha hua title Shorts mein nahi aaya');
    await choose({ title_index: 1, reset: 'title' });
    v = await S.getVideo(id);
    if (v.seo.titles[1] !== v.seo.auto_titles[1] || !v.seo.shorts.every(lineIn(v.seo.titles[1]))) fail('reset ke baad Shorts mein robot ka title nahi');
    await choose({ title_index: 0 });

    // ---- A:owner-edits/F2: robot isi waqt SEO bana raha ho to chunao 409, record jaisa tha
    await S.patchVideo(id, (x) => {
      x.status = 'running';
      x.step = 'seo';
    });
    const before = JSON.stringify((await S.getVideo(id)).seo);
    const refused = await choose({ title_index: 2 }).then(() => 'chala', (e) => e.message);
    await S.patchVideo(id, (x) => {
      x.status = 'ready';
      x.step = 'done';
    });
    if (!/: 409 /.test(refused) || JSON.stringify((await S.getVideo(id)).seo) !== before) fail(`SEO bante waqt chunao: ${refused}`);

    // ---- A:run-safety/F3, A:owner-edits/F3: "Rewrite script", phir AI nakam → nayi script ka saada SEO, pichhla kabhi nahi
    const aiSeo = (await S.getVideo(id)).seo;
    answer = 'boom';
    logged.length = 0;
    await run.make(id, { from: 'script' });
    v = await S.getVideo(id);
    s = v.seo;
    if (v.status !== 'ready' || s.by !== 'fallback' || s.titles.some((t) => aiSeo.titles.includes(t)) || s.description.startsWith('Hazrat Yusuf (AS) ka khwab Quran') || s.key !== K.scriptKey(v) || warned().length !== 1 || logged.some((l) => /pichhle titles, description aur thumbnails rakhe gaye/.test(l))) fail(`Rewrite script + AI nakam: pichhli script ka SEO raha: ${JSON.stringify({ by: s.by, titles: s.titles })}`);
    // bina nishan wala purana record (is branch se pehle ka): wohi
    const bare = Object.fromEntries(Object.entries(aiSeo).filter(([k]) => !['key', 'ai', 'auto_titles', 'auto_description'].includes(k)));
    const keyless = { ...v, seo: bare, ready_at: '2026-12-01T00:00:00Z', steps: { ...v.steps, script: { ...v.steps.script, at: '2026-12-02T00:00:00Z' } } };
    const kl = await Seo.seoStep(keyless, settings, { scriptNew: true });
    if (kl.by !== 'fallback' || kl.titles.some((t) => aiSeo.titles.includes(t))) fail('purana record + Rewrite script + AI nakam: pichhla SEO raha');
    // seoOrKeep: script wohi → pichhla; script badli / pehli dafa → script se saada; woh bhi na bane → asal ghalti upar
    const boom = () => Promise.reject(new Error('AI masroof'));
    const oldRec = { seo: { titles: ['Purani script ka title'] } };
    const simple = async (e) => ({ titles: [`Nayi script ka title (${e.message})`] });
    const err = (p) => p.catch((e) => ({ titles: [`ghalti: ${e.message}`] }));
    const ways = (await Promise.all([run.seoOrKeep(oldRec, boom, false, simple), run.seoOrKeep(oldRec, boom, true, simple), run.seoOrKeep({}, boom, false, simple), err(run.seoOrKeep(oldRec, boom, false)), err(run.seoOrKeep(oldRec, boom, false, () => Promise.reject(new Error('bhi nahi'))))])).map((x) => x.titles[0]).join(' | ');
    if (ways !== 'Nayi script ka title (AI masroof) | Purani script ka title | Nayi script ka title (AI masroof) | ghalti: AI masroof | ghalti: AI masroof' || K.plan(keyless, { scriptNew: true }).same) fail(`seoOrKeep ke raaste: ${ways}`);

    // agli dobara chalti run (yahan Re-render) saade SEO ko AI wala bana deti hai; owner ka likha hua title rehta hai
    await choose({ title_index: 0, title: 'Owner Ka - Saade SEO Par Title' });
    answer = null;
    n0 = asked;
    logged.length = 0;
    await run.make(id, { from: 'render' });
    v = await S.getVideo(id);
    s = v.seo;
    if (v.status !== 'ready' || asked === n0 || s.by || s.titles[0] !== 'Owner Ka - Saade SEO Par Title' || s.chosen_title !== 0 || !s.auto_description.startsWith('Hazrat Yusuf (AS) ka khwab Quran') || !logged.some((l) => /phir bhi naya SEO — pichhla SEO AI ke baghair/.test(l))) fail(`Re-render par saada SEO nahi badla: ${JSON.stringify({ by: s.by, titles: s.titles })}`);
    await choose({ title_index: 0, reset: 'title' });
    v = await S.getVideo(id);

    // ---- A:run-safety/F4 aur F1: koi thumbnail nahi / thumbnail par hatayi hui tasveer → naya SEO, owner ka title rahe
    const ownT = 'Owner Ka - Rakha Hua Title';
    const withEdit = (seo) => ({ ...seo, titles: seo.titles.map((t, i) => (i === 1 ? ownT : t)), chosen_title: 1 });
    n0 = asked;
    const noThumbs = await Seo.seoStep({ ...v, seo: withEdit({ ...v.seo, thumbnails: [] }) }, settings, {});
    if (asked === n0 || noThumbs.thumbnails.length !== 3 || noThumbs.titles[1] !== ownT || noThumbs.chosen_title !== 1) fail(`koi thumbnail nahi thi: dobara nahi bani (${noThumbs.thumbnails.length}) / owner ka title gaya`);
    const gone = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hiran_Minar_Fatehpur_Sikri.jpg';
    const vis = { ...v.visuals, lines: v.visuals.lines.map((l, i) => (i === 2 ? { ...l, rejected: [...(l.rejected || []), gone] } : l)) };
    const thumbsWith = (extra) => v.seo.thumbnails.map((t, i) => (i === 1 ? { ...t, ...extra } : t));
    const whys = [{ photos: [gone] }, { ai: true, ref: gone, photos: [] }, { photos: ['https://upload.wikimedia.org/x/Other.jpg'] }].map((extra) => Seo.remakeWhy({ ...v.seo, thumbnails: thumbsWith(extra) }, { ...v, visuals: vis }));
    if (!/^thumbnail 2 par woh tasveer thi/.test(whys[0]) || !/^thumbnail 2 par/.test(whys[1]) || whys[2] !== '' || !Seo.remakeWhy({ ...v.seo, by: 'fallback' }, v) || !Seo.remakeWhy({ ...v.seo, thumbnails: [] }, v) || Seo.remakeWhy(v.seo, { ...v, visuals: vis })) fail(`remakeWhy ghalat: ${JSON.stringify(whys)}`);
    n0 = asked;
    const stale = await Seo.seoStep({ ...v, visuals: vis, seo: withEdit({ ...v.seo, thumbnails: thumbsWith({ photos: [gone] }) }) }, settings, {});
    if (asked === n0 || stale.thumbnails.some((t) => (t.photos || []).includes(gone)) || stale.titles[1] !== ownT || stale.chosen_title !== 1) fail('hatayi hui tasveer wali thumbnail dobara nahi bani / owner ka title gaya');
    n0 = asked;
    await Seo.seoStep({ ...v, visuals: vis }, settings, {}); // hatayi hui tasveer kisi thumbnail par nahi: AI se koi sawal nahi
    if (asked !== n0) fail('hatayi hui tasveer thumbnail par nahi thi, phir bhi AI se poochha');

    // ---- review 3 / 4: ek line par hatayi hui tasveer doosri line par dobara chuni gayi (video mein hai): hatayi hui nahi,
    // thumbnail par reh sakti hai aur har agli dobara chalti run SEO dobara nahi banwati
    const reusedShot = { ...vis, lines: vis.lines.map((l, i) => (i === 5 ? { ...l, shots: [...(l.shots || []), { kind: 'image', url: gone }] } : l)) };
    const reusedTop = { ...vis, lines: vis.lines.map((l, i) => (i === 6 ? { ...l, url: gone } : l)) };
    if (Seo.remakeWhy({ ...v.seo, thumbnails: thumbsWith({ photos: [gone] }) }, { ...v, visuals: reusedShot }) || Seo.removedPhotos({ ...v, visuals: reusedShot }).has(gone) || Seo.removedPhotos({ ...v, visuals: reusedTop }).has(gone) || !Seo.removedPhotos({ ...v, visuals: vis }).has(gone)) fail('doosri line par dobara chuni hui tasveer ko "hatayi hui" mana');
    n0 = asked;
    await Seo.seoStep({ ...v, visuals: reusedShot, seo: { ...v.seo, thumbnails: thumbsWith({ photos: [gone] }) } }, settings, {});
    if (asked !== n0) fail('dobara chuni hui tasveer wali thumbnail par SEO dobara bana');

    // ---- review 3 / 1: pichhle thumbnails sirf isi script ke reh sakte hain (AI aaj kam tasveerein bana saka, ya thumbnails
    // ki ghalti) — script badli (makeSeo fallback) to kabhi nahi; hatayi hui tasveer wala bhi nahi; chuna hua wohi thumbnail
    const oldAi = [1, 2, 3].map((n) => ({ url: `/files/videos/${id}/thumb-${n}.jpg?v=purana`, text: `PURANA HOOK ${n}`, variant: n - 1, ai: true, scene: 'x', photos: [] }));
    const thumbsOf = (x) => x.thumbnails.map((t) => t.text).join(' | ');
    const withOld = { ...v, seo: { ...v.seo, thumbnails: oldAi, chosen_thumb: 2 } };
    const newScript = await Seo.makeSeo(withOld, settings, { fallback: true }); // (yahan AI ki koi tasveer nahi banti: key nahi)
    const brokeNew = await Seo.makeSeo(withOld, settings, { fallback: true });
    const brokeSame = await Seo.makeSeo(withOld, settings, {});
    if (/PURANA/.test(thumbsOf(newScript)) || newScript.thumbnails.length !== 3 || newScript.chosen_thumb !== 0 || brokeNew.thumbnails.some((t) => /PURANA/.test(t.text) || !t.mock) || brokeNew.chosen_thumb !== 0 || thumbsOf(brokeSame) !== 'PURANA HOOK 1 | PURANA HOOK 2 | PURANA HOOK 3' || brokeSame.chosen_thumb !== 2) fail(`script badli to bhi pichhle AI thumbnails rahe: ${thumbsOf(newScript)} / ${thumbsOf(brokeNew)} / ${thumbsOf(brokeSame)}`);
    const staleAi = oldAi.map((t, i) => (i === 1 ? { ...t, photos: [gone] } : t));
    const partial = await Seo.seoStep({ ...v, visuals: vis, seo: withEdit({ ...v.seo, thumbnails: staleAi, chosen_thumb: 2 }) }, settings, {});
    if (thumbsOf(partial) !== 'PURANA HOOK 1 | PURANA HOOK 3' || partial.chosen_thumb !== 1 || partial.titles[1] !== ownT || partial.chosen_title !== 1 || Seo.remakeWhy(partial, { ...v, visuals: vis })) fail(`hatayi hui tasveer wala pichhla thumbnail dobara rakha: ${thumbsOf(partial)}, chuna ${partial.chosen_thumb + 1}`);

    // ---- review 3 / 2: remakeWhy wala naya SEO na bane (AI nakam): rakha hua SEO taza — is render ka music credit (lambi
    // description aur har Short), hatayi hui tasveer wala thumbnail nahi; "Redo SEO" par ghalti pehle ki tarah upar
    const NEWC = 'Music: "Taza Track" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0)';
    answer = 'boom';
    logged.length = 0;
    const kept1 = await Seo.seoStep({ ...v, seo: { ...v.seo, by: 'fallback' }, render: { ...v.render, music_credit: NEWC } }, settings, {});
    const kept2 = await Seo.seoStep({ ...v, visuals: vis, seo: { ...v.seo, thumbnails: staleAi, chosen_thumb: 2 } }, settings, {});
    const redoFail = await Seo.seoStep({ ...v, seo: { ...v.seo, by: 'fallback' } }, settings, { redo: true }).then(() => 'chup', (e) => e.message);
    answer = null;
    if (kept1.by !== 'fallback' || kept1.titles.join('|') !== v.seo.titles.join('|') || !lineIn(NEWC)(kept1) || !kept1.shorts.length || !kept1.shorts.every(lineIn(NEWC)) || thumbsOf(kept2) !== 'PURANA HOOK 1 | PURANA HOOK 3' || kept2.chosen_thumb !== 1 || !/Gemini ki free limit/.test(redoFail) || logged.filter((l) => /rakha hua SEO taza kiya/.test(l)).length !== 2) fail(`AI nakam par rakha hua SEO taza nahi hua: ${JSON.stringify({ by: kept1.by, thumbs: thumbsOf(kept2), chosen: kept2.chosen_thumb, redoFail })}`);

    // ---- A:run-safety/F2, A:owner-edits/F4: purana record (seo.ai nahi) ke Shorts aur robot ke chapters
    const NEW = 'Music: "Naya Track" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0)';
    const titles = ['Pehla - Title Ek', 'Doosra - Title Do', 'Teesra - Title Teen'];
    const chapters = T.chaptersBlock(v);
    const robotOld = `Purani robot description.\n\n${chapters}\n59:00 Purana aakhri hissa\n\n${T.creditsBlock({ video: v })}`; // ginti alag: ek chapter zyada
    const oldSeo = { titles, chosen_title: 1, description: robotOld, tags: ['a'], hashtags: ['#A', '#B'], thumbnails: v.seo.thumbnails, chosen_thumb: 0, translations: { en: { title: 'X', description: robotOld } }, shorts: [{ title: 'Short 1 #Shorts', description: `Pehli Short.\n${titles[0]}\nMusic: "Purana Track" by Kevin MacLeod (incompetech.com)\n#Shorts #A` }, { title: 'Short 2 #Shorts', description: `Doosri Short.\n${titles[0]}\n#Shorts #A` }] };
    const oldVideo = { ...v, seo: oldSeo, render: { ...v.render, music_credit: NEW } };
    if (v.render.shorts.length < 2 || chapters.split('\n').length < 3) fail('check ki video ki shakal badal gayi (2+ Shorts, 3+ chapters chahiye)');
    const r = Seo.refreshSeo(oldVideo, settings, { old: oldSeo, key: K.scriptKey(oldVideo) });
    const r0 = Seo.refreshSeo({ ...oldVideo, render: { ...oldVideo.render, music_credit: '' } }, settings, { old: oldSeo, key: K.scriptKey(oldVideo) });
    const sh = [...r.shorts.slice(0, 2), ...r0.shorts.slice(0, 2)].map((x) => x.description).join(' || '); // (baqi Shorts ka rakha hua matn nahi: saada matn)
    if (sh !== [`Pehli Short.\n${titles[1]}\n${NEW}\n#Shorts #A`, `Doosri Short.\n${titles[1]}\n${NEW}\n#Shorts #A`, `Pehli Short.\n${titles[1]}\n#Shorts #A`, `Doosri Short.\n${titles[1]}\n#Shorts #A`].join(' || ')) fail(`purane record ke Shorts ka matn:\n${sh}`);
    if (!r.description.includes(`\n${chapters}\n`) || /59:00/.test(r.description) || /59:00/.test(r.translations.en.description) || r.description !== r.auto_description) fail(`purane record ke robot wale chapters naye nahi hue:\n${r.description}`);

    // ---- A:owner-edits ke Shorts wala jor (lib/seokeep.js shortLines) — choose route aur refreshSeo dono isi se
    const sl = [K.shortLines('Matn\nA - B\n#Shorts', { olds: ['A - B'], title: 'C - D' }), K.shortLines('Matn\nA - B\nMusic: x\n#Shorts', { olds: ['Z'], title: 'C - D' }), K.shortLines('Matn\n#Shorts', { credit: 'Music: y' }), K.shortLines(undefined, { olds: ['A'], title: 'B' })].join(' || ');
    if (sl !== 'Matn\nC - D\n#Shorts || Matn\nA - B\nMusic: x\n#Shorts || Matn\nMusic: y\n#Shorts || ') fail(`shortLines ghalat: ${sl}`);

    // ---- B:seo/R3: Wikimedia ke credits poore (beech se nahi katte), kul 1,400 huroof tak
    const many = Array.from({ length: 60 }, (_, i) => `Tasveer ${i} — Banane Wala Naam ${i}, CC BY-SA 4.0`);
    const pl = T.creditsBlock({ video: { visuals: { photo_credits: many } } }).split('\n').find((l) => l.startsWith('Photos (Wikimedia Commons): ')) || '';
    const shown = pl.slice('Photos (Wikimedia Commons): '.length).split(' · ');
    if (shown.some((c, i) => c !== many[i]) || shown.length < 20 || shown.length === many.length || pl.length > 1400 + 28 || !T.creditsBlock({ video: { visuals: { photo_credits: many.slice(0, 3) } } }).includes(many.slice(0, 3).join(' · '))) fail(`photo credits: ${shown.length} poore, aakhri "${shown[shown.length - 1]}"`);

    // ---- B:seo/R4: record mein lines ginti hai — zyada lines wali cheez pehle; ek line wala naam tag nahi
    const climate = { idea: { title_roman: 'Sardi Kahan Gayi?', title_en: 'Where did winter go?' }, script: { title_working: 'Sardi Kahan Gayi?' }, visuals: { subjects: [{ name: 'Imran Khan', kind: 'person', lines: 1 }, { name: 'Lahore', kind: 'place', lines: 3 }, { name: 'Pakistan Floods 2022', kind: 'event', lines: 14 }, { name: 'Indus River', kind: 'place', lines: 6 }] } };
    const seeds = Sg.seedsFor(climate);
    const tg = T.tags({ d: { main_phrase: 'sardi kahan gayi' }, video: climate, settings: { channel: { name: 'Sad e Alvi' } } }).join(' | ');
    if (seeds[3] !== 'pakistan floods 2022' || seeds.indexOf('indus river') < seeds.indexOf('pakistan floods 2022') || seeds.indexOf('lahore') < seeds.indexOf('indus river') || seeds.includes('imran khan') || tg !== 'sardi kahan gayi | Pakistan Floods 2022 | Indus River | Lahore | Sad e Alvi') fail(`subjects ki ginti: seeds ${seeds.join(' | ')} · tags ${tg}`);

    // ---- B:seo/R6: thumbnail ke lafz / manzar object ki shakal mein → un ka matn, "[object Object]" nahi; list na ho to throw nahi
    answer = (data) => ({ ...data, thumb_texts: [{ text: 'RAAT KA RAAZ' }, { recipe: 'ARROW', text: 'YEH KYA THA?' }], thumb_scenes: [{ recipe: 'FACE', scene: 'A terrified fisherman holds a lantern on a dark beach' }, 'A glowing wreck under the sea, three small people with torches'] });
    const r6 = await Seo.seoStep({ ...v, seo: null }, settings, {});
    answer = (data) => ({ ...data, thumb_texts: 'EK STRING', thumb_scenes: 'bhi string' });
    const r6b = await Seo.seoStep({ ...v, seo: null }, settings, {});
    if (r6.thumbnails.map((t) => t.text).join(' | ') !== `RAAT KA RAAZ | YEH KYA THA? | ${spare}` || r6b.by || r6b.thumbnails.some((t) => t.text !== spare)) fail(`object wale lafz: ${r6.thumbnails.map((t) => t.text).join(' | ')}`);
    answer = null;

    // ---- B:seo/R7 aur R8: "10 Sab Se …" ke lafz; badle hue title par idea ki ginti thumbnail par nahi
    const w7 = [Seo.listWords('', 10, ['Duniya Ke 10 Sab Se Zehreelay Janwar']), Seo.listWords('BAHUT HI ZYADA LAMBE LAFZ YAHAN', 10, ['Duniya Ke 10 Sab Se Zehreelay Janwar - Top 10']), Seo.listWords('', 5, ['Pakistan Ki 5 Khaufnak Jagahein'])].join(' | ');
    const laws = (changed) => ({ idea: { title_roman: 'Duniya Ke 7 Sab Se Ajeeb Qanoon', title_en: '7 Strangest Laws in the World', category: 'gk' }, script: { title_working: changed ? 'Ajeeb Qanoon Jin Ki Wajah Thi' : 'Duniya Ke 7 Sab Se Ajeeb Qanoon', title_changed: changed, lines: Array.from({ length: 20 }, (_, i) => ({ id: `L${i + 1}` })) }, visuals: { subjects: [{ name: 'Singapore', kind: 'place', lines: 4 }, { name: 'North Korea', kind: 'place', lines: 4 }, { name: 'Venice', kind: 'place', lines: 4 }], lines: [] } });
    const counts = [Seo.listInfo(laws(false))?.count || 0, Seo.listInfo(laws(true))?.count || 0].join();
    if (w7 !== 'ZEHREELAY JANWAR | ZEHREELAY JANWAR | KHAUFNAK JAGAHEIN' || counts !== '7,0') fail(`list ke lafz / badla hua title: ${w7} · ${counts}`);
  } finally {
    mock.llm = realLlm;
    console.log = realLog;
  }
  await apiCall('DELETE', `/api/videos/${id}`);
  console.log('seo round2: AI na chale to nayi video ka SEO script se (by fallback, ek KHABARDAR) aur video ready, baad mein AI wala; Rewrite script + AI nakam = nayi script ka saada SEO; koi / hatayi hui tasveer wali thumbnail = naya SEO; purane record ke Shorts aur chapters; Shorts mein chuna hua title; SEO bante waqt chunao 409; credits poore; subjects ki ginti; insaan AI manzar mein nahi; object wale lafz; "SAB SE"; badla hua title');
}

/**
 * Render ki teen baatein (2026-12-14 ki pre-flight jaanch, fix/render-preflight). ffmpeg, network aur GitHub yahan nakli.
 *   R1  Short ki 56 sec ki had: pehli line jo na samaye wahin Short khatam — baad ki chhoti line, ya na boli gayi line ki
 *       mohar, beech ki line phalang kar nahi aati.
 *   R2  awaaz ki file na utre: dobara maangi jati hai (VOICE_RETRY); phir bhi do se zyada boli jane wali lines (ya
 *       chhoti video ka paanchwa hissa) khamosh hon to render ruk jata hai, ek do hon to KHABARDAR aur render record par
 *       `silent` (dashboard aur "ready" ka paigham). Akeli Short ek khamosh line par bhi rukti hai.
 *   R3/R4  12-14 se pehle ki videos (awaaz purane Vercel Blob mein, har link 403): "Re-render", "Replace clip" aur wahi
 *       awaaz wala "Redo voice" — dashboard ki API record "queued" karne se pehle 409 deti hai (koi job nahi), aur robot
 *       ki peeche wali rok record chhoone se pehle inkaar karti hai (dashboard ne jo "queued" kiya tha woh pehle jaisa).
 *   (2026-12-15: doosri jaanch ke chaar nuqte — Redo voice, khamosh lines ka nishan aur hadd, API ki rok, akeli Short.)
 */
async function renderPreflight(S, run, id) {
  const R = require('../worker/lib/render');
  const F = require('../worker/lib/ffmpeg');
  const Fl = require('../worker/lib/files');
  const GHS = require('../worker/lib/ghstore');
  const Sys = require('../worker/lib/system');
  const thumb = require('../worker/lib/thumb');
  const cp = require('child_process');
  const fail = (m) => {
    throw new Error(`render preflight: ${m}`);
  };
  const G = require('../worker/lib/guards');
  const keep = { run: F.run, probe: F.probe, need: F.need, fonts: F.fonts, available: F.available, font: thumb.displayFontFile, fetch: global.fetch, signed: GHS.signedUrl, canRead: GHS.canRead, wait: R.VOICE_RETRY.wait, log: console.log, spawn: cp.spawn, renderVideo: R.renderVideo, renderShort: R.renderShort, frameAt: R.frameAt };
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dx-preflight-'));
  const said = [];
  let runs = [];
  let copy = null;
  try {
    console.log = (...a) => said.push(a.join(' '));
    R.VOICE_RETRY.wait = 1;
    F.run = async (args) => (runs.push(args), '');
    F.probe = async () => ({ dur: 0 });

    // ---- R1: chhe lines 45.6s, saatvi 10.5s (56.1 > 56: nahi samati), aathvi 6s (51.6 par samati thi) → Short L1–L6
    const line = (lid, sec) => ({ id: lid, section: 'body', audio_dur: sec - 0.2, gap: 0.2, srcs: [{ kind: 'none' }], afile: `${lid}.mp3`, text_roman: `Line ${lid}`, text_ur: `Line ${lid}` });
    const six = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].map((x) => line(x, 7.6));
    const stampRow = { id: 'S-L7', section: 'body', stamp: { claim: 'X', verdict: 'sach' }, hold: 3, srcs: [{ kind: 'none' }], text_roman: '', text_ur: '' };
    const fonts = { dir: tmp, bold: '', boldFamily: 'DejaVu Sans', urdu: '', urduFamily: 'Noto Nastaliq Urdu', fxFamily: 'DejaVu Sans', fxAnton: false };
    const short = async (assets) => {
      runs = [];
      const s = await R.renderShort(tmp, { assets, timeline: [], seg: { from: assets[0].id, to: assets[assets.length - 1].id, hook: 'Hook' }, brand: { name: 'Check', captions: 'roman' }, logo: '', fonts, index: 9, music: null });
      const voice = runs.find((a) => a[a.length - 1] === 's9_voice.m4a') || [];
      return `${s.lines.join(',')} | ${voice.filter((x) => /\.mp3$/.test(x)).join(',')}`;
    };
    const first6 = 'L1,L2,L3,L4,L5,L6 | L1.mp3,L2.mp3,L3.mp3,L4.mp3,L5.mp3,L6.mp3';
    const jump = await short([...six, line('L7', 10.5), line('L8', 6)]);
    const stamp = await short([...six, line('L7', 10.5), stampRow, line('L8', 6)]);
    const fits = await short([...six.slice(0, 5), line('L7', 10.5), line('L8', 6)]); // 38 + 10.5 + 6 = 54.5: sab
    if (jump !== first6 || stamp !== first6) fail(`Short ne beech ki line phalangi: "${jump}" / mohar ke saath "${stamp}"`);
    if (fits !== 'L1,L2,L3,L4,L5,L7,L8 | L1.mp3,L2.mp3,L3.mp3,L4.mp3,L5.mp3,L7.mp3,L8.mp3') fail(`56 sec mein aane wali Short se line kat gayi: ${fits}`);

    // ---- R2 (a) dobara maangna: L2 doosri dafa mein utarti hai, L3 teen dafa ke baad bhi nahi; utri hui, mohar aur
    //      bina link wali line ko dobara nahi maanga jata
    const tries = {};
    const get = async (url, file) => {
      tries[url] = (tries[url] || 0) + 1;
      if (url === 'u2' && tries[url] >= 2) return file;
      throw new Error(`nakli 503 ${url}`);
    };
    const rows = [{ id: 'L1', audio_url: 'u1', afile: 'a0.mp3' }, { id: 'L2', audio_url: 'u2', afile: null }, { id: 'L3', audio_url: 'u3', afile: null }, { ...stampRow, afile: null }, { id: 'L4', afile: null }];
    said.length = 0;
    await R.refetchVoice(tmp, rows, get);
    if (JSON.stringify(tries) !== '{"u2":2,"u3":3}' || rows.map((r) => r.afile || '-').join() !== 'a0.mp3,v_L2.mp3,-,-,-') fail(`awaaz dobara maangna ghalat: ${JSON.stringify(tries)} ${rows.map((r) => r.afile)}`);
    if (!said.some((x) => x.includes('awaaz ki 2 file pehli dafa nahi utri thi — dobara maangne par 1 utar gayi, 1 nahi (L3) — pehli wajah: nakli 503 u3'))) fail(`dobara maangne ki log line nahi: ${said.join(' | ')}`);
    // fetchAssets khud dobara maangta hai (asli raasta: laptop ki file, ek hai ek nahi)
    fs.writeFileSync(path.join(tmp, 'have.mp3'), 'awaaz');
    said.length = 0;
    const got = await R.fetchAssets(path.join(tmp, 'dl'), [{ id: 'L1', audio_url: path.join(tmp, 'have.mp3'), shots: [] }, { id: 'L2', audio_url: path.join(tmp, 'nahi-hai.mp3'), shots: [] }]);
    if (!got[0].afile || got[1].afile !== null || !said.some((x) => x.includes('awaaz ki 1 file pehli dafa nahi utri thi — dobara maangne par 0 utar gayi, 1 nahi (L2)'))) fail(`fetchAssets ne awaaz dobara nahi maangi: ${got.map((a) => a.afile)} | ${said.join(' | ')}`);

    // ---- R2 (b) kab rukna hai (2026-12-15, doosri jaanch): lambi video do khamosh lines tak banti hai (R.SILENT_MAX),
    //      teesri par rukti hai — lines door door hon to bhi (60 mein 3), mohar beech mein ho to bhi; chhoti video paanchwe
    //      hisse se zyada par. Akeli Short (allow 0) ek par bhi.
    const set = (n, miss, at = -1) => {
      const list = Array.from({ length: n }, (_, i) => ({ id: `L${i + 1}`, audio_url: `u${i + 1}`, afile: miss.includes(i + 1) ? null : `f${i + 1}.mp3` }));
      if (at >= 0) list.splice(at, 0, { ...stampRow, afile: null });
      return list;
    };
    const holes = (list, opt) => {
      try {
        return `chali:${R.voiceHoles(list, opt).map((a) => a.id).join(',')}`;
      } catch (e) {
        return e.user ? `ruki:${e.message}` : `ghalti:${e.message}`;
      }
    };
    said.length = 0;
    const asShort = { allow: 0, noun: 'Short' };
    const cases = [holes(set(10, [4])), holes(set(10, [2, 7])), holes(set(10, [2, 5, 8])), holes(set(20, [5, 6, 7])), holes(set(20, [5, 6, 7], 6)), holes(set(60, [5, 30, 55])), holes(set(60, [5, 55])), holes([{ id: 'L1', afile: null }, { id: 'L2', afile: null }, { id: 'L3', audio_url: 'u3', afile: 'f3.mp3' }]), holes([]), holes(set(4, [2])), holes(set(13, [7]), asShort), holes(set(13, []), asShort)];
    const short5 = cases.map((c) => c.split(':')[0] + (c.startsWith('chali') ? `:${c.split(':')[1]}` : '')).join(' ');
    if (R.SILENT_MAX !== 2 || short5 !== 'chali:L4 chali:L2,L7 ruki ruki ruki ruki chali:L5,L55 chali: chali: ruki ruki chali:') fail(`khamosh lines ka faisla ghalat: ${cases.join(' /// ')}`);
    if (!/Awaaz ki 3 files \(10 lines mein se: L2, L5, L8\) storage se teen dafa/.test(cases[2]) || !/Video mein yeh jumle khamosh hote, is liye nahi banayi gayi/.test(cases[2]) || !/Awaaz ki 3 files \(60 lines mein se: L5, L30, L55\)/.test(cases[5]) || !/dobara paise nahi lagenge: thori der baad "Retry" dabayein/.test(cases[2])) fail(`rukne ki wajah saaf nahi: ${cases[2]} / ${cases[5]}`);
    if (!/^ruki:Awaaz ki 1 file \(13 lines mein se: L7\) storage se teen dafa dobara maangne par bhi nahi utri\. Short mein yeh jumla khamosh hota/.test(cases[10])) fail(`Short ki khamosh line ki wajah saaf nahi: ${cases[10]}`);
    if (!said.some((x) => x.includes('render: KHABARDAR — L4 ki awaaz nahi utri')) || said.filter((x) => x.includes('KHABARDAR')).length !== 5) fail(`ek aadh khamosh line ki KHABARDAR nahi: ${said.join(' | ')}`);
    // renderVideo mein: files utarne (aur dobara maangne) ke foran baad ruk jata hai — ek bhi shot nahi banta
    F.need = () => {};
    F.fonts = async () => ({ ...fonts });
    thumb.displayFontFile = async () => '';
    runs = [];
    const silent = Array.from({ length: 5 }, (_, i) => ({ id: `L${i + 1}`, section: 'body', audio_url: path.join(tmp, `gum-${i + 1}.mp3`), audio_dur: 4, shots: [], text_roman: 'x', text_ur: 'x' }));
    const stopped = await R.renderVideo(path.join(tmp, 'rv'), silent, { logoFile: '', music: false, captions: 'none', name: 'Check' }).then(() => 'video ban gayi', (e) => e.message);
    if (!/^Awaaz ki 5 files \(5 lines mein se: L1, L2, L3, L4, L5\)/.test(stopped) || runs.length) fail(`awaaz ke baghair renderVideo nahi ruka: ${stopped} (ffmpeg ${runs.length} dafa)`);

    // ---- R2 (c) ek khamosh line: video banti hai aur renderVideo us ka id deta hai (silent) — renderAll use render record
    //      mein rakhta hai (neeche, R3/R4 se pehle), dashboard aur "ready" ka paigham wahin se parhte hain
    runs = [];
    said.length = 0;
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `L${i + 1}`, section: 'body', audio_url: path.join(tmp, i === 3 ? 'gum-L4.mp3' : 'have.mp3'), audio_dur: 3, shots: [], text_roman: 'x', text_ur: 'x' }));
    const made = await R.renderVideo(path.join(tmp, 'rv2'), ten, { logoFile: '', music: false, captions: 'none', name: 'Check', introFile: 'in.mp4', outroFile: 'out.mp4' }).then((r) => r, (e) => ({ err: e.message }));
    if (made.err || JSON.stringify(made.silent) !== '["L4"]' || !runs.length || !said.some((x) => x.includes('render: KHABARDAR — L4 ki awaaz nahi utri'))) fail(`ek khamosh line par renderVideo: ${made.err || JSON.stringify(made.silent)} (ffmpeg ${runs.length} dafa)`);

    // ---- R4 (Short) akeli Short ki ek line ki awaaz na utre: Short nahi banti, ek bhi shot nahi (pehle: khamosh jumla, "ready")
    const Short = require('../worker/steps/short');
    F.available = () => true;
    runs = [];
    const sl = Array.from({ length: 8 }, (_, i) => ({ id: `L${i + 1}`, section: i ? 'body' : 'hook', text_ur: 'x', text_roman: `Line ${i + 1}`, mood: 'calm' }));
    const shortRec = { id: 'check-short', kind: 'short', idea: { category: '' }, script: { title_working: 'Check', hook: 'CHECK', lines: sl, shorts: [{ from: 'L1', to: 'L8' }] }, audio: { lines: sl.map((l, i) => ({ id: l.id, url: path.join(tmp, i === 4 ? 'gum-short.mp3' : 'have.mp3'), dur: 3 })) }, visuals: { lines: [] } };
    const sr = await Short.render(shortRec, { video: { captions: 'roman', music: false }, channel: { logo_url: '', name: 'Check' } }).then(() => 'Short ban gayi', (e) => (e.user ? '' : 'ghalti: ') + e.message);
    if (!/^Awaaz ki 1 file \(8 lines mein se: L5\) .*Short mein yeh jumla khamosh hota/.test(sr) || runs.some((a) => a.some((x) => /^ssolo_/.test(String(x))))) fail(`akeli Short khamosh line ke saath: "${sr}"`);
    F.available = keep.available;

    // ---- R3/R4 (a) chhoti jaanch (files.peekUrl): Blob ka 403 / pehla byte, network ki ghalti = 0, laptop ki file = 0,
    //      GitHub: 302 = khuli, 404 = nahi, 403 / der = 0
    const asked = [];
    let cancelled = 0;
    global.fetch = async (url, opt = {}) => {
      asked.push(`${url} ${opt.headers?.range || ''} ${opt.signal ? 'muddat' : 'bina-muddat'}`);
      if (/blocked/.test(url)) return { ok: false, status: 403, body: null };
      if (/boom/.test(url)) throw new Error('fetch failed: ECONNRESET');
      return { ok: true, status: 206, body: { cancel: async () => cancelled++ } };
    };
    GHS.signedUrl = async (aid) => (aid === '11' ? { status: 302, url: 'https://x' } : aid === '12' ? { status: 404, url: '' } : aid === '13' ? { status: 502, url: '', gh: 403 } : new Promise(() => {}));
    const blob = (name) => `https://abc123.public.blob.vercel-storage.com/videos/x/audio/${name}`;
    const peeks = [await Fl.peekUrl(blob('L1-blocked.mp3')), await Fl.peekUrl(blob('L1.mp3')), await Fl.peekUrl(blob('boom.mp3')), await Fl.peekUrl('/files/videos/x/audio/L1.mp3'), await Fl.peekUrl('/gh/11.sig/videos/x/audio/L1.mp3'), await Fl.peekUrl('/gh/12.sig/videos/x/audio/L1.mp3'), await Fl.peekUrl('/gh/13.sig/videos/x/audio/L1.mp3'), await Fl.peekUrl('/gh/14.sig/videos/x/audio/L1.mp3', 30)].join(' ');
    if (peeks !== '403 206 0 0 200 404 0 0' || asked.length !== 3 || !asked.every((x) => x.endsWith('bytes=0-0 muddat')) || cancelled !== 1) fail(`peekUrl ghalat: ${peeks} | ${asked.join(' | ')} | cancel ${cancelled}`);

    // ---- R3/R4 (b) asli video ki naqal jis ki awaaz Blob mein hai: dashboard ka Re-render aur Replace clip
    const src = await S.getVideo(id);
    for (const old of (await S.listVideos(200)).filter((x) => x.source === 'check' && x.date === '2000-01-05')) await S.deleteVideo(old.id);
    copy = await S.createVideo({ date: '2000-01-05', idea: src.idea, source: 'check' });
    const cid = copy.id;
    const done = Object.fromEntries(run.STEPS.map((n) => [n, { status: 'done' }]));
    const sets = await S.getSettings();
    // awaaz usi narrator ki jo Settings mein hai (12-08 / 12-10 / 12-12 ki videos jaisi): "Redo voice" purani files hi rakhta
    await S.patchVideo(cid, (v) => Object.assign(v, JSON.parse(JSON.stringify({ research: src.research, script: src.script, visuals: src.visuals, render: src.render, seo: src.seo })), {
      audio: { ...src.audio, voice_id: sets.voice?.voice_id, lines: src.audio.lines.map((l) => ({ ...l, url: blob(`${l.id}-blocked.mp3`) })) },
      steps: done, status: 'ready', step: 'done', error: '',
    }));
    const look = (r) => JSON.stringify([r.status, r.step, r.error || '', r.stopped_at || '', r.steps, r.audio, r.visuals, r.render, r.seo, 'undo' in r]);
    const before = look(await S.getVideo(cid));
    const jobsDone = async () => {
      for (const j of await Sys.activeJobs()) if (j.video_id === cid) await Sys.finishJob(j.id, { ok: true });
    };
    const jobFor = async () => (await Sys.activeJobs()).some((j) => j.video_id === cid);
    cp.spawn = () => ({ unref() {} }); // API yahan robot ko alag se na chalaye
    const lid = src.visuals.lines[0].id;

    // R2 (c) ka doosra hissa: renderAll render record mein `silent` rakhta hai (renderVideo, Shorts aur frames nakli;
    // logo / intro ke link khaali, taake koi download na ho)
    said.length = 0;
    R.renderVideo = async (dir) => {
      fs.writeFileSync(path.join(dir, 'final.mp4'), 'video');
      return { final: 'final.mp4', timeline: src.script.lines.map((l, i) => ({ id: l.id, start: i * 2, end: i * 2 + 2, text_ur: l.text_ur, text_roman: l.text_roman })), introDur: 4, coldDur: 0, duration: 99, assets: [], fonts: {}, logo: null, music: null, shots: 5, silent: ['L4'] };
    };
    R.renderShort = async () => {
      throw new Error('nakli: Short nahi');
    };
    R.frameAt = async () => {
      throw new Error('nakli: frame nahi');
    };
    F.available = () => true;
    const rendered = await require('../worker/steps/render').renderAll(await S.getVideo(cid), { ...sets, channel: { ...sets.channel, logo_url: '', intro_url: '', outro_url: '' } }).then((r) => r, (e) => ({ err: e.message }));
    Object.assign(R, { renderVideo: keep.renderVideo, renderShort: keep.renderShort, frameAt: keep.frameAt });
    F.available = keep.available;
    if (rendered.err || JSON.stringify(rendered.silent) !== '["L4"]' || !said.some((x) => x.includes('KHABARDAR — 1 line khamosh (L4)'))) fail(`renderAll ne khamosh lines record mein nahi rakhin: ${rendered.err || JSON.stringify(rendered.silent)}`);
    await Fl.delFiles([rendered.final_url, rendered.srt_url]).catch(() => {});
    const ready = require('../worker/lib/notify').messages.ready;
    if (!/KHABARDAR:<\/b> L4 ki awaaz render mein nahi lagi/.test(ready({ ...src, render: { ...src.render, silent: ['L4'] } })) || /KHABARDAR/.test(ready({ ...src, render: { ...src.render, silent: [] } }))) fail('"ready" ke paigham mein khamosh lines ka zikr ghalat');

    // Kaun sa kaam purani awaaz par chalta hai (guards.onOldVoice): clips / render se haan; "Redo voice" sirf jab awaaz
    // wahi rahegi (yeh naqal: wahi narrator, model aur lafz); narrator badla ho, ya script / SEO / Retry se: nahi
    const rec0 = await S.getVideo(cid);
    const other = { ...sets, voice: { ...sets.voice, voice_id: `${sets.voice?.voice_id || ''}-doosri` } };
    const which = [['render', sets], ['visuals', sets], ['voice', sets], ['voice', other], ['script', sets], ['seo', sets], ['', sets]].map(([f, s]) => (G.onOldVoice(rec0, f, s) ? 1 : 0)).join('');
    if (which !== '1110000') fail(`purani awaaz wale kaam ghalat pehchane: ${which} (render visuals voice voice-doosri script seo retry)`);

    // (1) dashboard (API): Re-render, Redo voice (wahi awaaz) aur Replace clip — record "queued" karne se PEHLE 409 aur
    //     wajah; record waisa hi, koi job nahi (Actions ka ek minute bhi nahi), har button ki ek chhoti request
    const apiTry = (url, body) => apiCall('POST', url, body).then(() => 'chal gaya', (e) => e.message);
    asked.length = 0;
    for (const [url, body] of [[`/api/videos/${cid}/retry`, { from: 'render' }], [`/api/videos/${cid}/retry`, { from: 'voice' }], [`/api/videos/${cid}/reshoot`, { line: lid }]]) {
      const n = asked.length;
      const said409 = await apiTry(url, body);
      if (!/: 409 .*Is video ki awaaz ki files purane storage \(Vercel Blob\) mein band hain \(403\), .*Kuch nahi badla/.test(said409) || look(await S.getVideo(cid)) !== before || (await jobFor()) || asked.length !== n + 1) fail(`dashboard ne band awaaz par ${JSON.stringify(body)} queue kar diya: "${said409}" | record pehle jaisa: ${look(await S.getVideo(cid)) === before} | requests ${asked.length - n}`);
    }

    // (2) robot ki peeche wali rok (dashboard ne "queued" kiya, phir robot — jaise API ka jawab na mila ho): "Redo voice"
    //     (pehle yeh jaanch se bach kar clips dobara chunta aur tayyar video "failed" karta), Re-render, Replace clip
    const queueLike = (from) =>
      S.patchVideo(cid, (x) => {
        G.keepUndo(x);
        x.status = 'queued';
        x.error = '';
        if (from) run.STEPS.slice(run.STEPS.indexOf(from)).forEach((n) => (x.steps[n] = {}));
      });
    asked.length = 0;
    for (const [from, go] of [['voice', () => run.make(cid, { from: 'voice' })], ['render', () => run.make(cid, { from: 'render' })], ['', () => run.reshoot(cid, lid)]]) {
      const n = asked.length;
      await queueLike(from);
      const r = await go().then(() => 'ban gayi', (e) => e.message);
      if (!/^Is video ki awaaz ki files purane storage \(Vercel Blob\) mein band hain \(403\), .*Kuch nahi badla: video waisi hi hai jaisi thi/.test(r) || look(await S.getVideo(cid)) !== before || asked.length !== n + 1) fail(`robot ne band awaaz par ${from || 'reshoot'} chala diya: "${r}" | record pehle jaisa: ${look(await S.getVideo(cid)) === before} | requests ${asked.length - n}`);
    }

    // (3) GitHub par file nahi (404): robot seedha (dashboard ke baghair) clips se dobara — inkaar, record ko haath nahi.
    //     Dashboard: token files khol sakta ho to wahi 409; na khol sake (404 = "repo nazar nahi aata" bhi) to faisla robot ka
    await S.patchVideo(cid, (v) => (v.audio.lines[0].url = '/gh/12.sig/videos/x/audio/L1.mp3'));
    const gone = look(await S.getVideo(cid));
    const r3 = await run.make(cid, { from: 'visuals' }).then(() => 'video ban gayi', (e) => e.message);
    if (!/^Is video ki awaaz ki files storage mein nahi milin \(404\)/.test(r3) || /Vercel/.test(r3) || look(await S.getVideo(cid)) !== gone) fail(`GitHub par awaaz ki file nahi, phir bhi: "${r3}"`);
    GHS.canRead = async () => ({ ok: true, status: 200 });
    const a404 = await apiTry(`/api/videos/${cid}/retry`, { from: 'render' });
    if (!/: 409 .*storage mein nahi milin \(404\)/.test(a404) || look(await S.getVideo(cid)) !== gone || (await jobFor())) fail(`dashboard ne GitHub ki gum file par Re-render queue kar diya: "${a404}"`);
    GHS.canRead = async () => ({ ok: false, status: 404 });
    const aBlind = await apiTry(`/api/videos/${cid}/retry`, { from: 'render' });
    if (aBlind !== 'chal gaya' || (await S.getVideo(cid)).status !== 'queued') fail(`dashboard ka token files nahi dekh sakta, phir bhi Re-render roka: "${aBlind}"`);
    await jobsDone();
    const rBlind = await run.make(cid, { from: 'render' }).then(() => 'video ban gayi', (e) => e.message);
    if (!/storage mein nahi milin \(404\)/.test(rBlind) || look(await S.getVideo(cid)) !== gone) fail(`robot ne dashboard ke baad GitHub ki gum file par render chala diya: "${rBlind}"`);
    GHS.canRead = keep.canRead;
    // network ki ghalti / file khuli / link hi nahi: koi rok nahi, record waisa hi
    const rec = await S.getVideo(cid);
    const pass = [await run.needVoiceFiles(rec, async () => 0).then(() => 'chali', (e) => e.message), await run.needVoiceFiles(rec, async () => 206).then(() => 'chali', (e) => e.message), await run.needVoiceFiles({ ...rec, audio: { lines: [{ id: 'L1', url: '' }] } }, async () => fail('link ke baghair request gayi')).then(() => 'chali', (e) => e.message)].join(' ');
    if (pass !== 'chali chali chali' || look(await S.getVideo(cid)) !== gone) fail(`jaanch ne bila wajah roka / record badla: ${pass}`);
  } finally {
    Object.assign(F, { run: keep.run, probe: keep.probe, need: keep.need, fonts: keep.fonts, available: keep.available });
    Object.assign(R, { renderVideo: keep.renderVideo, renderShort: keep.renderShort, frameAt: keep.frameAt });
    thumb.displayFontFile = keep.font;
    global.fetch = keep.fetch;
    GHS.signedUrl = keep.signed;
    GHS.canRead = keep.canRead;
    R.VOICE_RETRY.wait = keep.wait;
    console.log = keep.log;
    cp.spawn = keep.spawn;
    if (copy) {
      for (const j of await Sys.activeJobs()) if (j.video_id === copy.id) await Sys.finishJob(j.id, { ok: true });
      await S.deleteVideo(copy.id);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('render preflight: Short pehli na samane wali line par khatam (beech ki line / mohar nahi phalangti); awaaz ki file 3 dafa dobara maangi jati hai, do se zyada khamosh lines par render rukta hai, ek do par KHABARDAR aur render.silent (dashboard, "ready"), akeli Short ek par bhi rukti hai; band Blob awaaz par Re-render / Replace clip / wahi awaaz wala Redo voice: dashboard queue karne se pehle 409, robot record chhoone se pehle inkaar, record pehle jaisa');
}

/**
 * Robot ka kaam "demo" (worker/steps/demo.js): pehle se bani asli awaaz (voicetest ki take) par asli clips + asli render.
 * Yahan Storage local hai aur ffmpeg / render nakli. Sabit yeh karna hai:
 *   (1) awaaz ki koi request ja hi nahi sakti — nakli tts aur ElevenLabs ka fetch dono yahan ghalti dete hain, demo phir bhi
 *       poora chalta hai, aur key is process se hat jati hai;
 *   (2) videos ki fehrist ("index") aur records mein kuch nahi likha jata;
 *   (3) take wahan kaat'ti hai jahan awaaz ka qadam kaat'ta (model ke diye shuru → lineModeCuts → splitTake), aur chaaron
 *       lines ki files videos/<id>/audio/ mein jati hain;
 *   (4) render ko wohi chaar lines milti hain: number ka card, shuru ka sawal nahi, mohar nahi; naqsha AI se nahi poochha
 *       jata; rakhi hui file intro / outro ke baghair wala hissa hai;
 *   (5) files na hon, take kisi aur jumlon ki ho ya "from" ghalat ho to kuch banne se pehle saaf inkaar.
 */
async function demoAction() {
  const D = require('../worker/steps/demo');
  const VT = require('../worker/steps/voicetest');
  const Files = require('../worker/lib/files');
  const F = require('../worker/lib/ffmpeg');
  const R = require('../worker/lib/render');
  const S = require('../worker/lib/state');
  const mock = require('../worker/lib/mock');
  const { db } = require('../worker/lib/db');
  const { KEY_ENV, LOCAL_DIR } = require('../worker/lib/core');
  const fail = (m) => {
    throw new Error(`demo: ${m}`);
  };
  const keep = { need: F.need, probe: F.probe, run: F.run, render: R.renderVideo, tts: mock.tts, llm: mock.llm, fetch: global.fetch, log: console.log, key: process.env[KEY_ENV.eleven] };
  const said = [];
  const ran = [];
  const kinds = [];
  const net = [];
  const made = [];
  let voice = 0;
  let seen = null;
  const stored = async (prefix) => (await Files.listFiles(prefix)).map((f) => `${f.path}:${f.size}`).sort();
  const indexNow = async () => JSON.stringify([await db.get('index', []), (await db.keys('video:')).sort()]);
  const tryDemo = (opt) => D.demo(opt).then((out) => (made.push(out.id), { out }), (err) => ({ err }));
  // Storage mein voicetest ki take aur us ka jawab — asli test (2026-12-14) ke number: model ke shuru 4.376 / 8.885 / 11.694
  const inputs = VT.plan('eleven_v4').A.inputs;
  const starts = [0, 4.376, 8.885, 11.694];
  const answer = { voice_segments: starts.map((s, i) => ({ voice_id: 'v', start_time_seconds: s, end_time_seconds: starts[i + 1] || 14.9, dialogue_input_index: i })), alignment: null };
  const lineFiles = VT.LINES.map((l) => `previews/test-para-${l.id}.mp3`);
  const mine = [];
  const put = async (name, data, type) => mine.push(await Files.putFile(name, data, type));
  try {
    // dashboard ise shuru nahi kar sakta (sirf GitHub → Actions se, haath se): ijazat wali fehrist mein nahi
    const viaApi = await apiCall('POST', '/api/run', { action: 'demo' }).then(() => 'chal gaya', (e) => e.message);
    if (!/ 400 /.test(viaApi) || !/Ghalat action/.test(viaApi)) fail(`dashboard se demo shuru nahi hona chahiye: ${viaApi}`);
    // robot ka darwaza: `run.js --action demo --from …` isi kaam tak pohanchta hai aur "from" saath jata hai (ghalat "from" → foran inkaar)
    const child = spawnSync(process.execPath, [path.join(ROOT, 'worker', 'run.js'), '--action', 'demo', '--from', 'ek.mp3'], { cwd: ROOT, encoding: 'utf8', timeout: 60e3, env: { ...process.env, MOCK: '1', DX_ACTION: '', DX_FROM: '', DX_JOB: '' } });
    await db.update('jobs', (list) => (Array.isArray(list) ? list : []).filter((j) => j.action !== 'demo'), []);
    if (child.status !== 1 || !/FAILED: demo: input "from"/.test(child.stderr || '')) fail(`run.js ka action "demo" steps/demo.js tak nahi pohancha: exit ${child.status} ${String(child.stderr || child.error || '').slice(0, 300)}`);

    await put(D.TAKE, Buffer.alloc(4000, 1), 'audio/mpeg');
    await put(D.TAKE_JSON, JSON.stringify({ inputs, answer }), 'application/json');
    const before = await indexNow();
    process.env[KEY_ENV.eleven] = 'check-key'; // demo ise hata deta hai
    mock.tts = async () => {
      voice++;
      throw new Error('demo ne awaaz mangi');
    };
    mock.llm = async (kind, o) => (kinds.push(kind), keep.llm(kind, o));
    global.fetch = async (url) => {
      net.push(String(url).slice(0, 80));
      if (/elevenlabs/i.test(String(url))) voice++;
      throw new Error('demo ne network manga');
    };
    const durs = { 'take-L1.mp3': 14.9, 'L1.mp3': 4.38, 'L2.mp3': 4.51, 'L3.mp3': 2.81, 'L4.mp3': 3.21 };
    F.need = () => {};
    F.probe = async (file) => ({ dur: durs[path.basename(String(file))] || 0 });
    F.run = async (args, dir) => {
      ran.push(args.join(' '));
      fs.writeFileSync(path.join(dir, args[args.length - 1]), Buffer.alloc(1500, 2));
      return '';
    };
    R.renderVideo = async (dir, lines, brand) => {
      seen = { lines, brand };
      fs.writeFileSync(path.join(dir, 'main_full.mp4'), Buffer.alloc(5000, 3)); // beech ka hissa (intro / outro ke baghair)
      fs.writeFileSync(path.join(dir, 'final.mp4'), Buffer.alloc(9000, 4)); // intro + beech + outro
      return { final: 'final.mp4', body: 'main_full.mp4', timeline: [], introDur: 5, coldDur: 0, bodyDur: 15.2, duration: 30.2, assets: [], fonts: {}, logo: '', music: { title: 'Test Track', credit: 'x', file: 'm.mp3' }, shots: 4 };
    };
    console.log = (...a) => said.push(a.join(' '));

    // ---- poora kaam, voicetest ki take se
    const a = await tryDemo({});
    if (a.err) fail(`poora nahi chala: ${a.err.message}`);
    const out = a.out;
    if (voice || net.length) fail(`awaaz / network ki request gayi: tts ${voice}, fetch ${net.join(' | ')}`);
    if (process.env[KEY_ENV.eleven] !== undefined) fail('ElevenLabs ki key process mein reh gayi');
    if ((await indexNow()) !== before || (await S.getVideo(out.id)) || !/^\d{8}-demo-[0-9a-f]{4}$/.test(out.id)) fail(`videos ki fehrist / record mein kuch likha gaya (id ${out.id})`);
    const cuts = ran.filter((c) => c.includes('take-L1.mp3') && c.includes(' -ss '));
    const wantCuts = ['-ss 0.000 -to 4.376', '-ss 4.376 -to 8.885', '-ss 8.885 -to 11.694', '-ss 11.694 -to 14.900'];
    if (cuts.length !== 4 || !cuts.every((c, i) => c.includes(wantCuts[i]) && c.endsWith(`L${i + 1}.mp3`)) || !said.some((x) => /voice: take L1–L4: /.test(x))) fail(`take awaaz ke qadam ki tarah nahi kati: ${cuts.join(' | ')}`);
    // package B (2026-12-18): manzar ki AI tasveerein bhi rakhi jati hain — har line ki ek (videos/<id>/scenes/<line>-1.jpg, size nakli tasveer ka)
    const all = await stored(`videos/${out.id}/`);
    const sceneFiles = all.filter((x) => /\/scenes\//.test(x));
    const files = all.filter((x) => !/\/scenes\//.test(x));
    const wantFiles = [...VT.LINES.map((l) => `videos/${out.id}/audio/${l.id}.mp3:1500`), `videos/${out.id}/final.mp4:5000`].sort();
    if (sceneFiles.map((x) => x.replace(/:\d+$/, '')).join() !== VT.LINES.map((l) => `videos/${out.id}/scenes/${l.id}-1.jpg`).join() || sceneFiles.some((x) => !(Number(x.split(':').pop()) > 100))) fail(`manzar ki tasveerein ghalat: ${sceneFiles.join(', ')}`);
    if (JSON.stringify(files) !== JSON.stringify(wantFiles)) fail(`rakhi hui files ghalat (final.mp4 = intro / outro ke baghair wala hissa, 5000 bytes): ${files.join(', ')}`);
    const L = seen?.lines || [];
    if (L.map((l) => l.id).join() !== 'L1,L2,L3,L4' || L.some((l) => l.cold || l.big || l.stamp || !l.audio_url || !(l.audio_dur > 0) || !l.text_roman || l.text_ur !== VT.LINES.find((x) => x.id === l.id).text_ur)) fail(`render ko ghalat lines milin: ${JSON.stringify(L.map((l) => [l.id, l.cold, l.stamp, l.audio_dur]))}`);
    if (JSON.stringify(L[3].pop) !== '{"num":"7","unit":"GHANTE","share":0.12}' || L.slice(0, 3).some((l) => l.pop)) fail(`number ka card ghalat: ${JSON.stringify(L.map((l) => l.pop))}`);
    const set = await S.getSettings(); // asli settings: logo, captions, music jaisi lagi hain waisi
    if (seen.brand.music !== (set.video.music !== false) || seen.brand.captions !== set.video.captions || seen.brand.name !== set.channel.name || seen.brand.mood !== 'epic' || !('logoFile' in seen.brand)) fail(`render ki settings ghalat: ${JSON.stringify(seen.brand)}`);
    if (kinds.some((k) => ['fx', 'seo', 'script', 'plan', 'write', 'research'].includes(k))) fail(`AI se woh poochha gaya jo demo mein nahi poochhna: ${kinds.join(', ')}`);
    if (out.duration !== 15.2 || out.whole !== true || !/^\/files\/videos\/.+\/final\.mp4/.test(out.final_url) || !said.some((x) => x.includes(`demo: video tayar — ${out.final_url}`))) fail(`nateeja / log ki line ghalat: ${JSON.stringify(out)}`);

    // ---- "from": char line files, jaisi hain waisi (kaat nahi)
    for (const f of lineFiles) await put(f, Buffer.alloc(1800, 5), 'audio/mpeg');
    ran.length = 0;
    const b = await tryDemo({ from: ` ${lineFiles.slice(0, 2).join(',')} , /${lineFiles.slice(2).join(',')}` });
    if (b.err || ran.some((c) => c.includes(' -ss ')) || (await stored(`videos/${b.out.id}/audio/`)).join() !== VT.LINES.map((l) => `videos/${b.out.id}/audio/${l.id}.mp3:1800`).sort().join() || b.out.cut !== null) fail(`"from" wali line files jaisi hain waisi nahi lagin: ${b.err ? b.err.message : ran.join(' | ')}`);

    // ---- inkaar, kuch banne se pehle: "from" ghalat (ginti / mp3 nahi), file nahi, take kisi aur jumlon ki, jawab ki file nahi
    const filesBefore = (await stored('videos/')).length;
    const refuse = async (what, opt, status) => {
      const r = await tryDemo(opt);
      if (!r.err || r.err.status !== status || (await stored('videos/')).length !== filesBefore) fail(`${what}: ${status} ke saath rukna chahiye tha, kuch banaye baghair — ${r.err ? `${r.err.status} ${r.err.message}` : 'chal gaya'}`);
    };
    await refuse('"from" mein ek hi rasta', { from: lineFiles[0] }, 400);
    await refuse('"from" mein mp3 nahi', { from: [...lineFiles.slice(0, 3), 'previews/test-lines.json'].join(',') }, 400);
    await refuse('"from" ki file Storage mein nahi', { from: [...lineFiles.slice(0, 3), 'previews/nahi-hai.mp3'].join(',') }, 404);
    await Files.putFile(D.TAKE_JSON, JSON.stringify({ inputs: inputs.map((x) => `${x} aur`), answer }), 'application/json');
    await refuse('take kisi aur jumlon ki', {}, 409);
    await Files.putFile(D.TAKE_JSON, JSON.stringify({ inputs, answer: { voice_segments: answer.voice_segments.slice(0, 3) } }), 'application/json');
    await refuse('ek line ka waqt nahi', {}, 422);
    await Files.delFiles([mine[1]]);
    await refuse('jawab ki file Storage mein nahi', {}, 404);
    if (voice || net.length || (await indexNow()) !== before) fail(`inkaar ke raste mein awaaz / network / fehrist ko chhua gaya: tts ${voice}, fetch ${net.join(' | ')}`);
  } finally {
    Object.assign(F, { need: keep.need, probe: keep.probe, run: keep.run });
    R.renderVideo = keep.render;
    Object.assign(mock, { tts: keep.tts, llm: keep.llm });
    global.fetch = keep.fetch;
    console.log = keep.log;
    if (keep.key === undefined) delete process.env[KEY_ENV.eleven];
    else process.env[KEY_ENV.eleven] = keep.key;
    await Files.delFiles(mine).catch(() => {});
    for (const id of made) fs.rmSync(path.join(LOCAL_DIR, 'files', 'videos', id), { recursive: true, force: true });
  }
  console.log(`demo: voicetest ki take se ${made.length} demo (ek "from" wali files se) — awaaz ki koi request nahi, videos ki fehrist mein kuch nahi; ghalat input / ghayab files par inkaar`);
}

/**
 * Music ki apni copy (2026-12-17, Venona wali video bina music ke bani: incompetech.com teeno tracks par ETIMEDOUT).
 * (1) copy ho to wahi, site se nahi; (2) copy na ho to site se, phir copy rakhi jati hai; (3) copy toote to site; (4) sab
 * na milein to ek dafa ruk kar poori list dobara; (5) phir bhi kuch nahi to null (video bina music ke, jaisa pehle);
 * (6) copy rakhne ki ghalti video nahi rokti.
 */
async function musicCopy() {
  const M = require('../worker/lib/music');
  const fail = (m) => {
    throw new Error(`music ki copy: ${m}`);
  };
  const run = async ({ kept = {}, site = () => true, putFails = false, copyFails = false } = {}) => {
    const calls = { site: 0, copy: 0, put: [], wait: 0 };
    const io = {
      find: async (name) => kept[name] || '',
      download: async (url) => {
        if (/^https:\/\/incompetech\.com\//.test(url)) {
          calls.site++;
          if (!site(calls.site)) throw new Error('connection ka masla (ETIMEDOUT)');
        } else {
          calls.copy++;
          if (copyFails) throw new Error('copy toot gayi');
        }
      },
      put: async (name) => {
        if (putFails) throw new Error('storage band');
        calls.put.push(name);
      },
      wait: async () => {
        calls.wait++;
      },
    };
    const keep = console.log;
    console.log = () => {};
    try {
      return { got: await M.libraryTrack('/tmp/dx-music-check', 'suspense', io), calls };
    } finally {
      console.log = keep;
    }
  };
  const all = Object.fromEntries(M.LIB.suspense.map((t) => [M.copyPath(t), `/gh/1.x/${M.copyPath(t)}`]));
  const a = await run({ kept: all });
  if (a.got?.from !== 'copy' || a.calls.site || a.calls.put.length || !a.got.credit.includes('Kevin MacLeod')) fail(`copy hote hue site se li ya credit gaya: ${JSON.stringify(a)}`);
  const b = await run();
  if (b.got?.from !== 'site' || b.calls.put.length !== 1 || b.calls.put[0] !== M.copyPath(b.got.title) || !/^music\/[\w-]+\.mp3$/.test(b.calls.put[0])) fail(`site se aayi track ki copy nahi rakhi: ${JSON.stringify(b)}`);
  const c = await run({ kept: all, copyFails: true });
  if (c.got?.from !== 'site' || c.calls.copy !== 1 || c.calls.site !== 1 || c.calls.put.length) fail(`tooti copy ke baad site nahi: ${JSON.stringify(c)}`);
  const n = M.LIB.suspense.length;
  const d = await run({ site: (k) => k > n });
  if (d.got?.from !== 'site' || d.calls.wait !== 1 || d.calls.site !== n + 1) fail(`sab na milne par ruk kar dobara nahi: ${JSON.stringify(d)}`);
  const e = await run({ site: () => false });
  if (e.got !== null || e.calls.wait !== 1 || e.calls.site !== 2 * n) fail(`kuch na milne par null nahi (ya do se zyada chakkar): ${JSON.stringify(e)}`);
  const g = await run({ putFails: true });
  if (g.got?.from !== 'site') fail('copy na rakhi ja saki to track hi chali gayi');
  // ensureCopies: jin tracks ki copy nahi sirf woh site se, har ek ki copy; site na chale to ginti mein, ghalti nahi
  const titles = [...new Set(Object.values(M.LIB).flat())];
  const half = Object.fromEntries(titles.slice(0, 3).map((t) => [M.copyPath(t), `/gh/1.x/${M.copyPath(t)}`]));
  const ec = { site: 0, put: [] };
  const keepLog = console.log;
  console.log = () => {};
  let res;
  try {
    res = await M.ensureCopies('/tmp/dx-music-check', { find: async (n) => half[n] || '', download: async (url) => { ec.site++; if (url.includes(encodeURIComponent(titles[4]))) throw new Error('ETIMEDOUT'); }, put: async (n) => ec.put.push(n) });
  } finally {
    console.log = keepLog;
  }
  if (res.have !== 3 || res.added !== titles.length - 4 || res.failed !== 1 || ec.site !== titles.length - 3 || ec.put.includes(M.copyPath(titles[4]))) fail(`ensureCopies ghalat: ${JSON.stringify(res)} site ${ec.site}`);
  console.log('music: apni copy pehle, na ho to site aur phir copy rakhi jati hai, tooti copy par site, sab na milein to ruk kar ek dafa aur, phir bina music (jaisa pehle)');
}

/**
 * Lafz ke beech kati take ka jor (2026-12-17, malik: "2.55 min py video main phr wohi awaz katti hai"). Nakli ffmpeg:
 * siron ki khamoshi (silencedetect ki likhai) se jor ki jagah; jor wali line ke sire na kat'te hain na fade, beech mein
 * waqfa nahi, aur awaaz ki track mein dono files bina pad ke ek tukra. Naap na ho, hissa badle, line agli na ho, ya ek
 * taraf khamoshi ho to koi jor nahi.
 */
async function voiceSeams() {
  const R = require('../worker/lib/render');
  const F = require('../worker/lib/ffmpeg');
  const real = { run: F.run, probe: F.probe, log: console.log };
  const fail = (m) => {
    throw new Error(`awaaz ka jor: ${m}`);
  };
  const said = [];
  let runs = [];
  try {
    console.log = (...a) => said.push(a.join(' '));
    const durs = { 'L1.mp3': 4, 'L2.mp3': 3, 'L3.mp3': 2.5, 'L4.mp3': 3, 'L5.mp3': 2 };
    // [shuru ki khamoshi, aakhir ki khamoshi]: L2 ka aakhir aur L3 ka shuru awaaz ke andar (take lafz ke beech kati)
    const quiet = { 'L1.mp3': [0.04, 0.3], 'L2.mp3': [0.04, 0], 'L3.mp3': [0, 0.25], 'L4.mp3': [0.05, 0], 'L5.mp3': [0, 0.2] };
    const detect = (file) => {
      const [a, b] = quiet[file];
      const d = durs[file];
      return `Input #0, mp3, from '${file}':\n${a ? `[silencedetect @ 0x1] silence_start: 0\n[silencedetect @ 0x1] silence_end: ${a} | silence_duration: ${a}\n` : ''}${b ? `[silencedetect @ 0x1] silence_start: ${d - b}\n[silencedetect @ 0x1] silence_end: ${d} | silence_duration: ${b}\n` : ''}`;
    };
    let measure = true;
    F.probe = async (file) => ({ dur: durs[file] || (String(file).endsWith('_t.wav') ? durs[file.replace('_t.wav', '.mp3')] : 3) });
    F.run = async (args) => {
      runs.push(args);
      const af = args[args.indexOf('-af') + 1] || '';
      if (af.startsWith('silencedetect')) return measure ? detect(args[args.indexOf('-i') + 1]) : '';
      return '';
    };
    const mk = (ids, extra = {}) => ids.map((id) => ({ id, afile: `${id}.mp3`, audio_dur: durs[`${id}.mp3`], section: 'body1', ...(extra[id] || {}) }));
    // (1) L2 → L3 jor; L3 → L4 nahi (L3 ke aakhir mein khamoshi); L4 → L5 nahi (beech mein mohar)
    const rows = [...mk(['L1', 'L2', 'L3', 'L4']), { id: 'S-L4', stamp: { claim: 'X', verdict: 'sach' }, hold: 3 }, ...mk(['L5'])];
    await R.tidyVoice('.', rows);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    const tidyOf = (file) => (runs.find((a) => a.includes(file) && a.includes('pcm_s16le')) || [])[runs.find((a) => a.includes(file) && a.includes('pcm_s16le'))?.indexOf('-af') + 1];
    if (by.L2.seamNext !== 'L3' || ['L1', 'L3', 'L4', 'L5'].some((id) => by[id].seamNext)) fail(`jor ki jagah ghalat: ${rows.map((r) => `${r.id}:${r.seamNext || '-'}`).join(' ')}`);
    if (tidyOf('L2.mp3') !== R.tidyFilter({ start: true, end: false }) || tidyOf('L3.mp3') !== R.tidyFilter({ start: false, end: true }) || tidyOf('L1.mp3') !== R.tidyFilter() || tidyOf('L4.mp3') !== R.tidyFilter()) fail('jor wale sire bhi kate (ya baqi lines ka filter badla)');
    if (R.tidyFilter({ start: true, end: false }).includes('areverse') || R.tidyFilter({ start: false, end: true }).includes('adelay') || R.tidyFilter({ start: false, end: false }) !== 'aformat=sample_rates=44100:channel_layouts=stereo') fail('aadhe filter ghalat');
    if (!said.some((x) => x.includes('render: awaaz ke jor — 1 jagah take lafz ke beech kati thi, wahan awaaz bina waqfe seedhi judi: L2→L3'))) fail(`jor ki log line nahi: ${said.join(' / ')}`);
    R.setPauses(rows);
    if (by.L2.gap !== 0 || by.L1.gap !== R.PAUSE.line || by.L3.gap !== R.PAUSE.line) fail(`jor par waqfa: L1 ${by.L1.gap}, L2 ${by.L2.gap}, L3 ${by.L3.gap}`);
    // (2) awaaz ki track: L2 + L3 ek tukra (bina pad ke concat, phir kul lambai tak), baqi har line apni lambai tak
    runs = [];
    await R.voiceTrack('.', [{ file: 'a.wav', D: 4.2 }, { file: 'b.wav', D: 3, join: true }, { file: 'c.wav', D: 2.7 }, { file: 'd.wav', D: 3.2 }], 'v.m4a');
    const g = runs[0][runs[0].indexOf('-filter_complex') + 1];
    if (!g.includes('[j1_0][j1_1]concat=n=2:v=0:a=1,apad=whole_dur=5.700,atrim=0:5.700') || !g.includes('[0:a]aformat=sample_rates=44100:channel_layouts=stereo,apad=whole_dur=4.200') || !g.endsWith('[a0][a1][a2]concat=n=3:v=0:a=1[a]') || runs[0].filter((x) => x === '-i').length !== 4) fail(`awaaz ki track mein jor nahi: ${g}`);
    // (3) naap na ho (ffmpeg ki likhai nahi) → koi jor nahi; hissa badle (cold → main) → nahi; agli line na ho → nahi
    measure = false;
    said.length = 0;
    const r2 = mk(['L1', 'L2', 'L3']);
    await R.tidyVoice('.', r2);
    if (r2.some((r) => r.seamNext) || !said.some((x) => x.includes('siron ka naap nahi hua (pehle jaisa)'))) fail('naap ke baghair jor laga');
    measure = true;
    const r3 = mk(['L2', 'L3'], { L2: { cold: true } });
    await R.tidyVoice('.', r3);
    const r4 = mk(['L2', 'L4']);
    await R.tidyVoice('.', r4);
    if (r3.some((r) => r.seamNext) || r4.some((r) => r.seamNext)) fail('cold → main ya agli line ke baghair jor laga');
  } finally {
    F.run = real.run;
    F.probe = real.probe;
    console.log = real.log;
  }
  console.log('awaaz ka jor: take lafz ke beech kati ho (dono siron par khamoshi nahi) to woh sire nahi kat\'te, waqfa nahi, awaaz seedhi judi; naap na ho, hissa badle ya line agli na ho to nahi');
}

/**
 * Login ka naam aur audit log (2026-12-18, malik: "login mai user name bhi ho … audit log mai history track ho jyegi"):
 * naam ke baghair ya ghalat password par login nahi; APP_USERS ho to sirf us ke naam; cookie mein naam; purana (naam ke
 * baghair) token nahi chalta; har kamyab badalne wala hukm us naam ke saath audit mein; robot ka job bhi us naam ke saath.
 */
async function loginNames() {
  const api = require('../api/index.js');
  const { db } = require('../worker/lib/db');
  const crypto = require('crypto');
  const fail = (m) => {
    throw new Error(`login ka naam: ${m}`);
  };
  const keep = { pw: process.env.APP_PASSWORD, users: process.env.APP_USERS, audit: await db.get('audit') };
  const call = (method, url, body, cookie = '') => new Promise((resolve) => {
    const headers = cookie ? { cookie } : {};
    const res = { statusCode: 200, h: {}, setHeader(k, v) { res.h[k.toLowerCase()] = v; }, end(b) { resolve({ status: res.statusCode, body: JSON.parse(b || '{}'), cookie: String([].concat(res.h['set-cookie'] || [])[0] || '').split(';')[0] }); } };
    api({ method, url, headers, body: body || {} }, res);
  });
  try {
    process.env.APP_PASSWORD = 'check-pass';
    delete process.env.APP_USERS;
    await db.set('audit', []);
    if ((await call('POST', '/api/login', { password: 'check-pass' })).status !== 400) fail('naam ke baghair login hua');
    if ((await call('POST', '/api/login', { username: 'Aqeel', password: 'ghalat' })).status !== 401) fail('ghalat password par login hua');
    const ok = await call('POST', '/api/login', { username: '  Usman  ', password: 'check-pass' });
    if (ok.status !== 200 || ok.body.user !== 'Usman' || !/^dx=/.test(ok.cookie)) fail(`sahi login nahi hua: ${JSON.stringify(ok)}`);
    const st = await call('GET', '/api/state', null, ok.cookie);
    if (st.status !== 200 || st.body.me !== 'Usman' || !Array.isArray(st.body.audit)) fail(`state mein naam / audit nahi: ${st.status} ${st.body.me}`);
    // purana token (exp.sig, naam ke baghair) ab nahi chalta
    const secret = crypto.createHash('sha256').update(`dx|check-pass|${process.env.AUTH_SECRET || ''}`).digest();
    const exp = String(Date.now() + 864e5);
    const old = `dx=${exp}.${crypto.createHmac('sha256', secret).update(exp).digest('base64url')}`;
    if ((await call('GET', '/api/state', null, old)).status !== 401) fail('purana token (naam ke baghair) chal gaya');
    // badalne wala hukm audit mein us naam se
    await call('PUT', '/api/settings', { schedule: { shorts_per_video: 2 } }, ok.cookie);
    const log = (await db.get('audit')) || [];
    const has = (u, a) => log.some((x) => x.user === u && x.action === a);
    if (!has('Usman', 'login') || !has('Aqeel', 'login failed') || !has('Usman', 'settings')) fail(`audit mein ghalat: ${JSON.stringify(log.map((x) => [x.user, x.action]))}`);
    // APP_USERS: sirf us ke naam
    process.env.APP_USERS = 'Usman, Aqeel';
    if ((await call('POST', '/api/login', { username: 'Koi aur', password: 'check-pass' })).status !== 401 || (await call('POST', '/api/login', { username: 'aqeel', password: 'check-pass' })).status !== 200) fail('APP_USERS ki list nahi maani');
  } finally {
    if (keep.pw === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = keep.pw;
    if (keep.users === undefined) delete process.env.APP_USERS;
    else process.env.APP_USERS = keep.users;
    await db.set('audit', keep.audit || []);
  }
  console.log('login ka naam: naam aur password dono chahiye, APP_USERS ho to sirf us ke naam, purana token nahi, har badalne wala hukm aur login audit log mein naam ke saath');
}

const FAILS = [];
const T = async (name, fn) => { if (process.env.CHECK_ONLY && !process.env.CHECK_ONLY.split(',').some((x) => name.includes(x))) return; try { await fn(); } catch (e) { FAILS.push(`${name}: ${String(e.message).slice(0, 400)}`); console.error('FAIL', name, String(e.message).slice(0, 400)); } };
(async () => {
  // Purane tests usi din aur bina manzoori ke chalte hain (pehle jaisa); script ki manzoori aur "ek din pehle" ke apne
  // tests tools/check-flow.js mein hain (package D, 2026-12-18)
  // Is check ke bane video records aakhir mein hat jate hain (2026-12-20): pehle har run ek published Short aur 'check'
  // ka joda chhorta tha, aur 10 runs ke baad check-flow 'roz ka run N (50)' par girta tha
  const keepIds = new Set((await require('../worker/lib/state').listVideos(500)).map((x) => x.id));
  await T("require('../worker/lib/state').saveSettings({ review: { script_approva", async () => { await require('../worker/lib/state').saveSettings({ review: { script_approval: false }, schedule: { day_before: false } }); });
  await T("llmBodies()", async () => { llmBodies(); });
  await T("voiceParagraphs()", async () => { await voiceParagraphs(); });
  await T("voiceKeep()", async () => { await voiceKeep(); });
  await T("scriptLength()", async () => { await scriptLength(); }); // lambi video ki script bohat lambi ho to hisse ek dafa chhote mangwaye jate hain (kabhi kaat kar nahi)
  await T("require('./check-look').lookAll()", async () => { await require('./check-look').lookAll(); }); // naya look (package C, 2026-12-18): intro, Bismillah, outro, cards, captions, ambience, Short ka card
  await T("photoMotion()", async () => { photoMotion(); });
  // shots do ek saath (2026-12-18; tools/check-speed.js): har ffmpeg command main a7215f4 ke record jaisa
  await T("require('./check-speed').shotPool()", async () => { await require('./check-speed').shotPool(); });
  await T("videoFx()", async () => { videoFx(); });
  await T("listFx()", async () => { listFx(); });
  // Hacky Tips (2026-12-20): safety, angrezi fehrist, Shop links, angrezi sawal (tools/check-hacks.js) — purane Urdu fehrist ke tests ki jagah
  await T('check-hacks', async () => { await require('./check-hacks').all(); });
  await T("voiceJoins()", async () => { voiceJoins(); });
  // captions ki nayi shakal, Short ka hook title, Hindi subtitles (2026-12-18; tools/check-captions.js)
  await T("require('./check-captions').captionStyle()", async () => { await require('./check-captions').captionStyle(); });
  await T("require('./check-captions').shortHook()", async () => { await require('./check-captions').shortHook(); });
  await T("storageGuard()", async () => { await storageGuard(); });
  await T("ghStore()", async () => { await ghStore(); });
  await T("voiceGuards()", async () => { await voiceGuards(); });
  await T("llmFallthrough()", async () => { await llmFallthrough(); });
  await T("sceneLeftovers()", async () => { sceneLeftovers(); });
  await T("fxWithin()", async () => { await fxWithin(); });
  // clips-only visuals (2026-12-21; tools/check-clips.js) — purane AI tasveer / deeni qaide ke tests ki jagah
  await T('check-clips', async () => { await require('./check-clips').all(); });
  await T('check-langs', async () => { await require('./check-langs').all(); });
  await T('check-yt', async () => { await require('./check-yt').all(); }); // YouTube module: sync, overview, reject, 3 pages (2026-12-22)
  await T("thumbLists()", async () => { thumbLists(); });
  await T("require('./check-thumbs').heroLook()", async () => { await require('./check-thumbs').heroLook(); }); // HERO thumbnails: ek janwar, bara chehra, do tukron ke lafz (2026-12-23)
  await T("require('./check-thumbs').newLook()", async () => { await require('./check-thumbs').newLook(); }); // nayi thumbnails: frame, manzar chunna, saada pas-e-manzar (2026-12-18)
  const S = require('../worker/lib/state');
  const { todayPK } = require('../worker/lib/core');
  const run = require('../worker/run');
  const mock = require('../worker/lib/mock');
  await T("S.saveSettings({ voice: { voice_id: 'mock-narr-1', voice_name: 'Narrat", async () => { await S.saveSettings({ voice: { voice_id: 'mock-narr-1', voice_name: 'Narrator · Danish' } }); });
  const { findIdeas } = require('../worker/steps/topics');
  const pack = await findIdeas({ date: todayPK() });
  await T("console.log(`topics: ${pack.ideas.length} ideas, #1 \"${pack.ideas[0].t", async () => { console.log(`topics: ${pack.ideas.length} ideas, #1 "${pack.ideas[0].title_roman}"`); });
  const v = await S.createVideo({ date: todayPK(), idea: pack.ideas[0], source: 'check' });
  const out = await run.make(v.id);
  // Facebook / Instagram / TikTok par ek click (Deep Explorer se, 2026-12-19; tools/check-social.js): waqt, requests, haalat, dobara nahi
  await T("require('./check-social').socialFlow()", async () => { await require('./check-social').socialFlow(); });
  await T("require('./check-own').ownFlow()", async () => { await require('./check-own').ownFlow(); }); // malik ki apni script (2026-12-20)
  await T("require('./check-own').ownShortFlow()", async () => { await require('./check-own').ownShortFlow(); }); // malik ki apni likhi hui Short (2026-12-29)
  await T("require('./check-trend').trendFlow()", async () => { await require('./check-trend').trendFlow(); }); // robot khud dhoond kar banaye (2026-12-30)
  const steps = Object.entries(out.steps).map(([k, s]) => `${k}:${s.status}`).join(' ');
  await T("console.log(`make: ${out.status} | ${steps}`)", async () => { console.log(`make: ${out.status} | ${steps}`); });
  await T("console.log(`  script ${out.script.lines.length} lines · audio ${out.a", async () => { console.log(`  script ${out.script.lines.length} lines · audio ${out.audio.total_dur}s · visuals ${out.visuals.lines.filter((x) => x.url).length}/${out.visuals.lines.length} · render ${out.render.duration}s${out.render.mock ? ' (mock)' : ''} · seo ${out.seo.titles.length} titles, ${out.seo.thumbnails.length} thumbs`); });
  const state = await (async () => {
    const api = require('../api/index.js');
    return new Promise((resolve) => {
      const req = { method: 'GET', url: '/api/state', headers: {} };
      const res = { setHeader() {}, end(b) { resolve(JSON.parse(b)); } };
      api(req, res);
    });
  })();
  await T("console.log(`api/state: today.video=${state.today?.video?.id} ideas=${", async () => { console.log(`api/state: today.video=${state.today?.video?.id} ideas=${state.ideas?.ideas?.length} videos=${state.videos?.length} plan=${state.plan?.length}`); });
  if (out.status !== 'ready') FAILS.push(`make: ${out.status} ${out.error || ''}`);
  // khaas cheezein poore flow mein: naqsha record par, shuru ka sawal logo se pehle, mohar kahani ke aakhir mein
  await T('block@6806', async () => {
    const fx = out.render.fx;
    const tl = out.render.timeline;
    // nakli script (Hazrat Yusuf (AS), lib/mock.js) wahi 15 lines kai dafa dohrati hai. AI ke do number: L4 (barah bete)
    // aur L8 (ek sau gyarah ayat) — L8 naam ke card wali line hai, us par number nahi (fx.js ownCard). Mohar nahi: yeh
    // video "Islamic Myths vs Facts" ki nahi. Fehrist nahi (kahani ki category): naqshe mein items ka khaana hi nahi.
    const seen = `${fx?.by} cold=${fx?.cold?.lines} "${fx?.cold?.text}" pops=${fx?.pops?.slice(0, 5).map((p) => `${p.line}:${p.num || p.text}`)} stamps=${fx?.stamps?.map((s) => `${s.after}:${s.verdict}`)} items=${fx?.items?.map((x) => `${x.line}:${x.n}:${x.name}`)}`;
    if (seen !== 'ai cold=L1 "EK KHWAB NE RASTA BATA DIYA?" pops=L4:12 stamps= items=undefined' || 'items' in fx) throw new Error(`fx: poore flow ka naqsha ghalat: ${seen}`);
    if (tl.length !== out.script.lines.length || tl[0].start !== 0 || Math.abs(tl[1].start - (out.render.cold_dur + out.render.intro_dur)) > 0.02 || !(out.render.cold_dur > 1)) throw new Error(`fx: poore flow ka waqt ghalat: cold ${out.render.cold_dur}, intro ${out.render.intro_dur}, L2 ${tl[1].start}`);
    const FXm = require('../worker/lib/fx');
    const again = await FXm.planFx(await S.getVideo(v.id), await S.getSettings());
    if (again !== (await S.getVideo(v.id)).render.fx && JSON.stringify(again) !== JSON.stringify(fx)) throw new Error('fx: dobara render par naqsha badal gaya');
    // selftest wali script (15 lines ek dafa): fehrist nahi, mohar nahi, number sirf L4 par
    const once = await FXm.planFx({ idea: { category: 'prophets' }, script: { lines: mock.llm('script').data.lines }, research: out.research }, await S.getSettings());
    const got15 = `${once.pops.map((p) => `${p.line}:${p.num}`).join(' ')} | mohar ${once.stamps.length} | items ${'items' in once}`;
    if (got15 !== 'L4:12 | mohar 0 | items false') throw new Error(`fx: 15 lines wali nakli script (selftest) ka naqsha ghalat: ${got15}`);
    // purana naqsha (is kaam se pehle ka: v 1, "items" ke baghair) wohi rehta hai: AI se dobara nahi poochha jata (mohar aur
    // number na badlein) aur us par koi card nahi banta
    const cur = await S.getVideo(v.id);
    const { items: _none, ...old } = cur.render.fx;
    const kept = await FXm.planFx({ ...cur, render: { ...cur.render, fx: old } }, await S.getSettings());
    if (kept !== old || kept.v !== 1 || 'items' in kept || FXm.applyFx(cur.script.lines, kept).some((r) => r.item || r.tag)) throw new Error('fx: purana naqsha (v 1, items ke baghair) dobara banaya gaya, ya us par card ban gaye');
    console.log(`  fx: ${seen} | selftest wali 15 lines: ${got15} | purana naqsha (items ke baghair) wohi`);
  });
  // dobara bani video par AI tasveer na bana sake (yahan: key hi nahi) to pichhle AI thumbnails rahein, saade design un ki jagah na aayein
  await T('block@6831', async () => {
    const cur = await S.getVideo(v.id);
    const aiThumbs = [1, 2, 3].map((n) => ({ url: `/files/videos/${v.id}/thumb-${n}.jpg?v=1`, text: `HOOK ${n}`, variant: n - 1, ai: true, scene: 'x' }));
    const again = await require('../worker/steps/seo').makeSeo({ ...cur, seo: { ...cur.seo, thumbnails: aiThumbs, chosen_thumb: 2 } }, await S.getSettings());
    if (JSON.stringify(again.thumbnails) !== JSON.stringify(aiThumbs) || again.chosen_thumb !== 2) throw new Error(`seo: AI na chale to pichhle AI thumbnails nahi rahe: ${JSON.stringify(again.thumbnails)} / ${again.chosen_thumb}`);
  });
  await T("buttons(S, run, v.id, pack)", async () => { await buttons(S, run, v.id, pack); });
  await T("deadRuns(S, run)", async () => { await deadRuns(S, run); });
  await T("flowGuards(S, run, pack)", async () => { await flowGuards(S, run, pack); });
  await T("shortFlow(S, run, pack)", async () => { await shortFlow(S, run, pack); });
  await T("reviewFixes(S, run, pack)", async () => { await reviewFixes(S, run, pack); }); // azaad review ke baad ki durustiyan (awaaz ka sakht hisaab aur meter ki deri, ruki hui video, Stop ka nishan, mari hui run…)
  // roz ki run aur aaj ki ruki hui video (2026-12-14): awaaz ke baad ruki ho to nayi video NAHI (awaaz ke paise dobara
  // lagte) — wahi video wahin se, zyada se zyada do dafa; research / script par ruki ho to naya topic, jaisa pehle tha
  await T('block@6844', async () => {
    const P = run.dailyPlan;
    const paid = { status: 'failed', step: 'render', steps: { voice: { status: 'done' } }, audio: { lines: [{ id: 'L1', url: '/gh/1.x/a.mp3' }] } };
    const plans = [P(null), P({ status: 'ready' }), P({ status: 'running' }), P({ status: 'failed', step: 'script', steps: {} }), P(paid), P({ ...paid, step: 'seo', resumed: 1 }), P({ ...paid, resumed: 2 }), P({ ...paid, replaced: true }), P({ status: 'failed', step: 'voice', steps: { voice: { status: 'failed' } } }), P({ status: 'failed', step: 'visuals', steps: {}, audio: { lines: [{ id: 'L1', url: '' }] } }), P({ status: 'queued' })].join(' ');
    if (plans !== 'new skip skip new resume resume wait new resume resume new') throw new Error(`roz ki run: aaj ki video ke saath ghalat faisla: ${plans}`);
    console.log('roz ki run: awaaz ke baad ruki video wahin se dobara chalti hai (do dafa tak), nayi video aur nayi awaaz nahi; script par ruki ho to naya topic');
  });
  // dobara bani video: naya SEO na ban sake (AI masroof) to pichhla SEO rahe; pehli dafa ho to ghalti upar jaye
  const boom = () => Promise.reject(new Error('AI masroof'));
  const kept = await run.seoOrKeep({ seo: { titles: ['Purana title'], thumbnails: [] } }, boom);
  const first = await run.seoOrKeep({}, boom).then(() => 'chup', (e) => e.message);
  if (kept?.titles?.[0] !== 'Purana title' || first !== 'AI masroof') throw new Error(`seo: pichhla SEO nahi raha / pehli dafa ki ghalti chhup gayi (${JSON.stringify(kept)} | ${first})`);
  await T("seoPro(S, v.id)", async () => { await seoPro(S, v.id); }); // professional SEO + upload guide (lib/suggest.js, lib/seotext.js, lib/uploadkit.js)
  await T("seoRound2(S, run, pack)", async () => { await seoRound2(S, run, pack); }); // SEO ka doosra daur: AI na chale to script se SEO, pichhli script ka SEO kabhi nahi, Shorts ka matn, thumbnails
  await T("renderPreflight(S, run, v.id)", async () => { await renderPreflight(S, run, v.id); }); // Short ki had, awaaz ki file na utre, band Blob awaaz par Re-render / Replace clip
  await T("storage(S, run, v.id)", async () => { await storage(S, run, v.id); });
  await T("demoAction()", async () => { await demoAction(); });
  await T("musicCopy()", async () => { await musicCopy(); });
  await T("voiceSeams()", async () => { await voiceSeams(); });
  await T("loginNames()", async () => { await loginNames(); });
  // title ka wada narration mein + Hindi naamon ki likhai (2026-12-18; tools/check-seo2.js)
  await T("require('./check-seo2').titleMatch()", async () => { await require('./check-seo2').titleMatch(); });
  // Settings → Keys, script ki manzoori, ek din pehle, upload guide, polling (2026-12-18; tools/check-flow.js)
  await T("require('./check-flow').all()", async () => { await require('./check-flow').all(); });
  const St = require('../worker/lib/state');
  const made = (await St.listVideos(500)).filter((x) => !keepIds.has(x.id));
  for (const x of made) await St.deleteVideo(x.id).catch(() => {});
  await T("console.log(`safai: is check ke ${made.length} video records hata diye", async () => { console.log(`safai: is check ke ${made.length} video records hata diye`); });
  if (FAILS.length) { console.error(`\nCHECK FAILED: ${FAILS.length} hisse\n` + FAILS.map((x) => ' - ' + x).join('\n')); process.exit(1); }
  console.log('CHECK OK');
})().catch((e) => {
  console.error('CHECK FAILED', e.message);
  console.error(e.stack);
  process.exit(1);
});
