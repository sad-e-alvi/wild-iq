'use strict';
/**
 * youtube.js — YouTube Data API (upload, thumbnail, captions, stats) aur YouTube Analytics (views, watch time).
 * OAuth refresh token: tools/yt-auth.js se ek dafa banta hai → GitHub secret YT_REFRESH_TOKEN.
 * 2026-11-02 se (YouTube Data API revision history): unverified project ki upload ab PRIVATE lock NAHI hoti — audit ke
 * baghair bhi public / scheduled (default quota: 10,000 units roz, ek upload ≈ 1,600). Dashboard ka YouTube hissa
 * (lib/ytmodule.js) pehle ek Private test upload karta hai, phir malik automatic scheduling on karta hai.
 * Refresh token ab dashboard ke "Connect YouTube" se (authUrl / finishAuth) — Settings → Keys mein encrypted.
 */
const fs = require('fs');
const fsp = fs.promises;
const { Readable } = require('stream');
const { ENV, MOCK, fetchRetry, errText, UserError, log } = require('./core');

// force-ssl: comment post karna (commentThreads.insert). Pin karna API mein hai hi nahi — malik ka ek click.
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube', 'https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
const connected = () => MOCK || Boolean(ENV.YT_CLIENT_ID && ENV.YT_CLIENT_SECRET && ENV.YT_REFRESH_TOKEN);

let tokenCache = { token: '', exp: 0 };
async function accessToken() {
  if (MOCK) return 'mock';
  if (!connected()) throw new UserError('YouTube juri nahi (YT_CLIENT_ID / YT_CLIENT_SECRET / YT_REFRESH_TOKEN).', 428);
  if (tokenCache.token && Date.now() < tokenCache.exp - 60e3) return tokenCache.token;
  const res = await fetchRetry('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ENV.YT_CLIENT_ID, client_secret: ENV.YT_CLIENT_SECRET, refresh_token: ENV.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }).toString(),
  }, 'Google');
  if (!res.ok) throw new UserError(`YouTube login expire ho gaya ya ghalat hai (${await errText(res)}). tools/yt-auth.js dobara chalayein.`, 401);
  const j = await res.json();
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

/** Naya login (Connect YouTube): purana token yaad na rahe */
const resetToken = () => (tokenCache = { token: '', exp: 0 });

/** Google ka login page (offline: refresh token milta hai; consent: har dafa naya refresh token) */
function authUrl(redirect, state) {
  if (!ENV.YT_CLIENT_ID) throw new UserError('Pehle Setup ke step 2 mein OAuth Client ID aur Client Secret Settings → Keys mein daalein.', 428);
  const q = new URLSearchParams({ client_id: ENV.YT_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Google se wapas aaya code → { refresh, scopes } (refresh token kabhi browser ko nahi jata) */
async function finishAuth(redirect, code) {
  const res = await fetchRetry('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: ENV.YT_CLIENT_ID || '', client_secret: ENV.YT_CLIENT_SECRET || '', redirect_uri: redirect, grant_type: 'authorization_code' }).toString(),
  }, 'Google', 1);
  if (!res.ok) throw new UserError(`Google ne login qubool nahi kiya (${await errText(res)}). Client ID / Secret aur Redirect URI dekhein.`, 400);
  const j = await res.json();
  if (!j.refresh_token) throw new UserError('Google ne refresh token nahi diya. myaccount.google.com/permissions se "Wild IQ" hata kar dobara Connect karein.', 400);
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return { refresh: j.refresh_token, scopes: String(j.scope || '').split(' ').filter(Boolean) };
}

/** Abhi ke token ki ijazatein (scopes) — Setup ka "Test" */
async function grantedScopes() {
  if (MOCK) return SCOPES;
  const res = await fetchRetry(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(await accessToken())}`, {}, 'Google', 1);
  if (!res.ok) return [];
  return String((await res.json()).scope || '').split(' ').filter(Boolean);
}

async function api(method, url, body, extraHeaders = {}) {
  const res = await fetchRetry(url, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, ...(body && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...extraHeaders },
    body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined,
    timeout: 120e3,
  }, 'YouTube');
  if (!res.ok) {
    const msg = await errText(res);
    if (/quotaExceeded/i.test(msg)) throw new UserError('YouTube API ki aaj ki quota khatam (10,000 units). Kal dobara.', 429);
    throw new Error(`YouTube: ${msg}`);
  }
  return res.status === 204 ? {} : res.json();
}

/**
 * Video upload (resumable). publishAt: ISO string → video "scheduled" (private → us waqt public).
 * wapas { id, url }
 */
async function uploadVideo({ file, title, description, tags = [], publishAt, categoryId = '15', language = 'en', synthetic = false, localizations = null, notify = true }) {
  if (MOCK) return { id: 'mock' + Date.now().toString(36), url: 'https://youtu.be/mock' };
  const size = (await fsp.stat(file)).size;
  const meta = {
    snippet: { title: String(title).slice(0, 100), description: String(description).slice(0, 4900), tags: tags.slice(0, 40), categoryId, defaultLanguage: language, defaultAudioLanguage: language },
    // private + publishAt = scheduled: YouTube khud us waqt Public karta hai. publishAt na ho = Private (test upload)
    status: { privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: Boolean(synthetic), ...(publishAt ? { publishAt } : {}) },
    ...(localizations && Object.keys(localizations).length ? { localizations } : {}),
  };
  const init = await fetchRetry(`https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=${meta.localizations ? 'snippet,status,localizations' : 'snippet,status'}${notify ? '' : '&notifySubscribers=false'}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) },
    body: JSON.stringify(meta),
  }, 'YouTube');
  if (!init.ok) throw new Error(`YouTube upload start: ${await errText(init)}`);
  const location = init.headers.get('location');
  if (!location) throw new Error('YouTube upload: location nahi mili');
  const up = await fetch(location, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
    body: Readable.toWeb(fs.createReadStream(file)),
    duplex: 'half',
  });
  if (!up.ok) throw new Error(`YouTube upload: ${await errText(up)}`);
  const j = await up.json();
  log('youtube uploaded', j.id);
  return { id: j.id, url: `https://youtu.be/${j.id}` };
}

