/* Wild IQ Studio — YouTube module (2026-12-22, malik: "YouTube module … separate … Overview, Setup, History").
 * Teen page: #youtube (Overview), #ytsetup (Setup), #ythistory (History). Data: GET /api/youtube/overview (api ytPage).
 * Kuch bhi yahan schedule nahi hota: waqt dashboard ke schedule se (Settings → Schedule), upload sirf Approve se.
 * app.js ke saath chalta hai (esc, ico, api, toast, ask, render, state, fmtN, fmtDateTime, ampm …) — app.js se PEHLE load.
 */

const YT_TABS = [
  ['youtube', 'Overview'],
  ['ytcomments', 'Comments'],
  ['ytsetup', 'Setup'],
  ['ythistory', 'History'],
];
const YT_SOURCES = {
  YT_SEARCH: 'YouTube search', SUGGESTED: 'Suggested videos', SHORTS: 'Shorts feed', BROWSE: 'Home and browse',
  EXTERNAL: 'Other websites', PLAYLIST: 'Playlists', NOTIFICATION: 'Notifications', SUBSCRIBER: 'Subscriptions',
  YT_CHANNEL: 'Channel pages', NO_LINK_OTHER: 'Direct or unknown', END_SCREEN: 'End screens', HASHTAGS: 'Hashtag pages',
  YT_OTHER_PAGE: 'Other YouTube pages', RELATED_VIDEO: 'Related videos', SOUND_PAGE: 'Sound pages', ANNOTATION: 'Cards',
};
const YT_METRICS = [
  { id: 'views', label: 'Views', of: (d) => d.views || 0, fmt: (n) => fmtN(Math.round(n)) },
  { id: 'minutes', label: 'Watch time', of: (d) => (d.minutes || 0) / 60, fmt: (n) => `${n >= 10 ? Math.round(n) : n.toFixed(1)} h` },
  { id: 'subs', label: 'Subscribers', of: (d) => (d.gained || 0) - (d.lost || 0), fmt: (n) => `${n > 0 ? '+' : ''}${Math.round(n)}` },
];
const YT_KIND = {
  upload: ['ok', 'Upload'], test: ['ok', 'Test upload'], live: ['ok', 'Public'], comment: ['', 'Comment'], approve: ['', 'Approved'],
  reject: ['warn', 'Rejected'], connect: ['', 'Connection'], error: ['bad', 'Error'],
};

/* ---------------------------------------------------------------- helpers */
const ytTabs = (on) => `<nav class="yts-tabs" aria-label="YouTube">${YT_TABS.map(([id, label]) => `<a href="#${id}" class="${on === id ? 'on' : ''}">${label}</a>`).join('')}</nav>`;
const ytHours = (min) => {
  const h = (min || 0) / 60;
  return h >= 100 ? fmtN(Math.round(h)) : h >= 10 ? String(Math.round(h)) : h.toFixed(1);
};
const ytDur = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : '—');
/** "Tue, Dec 23 · 7:00 PM" (PKT) */
const ytSlot = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Karachi' });
  return `${day} · ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' })}`;
};
/** History ki tafseel: robot ka likha hua duniya wala waqt ("2026-12-22T23:00:00.000Z") → Pakistan ka ("Wed, Dec 23 · 4:00 AM PKT") */
const ytDetail = (t) => String(t || '').replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z/g, (m) => `${ytSlot(m)} PKT`);
const ytThumb = (v, cls = '') => `<span class="yts-thumb ${cls} ${v.is_short ? 'tall' : ''}">${v.thumb ? `<img src="${esc(v.thumb)}" alt="" loading="lazy">` : ico('film')}${v.duration ? `<i>${esc(fmtDur(v.duration))}</i>` : ''}</span>`;
const ytKind = (v) => `<span class="yts-kind ${v.is_short ? 'short' : 'long'}">${v.is_short ? 'Short' : 'Long video'}</span>`;
/** YouTube par haalat: Public / Scheduled / Private / Processing / Failed / Rejected */
function ytState(v) {
  const y = v.yt;
  if (!y) return v.rejected ? ['warn', 'Rejected'] : ['', 'Not uploaded'];
  if (y.upload === 'failed' || y.upload === 'rejected') return ['bad', y.upload === 'rejected' ? 'Rejected by YouTube' : 'Upload failed'];
  if (y.upload === 'uploaded') return ['warn', 'Processing'];
  if (y.live_at || y.privacy === 'public') return ['ok', 'Public'];
  if (v.slot && y.privacy !== 'public') return ['sched', 'Scheduled'];
  return ['', y.privacy ? y.privacy[0].toUpperCase() + y.privacy.slice(1) : 'Uploaded'];
}
const ytChip = ([k, label]) => `<span class="yts-chip ${k}"><i></i>${esc(label)}</span>`;

/* ---------------------------------------------------------------- video ka page: "YouTube details" */
// Robot YouTube par kya bhejta hai / kya bheja (worker/lib/ytmeta.js details → GET /api/videos/:id ka ytd → state.ytd).
// Malik 2026-12-23: "guide ka button bhi ni hy jisy mujhe pta chaly k youtube pr kis kis details video upload hui".
// Sirf automatic upload mein: haath se upload mein yehi kaam upload guide karti hai.
const ytNY = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
/** YouTube Studio mein video ka safha (malik 2026-12-23: thumbnail ka A/B test wahin hota hai) — youtu.be / watch link se */
function studioUrl(url) {
  const m = /youtu\.be\/([\w-]{6,})|[?&]v=([\w-]{6,})|\/shorts\/([\w-]{6,})/.exec(String(url || ''));
  const id = m && (m[1] || m[2] || m[3]);
  return id ? `https://studio.youtube.com/video/${id}/edit` : '';
}

