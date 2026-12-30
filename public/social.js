'use strict';
/**
 * public/social.js — Facebook, Instagram aur TikTok ke apne apne pages (malik 2026-12-23: "teeno chezein aik he ander
 * mujhe confuse kr rhi … social k ander teeno alg alg kro … usi k color use krna jaisy youtube ka kiya"). Pehle ek hi
 * "Social" page tha (app.js renderSocial, ab kahin nahi dikhta; purana #social link #facebook kholta hai).
 * Har page: account (Connect), ginti, har post ki line (kab, kya, haal, views, link), aur comments (Facebook / Instagram).
 * Data: state.social = /api/social/overview (uploads, comments, totals), state.data.social = accounts / apps / callback.
 * Setup ke qadam teeno platforms ke ek hi page par: #smsetup "Social setup" (malik 2026-12-23: "ya teeno setup mai daldo
 * yaha bs connect ho"). Platform ke page par juda na ho to sirf Connect (keys na hon to Setup ka link).
 * Look: YouTube module ke white cards (.yts-*), har platform ka apna rang (style.css "Social platform pages").
 */
const SM = {
  facebook: { id: 'facebook', name: 'Facebook', cls: 'sm-fb', icon: 'fb', which: 'meta', what: 'Long videos aur Shorts (Reels)' },
  instagram: { id: 'instagram', name: 'Instagram', cls: 'sm-ig', icon: 'ig', which: 'meta', what: 'Shorts, Reels ban kar' },
  tiktok: { id: 'tiktok', name: 'TikTok', cls: 'sm-tt', icon: 'tt', which: 'tiktok', what: 'Shorts' },
};
const SM_VIEWS = Object.keys(SM);
const isSmView = (v) => SM_VIEWS.includes(v);

const smNY = (iso) => new Date(iso).toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
const smWhen = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });

/** Post ka haal → [chip ka rang, lafz] */
function smState(r, now = Date.now() + (state.skew || 0)) {
  if (r.status === 'failed') return ['bad', 'Failed'];
  if (r.status === 'draft') return ['warn', 'In TikTok inbox'];
  if (r.status === 'working') return ['sched', 'Uploading'];
  if (r.status === 'prepared') return ['sched', 'Ready to post'];
  if (['posted', 'done'].includes(r.status) || r.live || (r.status === 'scheduled' && Date.parse(r.at) <= now)) return ['ok', 'Posted'];
  if (r.status === 'scheduled') return ['sched', 'Scheduled'];
  return ['', 'Waiting'];
}

/** Juda na ho to platform ke page par sirf yeh: Connect (keys na hon to band button + Setup ka link). Qadam #smsetup par. */
function smConnectCard(p, d) {
  const S = d.social || {};
  const apps = S.apps || {};
  const acc = S.accounts || {};
  const can = p.which === 'meta' ? apps.meta : apps.tiktok;
  const ig = acc.instagram || {};
  const why = p.id === 'instagram' && acc.facebook?.connected && !ig.connected ? ig.why || 'Instagram ko Professional account bana kar apne Facebook Page se jorein, phir Reconnect.' : '';
  const btn = can
    ? `<a class="btn sm-primary" href="/api/social/${p.which}/start">${ico('plug')}Connect ${p.which === 'meta' ? 'Facebook & Instagram' : 'TikTok'}</a>`
    : `<button type="button" class="btn" disabled>${ico('plug')}Connect</button><a class="btn ghost" href="#smsetup">Open Social setup</a>`;
  const desc = why || (can ? 'Connect dabayein aur apna account chunein — phir har Approve ke saath video yahan bhi khud jayegi.' : 'Pehle Social setup ke qadam poore karein, phir yahan Connect.');
  return `<section class="yts-card sm-connect"><div class="yts-card-head"><div><h3>${esc(p.name)} abhi juda nahi</h3><div class="desc">${esc(desc)}</div></div></div>
    <div class="row">${btn}</div></section>`;
}