async function setThumbnail(videoId, file) {
  if (MOCK) return;
  const bytes = await fsp.readFile(file);
  await api('POST', `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, bytes, { 'content-type': 'image/jpeg' });
}

async function uploadCaptions(videoId, srtFile, language = 'en', name = 'English') {
  if (MOCK) return;
  const srt = await fsp.readFile(srtFile);
  const boundary = 'dx' + Date.now().toString(36);
  const head = Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ snippet: { videoId, language, name, isDraft: false } })}\r\n--${boundary}\r\ncontent-type: application/octet-stream\r\n\r\n`);
  const body = Buffer.concat([head, srt, Buffer.from(`\r\n--${boundary}--`)]);
  await api('POST', 'https://www.googleapis.com/upload/youtube/v3/captions?uploadType=multipart&part=snippet', body, { 'content-type': `multipart/related; boundary=${boundary}` });
}

/** Apna channel (id, naam, ginti, tasveer) */
async function myChannel() {
  if (MOCK) return { id: 'UCmock', title: 'Wild IQ (test)', subscribers: 1240, views: 48210, videos: 12, thumb: '' };
  const j = await api('GET', 'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true');
  const c = j.items?.[0];
  return c ? { id: c.id, title: c.snippet.title, subscribers: Number(c.statistics?.subscriberCount || 0), views: Number(c.statistics?.viewCount || 0), videos: Number(c.statistics?.videoCount || 0), hidden_subs: Boolean(c.statistics?.hiddenSubscriberCount), thumb: c.snippet?.thumbnails?.default?.url || '' } : null;
}

/** Videos ki haalat: privacy, processing, publishAt, thumbnail, ginti — { id: {...} } */
async function videoInfo(ids) {
  if (!ids.length) return {};
  if (MOCK) return Object.fromEntries(ids.map((id, i) => [id, { privacy: 'public', upload: 'processed', publish_at: '', title: 'Mock video', thumb: '', views: 1200 - i * 100, likes: 80 - i * 5, comments: 12 - i, published_at: '' }]));
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const j = await api('GET', `https://www.googleapis.com/youtube/v3/videos?part=status,statistics,snippet&id=${ids.slice(i, i + 50).join(',')}`);
    for (const v of j.items || []) out[v.id] = { privacy: v.status?.privacyStatus || '', upload: v.status?.uploadStatus || '', reason: v.status?.rejectionReason || v.status?.failureReason || '', publish_at: v.status?.publishAt || '', title: v.snippet?.title || '', thumb: v.snippet?.thumbnails?.medium?.url || '', published_at: v.snippet?.publishedAt || '', views: Number(v.statistics?.viewCount || 0), likes: Number(v.statistics?.likeCount || 0), comments: Number(v.statistics?.commentCount || 0) };
  }
  return out;
}

/** Video par channel ka comment (pin YouTube Studio mein malik khud karta hai — API mein pin nahi) */
async function postComment(videoId, text) {
  if (MOCK) return { id: 'mockcomment' };
  const j = await api('POST', 'https://www.googleapis.com/youtube/v3/commentThreads?part=snippet', { snippet: { videoId, topLevelComment: { snippet: { textOriginal: String(text).slice(0, 9000) } } } });
  return { id: j.id };
}

/**
 * Channel ki sab videos ke naye comments (malik 2026-12-23: "comment bhi show hony chye … AI write k jawab de skun").
 * [{ id (thread), video, author, author_channel, avatar, text, likes, at, mine, replies: [{ id, author, text, at, mine }] }]
 */
