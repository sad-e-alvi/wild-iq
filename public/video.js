'use strict';
/*
 * Wild IQ Studio — ek video ke hisse: stepper, review (title/thumbnail/description), akeli Short ka hissa,
 * upload guide (YouTube Studio ke qadam), detail drawer (Script tab par kai clips ek saath badalna) aur un ke buttons.
 * app.js is ke BAAD load hota hai aur helpers deta hai ($, esc, ico, api, state, isShort, voiceCost, draftOf, stopBtn…),
 * is liye yahan helpers sirf functions ke andar istemal hote hain.
 */

/* ------------------------------------------------------------ helpers */
let radioSeq = 0; // har review panel ka apna radio group (page + drawer ek saath khule hon to takrao na ho)
let drawerHtml = ''; // drawer ka aakhri HTML: same ho to dobara nahi banta (chalti video / scroll kharab na ho)

const copyBtn = (label, text) => `<button class="btn sm" data-act="copy" data-text="${esc(text)}">${ico('copy', 'sm')}${esc(label)}</button>`;
// File ka poora link (kisi ko bhejne ke liye): test mode mein link "/files/…" hota hai, us ke aage site ka pata lagta hai
const shareUrl = (u) => {
  try {
    return new URL(u, location.href).href;
  } catch {
    return String(u || '');
  }
};
const kindLabel = (k) => (k === 'trend' ? 'Trending' : k === 'heavy' ? 'Sensitive topic' : 'Evergreen');
const shortTitle = (v, i) => v.seo?.shorts?.[i]?.title || v.render?.shorts?.[i]?.title_roman || `Short ${i + 1}`;
const isHttp = (u) => /^https?:\/\//i.test(String(u || ''));
/** Video jo abhi haath mein hai: drawer ya Today ka poora record, warna /api/state ka khulasa */
const videoAt = (id) => (state.drawer?.id === id ? state.drawer : state.data?.today?.video?.id === id ? state.data.today.video : (state.data?.videos || []).find((x) => x.id === id)) || { id };
function closeDrawer() {
  closeGuide(); // drawer se khula guide ka popup bhi (us ka data drawer ke saath jata hai)
  const dlg = $('#dlgVideo');
  if (dlg?.open) dlg.close();
  state.drawer = null;
  state.guide = null;
  state.ytd = null;
}

/* -------------------------------------------------------------- rules */
/**
 * Is video par abhi kya ho sakta hai. Today ka card aur drawer dono yahi qaida parhte hain, is liye kisi bhi din ki
 * video (aur akeli Short) wahi kaam pati hai jo aaj ki. Naya kaam (Stop, Pause, Undo…) yahan ek line se jurta hai.
 */
/**
 * Awaaz poori ban chuki? API ka voice_done (khulasa /api/state mein — drawer ka poora record bhi usi se poochta hai);
 * khulasa na mile to wohi shart jo robot dekhta hai (guards.voiceDone): adhoori awaaz (audio.partial) kabhi poori nahi,
 * chahe qadam "done" likha ho. false = sirf Retry aur Delete.
 */
const voiceDone = (v) => {
  const s = (state.data?.videos || []).find((x) => x.id === v.id) || v;
  return 'voice_done' in s ? Boolean(s.voice_done) : s.steps?.voice?.status === 'done' && Boolean(s.audio) && s.audio.partial !== true;
};
function videoCan(v, d) {
  const st = v.status;
  const short = isShort(v);
  const apiMode = d.settings.youtube.mode === 'api';
  const done = (n) => v.steps?.[n]?.status === 'done';
  // Robot is par kaam kar raha hai: record khud "queued" / "running" hai, ya is ka koi kaam chal raha / qataar mein hai.
  // Tab API har hukm ko 409 deta hai, is liye buttons dikhte hi nahi.
  const busy = ['queued', 'running'].includes(st) || activeJobs().some((j) => j.video_id === v.id);
  const idle = !busy && ['ready', 'failed', 'approved', 'published'].includes(st);
  const voiced = voiceDone(v);
  return {
    busy,
    voiced,
    // Akeli Short manual mode mein approve nahi hoti: ban'te hi upload ke liye tayyar (Mark done us ka aakhri qadam hai)
    approve: !busy && st === 'ready' && (!short || apiMode),
    // Approve ho chuki magar YouTube par nahi gayi (upload ka hukm robot tak nahi pahuncha / upload ruk gaya — octopus
    // Short 2026-12-23 "Uploading" par atki rahi): wohi Approve dobara, duplicate kabhi nahi (publish.js video_id dekhta hai)
    upload: !busy && apiMode && st === 'approved' && !v.youtube?.video_id,
    retry: !busy && st === 'failed',
    redo: !busy && st === 'ready', // Rewrite script / Redo voice — awaaz dobara banti hai (kharcha)
    // Muft kaam sirf tab jab awaaz ban chuki ho: us ke baghair API inkaar karta hai (409), kyun ke robot chupke se awaaz
    // bhi banata. Tab sirf "Retry" bachta hai, jo kharcha bata kar wahin se chalata hai.
    rerender: idle && voiced && done('visuals'),
    reseo: idle && voiced && done('render') && (!short || !v.youtube?.video_id), // Short: naya title, tags, description (YouTube par ja chuki ho to nahi)
    reshoot: idle && voiced, // Replace clip (Script tab)
    // Upload se pehle tak: baad mein YouTube par wohi rehta hai jo gaya
    edit: Boolean(v.seo) && (st === 'ready' || (st === 'approved' && !apiMode)),
  };
}

/**
 * Description ke neeche: malik ke kitne shop links lage aur kin products ka link library mein nahi (seo.shop,
 * worker/lib/shop.js). Kuch na ho to khaali.
 */
function shopNote(seo) {
  const s = seo?.shop;
  if (!s || !((s.used || []).length || (s.missing || []).length)) return '';
  const names = (list) => list.map((x) => esc(x)).join(', ');
  const parts = [];
  if (s.used?.length) parts.push(`<b>${s.used.length} shop ${s.used.length === 1 ? 'link' : 'links'}</b> description mein ${s.used.length === 1 ? 'laga' : 'lage'}.`);
  if (s.missing?.length) parts.push(`Link nahi: ${names(s.missing)}.`);
  if (s.pk_only?.length) parts.push(`Sirf Pakistan ka link: ${names(s.pk_only)}.`);
  return `<div class="hint">${parts.join(' ')} <a href="#settings/shop">Open Shop links</a></div>`;
}

/* ------------------------------------------- title / description badalna */
// Edit → likhne ki jagah → Save / Cancel. Likha hua state.draft mein rehta hai (app.js ka "input" listener), is liye
// 5-second wali polling ya kisi aur button se page / drawer dobara bane to bhi nahi mit'ta. Draft ka hona hi "edit
// khula hai" ka nishan hai; Save aur Cancel use hatate hain.
const EDIT_MAX = { title: 100, description: 4900 }; // API (choose) yahi hadd rakhti hai
const editKey = (v, field, inDrawer) => `edit|${inDrawer ? 'd' : 'p'}|${v.id}|${field}`;
const editAttrs = (v, field, inDrawer) => `data-id="${esc(v.id)}" data-field="${field}" data-where="${inDrawer ? 'd' : 'p'}"`;

function editForm(v, field, inDrawer, { hint = '', rows = 9 } = {}) {
  const key = editKey(v, field, inDrawer);
  const val = String(state.draft[key] ?? '');
  const max = EDIT_MAX[field];
  const attrs = `data-draft="${esc(key)}" data-edit="${field}" maxlength="${max}" aria-label="${field === 'title' ? 'Title' : 'Description'}"`;
  // Title bhi kai line ki jagah mein: lamba title poora nazar aaye (us mein Enter = Save, nayi line nahi banti)
  return `<textarea rows="${field === 'title' ? 3 : rows}" ${attrs}>\n${esc(val)}</textarea>
    <div class="row between mt-12"><span class="muted small" data-count>${val.length} / ${max}</span><span class="row"><button type="button" class="btn sm ghost" data-act="edit-cancel" ${editAttrs(v, field, inDrawer)}>Cancel</button><button type="button" class="btn sm primary" data-act="edit-save" ${editAttrs(v, field, inDrawer)}>${ico('check', 'sm')}Save</button></span></div>
    ${hint ? `<div class="hint">${hint}</div>` : ''}`;
}
/**
 * Copy wala dabba: naam aur buttons ek line mein, neeche likha hua. edit = { v, field, inDrawer, can, hint, rows } ho
 * to saath "Edit"; edit khula ho to likhne ki jagah + Save / Cancel.
 */
function copyBox(label, text, field, edit = null) {
  if (edit?.can && editKey(edit.v, edit.field, edit.inDrawer) in state.draft) return `<div class="copybox"><div class="copybox-head"><h4>${label}</h4></div>${editForm(edit.v, edit.field, edit.inDrawer, edit)}</div>`;
  const editBtn = edit?.can ? `<button type="button" class="btn sm" data-act="edit-open" ${editAttrs(edit.v, edit.field, edit.inDrawer)}>${ico('edit', 'sm')}Edit</button>` : '';
  return `<div class="copybox"><div class="copybox-head"><h4>${label}</h4><span class="row">${editBtn}${copyBtn('Copy', text)}</span></div>${field}</div>`;
}

/* ------------------------------------------------------------ stepper */
function stepper(v) {
  const steps = v.steps || {};
  let note = '';
  let fail = '';
  // Aap ne "Stop" se roka, ya characters kam the (waits_for_chars): nakami nahi, is liye laal ki jagah narm rang. Characters
  // wali video ke saath saada zabaan mein kya hoga (robot ka jumla numbers ke saath pehle, jaisa aaya waisa).
  const stopped = wasStopped(v);
  const waits = !stopped && v.status === 'failed' && waitsChars(v);
  const tone = stopped || waits ? 'warn' : 'bad';
  const plain = waits ? `<div class="wait-chars"><b>Waiting for characters.</b> ${esc(waitCharsText(v))}</div>` : '';
  const items = STEPS.map((s, i) => {
    const st = steps[s.id] || {};
    const cls = st.status === 'done' ? 'done' : st.status === 'running' ? 'run' : st.status === 'failed' ? 'fail' : '';
    const node = cls === 'done' ? ico('check', 'sm') : cls === 'run' ? '<span class="spinner sm"></span>' : cls === 'fail' ? ico(stopped ? 'stop' : waits ? 'clock' : 'x', 'sm') : String(i + 1);
    if (cls === 'run' && st.note) note = `<div class="step-note"><span class="spinner sm"></span><span><b>${esc(s.label)}</b> — ${esc(st.note)}</span></div>`;
    if (cls === 'fail' && st.error) fail = `<div class="alert ${tone} step-fail">${ico(stopped ? 'stop' : 'alert')}<div><b>${esc(s.label)}</b> — ${esc(String(st.error).slice(0, 600))}${plain}</div></div>`;
    return `<div class="st ${cls}${cls === 'fail' && (stopped || waits) ? ' stop' : ''}"><div class="node">${node}</div><div class="name">${esc(s.label)}</div><div class="meta">${st.ms >= 1000 ? span(st.ms) : ''}</div></div>`;
  }).join('');
  if (!fail && v.status === 'failed' && v.error) fail = `<div class="alert ${tone} step-fail">${ico(stopped ? 'stop' : 'alert')}<div>${esc(String(v.error).slice(0, 600))}${plain}</div></div>`;
  return `<div class="stepper">${items}</div>${note}${fail}`;
}

/* --------------------------------------------------------------- head */
/** bare=true: drawer ke andar — naam drawer ke sar mein pehle se hai, yahan sirf angle aur haalat */
function videoHead(v, d, bare = false) {
  const title = curTitle(v);
  // Awaaz par kya laga (awaaz banne ke baad). Akeli Short par woh ginti jo ElevenLabs ko gayi: lafz + lehje ke tags.
  const sent = isShort(v) ? (d.videos || []).find((x) => x.id === v.id)?.short : null;
  const spent = !v.audio ? null : isShort(v) ? { chars: v.script?.voice_chars || sent?.voice_chars || v.audio.chars, usd: sent?.voice_usd || v.audio.est_usd } : { chars: v.audio.chars, usd: v.audio.est_usd };
  // Wild IQ ka khaas hissa (lib/segments.js): is video / Short mein kaunsa laga
  const seg = (d.segments?.names || {})[v.script?.segment || v.segment || ''];
  const sty = (d.segments?.styles || []).find((x) => x.id === v.idea?.style)?.name; // Short ka andaz (lib/segments.js SHORT_STYLES)
  const meta = `<div class="row vmeta">${videoBadge(v)}${seg ? `<span class="tag seg" title="Is video ka khaas hissa">${ico('spark', 'sm')}${esc(seg)}</span>` : ''}${sty ? `<span class="tag" title="Is Short ka andaz (Create Short mein chuna gaya)">${esc(sty)}</span>` : ''}${bare ? `${shortTag(v)}<span class="tag">${kindLabel(v.idea?.kind)}</span>` : ''}${v.render?.duration ? `<span class="tag">${ico('clock', 'sm')}${fmtDur(v.render.duration)}</span>` : ''}${spent?.chars ? `<span class="tag" title="ElevenLabs characters">${ico('mic', 'sm')}${Number(spent.chars).toLocaleString('en-US')} characters${spent.usd ? ` ≈ $${esc(spent.usd)}` : ''}</span>` : ''}</div>`;
  if (bare) return `<div class="vhead bare">${v.idea?.angle ? `<div class="angle">${esc(v.idea.angle)}</div>` : ''}${meta}</div>`;
  return `<div class="vhead">
    <div class="vhead-main">
      <div class="eyebrow">${esc(catOf(v.idea?.category).label)} · ${kindLabel(v.idea?.kind)}</div>
      <h2>${title ? esc(title) : 'Finding a topic…'}</h2>
      ${v.idea?.angle ? `<div class="angle">${esc(v.idea.angle)}</div>` : ''}
    </div>
    ${meta}
  </div>`;
}