/** #smsetup — Facebook, Instagram, TikTok ke ek dafa ke qadam (YouTube setup jaisa: har poore qadam par sabz nishan). */
function renderSmSetup(d) {
  const S = d.social || {};
  const apps = S.apps || {};
  const acc = S.accounts || {};
  const fb = acc.facebook || {};
  const ig = acc.instagram || {};
  const tt = acc.tiktok || {};
  const full = (u) => (String(u || '').startsWith('/') ? location.origin + u : u);
  const link = (href, label) => `<a class="btn sm ghost" href="${href}" target="_blank" rel="noopener">${label}${ico('ext', 'sm')}</a>`;
  const copy = (label, u) => `<div class="sm-copy"><span class="lbl">${esc(label)}</span><code>${esc(u)}</code>${copyBtn('Copy', u)}</div>`;
  const links = (which) => copy('Redirect link', full(S.callback?.[which] || `/api/social/${which}/callback`)) + copy('Privacy Policy', full('/privacy.html')) + copy('Terms of Service', full('/terms.html'));
  const keysOk = (ok, names) => `<div class="yts-check">${ok ? `${ico('check', 'sm')}Keys mil gayi` : `${ico('info', 'sm')}Abhi Keys page par ${names} nahi`}</div>`;
  const section = (p, flags, steps) => {
    const done = flags.map(Boolean);
    const next = done.indexOf(false);
    const all = next === -1;
    const items = steps.map(([title, body], i) => `<li class="yts-step ${done[i] ? 'done' : ''} ${next === i ? 'now' : ''}">
        <span class="yts-step-n">${done[i] ? ico('check') : i + 1}</span>
        <div class="yts-step-body"><h3>${esc(title)}${done[i] ? '<span class="yts-done">Done</span>' : next === i ? '<span class="yts-next">Next</span>' : ''}</h3>${body}</div></li>`).join('');
    const on = (acc[p.id] || {}).connected;
    return `<section class="sm-setup ${p.cls}"><div class="sm-setup-head"><span class="sm-logo">${ico(p.icon)}</span><h2>${esc(p.name)}</h2>${on ? ytChip(['ok', 'Connected']) : all ? '' : ytChip(['warn', 'Not connected'])}<a class="btn sm" href="#${p.id}">Open ${esc(p.name)} page</a></div>
      <ol class="yts-steps">${items}</ol></section>`;
  };
  const fbSteps = [
    ['Meta developer app', `<p>developers.facebook.com par apne Facebook account se login karein → <b>Create app</b> → qisam <b>Business</b>, naam Wild IQ. Yeh app free hai, aur yahi app Instagram bhi chalati hai.</p>
      <div class="btns">${link('https://developers.facebook.com/apps/creation/', 'Create Meta app')}</div>`],
    ['App ID and App secret', `<p>App → <b>App settings → Basic</b>: App ID aur App secret. Dono <b>Settings → Keys</b> par <code>META_APP_ID</code> aur <code>META_APP_SECRET</code> mein khud paste karein (chat mein kabhi nahi).</p>
      <div class="btns"><a class="btn sm" href="#settings/keys">${ico('plug', 'sm')}Settings → Keys</a></div>${keysOk(apps.meta, 'Meta App ID / secret')}`],
    ['Links in the app', `<p><b>Facebook Login → Settings → Valid OAuth Redirect URIs</b> mein Redirect link, aur <b>App settings → Basic</b> mein Privacy Policy + Terms of Service ke links daalein, phir Save.</p>${links('meta')}`],
    ['Facebook Page', `<p>Channel ke naam ka Facebook Page (Wild IQ) hona chahiye — videos isi Page par jayengi. Na ho to bana lein.</p>
      <div class="btns">${link('https://www.facebook.com/pages/create', 'Create Page')}</div>`],
    ['Connect', `<p><b>Facebook</b> page par "Connect Facebook & Instagram" dabayein, apna Page chunein aur saari ijazatein "Allow" karein.</p>
      <div class="btns"><a class="btn sm-primary" href="#facebook">${ico('fb', 'sm')}Go to Facebook → Connect</a></div>`],
  ];
  const igSteps = [
    ['Same Meta app', '<p>Instagram ke liye nayi app ya naye keys nahi chahiye — upar Facebook wali Meta app (qadam 1–3) hi kaafi hai.</p>'],
    ['Professional account', '<p>Instagram app → <b>Settings → Account type and tools → Switch to professional account</b> (Creator ya Business). Reels sirf Professional account par API se jati hain.</p>'],
    ['Link to your Facebook Page', `<p>Facebook Page → <b>Settings → Linked accounts → Instagram → Connect</b>, aur Wild IQ ka Instagram chunein.</p>${fb.connected && !ig.connected && ig.why ? `<div class="yts-check bad">${ico('alert', 'sm')}${esc(ig.why)}</div>` : ''}`],
    ['Connect', `<p>Facebook aur Instagram ek saath judte hain: <b>Instagram</b> page par "Connect" dabayein (pehle se Facebook juda ho to wahan "Reconnect").</p>
      <div class="btns"><a class="btn sm-primary" href="#instagram">${ico('ig', 'sm')}Go to Instagram → Connect</a></div>`],
  ];
  const ttSteps = [
    ['TikTok developer app', `<p>developers.tiktok.com par login → <b>Manage apps → Connect an app</b>. Products mein <b>Login Kit</b> aur <b>Content Posting API</b> add karein.</p>
      <div class="btns">${link('https://developers.tiktok.com/apps/', 'TikTok developer apps')}</div>`],
    ['Client key and Client secret', `<p>App ka Client key aur Client secret <b>Settings → Keys</b> par <code>TIKTOK_CLIENT_KEY</code> aur <code>TIKTOK_CLIENT_SECRET</code> mein khud paste karein.</p>
      <div class="btns"><a class="btn sm" href="#settings/keys">${ico('plug', 'sm')}Settings → Keys</a></div>${keysOk(apps.tiktok, 'TikTok client key / secret')}`],
    ['Links in the app', `<p><b>Login Kit → Redirect URI</b> mein Redirect link, aur app ki details mein Privacy Policy + Terms of Service ke links daalein.</p>${links('tiktok')}`],
    ['Connect', `<p><b>TikTok</b> page par "Connect TikTok" dabayein aur Wild IQ ka TikTok account chunein.</p>
      <div class="btns"><a class="btn sm-primary" href="#tiktok">${ico('tt', 'sm')}Go to TikTok → Connect</a></div>`],
    ['Ask TikTok for approval', '<p>App ke page par <b>Submit for review</b>. Approval tak robot Short aap ke TikTok inbox mein draft bhejta hai (wahan "Post" dabana hota hai); approval ke baad khud post hogi.</p>'],
  ];
  const head = `<div class="page-head"><div><h1>Social setup</h1><div class="sub">Ek dafa ka kaam — upar se neeche. Phir Facebook, Instagram aur TikTok ke page par sirf Connect.</div></div></div>`;
  return `<div class="yts-page sm-page sm-setup-page">${head}<div class="yts">
    ${section(SM.facebook, [apps.meta, apps.meta, Boolean(fb.connected), Boolean(fb.connected), Boolean(fb.connected)], fbSteps)}
    ${section(SM.instagram, [apps.meta, Boolean(ig.connected), Boolean(ig.connected), Boolean(ig.connected)], igSteps)}
    ${section(SM.tiktok, [apps.tiktok, apps.tiktok, Boolean(tt.connected), Boolean(tt.connected), false], ttSteps)}
  </div></div>`;
}

