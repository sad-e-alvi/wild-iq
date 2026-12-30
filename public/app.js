'use strict';
/*
 * Wild IQ Studio — browser ka main (sab se aakhir mein load hoti hai; video.js aur settings.js is se pehle).
 * Sab data /api/state se aata hai; bhari kaam robot (GitHub Actions) karta hai.
 *
 * Yahan: helpers, shell (sidebar, top bar, activity bar), pages Today / Ideas / Calendar / Library / Activity / Storage,
 * har button ka loader + saaf jawab (onAction), aur polling.
 *
 * Teen cheezein jin par baqi sab khara hai (naya kaam inhi se jure):
 *   videoState()  video ki haalat malik ki nazar se — badge, Library ka filter, "Waiting for you"
 *   voiceCost()   awaaz ka kharcha — har confirm aur hint ka number yahin se (koi number text mein likha nahi)
 *   state.draft   jo likha gaya aur save nahi hua — 5-second wali polling ya koi button use nahi mitata
 */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const I = {
  fb: '<path d="M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V9H7v3h2v9h3v-9h2.5l.5-3h-3V6.8c0-.5.3-.8.8-.8H15z"/>',
  ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.8"/>',
  tt: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.4 2.6 2.2 4.4 5 4.6"/>',
  home: '<path d="M3 11 12 3l9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  lib: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M10 7.5l5 2.5-5 2.5z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  redo: '<path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>',
  yt: '<path d="M2.5 17a24 24 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.6 49.6 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24 24 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.6 49.6 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3 3.9M6.6 6.6A17.3 17.3 0 0 0 2 12s3.5 7 10 7a10.7 10.7 0 0 0 5.4-1.6M2 2l20 20M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v4a6 6 0 0 1-12 0V8z"/>',
  disk: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-7.7L3 8"/>',
};
const ico = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;

const VIEWS = [
  { id: 'today', label: 'Today', icon: 'home' },
  { id: 'ideas', label: 'Ideas', icon: 'bulb' },
  { id: 'calendar', label: 'Calendar', icon: 'cal' },
  { id: 'library', label: 'Library', icon: 'lib' },
  { id: 'youtube', label: 'YouTube', icon: 'yt' },
  { id: 'ytcomments', label: 'YouTube comments', icon: 'list' },
  { id: 'ytsetup', label: 'YouTube setup', icon: 'plug' },
  { id: 'ythistory', label: 'YouTube history', icon: 'list' },
  // Social media: har platform ka apna page (2026-12-23, public/social.js)
  { id: 'facebook', label: 'Facebook', icon: 'fb' },
  { id: 'instagram', label: 'Instagram', icon: 'ig' },
  { id: 'tiktok', label: 'TikTok', icon: 'tt' },
  { id: 'smsetup', label: 'Social setup', icon: 'plug' }, // teeno ke qadam ek jagah; platform page par sirf Connect
  { id: 'activity', label: 'Activity', icon: 'activity' },
  { id: 'storage', label: 'Storage', icon: 'disk' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];
const SIDE_ONLY = new Set(['activity', 'storage', 'facebook', 'instagram', 'tiktok', 'smsetup', 'youtube', 'ytcomments', 'ytsetup', 'ythistory']); // phone ki neeche wali patti mein nahi (wahan 5 ki jagah hai); side menu mein hain
const NAV_GROUPS = [['Videos', ['today', 'ideas', 'calendar', 'library']], ['YouTube', ['youtube', 'ytcomments', 'ytsetup', 'ythistory']], ['Social media', ['facebook', 'instagram', 'tiktok', 'smsetup']], ['System', ['activity', 'storage', 'settings']]]; // sidebar ke do hisse (sirf dikhne ke liye)
const STEPS = [
  { id: 'research', label: 'Research' },
  { id: 'script', label: 'Script + clip check' }, // 2026-12-21: clips ki jaanch isi qadam mein, awaaz se pehle (lib/clipfit.js)
  { id: 'voice', label: 'Voice' },
  { id: 'visuals', label: 'Clips' },
  { id: 'render', label: 'Render' },
  { id: 'seo', label: 'SEO' },
];
// review: script malik ki manzoori ka intezar kar rahi hai (awaaz abhi nahi bani — Contract 3)
const VIDEO_STATUS = { review: ['warn', 'Script to approve'], queued: ['', 'Queued'], running: ['info', 'In progress'], ready: ['warn', 'Needs review'], approved: ['info', 'Ready to upload'], published: ['ok', 'Published'], failed: ['bad', 'Failed'] };
const JOB_LABEL = { daily: 'Daily run', make: 'Create video', short: 'Create Short', topics: 'Find ideas', publish: 'Publish to YouTube', reshoot: 'Replace picture', analytics: 'Update stats', brand: 'Intro & outro', check: 'Test connections', selftest: 'Self test', cliptest: 'Clip test', voicetest: 'Voice test' };
const JOB_STATUS = { queued: ['', 'Queued'], running: ['info', 'Running'], done: ['ok', 'Done'], failed: ['bad', 'Failed'], lost: ['warn', 'No response'] };
const OPTIONAL_CONN = new Set(['youtube', 'telegram']); // tasveerein (Cloudflare) zaroori hain: har video ki tasveerein unhi se

function parseHash() {
  const [v, tab] = location.hash.replace('#', '').split('/');
  const view = v === 'aaj' || !v ? 'today' : v === 'social' ? 'facebook' : v; // purana #social → Facebook ka page
  return { view: VIEWS.some((x) => x.id === view) ? view : 'today', tab: tab || '' };
}
const state = {
  status: null, data: null, ...parseHash(), voices: null, voicesErr: '', storage: null, storageErr: '', social: null, socialErr: '',
  busy: new Set(), pending: new Set(), drawer: null, drawerTab: 'overview', dirty: false,
  draft: {}, // jo likha gaya aur abhi save nahi hua (key → text): page ya drawer dobara bane to likha hua wapas aata hai
  picks: {}, // Script tab par tick ki hui lines (video id → line ids): kai clips ek saath badalne ke liye; polling inhein nahi mitati
  guide: null, kitOpen: {}, // drawer wali video ki upload guide (GET /api/videos/:id), aur guide ke khule hue hisse
  guideAt: null, // guide ka popup kis video ka khula hai: { id, where: 'd' drawer / 'p' Today } (video.js openGuide)
  doneNow: null, // Today ke "Shorts to upload" se abhi "Mark done" hui Short: saath "Undo" (page badalne tak)
  lib: { q: '', f: 'all' }, skew: 0, sig: '', pollTimer: null, net: 0,
  keys: null, keysErr: '', keysLoading: false, // Settings → Keys (GET /api/keys): sirf status, kabhi koi value nahi
  shop: null, shopErr: '', shopLoading: false, shopEdit: '', shopDraft: null, // Settings → Shop links (GET /api/shop): library + jo products videos ne maange
};

/* ------------------------------------------------------------ format */
const now = () => Date.now() + state.skew; // server ka waqt (laptop ki ghari peeche ho to bhi sahi)
const catOf = (id) => (state.data?.categories || []).find((c) => c.id === id) || { label: id || '—' };
const fmtDur = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;
const fmtSize = (b) => (b >= 1e9 ? `${Number((b / 1e9).toFixed(2))} GB` : b >= 1e7 ? `${Math.round(b / 1e6)} MB` : b >= 1e5 ? `${(b / 1e6).toFixed(1)} MB` : b > 0 ? `${Math.max(1, Math.round(b / 1e3))} KB` : '0 MB');
const fmtN = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : Number(n || 0).toLocaleString('en-US'));
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' }) : '');
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Karachi' }) : '');
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Karachi' }) : ''); // ek lamhe ki tareekh, Pakistan ke hisaab se
const ampm = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h)) return '';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDateTime(iso);
}
function span(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}
const curTitle = (v) => v?.seo?.titles?.[v.seo?.chosen_title || 0] || v?.script?.title_working || v?.idea?.title_roman || v?.title || '';
// Download ka link: "/files/…" (test mode) aur "/gh/…" (GitHub storage) ko server batata hai ke file save karwani hai
const dl = (u) => (u && u.startsWith('/files/') ? `${u}${u.includes('?') ? '&' : '?'}download` : u && u.startsWith('/gh/') ? `${u}${u.includes('?') ? '&' : '?'}dl=1` : u);
const badge = (kind, label, live = false) => `<span class="badge ${kind || ''}${live ? ' live' : ''}"><i class="dot"></i>${esc(label)}</span>`;
/** Akeli Short ("Short only")? /api/state ke khulase par is_short, poore record par kind: 'short' (khulase ka kind idea ki qisam hai) */
const isShort = (v) => Boolean(v && (v.is_short || v.kind === 'short'));
/** Jahan bhi videos ki list ho: akeli Short ka chhota nishan (lambi video par kuch nahi). Likhai ke saath line mein baithta hai. */
const shortTag = (v) => (isShort(v) ? `<span class="tag">${ico('film', 'sm')}Short</span> ` : '');
/**
 * Video ki haalat malik ki nazar se → { key, kind, label }. Badge, Library ke filter aur "Waiting for you" teeno yahi
 * parhte hain. Akeli Short manual mode mein approve nahi hoti: ban'te hi "Ready to upload" hai.
 */
function videoState(v) {
  const apiMode = v.youtube?.mode === 'api' || state.data?.settings?.youtube?.mode === 'api';
  const key = v.status === 'ready' && isShort(v) && !apiMode ? 'approved' : v.status;
  let [kind, label] = VIDEO_STATUS[key] || ['', v.status || '—'];
  // Aap ne "Stop" se roka (khulase par stopped, poore record par stopped_at): nakami nahi, "Stopped" — "Retry" wahin se
  // chalata hai. Characters kam the (waits_for_chars): "Waiting for characters" — roz ka run ise khud poora karega.
  // Library ke filter mein dono "Failed" ke saath hi milti hain (key wohi rehti hai).
  if (wasStopped(v)) [kind, label] = ['warn', 'Stopped'];
  else if (v.status === 'failed' && waitsChars(v)) [kind, label] = ['warn', 'Waiting for characters'];
  else if (v.status === 'failed' && (v.needs_clips || v.need_clips)) [kind, label] = ['warn', 'Clips needed']; // malik apni clips de sakta hai (video.js clipsPanel)
  return { key, kind, label: v.status === 'approved' && apiMode ? 'Uploading' : label, apiMode };
}
const wasStopped = (v) => v.status === 'failed' && Boolean(v.stopped || v.stopped_at);
function videoBadge(v) {
  const s = videoState(v);
  return badge(s.kind, s.label, v.status === 'running');
}

/* --------------------------------------------------------------- cost */
/**
 * Awaaz ka kharcha → { chars, usd, est, short }. Har confirm aur hint yahin se number leta hai, aur number khud
 * /api/state se aate hain (robot ka apna hisaab, worker/lib/guards.js) — text mein koi number likha nahi.
 *   'video' / 'short' = nayi lambi video / nayi akeli Short: cost.video / cost.short, andaze (est: true → "~")
 *   ek video / Short ka record ya khulasa = us record ki awaaz meter se kitna legi — wohi number jo robot (aur 402) baqi
 *   characters ke saath tolta hai. need batata hai kaun sa button:
 *     'voice'  "Retry": videos[].voice_need = sirf jo lines abhi record hongi (adhoori awaaz par sirf baqi lines; pehle
 *              wali awaaz chale to 0)
 *     'redo'   "Redo voice": videos[].redo_need (fallback model se bani poori awaaz par poori script, warna voice_need)
 *     'script' "Rewrite script": videos[].script_chars (nayi script taqreeban itni hi lambi hogi)
 *   Number 0 ho (script abhi likhi nahi gayi) to us qisam ka andaza. Purani API mein voice_need / redo_need nahi: tab
 *   script_chars.
 */
function voiceCost(what = 'video', need = 'voice') {
  const d = state.data || {};
  const c = d.cost || {};
  if (what === 'short') return { chars: c.short || 0, usd: c.short_usd || 0, est: true, short: true };
  if (what === 'video') return { chars: c.video || 0, usd: c.video_usd || 0, est: true, short: false };
  const short = isShort(what);
  const sum = (d.videos || []).find((x) => x.id === what.id) || what;
  const num = (k) => (typeof sum[k] === 'number' ? sum[k] : null);
  const chars = need === 'script' ? num('script_chars') || 0 : (need === 'redo' ? num('redo_need') ?? num('voice_need') : num('voice_need')) ?? (sum.script_chars || 0);
  if (!chars) return voiceCost(short ? 'short' : 'video');
  // dollar usi hisaab se jo API ne andaze ke saath bheja (yahan koi rate likha nahi)
  return { chars, usd: c.video && c.video_usd ? Math.round((chars * c.video_usd * 100) / c.video) / 100 : 0, est: false, short };
}
const fmtChars = (x) => Number(x || 0).toLocaleString('en-US');
/**
 * Abhi kitne characters baqi gine jayen → { now, raw, late, stale } ya null (number maloom nahi). raw = meter ka apna
 * number (cost.left); late = pichhle 3 ghante mein bani har awaaz ke characters (cost.late) — ElevenLabs ka meter der se
 * update hota hai; now = raw − late. Robot bhi isi se tolta hai (guards.costInfo, awaaz se pehle ki jaanch, 402).
 */
function charsNow() {
  const c = state.data?.cost || {};
  if (c.left == null) return null;
  const late = Math.max(0, Number(c.late) || 0);
  return { now: Math.max(0, c.left - late), raw: c.left, late, stale: Boolean(c.stale) };
}
/** "24,205 baqi hain (meter 25,808 dikhata hai; …)" — late na ho to sirf pehla hissa (HTML nahi, saada matn) */
function leftSay(k = charsNow()) {
  if (!k) return '';
  const late = k.late > 0 ? ` (meter ${fmtChars(k.raw)} dikhata hai; pichhle 3 ghante mein bani awaaz ke ${fmtChars(k.late)} us mein se ghata kar gine — meter der se update hota hai)` : '';
  return `${fmtChars(k.now)} baqi hain${late}${k.stale ? ' (purana number)' : ''}`;
}
/** Kya yeh kharcha baqi characters se zyada hai? Andaze par API ka apna jawab (enough_video / enough_short), likhi hui script par wohi hisaab jo robot karta hai (meter − late). */
function costShort(cost) {
  const c = state.data?.cost || {};
  const k = charsNow();
  if (!k) return false; // baqi ka number maloom nahi: kuch nahi kehte (robot khud awaaz se pehle ginta hai)
  if (cost.est && cost.chars === (cost.short ? c.short : c.video)) return (cost.short ? c.enough_short : c.enough_video) === false;
  return k.now < cost.chars;
}
/** Confirm ki line: kitne characters lagenge, kitne baqi hain, aur kam hon to saaf baat (HTML; sirf number aur code ke apne lafz) */
/** AI clips ka kharch (Settings → Video → AI clips; fal.ai): mahana hadd 0 ya robot ke paas key nahi to khaali */
function clipCost(short) {
  const c = state.data?.settings?.clips || {};
  if (!(Number(c.ai_month_usd) > 0) || !state.data?.system?.worker?.clips?.fal) return '';
  const n = Number(short ? c.ai_per_short ?? 3 : c.ai_per_video ?? 8) || 0;
  return n ? ` AI clips: ${n} tak (≈ $${(n * (c.ai_model === 'kling' ? 0.35 : 0.27)).toFixed(2)}, fal.ai).` : '';
}
function costLine(cost) {
  const c = state.data?.cost || {};
  const k = charsNow();
  // andaza (nayi video / Short): asal ginti script likhne ke baad hoti hai, aur robot awaaz se pehle wohi gin kar dekhta hai
  const line = `Awaaz par ElevenLabs ke ${cost.est ? 'taqreeban ' : ''}${fmtChars(cost.chars)} characters${cost.usd ? ` (≈ $${esc(cost.usd)})` : ''} lagenge${cost.est ? ' (andaza: asal script kuch zyada bhi le sakti hai; robot awaaz se pehle asal ginti dekhta hai)' : ''}.`;
  if (!k) return line;
  if (!costShort(cost)) return `${line} Abhi ${esc(leftSay(k))}.`;
  return `${line} <b>Sirf ${esc(leftSay(k))} — yeh kam hain.</b> Robot awaaz shuru nahi karega jab tak characters kaafi na hon (kuch kharch nahi hota).${c.reset_at ? ` Naye characters ${esc(fmtDay(c.reset_at))} ko aate hain.` : ''}`;
}
/** Meter ke paas chhoti line: pichhle 3 ghante ki awaaz shayad abhi meter mein nahi (cost.late > 0). '' = kuch nahi */
const lateNote = () => {
  const k = charsNow();
  return k && k.late > 0 ? `Pichhle 3 ghante mein bani awaaz ke ${fmtChars(k.late)} characters shayad abhi meter mein nahi — robot ${fmtChars(k.now)} baqi ginta hai.` : '';
};
/** Characters kam hone par ruki lambi video (API: videos[].waits_for_chars) — khulasa ho ya poora record */
const waitsChars = (v) => Boolean(v && ((state.data?.videos || []).find((x) => x.id === v.id) || v).waits_for_chars);
/**
 * Awaaz beech mein ruki aur bani hui lines record par rakhi hain? (ElevenLabs ne credits khatam par roka, ya Stop / file
 * na rakhi ja saki): voice_need ab sirf baqi lines ka hai, poori script se kam. Tab jumle "kuch kharch nahi hua" nahi kehte.
 */
const partVoice = (v) => {
  const s = (state.data?.videos || []).find((x) => x.id === v?.id) || v || {};
  return s.voice_done === false && s.voice_need > 0 && s.script_chars > 0 && s.voice_need < s.script_chars;
};
/** Characters ke intezaar ki saada wajah: awaaz shuru hi nahi hui (robot ki apni jaanch), ya ElevenLabs ne beech mein roka */
const waitCharsText = (v) => (partVoice(v) || /ElevenLabs ke credits khatam/.test(((state.data?.videos || []).find((x) => x.id === v?.id) || v || {}).error || '') ? WAIT_CHARS_PART : WAIT_CHARS);
/**
 * "Redo voice" (aur Retry) par robot pehle wali awaaz hi rakhega — dobara record nahi hoga, kuch kharch nahi hoga?
 * Jawab API ka hai (videos[].voice_reuse: wahi awaaz, wahi model, wahi script); yahan us ka usool dohraya nahi jata.
 */