/* ------------------------------------------------------------- review */
/** Lambi video ka review. inDrawer: drawer ke andar (Today ke card aur drawer ke edit alag alag khulte hain). */
function reviewPanel(v, d, inDrawer = false) {
  const seo = v.seo || {};
  const r = v.render || {};
  const times = d.settings.schedule.short_times || [];
  const chosenTitle = seo.chosen_title || 0;
  const chosenThumb = seo.chosen_thumb || 0;
  const poster = seo.thumbnails?.[chosenThumb]?.url || '';
  const clips = v.visuals?.lines || [];
  const can = videoCan(v, d).edit;

  // Title: teen mein se ek chunein; "Edit" chune hue title ko badalta hai (us dauran baqi do nahi dikhte)
  let titleBox;
  if (can && editKey(v, 'title', inDrawer) in state.draft) {
    titleBox = `<div class="copybox"><div class="copybox-head"><h4>Title</h4></div>${editForm(v, 'title', inDrawer, { hint: 'Chuna hua title badlega.' })}</div>`;
  } else {
    const group = `title-${++radioSeq}`;
    const titles = (seo.titles || []).map((t, i) => `<label class="opt ${i === chosenTitle ? 'on' : ''}"><input type="radio" name="${group}" value="${i}" ${i === chosenTitle ? 'checked' : ''} data-act="choose-title" data-id="${esc(v.id)}"><div><div class="t">${esc(t)}</div><div class="muted small">${String(t).length} characters</div></div></label>`).join('');
    titleBox = `<div><div class="copybox-head"><h4>Title</h4>${can && titles ? `<button type="button" class="btn sm" data-act="edit-open" ${editAttrs(v, 'title', inDrawer)} title="Chuna hua title badlein">${ico('edit', 'sm')}Edit</button>` : ''}</div><div class="opts">${titles || '<div class="muted small">No titles yet.</div>'}</div></div>`;
  }
  const thumbs = (seo.thumbnails || []).map((t, i) => `<button type="button" class="thumb ${i === chosenThumb ? 'on' : ''}" data-act="choose-thumb" data-id="${esc(v.id)}" data-i="${i}" data-yt="${v.youtube?.video_id && !isShort(v) ? '1' : ''}" title="${esc(t.text)}" aria-pressed="${i === chosenThumb}">${t.url ? `<img src="${esc(t.url)}" alt="${esc(t.text)}">` : esc(t.text)}<span class="pick">${ico('check', 'sm')}</span></button>`).join('');
  // teeno ki download (malik 2026-12-23): YouTube Studio ka "Test & compare" (A/B) sirf haath se hota hai — API nahi
  const thumbFiles = (seo.thumbnails || []).filter((t) => t.url);
  const thumbDl = thumbFiles.length ? `<div class="thumb-dl">${thumbFiles.map((t, i) => `<a class="btn sm" href="${esc(dl(t.url))}" download="thumbnail-${i + 1}.jpg">${ico('download', 'sm')}${i + 1}</a>`).join('')}<span class="muted small">A/B test: YouTube Studio → video → Thumbnail → Test &amp; compare, phir yeh ${thumbFiles.length} lagayein.</span>${v.youtube?.url && studioUrl(v.youtube.url) ? `<a class="btn sm" href="${esc(studioUrl(v.youtube.url))}" target="_blank" rel="noopener">${ico('ext', 'sm')}Open in Studio</a>` : ''}</div>` : '';
  const shorts = (r.shorts || []).map((s, i) => {
    const t = shortTitle(v, i);
    return `<div class="short">
      <div class="player portrait">${s.url ? `<video src="${esc(s.url)}" controls preload="metadata" playsinline></video>` : `<div>${ico('film')}<div class="small">${v.files_deleted_at ? 'File deleted' : 'Test mode'}</div></div>`}</div>
      <div class="t">${esc(t)}</div>
      <div class="muted small">${esc(s.duration)}s · ${esc(ampm(times[i] || times[0]))}</div>
      <div class="btns">${copyBtn('Copy title', t)}${s.url ? `<a class="btn sm" href="${esc(dl(s.url))}" download>${ico('download', 'sm')}Download</a>` : ''}</div>
    </div>`;
  }).join('');
  const tags = (seo.tags || []).join(', ');
  // Render ke waqt jin lines ki awaaz storage se nahi utri (render.silent, zyada se zyada 2): video mein woh jumle sirf
  // music par chalte hain. Malik Actions ka log nahi parhta, is liye yahin likha hai (2026-12-15).
  const silent = Array.isArray(r.silent) ? r.silent : [];
  const silentShorts = (r.shorts || []).map((s, i) => ((s.lines || []).some((x) => silent.includes(x)) ? i + 1 : 0)).filter(Boolean);
  const silentNote = silent.length ? `<div class="alert warn">${ico('alert')}<div><b>Silent ${silent.length === 1 ? 'line' : 'lines'}</b> — ${esc(silent.join(', '))}: render ke waqt ${silent.length === 1 ? 'is line' : 'in lines'} ki awaaz storage se nahi utri, video${silentShorts.length ? ` (aur Short ${silentShorts.join(', ')})` : ''} mein ${silent.length === 1 ? 'yeh jumla' : 'yeh jumle'} sirf music par chalte hain. Upload se pehle Details → "Re-render video" dabayein: muft hai, awaaz dobara nahi banti.</div></div>` : '';

  // Tarteeb: baen video + numbers, daen jo chunna hai (title, thumbnail); neeche poori chaurai mein Shorts aur copy karne wali cheezein
  return `<div class="review">
    <div class="review-main">
      <div class="player">${r.final_url ? `<video src="${esc(r.final_url)}" controls preload="metadata"${poster ? ` poster="${esc(poster)}"` : ''}></video>` : `<div>${ico('film', 'lg')}<div>${v.files_deleted_at ? 'Video file deleted to free storage' : 'No video file (test mode)'}</div></div>`}</div>
      ${r.final_url ? `<div class="row share">${copyBtn('Copy video link', shareUrl(r.final_url))}<a class="btn sm" href="${esc(r.final_url)}" target="_blank" rel="noopener">Open video ${ico('ext', 'sm')}</a><span class="muted small">Link bhej dein: bina download ke seedha chalti hai.</span></div>` : ''}
      ${silentNote}
      <div class="facts">
        <div><div class="v">${fmtDur(r.duration)}</div><div class="l">Duration</div></div>
        <div><div class="v">${v.script?.lines?.length || 0}</div><div class="l">Script lines</div></div>
        <div><div class="v">${clips.filter((x) => x.url).length}/${clips.length}</div><div class="l">Clips</div></div>
        <div><div class="v">${(r.shorts || []).length}</div><div class="l">Shorts</div></div>
      </div>
    </div>
    <div class="review-side">
      ${seo.by === 'fallback' ? `<div class="alert warn">${ico('alert')}<div><b>SEO made without AI</b> — SEO AI ke baghair bana (sirf script se). Approve se pehle "Redo SEO" dabayein.</div></div>` : ''}
      ${titleBox}
      <div><h4>Thumbnail</h4>${thumbs ? `<div class="thumbs">${thumbs}</div>${thumbDl}` : '<div class="muted small">No thumbnails were made.</div>'}</div>
    </div>
    <div class="review-wide">
      <div><h4>Shorts</h4>${shorts ? `<div class="shorts">${shorts}</div>` : '<div class="muted small">No Shorts were made.</div>'}</div>
      <div class="copy-grid">
        ${copyBox('Description', seo.description || '', `<textarea readonly rows="7" aria-label="Description">${esc(seo.description || '')}</textarea>`, { v, field: 'description', inDrawer, can })}
        ${shopNote(seo)}
        <div class="stack sm">
          ${copyBox('Tags', tags, `<input readonly aria-label="Tags" value="${esc(tags)}">`)}
          ${copyBox('Pinned comment', seo.pinned_comment || '', `<input readonly aria-label="Pinned comment" value="${esc(seo.pinned_comment || '')}">`)}
        </div>
      </div>
    </div>
  </div>`;
}

/**
 * Akeli Short ka hissa (lambi video ke reviewPanel ki jagah): baen khari video aur us ki file, daen upload ki cheezein —
 * title, description (chipkane ke liye tayyar) aur hashtags, har ek ka Copy. Teen titles, thumbnails, "N Shorts" aur
 * lambi video wali upload guide ke kai qadam Short ke hote hi nahi. Upload ke qadam (YouTube link, "Mark as uploaded") neeche Short ki apni upload guide mein hain.
 */
function shortPanel(v, d, inDrawer = true) {
  const s = v.render?.shorts?.[0] || {};
  const seo = v.seo || {};
  const title = curTitle(v);
  const tags = (seo.hashtags || []).join(' ');
  const can = videoCan(v, d).edit;
  const size = v.render?.size_mb ? ` (${esc(v.render.size_mb)} MB)` : '';
  return `<div class="review solo">
    <div class="review-main">
      <div class="player portrait">${s.url ? `<video src="${esc(s.url)}" controls preload="metadata" playsinline></video>` : `<div>${ico('film', 'lg')}<div>${v.files_deleted_at ? 'File deleted to free storage' : 'No file (test mode)'}</div></div>`}</div>
      ${s.url ? `<div class="row share"><a class="btn sm" href="${esc(dl(s.url))}" download>${ico('download', 'sm')}Download MP4${size}</a>${copyBtn('Copy video link', shareUrl(s.url))}</div>` : ''}
    </div>
    <div class="review-side">
      ${copyBox('Title', title, `<input readonly aria-label="Title" value="${esc(title)}">`, { v, field: 'title', inDrawer, can })}
      ${copyBox('Description', seo.description || '', `<textarea readonly rows="6" aria-label="Description">${esc(seo.description || '')}</textarea>`, { v, field: 'description', inDrawer, can, rows: 6 })}
      ${shopNote(seo)}
      ${copyBox('Hashtags', tags, `<input readonly aria-label="Hashtags" value="${esc(tags)}">${tags && (seo.description || '').includes(tags) ? '<div class="hint">Yeh description ke aakhir mein pehle se likhe hain.</div>' : ''}`)}
    </div>
  </div>`;
}

/* ------------------------------------------------------------ actions */
const approveBtn = (v, d) => {
  const busy = state.busy.has(v.id);
  return `<button class="btn gold lg" data-act="approve" data-id="${esc(v.id)}" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner sm on-gold"></span>' : ico('check')}${d.settings.youtube.mode === 'api' ? 'Approve &amp; upload' : 'Approve'}</button>`;
};
// YouTube page ka Reject (api/index.js videos/<id>/reject): upload nahi, badlav ke baad dobara Approve
const rejectBtn = (v) => (v.youtube?.video_id ? '' : `<button class="btn" data-act="yt-reject" data-id="${esc(v.id)}" ${state.busy.has(v.id) ? 'disabled' : ''}>${ico('x')}Reject</button>`);
const retryBtn = (v) => `<button class="btn primary" data-act="retry" data-id="${esc(v.id)}" ${state.busy.has(v.id) ? 'disabled' : ''}>${ico('redo')}${wasStopped(v) ? 'Retry from where it stopped' : 'Retry from failed step'}</button>`;
const redoBtns = (v) => `<button class="btn" data-act="retry" data-id="${esc(v.id)}" data-from="script">${ico('redo')}Rewrite script</button><button class="btn" data-act="retry" data-id="${esc(v.id)}" data-from="voice">${ico('mic')}Redo voice</button>`;
const watchBtn = (v) => (v.youtube?.url && isHttp(v.youtube.url) ? `<a class="btn" href="${esc(v.youtube.url)}" target="_blank" rel="noopener">${ico('yt')}Watch on YouTube</a>` : '');

/** Today ke card ke buttons (aaj ki lambi video) */
function videoActions(v, d) {
  const can = videoCan(v, d);
  const log = v.run_url ? `<a class="btn ghost" href="${esc(v.run_url)}" target="_blank" rel="noopener">View log ${ico('ext', 'sm')}</a>` : '';
  const details = `<button class="btn ghost" data-act="open-video" data-id="${esc(v.id)}">Details</button>`;
  if (can.busy) return `<div class="actions">${workingNote(v, 'yeh page khud update hota hai')}${log}</div>`;
  if (v.status === 'ready') return `<div class="actions">${can.approve ? approveBtn(v, d) + rejectBtn(v) : ''}${can.redo ? redoBtns(v) : ''}<a class="btn" href="#ideas">Change topic</a>${details}</div>`;
  if (can.retry && v.need_clips) return `<div class="actions"><button class="btn gold" data-act="open-video" data-id="${esc(v.id)}">${ico('film')}Give clips</button><a class="btn" href="#ideas">Choose another topic</a>${log}</div>`;
  if (can.retry) return `<div class="actions">${retryBtn(v)}<a class="btn" href="#ideas">Choose another topic</a>${log}</div>`;
  if (['approved', 'published'].includes(v.status)) return `<div class="actions">${watchBtn(v)}${details}</div>`;
  return `<div class="actions">${details}${log}</div>`;
}
/** "Robot kaam kar raha hai" + us kaam ka "Stop" (ya "Stopping…"): video ke apne page par bhi, sirf Activity mein nahi */
const workingNote = (v, tail) => `<span class="muted small working">Robot kaam kar raha hai — ${tail}.</span>${stopBtn(stopJobOf(v))}`;

/**
 * Drawer ke pehle card ka foot = ab malik ki baari ka ek kaam, Today wale hi qaide se (videoCan): robot kaam kar raha ho
 * to wohi baat aur "Stop" · Approve (ready) · Retry (failed). Upload ke qadam (YouTube link, "Mark as uploaded") neeche
 * upload guide mein hain; baqi kaam (dobara banana, log, delete) "More actions" mein.
 */
function drawerFoot(v, d, can) {
  if (can.busy) return `<div class="actions">${workingNote(v, 'yeh khud update hota hai')}</div>`;
  // Script manzoori ka intezar (Contract 3): lines Script tab mein, badalni hon to Today ke card par "Edit line"
  if (v.status === 'review') return `<div class="actions"><button class="btn gold" data-act="approve-script" data-id="${esc(v.id)}">${ico('check')}Approve script</button><span class="muted small">Lines Script tab mein; badalni hon to Today par "Edit line".</span></div>`;
  if (can.approve) return `<div class="actions">${approveBtn(v, d)}${rejectBtn(v)}</div>`;
  if (can.upload) return `<div class="actions"><button class="btn gold" data-act="approve" data-id="${esc(v.id)}" ${state.busy.has(v.id) ? 'disabled' : ''}>${ico('redo')}Upload again</button><span class="muted small">YouTube par abhi nahi gayi. Dabane se robot dobara upload karega (pehle gayi ho to dobara nahi).</span></div>`;
  if (can.retry && v.need_clips) return `<div class="actions"><button class="btn" data-act="retry" data-id="${esc(v.id)}">${ico('redo')}${v.need_clips.step === 'script' ? 'Try again with a new script' : 'Search for clips again'}</button><span class="muted small">Ya neeche apni clips dein.</span></div>`;
  if (can.retry) return `<div class="actions">${retryBtn(v)}</div>`;
  return watchBtn(v) ? `<div class="actions">${watchBtn(v)}</div>` : '';
}