function ytDetailsCard(v, d) {
  const y = state.ytd;
  if (!y || !['ready', 'approved', 'published'].includes(v.status)) return '';
  if (d?.settings?.youtube?.mode !== 'api' && y.mode !== 'api') return '';
  const m = y.main;
  const short = y.kind === 'short';
  const past = (iso) => Boolean(iso) && Date.parse(iso) <= Date.now();
  const chip = ([k, label]) => `<span class="ytd-chip ${k}">${esc(label)}</span>`;
  const stateOf = (p, live) => (!p.uploaded ? ['', 'Not uploaded yet'] : live || past(p.public_at) ? ['ok', 'Public'] : p.public_at ? ['sched', 'Scheduled'] : ['', 'Uploaded']);
  const whenOf = (p, live, wait) => {
    const st = stateOf(p, live);
    if (!p.uploaded) return `${chip(st)}<div class="hint">${wait}</div>`;
    if (st[1] === 'Public') return `${chip(st)}<div class="hint">${p.public_at ? `${esc(ytSlot(p.public_at))} PKT se Public hai.` : 'YouTube par Public hai.'}</div>`;
    if (!p.public_at) return chip(st);
    return `${chip(st)}<div class="hint">Abhi Private hai. YouTube isay <b>${esc(ytSlot(p.public_at))} PKT</b> (New York ${esc(ytNY(p.public_at))}) par khud Public karega.</div>`;
  };
  const row = (k, val) => `<dt>${k}</dt><dd>${val}</dd>`;
  const text = (p) => `${row('Title', esc(p.title))}${row('Description', `<pre class="ytd-pre">${esc(p.description)}</pre>`)}${row('Tags', p.tags.length ? p.tags.map((t) => `<span class="ytd-tag">${esc(t)}</span>`).join('') : '—')}`;
  const thumb = short ? 'YouTube ki apni tasveer (Short par alag thumbnail nahi lagti).'
    : m.thumbnail === 'set' ? 'Aap ki chuni hui thumbnail lag gayi.'
      : m.thumbnail === 'failed' ? `<span class="ytd-bad">Nahi lagi.</span><div class="hint">${esc(m.thumbnail_error)} Channel ka phone verify karein (youtube.com/verify), phir yeh thumbnail YouTube Studio mein laga dein.</div>`
        : m.uploaded ? (m.thumbnail === 'none' ? 'Is video ki koi thumbnail nahi bani thi.' : '—')
          : y.has_thumb ? 'Aap ki chuni hui thumbnail saath jayegi.<div class="hint">Is ke liye channel ka phone verify hona zaroori hai (youtube.com/verify), warna YouTube apni tasveer lagata hai.</div>' : 'Koi thumbnail nahi bani.';
  const caps = short ? 'Video ke andar likhe hue hain (alag file nahi).'
    : m.uploaded ? (m.saved ? (m.captions.length ? `${esc(m.captions.join(', '))} ki file lag gayi.` : 'File nahi lagi.') : '—')
      : y.has_captions ? 'English captions ki file saath jayegi.' : 'Koi file nahi.';
  const com = !y.comment.text ? 'Is video ka koi comment nahi likha gaya.'
    : `${y.comment.posted ? 'Robot ne laga diya.' : 'Video Public hone ke baad robot khud lagayega (kuch ghanton mein).'}<div class="hint">Pin YouTube kisi robot ko nahi karne deta: comment par 3 dots → Pin, aap ka 1 tap.</div><details class="ytd-more"><summary>Comment ka text</summary><pre class="ytd-pre">${esc(y.comment.text)}</pre></details>`;
  const wait = `Approve dabate hi robot upload karega. Public: ${short ? 'Shorts ka agla khaali waqt' : 'schedule ka waqt'}.`;
  const shorts = (y.shorts || []).length ? `<div class="ytd-shorts"><h4 class="blk-title">Shorts from this video</h4>${y.shorts.map((s) => `<details class="ytd-short"><summary><b>Short ${s.n} · ${esc(s.title)}</b>${chip(stateOf(s, false))}${s.url ? `<a class="btn sm ghost" href="${esc(s.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}YouTube</a>` : ''}</summary><dl class="kv">${row('Status', whenOf(s, false, s.file ? 'Lambi video ke baad, Shorts ke agle khaali waqt par upload hogi.' : 'Is Short ki file Storage se hata di gayi hai: upload nahi hogi.'))}${text(s)}</dl></details>`).join('')}</div>` : '';
  return `<section class="card ytd"><div class="card-head"><div><h3>YouTube details</h3><div class="desc">${m.uploaded ? 'Is video ke saath YouTube par yeh details gayi hain.' : 'Approve karte hi robot yeh details YouTube par bhejega.'}</div></div>${m.url ? `<span class="ytd-links"><a class="btn sm" href="${esc(m.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}Open on YouTube</a>${studioUrl(m.url) ? `<a class="btn sm" href="${esc(studioUrl(m.url))}" target="_blank" rel="noopener">${ico('ext', 'sm')}Open in Studio</a>` : ''}</span>` : ''}</div>
    <div class="card-body">${m.uploaded && !m.saved ? '<div class="hint ytd-note">Yeh upload is hisse ke banne se pehle hui thi: neeche is video ki maujooda details hain.</div>' : ''}
      <dl class="kv">
        ${row('Status', whenOf(m, y.live_at, wait))}
        ${text(m)}
        ${row('Category', esc(m.category))}
        ${row('Language', 'English')}
        ${row('Audience', 'Not made for kids')}
        ${row('Altered content (AI)', m.synthetic ? 'Yes (is video mein AI clip lagi hai)' : 'No')}
        ${row('Thumbnail', thumb)}
        ${row('Captions', caps)}
        ${m.languages.length ? row('Other languages', `Title aur description: ${esc(m.languages.join(', '))}`) : ''}
        ${row('Comment', com)}
      </dl>${shorts}
    </div></section>`;
}

/* ---------------------------------------------------------------- chart (one series, one axis) */
function ytChart(daily, metric) {
  const m = YT_METRICS.find((x) => x.id === metric) || YT_METRICS[0];
  const pts = (daily || []).map((d) => ({ day: d.day, y: m.of(d) }));
  if (pts.length < 2) return '<div class="yts-chart-empty">Graph ke liye kam se kam 2 din ki ginti chahiye — Sync dabayein.</div>';
  const W = 760;
  const H = 250;
  const L = 44;
  const R = 12;
  const T = 14;
  const B = 28;
  const ys = pts.map((p) => p.y);
  const lo = Math.min(0, ...ys);
  const hiRaw = Math.max(...ys, 1);
  const step = niceStep((hiRaw - lo) / 4);
  const hi = Math.ceil(hiRaw / step) * step;
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo || 1);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts.length - 1).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)} L${x(0).toFixed(1)} ${y(Math.max(lo, 0)).toFixed(1)} Z`;
  const grid = [];
  for (let v = lo; v <= hi + 1e-9; v += step) grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(m.fmt(v))}</text>`);
  const every = Math.max(1, Math.round(pts.length / 6));
  const labels = pts.map((p, i) => (i % every === 0 || (i === pts.length - 1 && (pts.length - 1) % every >= every / 2) ? `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(fmtDate(p.day).replace(/^\w+, /, ''))}</text>` : '')).join('');
  const data = esc(JSON.stringify(pts.map((p, i) => [Number(x(i).toFixed(1)), Number(y(p.y).toFixed(1)), fmtDate(p.day), m.fmt(p.y)])));
  return `<div class="yts-chart" data-pts="${data}" data-w="${W}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.label)}, last ${pts.length} days">
        <g class="grid">${grid.join('')}</g><g class="xl">${labels}</g>
        <path class="area" d="${area}"/><path class="line" d="${line}"/>
        <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/><circle class="dot" r="5" cx="0" cy="0" style="display:none"/>
      </svg><div class="yts-tip" hidden></div></div>`;
}
function niceStep(raw) {
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
// Graph par mouse / ungli: sab se qareebi din ki lakeer + tooltip
function ytChartHover(e) {
  const box = e.target.closest?.('.yts-chart');
  if (!box) return;
  const svg = box.querySelector('svg');
  const r = svg.getBoundingClientRect();
  const pts = JSON.parse(box.dataset.pts || '[]');
  if (!pts.length) return;
  const sx = ((e.touches?.[0]?.clientX ?? e.clientX) - r.left) * (Number(box.dataset.w) / r.width);
  let best = pts[0];
  for (const p of pts) if (Math.abs(p[0] - sx) < Math.abs(best[0] - sx)) best = p;
  const cross = svg.querySelector('.cross');
  const dot = svg.querySelector('.dot');
  cross.setAttribute('x1', best[0]);
  cross.setAttribute('x2', best[0]);
  cross.style.display = '';
  dot.setAttribute('cx', best[0]);
  dot.setAttribute('cy', best[1]);
  dot.style.display = '';
  const tip = box.querySelector('.yts-tip');
  tip.hidden = false;
  tip.innerHTML = `<span>${esc(best[2])}</span><b>${esc(best[3])}</b>`;
  const px = (best[0] / Number(box.dataset.w)) * r.width;
  tip.style.left = `${Math.min(Math.max(px, 60), r.width - 60)}px`;
}
function ytChartLeave(e) {
  const box = e.target.closest?.('.yts-chart');
  if (!box || box.contains(e.relatedTarget)) return;
  box.querySelector('.yts-tip').hidden = true;
  for (const el of box.querySelectorAll('.cross, .dot')) el.style.display = 'none';
}
document.addEventListener('mousemove', ytChartHover);
document.addEventListener('touchmove', ytChartHover, { passive: true });
document.addEventListener('mouseout', ytChartLeave);

/* ---------------------------------------------------------------- Overview */
function renderYouTube() {
  const y = state.yt;
  const head = (right = '') => `<div class="page-head"><div><h1>YouTube</h1><div class="sub">Channel ki ginti, approval ka intezar, schedule aur live videos — sab ek jagah</div></div>${right}</div>`;
  if (!y) return `<div class="yts-page">${head()}${ytTabs('youtube')}<div class="yts">${ytLoading()}</div></div>`;
  const st = y.setup || {};
  const ov = y.overview || null;
  const ch = ov?.channel || null;
  const sync = st.connected ? `<button class="btn" data-act="yt-sync">${ico('redo')}Sync now</button>` : '';
  const daily = ov?.daily || [];
  const sum = (k) => daily.reduce((n, d) => n + (d[k] || 0), 0);
  // malik 2026-12-23: video par 106 views, upar 0 — Analytics (roz ki ginti) 2–3 din baad aati hai, har video ki ginti foran
  const vidViews = Object.values(ov?.videos || {}).reduce((n, v) => n + (v?.privacy === 'public' ? Number(v.views) || 0 : 0), 0);
  const gained = sum('gained');
  const lost = sum('lost');
  const days = daily.length || 28;

  const connectCard = st.connected ? '' : `<section class="yts-card yts-connect">${ico('yt')}<div class="grow"><h3>YouTube abhi juri nahi</h3><p>Setup ke 5 qadam poore karein: Google se connect, Private test upload, phir automatic scheduling. Tab tak upload guide se haath se upload hota rehta hai.</p></div><a class="btn gold" href="#ytsetup">Open setup</a></section>`;
  const errs = Object.entries(ov?.errors || {}).filter(([, v]) => v);
  const errLine = errs.length ? `<div class="yts-note bad">${ico('alert')}<div>Pichhli sync mein kuch nahi aaya: ${errs.map(([k, v]) => `<b>${esc(k)}</b> — ${esc(String(v).slice(0, 160))}`).join(' · ')}</div></div>` : '';

  const channelBar = `<section class="yts-channel">
      <span class="yts-avatar">${ch?.thumb ? `<img src="${esc(ch.thumb)}" alt="">` : ico('yt')}</span>
      <div class="grow"><div class="name">${esc(ch?.title || st.channel?.title || state.data.settings.channel.name || 'Your channel')}</div>
        <div class="meta">${st.connected ? `${ytChip(['ok', 'Connected'])}${st.auto ? ytChip(['ok', 'Auto scheduling on']) : ytChip(['', 'Auto scheduling off'])}` : ytChip(['warn', 'Not connected'])}${ov?.synced_at ? `<span class="muted">Synced ${esc(ago(ov.synced_at))}</span>` : ''}</div></div>
      <div class="yts-sched">${ico('clock')}<div><b>Long videos ${esc(ampm(y.schedule?.video_time || '19:00'))}</b><span>Shorts ${(y.schedule?.short_times || []).map((x) => esc(ampm(x))).join(' / ') || '—'} · PKT</span></div></div>
    </section>`;

  const stat = (label, value, sub, cls = '') => `<div class="yts-stat ${cls}"><div class="lbl">${label}</div><div class="num">${value}</div><div class="sub">${sub}</div></div>`;
  const stats = `<section class="yts-stats">
      ${stat('Subscribers', ch ? (ch.hidden_subs ? 'Hidden' : fmtN(ch.subscribers || 0)) : '—', daily.length ? `<span class="up">+${fmtN(gained)}</span> <span class="down">−${fmtN(lost)}</span> in ${days} days` : 'Sync ke baad')}
      ${stat('Views', fmtN(Math.max(sum('views'), vidViews)) , `${vidViews > sum('views') ? 'Har video ki taza ginti' : `Last ${days} days`} · ${fmtN(Math.max(ch?.views || 0, vidViews))} all time`)}
      ${stat('Watch time', daily.length ? `${ytHours(sum('minutes'))} h` : '—', vidViews > sum('views') ? 'YouTube 2–3 din baad batata hai' : `Last ${days} days`)}
      ${stat('Videos', ch ? fmtN(ch.videos || 0) : String((y.published || []).length), `${(y.scheduled || []).length} scheduled · ${(y.pending || []).length} waiting`)}
    </section>`;

  // Next uploads (2026-12-23): aane wale waqt aur un par kya lagega — video ka naam, ya saaf likha hua ke kuch nahi lagega
  const up = y.upcoming || { rows: [] };
  const NEXT = { scheduled: ['sched', 'Scheduled'], waiting: ['warn', 'Needs your Approve'], making: ['', 'Being made'], failed: ['bad', 'Stopped'], manual: ['', 'Approved'], empty: ['', 'Nothing set'] };
  const nextHint = { scheduled: 'YouTube is waqt khud Public karega', waiting: 'Approve dabayen to is waqt lagegi', making: 'Ban rahi hai — tayyar hote hi Approve ke liye aayegi', failed: 'Ruk gayi — video khol kar Retry dabayen', manual: 'Upload aap khud karenge (upload guide)' };
  const nextNone = (r) => (r.kind === 'short' ? 'Koi Short nahi — is waqt kuch publish nahi hoga' : r.note === 'paused' ? 'Koi video nahi — is waqt kuch publish nahi hoga (Daily video Paused hai)' : r.note === 'robot' ? 'Abhi bani nahi — robot subah 6 baje khud banayega, phir aap ka Approve' : 'Koi video nahi — is waqt kuch publish nahi hoga');
  const nyTime = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  const upcoming = (up.rows || []).length ? `<section class="yts-card"><div class="yts-card-head"><div><h3>Next uploads</h3><div class="desc">${up.auto ? 'Aane wale waqt aur un par kya lagega' : 'Aane wale waqt · automatic scheduling off hai, upload aap khud karte hain'}</div></div>${up.paused ? ytChip(['warn', 'Daily video paused']) : ''}</div>
      <div class="yts-table-wrap"><table class="yts-table yts-upnext"><thead><tr><th>When (PKT)</th><th>Type</th><th>Video</th><th>Status</th></tr></thead><tbody>
      ${up.rows.map((r) => `<tr class="${r.state === 'empty' ? 'is-empty' : ''}"><td class="c-when"><b>${esc(ytSlot(r.at))}</b><small>New York ${esc(nyTime(r.at))}</small></td><td>${ytKind({ is_short: r.kind === 'short' })}</td>
        <td>${r.video ? `<button class="yts-vid" data-act="open-video" data-id="${esc(r.video)}">${ytThumb({ thumb: r.thumb, is_short: r.kind === 'short' }, 'sm')}<span><b>${esc(r.title)}</b><small>${esc(nextHint[r.state] || '')}</small></span></button>` : `<span class="yts-none">${esc(nextNone(r))}</span>`}</td>
        <td>${ytChip(NEXT[r.state] || NEXT.empty)}${r.state === 'scheduled' && studioUrl(r.url) ? ` <a class="btn sm" href="${esc(studioUrl(r.url))}" target="_blank" rel="noopener">${ico('ext', 'sm')}Studio</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div></section>` : '';

  const metric = state.ytMetric || 'views';
  const chart =`<section class="yts-card"><div class="yts-card-head"><div><h3>Last ${days} days</h3><div class="desc">Roz ki ginti · YouTube Analytics</div></div>
      <div class="seg yts-seg" role="tablist">${YT_METRICS.map((m) => `<button type="button" class="${metric === m.id ? 'on' : ''}" data-act="yt-metric" data-v="${m.id}">${m.label}</button>`).join('')}</div></div>
      ${ytChart(daily, metric)}</section>`;

  const tr = (ov?.traffic || []).slice(0, 6);
  const trMax = Math.max(1, ...tr.map((t) => t.views || 0));
  const trTotal = tr.reduce((n, t) => n + (t.views || 0), 0) || 1;
  const geo = ov?.countries || [];
  const geoMax = Math.max(1, ...geo.map((g) => g.views));
  const geoTotal = Math.max(1, geo.reduce((n, g) => n + g.views, 0));
  const cname = (c) => {
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c;
    } catch {
      return c;
    }
  };
  const countries = `<h4 class="yts-sub">Top countries</h4>${geo.length ? `<ol class="yts-bars">${geo.map((g) => `<li><div class="row"><span>${esc(cname(g.country))}</span><b>${fmtN(g.views)}<small>${Math.round((g.views / geoTotal) * 100)}%</small></b></div><div class="bar"><i style="width:${Math.max(2, Math.round((g.views / geoMax) * 100))}%"></i></div></li>`).join('')}</ol>` : '<div class="yts-empty-sm">YouTube countries 2–3 din baad batata hai. Phir yahan aayengi.</div>'}`;
  const traffic = `<section class="yts-card"><div class="yts-card-head"><div><h3>Where viewers come from</h3><div class="desc">Traffic sources · ${days} days</div></div></div>
      ${tr.length ? `<ol class="yts-bars">${tr.map((t) => `<li><div class="row"><span>${esc(YT_SOURCES[t.source] || t.source)}</span><b>${fmtN(t.views)}<small>${Math.round((t.views / trTotal) * 100)}%</small></b></div><div class="bar"><i style="width:${Math.max(2, Math.round((t.views / trMax) * 100))}%"></i></div></li>`).join('')}</ol>` : '<div class="yts-empty-sm">Sync ke baad yahan dikhega.</div>'}
      ${countries}
      <div class="yts-foot">Impressions aur click-through rate sirf YouTube Studio mein milte hain. <a href="https://studio.youtube.com" target="_blank" rel="noopener">Open Studio ${ico('ext', 'sm')}</a></div></section>`;

  const pend = y.pending || [];
  const pending = `<section class="yts-card"><div class="yts-card-head"><div><h3>Waiting for approval</h3><div class="desc">${st.auto ? 'Approve dabate hi upload — YouTube khud likhe hue waqt par Public karta hai' : 'Approve ke baad upload guide (automatic scheduling abhi off hai)'}</div></div>${pend.length ? `<span class="yts-count">${pend.length}</span>` : ''}</div>
      ${pend.length ? `<div class="yts-pending">${pend.map((v) => `<article class="yts-pend">
          <button class="yts-pend-media" data-act="open-video" data-id="${esc(v.id)}" aria-label="Preview ${esc(v.title)}">${ytThumb(v)}<span class="play">${ico('play')}</span></button>
          <div class="yts-pend-body"><div class="tags">${ytKind(v)}${v.segment ? `<span class="yts-kind segm">${esc(v.segment)}</span>` : ''}</div>
            <h4>${esc(v.title)}</h4>
            <div class="when">${ico('clock', 'sm')}${v.slot ? `Goes public <b>${esc(ytSlot(v.slot))}</b> PKT` : v.is_short ? `Next Shorts time (${(y.schedule?.short_times || []).map((x) => esc(ampm(x))).join(' / ')})` : 'Schedule ke waqt par'}</div>
            ${v.rejected ? `<div class="yts-rej">${ico('x', 'sm')}Rejected ${esc(ago(v.rejected.at))}${v.rejected.note ? `: ${esc(v.rejected.note)}` : ''}</div>` : ''}
            <div class="btns"><button class="btn sm" data-act="open-video" data-id="${esc(v.id)}">${ico('eye', 'sm')}Preview</button><button class="btn sm gold" data-act="approve" data-id="${esc(v.id)}">${ico('check', 'sm')}Approve</button>${v.rejected ? '' : `<button class="btn sm ghost" data-act="yt-reject" data-id="${esc(v.id)}">${ico('x', 'sm')}Reject</button>`}</div></div>
        </article>`).join('')}</div>` : '<div class="yts-empty-sm">Koi video approval ke intezar mein nahi. Nayi video tayyar hote hi yahan aayegi.</div>'}</section>`;

  const vrow = (v, cols) => `<tr><td class="c-vid"><button class="yts-vid" data-act="open-video" data-id="${esc(v.id)}">${ytThumb(v, 'sm')}<span><b>${esc(v.title)}</b>${ytKind(v)}</span></button></td>${cols(v)}</tr>`;
  const sch = y.scheduled || [];
  const scheduled = sch.length ? `<section class="yts-card"><div class="yts-card-head"><div><h3>Scheduled</h3><div class="desc">Upload ho chuki · Private · YouTube is waqt khud Public karega</div></div></div>
      <div class="yts-table-wrap"><table class="yts-table"><thead><tr><th>Video</th><th>Goes public (PKT)</th><th>Status</th><th></th></tr></thead><tbody>
      ${sch.map((v) => vrow(v, (r) => `<td>${esc(ytSlot(r.slot)) || '—'}</td><td>${ytChip(ytState(r))}</td><td class="c-end">${r.yt?.url ? `<a class="btn sm ghost" href="${esc(r.yt.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}YouTube</a>` : ''}</td>`)).join('')}
      </tbody></table></div></section>` : '';

  const pub = y.published || [];
  const published = `<section class="yts-card"><div class="yts-card-head"><div><h3>Published</h3><div class="desc">Har video ki ginti · comment pin YouTube app mein aap khud karte hain</div></div></div>
      ${pub.length ? `<div class="yts-table-wrap"><table class="yts-table"><thead><tr><th>Video</th><th class="num">Views</th><th class="num">Likes</th><th class="num">Comments</th><th class="num">Avg view</th><th>Status</th><th></th></tr></thead><tbody>
      ${pub.map((v) => vrow(v, (r) => `<td class="num">${fmtN(r.yt?.views || 0)}</td><td class="num">${fmtN(r.yt?.likes || 0)}</td><td class="num">${fmtN(r.yt?.comments || 0)}</td><td class="num">${ytDur(r.yt?.avd)}</td><td>${ytChip(ytState(r))}${r.yt?.comment ? '<span class="yts-pin" title="Comment posted — pin it in the YouTube app">Comment posted</span>' : ''}</td><td class="c-end">${r.yt?.url ? `<a class="btn sm ghost" href="${esc(r.yt.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}YouTube</a>` : ''}</td>`)).join('')}
      </tbody></table></div>` : '<div class="yts-empty-sm">Abhi koi video Public nahi hui. Public hote hi yahan sab se upar aayegi.</div>'}</section>`;

  return `<div class="yts-page">${head(sync)}${ytTabs('youtube')}<div class="yts">
    ${state.ytErr ? `<div class="yts-note bad">${ico('alert')}<div>${esc(state.ytErr)}</div></div>` : ''}
    ${connectCard}${channelBar}${errLine}${stats}
    ${published}
    <div class="yts-grid">${chart}${traffic}</div>
    ${pending}${scheduled}
    ${upcoming}
  </div></div>`;
}
const ytLoading = () => (state.ytErr ? `<div class="yts-note bad">${ico('alert')}<div>${esc(state.ytErr)}</div></div>` : '<section class="yts-card"><div class="yts-empty-sm">Loading…</div></section>');

/* ---------------------------------------------------------------- Setup */
function renderYtSetup() {
  const y = state.yt;
  const head = `<div class="page-head"><div><h1>YouTube setup</h1><div class="sub">Ek dafa ka kaam, 5 qadam — upar se neeche. Har poore qadam par sabz nishan lagta hai.</div></div></div>`;
  if (!y) return `<div class="yts-page">${head}${ytTabs('ytsetup')}<div class="yts">${ytLoading()}</div></div>`;
  const st = y.setup || {};
  const redirect = /^https?:/.test(y.redirect || '') ? y.redirect : `${location.origin}${y.redirect || '/api/youtube/callback'}`;
  const test = st.test || null;
  const done = [Boolean(st.client), Boolean(st.client), Boolean(st.connected), Boolean(test?.ok), Boolean(st.auto)];
  const next = done.indexOf(false);
  const link = (href, label) => `<a class="btn sm ghost" href="${href}" target="_blank" rel="noopener">${label}${ico('ext', 'sm')}</a>`;
  const step = (i, title, body) => `<li class="yts-step ${done[i] ? 'done' : ''} ${next === i ? 'now' : ''}">
      <span class="yts-step-n">${done[i] ? ico('check') : i + 1}</span>
      <div class="yts-step-body"><h3>${title}${done[i] ? '<span class="yts-done">Done</span>' : next === i ? '<span class="yts-next">Next</span>' : ''}</h3>${body}</div></li>`;
  const steps = [
    step(0, 'Google Cloud project and the two YouTube APIs', `<p>Apne <b>channel wale Google account</b> se Google Cloud kholein, ek project banayein (naam: Wild IQ), phir dono API "Enable" karein.</p>
      <div class="btns">${link('https://console.cloud.google.com/projectcreate', 'Create project')}${link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3')}${link('https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com', 'YouTube Analytics API')}</div>`),
    step(1, 'OAuth consent screen and client', `<ol class="yts-sub">
        <li><b>Google Auth Platform → Branding:</b> app ka naam Wild IQ, apna email. <b>Audience:</b> External.</li>
        <li><b>Audience → Publish app</b> ("In production"). Testing mein login 7 din baad khud khatam ho jata hai. "Unverified app" ki warning aayegi — apne istemal ke liye theek hai.</li>
        <li><b>Clients → Create client → Web application.</b> "Authorized redirect URIs" mein yeh pata daalein:</li>
      </ol>
      <div class="yts-copy"><code>${esc(redirect)}</code><button class="btn sm" data-act="copy" data-text="${esc(redirect)}">${ico('copy', 'sm')}Copy</button></div>
      <p>Client ID aur Client secret Google dikhayega: dono <b>Settings → Keys</b> par <code>YT_CLIENT_ID</code> aur <code>YT_CLIENT_SECRET</code> mein khud paste karein (chat mein kabhi nahi).</p>
      <div class="btns">${link('https://console.cloud.google.com/auth/overview', 'Google Auth Platform')}<a class="btn sm" href="#settings/keys">${ico('plug', 'sm')}Settings → Keys</a></div>
      <div class="yts-check">${st.client ? `${ico('check', 'sm')}Client ID aur secret mil gaye` : `${ico('info', 'sm')}Abhi Keys page par client ID / secret nahi`}</div>`),
    step(2, 'Connect your YouTube channel', `<p>Google ka login khulega: <b>Wild IQ wala channel</b> chunein aur saari ijazatein "Allow" karein (upload, analytics, comment).</p>
      <div class="btns">${st.client ? `<a class="btn ${st.connected ? '' : 'gold'}" href="/api/youtube/start">${ico('yt')}${st.connected ? 'Connect again' : 'Connect YouTube'}</a>` : `<button class="btn" disabled>${ico('yt')}Connect YouTube</button>`}${st.connected ? `<button class="btn" data-act="yt-test-connection">${ico('plug')}Test connection</button>` : ''}</div>
      ${st.channel ? `<div class="yts-check">${ico('check', 'sm')}Channel: <b>${esc(st.channel.title)}</b></div>` : ''}
      ${state.ytScopes ? `<div class="yts-check ${state.ytScopes.length ? 'bad' : ''}">${state.ytScopes.length ? `${ico('alert', 'sm')}Ijazat kam: ${state.ytScopes.map(esc).join(', ')} — "Connect again" dabayein aur sab tick karein` : `${ico('check', 'sm')}Saari ijazatein theek`}</div>` : ''}`),
    step(3, 'Private test upload', `<p>Sab se nayi bani hui Short (ya video) <b>Private</b> upload hogi — sirf aap dekh sakte hain, subscribers ko khabar nahi jati. Baad mein YouTube Studio se delete kar sakte hain.</p>
      <div class="btns"><button class="btn ${st.connected && !test?.ok ? 'gold' : ''}" data-act="yt-test-upload" ${st.connected ? '' : 'disabled'}>${ico('upload')}${test ? 'Run the test again' : 'Private test upload'}</button>${test?.url ? `<a class="btn ghost" href="${esc(test.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}See it on YouTube</a>` : ''}</div>
      ${test ? `<div class="yts-check ${test.ok ? '' : 'bad'}">${test.ok ? `${ico('check', 'sm')}Test kamyab — ${esc(fmtDateTime(test.at))}` : `${ico('alert', 'sm')}Test nakam (${esc(fmtDateTime(test.at))}): ${esc(test.error || '')}`}</div>` : ''}`),
    step(4, 'Automatic scheduling', `<p>On karne ke baad: aap Approve dabayein → robot upload kare → video Private rehti hai aur YouTube <b>schedule ke waqt</b> par khud Public karta hai (lambi video ${esc(ampm(y.schedule?.video_time || '19:00'))}, Shorts ${(y.schedule?.short_times || []).map((x) => esc(ampm(x))).join(' / ')} PKT). Approve ke baghair kabhi kuch upload nahi hota.</p>
      <label class="yts-switch ${test?.ok || st.mock ? '' : 'off'}"><input type="checkbox" data-act="yt-auto" ${st.auto ? 'checked' : ''} ${test?.ok || st.mock || st.auto ? '' : 'disabled'}><span class="track"><i></i></span><b>${st.auto ? 'On — Approve uploads and schedules' : 'Off — manual upload guide'}</b></label>
      ${test?.ok || st.auto ? '' : '<div class="yts-check">' + ico('info', 'sm') + 'Pehle qadam 4 (Private test) kamyab karein.</div>'}`),
  ];
  return `<div class="yts-page">${head}${ytTabs('ytsetup')}<div class="yts">
    <ol class="yts-steps">${steps.join('')}</ol>
    <section class="yts-card yts-facts"><h3>Good to know</h3><ul>
      <li><b>Roz ki had:</b> YouTube 10,000 units deta hai; ek upload ≈ 1,600. Yani roz 5–6 upload tak — hamare schedule (1 video + 2 Shorts) ke liye kaafi.</li>
      <li><b>Comment pin:</b> robot Public hone par pinned comment ka text post karta hai; <b>pin aap YouTube app mein khud</b> karte hain (YouTube API pin nahi karne deta).</li>
      <li><b>Thumbnail:</b> custom thumbnail ke liye channel par phone number verify hona chahiye (YouTube Studio → Settings → Channel → Feature eligibility).</li>
    </ul>${st.connected ? `<div class="btns"><button class="btn sm ghost danger" data-act="yt-disconnect">${ico('x', 'sm')}Disconnect YouTube</button></div>` : ''}</section>
  </div></div>`;
}

/* ---------------------------------------------------------------- History */
function renderYtHistory() {
  const y = state.yt;
  const head = `<div class="page-head"><div><h1>YouTube history</h1><div class="sub">Har upload, schedule, Public, comment aur ghalti — naya sab se upar</div></div></div>`;
  if (!y) return `<div class="yts-page">${head}${ytTabs('ythistory')}<div class="yts">${ytLoading()}</div></div>`;
  const rows = y.history || [];
  const f = state.ytFilter || 'all';
  const shown = rows.filter((r) => f === 'all' || (f === 'errors' ? !r.ok || r.kind === 'error' : ['upload', 'test', 'live'].includes(r.kind)));
  const errs = rows.filter((r) => !r.ok || r.kind === 'error').length;
  const seg = `<div class="seg yts-seg">${[['all', 'All'], ['uploads', 'Uploads'], ['errors', `Errors${errs ? ` (${errs})` : ''}`]].map(([id, l]) => `<button type="button" class="${f === id ? 'on' : ''}" data-act="yt-filter" data-v="${id}">${l}</button>`).join('')}</div>`;
  return `<div class="yts-page">${head}${ytTabs('ythistory')}<div class="yts">
    <section class="yts-card"><div class="yts-card-head"><div><h3>${shown.length} event${shown.length === 1 ? '' : 's'}</h3><div class="desc">Aakhri 200 yaad rehte hain · waqt PKT</div></div>${seg}</div>
    ${shown.length ? `<div class="yts-table-wrap"><table class="yts-table yts-hist"><thead><tr><th>When</th><th>What</th><th>Video</th><th>Details</th><th></th></tr></thead><tbody>
      ${shown.map((r) => {
        const k = YT_KIND[r.kind] || ['', r.kind];
        const kind = !r.ok && r.kind !== 'error' ? ['bad', `${k[1]} failed`] : k;
        return `<tr class="${kind[0] === 'bad' ? 'is-bad' : ''}"><td class="nowrap">${esc(fmtDateTime(r.at))}</td><td>${ytChip(kind)}</td><td>${r.video ? `<a href="#" data-act="open-video" data-id="${esc(r.video)}">${esc(r.title || r.video)}</a>` : esc(r.title || '—')}</td><td class="yts-detail">${esc(ytDetail(r.detail))}</td><td class="c-end">${r.url ? `<a class="btn sm ghost" href="${esc(r.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}Open</a>` : ''}</td></tr>`;
      }).join('')}
      </tbody></table></div>` : `<div class="yts-empty-sm">${f === 'errors' ? 'Koi ghalti nahi.' : 'Abhi kuch nahi hua. Setup ke baad har upload yahan aayega.'}</div>`}
    </section></div></div>`;
}

/* ---------------------------------------------------------------- Comments */
// Malik 2026-12-23: "comment bhi show hony chye isy mai click yahi AI write k jawab de skun", "aur apne msg jo kiya hoga
// wo show ni hoga" — sirf logon ke comments (channel ka apna comment list mein nahi). Har comment ke neeche aap ka jawab
// (agar diya) chhota sa; "AI write" sirf dabbe mein likhta hai, YouTube par tab jata hai jab aap "Send reply" dabayein.
/** Logon ke comments: channel ke apne comment hat'te hain; un ke neeche logon ke jawab alag comment ban kar aate hain */
function ytcItems(list) {
  const out = [];
  for (const t of list || []) {
    if (!t.mine) out.push({ ...t, parent: t.id, own: (t.replies || []).filter((r) => r.mine) });
    else for (const r of (t.replies || []).filter((x) => !x.mine)) out.push({ ...r, id: r.id, parent: t.id, video: t.video, title: t.title, dash: t.dash, short: t.short, url: t.url, on_mine: true, own: [] });
  }
  for (const c of out) c.answered = c.own.length > 0;
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
function renderYtComments() {
  const head = `<div class="page-head"><div><h1>YouTube comments</h1><div class="sub">Logon ke naye comments. "AI write" se jawab likhwayein, chahein to badlein, phir "Send reply".</div></div><div class="actions"><button class="btn" data-act="yt-com-load">${ico('redo')}Refresh</button></div></div>`;
  const c = state.ytc;
  const wrap = (body) => `<div class="yts-page">${head}${ytTabs('ytcomments')}<div class="yts">${body}</div></div>`;
  if (state.ytcErr) return wrap(`<div class="yts-note bad">${ico('alert')}<div>${esc(state.ytcErr)}</div></div>`);
  if (!c) return wrap('<section class="yts-card"><div class="yts-empty-sm">Comments aa rahe hain…</div></section>');
  const items = ytcItems(c.list);
  const f = state.ytcFilter || 'open';
  const shown = f === 'open' ? items.filter((x) => !x.answered) : items;
  const open = items.filter((x) => !x.answered).length;
  const seg = `<div class="seg ytc-seg">${[['open', `Not replied (${open})`], ['all', `All (${items.length})`]].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="yt-com-filter" data-v="${k}">${l}</button>`).join('')}</div>`;
  const draft = state.ytcDraft || {};
  const busy = state.ytcBusy || {};
  const card = (x) => {
    const id = esc(x.id);
    const name = String(x.author || '?').replace(/^@/, '');
    return `<article class="ytc ${x.answered ? 'done' : ''}">
      <span class="ytc-av">${x.avatar ? `<img src="${esc(x.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(name.slice(0, 1).toUpperCase())}</span>
      <div class="ytc-main">
        <div class="ytc-top"><b>${esc(x.author)}</b><span class="muted">${esc(ago(x.at))}</span>${x.answered ? '<span class="ytc-chip ok">Replied</span>' : ''}</div>
        <div class="ytc-on">${x.on_mine ? 'Aap ke comment ka jawab · ' : ''}${x.short ? 'Short' : 'Video'}: ${x.dash ? `<a href="#" data-act="open-video" data-id="${esc(x.dash)}">${esc(x.title)}</a>` : esc(x.title)}</div>
        <p class="ytc-text">${esc(x.text)}</p>
        ${x.own.map((r) => `<div class="ytc-mine"><span>Aap ka jawab · ${esc(ago(r.at))}</span>${esc(r.text)}</div>`).join('')}
        <div class="ytc-reply">
          <textarea rows="2" maxlength="2000" data-ytc="${id}" aria-label="Reply to ${esc(name)}" placeholder="Apna jawab likhein, ya AI write dabayein">${esc(draft[x.id] || '')}</textarea>
          <div class="ytc-btns">
            <button class="btn sm" data-act="yt-com-ai" data-id="${id}" ${busy[x.id] ? 'disabled' : ''}>${busy[x.id] === 'ai' ? '<span class="spinner sm"></span>' : ico('spark', 'sm')}AI write</button>
            <button class="btn sm yt" data-act="yt-com-send" data-id="${id}" ${busy[x.id] ? 'disabled' : ''}>${busy[x.id] === 'send' ? '<span class="spinner sm"></span>' : ico('check', 'sm')}Send reply</button>
            <a class="btn sm ghost" href="${esc(x.url)}" target="_blank" rel="noopener">${ico('ext', 'sm')}YouTube</a>
          </div>
        </div>
      </div>
    </article>`;
  };
  const list = shown.length ? shown.map(card).join('') : `<div class="yts-empty-sm">${items.length ? 'Har comment ka jawab de diya. Naye comments ke liye Refresh dabayein.' : 'Abhi kisi ne comment nahi kiya. Video Public hone ke baad comments yahan aayenge.'}</div>`;
  return wrap(`<section class="yts-card"><div class="yts-card-head"><div><h3>Comments</h3><div class="desc">Sab videos aur Shorts ke · aakhri 60 · ${c.fetched_at ? `liye gaye ${esc(ago(c.fetched_at))}` : ''}</div></div>${seg}</div>
    <div class="ytc-list">${list}</div></section>`);
}
async function loadYtComments() {
  try {
    state.ytc = await api('GET', '/api/youtube/comments');
    state.ytcErr = '';
  } catch (e) {
    state.ytcErr = e.message;
  }
  if (state.view === 'ytcomments') render();
}
// jawab likhte hue page dobara bane to likha hua na mitay
document.addEventListener('input', (e) => {
  const id = e.target?.dataset?.ytc;
  if (!id) return;
  state.ytcDraft = state.ytcDraft || {};
  state.ytcDraft[id] = e.target.value;
});

/* ---------------------------------------------------------------- data + actions */
const YT_VIEWS = new Set(['youtube', 'ytcomments', 'ytsetup', 'ythistory']);
async function loadYouTube() {
  try {
    state.yt = await api('GET', '/api/youtube/overview');
    state.ytErr = '';
  } catch (e) {
    state.ytErr = e.message;
  }
  if (YT_VIEWS.has(state.view)) render();
}
function openYouTube() {
  // Google login se wapas (?yt=ok / ?yt_error=…): ek dafa ka message, phir pata saaf
  const q = new URLSearchParams(location.search);
  if (q.has('yt') || q.has('yt_error')) {
    if (q.get('yt') === 'ok') toast('YouTube connected');
    else toast(q.get('yt_error') || 'Connect nahi hua', true);
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (!YT_VIEWS.has(state.view)) return;
  if (!state.yt) render();
  loadYouTube();
  if (state.view === 'ytcomments' && !state.ytc) loadYtComments(); // pehli dafa; phir "Refresh"
}
const YT_ACTIONS = {
  'yt-metric': async (btn) => {
    state.ytMetric = btn.dataset.v;
    render();
  },
  'yt-filter': async (btn) => {
    state.ytFilter = btn.dataset.v;
    render();
  },
  'yt-com-load': async () => {
    state.ytc = null;
    render();
    await loadYtComments();
  },
  'yt-com-filter': async (btn) => {
    state.ytcFilter = btn.dataset.v;
    render();
  },
  // AI sirf dabbe mein likhta hai (YouTube par kuch nahi jata)
  'yt-com-ai': async (btn) => {
    const id = btn.dataset.id;
    const x = ytcItems(state.ytc?.list).find((c) => c.id === id);
    if (!x) return;
    state.ytcBusy = { ...(state.ytcBusy || {}), [id]: 'ai' };
    render();
    try {
      const r = await api('POST', '/api/youtube/comments/ai', { text: x.text, author: x.author, video: x.video });
      state.ytcDraft = { ...(state.ytcDraft || {}), [id]: r.text };
    } finally {
      delete state.ytcBusy[id];
      render();
    }
    document.querySelector(`textarea[data-ytc="${CSS.escape(id)}"]`)?.focus();
  },
  'yt-com-send': async (btn) => {
    const id = btn.dataset.id;
    const x = ytcItems(state.ytc?.list).find((c) => c.id === id);
    const box = document.querySelector(`textarea[data-ytc="${CSS.escape(id)}"]`);
    const text = String(box?.value ?? state.ytcDraft?.[id] ?? '').trim();
    if (!x) return;
    if (!text) return toast('Pehle jawab likhein (ya AI write dabayein)', true);
    state.ytcBusy = { ...(state.ytcBusy || {}), [id]: 'send' };
    render();
    try {
      state.ytc = await api('POST', '/api/youtube/comments/reply', { parent: x.parent, text, dash: x.dash, title: x.title });
      delete state.ytcDraft[id];
      toast('Reply sent on YouTube');
    } finally {
      delete state.ytcBusy[id];
      render();
    }
  },
  'yt-sync': async () => {
    state.yt = await api('POST', '/api/youtube/sync');
    toast('YouTube numbers updated');
    render();
  },
  'yt-test-connection': async () => {
    const r = await api('POST', '/api/youtube/test-connection');
    state.ytScopes = (r.missing || []).map((s) => s.split('/').pop());
    state.yt = r;
    toast(r.channel ? `Connected: ${r.channel.title}` : 'Channel nahi mila', !r.channel);
    render();
  },
  'yt-test-upload': async () => {
    if (!(await ask({ title: 'Private test upload?', body: 'Sab se nayi Short YouTube par Private jayegi (sirf aap dekh sakte hain). 2–5 minute. Koi credit kharch nahi hota.', ok: 'Upload privately' }))) return;
    await api('POST', '/api/youtube/test-upload');
    toast('Test upload started — Activity mein dekhein');
    await refresh();
  },
  'yt-auto': async (btn) => {
    const on = btn.checked;
    if (on && !(await ask({ title: 'Turn on automatic scheduling?', body: 'Ab Approve dabane par video khud upload hogi aur schedule ke waqt par Public. Approve ke baghair kuch nahi jata.', ok: 'Turn on' }))) {
      btn.checked = false;
      return;
    }
    try {
      state.yt = await api('POST', '/api/youtube/auto', { on });
    } catch (e) {
      btn.checked = !on;
      throw e;
    }
    toast(on ? 'Automatic scheduling on' : 'Automatic scheduling off');
    await refresh();
  },
  'yt-disconnect': async () => {
    if (!(await ask({ title: 'Disconnect YouTube?', body: 'Robot ki YouTube chabi hat jayegi aur automatic upload band. Pehle se scheduled videos YouTube par waisi hi rehti hain.', ok: 'Disconnect', danger: true }))) return;
    state.yt = await api('POST', '/api/youtube/disconnect');
    state.ytScopes = null;
    toast('YouTube disconnected');
    render();
  },
  'yt-reject': async (btn) => {
    const id = btn.dataset.id;
    if (!(await ask({ title: 'Reject this video?', body: 'Video upload nahi hogi. Wajah ke liye script badlein ya clip dobara chunein, phir Approve karein. Video delete nahi hoti.', ok: 'Reject', danger: true }))) return;
    await api('POST', `/api/videos/${id}/reject`, { note: '' });
    toast('Rejected — upload nahi hogi');
    await refresh();
    if (YT_VIEWS.has(state.view)) loadYouTube();
  },
};
// "Automatic scheduling" ka switch checkbox hai (app.js ka click handler checkbox ko action nahi bhejta)
document.addEventListener('change', async (e) => {
  if (e.target?.dataset?.act !== 'yt-auto') return;
  try {
    await YT_ACTIONS['yt-auto'](e.target);
  } catch (err) {
    toast(err.message || 'Kuch ghalat ho gaya', true);
  }
});