async function listComments(channelId, max = 50) {
  if (MOCK) {
    return [
      { id: 'th1', video: 'mockvid1', author: '@animal_fan', author_channel: 'UCfan', avatar: '', text: 'Wow, I never knew ants use medicine!', likes: 3, at: new Date(Date.now() - 3 * 3600e3).toISOString(), mine: false, replies: [] },
      { id: 'th2', video: 'mockvid1', author: 'Wild IQ', author_channel: channelId, avatar: '', text: 'Which animal fact surprised you the most?', likes: 1, at: new Date(Date.now() - 5 * 3600e3).toISOString(), mine: true, replies: [{ id: 'r1', author: '@sara', text: 'The tree resin one!', at: new Date(Date.now() - 4 * 3600e3).toISOString(), mine: false }] },
    ];
  }
  if (!channelId) throw new Error('Channel ki id nahi mili — pehle Sync now dabayein');
  const q = new URLSearchParams({ part: 'snippet,replies', allThreadsRelatedToChannelId: channelId, maxResults: String(Math.min(100, max)), order: 'time', textFormat: 'plainText' });
  const j = await api('GET', `https://www.googleapis.com/youtube/v3/commentThreads?${q}`);
  const one = (c) => {
    const s = c?.snippet || {};
    const ch = s.authorChannelId?.value || '';
    return { id: c?.id || '', author: s.authorDisplayName || '', author_channel: ch, avatar: s.authorProfileImageUrl || '', text: s.textOriginal || s.textDisplay || '', likes: Number(s.likeCount || 0), at: s.publishedAt || '', mine: Boolean(ch) && ch === channelId };
  };
  return (j.items || []).map((t) => ({ ...one(t.snippet?.topLevelComment), id: t.id, video: t.snippet?.videoId || '', reply_count: Number(t.snippet?.totalReplyCount || 0), replies: (t.replies?.comments || []).map(one).sort((a, b) => String(a.at).localeCompare(String(b.at))) }));
}

/** Kisi comment ka jawab (channel ki taraf se) */
async function replyComment(parentId, text) {
  if (MOCK) return { id: 'mockreply' };
  const j = await api('POST', 'https://www.googleapis.com/youtube/v3/comments?part=snippet', { snippet: { parentId, textOriginal: String(text).slice(0, 9000) } });
  return { id: j.id };
}