/* ---------------------------------------------------------- clips needed */
/**
 * "Clips needed" (malik 2026-12-28; worker/lib/needclips.js): robot clips kam hone par ruka. Har line jis ki clip nahi:
 * talash ke links (Pexels, Pixabay, Wikimedia), AI (Google Flow) ka tayyar hukm, aur do upload: aam clip / AI clip (AI
 * wali par YouTube ka "altered content" khud Yes). Kaafi clips aate hi "Build with my clips".
 */
const FLOW_URL = 'https://labs.google/fx/tools/flow';
const CLIP_PART = 4e6; // api: ek request mein 4.4 MB tak (worker/lib/needclips.js PART)
const CLIP_MAX = 60e6;
const clipUp = {}; // "<video>|<line>" → upload ki haalat ("Uploading 40%"): drawer dobara bane to bhi dikhe
const clipLeft = (n) => {
  const got = Object.keys(n.got || {}).filter((id) => n.got[id]?.url);
  if (n.strict) return n.lines.filter((l) => !got.includes(l.id)).length; // Short: har clip lazmi (worker/lib/needclips.js leftOf)
  const key = n.lines.filter((l) => l.key).map((l) => l.id);
  return Math.max(0, n.want - got.length, key.length && !key.some((id) => got.includes(id)) ? 1 : 0);
};
function clipRow(v, n, l) {
  const g = n.got?.[l.id];
  const k = `${v.id}|${l.id}`;
  const up = clipUp[k];
  const pick = (ai, label) => `<label class="btn sm">${ico('upload', 'sm')}${label}<input type="file" accept="video/mp4,video/quicktime,video/webm" data-clip="${esc(l.id)}" data-id="${esc(v.id)}" data-ai="${ai}" hidden></label>`;
  const body = up ? `<div class="step-note"><span class="spinner sm"></span><span data-clip-up="${esc(k)}">${esc(up)}</span></div>`
    : g ? `<div class="nc-got"><video src="${esc(g.url)}#t=1" preload="metadata" controls muted playsinline></video><div><b>${ico('check', 'sm')}Clip received</b><span class="muted small">${g.dur ? `${g.dur}s` : ''}${g.ai ? ' · AI clip' : ''}</span><button class="btn sm danger" data-act="clip-remove" data-id="${esc(v.id)}" data-line="${esc(l.id)}">${ico('trash', 'sm')}Remove</button></div></div>`
    : `<div class="nc-do">
        <span class="nc-lbl">Find</span><span>${l.links.map((x) => `<a class="btn sm" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}${ico('ext', 'sm')}</a>`).join('')}</span>
        <span class="nc-lbl">Make with AI</span><span>${copyBtn('Copy AI prompt', l.prompt)}</span>
        <span class="nc-lbl">Give it here</span><span>${pick(0, 'Upload clip')}${pick(1, 'Upload AI clip')}</span>
      </div>`;
  return `<li class="nc-row${g ? ' got' : ''}"><div class="nc-text">${l.key && !n.strict ? '<span class="tag">Needed for the title</span>' : ''}<p>${esc(l.text)}</p>${l.shows ? `<p class="nc-show"><span>Clip mein yeh dikhna chahiye</span>${esc(l.shows)}</p>` : ''}</div>${body}</li>`;
}
function clipsPanel(v, can) {
  const n = v.need_clips;
  if (!n || v.status !== 'failed' || can.busy) return '';
  const what = isShort(v) ? 'Short' : 'video';
  const got = n.lines.filter((l) => n.got?.[l.id]?.url).length;
  const left = clipLeft(n);
  const key = !n.strict && n.lines.some((l) => l.key);
  const lead = n.strict
    ? `${isShort(v) ? 'Short' : 'Video'} ki ${n.total} mein se ${n.have} lines ki clip robot ko mil gayi. Baqi ke liye <b>${n.want === 1 ? 'yeh ek clip' : `yeh ${n.want} clips`}</b> chahiye. Har clip mein wohi dikhe jo line kehti hai.`
    : `${n.total} lines mein se ${n.lines.length} ki clip nahi mili. In mein se <b>kam az kam ${n.want}</b> ki clip dein, ${what} ban jayega${n.want < n.lines.length ? ' (zyada dein to aur acha)' : ''}.${key ? ' "Needed for the title" wali line pehle: title ka kaam wahi dikhati hai.' : ''}`;
  const first = Math.max(8, n.want + 3); // lambi video mein 40+ lines ho sakti hain: baqi band khane mein
  const show = n.lines.slice(0, first);
  const rest = n.lines.slice(first);
  const uploading = Object.keys(clipUp).some((k) => k.startsWith(`${v.id}|`));
  return `<section class="card nc">
    <div class="card-head"><h3>Clips needed: ${n.want}</h3><span class="badge ${left ? 'warn' : 'ok'}"><i class="dot"></i>${got} given</span></div>
    <div class="card-body">
      <p class="nc-lead">${lead}</p>
      ${n.links?.length ? `<p class="nc-all"><b>${esc(n.animal)}</b> ki sab clips: ${n.links.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(', ')}</p>` : ''}
      <p class="nc-all">Links par na mile to AI se: "Copy AI prompt" dabayein, <a href="${FLOW_URL}" target="_blank" rel="noopener">Google Flow</a> ya <a href="https://fal.ai/agent" target="_blank" rel="noopener">fal.ai</a> (roz 2 muft videos, card ki zaroorat nahi) mein paste karein, clip utar kar "Upload AI clip" se yahan dein. HD (1080p) kaafi hai, ${CLIP_MAX / 1e6} MB tak. YouTube ya kisi aur channel ki clip na dein: copyright.</p>
      <ul class="nc-list">${show.map((l) => clipRow(v, n, l)).join('')}</ul>
      ${rest.length ? `<details class="nc-more"${rest.some((l) => n.got?.[l.id] || clipUp[`${v.id}|${l.id}`]) ? ' open' : ''}><summary>${rest.length} more lines</summary><ul class="nc-list">${rest.map((l) => clipRow(v, n, l)).join('')}</ul></details>` : ''}
    </div>
    <div class="card-foot"><button class="btn gold" data-act="clips-go" data-id="${esc(v.id)}" ${left || uploading || state.busy.has(v.id) ? 'disabled' : ''}>${ico('check')}Build with my clips</button><p class="hint">${left ? `Abhi ${left} clip aur chahiye.` : uploading ? 'Clip upload ho rahi hai.' : `Tayyar. Robot isi script par ${n.step === 'script' ? 'aage barhega' : 'clips laga kar banayega; awaaz wahi rahegi'}.`}</p></div>
  </section>`;
}
/** Browser file khol kar lambai aur size napta hai (na khule to clip video mein bhi nahi lagegi) */
const clipInfo = (file) => new Promise((resolve, reject) => {
  const el = document.createElement('video');
  const url = URL.createObjectURL(file);
  const end = (fn, x) => {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
    fn(x);
  };
  const bad = () => end(reject, new Error('Yeh file nahi khuli. MP4 (H.264) wali clip dein.'));
  const timer = setTimeout(bad, 20000);
  el.preload = 'metadata';
  el.muted = true;
  el.onerror = bad;
  el.onloadedmetadata = () => (Number.isFinite(el.duration) && el.videoWidth ? end(resolve, { dur: el.duration, w: el.videoWidth, h: el.videoHeight }) : bad());
  el.src = url;
});
/** Ek line ki clip: naap, phir tukron mein upload */
async function clipUpload(input) {
  const file = input.files?.[0];
  const { id, clip: line, ai } = input.dataset;
  if (!file) return;
  if (file.size > CLIP_MAX) {
    input.value = '';
    throw new Error(`Clip ${fmtSize(file.size)} ki hai. ${CLIP_MAX / 1e6} MB tak ki dein: website par HD (1080p) wali chunein, 4K nahi.`);
  }
  const k = `${id}|${line}`;
  const say = (t) => {
    clipUp[k] = t;
    const el = $$('[data-clip-up]').find((x) => x.dataset.clipUp === k);
    if (el) el.textContent = t;
    else if (state.drawer?.id === id) renderDrawer();
  };
  try {
    const m = await clipInfo(file);
    const of = Math.max(1, Math.ceil(file.size / CLIP_PART));
    say('Uploading…');
    for (let part = 1; part <= of; part++) {
      const q = new URLSearchParams({ line, part, of, ai, dur: m.dur.toFixed(2), w: m.w, h: m.h });
      const send = () => api('POST', `/api/videos/${id}/clip?${q}`, undefined, { body: file.slice((part - 1) * CLIP_PART, part * CLIP_PART), type: 'application/octet-stream' });
      await send().catch((e) => (/Internet|Server 5/.test(e.message) ? send() : Promise.reject(e))); // net ka jhatka: ek dafa dobara
      say(part < of ? `Uploading ${Math.round((part / of) * 100)}%` : 'Saving…');
    }
    toast('Clip received');
  } finally {
    delete clipUp[k];
    input.value = '';
    if (state.drawer?.id === id) {
      const fresh = await api('GET', `/api/videos/${id}`).catch(() => null);
      if (fresh?.video && state.drawer?.id === id) state.drawer = fresh.video;
      renderDrawer();
    }
  }
}

/* ---------------------------------------------------------- upload guide */
// YouTube Studio mein ek video upload karne ke saare qadam, tarteeb se. List robot banata hai (worker/lib/uploadkit.js):
// drawer wali video ki GET /api/videos/:id ke saath aati hai (state.guide), aaj ki video ki /api/state mein
// (upload_guide). Yahan sirf dikhana aur tick yaad rakhna hai — qadmon ki list yahan kahin likhi nahi.
//
// Tick teen jagah rehte hain (har qadam khud batata hai, step.save):
//   'browser'  → is browser mein, is video ke: localStorage guide.ticks.browser ("dx-kit-<id>") = qadmon ki ids
//   'settings' → channel ki ek dafa wali settings: server par (settings.youtube.setup_done), sab videos ke liye
//   'auto'     → server khud batata hai (step.done): tick ka khana nahi, us ki jagah dashboard ka apna kaam
//                (YouTube link + "Mark as uploaded", Short ka "Mark done", handle ke liye Settings)
// Purani checklist isi key mein apni 7 lines ke number rakhti thi: guide.legacy unhein naye qadmon ki ids mein badalta hai.
const kitMem = {}; // key → ids. Private mode mein localStorage nahi chalta: tab tick page khula rehne tak yaad rehte hain.
function kitSave(key, list) {
  kitMem[key] = list;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* private mode: tick sirf is dafa */
  }
}
function kitTicks(guide) {
  const key = guide.ticks?.browser || `dx-kit-${guide.video_id}`;
  let list = kitMem[key];
  if (!list) {
    try {
      const a = JSON.parse(localStorage.getItem(key) || '[]');
      list = Array.isArray(a) ? a : [];
    } catch {
      list = [];
    }
    kitMem[key] = list;
  }
  if (list.some((x) => typeof x !== 'string')) {
    // purani checklist ke number → naye qadmon ki ids; is ke baad sirf ids hi likhi jati hain
    list = [...new Set(list.flatMap((x) => (typeof x === 'number' ? guide.legacy?.[x] || [] : typeof x === 'string' ? [x] : [])))];
    kitSave(key, list);
  }
  return list;
}
function kitForget(id) {
  delete kitMem[`dx-kit-${id}`];
  try {
    localStorage.removeItem(`dx-kit-${id}`);
  } catch {
    /* koi baat nahi */
  }
}
/** Is video ki guide jo abhi haath mein hai: drawer wali, ya aaj ki video wali */
const guideOf = (id, inDrawer) => {
  const g = inDrawer ? state.guide : state.data?.upload_guide;
  return g && g.video_id === id ? g : null;
};
/** Guide kis video par dikhti hai: lambi video Approve ke baad, akeli Short ban'te hi — aur sirf manual upload mein */
const showsGuide = (v, d) => d.settings.youtube.mode !== 'api' && (isShort(v) ? ['ready', 'approved', 'published'] : ['approved', 'published']).includes(v.status);
/**
 * Haath se lagaya hua nishan wapas ho sakta hai? (API: manual-undo.) Robot ki apni upload (API mode) yahan se wapas nahi
 * hoti. kind 'long' = "Mark as uploaded"; 'short' = us Short ka "Mark done" (akeli Short: index 0).
 */
function undoable(v, kind, i = 0) {
  const y = v.youtube || {};
  const s = y.shorts?.[i];
  const marked = Boolean(s?.manual_url) && !s.video_id;
  if (isShort(v)) return v.status === 'published' && y.mode !== 'api' && marked;
  return kind === 'short' ? marked : v.status === 'published' && y.mode !== 'api';
}
const undoBtn = (v, kind, i = 0) => (undoable(v, kind, i) ? `<button type="button" class="btn sm ghost" data-act="undo-done" data-id="${esc(v.id)}" data-kind="${kind}" data-i="${i}" title="Ghalti se dab gaya ho to wapas">${ico('undo', 'sm')}Undo</button>` : '');

/*
 * Upload guide ka apna roop: YouTube ke rang (malik, 2026-12-18: "upload guide par koi aisa design ho jaisy youtube ka
 * design hoga red color ka koi professional", phir "ya button sy popup … dekhlo jaisa acha lgy"). Dashboard ka baqi
 * hissa "Ink & Gold" hi rehta hai; sirf yeh guide (banner + popup) laal hai. Today aur drawer mein ab sirf chhota banner
 * (guideCard): ginti, agla qadam, aur "Open upload guide". Poori guide popup (#dlgGuide) mein khulti hai.
 */