const voiceStays = (v) => ((state.data?.videos || []).find((x) => x.id === v.id) || v).voice_reuse === true;

/* ------------------------------------------------------------- drafts */
/** Likha hua (state.draft) ya, kuch likha na ho to, save shuda */
const draftOf = (key, saved = '') => (key in state.draft ? state.draft[key] : saved);
const dropDrafts = (test) => {
  for (const k of Object.keys(state.draft)) if (test(k)) delete state.draft[k];
};

/* --------------------------------------------------------------- api */
function net(n) {
  state.net = Math.max(0, state.net + n);
  $('#netbar').classList.toggle('on', state.net > 0);
}
/** silent=true: peeche ki polling (upar wali line nahi chalti) */
async function api(method, url, body, raw, silent = false) {
  const opts = { method, headers: {} };
  if (raw) {
    opts.body = raw.body;
    opts.headers['content-type'] = raw.type;
  } else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers['content-type'] = 'application/json';
  }
  if (!silent) net(1);
  try {
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      throw new Error('Internet ya server ka masla. Dobara koshish karein.');
    }
    const j = await res.json().catch(() => ({}));
    if (res.status === 401 && url !== '/api/login') {
      showLogin();
      throw new Error(j.error || 'Login karein');
    }
    if (!res.ok) throw new Error(j.error || `Server ${res.status}`);
    // Netlify par lamba kaam GitHub par gaya (api slowOnHost): batao; button wala apna "ho gaya" toast nahi dikhata (r.queued)
    if (j.queued) setTimeout(() => toast(j.message || 'GitHub par chal raha hai — 1–2 minute.'), 0);
    return j;
  } finally {
    if (!silent) net(-1);
  }
}
let toastTimer;
/**
 * Toast kahan dikhe: khula hua dialog (video ka drawer, New video, confirm) browser ki sab se upar wali satah par paint
 * hota hai, is liye body mein para toast us ke peeche chhup jata tha ("Copied" nazar nahi aata tha, ghalti khamosh rehti
 * thi). Ab toast us dialog ke andar jata hai jo sab se upar khula ho (DOM ki tarteeb = khulne ki tarteeb), warna body mein.
 */
const toastHost = () => $$('dialog[open]').pop() || document.body;
function toast(msg, bad = false) {
  const t = $('#toast');
  const host = toastHost();
  if (t.parentElement !== host) host.appendChild(t);
  t.innerHTML = `${ico(bad ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  t.className = `show${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer);
  // lamba jumla (robot ka inkaar, Stop ka jawab) parhne ka waqt de: har lafz ke hisaab se, 15 second tak
  toastTimer = setTimeout(() => (t.className = ''), Math.min(15000, Math.max(bad ? 7000 : 3200, String(msg).length * 70)));
}
/** Tasdeeq ka dialog. body = HTML (sirf code ke apne lafz). */
function ask({ title, body = '', ok = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const d = $('#dlgAsk');
    $('#askBody').innerHTML = `<div class="m-body"><h3>${esc(title)}</h3><div class="sub">${body}</div></div><div class="m-foot"><button class="btn ghost" data-r="no">Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-r="yes">${esc(ok)}</button></div>`;
    d.onclick = (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      d.close();
      resolve(b.dataset.r === 'yes');
    };
    d.oncancel = () => resolve(false);
    d.showModal();
  });
}
async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    // Upload guide ke popup mein button khud "Copied ✓" ban jata hai (video.js copiedMark); baqi jagah toast
    if (btn?.closest?.('.yt-guide')) return copiedMark(btn);
    toast('Copied');
  } catch {
    toast('Copy nahi hua', true);
  }
}