/** Channel ki roz ki ginti (YouTube Analytics): [{ day, views, minutes, gained, lost }] */
async function channelDaily(startDate, endDate) {
  if (MOCK) {
    const out = [];
    for (let d = new Date(`${startDate}T00:00:00Z`), k = 0; d <= new Date(`${endDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1), k++) out.push({ day: d.toISOString().slice(0, 10), views: Math.round(300 + 40 * k + 120 * Math.sin(k / 2)), minutes: Math.round(900 + 90 * k), gained: 5 + (k % 7), lost: k % 3 });
    return out;
  }
  const q = new URLSearchParams({ ids: 'channel==MINE', startDate, endDate, dimensions: 'day', metrics: 'views,estimatedMinutesWatched,subscribersGained,subscribersLost,averageViewDuration', sort: 'day' });
  const j = await api('GET', `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
  const cols = (j.columnHeaders || []).map((c) => c.name);
  return (j.rows || []).map((row) => {
    const r = Object.fromEntries(cols.map((c, i) => [c, row[i]]));
    return { day: r.day, views: r.views || 0, minutes: r.estimatedMinutesWatched || 0, gained: r.subscribersGained || 0, lost: r.subscribersLost || 0, avd: r.averageViewDuration || 0 };
  });
}

/** Kin mulkon se views aaye: [{ country: 'US', views }] sab se zyada pehle (Analytics 2–3 din peeche) */
async function countries(startDate, endDate) {
  if (MOCK) return [['US', 4200], ['GB', 1300], ['IN', 1100], ['CA', 800], ['PK', 500]].map(([country, views]) => ({ country, views }));
  const q = new URLSearchParams({ ids: 'channel==MINE', startDate, endDate, dimensions: 'country', metrics: 'views', sort: '-views', maxResults: '10' });
  const j = await api('GET', `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
  return (j.rows || []).map((r) => ({ country: r[0], views: r[1] || 0 }));
}

/** Log kahan se aaye (traffic sources): [{ source, views }] sab se zyada pehle */
async function trafficSources(startDate, endDate) {
  if (MOCK) return [['YT_SEARCH', 5200], ['SUGGESTED', 4100], ['SHORTS', 3300], ['BROWSE', 1500], ['EXTERNAL', 400]].map(([source, views]) => ({ source, views }));
  const q = new URLSearchParams({ ids: 'channel==MINE', startDate, endDate, dimensions: 'insightTrafficSourceType', metrics: 'views', sort: '-views', maxResults: '10' });
  const j = await api('GET', `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
  return (j.rows || []).map((r) => ({ source: r[0], views: r[1] || 0 }));
}

/**
 * Kisi lafz par America mein sab se zyada dekhi gayi videos (pichhle 2 saal): [{ title, views }]. Quota: 101 units (roz
 * 10,000). Sirf titles ka andaz seekhne ke liye (lib/shortseo.js, lib/suggest.js). length: short (4 minute tak) / medium (4–20).
 */
async function topVideos(q, length = 'medium') {
  if (MOCK) return [];
  const p = new URLSearchParams({ part: 'snippet', type: 'video', videoDuration: length, order: 'viewCount', regionCode: 'US', relevanceLanguage: 'en', safeSearch: 'strict', maxResults: '25', publishedAfter: new Date(Date.now() - 730 * 86400e3).toISOString().slice(0, 19) + 'Z', q: String(q).slice(0, 80) });
  const j = await api('GET', `https://www.googleapis.com/youtube/v3/search?${p}`);
  const items = (j.items || []).filter((x) => x.id?.videoId);
  const stats = await videoStats(items.map((x) => x.id.videoId));
  const plain = (s) => String(s || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return items.map((x) => ({ title: plain(x.snippet?.title), views: stats[x.id.videoId]?.views || 0 }));
}

const topShorts = (q) => topVideos(q, 'short');

/** "PT1M5S" → 65 */
const isoSecs = (s) => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(s || '')) || [];
  return (Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0);
};
/**
 * America mein pichhle `days` din ki sab se zyada dekhi gayi angrezi Shorts is lafz par (lib/trending.js). Muft; 101 units.
 * Wapas: [{ id, title, channel, channel_id, at, views, secs }]
 */
async function runningShorts(q, { days = 30 } = {}) {
  if (MOCK) return require('./mock').runningShorts(q);
  const p = new URLSearchParams({ part: 'snippet', type: 'video', videoDuration: 'short', order: 'viewCount', regionCode: 'US', relevanceLanguage: 'en', safeSearch: 'strict', maxResults: '25', publishedAfter: `${new Date(Date.now() - days * 86400e3).toISOString().slice(0, 19)}Z`, q: String(q).slice(0, 80) });
  const j = await api('GET', `https://www.googleapis.com/youtube/v3/search?${p}`);
  const ids = [...new Set((j.items || []).map((x) => x.id?.videoId).filter(Boolean))];
  if (!ids.length) return [];
  const d = await api('GET', `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${ids.join(',')}`);
  return (d.items || []).map((v) => ({ id: v.id, title: v.snippet?.title || '', channel: v.snippet?.channelTitle || '', channel_id: v.snippet?.channelId || '', at: v.snippet?.publishedAt || '', views: Number(v.statistics?.viewCount || 0), secs: isoSecs(v.contentDetails?.duration) }));
}

/** Views/likes (API key ya OAuth) — { id: {views, likes, comments} } */
async function videoStats(ids) {
  if (MOCK || !ids.length) return {};
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids.slice(i, i + 50).join(',')}`;
    const j = ENV.YT_API_KEY ? await (await fetchRetry(`${url}&key=${ENV.YT_API_KEY}`, {}, 'YouTube')).json() : await api('GET', url);
    for (const v of j.items || []) out[v.id] = { views: Number(v.statistics?.viewCount || 0), likes: Number(v.statistics?.likeCount || 0), comments: Number(v.statistics?.commentCount || 0) };
  }
  return out;
}

/** YouTube Analytics: har video ke views, average view duration (sec), average % dekha, subscribers gained */
async function analytics(ids, startDate, endDate) {
  if (MOCK || !ids.length) return {};
  const q = new URLSearchParams({
    ids: 'channel==MINE', startDate, endDate, dimensions: 'video',
    metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes',
    filters: `video==${ids.slice(0, 200).join(',')}`, maxResults: '200',
  });
  const j = await api('GET', `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
  const cols = (j.columnHeaders || []).map((c) => c.name);
  const out = {};
  for (const row of j.rows || []) {
    const r = Object.fromEntries(cols.map((c, i) => [c, row[i]]));
    out[r.video] = { views: r.views, minutes: r.estimatedMinutesWatched, avd: r.averageViewDuration, avp: r.averageViewPercentage, subs: r.subscribersGained, likes: r.likes };
  }
  return out;
}

module.exports = { accessToken, connected, uploadVideo, setThumbnail, uploadCaptions, myChannel, topShorts, topVideos, runningShorts, isoSecs, videoStats, analytics, videoInfo, postComment, listComments, replyComment, countries, channelDaily, trafficSources, authUrl, finishAuth, grantedScopes, resetToken, SCOPES };