/** Play-button ka nishan (koi wordmark nahi): gol konon wala dabba currentColor, tikon --yt-play (CSS) */
const ytMark = (cls = '') => `<svg class="yt-mark ${cls}" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5.6"/><path d="M11.2 5.6v8.8l7.4-4.4z"/></svg>`;
/** Ginti ka gol paimana (sufaid, laal patti par): "N of M done" */
const ytRing = (got, total) => `<div class="yt-prog" role="img" aria-label="${got} of ${total} steps done"><span class="yt-ring" style="--p:${total ? Math.round((got / total) * 100) : 0}">${total && got === total ? ico('check', 'sm') : `<b>${got}</b>`}</span><span class="yt-prog-t"><b>${got} of ${total}</b>steps done</span></div>`;
/** YouTube ka apna link (Studio, video): laal button play ke nishan ke saath */
const ytUrl = (u) => {
  try {
    return /(^|\.)(youtube\.com|youtu\.be)$/i.test(new URL(u).hostname);
  } catch {
    return false;
  }
};
/** Qadam ki ek cheez: copy (chipkane ka matn), file (download), link (naye tab mein), pick (Studio mein chunne wala option) */
/** Title se file ka naam: "America Ka Atomic Bomb Leak Kaise Hua? #Shorts" → "America-Ka-Atomic-Bomb-Leak-Kaise-Hua.mp4" */
const fileName = (title, name) => {
  const ext = (/\.[a-z0-9]+$/i.exec(name || '') || [''])[0];
  const base = String(title || '').replace(/#\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 90);
  if (!base) return name || '';
  const tail = /thumbnail/i.test(name || '') ? `-${String(name).replace(ext, '')}` : /captions-hi/i.test(name || '') ? '-hindi' : /captions/i.test(name || '') ? '-english' : '';
  return `${base}${tail}${ext}`;
};
const named = (url, name) => (name && url && (url.startsWith('/gh/') || url.startsWith('/files/')) ? `${dl(url)}&name=${encodeURIComponent(name)}` : dl(url));
function guideItem(it, title = '') {
  if (it.kind === 'file' && title) {
    const n = fileName(title, it.name);
    return isHttp(it.url) || String(it.url || '').startsWith('/') ? `<div class="kit-item"><a class="btn sm" href="${esc(named(it.url, n))}" download="${esc(n)}">${ico('download', 'sm')}${esc(it.label)}</a></div>` : '';
  }
  if (it.kind === 'copy') return `<div class="kit-item">${copyBtn(`Copy ${it.label}`, it.text)}<span class="muted small trunc">${esc(String(it.text).split('\n')[0].slice(0, 140))}</span></div>`;
  // file ka link dashboard ka apna rasta ("/gh/…", "/files/…") ya purana poora https link hota hai; kuch aur ho to button nahi banta
  if (it.kind === 'file') return isHttp(it.url) || String(it.url || '').startsWith('/') ? `<div class="kit-item"><a class="btn sm" href="${esc(dl(it.url))}" download="${esc(it.name || '')}">${ico('download', 'sm')}${esc(it.label)}</a></div>` : '';
  if (it.kind === 'link') return isHttp(it.url) ? `<div class="kit-item"><a class="btn sm${ytUrl(it.url) ? ' yt' : ''}" href="${esc(it.url)}" target="_blank" rel="noopener">${ytUrl(it.url) ? ytMark() : ''}${esc(it.label)} ${ico('ext', 'sm')}</a></div>` : '';
  // Studio ka rasta ("Settings → Channel → …") chhoti pills ki breadcrumb; aakhri pill (jo chunna hai) gehri
  if (it.kind === 'pick') {
    const parts = String(it.label || '').split(/\s*→\s*/).filter(Boolean);
    // pill aur us ke baad ka teer ek saath (lambi line tootay to teer agli line ke shuru mein akela na rahe)
    const sep = `<span class="sep" aria-hidden="true">${ico('chev', 'sm')}</span>`;
    return `<div class="kit-pick yt-path">${parts.map((p) => `<span class="crumb"><span class="pill">${esc(p)}</span>${sep}</span>`).join('')}<b class="pill last">${esc(it.text)}</b></div>`;
  }
  return '';
}
/** "Copied ✓": guide ke Copy button par thori der (toast ki jagah; sunne walon ke liye #guideSay) */
function copiedMark(btn) {
  if (!btn.dxWas) {
    btn.dxWas = btn.innerHTML;
    btn.style.minWidth = `${btn.offsetWidth}px`; // lafz chhota ho to button sukar kar saath wali cheez na hilaye
  }
  btn.innerHTML = `${ico('check', 'sm')}Copied`;
  btn.classList.add('copied');
  const say = $('#guideSay');
  if (say) say.textContent = 'Copied';
  clearTimeout(btn.dxCopied);
  btn.dxCopied = setTimeout(() => {
    btn.innerHTML = btn.dxWas;
    btn.dxWas = '';
    btn.style.minWidth = '';
    btn.classList.remove('copied');
    if (say) say.textContent = '';
  }, 1800);
}
/** 'auto' qadam par tick ki jagah dashboard ka apna kaam */
function guideOwn(s, done, v) {
  const id = esc(v.id);
  if (s.id === 'ch-handle') return done ? '' : `<div class="kit-item"><button type="button" class="btn sm" data-act="kit-go" data-go="#settings/channel">${ico('gear', 'sm')}Open Settings → Channel</button></div>`;
  if (s.id === 'uploaded') {
    // YouTube link + "Mark as uploaded" (akeli Short par wohi button; API ko Short ke taur par jata hai). Likha hua link
    // draft mein rehta hai. Ho chuka ho to link badla ja sakta hai ("Save link"), aur ghalti ho to "Undo".
    const short = isShort(v);
    const key = `link|${v.id}`;
    return `<div class="kit-item kit-linkrow"><div class="kit-link"><input type="url" data-yt-link data-draft="${esc(key)}" aria-label="YouTube link" placeholder="Paste the YouTube link (${short ? 'https://youtube.com/shorts/…' : 'https://youtu.be/…'})" value="${esc(draftOf(key, v.youtube?.url || ''))}"></div>
      <button type="button" class="btn sm primary" data-act="${short ? 'short-done' : 'manual-done'}" data-id="${id}"${short ? ' data-i="0"' : ''}>${ico('check', 'sm')}${done ? 'Save link' : 'Mark as uploaded'}</button>${done ? undoBtn(v, short ? 'short' : 'long') : ''}</div>`;
  }
  if (Number.isInteger(s.index)) {
    // lambi video ki ek Short: "Mark done" (link ke baghair); ho chuki ho to nishan aur "Undo"
    return `<div class="kit-item">${done ? `${badge('ok', 'Done')}${undoBtn(v, 'short', s.index)}` : `<button type="button" class="btn sm" data-act="short-done" data-id="${id}" data-i="${s.index}">${ico('check', 'sm')}Mark done</button>`}</div>`;
  }
  return '';
}
/**
 * Ek qadam: gol nishan (tick ka button; 'auto' par sirf nishan), naam, ek line ki hidayat, phir us ki cheezein.
 * where = 'd' (drawer wali guide) / 'p' (Today wali): tick isi se sahi guide dhoondta hai. current = pehla baqi qadam.
 */
function guideStep(s, { n = 0, done, v, where, current = false }) {
  const mark = done ? ico('check', 'sm') : n || '';
  const num = s.save === 'auto'
    ? `<span class="num auto" title="${done ? 'Done' : 'Yeh khud tick hota hai'}">${mark}</span>`
    : `<button type="button" class="num" data-act="kit-tick" data-id="${esc(v.id)}" data-step="${esc(s.id)}" data-save="${esc(s.save)}" data-where="${where}" aria-pressed="${done}" aria-label="${esc(s.title)}" title="${done ? 'Mark as not done' : 'Mark as done'}">${mark}</button>`;
  const body = `${s.missing ? `<div class="kit-item"><span class="muted small">${esc(s.missing)}</span></div>` : ''}${(s.items || []).map((it) => guideItem(it, (s.items || []).find((x) => x.kind === 'copy' && x.label === 'Title')?.text || curTitle(v))).join('')}${guideOwn(s, done, v)}`;
  return `<div class="kit-step${done ? ' done' : ''}${s.optional ? ' optional' : ''}${current ? ' current' : ''}" data-step="${esc(s.id)}"${current ? ' aria-current="step"' : ''}>${num}<div>
      <div class="t">${esc(s.title)}${s.optional ? ' <span class="tag">Optional</span>' : ''}${current ? ' <span class="tag now">Up next</span>' : ''}</div>
      <div class="d">${esc(s.hint || '')}</div>
      ${body ? `<div class="kit-items">${body}</div>` : ''}
    </div></div>`;
}
/**
 * Guide ka hisaab, banner aur popup dono ke liye ek jagah: kaunsa qadam ho chuka, ginti (sirf is video ke zaroori
 * qadam — Optional aur channel ki ek dafa wali settings nahi), qadmon ke number (ek dafa wali settings ke nahi), aur
 * current = dikhne ki tarteeb mein pehla zaroori qadam jo abhi nahi hua (ek dafa wali settings nahi: naye channel ka
 * "Advanced features" mahinon baqi reh sakta hai, aur popup har dafa wahin na khule).
 */
function guideModel(v, g) {
  const ticks = new Set(kitTicks(g));
  // 'uploaded': link ke baghair "Mark as uploaded" hui video bhi ho chuki hai (guide sirf save hua link dekhti hai)
  const isDone = (s) => (s.save === 'browser' ? ticks.has(s.id) : Boolean(s.done) || (s.id === 'uploaded' && v.status === 'published'));
  const need = g.steps.filter((s) => !s.once && !s.optional);
  const order = (g.groups || []).flatMap((grp) => g.steps.filter((s) => s.group === grp.id));
  const num = {};
  let n = 0;
  for (const grp of g.groups || []) {
    const steps = g.steps.filter((s) => s.group === grp.id);
    if (!steps.every((s) => s.once)) for (const s of steps) num[s.id] = (n += 1);
  }
  const current = order.find((s) => !s.once && !s.optional && !isDone(s)) || null;
  return { isDone, need, got: need.filter(isDone).length, num, current };
}
/**
 * Upload guide ka banner (Today aur drawer, Approve ke baad): laal patti (play ka nishan, "Upload to YouTube", chuna
 * hua title, ginti), neeche agla qadam aur "Open upload guide" — jo poori guide popup mein kholta hai. Class "kit"
 * rehti hai: "Upload" / Approve ke baad drawer isi par scroll karta hai.
 */
function guideCard(v, d, inDrawer = false) {
  const g = guideOf(v.id, inDrawer);
  const title = curTitle(v);
  const card = (ring, foot) => `<section class="card kit yt-banner" data-guide="${esc(v.id)}"><div class="yt-band">${ytMark('lg')}<div class="grow"><h3>Upload to YouTube</h3>${title ? `<div class="yt-sub">${esc(title)}</div>` : ''}</div>${ring}</div><div class="yt-cta">${foot}</div></section>`;
  if (!g) return card('', `<div class="muted small">Guide aa rahi hai…</div>`);
  if (!g.ready) return card('', `<div class="alert">${ico('info')}<div>${esc(g.why || '')}</div></div>`);
  const m = guideModel(v, g);
  const cur = m.current;
  const next = cur
    ? `<div class="yt-next"><span class="lbl">Next step</span><b>${m.num[cur.id] ? `${m.num[cur.id]}. ` : ''}${esc(cur.title)}</b></div>`
    : `<div class="yt-next all"><span class="mark">${ico('check', 'sm')}</span><b>All steps done</b></div>`;
  return card(ytRing(m.got, m.need.length), `${next}<button type="button" class="btn yt lg" data-act="guide-open" data-id="${esc(v.id)}" data-where="${inDrawer ? 'd' : 'p'}" aria-haspopup="dialog">${ytMark()}Open upload guide</button>`);
}
/**
 * Popup ke hisse: sar (laal: nishan, naam, title, ginti) aur har hissa (group) alag HTML — taake polling aur tick sirf
 * woh hissa badlein jo badla. Jis hisse ke saare zaroori qadam ho chuke woh ek line ban jata hai ("Upload · done",
 * dabane se khulta hai). Channel ki ek dafa wali settings yahan NAHI (malik, 2026-12-18: "one time setup yaha tou ni
 * ayega wo tou kahi aur ayega"): un ki jagah Settings → Publishing ka card (channelSetupCard); yahan sirf ek line jab tak
 * woh baqi hon ("Channel setup: X of 6 done", "Open channel setup"), sab ho jayen to kuch nahi.
 */
function guideParts(v, g, where) {
  const m = guideModel(v, g);
  const id = esc(v.id);
  const head = `${ytMark('lg')}<div class="yt-title"><h3 id="guideTitle">Upload to YouTube</h3><div class="yt-sub">${esc(curTitle(v))}</div></div>${ytRing(m.got, m.need.length)}`;
  const step = (s) => guideStep(s, { n: m.num[s.id] || 0, done: m.isDone(s), v, where, current: m.current?.id === s.id });
  const setup = setupLine(g);
  const groups = (g.groups || []).map((grp) => {
    const steps = g.steps.filter((s) => s.group === grp.id);
    if (!steps.length || steps.every((s) => s.once)) return null; // ek dafa wali settings: Settings mein
    const open = Boolean(state.kitOpen[grp.id]);
    const k = esc(grp.id);
    const fold = (label) => `<button type="button" class="kit-fold" data-act="kit-fold" data-id="${id}" data-k="${k}" aria-expanded="${open}"><span class="mark">${ico('check', 'sm')}</span><span class="grow">${label}</span><span class="more">${open ? 'Hide' : 'Show'}${ico('chev', 'sm')}</span></button>`;
    const req = steps.filter((s) => !s.optional);
    if ((req.length ? req : steps).every(m.isDone)) {
      const extra = steps.filter((s) => s.optional && !m.isDone(s)).length;
      return { id: grp.id, html: `<div class="kit-group folded${open ? ' open' : ''}" data-group="${k}">${fold(`<b>${esc(grp.title)}</b><span class="ok">done</span>${extra ? `<span class="muted">· ${extra} optional</span>` : ''}`)}${open ? steps.map(step).join('') : ''}</div>` };
    }
    return { id: grp.id, html: `<div class="kit-group" data-group="${k}"><h4>${esc(grp.title)}</h4>${steps.map(step).join('')}</div>` };
  }).filter(Boolean);
  return { head, groups: setup ? [setup, ...groups] : groups, current: m.current?.id || '' };
}
/**
 * Channel ki ek dafa wali settings ki ginti: /api/state ka channel_setup (Settings mein tick ke baad taza), warna guide
 * ke apne ek dafa wale qadam. Sab ho chuke hon (ya koi qadam hi na ho) to null.
 */
function channelSetupNow(g) {
  const steps = state.data?.channel_setup?.steps || (g?.steps || []).filter((s) => s.once);
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length };
}
function setupLine(g) {
  const cs = channelSetupNow(g);
  if (!cs.total || cs.done >= cs.total) return null;
  return { id: 'setup-line', html: `<div class="yt-setupline" data-group="setup-line"><span class="mark">${ico('gear', 'sm')}</span><span class="grow"><b>Channel setup: ${cs.done} of ${cs.total} done</b> <span class="muted">— one time, in Settings</span></span><button type="button" class="btn sm" data-act="kit-go" data-go="#settings/publishing" data-k="channel-setup">Open channel setup</button></div>` };
}
/**
 * Settings → Publishing: "YouTube channel setup (one time)" — wohi YouTube roop (laal patti, number wali timeline, laal
 * tick, pills, button). Tick wahi purana kit-tick (save 'settings' → settings.youtube.setup_done), is liye pehle ke tick
 * yahan bhi lage hain. ch-phone / ch-advanced ka tick hi video ki guide ke qadam badalta hai (thumbnail, pin, A/B test…).
 */