/* ------------------------------------------------------ jobs / system */
const activeJobs = () => (state.data?.jobs || []).filter((j) => ['queued', 'running'].includes(j.status));
const jobActive = (action) => activeJobs().some((j) => j.action === action);
const running = () => activeJobs().length > 0 || (state.data?.videos || []).some((v) => ['queued', 'running'].includes(v.status) && !v.replaced && now() - new Date(v.created_at).getTime() < 3 * 3600e3);
const jobVideo = (j) => (j.video_id ? (state.data?.videos || []).find((v) => v.id === j.video_id) : null);
const jobIsShort = (j) => j.action === 'short' || isShort(jobVideo(j)) || /^Short: /.test(j.detail || '');
/** Kaam ka naam — robot ka apna lafz (make, cliptest…) kahin nahi dikhta. Short ka dobara banna bhi "Create Short" hai. */
function jobLabel(j) {
  if (j.action === 'make' && jobIsShort(j)) return JOB_LABEL.short;
  if (j.action === 'quick') return j.detail || 'Dashboard task'; // GitHub par chala lamba button ("Video delete", "Social par post")
  return JOB_LABEL[j.action] || String(j.action || 'Task').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
/** Kaam ki tafseel: Short ke job par API "Short: <topic>" likhta hai — naam mein Short pehle se hai, is liye sirf topic */
const jobDetail = (j) => String(j.detail || '').replace(/^Short: /, '');
/* ---- Stop: chalta ya qataar mein laga kaam rokna (API: jobs[].can_stop, POST /api/jobs/:id/stop) */
/** Rokne ka hukm ja chuka hai aur robot abhi chalta hua qadam poora kar raha hai */
const jobStopping = (j) => Boolean(j?.stopped) && ['queued', 'running'].includes(j.status);
/** Kaam ki haalat malik ki nazar se → [rang, lafz, chalta?]. Roka hua kaam "Failed" nahi kehlata. */
function jobState(j) {
  if (jobStopping(j)) return ['warn', 'Stopping…', true];
  if (j.stopped && j.status === 'failed') return ['', 'Stopped', false];
  if (j.held && j.status === 'done') return ['warn', 'Held', false]; // roz ka run chala, lekin kisi rok ki wajah se video nahi bani (wajah note mein)
  const [kind, label] = JOB_STATUS[j.status] || ['', j.status];
  return [kind, label, j.status === 'running'];
}
/** "Stop" ka button, wahan jahan API kahe. Hukm ja chuka ho to us ki jagah "Stopping…" (dobara dabane ko kuch nahi). */
function stopBtn(j) {
  if (!j) return '';
  if (jobStopping(j)) return badge('warn', 'Stopping…', true);
  return j.can_stop ? `<button type="button" class="btn sm danger" data-act="stop-job" data-id="${esc(j.id)}">${ico('stop', 'sm')}Stop</button>` : '';
}
/** Is video / Short par robot ka woh kaam jo roka ja sakta hai (ya ruk raha hai): us ke apne page ke "Stop" ke liye */
const stopJobOf = (v) => (state.data?.jobs || []).find((j) => j.video_id === v.id && (j.can_stop || jobStopping(j))) || null;
/** "Stop" ka confirm: rokne se kya jata hai aur kya rehta hai (HTML; sirf code ke apne lafz) */
function stopWarn(j) {
  const v = jobVideo(j);
  const what = jobIsShort(j) ? 'Short' : 'Video';
  const daily = j.action === 'daily' ? ' Aaj robot khud dobara video shuru nahi karega; banani ho to "Create today\'s video" dabayein.' : '';
  if (j.status === 'lost') return `Robot ne is kaam ka jawab nahi diya. "Stop" ise band kar deta hai, phir yeh kaam dobara diya ja sakta hai.${daily}`;
  if (j.status !== 'running') return `Robot ne yeh kaam abhi shuru nahi kiya, is liye kuch zaya nahi hota${v ? `: ${what} waisi hi rahegi jaisi thi` : ''}.${daily}`;
  if (!v) return `Abhi tak awaaz nahi bani, is liye kuch kharch nahi hua.${daily}`;
  // awaaz ke qadam mein robot run nahi katta (chalti take zaya hoti): jo hissa ban raha hai use mehfooz karta hai, agla
  // hissa shuru nahi karta, phir rukta hai; Retry sirf baqi lines banata hai
  if (v.status === 'running' && v.step === 'voice') return `<b>Awaaz abhi ban rahi hai.</b> Awaaz ka jo hissa abhi ban raha hai woh poora ho kar mehfooz hoga (us ke characters lagte hain), phir robot ruk jayega — baqi awaaz nahi banegi. Is mein kuch minute lag sakte hain. Jo awaaz ban chuki woh rakhi rahegi: "Retry" par sirf baqi lines banengi.${daily}`;
  return `Jo qadam poore ho chuke woh mehfooz rehte hain. ${what} "Stopped" dikhegi aur "Retry" wahin se dobara shuru karega.${daily}`;
}
/**
 * Robot ek waqt mein ek hi nayi cheez banata hai (video ya akeli Short): koi "daily" / "make" / "short" kaam chal raha ya
 * qataar mein ho to API "Create now", "Create today's video" aur "Create Short" ko 409 deta hai. Yahan wohi baat button
 * dabne se pehle → { job, text } ya null. text = wajah, jo band button ke saath likhi jati hai.
 * video = true: nayi LAMBI video ("Create now", "Create today's video") — woh aaj ki video par koi bhi kaam chalte hue
 * (masalan us ka "Replace clip") bhi 409 sunti hai; akeli Short nahi.
 */
function makerBusy(video = false) {
  const j = activeJobs().find((x) => ['daily', 'make', 'short'].includes(x.action));
  if (j) {
    const doing = j.action === 'daily' && !j.video_id ? 'roz ka kaam kar raha hai' : `ek ${jobIsShort(j) ? 'Short' : 'video'} bana raha hai`;
    return { job: j, text: `Robot abhi ${doing}. Ek waqt mein ek hi banti hai: us ke khatam hone ke baad nayi banayein (ya Activity mein "Stop" dabayein).` };
  }
  const t = video ? state.data?.today?.video : null;
  const tj = t && activeJobs().find((x) => x.video_id === t.id);
  // API ka apna jumla (guards.TODAY_BUSY)
  return tj ? { job: tj, text: 'Is din ki video par robot abhi kaam kar raha hai. Us ke khatam hone ke baad (ya Activity mein "Stop" daba kar) nayi video shuru karein.' } : null;
}

/**
 * Ek connection ki haalat → { ok: true|false|null, kind (badge ka rang), label, detail }.
 * Tarteeb: "Test connections" ka nateeja → robot ki report (GitHub Secrets) → dashboard ki key (Vercel).
 */
function connState(k) {
  const s = state.data?.system || {};
  const chk = s.checks?.results?.[k];
  const mk = (ok, kind, label, detail = '') => ({ ok, kind, label, detail });
  if (k === 'db') return s.db === 'redis' ? mk(true, 'ok', 'Connected', chk?.ok ? chk.detail : 'Upstash Redis') : s.mock ? mk(true, 'ok', 'Test mode', 'Local files') : mk(false, 'bad', 'Not connected', 'Netlify keys: KV_REST_API_URL + KV_REST_API_TOKEN');
  if (k === 'storage' && s.storage === 'github' && s.files_open === false) return mk(false, 'bad', 'Needs permission', 'GitHub token → Repository permissions → Contents: Read and write');
  if (k === 'storage' && s.storage === 'github') return mk(true, 'ok', 'Connected', chk?.ok ? chk.detail : 'GitHub Releases');
  if (k === 'storage') return s.storage === 'blob' ? mk(true, 'ok', 'Connected', chk?.ok ? chk.detail : 'Vercel Blob') : s.mock ? mk(true, 'ok', 'Test mode', 'Local files') : mk(false, 'bad', 'Not connected', 'Netlify keys: GH_TOKEN + GH_REPO');
  if (k === 'github') return s.github ? mk(true, 'ok', 'Connected', s.worker ? `Last run ${ago(s.worker.at)}` : 'Token added') : mk(false, 'bad', 'Not connected', 'Netlify keys: GH_TOKEN + GH_REPO');
  if (k === 'telegram') return s.telegram ? mk(true, 'ok', 'Connected') : mk(null, '', 'Not set', 'Optional');
  const key = s.keys?.[k === 'youtube' ? 'ytoauth' : k] || {};
  const optional = OPTIONAL_CONN.has(k);
  if (chk?.ok === true) return mk(true, 'ok', 'Working', chk.detail);
  if (chk?.ok === false) return mk(false, 'bad', 'Failed', chk.detail);
  if (key.robot === true) return mk(true, 'ok', 'Key added', 'Not tested yet');
  if (key.robot === false) return optional ? mk(null, '', 'Not set', 'Optional') : mk(false, 'warn', 'Key missing', 'Settings → Keys');
  if (key.dash) return mk(true, 'ok', 'Key added', 'Robot ne abhi check nahi kiya');
  return optional ? mk(null, '', 'Not set', 'Optional') : mk(null, '', 'Unknown', 'Settings → Keys → Test');
}
function setupItems(d) {
  const c = (k) => connState(k).ok;
  const both = (a, b) => (a === false || b === false ? false : a === null || b === null ? null : true);
  const sys = { href: '#settings/system', cta: 'Open System' };
  const keys = { href: '#settings/keys', cta: 'Open Keys' }; // service keys dashboard ke Keys page par (owner brief point 16)
  return [
    { ok: both(c('db'), c('storage')), t: 'Connect storage', d: 'Database (Upstash) aur files (GitHub).', ...sys },
    { ok: c('github'), t: 'Connect the robot', d: 'GitHub token Netlify ki keys mein (GH_TOKEN + GH_REPO).', ...sys },
    { ok: c('gemini'), t: 'Add the AI writer key (Gemini)', d: 'Research, script aur SEO ke liye.', ...keys },
    { ok: c('eleven'), t: 'Add the voice key (ElevenLabs)', d: 'Narrator ki awaaz ke liye.', ...keys },
    { ok: c('cfimage'), t: 'Add the picture key (Cloudflare)', d: 'Video ki tasveerein aur thumbnails (muft). Account ID aur token dono.', ...keys },
    { ok: Boolean(d.settings.voice.voice_id) || d.system.mock, t: 'Choose the narrator voice', d: 'Ek awaaz chunein aur sun kar dekhein.', href: '#settings/voice', cta: 'Choose voice' },
    { ok: Boolean(d.settings.channel.logo_url), t: 'Upload the channel logo', d: 'Video ke kone aur intro mein lagta hai.', href: '#settings/channel', cta: 'Upload logo' },
    { ok: d.videos.some((v) => !v.replaced), t: 'Create the first video', d: 'Robot ~20–40 minute mein poori video banata hai.', act: 'new-video', cta: 'New video' },
  ];
}

/* -------------------------------------------------------------- shell */
/**
 * Channel ka naam, tagline aur logo EK jagah se: settings.channel (server: state.js DEFAULT_SETTINGS; login se pehle
 * /api/status ka "channel"). HTML mein naam likha nahi — [data-name] / [data-tagline] yahin bharte hain, aur browser
 * tab ka title bhi. Naam badle (Settings → Channel) to har jagah badal jata hai.
 */
function paintName(ch, page) {
  if (!ch) return;
  const name = ch.name || 'Studio';
  // naam ka aakhri lafz sunehra (logo jaisa: "Wild" safed, "IQ" sona) — theme v4 ka [data-name] em
  const cut = name.lastIndexOf(' ');
  for (const el of $$('[data-name]')) {
    el.textContent = cut > 0 ? `${name.slice(0, cut)} ` : name;
    if (cut > 0) el.appendChild(Object.assign(document.createElement('em'), { textContent: name.slice(cut + 1) }));
  }
  for (const el of $$('[data-tagline]')) el.textContent = ch.tagline || '';
  document.title = page ? `${page} · ${name}` : `${name} — Studio`;
  const logo = ch.logo_url || '/logo.jpg';
  for (const id of ['#brandLogo', '#loginLogo']) if ($(id) && $(id).getAttribute('src') !== logo) $(id).src = logo;
}
function renderShell() {
  const d = state.data;
  paintName(d.settings.channel, VIEWS.find((v) => v.id === state.view)?.label || 'Studio');
  const act = activeJobs().length;
  const counts = { ideas: d.ideas?.ideas?.length || 0, activity: act };
  const navItem = (v, phone) => `<a href="#${v.id}" class="${state.view === v.id ? 'on' : ''}">${ico(v.icon)}<span>${v.label}</span>${!phone && counts[v.id] ? `<span class="count ${v.id === 'activity' ? 'live' : ''}">${counts[v.id]}</span>` : ''}</a>`;
  $('#nav').innerHTML = NAV_GROUPS.map(([label, ids]) => `<div class="nav-label">${label}</div>${VIEWS.filter((v) => ids.includes(v.id)).map((v) => navItem(v)).join('')}`).join('');
  $('#bottomNav').innerHTML = VIEWS.filter((v) => !SIDE_ONLY.has(v.id)).map((v) => navItem(v, true)).join('');

  // sidebar ke neeche: voice credits + system + logout
  const u = d.usage;
  let credits = '';
  if (u?.limit) {
    const pct = Math.min(100, Math.round((u.used / u.limit) * 100));
    credits = `<a class="side-box" href="#settings/voice"><div class="k"><span>Voice credits</span><b>${fmtN(Math.max(0, u.limit - u.used))} left</b></div><div class="meter sm ${pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : ''}"><i style="width:${pct}%"></i></div></a>`;
  }
  // GitHub Actions minutes is mahine (2026-12-20, malik: "github min … dashboard mai"): 200 se kam bachein to peela, 60 se kam laal
  const mn = d.minutes;
  if (mn?.limit) {
    const pct = Math.min(100, Math.round((mn.used / mn.limit) * 100));
    credits += `<a class="side-box" href="#settings/system" title="GitHub Actions: ${fmtN(mn.used)} of ${fmtN(mn.limit)} minutes used this month (robot ka har kaam)"><div class="k"><span>Robot minutes</span><b>${fmtN(mn.left)} left</b></div><div class="meter sm ${mn.left < 60 ? 'bad' : mn.left < 200 ? 'warn' : ''}"><i style="width:${pct}%"></i></div></a>`;
  }
  const todo = setupItems(d).filter((x) => x.ok !== true).length;
  $('#sideFoot').innerHTML = `${credits}
    <a class="side-link" href="#settings/system"><span class="dot ${todo ? 'warn' : 'ok'}"></span>${todo ? `${todo} setup ${todo === 1 ? 'step' : 'steps'} left` : 'All systems connected'}</a>
    <button class="side-link" data-act="logout">${ico('logout')}Log out</button>`;

  $('#crumb').innerHTML = `<span class="root">Studio</span>${ico('chev', 'sm root')}<b>${VIEWS.find((v) => v.id === state.view)?.label || ''}</b>${d.system.mock ? badge('warn', 'Test mode') : ''}`;
  const j = activeJobs().find((x) => x.status === 'running') || activeJobs()[0];
  const last = d.jobs[0];
  // Phone par pill sirf nishan (dot / loader) hota hai, is liye naam aria-label mein bhi hai
  const lastWord = last && last.status === 'lost' ? 'did not start' : 'failed';
  const pill = j
    ? `<a class="robot-pill live" href="#activity" title="Robot kaam kar raha hai" aria-label="${esc(jobLabel(j))}"><span class="spinner sm"></span><span class="trunc">${esc(jobLabel(j))}</span></a>`
    : last && (last.status === 'lost' || (last.status === 'failed' && !last.stopped)) // aap ka roka hua kaam nakami nahi
      ? `<a class="robot-pill bad" href="#activity" title="Last task ${lastWord}" aria-label="Last task ${lastWord}"><span class="dot"></span><span class="trunc">Last task ${lastWord}</span></a>`
      : `<a class="robot-pill" href="#activity" title="Robot abhi koi kaam nahi kar raha" aria-label="Robot idle"><span class="dot"></span><span class="trunc">Robot idle</span></a>`;
  $('#topRight').innerHTML = `${pill}<button class="btn primary" data-act="new-video" aria-label="New video">${ico('plus')}<span class="lbl-wide">New video</span></button>`;
  renderActbar();
}

/** Upar ki patti: robot abhi kya kar raha hai / abhi kya khatam hua. Har page par. */
function renderActbar() {
  const d = state.data;
  const el = $('#actbar');
  const act = activeJobs();
  const j = act.find((x) => x.status === 'running') || act[0];
  const more = act.length > 1 ? `<a href="#activity" class="small nowrap">+${act.length - 1} more</a>` : '';
  // Patti ke hisse: nishan | kya (naam + tafseel) | waqt aur links | band karne ka button
  const text = (what, det) => `<div class="actbar-text"><span class="what">${what}</span><span class="det">${det}</span></div>`;
  if (j) {
    const v = jobVideo(j);
    const label = jobLabel(j);
    const stop = stopBtn(j); // "Stop" (ya, hukm ja chuka ho to, "Stopping…")
    if (j.status === 'queued') {
      el.innerHTML = `<div class="actbar"><span class="spinner sm"></span>${text(esc(label), jobStopping(j) ? esc(j.note || '') : `Queued — robot 1–3 minute mein shuru hota hai${jobDetail(j) ? ` · ${esc(jobDetail(j))}` : ''}`)}<div class="actbar-side"><span class="time">waiting <span data-since="${esc(j.queued_at)}"></span></span>${stop}${more}</div><div class="bar indet"><i></i></div></div>`;
    } else {
      const step = v && STEPS.find((s) => s.id === v.step);
      const n = step ? STEPS.indexOf(step) + 1 : 0;
      // Robot ka apna note (Stopping…, "Pehle Short poori ho rahi hai…") jaisa aaya waisa; warna qadam, warna kaam ki tafseel
      const det = jobStopping(j) && j.note ? esc(j.note)
        : v && step ? `Step ${n} of 6 — ${step.label}${v.note ? ` · ${esc(v.note)}` : ''}${v.title ? ` · ${esc(v.title)}` : ''}` : esc(j.note || jobDetail(j) || 'Working…');
      const pct = v && step ? Math.round(((v.steps_done + 0.5) / STEPS.length) * 100) : 0;
      el.innerHTML = `<div class="actbar"><span class="spinner sm"></span>${text(esc(label), det)}<div class="actbar-side"><span class="time">running <span data-since="${esc(j.started_at || j.queued_at)}"></span></span>${j.run_url ? `<a class="small nowrap" href="${esc(j.run_url)}" target="_blank" rel="noopener">View log</a>` : ''}${stop}${more}</div><div class="bar ${pct ? '' : 'indet'}"><i ${pct ? `style="width:${pct}%"` : ''}></i></div></div>`;
    }
    tick();
    return;
  }
  // abhi khatam hua (10 minute tak dikhao, jab tak band na karein)
  const last = d.jobs[0];
  const endAt = last && (last.finished_at || last.queued_at);
  const fresh = last && ['done', 'failed', 'lost'].includes(last.status) && now() - new Date(endAt).getTime() < (last.status === 'lost' ? 60 : 10) * 60e3 && sessionStorage.getItem('dx-dismiss') !== last.id;
  if (!fresh) {
    el.innerHTML = '';
    return;
  }
  const label = jobLabel(last);
  const close = `<button class="icon-btn" data-act="dismiss-act" data-id="${esc(last.id)}" aria-label="Dismiss">${ico('x', 'sm')}</button>`;
  if (last.status === 'done') {
    // Video ka kaam: wohi video khulti hai jis ki baat ho rahi hai (kisi bhi din ki, ya akeli Short) — hamesha Today nahi
    const v = ['make', 'daily', 'reshoot', 'short'].includes(last.action) ? jobVideo(last) : null;
    const link = last.action === 'topics' ? ['#ideas', 'See ideas'] : last.action === 'check' ? ['#settings/system', 'See results'] : last.action === 'brand' ? ['#settings/channel', 'See intro & outro'] : null;
    const go = v
      ? `<button class="btn sm" data-act="open-video" data-id="${esc(v.id)}">${isShort(v) ? 'Open Short' : v.status === 'ready' ? 'Review video' : 'Open video'}</button>`
      : link ? `<a class="btn sm" href="${link[0]}">${link[1]}</a>` : '';
    // Roz ka run chala lekin kisi rok ki wajah se video nahi bani (held): na nakami, na kamyabi — "held" aur robot ka apna
    // jumla ("Aaj ki video nahi bani. …"). Koi aur note ho to bhi wohi jumla, sabz nishan ke baghair.
    el.innerHTML = last.held
      ? `<div class="actbar warn">${ico('pause')}${text(`${esc(label)} held`, esc(last.note || ''))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span><a class="btn sm" href="#today">Open Today</a></div>${close}</div>`
      : last.note
      ? `<div class="actbar">${ico('info')}${text(`${esc(label)} finished`, esc(last.note))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span>${go}</div>${close}</div>`
      : `<div class="actbar ok">${ico('check')}${text(`${esc(label)} finished`, esc(jobDetail(last)))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span>${go}</div>${close}</div>`;
  } else if (last.status === 'failed' && last.stopped) {
    // Aap ne roka: nakami nahi. Video ho to wahi khulti hai (us par "Retry" hai).
    const v = jobVideo(last);
    el.innerHTML = `<div class="actbar warn">${ico('stop')}${text(`${esc(label)} stopped`, esc(last.error || ''))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span>${v ? `<button class="btn sm" data-act="open-video" data-id="${esc(v.id)}">${isShort(v) ? 'Open Short' : 'Open video'}</button>` : ''}</div>${close}</div>`;
  } else if (last.status === 'failed' && jobVideo(last)?.needs_clips) {
    // Clips kam thin: nakami ki jagah agla qadam — malik apni clips de (video.js clipsPanel)
    const v = jobVideo(last);
    el.innerHTML = `<div class="actbar warn">${ico('film')}${text(`${isShort(v) ? 'Short' : 'Video'} needs ${v.needs_clips.want} ${v.needs_clips.want === 1 ? 'clip' : 'clips'} from you`, esc(v.title || ''))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span><button class="btn sm" data-act="open-video" data-id="${esc(v.id)}">Give clips</button></div>${close}</div>`;
  } else if (last.status === 'failed') {
    el.innerHTML = `<div class="actbar bad">${ico('alert')}${text(`${esc(label)} failed`, esc(last.error || 'Wajah Activity mein dekhein'))}<div class="actbar-side"><span class="time">${ago(last.finished_at)}</span><a class="btn sm" href="#activity">Open Activity</a></div>${close}</div>`;
  } else {
    el.innerHTML = `<div class="actbar warn">${ico('alert')}${text(`${esc(label)} did not start`, 'Robot ne jawab nahi diya. GitHub Actions dekhein, ya dobara dabayein.')}<div class="actbar-side"><a class="btn sm" href="#activity">Open Activity</a></div>${close}</div>`;
  }
}
/** Chalte hue waqt (har second) */
function tick() {
  for (const el of $$('[data-since]')) el.textContent = span(now() - new Date(el.dataset.since).getTime());
}
setInterval(tick, 1000);

/* ------------------------------------------------------------- render */
const PAGES = { today: renderToday, ideas: renderIdeas, calendar: renderCalendar, library: renderLibrary, facebook: (d) => renderSm(d, 'facebook'), instagram: (d) => renderSm(d, 'instagram'), tiktok: (d) => renderSm(d, 'tiktok'), smsetup: (d) => renderSmSetup(d), youtube: renderYouTube, ytcomments: renderYtComments, ytsetup: renderYtSetup, ythistory: renderYtHistory, activity: renderActivity, storage: renderStorage, settings: (d) => renderSettings(d) };

/**
 * Kya yeh hissa peeche ki polling mein dobara banana mehfooz hai? (likhte hue ya video chalte hue nahi)
 * c = page ka content, ya video ke drawer ka body (video.js renderDrawer) — dono par ek hi qaida.
 */
function canSwap(c = $('#content')) {
  const a = document.activeElement;
  if (a && c.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !['radio', 'checkbox'].includes(a.type)) return false;
  if ($$('video, audio', c).some((m) => !m.paused && !m.ended)) return false;
  if (c.id === 'content' && state.dirty) return false;
  return true;
}
/**
 * Files GitHub par hain lekin dashboard ka token unhein khol nahi sakta: har page ke upar saaf hidayat (warna sirf
 * kaali screen dikhti hai aur wajah kahin nazar nahi aati). Ijazat milte hi 30 second mein khud hat jata hai.
 */
function filesAlert(d) {
  if (d.system.files_open !== false) return '';
  return `<div class="alert bad files-alert">${ico('alert')}<div><b>Videos and pictures cannot open yet — one step left.</b> Files ab GitHub par hain (muft). Dashboard ke GitHub token ko unhein kholne ki ijazat dein, 1 minute ka kaam: <b>GitHub → Settings → Developer settings → Fine-grained tokens → apna token → Repository permissions → Contents → "Read and write" → Save</b>. Token wahi rehta hai, Vercel mein kuch nahi badalna. Phir yeh page khud theek ho jayega.</div></div>`;
}
/** YouTube ka 7 din wala login khatam hone se 2 din pehle (aur khatam hone par): har page ke upar numayan message (malik 2026-12-24) */
function ytLoginAlert(d) {
  const y = d.system.yt_login;
  if (!y) return '';
  const over = y.state === 'over';
  return `<div class="yt-remind ${over ? 'over' : ''}" role="alert">${ico('alert')}<div class="grow"><b>${over ? 'YouTube login has expired' : 'Reconnect YouTube'}</b>
    <p>${over ? 'Jab tak connect na karein, Approve band hai aur koi nayi video YouTube par nahi jayegi.' : `YouTube ka login <strong>${esc(fmtDateTime(y.expires_at))}</strong> ko khatam ho jayega. Us ke baad nayi videos YouTube par nahi jayengi.`}</p>
    <ol><li>"Connect again" dabayein.</li><li>Apna Wild IQ wala Google account chunein.</li><li>"Google hasn't verified this app" aaye to <strong>Continue</strong>.</li><li>Sab ijazatein tick kar ke <strong>Continue</strong>.</li></ol></div>
    <a class="btn" href="/api/youtube/start">Connect again</a></div>`;
}
/** Phone par tabs aur filter ki patti side par scroll hoti hai: chuni hui cheez nazar ke saamne rahe (sirf patti hilti hai, page nahi) */
function showActiveTab() {
  $$('#content .tabs .on, #content .seg .on').forEach((on) => {
    const strip = on.parentElement;
    if (strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft += on.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - on.offsetWidth) / 2;
  });
}
/** soft=true: peeche ki polling — sirf tab badlo jab data badla ho aur user kuch likh/dekh na raha ho */
function render(soft = false) {
  const d = state.data;
  if (!d) return;
  renderShell();
  const sig = `${state.view}/${state.tab}|${JSON.stringify({ ...d, now: 0 })}`;
  if (!soft || (sig !== state.sig && canSwap())) {
    state.sig = sig;
    $('#content').innerHTML = filesAlert(d) + ytLoginAlert(d) + (PAGES[state.view] || renderToday)(d);
    showActiveTab();
  }
  if (state.drawer && $('#dlgVideo').open) renderDrawer(soft);
  if ($('#dlgGuide').open) paintGuide(); // guide ka popup band nahi hota: sirf jo hissa badla (video.js)
  if ($('#dlgNew').open) syncNewDialog();
  if ($('#dlgOwn').open) syncOwnDialog();
  applyPending();
  tick();
}
/** "New video" ka dialog: kharcha — ya, robot kuch bana raha ho to, wajah (tab "Create now" band; queue phir bhi chalti hai) */
function syncNewDialog() {
  const maker = makerBusy(true);
  $('#newHint').innerHTML = maker ? `<b>${esc(maker.text)}</b> Topic "Add to queue" se rakh sakte hain.` : `Ek video ≈ 20–40 minute. ${costLine(voiceCost('video'))}`;
  $('#dlgNew [data-act="make-topic"]').disabled = Boolean(maker);
}
/** "Paste your script" ka popup: robot masroof ho to wajah aur button band, warna lambai */
function syncOwnDialog() {
  const maker = makerBusy(true);
  const busyShort = makerBusy();
  const n = $('#ownText').value.trim().length;
  $('#ownHint').innerHTML = busyShort || maker ? `<b>${esc((busyShort || maker).text)}</b>` : `${fmtN(n)} harf · Short: bolne ke 25–115 lafz (~45 second tak) · Long video: 6 minute ≈ 5,000 harf (kam se kam 800).`;
  $('#dlgOwn [data-act="make-own"]').disabled = Boolean(maker) || n < 800;
  $('#dlgOwn [data-act="short-own"]').disabled = Boolean(busyShort) || !n;
}
const skeleton = () => `<div class="stack"><div class="skeleton sk-title"></div><div class="skeleton sk-hero"></div><div class="skeleton sk-strip"></div></div>`;

/* -------------------------------------------------------------- Today */
function setupCard(d) {
  const items = setupItems(d);
  const done = items.filter((x) => x.ok === true).length;
  if (done === items.length || localStorage.getItem('dx-setup-hidden') === '1') return '';
  const unknown = items.some((x) => x.ok === null);
  const testing = jobActive('check');
  // Kitna ho gaya: gol paimana (ring) card ke sar mein
  return `<section class="card setup">
    <div class="card-head"><div class="row nowrap setup-title"><div class="ring" style="--p:${Math.round((done / items.length) * 100)}" aria-hidden="true"><b>${done}/${items.length}</b></div><div><h3>Finish setup</h3><div class="desc">${done} of ${items.length} done</div></div></div>
      <div class="row">${unknown || testing ? `<button class="btn sm ${unknown ? 'primary' : ''}" data-act="run-check" ${testing ? 'disabled' : ''}>${testing ? '<span class="spinner sm"></span>Testing…' : `${ico('plug', 'sm')}Test connections`}</button>` : ''}<button class="btn sm ghost" data-act="hide-setup">Hide</button></div></div>
    <div class="card-body flush">
      <ul class="checklist">${items.filter((x) => x.ok !== true).map((x) => `<li class="${x.ok === true ? 'done' : x.ok === null ? 'unknown' : ''}"><span class="mark">${ico(x.ok === null ? 'info' : 'check', 'sm')}</span><div class="grow"><div class="t">${esc(x.t)}</div><div class="d">${x.ok === null ? 'Abhi pata nahi — "Test connections" dabayein (1–2 minute).' : esc(x.d)}</div></div>${x.ok === true ? '' : x.act ? `<button class="btn sm go" data-act="${x.act}">${esc(x.cta)}</button>` : `<a class="btn sm go" href="${x.href}">${esc(x.cta)}</a>`}</li>`).join('')}</ul></div>
  </section>`;
}
/**
 * Upload hone wali Shorts: API poori list bhejta hai (shorts_pending — akeli Shorts pehle, phir lambi videos ke Shorts).
 * Ginti = list ki lambai. Page par pehli PENDING_SHOWN banti hain (har ek ka apna video player hai), baqi ki ginti saaf
 * likhi jati hai: "Mark done" karte hi agli khud aa jati hain.
 */
const PENDING_SHOWN = 6;
function shortsLeft(d) {
  const total = (d.shorts_pending || []).length;
  const more = Math.max(0, total - PENDING_SHOWN);
  return { total, shown: (d.shorts_pending || []).slice(0, PENDING_SHOWN), note: more ? `Yahan pehli ${PENDING_SHOWN} hain — <b>${more} more</b> in ke baad. "Mark done" karte jayein, agli khud yahan aa jati hain.` : '' };
}
function tiles(d) {
  const t = d.today;
  const sched = d.settings.schedule;
  const next = d.plan.find((p) => p.video_day && !['approved', 'published'].includes(p.status));
  const planned = d.plan.filter((p) => p.video_day).length;
  const made = d.plan.filter((p) => p.video_day && ['ready', 'approved', 'published'].includes(p.status)).length;
  const u = d.usage;
  let credits;
  if (u?.limit) {
    const left = d.cost?.left ?? Math.max(0, u.limit - u.used); // meter par baqi (API ka cost.left — meter ka apna number)
    const pct = Math.min(100, Math.round((u.used / u.limit) * 100));
    // Ek video ke liye kaafi hain? API ka apna jawab (cost.enough_video): kam hon to yahin saaf likha ho, sirf "≈ 0 videos" nahi.
    // Ginti meter − late se (pichhle 3 ghante ki awaaz meter shayad abhi nahi dikhata), jaise robot ginta hai.
    const one = voiceCost('video');
    const low = costShort(one);
    const k = charsNow();
    const late = lateNote();
    credits = `<div class="value">${fmtN(left)}<small> characters left</small></div><div class="meter ${low || pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : ''}" title="${pct}% used"><i style="width:${pct}%"></i></div><div class="foot">${low ? `Agli video ke liye kam (taqreeban ${fmtN(one.chars)} chahiyen)` : one.chars && k ? `≈ ${Math.floor(k.now / one.chars)} videos` : ''}${u.reset_at ? ` · resets ${fmtDate(u.reset_at)}` : ''}${d.cost?.stale ? ' · purana number' : ''}</div>${late ? `<div class="foot late">${esc(late)}</div>` : ''}`;
  } else {
    credits = `<div class="value">—</div><div class="foot">${u?.error ? 'Not available (key ko "User: Read" permission dein)' : 'Shows after the voice key is added'}</div>`;
  }
  const pending = d.shorts_pending || [];
  const pend = pending.length;
  return `<div class="tiles">
    <div class="tile"><div class="label">${ico('clock')}Next video</div><div class="value">${next ? `${next.date === t.date ? 'Today' : fmtDate(next.date).split(',')[0]}<small> ${ampm(next.time)}</small>` : '—'}</div><div class="foot trunc">${next ? esc(next.title || (next.paused ? 'Paused — robot khud nahi banayega' : next.queued ? `Queued: ${next.queued}` : 'Robot picks the topic at 6:00 AM')) : 'No video day in the next 7 days'}</div></div>
    <div class="tile"><div class="label">${ico('cal')}Next 7 days</div><div class="value">${made}<small> of ${planned} videos ready</small></div><div class="foot">${d.queue.length ? `${d.queue.length} ${d.queue.length === 1 ? 'topic' : 'topics'} in queue` : 'Queue is empty — robot picks topics'}</div></div>
    <div class="tile"><div class="label">${ico('mic')}Voice credits</div>${credits}</div>
    ${segTile(d)}
    <div class="tile"><div class="label">${ico('film')}Shorts to upload</div><div class="value">${pend}</div><div class="foot">${!pend ? 'Nothing waiting' : pending.every((s) => s.standalone) ? 'Post any time' : `Post at ${(sched.short_times || []).map(ampm).join(' and ')}`}</div></div>
  </div>`;
}
/** Agle khaas hisse (lib/segments.js upcoming): lambi video aur akeli Short ke, bari bari */
function segTile(d) {
  const g = d.segments;
  if (!g?.long?.length) return '';
  return `<div class="tile"><div class="label">${ico('spark')}Next segment</div><div class="value seg-next">${esc(g.long[0])}</div><div class="foot">Then ${esc(g.long[1])} · Short next: ${esc(g.short[0])}</div></div>`;
}
/**
 * Pichhle dinon ki videos jo abhi malik ka intezaar kar rahi hain: ready → Review, approved (YouTube link ke baghair) →
 * Upload, characters ka intezaar (waits_for_chars) → Open (wahan "Retry" aur kharcha). Aaj ki video upar apne card mein
 * hai aur akeli Shorts "Shorts to upload" mein, is liye yahan nahi.
 */
function waitingCard(d) {
  const rows = d.videos.filter((v) => !v.replaced && !isShort(v) && v.id !== d.today.video?.id).map((v) => {
    const s = videoState(v);
    return { v, step: s.key === 'ready' ? 'review' : s.key === 'approved' && !s.apiMode && !v.youtube?.url ? 'upload' : v.waits_for_chars ? 'chars' : '' };
  }).filter((x) => x.step);
  if (!rows.length) return '';
  const BTN = { review: ['eye', 'Review'], upload: ['upload', 'Upload'], chars: ['mic', 'Open'] };
  return `<section class="card"><div class="card-head"><div><h3>Waiting for you</h3><div class="desc">Pichhle dinon ki videos jo abhi YouTube par nahi gayin.</div></div>${badge('warn', `${rows.length} waiting`)}</div>
    <div class="card-body flush"><ul class="checklist">${rows.map(({ v, step }) => `<li class="click" data-act="open-video" data-id="${esc(v.id)}"${step === 'upload' ? ' data-go="kit"' : ''}>
      <div class="grow"><div class="t">${esc(v.title || 'Video')}</div><div class="d row">${videoBadge(v)}<span>${esc(fmtDate(v.date))}</span></div>${step === 'chars' ? `<div class="d">${esc(waitCharsText(v))}</div>` : ''}</div>
      <button class="btn sm go" data-act="open-video" data-id="${esc(v.id)}"${step === 'upload' ? ' data-go="kit"' : ''}>${ico(BTN[step][0], 'sm')}${BTN[step][1]}</button></li>`).join('')}</ul></div></section>`;
}
/** waits_for_chars ki saada zabaan mein wajah (stepper, Today aur "Waiting for you" mein) */
const WAIT_CHARS = 'Awaaz ke characters kam the, is liye robot ne awaaz shuru hi nahi ki — kuch kharch nahi hua, research aur script tayyar hain. Characters aate hi roz ka run pehle yahi video poori karega (nayi video nahi banata). Abhi chahiye to "Retry" dabayein.';
// ElevenLabs ne khud beech mein roka (credits khatam): kuch lines ban chuki hain aur rakhi hain
const WAIT_CHARS_PART = 'ElevenLabs ke characters awaaz banate hue khatam ho gaye. Jo lines ban chuki woh rakhi hain — un ke paise dobara nahi lagenge. Characters aate hi roz ka run pehle yahi video poori karega: sirf baqi lines banengi (nayi video nahi banata). Abhi chahiye to "Retry" dabayein.';
/** Ek lamhe ki tareekh Pakistan ke hisaab se, "YYYY-MM-DD" (today.date se milane ke liye) */
const pkDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }) : '');
/**
 * Roz ki video khud kyun nahi banegi: jumla API ka apna (/api/state today.hold — Paused, nayi video shuru ho rahi hai,
 * din ki video par kaam chal raha hai, aap ki roki hui video ya run, characters kam, do dafa chala kar bhi ruki rahi),
 * jaisa aaya waisa, wahan jahan malik sab se pehle dekhta hai. Schedule "Paused" ho to saath "Resume", aur aaj video ka
 * din na ho to bhi ek line (warna Paused kahin nazar nahi aata).
 * Rok ab hat chuki ho lekin subah ka roz ka run usi wajah se video banaye baghair khatam hua ho (jobs[].held), to us
 * run ka apna jumla dikhta hai — warna "aaj video kyun nahi bani" ka jawab kahin na hota.
 */