function renderSm(d, view) {
  const p = SM[view];
  const acc = (d.social?.accounts || {})[p.id] || {};
  const s = state.social;
  const head = `<div class="page-head"><div><h1><span class="sm-logo">${ico(p.icon)}</span>${esc(p.name)}</h1><div class="sub">${esc(p.what)} · views, posts${p.id === 'tiktok' ? '' : ' aur comments'}</div></div><button class="btn" data-act="social-refresh">${ico('redo')}Refresh</button></div>`;
  const wrap = (body) => `<div class="yts-page sm-page ${p.cls}">${head}<div class="yts">${body}</div></div>`;
  if (!s) return wrap(state.socialErr ? `<div class="yts-note bad">${ico('alert')}<div>${esc(state.socialErr)}</div></div>` : '<section class="yts-card"><div class="muted">Loading…</div></section>');
  const rows = (s.uploads || []).filter((r) => r.platform === p.id);
  const now = Date.now() + (state.skew || 0);
  const live = rows.filter((r) => smState(r, now)[1] === 'Posted');
  const coming = rows.filter((r) => ['Scheduled', 'Waiting', 'Ready to post', 'Uploading'].includes(smState(r, now)[1]));
  const failed = rows.filter((r) => r.status === 'failed');
  const views = rows.reduce((n, r) => n + (Number(r.views) || 0), 0);
  const longN = live.filter((r) => r.piece === 'long').length;

  const bar = `<section class="yts-channel sm-account"><span class="yts-avatar sm-avatar">${ico(p.icon)}</span>
      <div class="grow"><div class="name">${esc(acc.connected ? acc.name || p.name : p.name)}</div>
        <div class="meta">${acc.connected ? ytChip(['ok', 'Connected']) : ytChip(['warn', 'Not connected'])}${p.id === 'tiktok' ? ytChip(['', 'Approval tak: inbox mein draft']) : ytChip(['ok', 'Approve ke saath khud post'])}${s.at ? `<span class="muted">Updated ${esc(ago(s.at))}</span>` : ''}</div></div>
      ${acc.connected ? `<div class="row">${p.which === 'meta' || p.id === 'tiktok' ? `<a class="btn" href="/api/social/${p.which}/start">${ico('plug')}Reconnect</a><button type="button" class="btn ghost" data-act="soc-disconnect" data-which="${p.which}">Disconnect</button>` : ''}</div>` : ''}
    </section>`;
  const stat = (label, value, sub) => `<div class="yts-stat"><div class="lbl">${label}</div><div class="num">${value}</div><div class="sub">${sub}</div></div>`;
  const stats = `<section class="yts-stats">
      ${stat('Views', fmtN(views), 'Sab posts ki ginti · din mein 3 dafa taza')}
      ${stat('Posted', fmtN(live.length), p.id === 'facebook' ? `${longN} long video · ${live.length - longN} Short${live.length - longN === 1 ? '' : 's'}` : 'Shorts')}
      ${stat('Coming up', fmtN(coming.length), 'Waqt par khud jayengi')}
      ${stat('Failed', fmtN(failed.length), failed.length ? 'Neeche Retry dabayein' : 'Sab theek')}
    </section>`;

  const action = (r) => {
    const b = (act, label, cls = '') => `<button type="button" class="btn sm ${cls}" data-act="soc-row" data-id="${esc(r.video_id)}" data-row="${esc(r.id)}" data-do="${act}">${label}</button>`;
    if (r.status === 'failed') return b('retry', 'Retry');
    if (r.status === 'draft') return b('done', 'Posted it');
    if (r.link && isHttp(r.link)) return `<a class="btn sm" href="${esc(r.link)}" target="_blank" rel="noopener">Open</a>`;
    return '';
  };
  const table = rows.length ? `<div class="yts-table-wrap"><table class="yts-table sm-table"><thead><tr><th>When (PKT)</th><th>Type</th><th>Video</th><th>Status</th><th class="num">Views</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.status === 'failed' ? 'is-bad' : ''}"><td class="c-when"><b>${esc(smWhen(r.at))}</b><small>New York ${esc(smNY(r.at))}</small></td>
        <td>${ytKind({ is_short: r.piece === 'short' })}</td>
        <td><button class="yts-vid" data-act="open-video" data-id="${esc(r.video_id)}"><span><b>${esc(r.title || r.video_id)}</b>${r.error ? `<small class="bad">${esc(String(r.error).slice(0, 140))}</small>` : r.note ? `<small>${esc(String(r.note).slice(0, 140))}</small>` : ''}</span></button></td>
        <td>${ytChip(smState(r, now))}</td><td class="num">${typeof r.views === 'number' ? fmtN(r.views) : '—'}</td><td class="c-act">${action(r)}</td></tr>`).join('')}
    </tbody></table></div>` : `<div class="muted small">Abhi ${esc(p.name)} par koi post nahi. ${acc.connected ? 'Agli video Approve karte hi yahan aayegi.' : 'Pehle upar se Connect karein.'}</div>`;
  const posts = `<section class="yts-card"><div class="yts-card-head"><div><h3>Posts</h3><div class="desc">${esc(p.what)} · naye upar</div></div></div>${table}</section>`;

  const comments = p.id === 'tiktok' ? '' : (() => {
    const list = (s.comments || []).filter((c) => c.platform === p.id);
    const open = list.filter((c) => !c.replied).length;
    return `<section class="yts-card"><div class="yts-card-head"><div><h3>Comments</h3><div class="desc">Yahin se jawab dein — AI reply se likhwa bhi sakte hain</div></div>${list.length ? ytChip(open ? ['warn', `${open} ka jawab baqi`] : ['ok', 'Sab ka jawab ho gaya']) : ''}</div>${socComments(list)}</section>`;
  })();
  const ttNote = p.id === 'tiktok' ? `<div class="yts-note">${ico('info')}<div><b>TikTok ki approval tak</b> robot Short aap ke TikTok inbox mein draft bhejta hai — wahan "Post" dabana hota hai. Approval ke baad yeh khud post hogi.</div></div>` : '';
  return wrap(`${bar}${acc.connected ? '' : smConnectCard(p, d)}${ttNote}${stats}${posts}${comments}`);
}