function channelSetupCard(d) {
  const cs = channelSetupNow(null);
  if (!d || !cs.total) return '';
  const cur = cs.steps.find((s) => !s.done);
  const steps = cs.steps.map((s, i) => guideStep(s, { n: i + 1, done: Boolean(s.done), v: { id: '' }, where: 's', current: cur?.id === s.id })).join('');
  return `<section class="card yt-banner yt-setup" id="channelSetup"><div class="yt-band">${ytMark('lg')}<div class="grow"><h3>YouTube channel setup (one time)</h3><div class="yt-sub">YouTube Studio mein yeh sirf ek dafa karna hai, har video par nahi. Jo ho jaye us ke gol nishan par tick lagayein.</div></div>${ytRing(cs.done, cs.total)}</div><div class="yt-guide yt-setup-body">${steps}</div></section>`;
}
/** Popup kis video ki guide dikha raha hai ({ id, where }) aur us ka aakhri banaya hua HTML (sirf badla hissa badle) */
const guidePaint = { head: '', order: '', groups: new Map() };
const guideVideo = (at) => (at.where === 'd' ? (state.drawer?.id === at.id ? state.drawer : null) : state.data?.today?.video?.id === at.id ? state.data.today.video : null);
/**
 * Popup ko taza karo. full = poora naya (khulte waqt). Warna (polling, tick, "Mark as uploaded" ke baad) sirf sar aur
 * woh hisse jin ka HTML badla — popup band nahi hota, scroll wahin rehta hai, aur jis hisse mein link likha ja raha ho
 * woh us waqt nahi badalta (agli dafa). Data na mile (drawer band, aaj ki video badli) to jo dikh raha hai wohi rahe.
 */
function paintGuide(full = false) {
  const at = state.guideAt;
  const head = $('#guideHead');
  const body = $('#guideBody');
  if (!at || !head || !body) return;
  const v = guideVideo(at);
  const g = v && guideOf(at.id, at.where === 'd');
  if (!g?.ready) {
    if (full) {
      head.innerHTML = `${ytMark('lg')}<div class="yt-title"><h3 id="guideTitle">Upload to YouTube</h3></div>`;
      body.innerHTML = `<div class="alert">${ico('info')}<div>${esc(g?.why || 'Guide aa rahi hai…')}</div></div>`;
      Object.assign(guidePaint, { head: '', order: '', groups: new Map() });
    }
    return;
  }
  const parts = guideParts(v, g, at.where);
  if (full || parts.head !== guidePaint.head) {
    head.innerHTML = parts.head;
    guidePaint.head = parts.head;
  }
  const order = parts.groups.map((x) => x.id).join('|');
  if (full || order !== guidePaint.order) {
    const top = body.scrollTop;
    body.innerHTML = `<p class="yt-intro">YouTube Studio mein upar se neeche chalein. Jo qadam ho jaye us ke gol nishan par tick lagayein.</p>${parts.groups.map((x) => x.html).join('')}`;
    if (!full) body.scrollTop = top;
    guidePaint.order = order;
    guidePaint.groups = new Map(parts.groups.map((x) => [x.id, x.html]));
    return;
  }
  for (const x of parts.groups) {
    if (guidePaint.groups.get(x.id) === x.html) continue;
    const el = $$('[data-group]', body).find((e) => e.dataset.group === x.id);
    if (!el) continue;
    const a = document.activeElement;
    if (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) continue; // likha ja raha hai: agli dafa
    const focus = a && el.contains(a) && a.dataset.act ? [a.dataset.act, a.dataset.step || '', a.dataset.k || '', a.dataset.i || ''] : null;
    const b0 = body.getBoundingClientRect();
    const r0 = el.getBoundingClientRect();
    el.outerHTML = x.html;
    guidePaint.groups.set(x.id, x.html);
    const nu = $$('[data-group]', body).find((e) => e.dataset.group === x.id);
    if (!nu) continue;
    // hissa simat gaya aur us ka sar upar nazar se bahar tha: simti hui line upar nazar mein (agla hissa saamne)
    const r1 = nu.getBoundingClientRect();
    if (r0.top < b0.top && r1.height < r0.height) body.scrollTop += r1.top - (b0.top + 8);
    // tick / Show ka button dobara bana: keyboard ka focus usi button par wapas
    if (focus) $$('[data-act]', nu).find((e) => [e.dataset.act, e.dataset.step || '', e.dataset.k || '', e.dataset.i || ''].join('|') === focus.join('|'))?.focus({ preventScroll: true });
  }
}
/** Popup kholo; har dafa pehle baqi qadam par (us ka hissa pehla qadam ho to hisse ke sar se) */
function openGuide(id, where) {
  const dlg = $('#dlgGuide');
  if (!dlg) return;
  state.guideAt = { id, where: where === 'd' ? 'd' : 'p' };
  paintGuide(true);
  if (!dlg.open) dlg.showModal();
  const body = $('#guideBody');
  body.scrollTop = 0;
  const cur = $('.kit-step.current', body);
  if (!cur) return;
  const grp = cur.closest('.kit-group');
  const to = grp && $('.kit-step', grp) === cur ? grp : cur;
  // offsetTop (layout ka faasla): khulte waqt dialog "pop" animation mein chhota hota hai, getBoundingClientRect ghalat deta
  body.scrollTop = Math.max(0, to.offsetTop - body.offsetTop + (to === grp ? 6 : -6));
}
function closeGuide() {
  const dlg = $('#dlgGuide');
  if (dlg?.open) dlg.close();
}
/** Popup band hua (X, Esc, dhundla hissa, ya kisi kaam ne band kiya) */
function guideClosed() {
  state.guideAt = null;
  Object.assign(guidePaint, { head: '', order: '', groups: new Map() });
}
/** Guide ka banner wahin dobara (tick ya Show / Hide ke baad) aur khula popup bhi: baqi page aur chalti video ko nahi chherta */
function redrawKit(id) {
  const d = state.data;
  const page = $('#content .kit');
  if (page && d.today.video?.id === id) page.outerHTML = guideCard(d.today.video, d, false);
  const inDrawer = $('#videoBody .kit');
  if (inDrawer && state.drawer?.id === id) {
    inDrawer.outerHTML = guideCard(state.drawer, d, true);
    drawerHtml = drawerMarkup().stable; // DOM ab wohi hai jo naya HTML banata: agli polling ise dobara na banaye
  }
  if (state.guideAt?.id === id && $('#dlgGuide')?.open) paintGuide();
  // Settings → Publishing ka channel setup card (tick wahin laga ho; Settings mein kuch likha ho to page khud nahi badalta)
  const setup = $('#content #channelSetup');
  if (setup) setup.outerHTML = channelSetupCard(d);
  applyPending();
}

/* -------------------------------------------------------- social media */
// Facebook / Instagram / TikTok par ek click (Deep Explorer TV se copy 2026-12-19; wahan malik: "aik click krun dashboard sy youtube k elawa baki jaga
// video upload hoi jye", "btao button kaisy flow clear kryga confuse na krdy"). Ek button, har line apna haal khud
// batati hai; malik ka kaam sirf TikTok ki line par phone mein "Post" daba kar "Done". Server: worker/lib/social.js,
// API: POST /api/videos/:id/social (plan + Facebook abhi schedule), /social-row { row, act: cancel | retry | done }.
const SOC_NAMES = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
const SOC_ORDER = ['facebook', 'instagram', 'tiktok'];
const socWhen = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });
const socWhat = (r) => `${r.piece === 'long' ? 'Long video' : `Short ${Number(r.index) + 1}`} → ${SOC_NAMES[r.platform] || r.platform}`;
const socShows = (v) => ['ready', 'approved', 'published'].includes(v.status) && Boolean(v.render);
function socState(v, r, now) {
  const id = esc(v.id);
  const b = (act, label, icon, cls = '') => `<button type="button" class="btn sm ${cls}" data-act="soc-row" data-id="${id}" data-row="${esc(r.id)}" data-do="${act}">${icon ? ico(icon, 'sm') : ''}${label}</button>`;
  const open = isHttp(r.link) ? `<a class="btn sm ghost" href="${esc(r.link)}" target="_blank" rel="noopener">Open ${ico('ext', 'sm')}</a>` : '';
  const past = Date.parse(r.at) <= now;
  const note = r.note && r.status !== 'failed' ? `<div class="soc-note">${esc(r.note)}</div>` : '';
  const st = (kind, label, live = false) => `<span class="soc-st">${badge(kind, label, live)}</span>`;
  switch (r.status) {
    case 'waiting': return `${st('', 'Waiting')}<span class="soc-do">${b('cancel', 'Cancel', 'x', 'ghost')}</span>`;
    case 'working': return st('live', 'Uploading…', true);
    case 'prepared': return `${st('info', past ? 'Posting…' : 'Ready')}<span class="soc-do">${b('cancel', 'Cancel', 'x', 'ghost')}</span>${note}`;
    case 'scheduled': return past ? `${st('ok', 'Posted')}<span class="soc-do">${open}</span>` : `${st('info', 'Scheduled')}<span class="soc-do">${open}${b('cancel', 'Cancel', 'x', 'ghost')}</span>${note}`;
    case 'posted':
    case 'done': return `${st('ok', 'Posted')}<span class="soc-do">${open}</span>`;
    case 'draft': return `${st('warn', 'Phone par "Post" dabayein')}<span class="soc-do">${r.caption ? copyBtn('Caption', r.caption) : ''}${b('done', 'Done', 'check', 'primary')}</span>${note}`;
    case 'failed': return `${st('bad', 'Failed')}<span class="soc-do">${b('retry', 'Retry', 'redo')}</span><div class="soc-err">${esc(r.error || '')}</div>`;
    case 'cancelled': return `${st('', 'Cancelled')}<span class="soc-do">${b('retry', 'Retry', 'redo', 'ghost')}</span>`;
    default: return '';
  }
}
const socViews = (r) => (typeof r.views === 'number' ? `<span class="soc-views">${fmtN(r.views)} views</span>` : r.views_error ? `<span class="soc-views" title="${esc(r.views_error)}">views: ${esc(r.views_error.slice(0, 90))}</span>` : '');
function socRows(v, rows, preview = false) {
  const now = Date.now() + (state.skew || 0);
  return `<div class="soc-rows">${rows.map((r) => `<div class="soc-row"><span class="when">${esc(socWhen(r.at))}</span><span class="what">${esc(socWhat(r))}</span>${preview ? '' : `${socViews(r)}${socState(v, r, now)}`}</div>`).join('')}</div>`;
}
/** Kul views: har platform alag + jor (sirf jin lines ke views aaye) */
function socTotals(v, rows) {
  const by = {};
  for (const r of rows) if (typeof r.views === 'number') by[r.platform] = (by[r.platform] || 0) + r.views;
  const parts = SOC_ORDER.filter((p) => p in by).map((p) => `${SOC_NAMES[p]} <b>${fmtN(by[p])}</b>`);
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  const last = rows.map((r) => r.views_at).filter(Boolean).sort().pop();
  const live = rows.some((r) => ['posted', 'done'].includes(r.status) || (r.status === 'scheduled' && Date.parse(r.at) <= Date.now() + (state.skew || 0)));
  if (!live) return '';
  return `<div class="soc-total"><div class="grow">${parts.length ? `<div><b>Total social views: ${fmtN(total)}</b></div><div class="muted small">${parts.join(' · ')}${last ? ` · updated ${esc(fmtDateTime(last))}` : ''}</div>` : '<div class="muted small">Views din mein 3 dafa khud aate hain (1 PM, 9 PM, subah).</div>'}</div><button type="button" class="btn sm" data-act="soc-views" data-id="${esc(v.id)}">${ico('redo', 'sm')}Update views</button></div>`;
}
/** Video ka "Social media" dabba (drawer aur Today): connect nahi → Settings ka rasta; plan nahi → kya kahan kab + ek button */
function socialCard(v, d) {
  if (!socShows(v)) return '';
  const acc = d.social?.accounts || {};
  const on = SOC_ORDER.filter((p) => acc[p]?.connected);
  const id = esc(v.id);
  const chips = SOC_ORDER.map((p) => badge(acc[p]?.connected ? 'ok' : '', `${SOC_NAMES[p]}${acc[p]?.connected ? '' : ' · not connected'}`)).join('');
  const plan = v.social;
  let body;
  if (plan?.rows?.length) {
    const open = plan.rows.some((r) => ['waiting', 'working', 'prepared', 'draft', 'failed'].includes(r.status));
    // baad mein jura account (maslan TikTok ke baad Facebook): usi button se us ki lines bhi
    const more = (v.social_preview || []).filter((p) => !plan.rows.some((r) => r.id === p.id));
    const names = SOC_ORDER.filter((p) => more.some((r) => r.platform === p)).map((p) => SOC_NAMES[p]);
    const add = more.length ? `<div class="actions mt-12"><button type="button" class="btn" data-act="soc-post" data-id="${id}" data-more="1" ${state.busy.has(`soc|${v.id}`) ? 'disabled' : ''}>${ico('plus')}Also post to ${names.join(', ')}</button></div>` : '';
    body = `${socRows(v, plan.rows)}${socTotals(v, plan.rows)}${add}<div class="hint">${open ? 'Facebook khud waqt par post karta hai. Instagram aur TikTok waqt ke ghante mein jate hain (1 PM / 7 PM). TikTok: draft aane par phone mein TikTok khol kar "Post" dabayein, phir yahan "Done".' : 'Sab ho gaya.'}</div>`;
  } else if (!on.length) {
    body = `<div class="alert">${ico('plug')}<div>Abhi koi account connect nahi. Settings → Publishing mein Facebook, Instagram aur TikTok connect karein.</div></div><div class="actions mt-12"><button type="button" class="btn" data-act="kit-go" data-go="#settings/publishing">${ico('gear')}Open Publishing settings</button></div>`;
  } else {
    const prev = v.social_preview || [];
    const needApprove = !isShort(v) && v.status === 'ready';
    const btn = `<button type="button" class="btn primary" data-act="soc-post" data-id="${id}" ${prev.length && !needApprove && !state.busy.has(`soc|${v.id}`) ? '' : 'disabled'}>${ico('upload')}Post to ${on.map((p) => SOC_NAMES[p]).join(', ')}</button>`;
    const noLink = !isShort(v) && !isHttp(v.youtube?.url);
    body = `${prev.length ? socRows(v, prev, true) : '<div class="muted small">Post karne ko kuch nahi (video ya Shorts ki file nahi mili).</div>'}<div class="actions mt-12">${btn}</div><div class="hint">${needApprove ? 'Pehle Approve karein. ' : ''}${noLink ? 'Pehle YouTube par upload kar ke link save karein (upload guide → "Mark as uploaded"), taake Shorts ke caption mein YouTube link aaye. ' : ''}Jis din YouTube par daalni ho usi din dabayein — waqt Settings → Schedule se.</div>`;
  }
  return `<section class="card soc" data-soc="${id}"><div class="card-head"><div><h3>Social media</h3><div class="desc">Facebook, Instagram, TikTok — ek click, har cheez apne waqt par.</div></div></div><div class="card-body"><div class="soc-chips">${chips}</div>${body}</div></section>`;
}
/**
 * Comments (Facebook + Instagram) aur un ka jawab (2026-12-20). list: [{ id, platform, name, text, at, replied, reply,
 * video_id?, video_title? }]. Har comment: "AI reply" (khaane mein jawab likh deta hai) aur "Send" (Facebook / Instagram par).
 */