function holdAlert(d) {
  const t = d.today;
  const paused = Boolean(d.settings.schedule.paused);
  const text = t.hold || (paused ? 'Schedule "Paused" hai: video wale din robot khud video nahi banayega.' : '');
  if (paused) return `<div class="alert warn mid hold">${ico('pause')}<div class="grow"><b>Daily video is paused.</b> ${esc(text)}</div><button class="btn sm primary" data-act="pause-daily" data-v="0">${ico('play', 'sm')}Resume</button></div>`;
  if (!text) {
    const run = t.video_day && !t.video ? (d.jobs || []).find((j) => j.action === 'daily' && j.held && j.status === 'done' && pkDate(j.finished_at || j.queued_at) === t.date) : null;
    return run && run.note ? `<div class="alert warn mid hold">${ico('pause')}<div class="grow"><b>Daily run held.</b> ${esc(run.note)}</div></div>` : '';
  }
  // Characters wali rok us video ka zikr karti hai jo awaaz se pehle ruki hai (API: waits_for_chars): woh kisi aur din ki
  // ho to yahin se khule. Baqi jumle aaj ki apni video ya chalte kaam ke hain: un ke liye neeche card aur upar wali patti.
  // Sirf characters wala jumla ("Awaaz ke characters kam hain: …") — "jaanch … nahi ho saki (Paused, Stop, characters)"
  // wale jumle mein bhi lafz "characters" hai, us par koi video kholne ka button nahi.
  const stuck = d.videos.find((v) => v.waits_for_chars && !v.replaced && v.id !== t.video?.id);
  return `<div class="alert warn mid hold">${ico('alert')}<div class="grow">${esc(text)}</div>${stuck && /^Awaaz ke characters kam hain/.test(text) ? `<button class="btn sm" data-act="open-video" data-id="${esc(stuck.id)}">Open video</button>` : ''}</div>`;
}
/**
 * Script ki manzoori (Contract 3). /api/state.review = sab se pehli video jis ki script malik ka intezar kar rahi hai
 * (aam taur par KAL ki video: script ek din pehle banti hai). Har line, safety se hataye hacks, awaaz ka
 * kharcha, aur teen kaam: Approve script · Edit line · Rewrite script. Khuli line state.draft mein (polling nahi mitati).
 * Fixed line par Edit nahi — API bhi inkaar karta hai. Haath ki line par bhi safety ke code qaide (API).
 */
const lineKey = (id, line, part) => `line|${id}|${line}|${part}`;
function scriptReviewCard(d) {
  const r = d.review;
  if (!r) return '';
  const when = r.is_short ? 'Short' : r.date === d.today.date ? 'Upload today' : `Upload ${fmtDate(r.date)}`;
  const rows = (r.lines || []).map((l) => {
    const ku = lineKey(r.id, l.id, 'ur');
    const kr = lineKey(r.id, l.id, 'ro');
    const open = ku in state.draft;
    const at = `data-id="${esc(r.id)}" data-line="${esc(l.id)}"`;
    const ref = !l.ref ? '' : l.ref.url ? `<a class="tag ref" href="${esc(l.ref.url)}" target="_blank" rel="noopener">${esc(l.ref.text)}</a>` : `<span class="tag ref">${esc(l.ref.text)}</span>`;
    const tags = `<span class="tag id">${esc(l.id)}</span>${l.section ? `<span class="tag">${esc(l.section)}</span>` : ''}${l.fixed ? '<span class="tag lock" title="Tasdeeq shuda tarjuma — haath se nahi badalta">Verified · locked</span>' : ''}${ref}`;
    const body = open
      ? `<textarea rows="3" maxlength="600" data-draft="${esc(ku)}" aria-label="Line ${esc(l.id)}">${esc(state.draft[ku])}</textarea>
        <div class="row between mt-8"><span class="hint">Simple English. Yahi jumla awaaz bhi bolegi aur captions mein bhi aayega.</span><span class="row"><button type="button" class="btn sm ghost" data-act="line-cancel" ${at}>Cancel</button><button type="button" class="btn sm primary" data-act="line-save" ${at}>${ico('check', 'sm')}Save line</button></span></div>`
      : `<div class="roman">${esc(l.text_roman || l.text_ur)}</div>`;
    return `<li class="rv-line${l.fixed ? ' fixed' : ''}"><div class="row rv-tags">${tags}${l.fixed || open ? '' : `<button type="button" class="link-btn small" data-act="line-edit" ${at}>${ico('edit', 'sm')}Edit line</button>`}</div>${body}</li>`;
  }).join('');
  const facts = [`${(r.lines || []).length} lines`, r.chars ? `≈ ${fmtChars(r.chars)} voice characters${r.usd ? ` (≈ ${esc(r.usd)})` : ''}` : '', r.minutes ? `~${esc(r.minutes)} min` : '', r.edits?.length ? `${r.edits.length} ${r.edits.length === 1 ? 'edit' : 'edits'}` : ''].filter(Boolean);
  return `<section class="card rv" id="scriptReview">
    <div class="card-head"><div><h3>Script waiting for approval</h3><div class="desc">${esc(r.title || 'Video')} · ${esc(when)}</div></div>${badge('warn', 'Your OK needed')}</div>
    <div class="card-body"><div class="row rv-facts small">${facts.map((x) => `<span class="tag">${x}</span>`).join('')}</div>
      <div class="hint">Har line parhein. Approve ke baad hi awaaz banti hai (kharcha tab hota hai) aur video taqreeban 1–2 ghante mein tayyar hoti hai.</div>
      ${r.dropped?.length ? `<div class="alert warn mt-12">${ico('info')}<div><b>${r.dropped.length} ${r.dropped.length === 1 ? 'hack hata' : 'hacks hataye'}</b> — safety jaanch mein nahi utre${r.own ? ' (aap ki script se)' : ''}:<ul class="soc-list">${r.dropped.map((x) => `<li>"${esc(x.text)}" — <span class="muted">${esc(x.why)}${x.by === 'rule' ? ' (code ka qaida)' : ' (AI jaanch)'}</span></li>`).join('')}</ul>${r.own ? 'Us hack ko theek kar ke script dobara paste karein, ya is ke baghair Approve karein.' : ''}</div></div>` : ''}
      <ol class="rv-lines">${rows}</ol></div>
    <div class="card-foot"><div class="actions"><button class="btn gold lg" data-act="approve-script" data-id="${esc(r.id)}">${ico('check')}Approve script</button><button class="btn" data-act="rewrite-script" data-id="${esc(r.id)}">${ico('redo')}Rewrite script</button><button class="btn ghost" data-act="open-video" data-id="${esc(r.id)}">Details</button></div></div>
  </section>`;
}
/** Kal upload ka din ho: ek line — kal ki video ki haalat, ya "script aaj banti hai" (manzoori wali video upar apne card mein) */
function nextDayLine(d) {
  const n = d.today.next;
  if (!n?.video_day || (n.video && n.video.id === d.review?.id)) return '';
  const v = n.video;
  return `<div class="alert mid next-day">${ico('cal')}<div class="grow"><b>Tomorrow (${esc(fmtDate(n.date))}) is an upload day.</b> ${v ? `${esc(v.title || 'Video')} ${videoBadge(v)}` : esc(d.settings.schedule.day_before === false ? 'Robot kal subah video banayega.' : 'Robot us ki script ek din pehle (aaj subah ke run mein) banata hai.')}</div>${v ? `<button class="btn sm" data-act="open-video" data-id="${esc(v.id)}">Open</button>` : ''}</div>`;
}
function renderToday(d) {
  const t = d.today;
  const v = t.video;
  const sched = d.settings.schedule;
  // Ek waqt mein ek nayi video / Short: robot masroof ho to banane wale button band, wajah saath likhi
  const maker = makerBusy(true);
  // Aaj ki video shuru ho rahi hai: "Create now" se nayi video (us ka record abhi bana nahi), ya roz ka run jise koi rok
  // nahi (rok ho to woh run video nahi banata)
  const starting = Boolean(maker) && ((maker.job.action === 'make' && !maker.job.video_id) || (maker.job.action === 'daily' && !t.hold));
  // "Create today's video" ko API wohi jumla de kar mana karta hai jo upar likha hai — siwaye us ke jab aaj ka roz ka run
  // aap ne roka tha (tab yahi button us ka ilaaj hai)
  const held = Boolean(t.hold) && (Boolean(sched.paused) || !t.run?.stopped);
  // Aaj ki video = is page ka "stage": navy sar (naam, haalat, 6 qadam), neeche review, sab se neeche buttons
  const kicker = (hint = '') => `<div class="hero-kicker"><h3>Today's video</h3>${hint ? `<p>${hint}</p>` : ''}</div>`;
  let main;
  if (v) {
    const review = ['ready', 'approved', 'published'].includes(v.status);
    main = `<section class="card hero"><div class="hero-top">${kicker(v.status === 'review' ? 'Script tayyar hai — upar har line parh kar "Approve script" dabayein. Awaaz us ke baad banti hai.' : v.status === 'ready' ? 'Dekhein, title aur thumbnail chunein, phir Approve.' : v.status === 'failed' ? (v.stopped_at ? 'Aap ne rok di — "Retry" se wahin se dobara chalegi.' : waitsChars(v) ? 'Characters ka intezaar — neeche tafseel hai.' : 'Robot ruk gaya — neeche wajah hai.') : ['queued', 'running'].includes(v.status) ? 'Robot bana raha hai. Yeh page khud update hota hai.' : 'Approved.')}
        ${videoHead(v, d)}<div class="hero-steps">${stepper(v)}</div></div>
      ${review ? `<div class="card-body">${reviewPanel(v, d)}</div>` : ''}
      <div class="card-foot">${videoActions(v, d)}</div></section>`;
    if (showsGuide(v, d)) main += guideCard(v, d); // YouTube Studio ke qadam (Approve ke baad, manual upload mein)
    main += socialCard(v, d); // Facebook / Instagram / TikTok (video.js)
    if (v.status === 'published' && v.youtube?.mode === 'api') main += `<div class="alert ok">${ico('check')}<div>YouTube par upload ho gayi. Video <b>${fmtDateTime(v.youtube.publish_at)}</b> par public hogi.${v.youtube.url ? ` <a href="${esc(v.youtube.url)}" target="_blank" rel="noopener">Open on YouTube</a>` : ''}</div></div>`;
  } else if (t.video_day) {
    const why = starting ? 'GitHub par shuru hone mein 1–3 minute lagte hain. Upar wali patti mein progress dikhega.'
      : maker ? esc(maker.text)
        : sched.paused ? 'Schedule "Paused" hai, is liye robot aaj khud nahi banayega. Resume karein, ya topic chun kar "Create now" dabayein.'
          : held ? 'Roz ki video abhi ruki hui hai — wajah upar likhi hai.'
            : t.hold ? 'Abhi banani ho to neeche dabayein.' : 'Robot roz subah 6 baje khud banata hai. Abhi banani ho to neeche dabayein.';
    main = `<section class="card hero solo"><div class="hero-top">${kicker()}<div class="empty"><div class="glyph">${ico('film', 'lg')}</div><h3>${starting ? 'Robot is starting today\'s video' : 'No video yet today'}</h3><p>${why}</p>
      <div class="row"><button class="btn gold lg" data-act="run-daily" ${maker || held ? 'disabled' : ''}>${ico('bolt')}Create today's video</button><a class="btn lg" href="#ideas">Choose a topic</a></div></div></div></section>`;
  } else {
    const nx = d.plan.find((p) => p.video_day && p.date > t.date);
    main = `<section class="card hero solo"><div class="hero-top">${kicker()}<div class="empty"><div class="glyph">${ico('cal', 'lg')}</div><h3>No video scheduled today</h3><p>${nx ? `Agli video: ${fmtDate(nx.date)}, ${ampm(nx.time)}.` : ''} Aaj sirf Shorts ka din hai. ${maker ? esc(maker.text) : 'Phir bhi banani ho to:'}</p>
      <div class="row"><button class="btn lg" data-act="new-video" ${maker ? 'disabled' : ''}>${ico('plus')}Create a video now</button></div></div></div></section>`;
  }
  // Shorts jo upload honi hain. Akeli Short (standalone) kisi video ka tukra nahi: us ke neeche "from" nahi, aur woh
  // kabhi bhi dali ja sakti hai; "Open" us ka apna page kholta hai (title / description badalna, YouTube link).
  const pend = d.shorts_pending || [];
  const left = shortsLeft(d);
  const when = pend.every((s) => s.standalone) ? 'Schedule ke ilawa — kabhi bhi upload karein.' : `Post at ${(sched.short_times || []).map(ampm).join(' and ')} (Pakistan time)`;
  const shortsBox = pend.length ? `<section class="card"><div class="card-head"><div><h3>Shorts to upload</h3><div class="desc">${when}</div></div>${badge('warn', `${left.total} waiting`)}</div>
    <div class="card-body">${left.note ? `<div class="hint shorts-more">${left.note}</div>` : ''}<div class="shorts">${left.shown.map((s) => `<div class="short"><div class="player portrait">${s.url ? `<video src="${esc(s.url)}" controls preload="metadata" playsinline></video>` : `<div>${ico('film')}<span>No file</span></div>`}</div><div class="t">${esc(s.title)}</div><div class="muted small trunc">${s.standalone ? 'Kabhi bhi upload karein' : esc(s.from || '')}</div>
      <div class="btns">${s.url ? `<a class="btn sm" href="${esc(dl(s.url))}" download>${ico('download', 'sm')}MP4</a>` : ''}<button class="btn sm" data-act="copy" data-text="${esc(`${s.title}\n\n${s.description}`)}">${ico('copy', 'sm')}Text</button>${s.standalone ? `<button class="btn sm" data-act="open-video" data-id="${esc(s.video_id)}">Open</button>` : ''}<button class="btn sm" data-act="short-done" data-id="${esc(s.video_id)}" data-i="${s.index}">${ico('check', 'sm')}Mark done</button></div></div>`).join('')}</div></div></section>` : '';
  // Yahan se abhi "Mark done" hui Short list se hat jati hai: ghalti se dabi ho to isi line se wapas (page badalne tak)
  const dn = state.doneNow;
  const doneLine = dn ? `<div class="alert ok mid hold">${ico('check')}<div class="grow"><b>Marked done:</b> ${esc(dn.title)}</div><button type="button" class="btn sm" data-act="undo-done" data-id="${esc(dn.video_id)}" data-kind="short" data-i="${dn.index}">${ico('undo', 'sm')}Undo</button></div>` : '';
  const mode = d.settings.mode === 'auto' ? 'Full auto' : 'You approve';
  // Tarteeb: video ho to wohi sab se upar; video na ho aur setup adhoora ho to pehle setup
  const setup = setupCard(d);
  return `<div class="page-head"><div><h1>Today</h1><div class="sub">${esc(fmtDate(t.date))}</div></div>
      <div class="chips"><span class="chip">${ico(t.video_day || v ? 'film' : 'cal', 'sm')}${t.video_day || v ? `Video day, publishes ${ampm(sched.video_time)}` : 'Shorts only'}</span><span class="chip">${ico(d.settings.mode === 'auto' ? 'bolt' : 'eye', 'sm')}${mode}</span><span class="chip">${ico(d.settings.youtube.mode === 'api' ? 'yt' : 'upload', 'sm')}${d.settings.youtube.mode === 'api' ? 'YouTube API upload' : 'Manual upload'}</span></div></div>
    <div class="stack">${holdAlert(d)}${scriptReviewCard(d)}${v ? '' : setup}${main}${socialToday(d)}${nextDayLine(d)}${waitingCard(d)}${doneLine}${shortsBox}${tiles(d)}${v ? setup : ''}</div>`;
}