function socComments(list, videoId = '') {
  if (!list?.length) return '<div class="muted small">Abhi koi comment nahi.</div>';
  return `<div class="soc-comments">${list.map((c) => {
    const vid = c.video_id || videoId;
    const key = `reply|${vid}|${c.id}`;
    const box = c.replied
      ? `<div class="soc-replied">${ico('check', 'sm')}Jawab diya${c.reply ? `: ${esc(c.reply)}` : ''}</div>`
      : `<div class="soc-reply"><textarea rows="2" maxlength="2000" placeholder="Jawab likhein…" data-draft="${esc(key)}">${esc(draftOf(key))}</textarea><div class="actions"><button type="button" class="btn sm" data-act="soc-ai" data-id="${esc(vid)}" data-c="${esc(c.id)}">${ico('spark', 'sm')}AI reply</button><button type="button" class="btn sm primary" data-act="soc-send" data-id="${esc(vid)}" data-c="${esc(c.id)}">Send</button></div></div>`;
    return `<div class="soc-comment"><div class="soc-cmeta"><b>${esc(c.name)}</b> · ${esc(SOC_NAMES[c.platform] || c.platform)}${c.at ? ` · ${esc(fmtDateTime(c.at))}` : ''}${c.video_title ? ` · <a href="#" data-act="open-video" data-id="${esc(vid)}">${esc(c.video_title)}</a>` : ''}</div><div class="soc-ctext">${esc(c.text)}</div>${box}</div>`;
  }).join('')}</div>`;
}
function socialCommentsCard(v) {
  if (!v.social?.rows?.length) return '';
  const c = v.social_comments || { list: [] };
  const open = (c.list || []).filter((x) => !x.replied).length;
  return `<section class="card"><div class="card-head"><div><h3>Comments</h3><div class="desc">Facebook aur Instagram ke comments — yahin se jawab dein. (TikTok / YouTube: un ki apni app mein)</div></div><button type="button" class="btn sm" data-act="soc-comments" data-id="${esc(v.id)}">${ico('redo', 'sm')}Refresh</button></div><div class="card-body">${(c.errors || []).length ? `<div class="alert">${ico('info')}<div>${c.errors.map(esc).join('<br>')}</div></div>` : ''}${open ? `<div class="muted small">${open} ka jawab baqi</div>` : ''}${socComments(c.list, v.id)}${c.at ? `<div class="hint">Updated ${esc(fmtDateTime(c.at))} · naye comments din mein 3 dafa khud aate hain</div>` : ''}</div></section>`;
}
/** Today: aaj kya kahan kab jayega (sab videos ka) */
function socialToday(d) {
  const rows = d.social?.today || [];
  if (!rows.length) return '';
  const now = Date.now() + (state.skew || 0);
  const title = (vid) => (d.videos || []).find((x) => x.id === vid)?.title || vid;
  const label = (r) => (r.status === 'failed' ? badge('bad', 'Failed') : r.status === 'draft' ? badge('warn', 'Phone par "Post"') : ['posted', 'done'].includes(r.status) || (r.status === 'scheduled' && Date.parse(r.at) <= now) ? badge('ok', 'Posted') : r.status === 'scheduled' ? badge('info', 'Scheduled') : badge('', 'Waiting'));
  return `<section class="card"><div class="card-head"><div><h3>Social media today</h3><div class="desc">Aaj Facebook, Instagram aur TikTok par kya jayega.</div></div></div><div class="card-body"><div class="soc-rows">${rows.map((r) => `<div class="soc-row"><span class="when">${esc(socWhen(r.at))}</span><span class="what">${esc(socWhat(r))}<span class="muted small trunc"> · ${esc(title(r.video_id))}</span></span><span class="soc-st">${label(r)}</span><span class="soc-do"><button type="button" class="btn sm ghost" data-act="open-video" data-id="${esc(r.video_id)}">Open</button></span></div>`).join('')}</div></div></section>`;
}

/* ------------------------------------------------------------- drawer */
async function openVideo(id) {
  const { video, guide, ytd } = await api('GET', `/api/videos/${id}`);
  state.drawer = video;
  state.guide = guide || null; // is video ki upload guide (YouTube Studio ke qadam)
  state.ytd = ytd || null; // "YouTube details": upload ke saath kya jata / gaya (youtube.js ytDetailsCard)
  state.drawerTab = 'overview';
  renderDrawer();
  const dlg = $('#dlgVideo');
  if (dlg && !dlg.open) dlg.showModal();
}

function drawerOverview(v, d) {
  const id = esc(v.id);
  const short = isShort(v);
  const can = videoCan(v, d);
  const made = ['ready', 'approved', 'published'].includes(v.status);
  const a = v.analytics;
  const foot = drawerFoot(v, d, can);
  return `<div class="stack">
    <section class="card"><div class="card-body">
      ${videoHead(v, d, true)}
      <div class="blk">${stepper(v)}</div>
      ${a ? `<div class="blk"><h4 class="blk-title">Performance</h4><div class="facts">
        <div><div class="v">${fmtN(a.views)}</div><div class="l">Views</div></div>
        <div><div class="v">${fmtDur(a.avd)}</div><div class="l">Avg view time</div></div>
        <div><div class="v">${Math.round(a.avp || 0)}%</div><div class="l">Retention</div></div>
        <div><div class="v">${fmtN(a.likes)}</div><div class="l">Likes</div></div>
      </div></div>` : ''}
      ${made ? `<div class="blk rule">${short ? shortPanel(v, d, true) : reviewPanel(v, d, true)}</div>` : ''}
    </div>${foot ? `<div class="card-foot">${foot}</div>` : ''}</section>
    ${clipsPanel(v, can)}
    ${showsGuide(v, d) ? guideCard(v, d, true) : ''}
    ${ytDetailsCard(v, d)}
    ${socialCard(v, d)}
    ${socialCommentsCard(v)}
    <section class="card">
      <div class="card-head"><h3>More actions</h3></div>
      <div class="card-body tight"><div class="actions">
        ${can.redo ? redoBtns(v) : ''}
        ${short && can.redo && can.rerender && !(v.script?.lines || []).some((l) => l.quiz) ? `<button class="btn" data-act="addquiz" data-id="${id}">${ico('plus')}Add quiz</button>` : ''}
        ${can.rerender ? `<button class="btn" data-act="retry" data-id="${id}" data-from="visuals">${ico('redo')}New pictures</button>` : ''}
        ${can.rerender ? `<button class="btn" data-act="retry" data-id="${id}" data-from="render">${ico('redo')}Re-render ${short ? 'Short' : 'video'}</button>` : ''}
        ${can.reseo ? `<button class="btn" data-act="retry" data-id="${id}" data-from="seo">${ico('redo')}Redo SEO</button>` : ''}
        ${!short && can.reseo && v.seo ? `<button class="btn" data-act="thumbs" data-id="${id}" data-yt="${v.youtube?.video_id ? '1' : ''}">${ico('image')}New thumbnails</button>` : ''}
        ${v.run_url ? `<a class="btn" href="${esc(v.run_url)}" target="_blank" rel="noopener">View log ${ico('ext', 'sm')}</a>` : ''}
        <button class="btn danger" data-act="delete" data-id="${id}" ${can.busy ? 'disabled title="Robot abhi is par kaam kar raha hai — pehle Stop"' : ''}>${ico('trash')}Delete ${short ? 'Short' : 'video'}</button>
      </div></div>
    </section>
  </div>`;
}

function drawerScript(v, d) {
  const lines = v.script?.lines || [];
  if (!lines.length) return `<section class="card"><div class="empty"><div class="glyph">${ico('list')}</div><h3>Script not written yet</h3><p>Robot research ke baad script likhta hai. Yeh page khud update hota hai.</p></div></section>`;
  const can = videoCan(v, d);
  const vis = new Map((v.visuals?.lines || []).map((x) => [x.id, x]));
  const aud = new Map((v.audio?.lines || []).map((x) => [x.id, x]));
  // Clip sirf us line ki badalti hai jis ki clip hai, aur tab jab robot is video par kaam na kar raha ho aur awaaz ban
  // chuki ho (warna API 409 deta hai). Jo tick ab lagu nahi rahe woh hat jate hain.
  const open = new Set(can.reshoot ? lines.filter((l) => vis.get(l.id)?.url).map((l) => l.id) : []);
  const picks = (state.picks[v.id] || []).filter((x) => open.has(x));
  state.picks[v.id] = picks;
  const rows = lines.map((l) => {
    const x = vis.get(l.id);
    const a = aud.get(l.id);
    const pic = x?.poster || (x?.kind === 'image' ? x.url : '');
    return `<div class="line">
      <div>${pic ? `<img class="vis" src="${esc(pic)}" alt="">` : `<div class="vis">${ico('image')}</div>`}${x?.source ? `<div class="src">${esc(x.source)}</div>` : ''}</div>
      <div>
        ${l.quran?.arabic ? `<div class="ar" dir="rtl" lang="ar">${esc(l.quran.arabic)}</div>` : ''}
        <div class="ur">${esc(l.text_ur)}</div>
        ${l.quran?.arabic ? '' : `<div class="roman">${esc(l.text_roman)}</div>`}
        <div class="meta">
          <span class="tag id">${esc(l.id)}</span><span class="tag">${esc(l.section)}</span><span class="tag">${esc(l.mood)}</span>
          ${l.visual?.query ? `<span class="tag" title="${esc(l.visual.query)}"><span class="trunc">${esc(l.visual.type)}: ${esc(l.visual.query)}</span></span>` : ''}
          ${a?.url ? `<button class="btn sm" data-act="play" data-url="${esc(a.url)}">${ico('play', 'sm')}Play ${esc(a.dur)}s</button>` : ''}
          ${open.has(l.id) ? `<button class="btn sm ghost" data-act="reshoot" data-id="${esc(v.id)}" data-line="${esc(l.id)}">${ico('redo', 'sm')}Replace picture</button><label class="pickline" title="Kai tasveerein ek saath badalne ke liye tick lagayein"><input type="checkbox" data-pick="${esc(l.id)}" data-id="${esc(v.id)}" ${picks.includes(l.id) ? 'checked' : ''}><span>Select</span></label>` : ''}
        </div>
      </div>
    </div>`;
  }).join('');
  return `<section class="card script">
    <div class="card-head"><div><h3>Script</h3><div class="desc">${lines.length} lines${v.script.words ? ` · ${esc(v.script.words)} words` : ''}${open.size > 1 ? ' · Kai tasveerein badalni hon to "Select" par tick lagayein: sab ek hi dafa mein badalti hain.' : ''}</div></div></div>
    <div class="card-body">${rows}</div>
    ${pickBar(v.id, picks)}
  </section>`;
}

/* ---------------------------------------------- kai clips ek saath badalna */
// Script tab ke tick state.picks mein rehte hain (drafts ki tarah), is liye 5-second wali polling ya tab badalne se nahi
// mit'te. Ek hukm mein sab lines jati hain ("L29,L34,L35"): robot ek hi dafa video dobara jorta hai.
const PICK_MAX = 20; // API (reshoot) ek hukm mein itni hi lines leta hai
const byLine = (a, b) => Number(String(a).slice(1)) - Number(String(b).slice(1));
/** Chuni hui lines ki patti (Script card ka foot): ginti, Clear aur "Replace N clips" */
function pickBar(id, picks) {
  const n = picks.length;
  if (!n) return '';
  return `<div class="card-foot pickbar"><span class="hint"><b>${n} ${n === 1 ? 'line' : 'lines'} chuni:</b> ${esc([...picks].sort(byLine).join(', '))}. Sab ek hi dafa mein badlengi.</span>
    <span class="row"><button type="button" class="btn ghost" data-act="pick-clear" data-id="${esc(id)}">Clear</button><button type="button" class="btn primary" data-act="reshoot-picked" data-id="${esc(id)}">${ico('redo')}Replace ${n} ${n === 1 ? 'picture' : 'pictures'}</button></span></div>`;
}
/** Tick badla: sirf patti badalti hai (poori script dobara nahi banti — tasveerein na jhapkein, scroll na hile) */
function syncPickBar(id) {
  const card = $('#videoBody .card.script');
  if (!card) return;
  card.querySelector('.pickbar')?.remove();
  card.insertAdjacentHTML('beforeend', pickBar(id, state.picks[id] || []));
  drawerHtml = drawerMarkup().stable; // DOM ab wohi hai jo naya HTML banata: agli polling ise dobara na banaye
  applyPending();
}
/** Ek ya kai lines ki clip badalne ka hukm (confirm ke saath) */
async function sendReshoot(id, lines) {
  const short = isShort(videoAt(id));
  const n = lines.length;
  const list = [...lines].sort(byLine);
  const body = `${esc(list.join(', '))} ki ${n === 1 ? 'nayi tasveer aayegi' : 'nayi tasveerein aayengi'} aur ${short ? `Short ${n === 1 ? '' : 'ek hi dafa '}dobara judegi` : `poori video ${n === 1 ? '' : 'ek hi dafa '}dobara judegi (~10–15 min)`}. Awaaz dobara nahi banti (paisa nahi lagta).`;
  if (!(await ask({ title: n === 1 ? 'Replace this picture?' : `Replace ${n} pictures?`, body, ok: n === 1 ? 'Replace picture' : `Replace ${n} pictures` }))) return;
  await api('POST', `/api/videos/${id}/reshoot`, { line: list.join(',') });
  delete state.picks[id];
  dropDrafts((k) => k.startsWith('edit|') && k.split('|')[2] === id);
  toast('Sent to robot');
  closeDrawer();
  setTimeout(refresh, 2000);
}

function drawerResearch(v) {
  const r = v.research;
  if (!r) return `<section class="card"><div class="empty"><div class="glyph">${ico('search')}</div><h3>No research yet</h3><p>Robot pehle topic par research karta hai, phir script likhta hai.</p></div></section>`;
  const facts = (r.facts || []).slice(0, 40).map((f) => {
    const host = f.source ? String(f.source).replace(/^https?:\/\//i, '').split('/')[0].slice(0, 40) : '';
    return `<li>${esc(f.fact)} <span class="muted small">(${esc([f.confidence, host].filter(Boolean).join(' · '))})</span></li>`;
  }).join('');
  const sources = (r.sources || []).filter((s) => isHttp(s?.url)).slice(0, 20).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || String(s.url).replace(/^https?:\/\//i, '').slice(0, 60))}</a></li>`).join('');
  return `<section class="card">
    <div class="card-head"><div><h3>Research</h3><div class="desc">${(r.facts || []).length} facts · ${(r.sources || []).length} sources</div></div></div>
    <div class="card-body"><div class="stack">
      ${r.summary ? `<p class="lead">${esc(r.summary)}</p>` : ''}
      ${facts ? `<div><h4 class="blk-title">Facts</h4><ul class="bullets">${facts}</ul></div>` : ''}
      ${sources ? `<div><h4 class="blk-title">Sources</h4><ul class="bullets">${sources}</ul></div>` : ''}
      ${r.sensitivity?.notes ? `<div class="alert warn">${ico('alert')}<div><b>Sensitivity note</b> — ${esc(r.sensitivity.notes)}</div></div>` : ''}
    </div></div>
  </section>`;
}

/**
 * soft=true: peeche ki polling. Tab drawer sirf tab dobara banta hai jab us mein kuch likha na ja raha ho aur koi video
 * na chal rahi ho (page wala hi qaida, canSwap). Kisi button ke baad (soft=false) hamesha taza banta hai.
 */
function renderDrawer(soft = false) {
  const v = state.drawer;
  const d = state.data;
  if (!v || !d) return;
  const tab = ['overview', 'script', 'research'].includes(state.drawerTab) ? state.drawerTab : 'overview';
  const short = isShort(v);
  const eyebrow = $('#videoEyebrow');
  if (eyebrow) eyebrow.textContent = [short ? 'Short' : '', v.idea?.category ? catOf(v.idea.category).label : '', fmtDate(v.date), v.id].filter(Boolean).join(' · ');
  const title = $('#videoTitle');
  if (title) title.textContent = curTitle(v) || (short ? 'Short' : 'Video');
  const body = $('#videoBody');
  if (!body) return;
  if (soft && body.childElementCount && !canSwap(body)) return;
  const tabs = $('#videoTabs');
  if (tabs) tabs.innerHTML = [['overview', 'Overview'], ['script', 'Script'], ['research', 'Research']].map(([k, l]) => `<button type="button" data-act="drawer-tab" data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('');
  const seq = radioSeq;
  const { html, stable } = drawerMarkup();
  if (stable === drawerHtml && body.childElementCount) {
    radioSeq = seq; // kuch nahi badla: radio group ka number bhi wahi rahe
    return;
  }
  drawerHtml = stable;
  const top = body.scrollTop;
  body.innerHTML = html;
  body.scrollTop = top;
}
/** Drawer ke body ka HTML, aur us ka woh roop jis ka pichhle se muqabla hota hai (radio group ka naam nikaal kar) */
function drawerMarkup() {
  const v = state.drawer;
  const d = state.data;
  const tab = ['overview', 'script', 'research'].includes(state.drawerTab) ? state.drawerTab : 'overview';
  const html = `${tab === 'script' ? drawerScript(v, d) : tab === 'research' ? drawerResearch(v) : drawerOverview(v, d)}<audio id="lineAudio" hidden></audio>`;
  return { html, stable: html.split(`title-${radioSeq}"`).join('title-x"') };
}

/* ------------------------------------------------------------ buttons */
/** Edit jis jagah khula hai: drawer ('d') ya Today ka card ('p') — us ka video aur dobara banane ka tareeqa */
const editPlace = (btn) => {
  const inDrawer = btn.dataset.where === 'd';
  const v = inDrawer ? state.drawer : state.data?.today?.video;
  return { inDrawer, v: v && v.id === btn.dataset.id ? v : null, field: btn.dataset.field === 'description' ? 'description' : 'title', redraw: () => (inDrawer ? renderDrawer() : render()) };
};

const VIDEO_ACTIONS = {
  // "Post to Facebook, Instagram, TikTok": pehle saaf sawal (kya kahan kab), phir plan. Facebook isi waqt schedule hota hai.
  'soc-post': async (btn) => {
    const id = btn.dataset.id;
    const v = videoAt(id);
    const planned = new Set((v.social?.rows || []).map((r) => r.id));
    const rows = (v.social_preview || []).filter((r) => !btn.dataset.more || !planned.has(r.id));
    if (!rows.length) return;
    const list = rows.map((r) => `<li><b>${esc(socWhen(r.at))}</b> — ${esc(socWhat(r))}</li>`).join('');
    if (!(await ask({ title: 'Post to social media?', body: `Yeh ${rows.length} cheezein in waqton par jayengi:<ul class="soc-list">${list}</ul>TikTok ki line par draft aane par phone mein "Post" dabana hoga.`, ok: 'Yes, post' }))) return;
    state.busy.add(`soc|${id}`);
    render();
    try {
      const r = await api('POST', `/api/videos/${id}/social`);
      const bad = (r.social?.rows || []).filter((x) => x.status === 'failed').length;
      if (!r.queued) toast(bad ? `${bad} line nahi chali — wajah neeche likhi hai` : 'Lag gaya — har line apne waqt par jayegi', Boolean(bad));
    } finally {
      state.busy.delete(`soc|${id}`);
    }
    await refresh();
  },
  // Comment ka jawab: AI likhe (khaane mein), malik dekh kar bheje
  'soc-ai': async (btn) => {
    const key = `reply|${btn.dataset.id}|${btn.dataset.c}`;
    btn.disabled = true;
    const r = await api('POST', `/api/videos/${btn.dataset.id}/social-ai-reply`, { comment: btn.dataset.c }).finally(() => (btn.disabled = false));
    state.draft[key] = r.text || '';
    const box = $$('[data-draft]').find((x) => x.dataset.draft === key);
    if (box) box.value = state.draft[key];
    toast('AI ne jawab likh diya — dekh kar Send dabayein');
  },
  'soc-send': async (btn) => {
    const key = `reply|${btn.dataset.id}|${btn.dataset.c}`;
    const text = String(state.draft[key] ?? $$('[data-draft]').find((x) => x.dataset.draft === key)?.value ?? '').trim();
    if (!text) return toast('Pehle jawab likhein', true);
    btn.disabled = true;
    await api('POST', `/api/videos/${btn.dataset.id}/social-reply`, { comment: btn.dataset.c, text }).finally(() => (btn.disabled = false));
    delete state.draft[key];
    toast('Jawab bhej diya');
    if (isSmView(state.view)) await loadSocial();
    await refresh();
  },
  'soc-comments': async (btn) => {
    btn.disabled = true;
    await api('POST', `/api/videos/${btn.dataset.id}/social-comments`).finally(() => (btn.disabled = false));
    toast('Comments updated');
    await refresh();
  },
  // Views abhi taza (Facebook / Instagram / TikTok se)
  'soc-views': async (btn) => {
    btn.disabled = true;
    await api('POST', `/api/videos/${btn.dataset.id}/social-views`).finally(() => (btn.disabled = false));
    toast('Views updated');
    await refresh();
  },
  // Ek line: Cancel / Retry / Done (TikTok par post ho gaya)
  'soc-row': async (btn) => {
    const act = btn.dataset.do;
    if (act === 'cancel' && !(await ask({ title: 'Cancel this post?', body: 'Yeh line nahi jayegi. Baad mein "Retry" se dobara laga sakte hain.', ok: 'Cancel post', danger: true }))) return;
    btn.disabled = true;
    const r = await api('POST', `/api/videos/${btn.dataset.id}/social-row`, { row: btn.dataset.row, act }).finally(() => (btn.disabled = false));
    const row = (r.social?.rows || []).find((x) => x.id === btn.dataset.row);
    if (!r.queued) toast(row?.status === 'failed' ? 'Nahi chali — wajah neeche likhi hai' : act === 'cancel' ? 'Cancelled' : act === 'done' ? 'Marked as posted' : 'Sent again', row?.status === 'failed');
    await refresh();
    if (isSmView(state.view)) loadSocial(); // Facebook / Instagram / TikTok ka page bhi taza
  },
  'open-video': async (btn) => {
    await openVideo(btn.dataset.id);
    // "Upload" se khule to seedha upload guide saamne: banner tak scroll, aur guide tayyar ho to us ka popup bhi
    if (btn.dataset.go === 'kit') {
      $('#videoBody .kit')?.scrollIntoView({ block: 'start' });
      if ($('#videoBody [data-act="guide-open"]')) openGuide(btn.dataset.id, 'd');
    }
  },
  // Banner ka "Open upload guide": poori guide popup mein (drawer wali ya Today wali, data-where)
  'guide-open': (btn) => openGuide(btn.dataset.id, btn.dataset.where),
  'drawer-tab': async (btn) => {
    state.drawerTab = btn.dataset.tab;
    renderDrawer();
    const body = $('#videoBody');
    if (body) body.scrollTop = 0;
  },
  play: async (btn) => {
    let a = $('#lineAudio');
    if (!a) {
      a = Object.assign(document.createElement('audio'), { id: 'lineAudio', hidden: true });
      document.body.appendChild(a);
    }
    a.src = btn.dataset.url;
    await a.play().catch(() => toast('Audio play nahi hui', true));
  },
  approve: async (btn) => {
    const id = btn.dataset.id;
    const d = state.data;
    const apiMode = d.settings.youtube.mode === 'api';
    const short = isShort(videoAt(id));
    const when = short ? `Short agle Shorts ke waqt par public hogi (${(d.settings.schedule.short_times || []).map((x) => esc(ampm(x))).join(' / ')}).` : `Lambi video ${esc(ampm(d.settings.schedule.video_time))} par public hogi, Shorts ${(d.settings.schedule.short_times || []).map((x) => esc(ampm(x))).join(' aur ')} par.`;
    // Akeli Short: malik agle khaali waqt mein se chunta hai (pehla chuna hua) — Pakistan + New York ka waqt
    let at = '';
    if (apiMode && short) {
      const { slots = [] } = await api('GET', `/api/videos/${id}/slots`);
      const pk = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' });
      const ny = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
      const list = slots.map((s, k) => `<label class="slot-pick"><input type="radio" name="ytslot" value="${esc(s)}" ${k ? '' : 'checked'}><span><b>${esc(pk(s))}</b> Pakistan · ${esc(ny(s))} New York</span></label>`).join('');
      const body = slots.length ? `Kis waqt public ho? Sirf khaali waqt dikh rahe hain.<div class="slot-list">${list}</div>` : when;
      if (!(await ask({ title: 'Upload — choose a time', body, ok: 'Upload' }))) return;
      at = $('#askBody input[name="ytslot"]:checked')?.value || '';
    } else if (apiMode && !(await ask({ title: 'Approve & upload?', body: when, ok: 'Approve & upload' }))) return;
    state.busy.add(id);
    render();
    try {
      const r = await api('POST', `/api/videos/${id}/approve`, at ? { at } : undefined);
      state.busy.delete(id);
      toast(r.mode === 'api' ? 'Upload started — 5–10 minutes' : 'Approved — the upload guide is ready');
    } catch (e) {
      state.busy.delete(id);
      render();
      throw e;
    }
    await refresh(); // page aur (khula ho to) drawer dono nayi haalat ke saath dobara bante hain
    if (state.drawer?.id === id) $('#videoBody .kit')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); // agla qadam saamne
  },
  // "Clips needed": di hui clip hatao / clips ke saath banao
  'clip-remove': async (btn) => {
    const { id, line } = btn.dataset;
    btn.disabled = true;
    await api('POST', `/api/videos/${id}/clip-remove`, { line }).finally(() => (btn.disabled = false));
    await openVideo(id);
  },
  'clips-go': async (btn) => {
    const id = btn.dataset.id;
    btn.disabled = true;
    const r = await api('POST', `/api/videos/${id}/clips-go`).catch((e) => {
      btn.disabled = false;
      throw e;
    });
    toast(r.queued ? r.message : 'Sent to robot with your clips');
    closeDrawer();
    setTimeout(refresh, 2000);
  },
  retry: async (btn) => {
    const id = btn.dataset.id;
    const from = btn.dataset.from || '';
    const v = videoAt(id);
    const mine = Object.keys(v?.need_clips?.got || {}).length;
    if (mine && v.need_clips.step === 'script' && !(await ask({ title: 'Write a new script?', body: `Aap ${mine} clip de chuke hain. Nayi script ki lines alag hongi, is liye woh clips kaam nahi aayengi. Apni clips istemal karni hon to "Build with my clips" dabayein.`, ok: 'New script' }))) return;
    const short = isShort(v);
    const what = short ? 'Short' : 'video';
    // Jo kaam awaaz banate hain un ka confirm kharcha batata hai (number voiceCost se, yani /api/state ke cost se)
    if (from === 'voice') {
      // Pehle wali awaaz hi chalegi (API: voice_reuse — wahi awaaz, wahi model, wahi script): robot dobara record nahi
      // karta aur kuch kharch nahi hota, is liye bekaar run ki jagah seedha rasta — pehle awaaz badlein.
      if (voiceStays(v)) {
        if (!(await ask({ title: 'Redo the voice?', body: `Is ${what} ki awaaz usi awaaz aur model se bani hai jo Settings → Voice mein save hai, is liye robot use dobara record nahi karega (koi character nahi lagega). Nayi awaaz chahiye to pehle wahan awaaz ya model badlein, phir yahan "Redo voice" dabayein.`, ok: 'Open Voice settings' }))) return;
        closeDrawer();
        location.hash = '#settings/voice';
        return;
      }
      // Kharcha = redo_need (API): fallback model (v3) se bani poori awaaz par poori script — "Retry" use rakhta, "Redo
      // voice" chune hue model se dobara banata hai. "Kaafi / kam" ka faisla bhi isi number se (costLine → costShort).
      if (!(await ask({ title: 'Redo the voice?', body: `Settings → Voice mein jo awaaz aur model save hai us se poori awaaz dobara banegi, phir ${what} dobara judegi${short ? '' : ' (~10–15 min)'}. ${costLine(voiceCost(v, 'redo'))}`, ok: 'Redo voice' }))) return;
    }
    // "New clips" (owner, 2026-12-17: "video ka kaha sy images … new render hogi"): har line ki clip naye tareeqe se dobara,
    // awaaz wahi (retry from visuals; muft). Title / description bhi naye: lambi video par owner ka badla hua rehta hai (seo keep).
    if (from === 'visuals' && !(await ask({ title: 'Make new pictures?', body: `Har line ki tasveer naye sire se dobara banegi, phir ${what} dobara banegi${short ? ' (~15 min)' : ' (~30–40 min)'}. Awaaz wahi rahegi: koi character nahi lagega. ${short ? 'Title aur description bhi naye banenge.' : 'Title, description aur thumbnails bhi naye banenge (jo title / description aap ne khud badla woh rehta hai).'}`, ok: 'New pictures' }))) return;
    // nayi script taqreeban utni hi lambi hogi jitni yeh hai: isi record ki script_chars, andaze ke taur par ("taqreeban")
    if (from === 'script' && !(await ask({ title: 'Rewrite the script?', body: `Robot nayi script likhega, poori awaaz dobara banegi aur ${what} dobara judegi${short ? '' : ' (~20–40 min)'}. ${short ? 'Title aur description' : 'Title, description aur thumbnails'} bhi naye banenge. ${costLine({ ...voiceCost(v, 'script'), est: true })}`, ok: 'Rewrite script' }))) return;
    // "Retry" us video par jis ki awaaz abhi poori nahi: is run mein awaaz (ya sirf us ki baqi lines) banegi — kharcha
    // voice_need. voice_need 0 = pehle wali awaaz hi chalegi (koi confirm nahi), siwaye jab script hi abhi nahi (andaza).
    const retryCost = () => {
      if (voiceDone(v)) return null;
      const s = (state.data?.videos || []).find((x) => x.id === id) || v;
      if (typeof s.voice_need !== 'number') return voiceStays(v) ? null : voiceCost(v);
      return s.voice_need > 0 || !s.script_chars ? voiceCost(v) : null;
    };
    const rc = from ? null : retryCost();
    const kept = partVoice(v) ? ' Jo awaaz pehle ban chuki woh rakhi rahegi: sirf baqi lines banengi.' : '';
    if (rc && !(await ask({ title: 'Retry from the failed step?', body: `${short ? 'Short' : 'Video'} wahin se banegi jahan ruki thi. Is mein awaaz bhi banegi.${kept} ${costLine(rc)}`, ok: 'Retry' }))) return;
    await api('POST', `/api/videos/${id}/retry`, { from });
    dropDrafts((k) => k.startsWith('edit|') && k.split('|')[2] === id); // robot naya title / description banayega
    toast('Sent to robot');
    closeDrawer();
    setTimeout(refresh, 2000);
  },
  // Bani hui Short ke shuru mein quiz (api videos/<id>/addquiz): sirf ek nayi line ki awaaz, baqi Short wahi
  thumbs: async (btn) => {
    const id = btn.dataset.id;
    const yt = btn.dataset.yt === '1'; // video YouTube par ja chuki: chuni hui nayi thumbnail wahan bhi lagegi
    if (!(await ask({ title: 'Make new thumbnails?', body: `Robot video ki asli clips se 3 nayi thumbnails banayega (wahi lafz). Koi credit kharch nahi hota. 2–4 minute.${yt ? ' Video YouTube par ja chuki hai: pehli nayi thumbnail wahan bhi khud lag jayegi. Doosri pasand ho to baad mein us par click karein — woh YouTube par chali jayegi.' : ''}`, ok: 'Make thumbnails' }))) return;
    await api('POST', `/api/videos/${id}/thumbs`, {});
    toast('Sent to robot');
    setTimeout(refresh, 2000);
  },
  addquiz: async (btn) => {
    const id = btn.dataset.id;
    if (!(await ask({ title: 'Add a quiz to this Short?', body: 'Short ke shuru mein quiz ka sawal lagega (3 jaanwar, chalti clips, 3-2-1 ginti). Baqi Short wahi rahegi: wahi awaaz, wahi clips, wahi title. Sirf is ek nayi line ki awaaz banegi (~120 characters), phir Short dobara judegi (~10 min).', ok: 'Add quiz' }))) return;
    await api('POST', `/api/videos/${id}/addquiz`, {});
    toast('Sent to robot');
    closeDrawer();
    setTimeout(refresh, 2000);
  },
  reshoot: (btn) => sendReshoot(btn.dataset.id, [btn.dataset.line]),
  'reshoot-picked': (btn) => sendReshoot(btn.dataset.id, state.picks[btn.dataset.id] || []),
  'pick-clear': (btn) => {
    delete state.picks[btn.dataset.id];
    for (const box of $$('#videoBody [data-pick]')) box.checked = false;
    syncPickBar(btn.dataset.id);
  },
  delete: async (btn) => {
    const id = btn.dataset.id;
    const short = isShort(videoAt(id));
    if (!(await ask({ title: short ? 'Delete Short?' : 'Delete video?', body: 'Files aur record hamesha ke liye hat jayenge (YouTube par kuch nahi hota).', ok: 'Delete', danger: true }))) return;
    await api('DELETE', `/api/videos/${id}`);
    closeDrawer();
    dropDrafts((k) => k.split('|').includes(id));
    delete state.picks[id];
    kitForget(id); // is video ki upload guide ke tick
    toast('Deleted');
    await refresh();
  },
  // "Mark as uploaded" (upload guide ka qadam "uploaded"): link usi qadam ki jagah se
  'manual-done': async (btn) => {
    const id = btn.dataset.id;
    const input = btn.closest('.kit-step')?.querySelector('input[data-yt-link]');
    const url = (input?.value || '').trim();
    if (url && !/youtu\.?be/i.test(url)) return toast('Yeh YouTube ka link nahi lagta', true);
    await api('POST', `/api/videos/${id}/manual-done`, { kind: 'long', url });
    delete state.draft[`link|${id}`];
    toast('Marked as uploaded');
    await refresh();
  },
  // Short ka "Mark done": Today ke "Shorts to upload" se, lambi video ki guide ke Shorts se (dono link ke baghair), aur
  // akeli Short ki guide ke qadam "uploaded" se (wahan link ki jagah saath hai)
  'short-done': async (btn) => {
    const id = btn.dataset.id;
    const i = Number(btn.dataset.i) || 0;
    const input = btn.closest('.kit-step')?.querySelector('input[data-yt-link]');
    const url = (input?.value || '').trim();
    if (url && !/youtu\.?be/i.test(url)) return toast('Yeh YouTube ka link nahi lagta', true);
    // Today ke card se nishan lagte hi Short list se hat jati hai: us ka "Undo" wahin ek line mein rehta hai
    const card = btn.closest('.short');
    await api('POST', `/api/videos/${id}/manual-done`, { kind: 'short', index: i, ...(input ? { url } : {}) });
    if (input) delete state.draft[`link|${id}`]; // sirf apni link wali jagah ka draft: lambi video ka likha hua link Short ke nishan se na mite
    state.doneNow = card ? { video_id: id, index: i, title: card.querySelector('.t')?.textContent || 'Short' } : null;
    toast(input ? 'Marked as uploaded' : 'Short marked as done');
    await refresh();
  },
  // "Mark as uploaded" / "Mark done" ghalti se dab gaya ho: wapas (API: manual-undo; sirf haath se lagaya hua nishan)
  'undo-done': async (btn) => {
    const id = btn.dataset.id;
    const v = videoAt(id);
    const kind = btn.dataset.kind === 'short' ? 'short' : 'long';
    const i = Number(btn.dataset.i) || 0;
    const solo = isShort(v);
    // Save hua YouTube link bhi hat'ta hai: tab pehle pooch lo. Sirf nishan ho to seedha wapas.
    const link = kind === 'long' || solo ? v.youtube?.url : v.youtube?.shorts?.[i]?.manual_url;
    if (isHttp(link) && !(await ask({ title: 'Undo "uploaded"?', body: `${solo ? 'Short' : 'Video'} wapas "Ready to upload" ho jayegi aur yahan save hua YouTube link hat jayega. YouTube par kuch nahi badalta.`, ok: 'Undo' }))) return;
    const r = await api('POST', `/api/videos/${id}/manual-undo`, kind === 'short' ? { kind, index: i } : { kind });
    if (r.video && state.drawer?.id === id) state.drawer = r.video;
    if (kind === 'long' || solo) delete state.draft[`link|${id}`];
    if (state.doneNow?.video_id === id && state.doneNow.index === i) state.doneNow = null;
    toast(kind === 'long' || solo ? 'Back to "Ready to upload"' : 'Short is back in "Shorts to upload"');
    await refresh();
  },
  'choose-thumb': async (btn) => {
    // YouTube par ja chuki video: har click thumbnail wahan bhej deta hai — pehle poochho (malik 2026-12-23: "puch bhi ni",
    // 3 click = 3 dafa YouTube par gayi)
    if (btn.dataset.yt === '1' && !(await ask({ title: 'Put this thumbnail on YouTube?', body: 'Video YouTube par ja chuki hai. Yeh thumbnail wahan lag jayegi aur jo abhi lagi hai woh hat jayegi.', ok: 'Yes, use it' }))) return;
    const r = await api('POST', `/api/videos/${btn.dataset.id}/choose`, { thumb_index: Number(btn.dataset.i) });
    // YouTube par ja chuki video: thumbnail wahan bhi (api: publish.js sendThumb)
    if (r?.yt_thumb === 'set') toast('Thumbnail YouTube par lag gayi');
    else if (r?.yt_thumb === 'failed') toast(`YouTube ne thumbnail nahi li: ${r.yt_error || 'wajah nahi bataayi'} — channel ka phone verify karein (youtube.com/verify)`, true);
    await refresh(true);
  },
  'edit-open': (btn) => {
    const { inDrawer, v, field, redraw } = editPlace(btn);
    if (!v) return;
    const key = editKey(v, field, inDrawer);
    state.draft[key] = field === 'title' ? curTitle(v) : v.seo?.description || '';
    redraw();
    const f = $$(`${inDrawer ? '#videoBody' : '#content'} [data-draft]`).find((x) => x.dataset.draft === key);
    if (!f) return;
    f.focus();
    f.setSelectionRange(f.value.length, f.value.length);
    f.closest('.copybox')?.scrollIntoView({ block: 'nearest' }); // Save / Cancel bhi nazar mein
  },
  'edit-cancel': (btn) => {
    const { inDrawer, v, field, redraw } = editPlace(btn);
    delete state.draft[editKey(v || { id: btn.dataset.id }, field, inDrawer)];
    redraw();
  },
  'edit-save': async (btn) => {
    const { inDrawer, v, field } = editPlace(btn);
    if (!v) return;
    const key = editKey(v, field, inDrawer);
    const typed = String(state.draft[key] ?? '');
    const text = field === 'title' ? typed.replace(/\s+/g, ' ').trim() : typed.trim();
    if (field === 'title' && !text) return toast('Title khaali nahi ho sakta', true);
    // title_index saath: wohi title badle jo malik ne dekha (chunao kisi aur jagah se badal gaya ho to bhi)
    const r = await api('POST', `/api/videos/${v.id}/choose`, field === 'title' ? { title_index: v.seo?.chosen_title || 0, title: text } : { description: text });
    delete state.draft[key];
    if (r.video && state.drawer?.id === v.id) state.drawer = r.video;
    toast('Saved');
    await refresh(true);
    render();
  },
  // Upload guide ka tick. Channel ki ek dafa wali settings server par rehti hain (sab videos ke liye): poori list jati
  // hai, kyun ke API list ko poora badalta hai. Baqi tick is browser mein, is video ke.
  'kit-tick': async (btn) => {
    const id = btn.dataset.id;
    const step = btn.dataset.step;
    if (btn.dataset.save === 'settings') {
      const cur = Array.isArray(state.data.settings.youtube?.setup_done) ? state.data.settings.youtube.setup_done : [];
      const { settings } = await api('PUT', '/api/settings', { youtube: { setup_done: cur.includes(step) ? cur.filter((x) => x !== step) : [...cur, step] } });
      state.data.settings = settings;
      await refresh(true); // guide dobara: phone verify / Advanced features ka tick doosre qadam badalta hai
      redrawKit(id);
      return;
    }
    const g = guideOf(id, btn.dataset.where === 'd');
    if (!g) return;
    const ticks = kitTicks(g);
    kitSave(g.ticks?.browser || `dx-kit-${id}`, ticks.includes(step) ? ticks.filter((x) => x !== step) : [...ticks, step]);
    redrawKit(id);
  },
  // Ho chuki ek dafa wali settings dikhana / chhupana
  'kit-fold': (btn) => {
    state.kitOpen[btn.dataset.k] = !state.kitOpen[btn.dataset.k];
    redrawKit(btn.dataset.id);
  },
  // Guide se dashboard ke kisi page par (popup aur drawer band ho kar)
  'kit-go': (btn) => {
    closeGuide();
    closeDrawer();
    // "Open channel setup": Publishing tab ka channel setup card saamne (page badalne ke baad, jo upar le jata hai)
    if (btn.dataset.k === 'channel-setup') window.addEventListener('hashchange', () => setTimeout(() => $('#channelSetup')?.scrollIntoView({ block: 'start' }), 0), { once: true });
    location.hash = btn.dataset.go;
  },
};

/** change event: Script tab ka tick, title ka radio. true = yahan sambhal liya */
function videoChange(t) {
  if (t?.matches?.('input[data-clip]')) return clipUpload(t).then(() => true); // "Clips needed": ek line ki clip
  if (t?.matches?.('[data-pick]')) {
    const id = t.dataset.id;
    const list = state.picks[id] || (state.picks[id] = []);
    const at = list.indexOf(t.dataset.pick);
    if (t.checked && at < 0) {
      if (list.length >= PICK_MAX) {
        t.checked = false;
        toast(`Ek dafa mein zyada se zyada ${PICK_MAX} lines ki tasveer badal sakti hai`, true);
        return true;
      }
      list.push(t.dataset.pick);
    } else if (!t.checked && at >= 0) list.splice(at, 1);
    syncPickBar(id);
    return true;
  }
  if (!t?.matches || !t.matches('[data-act="choose-title"]')) return false;
  api('POST', `/api/videos/${t.dataset.id}/choose`, { title_index: Number(t.value) })
    .then(() => refresh(true))
    .catch((e) => toast(e.message, true));
  return true;
}