/* -------------------------------------------------------------- Ideas */
const kindBadge = (k) => (k === 'trend' ? badge('info', 'Trending') : k === 'heavy' ? badge('warn', 'Sensitive topic') : badge('', 'Evergreen'));
function renderIdeas(d) {
  const pack = d.ideas;
  const finding = jobActive('topics');
  // Ek waqt mein ek nayi video / Short (API doosri ko 409 deta hai): robot masroof ho to "Create now" aur "Create Short"
  // band, wajah page ke upar ek line mein. "Add to queue" hamesha chalta hai. Aaj ki video par koi kaam chal raha ho
  // (masalan Replace clip) to sirf "Create now" band: nayi lambi video us ki jagah leti hai, akeli Short nahi.
  const maker = makerBusy(true);
  const makeOff = maker ? `disabled title="${esc(maker.text)}"` : '';
  const shortBusy = makerBusy();
  const shortOff = shortBusy ? `disabled title="${esc(shortBusy.text)}"` : '';
  // Is idea par bani hui (ya ban rahi) Short: nishan idea ke saath. Fail hui Short nishan nahi banti.
  const shortMark = (ideaId) => {
    const s = d.videos.find((v) => isShort(v) && !v.replaced && v.idea_id === ideaId && v.status !== 'failed');
    return !s ? '' : ['queued', 'running'].includes(s.status) ? badge('info', 'Making Short', true) : badge('ok', 'Short made');
  };
  // Score ka gol paimana: --p = score (0–100)
  const list = (pack?.ideas || []).map((i) => `<div class="idea">
      <div class="score" style="--p:${Math.max(0, Math.min(100, Number(i.score) || 0))}" title="Robot ka andaza: yeh topic kitna chalega (100 mein se)"><b>${i.score}</b><span>score</span></div>
      <div class="grow"><div class="row idea-tags">${kindBadge(i.kind)}<span class="tag">${esc(catOf(i.category).label)}</span>${shortMark(i.id)}</div>
        <div class="t">${esc(i.title_roman)}</div>${i.title_en && i.title_en !== i.title_roman ? `<div class="en">${esc(i.title_en)}</div>` : ''}
        ${i.angle ? `<div class="angle">${esc(i.angle)}</div>` : ''}${i.why_now ? `<div class="why">${esc(i.why_now)}</div>` : ''}${i.hook ? `<div class="hook">“${esc(i.hook)}”</div>` : ''}</div>
      <div class="acts"><button class="btn primary sm" data-act="make-idea" data-idea="${esc(i.id)}" data-label="${esc(i.title_roman)}" ${makeOff}>${ico('bolt', 'sm')}Create now</button><button class="btn sm" data-act="short-idea" data-idea="${esc(i.id)}" data-label="${esc(i.title_roman)}" ${shortOff}>${ico('film', 'sm')}Create Short</button><button class="btn sm" data-act="queue-idea" data-idea="${esc(i.id)}">${ico('plus', 'sm')}Add to queue</button></div>
    </div>`).join('');
  const queue = d.queue.length ? `<section class="card"><div class="card-head"><div><h3>Up next</h3><div class="desc">Robot agle video-din par yeh topics pehle banata hai, isi tarteeb mein.</div></div>${badge('', `${d.queue.length} queued`)}</div>
    <div class="card-body flush">${d.queue.map((q, n) => {
      const day = d.plan.find((p) => p.queued === q.title);
      return `<div class="qitem"><span class="n">${n + 1}</span><div class="grow"><div class="strong trunc">${esc(q.title)}</div><div class="muted small">${day ? `Planned for ${fmtDate(day.date)}, ${ampm(day.time)}` : 'Agle khaali video-din par'}</div></div><button class="icon-btn" data-act="queue-remove" data-id="${esc(q.id)}" aria-label="Remove from queue" title="Remove">${ico('trash', 'sm')}</button></div>`;
    }).join('')}</div></section>` : '';
  // America mein is waqt chalti hui animal Shorts (worker/lib/trending.js): un ke janwar par hamari apni Short. Doosre
  // channel ka title yahan nahi dikhate, sirf ginti aur link.
  const tr = d.trending;
  const autoOn = d.settings.auto_short?.on === true;
  const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n || 0));
  const trends = (tr?.ideas || []).map((i) => `<div class="idea">
      <div class="score" style="--p:${Math.max(0, Math.min(100, Number(i.score) || 0))}" title="America mein yeh janwar abhi kitni tezi se dekha ja raha hai (100 mein se)"><b>${esc(i.score)}</b><span>score</span></div>
      <div class="grow"><div class="row idea-tags">${kindBadge('trend')}<span class="tag">${esc(catOf(i.category).label)}</span>${shortMark(i.id)}</div>
        <div class="t">${esc(i.title_en)}</div>${i.angle ? `<div class="angle">${esc(i.angle)}</div>` : ''}
        ${i.trend ? `<div class="why">America mein is janwar ki Short: ${big(i.trend.views)} views, ${esc(i.trend.days)} din mein. ${/^https:\/\/www\.youtube\.com\/shorts\/[\w-]+$/.test(i.trend.url || '') ? `<a href="${esc(i.trend.url)}" target="_blank" rel="noopener noreferrer">Dekhein</a>` : ''}</div>` : ''}</div>
      <div class="acts"><button class="btn primary sm" data-act="short-idea" data-idea="${esc(i.id)}" data-label="${esc(i.title_en)}" ${shortOff}>${ico('film', 'sm')}Create Short</button></div>
    </div>`).join('');
  const trendCard = `<section class="card" id="trendCard"><div class="card-head"><div><h3>Trending in the USA</h3><div class="desc">Robot roz dekhta hai ke America mein kaun si animal Shorts chal rahi hain, aur usi janwar par hamari apni Short sochta hai.${tr?.at ? ` Taza: ${esc(fmtDate(tr.date))}.` : ''}</div></div></div>
        <div class="card-body auto-short"><div><b>Robot makes 1 Short a day</b><div class="hint">${autoOn ? 'Chalu: roz subah 6 baje sab se upar wale topic par Short ban jati hai. Upload aap ke Publish dabane par hi hota hai.' : `Band: Short sirf aap ke "Create Short" dabane par banti hai. On karein to roz ek Short, awaaz ke ~${fmtN(voiceCost('short').chars)} characters.`}</div></div>
          <div class="seg" role="group" aria-label="Robot makes 1 Short a day">${[['1', 'On'], ['0', 'Off']].map(([v, l]) => `<button type="button" data-act="auto-short" data-v="${v}" class="${autoOn === (v === '1') ? 'on' : ''}" aria-pressed="${autoOn === (v === '1')}">${l}</button>`).join('')}</div></div>
        ${trends ? `<div class="card-body flush">${trends}</div>` : `<div class="empty"><div class="glyph">${ico('bulb', 'lg')}</div><h3>Nothing yet</h3><p>${tr?.note ? `Pichhli dafa: ${esc(tr.note)}. ` : ''}"Find new ideas" dabayein, ya kal subah 6 baje khud aa jayega.</p></div>`}</section>`;
  return `<div class="page-head"><div><h1>Ideas</h1><div class="sub">${pack ? `Found ${esc(fmtDate(pack.date))} · suggested category: ${esc(catOf(pack.suggested).label)}` : 'No ideas yet'}</div></div>
      <button class="btn" data-act="run-topics" ${finding ? 'disabled' : ''}>${finding ? '<span class="spinner sm"></span>Finding ideas…' : `${ico('spark')}Find new ideas`}</button></div>
    <div class="stack">
      ${maker ? `<div class="alert info maker-note">${ico('info')}<div>${esc(maker.text)}</div></div>` : ''}
      <section class="card"><div class="card-head"><div><h3>Your own topic</h3><div class="desc">Robot is topic par research karega, script likhega aur poori video banayega (${d.settings.video.length_min} min).</div></div></div>
        <div class="card-body"><div class="composer-row"><input id="customTopic" type="text" maxlength="200" aria-label="Your own topic" placeholder="e.g. 5 kitchen hacks that save time" data-draft="topic" value="${esc(draftOf('topic'))}"><button class="btn primary" data-act="make-topic" data-src="customTopic" ${makeOff}>${ico('bolt')}Create now</button><button class="btn" data-act="short-topic" data-src="customTopic" ${shortOff}>${ico('film')}Create Short</button><button class="btn" data-act="queue-topic" data-src="customTopic">${ico('plus')}Add to queue</button><button class="btn" data-act="own-open">${ico('edit')}Paste your script</button></div>
          <div class="hint mt-12">Paste your script: apni likhi hui script se Short ya long video (robot alfaz nahi badalta). Create Short: 35–50 second ki vertical video, schedule ke ilawa — awaaz ke taqreeban ${fmtN(voiceCost('short').chars)} characters.${costShort(voiceCost('short')) ? ` <b>Abhi sirf ${esc(leftSay())} — yeh kam hain.</b>` : ''}</div></div></section>
      ${trendCard}
      ${queue}
      <section class="card"><div class="card-head"><div><h3>Suggested topics</h3><div class="desc">Lambi video ke ideas: chuni hui categories mein se, pichhli videos dohraye baghair.</div></div></div>
        ${list ? `<div class="card-body flush">${list}</div>` : `<div class="empty"><div class="glyph">${ico('bulb', 'lg')}</div><h3>No ideas yet</h3><p>"Find new ideas" dabayein — robot 1–2 minute mein 5 ideas dega.</p></div>`}</section>
    </div>`;
}

/* ----------------------------------------------------------- Calendar */
function renderCalendar(d) {
  const sched = d.settings.schedule;
  // Script ek din pehle banti hai (upload se pehle wale din subah ka run); schedule.day_before: false = usi din
  const scriptDay = (p) => (sched.day_before === false ? '' : `<div class="muted small script-day">${ico('edit', 'sm')}Script ${esc(fmtDate(new Date(new Date(`${p.date}T12:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10)))}</div>`);
  const days = d.plan.map((p) => {
    const v = d.videos.find((x) => x.id === p.video_id);
    const dt = new Date(`${p.date}T12:00:00Z`);
    const video = p.video_day || v
      ? v
        ? `<div class="slot" data-act="open-video" data-id="${esc(v.id)}" title="Open details"><div class="when">Video · ${ampm(p.time)}</div><div class="what">${esc(v.title || 'Finding a topic…')}</div>${videoBadge(v)}${scriptDay(p)}</div>`
        : p.paused // schedule ruka hua hai: is din robot khud video nahi banayega (queue ka topic bhi kisi din par nahi)
          ? `<div class="slot plan"><div class="when">Video · ${ampm(p.time)}</div><div class="what">Robot is din khud video nahi banayega</div><div class="row slot-row">${badge('warn', 'Paused')}<button type="button" class="link-btn small" data-act="pause-daily" data-v="0">Resume</button></div></div>`
          : `<div class="slot plan"><div class="when">Video · ${ampm(p.time)}</div><div class="what">${p.queued ? esc(p.queued) : 'Robot picks the topic'}</div>${p.queued ? badge('', 'From queue') : ''}${scriptDay(p)}</div>`
      : '';
    return `<div class="day ${p.date === d.today.date ? 'today' : ''} ${p.video_day || v ? '' : 'off'}"><div class="dn"><span class="w">${dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span><span class="n">${dt.getUTCDate()}</span></div>
      <div class="slots">${video}<div class="slot mini"><div class="when">Shorts</div><div class="what">${(p.short_times || []).map(ampm).join(' · ')}</div></div></div></div>`;
  }).join('');
  return `<div class="page-head"><div><h1>Calendar</h1><div class="sub">${sched.videos_per_week} ${sched.videos_per_week === 1 ? 'video' : 'videos'} a week (${sched.days.map((x) => x[0].toUpperCase() + x.slice(1)).join(', ')}) · ${sched.shorts_per_day} Shorts a day · Pakistan time</div></div>
      <div class="row"><a class="btn" href="#ideas">${ico('plus')}Queue a topic</a><a class="btn ghost" href="#settings/schedule">${ico('gear')}Edit schedule</a></div></div>
    ${sched.paused ? `<div class="stack">${holdAlert(d)}<div class="week">${days}</div></div>` : `<div class="week">${days}</div>`}`;
}

/* ------------------------------------------------------------ Library */
const LIB_FILTERS = [['all', 'All'], ['script', 'Script to approve'], ['review', 'Needs review'], ['upload', 'Ready to upload'], ['published', 'Published'], ['failed', 'Failed']];
function libRows(d) {
  const q = state.lib.q.trim().toLowerCase();
  const f = state.lib.f;
  // Filter wohi haalat dekhta hai jo badge par likhi hai (videoState): tayyar akeli Short "Ready to upload" mein aati hai
  const want = { script: 'review', review: 'ready', upload: 'approved', published: 'published', failed: 'failed' }[f];
  const vids = d.videos.filter((v) => !v.replaced)
    .filter((v) => f === 'all' || videoState(v).key === want)
    .filter((v) => !q || `${v.title} ${catOf(v.category).label}${isShort(v) ? ' short' : ''}`.toLowerCase().includes(q));
  if (!vids.length) return `<tr class="none"><td colspan="7"><div class="empty sm"><div class="glyph">${ico('search', 'lg')}</div><h3>No videos match</h3><p>Search ya filter badal kar dekhein.</p></div></td></tr>`;
  // c-…: phone par har row ek chhota card banti hai (style.css, "Tables phone par")
  return vids.map((v) => `<tr class="click" data-act="open-video" data-id="${esc(v.id)}">
      <td class="c-1 c-full"><div class="vcell"><div class="pic">${v.thumb ? `<img src="${esc(v.thumb)}" alt="" loading="lazy">` : ico('image')}</div><div class="grow"><div class="t">${esc(v.title || 'Finding a topic…')}</div><div class="muted small">${shortTag(v)}${esc(catOf(v.category).label)}</div></div></div></td>
      <td>${videoBadge(v)}</td><td class="nowrap c-end c-meta">${esc(fmtDate(v.date))}</td>
      <td class="num hide-sm">${v.duration ? fmtDur(v.duration) : '—'}</td><td class="num hide-sm">${v.analytics ? fmtN(v.analytics.views) : '—'}</td><td class="num hide-sm">${v.analytics?.avd ? fmtDur(v.analytics.avd) : '—'}</td>
      <td class="hide-sm c-chev">${ico('chev', 'sm')}</td></tr>`).join('');
}
function renderLibrary(d) {
  const vids = d.videos.filter((v) => !v.replaced);
  const head = (right = '') => `<div class="page-head"><div><h1>Library</h1><div class="sub">${vids.length} ${vids.length === 1 ? 'video' : 'videos'} · ${fmtN(vids.reduce((s, v) => s + (v.analytics?.views || 0), 0))} views</div></div>${right}</div>`;
  if (!vids.length) return `${head()}<section class="card"><div class="empty"><div class="glyph">${ico('lib', 'lg')}</div><h3>No videos yet</h3><p>Pehli video banate hi yahan aa jayegi.</p><div class="row"><button class="btn primary" data-act="new-video">${ico('plus')}New video</button></div></div></section>`;
  const upd = jobActive('analytics');
  return `${head(`<button class="btn" data-act="run-analytics" ${upd ? 'disabled' : ''}>${upd ? '<span class="spinner sm"></span>Updating…' : `${ico('redo')}Update stats`}</button>`)}
    <section class="card"><div class="toolbar"><div class="search">${ico('search')}<input id="libSearch" type="search" placeholder="Search videos" value="${esc(state.lib.q)}" aria-label="Search videos"></div><div class="seg">${LIB_FILTERS.map(([k, l]) => `<button data-act="lib-filter" data-f="${k}" class="${state.lib.f === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="table-wrap"><table class="table fold"><thead><tr><th>Video</th><th>Status</th><th>Date</th><th class="num hide-sm">Length</th><th class="num hide-sm">Views</th><th class="num hide-sm">Avg view</th><th class="hide-sm"></th></tr></thead><tbody id="libBody">${libRows(d)}</tbody></table></div></section>`;
}

/* ----------------------------------------------------------- Activity */
/** Audit log (2026-12-18): kis ne kab kya kiya — login, button, settings. API: /api/state.audit (naya 60) */
function auditCard(d) {
  const list = Array.isArray(d.audit) ? d.audit : [];
  const rows = list.map((a) => `<tr><td class="nowrap c-meta">${esc(ago(a.at))}</td><td class="nowrap c-1"><span class="strong">${esc(a.user || '—')}</span></td><td class="wrap c-full">${esc(a.action)}${a.detail ? ` <span class="muted small">· ${esc(a.detail)}</span>` : ''}</td></tr>`).join('');
  return `<section class="card"><div class="card-head"><div><h3>Audit log</h3><div class="desc">Who did what in the dashboard — newest first${d.me ? ` · You are signed in as <b>${esc(d.me)}</b>` : ''}</div></div></div>
    ${rows ? `<div class="table-wrap"><table class="table fold"><thead><tr><th>When</th><th>User</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="card-body tight"><div class="muted small">Nothing recorded yet.</div></div>'}</section>`;
}
function renderActivity(d) {
  const act = activeJobs();
  const nextRun = d.today.hour < 6 ? 'today at 6:00 AM' : 'tomorrow at 6:00 AM';
  const top = act.length
    ? `<div class="alert info"><span class="spinner sm"></span><div><b>Robot is working</b> — ${act.map((j) => esc(jobLabel(j))).join(', ')}. Yeh page khud update hota hai; aap doosra kaam kar sakte hain.</div></div>`
    : `<div class="alert">${ico('info')}<div><b>Robot is idle.</b> Next automatic run: ${nextRun} (Pakistan time).${d.settings.schedule.paused ? ' Schedule "Paused" hai: us run mein video nahi banegi, baqi kaam hoga.' : ''}</div></div>`;
  const rows = d.jobs.map((j) => {
    const [kind, label, live] = jobState(j);
    const v = jobVideo(j);
    const start = j.started_at || j.queued_at;
    const dur = j.status === 'running' ? `<span data-since="${esc(j.started_at || j.queued_at)}"></span>` : j.finished_at && j.started_at ? span(new Date(j.finished_at) - new Date(j.started_at)) : '—';
    const step = j.status === 'running' && v && STEPS.find((s) => s.id === v.step);
    // Doosri line: nakami ki wajah · robot ka apna note (Stopping…, "Aaj ki video nahi bani. …") jaisa aaya waisa · chalta qadam
    const detail = j.status === 'failed' ? j.error
      : j.status === 'lost' ? 'Robot ne jawab nahi diya (GitHub par run shuru nahi hua ya atak gaya).'
        : jobStopping(j) && j.note ? j.note
          : step ? `Step ${STEPS.indexOf(step) + 1} of 6 — ${step.label}${v.note ? ` · ${v.note}` : ''}`
            : j.status === 'queued' ? 'Robot ke shuru hone ka intezaar (1–3 minute)' : j.note || '';
    const what = jobDetail(j) || v?.title || '';
    const none = !what && !detail;
    const stop = jobStopping(j) ? '' : stopBtn(j); // "Stopping…" is row ke Status mein pehle se likha hai
    const links = `${v ? `<button class="link-btn small" data-act="open-video" data-id="${esc(v.id)}">${isShort(v) ? 'Short' : 'Video'}</button>` : ''}${v && j.run_url ? ' · ' : ''}${j.run_url ? `<a class="small" href="${esc(j.run_url)}" target="_blank" rel="noopener">Log</a>` : ''}`;
    return `<tr><td class="nowrap c-1 c-grow"><span class="strong">${esc(jobLabel(j))}</span></td>
      <td class="wrap c-full${none ? ' c-brk' : ''}">${what ? `<div>${shortTag(v)}${esc(what)}</div>` : ''}${detail ? `<div class="small ${j.status === 'failed' && !j.stopped ? 'err' : 'muted'}">${esc(detail)}</div>` : ''}${none ? '<span class="muted">—</span>' : ''}</td>
      <td class="c-2">${badge(kind, label, live)}</td><td class="nowrap c-meta">${esc(ago(start))}</td><td class="num c-meta" data-th="Time">${dur}</td>
      <td class="nowrap hide-sm muted">${j.by === 'schedule' ? 'Schedule' : j.by === 'manual' ? 'GitHub' : j.user ? esc(j.user) : 'Dashboard'}</td>
      <td class="nowrap c-end${links || stop ? '' : ' c-none'}"><span class="row nowrap end">${links ? `<span>${links}</span>` : ''}${stop}</span></td></tr>`;
  }).join('');
  return `<div class="page-head"><div><h1>Activity</h1><div class="sub">Robot ne kya kiya aur abhi kya kar raha hai — naya sab se upar.</div></div>${d.system.repo ? `<a class="btn ghost" href="https://github.com/${esc(d.system.repo)}/actions" target="_blank" rel="noopener">GitHub Actions ${ico('ext', 'sm')}</a>` : ''}</div>
    <div class="stack">${top}
      <section class="card">${rows ? `<div class="table-wrap"><table class="table fold"><thead><tr><th>Task</th><th>Details</th><th>Status</th><th>Started</th><th class="num">Time</th><th class="hide-sm">Started by</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty"><div class="glyph">${ico('activity', 'lg')}</div><h3>No activity yet</h3><p>Jab robot koi kaam karega (video, ideas, test) to yahan dikhega.</p></div>`}</section>
      ${auditCard(d)}</div>`;
}

/* ------------------------------------------------------------ Storage */
/** Files kitni jagah le rahi hain (GitHub storage: koi hadd nahi, limit 0; purana Vercel Blob: 1 GB) aur purani files hatana. Hisaab page khulne par aata hai (state.storage). */
function renderStorage() {
  const s = state.storage;
  const head = (right = '') => `<div class="page-head"><div><h1>Storage</h1><div class="sub">Dashboard ki files kitni jagah le rahi hain — purani files yahan se hatayein.</div></div>${right}</div>`;
  if (!s) {
    return state.storageErr
      ? `${head()}<div class="alert bad">${ico('alert')}<div><b>Storage ka hisaab nahi aaya.</b> ${esc(state.storageErr)} <button class="link-btn" data-act="storage-refresh">Try again</button></div></div>`
      : `${head()}<div class="stack"><div class="skeleton sk-strip"></div><div class="skeleton sk-hero"></div></div>`;
  }
  const open = !s.limit; // GitHub storage: koi hadd nahi
  const pct = open ? 0 : Math.min(100, Math.round((s.used / s.limit) * 100));
  const level = pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : '';
  const free = Math.max(0, s.limit - s.used);
  const vidBytes = s.videos.reduce((a, v) => a + v.size, 0);
  const whole = s.videos.filter((v) => v.parts.video); // jin ki poori video file abhi maujood hai
  const avg = whole.length ? whole.reduce((a, v) => a + v.size, 0) / whole.length : 0;
  const tiles = `<div class="tiles">
    ${open
      ? `<div class="tile"><div class="label">${ico('disk')}Used</div><div class="value">${fmtSize(s.used)}</div><div class="foot">${fmtN(s.files)} files</div></div>
    <div class="tile"><div class="label">${ico('check')}Free</div><div class="value">No limit</div><div class="foot">Files GitHub par hain — muft</div></div>`
      : `<div class="tile"><div class="label">${ico('disk')}Used</div><div class="value">${fmtSize(s.used)}<small> of ${fmtSize(s.limit)}</small></div><div class="meter ${level}" title="${pct}% used"><i style="width:${Math.max(pct, s.used ? 1 : 0)}%"></i></div><div class="foot">${pct}% used · ${fmtN(s.files)} files</div></div>
    <div class="tile"><div class="label">${ico('check')}Free</div><div class="value">${fmtSize(free)}</div><div class="foot">${avg ? `Room for about ${Math.floor(free / avg)} more ${Math.floor(free / avg) === 1 ? 'video' : 'videos'}` : 'Space left'}</div></div>`}
    <div class="tile"><div class="label">${ico('film')}Videos</div><div class="value">${fmtSize(vidBytes)}</div><div class="foot">${s.videos.length} ${s.videos.length === 1 ? 'video' : 'videos'} with files</div></div>
    <div class="tile"><div class="label">${ico('image')}Other files</div><div class="value">${fmtSize(Math.max(0, s.used - vidBytes))}</div><div class="foot">Logo, intro, outro, voice samples</div></div>
  </div>`;
  const note = level
    ? `<div class="alert ${level}">${ico('alert')}<div><b>${level === 'bad' ? 'Storage is almost full.' : 'Storage is filling up.'}</b> Jagah khatam ho gayi to nayi video save nahi hogi. Neeche se purani videos ki files hata dein.</div></div>`
    : `<div class="alert">${ico('info')}<div>Robot har video ki bari files (video, Shorts, awaaz) <b>${open ? '30' : '7'} din baad khud hata deta hai</b>.${s.kind === 'github' ? ' <b>Jo video abhi upload nahi hui (Needs review ya Ready to upload) us ki files rakhi jati hain</b>, chahe kitni purani ho.' : ''} ${open ? 'Pehle hatani hon to neeche se khud hata dein' : 'Jagah pehle chahiye ho to neeche se khud hata dein'} — YouTube par gayi video par koi asar nahi parta.</div></div>`;

  const vrows = s.videos.map((v) => {
    const working = ['queued', 'running'].includes(v.status);
    const st = !v.record ? badge('', 'Old video') : v.replaced ? badge('', 'Replaced') : videoBadge(v);
    const cell = (n) => (n ? fmtSize(n) : '<span class="muted">—</span>');
    return `<tr><td class="wrap c-1 c-full"><div class="strong">${esc(v.title || `Video ${v.id}`)}</div><div class="muted small">${shortTag(v)}${esc(fmtDate(v.date))} · ${v.files} files</div></td>
      <td>${st}</td><td class="num hide-sm">${cell(v.parts.video)}</td><td class="num hide-sm">${cell(v.parts.shorts)}</td><td class="num hide-sm">${cell(v.parts.voice)}</td><td class="num"><b>${fmtSize(v.size)}</b></td>
      <td class="num c-end"><button class="btn sm danger" data-act="storage-del-video" data-id="${esc(v.id)}" ${working ? 'disabled title="Robot abhi is video par kaam kar raha hai"' : ''}>${ico('trash', 'sm')}Delete files</button></td></tr>`;
  }).join('');
  const videos = `<section class="card"><div class="card-head"><div><h3>Videos</h3><div class="desc">Sab se bari upar. Files hatane se video ka naam, script aur stats Library mein rehte hain.</div></div></div>
    ${vrows ? `<div class="table-wrap"><table class="table fold"><thead><tr><th>Video</th><th>Status</th><th class="num hide-sm">Video file</th><th class="num hide-sm">Shorts</th><th class="num hide-sm">Voice</th><th class="num">Total</th><th></th></tr></thead><tbody>${vrows}</tbody></table></div>` : `<div class="empty"><div class="glyph">${ico('film', 'lg')}</div><h3>No video files</h3><p>Jab robot video banayega to us ki files yahan dikhengi.</p></div>`}</section>`;

  const grows = s.groups.map((g) => `<tr><td class="wrap c-grow"><div class="strong">${esc(g.label)}</div>${g.note ? `<div class="muted small">${esc(g.note)}</div>` : ''}</td><td class="num hide-sm">${g.files}</td><td class="num"><b>${fmtSize(g.size)}</b></td>
      <td class="num">${g.del ? `<button class="btn sm danger" data-act="storage-del-group" data-id="${esc(g.key)}">${ico('trash', 'sm')}Delete</button>` : '<span class="muted small nowrap">In use</span>'}</td></tr>`).join('');
  const others = grows ? `<section class="card"><div class="card-head"><div><h3>Other files</h3><div class="desc">Channel ki files. Jo istemal mein hain woh yahan se nahi hat saktin.</div></div></div>
    <div class="table-wrap"><table class="table fold"><thead><tr><th>Files</th><th class="num hide-sm">Count</th><th class="num">Size</th><th></th></tr></thead><tbody>${grows}</tbody></table></div></section>` : '';

  return `${head(`<button class="btn" data-act="storage-refresh">${ico('redo')}Refresh</button>`)}<div class="stack">${tiles}${note}${videos}${others}</div>`;
}

/* ------------------------------------------------------------ actions */
async function saveSettings(patch, msg = 'Saved') {
  const { settings } = await api('PUT', '/api/settings', patch);
  state.data.settings = settings;
  state.dirty = false;
  toast(msg);
  // Settings se /api/state ki doosri cheezein bhi badalti hain (hafte ka plan, ek video ka andaza, kis video ki awaaz
  // "wohi rahegi"): unhein bhi taza kar lo, warna agla confirm purana number dikhata
  await refresh(true);
  render();
}
async function runRobot(body, msg = 'Sent to robot') {
  const r = await api('POST', '/api/run', body);
  toast(r.local ? `${msg} (test mode)` : msg);
  await refresh(true);
  render();
}
const topicFrom = (btn) => ($(`#${btn.dataset.src}`)?.value || '').trim();
/**
 * Likha hua topic robot ko bhejo: chala jaye to Ideas page ki likhne ki jagah khaali, ghalti (409 / 400) par likha hua
 * waisa hi rahe. (New video dialog ki likhne ki jagah apni hai, us ka draft nahi hota.)
 */
async function sendTopic(body, btn) {
  const mine = btn.dataset.src === 'customTopic';
  const typed = state.draft.topic;
  if (mine) delete state.draft.topic;
  try {
    await runRobot(body, 'Sent to robot — 1–3 minute mein shuru hoga');
  } catch (e) {
    if (mine && typed != null) state.draft.topic = typed;
    throw e;
  }
}
/** Nayi lambi video ke confirm ki line (kharcha voiceCost se) */
const costNote = () => `Research → script → (aap ki manzoori) → voice → pictures → video → SEO. ~1–2 ghante. ${costLine(voiceCost('video'))}`;
/** "Create Short" ka confirm: Short kya hai, aaj ki video par asar nahi, aur awaaz ka kharcha */
// Andaz (lib/segments.js SHORT_STYLES): topic dekh kar khud chuna jata hai (qaide robot wale hi, /api/state se), malik badal
// sakta hai. Pichhla chunao ab yaad nahi rakha jata: "Lion Roars" par "Cute bachay" reh gaya tha (2026-12-30).
function guessStyle(topic, category = '') {
  const s = state.data?.segments || {};
  const hit = (s.style_rules || []).find(([, re]) => new RegExp(re, 'i').test(String(topic || '').trim()));
  return hit ? hit[0] : (s.style_groups || {})[category] || '';
}
async function askShort(topic, category = '') {
  const styles = state.data?.segments?.styles || [];
  const auto = guessStyle(topic, category);
  const pick = styles.length
    ? `<label class="lbl" for="shortStyle" style="display:block;margin:12px 0 4px">Short ka andaz</label><select id="shortStyle" class="inp" style="width:100%"><option value="">Auto (robot bari bari chunay)</option>${styles.map((s) => `<option value="${esc(s.id)}"${s.id === auto ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select><div class="sub" style="margin-top:4px">${auto ? 'Topic dekh kar khud chuna gaya hai, badalna ho to badal lein.' : 'Is topic par robot khud chunega.'} Title, pehli line, quiz aur clips isi ke hisab se banti hain.</div>`
    : '';
  const ok = await ask({ title: 'Create a Short on this topic?', body: `<b>${esc(topic)}</b><br>35–50 second ki vertical video, schedule ke ilawa. Aaj ki video par koi asar nahi parta; kuch minute lagte hain. ${costLine(voiceCost('short'))}${pick}`, ok: 'Create Short' });
  if (!ok) return null;
  return { style: $('#shortStyle')?.value || '' };
}

const CORE_ACTIONS = {
  logout: async () => {
    await api('POST', '/api/logout');
    location.reload();
  },
  'open-side': () => $('#side').classList.add('open'),
  'close-side': () => $('#side').classList.remove('open'),
  'toggle-pw': () => {
    const i = $('#pw');
    i.type = i.type === 'password' ? 'text' : 'password';
    $('#pwToggle').innerHTML = ico(i.type === 'password' ? 'eye' : 'eyeoff');
  },
  copy: (btn) => copyText(btn.dataset.text || '', btn),
  'dismiss-act': (btn) => {
    sessionStorage.setItem('dx-dismiss', btn.dataset.id);
    renderActbar();
  },
  'hide-setup': () => {
    localStorage.setItem('dx-setup-hidden', '1');
    render();
  },
  'own-open': () => {
    syncOwnDialog();
    $('#dlgOwn').showModal();
    setTimeout(() => ($('#ownTitle').value ? $('#ownText') : $('#ownTitle')).focus(), 50);
  },
  'new-video': () => {
    $('#newTopic').value = '';
    syncNewDialog();
    $('#dlgNew').showModal();
    setTimeout(() => $('#newTopic').focus(), 50);
  },
  // Roz ki video rokna / dobara chalana: Settings → Schedule ka switch, Today aur Calendar ka "Resume". Foran lagta hai.
  'pause-daily': async (btn) => {
    const paused = btn.dataset.v === '1';
    if (Boolean(state.data.settings.schedule.paused) === paused) return;
    const { settings } = await api('PUT', '/api/settings', { schedule: { paused } });
    state.data.settings = settings;
    toast(paused ? 'Daily video paused' : 'Daily video resumed');
    // Settings mein kuch aur likha ho (Save se pehle) to sirf yeh line badle, likha hua na mite
    const keep = state.view === 'settings' && state.dirty;
    await refresh(true); // today.hold aur plan[].paused /api/state se aate hain
    if (keep && $('#pauseRow') && typeof pauseRow === 'function') $('#pauseRow').outerHTML = pauseRow(state.data);
    else render();
  },
  'lib-filter': (btn) => {
    state.lib.f = btn.dataset.f;
    render();
  },
  'run-daily': async () => {
    if (!(await ask({ title: 'Create today\'s video?', body: `Queue mein topic ho to woh, warna robot khud chunega. ${costNote()}`, ok: 'Create video' }))) return;
    await runRobot({ action: 'daily' }, 'Sent to robot — 1–3 minute mein shuru hoga');
  },
  // Robot ki apni roz ki Short (worker/run.js autoShort): On karne se pehle kharcha dikhata hai
  'auto-short': async (btn) => {
    const on = btn.dataset.v === '1';
    if ((state.data.settings.auto_short?.on === true) === on) return;
    if (on && !(await ask({ title: 'Robot har roz 1 Short banaye?', body: `Roz subah 6 baje robot America mein chalte hue topic par khud Short banayega. Har Short: awaaz ke ~${fmtN(voiceCost('short').chars)} characters (${esc(leftSay())}) aur GitHub ke ~15 minute. Upload aap ke Publish dabane par hi hoga.`, ok: 'Turn on' }))) return;
    await saveSettings({ auto_short: { on } }, on ? 'On: robot roz 1 Short banayega' : 'Off');
  },
  'run-topics': () => runRobot({ action: 'topics' }, 'Finding ideas — 1–2 minute'),
  // Chalta ya qataar mein laga kaam rokna: upar wali patti, Activity ki row, aur video ke apne page se. Confirm batata
  // hai kya jata hai; robot ka jawab (note) jaisa aaya waisa dikhta hai.
  'stop-job': async (btn) => {
    const j = (state.data.jobs || []).find((x) => x.id === btn.dataset.id);
    if (!j) return;
    if (!(await ask({ title: 'Stop this task?', body: `<b>${esc(jobLabel(j))}${jobDetail(j) ? ` — ${esc(jobDetail(j))}` : ''}</b><br>${stopWarn(j)}`, ok: 'Stop', danger: true }))) return;
    const r = await api('POST', `/api/jobs/${j.id}/stop`);
    await refresh();
    toast(r.note || 'Stopped'); // refresh ke baad: is kaam ka "stopped" wala chhota toast is jumle ko na dhak de
  },
  'make-idea': async (btn) => {
    if (!(await ask({ title: 'Create this video now?', body: `<b>${esc(btn.dataset.label || '')}</b><br>${costNote()} Aaj ki (na upload hui) video replace hogi.`, ok: 'Create video' }))) return;
    await runRobot({ action: 'make', idea: btn.dataset.idea, label: btn.dataset.label || '' }, 'Sent to robot — 1–3 minute mein shuru hoga');
    location.hash = '#today';
  },
  // Malik ki apni script (2026-12-20): title + matn → /api/run { action: 'make', topic, own_text }
  'make-own': async (btn) => {
    const title = String($('#ownTitle')?.value || '').trim();
    const text = String($('#ownText')?.value || '').trim();
    if (!title) return toast('Pehle video ka title likhein', true);
    if (text.length < 800) return toast('Script bohat chhoti hai — kam se kam 800 harf', true);
    if (!(await ask({ title: 'Create a video from your script?', body: `<b>${esc(title)}</b><br>Robot aap ki script ko lines mein todega aur hawale jaanchega (5–10 minute), phir Today par aap ki manzoori ka intezar. Awaaz manzoori ke baad. Aaj ki (na upload hui) video replace hogi.`, ok: 'Create video' }))) return;
    btn.disabled = true;
    try {
      await runRobot({ action: 'make', topic: title, own_text: text }, 'Sent to robot — 1–3 minute mein shuru hoga');
    } finally {
      btn.disabled = false;
    }
    $('#dlgOwn').close();
    $('#ownTitle').value = '';
    $('#ownText').value = '';
    location.hash = '#today';
  },
  // Malik ki apni likhi hui Short (2026-12-29): pehle dikhao robot kya bolega (API own/preview, AI nahi), phir /api/run { action: 'short', own_text }
  'short-own': async (btn) => {
    const topic = String($('#ownTitle')?.value || '').trim();
    const text = String($('#ownText')?.value || '').trim();
    if (!text) return toast('Pehle script paste karein', true);
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/own/preview', { title: topic, own_text: text });
      if (r.why) return toast(r.why, true);
      const quiet = [r.notes && `<b>Clips ke liye hidayat:</b> ${esc(r.notes)}`, r.skipped.length && `<b>Chhor diya:</b> ${esc(r.skipped.join(' · '))}`].filter(Boolean);
      const ok = await ask({
        title: 'Create a Short from your script?',
        body: `<b>${esc(r.title)}</b><br>Robot bilkul yeh bolega (~${r.seconds} second):<ol class="own-lines">${r.lines.map((l) => `<li>${esc(l.text)}</li>`).join('')}</ol>${quiet.length ? `<div class="own-quiet"><b>Yeh nahi bolega.</b> ${quiet.join('<br>')}</div>` : ''}${costLine(voiceCost('short'))}`,
        ok: 'Create Short',
      });
      if (!ok) return;
      await runRobot({ action: 'short', topic, own_text: text }, 'Sent to robot — 1–3 minute mein shuru hoga');
      $('#dlgOwn').close();
      $('#ownTitle').value = '';
      $('#ownText').value = '';
    } finally {
      btn.disabled = false;
      if ($('#dlgOwn').open) syncOwnDialog();
    }
  },
  'make-topic': async (btn) => {
    const topic = topicFrom(btn);
    if (!topic && btn.dataset.src !== 'newTopic') return toast('Pehle topic likhein', true);
    if (!(await ask({ title: topic ? 'Create a video on this topic?' : 'Let the robot pick a topic?', body: `${topic ? `<b>${esc(topic)}</b><br>` : ''}${costNote()} Aaj ki (na upload hui) video replace hogi.`, ok: 'Create video' }))) return;
    $('#dlgNew').close();
    await sendTopic({ action: 'make', topic }, btn);
    location.hash = '#today';
  },
  // Akeli Short (schedule ke ilawa). Malik isi page par rehta hai: Today aaj ki lambi video ka page hai; Short ka
  // chalna upar wali patti aur Activity mein dikhta hai, aur banne par patti ka "Open Short" use kholta hai.
  'short-idea': async (btn) => {
    const idea = [...(state.data.trending?.ideas || []), ...(state.data.ideas?.ideas || [])].find((i) => i.id === btn.dataset.idea);
    const go = await askShort(btn.dataset.label || '', idea?.category || '');
    if (!go) return;
    await runRobot({ action: 'short', idea: btn.dataset.idea, style: go.style }, 'Sent to robot — 1–3 minute mein shuru hoga');
  },
  'short-topic': async (btn) => {
    const topic = topicFrom(btn);
    if (!topic) return toast('Pehle topic likhein', true);
    const go = await askShort(topic);
    if (!go) return;
    await sendTopic({ action: 'short', topic, style: go.style }, btn);
  },
  'queue-topic': async (btn) => {
    const topic = topicFrom(btn);
    if (!topic) return toast('Pehle topic likhein', true);
    await api('POST', '/api/queue', { topic });
    if ($(`#${btn.dataset.src}`)) $(`#${btn.dataset.src}`).value = '';
    if (btn.dataset.src === 'customTopic') delete state.draft.topic;
    $('#dlgNew').close();
    toast('Added to queue');
    await refresh(true);
    render();
  },
  'queue-idea': async (btn) => {
    await api('POST', '/api/queue', { idea_id: btn.dataset.idea });
    toast('Added to queue');
    await refresh(true);
    render();
  },
  'queue-remove': async (btn) => {
    await api('DELETE', `/api/queue/${btn.dataset.id}`);
    toast('Removed from queue');
    await refresh(true);
    render();
  },
  // ---- Script ki manzoori (Today ka card)
  'approve-script': async (btn) => {
    const id = btn.dataset.id;
    if (Object.keys(state.draft).some((k) => k.startsWith(`line|${id}|`))) return toast('Pehle khuli line "Save line" ya "Cancel" karein', true);
    const r = state.data.review?.id === id ? state.data.review : null;
    const cost = r?.chars ? { chars: r.chars, usd: r.usd, est: false, short: r.is_short } : voiceCost('video');
    if (!(await ask({ title: 'Approve this script?', body: `Ab awaaz banegi aur ${r?.is_short ? 'Short' : 'video'} taqreeban 1–2 ghante mein tayyar hogi. ${costLine(cost)}${clipCost(r?.is_short)}`, ok: 'Approve script' }))) return;
    await api('POST', `/api/videos/${id}/approve-script`, {});
    toast('Approved — robot awaaz bana raha hai');
    await refresh(true);
    render();
  },
  'line-edit': (btn) => {
    const l = (state.data.review?.lines || []).find((x) => x.id === btn.dataset.line);
    if (!l) return;
    state.draft[lineKey(btn.dataset.id, l.id, 'ur')] = l.text_ur;
    state.draft[lineKey(btn.dataset.id, l.id, 'ro')] = l.text_roman;
    render();
    $(`textarea[data-draft="${lineKey(btn.dataset.id, l.id, 'ur')}"]`)?.focus();
  },
  'line-cancel': (btn) => {
    dropDrafts((k) => k.startsWith(`line|${btn.dataset.id}|${btn.dataset.line}|`));
    render();
  },
  'line-save': async (btn) => {
    const { id, line } = btn.dataset;
    const ur = String(state.draft[lineKey(id, line, 'ur')] ?? '').trim();
    if (!ur) return toast('Line khaali nahi ho sakti', true);
    const r = await api('POST', `/api/videos/${id}/edit-line`, { line, text_ur: ur, text_roman: ur }); // English: ek hi jumla dono jagah
    dropDrafts((k) => k.startsWith(`line|${id}|${line}|`));
    if (r.review && state.data.review?.id === id) state.data.review = r.review;
    toast('Line saved');
    await refresh(true);
    render();
  },
  'rewrite-script': async (btn) => {
    const on = state.data.settings.review?.script_approval !== false;
    if (!(await ask({ title: 'Rewrite the script?', body: on ? 'Robot nayi script likhega (taqreeban 5–10 minute). Awaaz nahi banegi: nayi script bhi isi tarah aap ki manzoori ka intezar karegi. Is script ki edits nayi script mein nahi rahengi.' : `Robot nayi script likhega aur poori video banayega. ${costLine(voiceCost('video'))}`, ok: 'Rewrite script' }))) return;
    dropDrafts((k) => k.startsWith(`line|${btn.dataset.id}|`));
    await api('POST', `/api/videos/${btn.dataset.id}/retry`, { from: 'script' });
    toast('Sent to robot — nayi script 5–10 minute mein');
    await refresh(true);
    render();
  },
  'storage-refresh': () => loadStorage(),
  'social-refresh': async (btn) => {
    btn.disabled = true;
    await loadSocial(true);
    toast('Social updated');
  },
  'storage-del-video': async (btn) => {
    const v = (state.storage?.videos || []).find((x) => x.id === btn.dataset.id);
    if (!v) return;
    const old = !v.record || v.replaced;
    const warn = old
      ? 'Yeh purani video hai jo ab istemal mein nahi.'
      : v.status !== 'published'
        ? '<b>Yeh video abhi YouTube par nahi gayi.</b> Files hatane ke baad yeh na upload ho sakegi, na download.'
        : v.shorts_left
          ? `YouTube par video waisi hi rahegi, lekin <b>is ke ${v.shorts_left} Shorts abhi upload nahi hue</b> — files hatane ke baad woh upload nahi ho sakenge.`
          : 'YouTube par video waisi hi rahegi.';
    const body = `<b>${esc(v.title || `Video ${v.id}`)}</b><br>${fmtSize(v.size)} khaali hoga: video, Shorts, thumbnails aur awaaz ki files. ${warn}${v.record ? ' Naam, script aur stats Library mein rahenge.' : ''} Hati hui files wapas nahi aatin.`;
    if (!(await ask({ title: 'Delete this video\'s files?', body, ok: 'Delete files', danger: true }))) return;
    const r = await api('POST', '/api/storage/delete', { video: v.id });
    if (!r.queued) toast(`${fmtSize(r.bytes)} freed`);
    await Promise.all([loadStorage(), refresh(true)]);
  },
  'storage-del-group': async (btn) => {
    const g = (state.storage?.groups || []).find((x) => x.key === btn.dataset.id);
    if (!g) return;
    if (!(await ask({ title: `Delete ${g.label.toLowerCase()}?`, body: `${g.files} files, ${fmtSize(g.size)}. ${esc(g.note)} Hati hui files wapas nahi aatin.`, ok: 'Delete', danger: true }))) return;
    const r = await api('POST', '/api/storage/delete', { group: g.key });
    if (!r.queued) toast(`${fmtSize(r.bytes)} freed`);
    await loadStorage();
  },
};
const ACTIONS = { ...(typeof VIDEO_ACTIONS === 'object' ? VIDEO_ACTIONS : {}), ...(typeof SETTINGS_ACTIONS === 'object' ? SETTINGS_ACTIONS : {}), ...(typeof YT_ACTIONS === 'object' ? YT_ACTIONS : {}), ...CORE_ACTIONS };
/** Jo foran hote hain (server se baat nahi): in par loader nahi */
const INSTANT = new Set(['yt-metric', 'yt-filter', 'open-side', 'close-side', 'toggle-pw', 'copy', 'dismiss-act', 'hide-setup', 'new-video', 'lib-filter', 'drawer-tab', 'play', 'kit-fold', 'kit-go', 'guide-open', 'pick-clear', 'edit-open', 'edit-cancel', 'line-edit', 'line-cancel']);

const btnKey = (b) => ['act', 'id', 'i', 'idea', 'line', 'from', 'src', 'tab', 'field', 'where', 'v', 'step', 'name'].map((k) => b.dataset[k] || '').join('|');
/** Jo button abhi kaam kar rahe hain un par loader (page dobara banne par bhi rehta hai) */
function applyPending() {
  for (const b of $$('[data-act]')) b.classList.toggle('busy', state.pending.has(btnKey(b)));
}
/** Har button yahan se guzarta hai: dabte hi loader, ghalti par saaf laal message */
async function onAction(btn) {
  const act = btn.dataset.act;
  const fn = ACTIONS[act];
  if (!fn) return;
  const key = btnKey(btn);
  if (state.pending.has(key)) return; // do dafa click = ek dafa
  const slow = !INSTANT.has(act);
  if (slow) {
    state.pending.add(key);
    applyPending();
  }
  try {
    await fn(btn);
  } catch (e) {
    if (btn.dataset.id) state.busy.delete(btn.dataset.id);
    toast(e.message || 'Kuch ghalat ho gaya', true);
  } finally {
    if (slow) {
      state.pending.delete(key);
      applyPending();
    }
  }
}

/* --------------------------------------------------------------- data */
/** Robot ka kaam khatam/fail hua to foran batao (page par kahin bhi hon) */
function noteJobChanges(prev, next) {
  if (!prev) return;
  const was = new Map((prev.jobs || []).map((j) => [j.id, j.status]));
  for (const j of next.jobs || []) {
    const before = was.get(j.id);
    if (!['queued', 'running'].includes(before)) continue;
    const label = jobLabel(j);
    if (j.status === 'done' && j.held) toast(`${label} held: ${j.note || 'video nahi bani'}`); // run chala, video kisi rok ki wajah se nahi bani
    else if (j.status === 'done') toast(`${label} finished`);
    else if (j.status === 'failed' && j.stopped) toast(`${label} stopped`); // aap ne roka: nakami nahi
    else if (j.status === 'failed') toast(`${label} failed: ${j.error || 'Activity dekhein'}`, true);
    if (['done', 'failed'].includes(j.status) && j.action === 'check') state.sig = '';
  }
}
async function refresh(quiet = false) {
  try {
    const d = await api('GET', '/api/state', undefined, undefined, quiet);
    noteJobChanges(state.data, d);
    // GitHub wala lamba button ('quick', Netlify) abhi khatam hua: Social page ke views / posts bhi khud taza (Refresh ke baghair)
    const quickNow = (x) => (x?.jobs || []).some((j) => j.action === 'quick' && ['queued', 'running'].includes(j.status));
    const quickDone = quickNow(state.data) && !quickNow(d);
    state.data = d;
    if (quickDone && isSmView(state.view)) loadSocial();
    // YouTube ke pages: koi kaam khatam hua (upload, test, approve) to un ki list bhi taza
    const ytSig = (d.jobs || []).slice(0, 5).map((j) => `${j.id}:${j.status}`).join(',');
    if (typeof YT_VIEWS === 'object' && YT_VIEWS.has(state.view) && (ytSig !== state.ytSig || !quiet)) {
      state.ytSig = ytSig;
      loadYouTube();
    }
    state.skew = d.now ? new Date(d.now).getTime() - Date.now() : 0;
    if (state.drawer && $('#dlgVideo').open) {
      const fresh = await api('GET', `/api/videos/${state.drawer.id}`, undefined, undefined, true).catch(() => null);
      if (fresh?.video && state.drawer?.id === fresh.video.id) {
        state.drawer = fresh.video;
        state.guide = fresh.guide || null; // upload guide bhi taza (title / thumbnail chunne, tick ya "Mark done" ke baad badalti hai)
        state.ytd = fresh.ytd || null; // "YouTube details" bhi taza
      }
    }
    render(quiet);
  } catch (e) {
    if (!quiet) toast(e.message, true);
  }
  schedulePoll();
}
/*
 * Polling aur database ki hadd: Upstash Free = 500,000 commands MAHINA. Ek /api/state ≈ 13 commands (docs/notes/flow.md, worker/lib/db.js COST).
 * Robot kaam kar raha ho (kaam qataar mein / chal raha): har 5 second. Warna har 3 minute. 20 minute tak koi hilna /
 * click / button na ho to polling band (robot ke kaam ke dauran bhi) — mouse hilte, key dabte ya tab wapas aate hi taza (aur polling phir shuru).
 * Tab chhupa ho to bhi band. pollDelay ek line ka hai: tools/check-flow.js isi ko parakhta hai.
 */
const POLL_BUSY = 5e3, POLL_IDLE = 180e3, POLL_STOP_AFTER = 20 * 60e3;
const pollDelay = (busy, idleMs, hidden) => (hidden || idleMs >= POLL_STOP_AFTER ? 0 : busy ? POLL_BUSY : POLL_IDLE);
let lastInput = Date.now();
function schedulePoll() {
  clearTimeout(state.pollTimer);
  state.pollTimer = null;
  if (!state.data) return;
  const ms = pollDelay(running(), Date.now() - lastInput, document.hidden);
  if (ms) state.pollTimer = setTimeout(() => refresh(true), ms);
}
// koi bhi hilna / click / key: polling band ho chuki ho to foran taza, phir apne waqt par
for (const ev of ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'wheel']) {
  document.addEventListener(ev, () => {
    const was = Date.now() - lastInput;
    lastInput = Date.now();
    if (was >= POLL_STOP_AFTER && !state.pollTimer && state.data && !document.hidden && !$('#app').hidden) refresh(true);
  }, { passive: true });
}
async function loadVoices(refreshLib = false) {
  try {
    const { voices } = await api('GET', `/api/voices${refreshLib ? '?refresh=1' : ''}`, undefined, undefined, !refreshLib);
    state.voices = voices;
    state.voicesErr = '';
  } catch (e) {
    state.voicesErr = e.message;
  }
}
const needVoices = () => state.view === 'settings' && state.tab === 'voice' && !state.voices;
/** Storage ka hisaab (files ki list se banta hai): sirf Storage page khulne, Refresh aur delete ke baad — polling mein nahi */
async function loadStorage() {
  try {
    state.storage = await api('GET', '/api/storage');
    state.storageErr = '';
  } catch (e) {
    state.storage = null;
    state.storageErr = e.message;
  }
  if (state.view === 'storage') render();
}
/**
 * "Social" page (2026-12-20; malik: "dashboard bnao is mai stats arhy ho sary", "design ko aur behter bnao", "long short alg
 * alg"): platform ke rangon wale dabbe + views ka hissa (patti), har video ki long video aur Shorts alag, sab comments
 * (jawab + AI reply). Data /api/social/overview (page khulne / Refresh par, polling nahi).
 */
const SOC_LOOK = { facebook: { name: 'Facebook', cls: 'fb' }, instagram: { name: 'Instagram', cls: 'ig' }, tiktok: { name: 'TikTok', cls: 'tt' } };
const socMark = (p) => `<span class="soc-mark ${SOC_LOOK[p]?.cls || ''}" aria-hidden="true"></span>`;
function socSplit(parts, total) {
  if (!total) return '<div class="soc-split empty"></div>';
  return `<div class="soc-split" role="img" aria-label="views ka hissa">${parts.filter(([, n]) => n > 0).map(([p, n]) => `<span class="${SOC_LOOK[p].cls}" style="flex:${n}" title="${SOC_LOOK[p].name}: ${fmtN(n)}"></span>`).join('')}</div>`;
}
function renderSocial() {
  const s = state.social;
  const head = `<div class="page-head"><div><h1>Social</h1><div class="sub">Facebook, Instagram aur TikTok par aap ki videos — views aur comments</div></div><button class="btn" data-act="social-refresh">${ico('redo')}Refresh</button></div>`;
  if (!s) return `${head}<div class="stack"><section class="card"><div class="card-body">${state.socialErr ? `<div class="alert bad">${ico('alert')}<div>${esc(state.socialErr)}</div></div>` : '<div class="muted">Loading…</div>'}</div></section></div>`;
  const t = s.totals || {};
  const P = ['facebook', 'instagram', 'tiktok'];
  const hero = `<section class="soc-hero">
      <div class="soc-hero-main"><div class="lbl">Total social views</div><div class="num">${fmtN(t.total || 0)}</div><div class="sub">${(s.videos || []).length} video${(s.videos || []).length === 1 ? '' : 's'} · long ${fmtN(t.long || 0)} · Shorts ${fmtN(t.shorts || 0)}</div>${socSplit(P.map((p) => [p, t[p] || 0]), t.total || 0)}</div>
      <div class="soc-plats">${P.map((p) => `<div class="soc-plat ${SOC_LOOK[p].cls}">${socMark(p)}<div class="grow"><div class="lbl">${SOC_LOOK[p].name}</div><div class="num">${fmtN(t[p] || 0)}</div></div><div class="pct">${t.total ? Math.round(((t[p] || 0) / t.total) * 100) : 0}%</div></div>`).join('')}</div>
    </section>`;
  const cell = (n, on = true) => (on ? `<td class="c-meta num">${fmtN(n || 0)}</td>` : '<td class="c-meta num muted">—</td>');
  const videos = (s.videos || []).map((v) => `<tbody class="soc-vid">
      <tr class="top"><td class="c-full" colspan="5"><a href="#" data-act="open-video" data-id="${esc(v.id)}">${esc(v.title)}</a><span class="soc-total-pill">${fmtN(v.total)} views</span></td></tr>
      <tr><td class="c-grow"><span class="soc-kind long">Long video</span></td>${cell(v.long?.facebook)}${cell(0, false)}${cell(0, false)}<td class="c-end num"><b>${fmtN(v.long?.total || 0)}</b></td></tr>
      <tr><td class="c-grow"><span class="soc-kind short">Shorts${v.shorts?.count ? ` (${v.shorts.count})` : ''}</span></td>${cell(v.shorts?.facebook)}${cell(v.shorts?.instagram)}${cell(v.shorts?.tiktok)}<td class="c-end num"><b>${fmtN(v.shorts?.total || 0)}</b></td></tr>
    </tbody>`).join('');
  const open = (s.comments || []).filter((c) => !c.replied).length;
  return `${head}<div class="stack">
    ${hero}
    <section class="card"><div class="card-head"><div><h3>Videos</h3><div class="desc">Long video sirf Facebook par jati hai · Shorts teeno jagah · views din mein 3 dafa khud aate hain</div></div></div>
      <div class="card-body tight">${videos ? `<div class="soc-table-wrap"><table class="table soc-table"><thead><tr><th></th><th>${socMark('facebook')}Facebook</th><th>${socMark('instagram')}Instagram</th><th>${socMark('tiktok')}TikTok</th><th>Total</th></tr></thead>${videos}</table></div>` : '<div class="muted small">Abhi koi video social par nahi gayi.</div>'}</div></section>
    <section class="card"><div class="card-head"><div><h3>Comments</h3><div class="desc">Facebook aur Instagram · TikTok aur YouTube ke comments un ki apni app mein</div></div>${open ? badge('warn', `${open} ka jawab baqi`) : badge('ok', 'Sab ka jawab ho gaya')}</div>
      <div class="card-body">${socComments(s.comments)}</div></section>
  </div>`;
}
async function loadSocial(fresh = false) {
  try {
    state.social = fresh ? await api('POST', '/api/social/refresh') : await api('GET', '/api/social/overview');
    state.socialErr = '';
  } catch (e) {
    state.socialErr = e.message;
  }
  if (isSmView(state.view)) render();
}
function openSocial() {
  if (!isSmView(state.view)) return;
  if (!state.social) render();
  loadSocial();
}
function openStorage() {
  if (state.view !== 'storage') return;
  state.storage = null; // har dafa taza hisaab
  state.storageErr = '';
  render();
  loadStorage();
}

/* -------------------------------------------------------------- login */
function showLogin(err) {
  $('#boot').hidden = true;
  $('#app').hidden = true;
  $('#login').hidden = false;
  clearTimeout(state.pollTimer);
  const e = $('#loginErr');
  e.hidden = !err;
  e.innerHTML = err ? `${ico('alert')}<div>${esc(err)}</div>` : '';
  // naam is browser mein yaad (agli dafa khud bhara hota hai)
  let saved = '';
  try {
    saved = localStorage.getItem('dx-user') || '';
  } catch {}
  if (saved && !$('#uname').value) $('#uname').value = saved;
  setTimeout(() => ($('#uname').value ? $('#pw') : $('#uname'))?.focus(), 50);
}
async function start() {
  $('#btnMenu').innerHTML = ico('menu');
  $('#pwToggle').innerHTML = ico('eye');
  $$('[data-icon="x"]').forEach((b) => (b.innerHTML = ico('x')));
  state.status = await api('GET', '/api/status', undefined, undefined, true).catch(() => ({}));
  paintName(state.status.channel);
  if (state.status.password_needed && !state.status.logged_in) return showLogin();
  $('#boot').hidden = true;
  $('#login').hidden = true;
  $('#app').hidden = false;
  if (!state.data) $('#content').innerHTML = skeleton();
  await refresh();
  if (needVoices()) loadVoices().then(() => render());
  openStorage();
  openSocial(); // seedha #social khula ho (refresh / link) to bhi data aaye
  openYouTube();
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = $('#loginBtn');
  b.classList.add('busy');
  try {
    const username = $('#uname').value.trim();
    await api('POST', '/api/login', { username, password: $('#pw').value });
    try {
      localStorage.setItem('dx-user', username);
    } catch {}
    $('#pw').value = '';
    await start();
  } catch (err) {
    showLogin(err.message);
  } finally {
    b.classList.remove('busy');
  }
});
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (btn && !(btn.tagName === 'INPUT' && ['radio', 'checkbox', 'file'].includes(btn.type))) {
    // row ke andar ka link/button apna kaam kare, row ka nahi
    const inner = e.target.closest('a, button, input, select, label');
    if (!inner || inner === btn || !btn.contains(inner)) onAction(btn);
  }
  const seg = e.target.closest('.seg button');
  if (seg && !seg.dataset.act) $$('button', seg.parentElement).forEach((b) => b.classList.toggle('on', b === seg));
});
document.addEventListener('change', async (e) => {
  try {
    if (typeof videoChange === 'function' && (await videoChange(e.target))) return;
    if (typeof settingsChange === 'function') await settingsChange(e.target);
  } catch (err) {
    toast(err.message || 'Kuch ghalat ho gaya', true);
  }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'libSearch') {
    state.lib.q = t.value;
    $('#libBody').innerHTML = libRows(state.data);
    return;
  }
  if (t.id === 'ownText') return syncOwnDialog();
  // Likha hua yaad rakho (topic, YouTube link, title / description ka edit): page ya drawer dobara bane to wapas aata hai
  if (t.dataset?.draft) {
    if (t.dataset.edit === 'title' && /[\r\n]/.test(t.value)) t.value = t.value.replace(/\s*[\r\n]+\s*/g, ' '); // title ek hi line hota hai (chipkaya hua bhi)
    state.draft[t.dataset.draft] = t.value;
    const count = t.closest('.copybox')?.querySelector('[data-count]');
    if (count) count.textContent = `${t.value.length} / ${t.maxLength}`;
    return;
  }
  // Settings mein kuch badla (Save tak page khud refresh nahi hota, likha hua na mite)
  if (state.view === 'settings' && $('#content').contains(t) && t.type !== 'file') state.dirty = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  // Enter: topic ki jagah par "Create now", title ke edit mein "Save" (description mein Enter nayi line hai)
  const b = ['customTopic', 'newTopic'].includes(e.target.id)
    ? $(`[data-act="make-topic"][data-src="${e.target.id}"]`)
    : e.target.matches?.('[data-edit="title"]') ? e.target.closest('.copybox')?.querySelector('[data-act="edit-save"]') : null;
  if (!b || b.disabled) return; // band button (robot masroof hai) Enter se bhi nahi chalta
  e.preventDefault();
  onAction(b);
});
$('#dlgVideo').addEventListener('close', () => {
  closeGuide(); // drawer ki guide ka popup drawer ke saath band
  state.drawer = null;
  state.guide = null;
  state.ytd = null;
});
// Upload guide ka popup: X aur Esc (dialog khud), aur dhundle hisse par tap. Listener dialog par hi hai (document par
// nahi): iPhone khaali jagah ka tap tabhi bhejta hai. Click wahi gina jata hai jo bahar shuru aur bahar khatam ho (andar
// se text chunte hue bahar chhorne par popup band na ho).
{
  const dlg = $('#dlgGuide');
  const outside = (e) => {
    const r = dlg.getBoundingClientRect();
    return e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  let downOut = false;
  dlg.addEventListener('pointerdown', (e) => (downOut = outside(e)));
  dlg.addEventListener('click', (e) => {
    if (downOut && outside(e)) dlg.close();
    downOut = false;
  });
  dlg.addEventListener('close', () => guideClosed());
}
// Koi dialog band hua: dikhta hua toast us dialog mein chala jaye jo ab sab se upar khula hai (ya body mein), warna
// band dialog ke saath ghayab ho jata — ya drawer ke upar ka confirm band hone par drawer ke peeche chala jata
document.addEventListener('close', () => {
  const t = $('#toast');
  const host = toastHost();
  if (t.parentElement !== host) host.appendChild(t);
}, true);
/** Page badalne par content halka sa uthta hai (sirf dikhne ke liye; polling ke dobara banne par nahi) */
let enterTimer;
function playEnter() {
  const c = $('#content');
  c.classList.remove('enter');
  void c.offsetWidth; // animation dobara shuru ho
  c.classList.add('enter');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => c.classList.remove('enter'), 700);
}
window.addEventListener('hashchange', () => {
  Object.assign(state, parseHash());
  state.dirty = false;
  state.doneNow = null; // "Marked done … Undo" wali line sirf usi page par rehti hai jahan nishan laga
  if (state.view === 'settings' && state.tab === 'keys') Object.assign(state, { keys: null, keysErr: '' }); // Keys page har dafa taza
  if (state.view === 'settings' && state.tab === 'shop') Object.assign(state, { shop: null, shopErr: '', shopEdit: '', shopDraft: null }); // Shop links bhi
  $('#side').classList.remove('open');
  if (!state.data) return;
  playEnter();
  render();
  if (needVoices()) loadVoices().then(() => render());
  openStorage();
  openSocial();
  openYouTube();
  window.scrollTo(0, 0);
});
// GitHub storage ki video: file ka link 5 minute ka hota hai. Video rok kar der baad aage barhayein to browser purane
// link par jata hai aur video ruk jati hai — tab wohi video naye link se wahin se dobara lagao (15 sec mein ek dafa).
document.addEventListener('error', (e) => {
  const v = e.target;
  if (!(v instanceof HTMLVideoElement) || !v.error) return;
  let u;
  try {
    u = new URL(v.getAttribute('src') || '', location.href);
  } catch {
    return;
  }
  if (/\.blob\.vercel-storage\.com$/i.test(u.hostname)) {
    // 14 Dec 2026 se pehle ki videos purane Vercel storage mein hain, jo band hai: kaali screen ki jagah saaf baat
    const box = document.createElement('div');
    box.innerHTML = `${ico('film', 'lg')}<div>Yeh video purane Vercel storage mein band hai. Vercel ke kholne par wapas chalegi.</div>`;
    v.replaceWith(box);
    return;
  }
  if (!u.pathname.startsWith('/gh/') || Date.now() - (v.dxRetryAt || 0) < 15000) return;
  v.dxRetryAt = Date.now();
  const at = v.currentTime || 0;
  const playing = !v.paused;
  u.searchParams.set('r', Date.now().toString(36));
  v.addEventListener('loadedmetadata', () => {
    if (at) v.currentTime = at;
    if (playing) v.play().catch(() => {});
  }, { once: true });
  v.src = u.pathname + u.search;
  v.load();
}, true);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.data && !$('#app').hidden) refresh(true);
});
{
  // Settings → Publishing ka Connect (Facebook / TikTok) wapas yahan: kya hua, phir URL se nishan hatao
  const q = new URLSearchParams(location.search);
  const ok = q.get('social');
  const bad = q.get('social_error');
  if (ok || bad) {
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => toast(bad ? bad : ok === 'meta' ? 'Facebook & Instagram connected' : 'TikTok connected', Boolean(bad)), 900);
  }
}
start();
