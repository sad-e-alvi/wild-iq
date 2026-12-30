'use strict';
/**
 * sources.js — "Topic Radar" ke signals, sab free aur bina key:
 *   Google Trends (PK) RSS, bade channels ki RSS (views ke saath), khabron ki RSS, Wikipedia top articles,
 *   aur YT_API_KEY ho to YouTube trending (PK).
 * Koi source na chale to chup-chaap chhor deta hai; baqi chalte rehte hain.
 */
const { ENV, MOCK, fetchRetry, unXml, log, addDays, todayPK } = require('./core');

const UA = 'HackyTips/1.0 (YouTube channel research bot)';
const DEFAULT_COMPETITORS = [
  'UCnm1OOV8ufB-yC7TYsARodg', // Reality Tv
  'UCz7ESbWlCz1nTXM2BNW5-nA', // Haider Tv
];
const NEWS_FEEDS = [
  { source: 'BBC Urdu', url: 'https://feeds.bbci.co.uk/urdu/rss.xml' },
  { source: 'Dawn', url: 'https://www.dawn.com/feeds/home' },
  { source: 'Tribune', url: 'https://tribune.com.pk/feed/home' },
  { source: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
];

async function text(url, ms = 12e3) {
  const res = await fetchRetry(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, application/json, */*' }, timeout: ms }, 'Source', 2);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.text();
}
const items = (xml, tag = 'item') => [...String(xml).matchAll(new RegExp(`<${tag}[\\s>][\\s\\S]*?<\\/${tag}>`, 'g'))].map((m) => m[0]);
const field = (xml, tag) => {
  const m = String(xml).match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`));
  return m ? unXml(m[1]) : '';
};
const attr = (xml, tag, name) => {
  const m = String(xml).match(new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`));
  return m ? m[1] : '';
};

async function googleTrends(geo = 'PK') {
  for (const url of [`https://trends.google.com/trending/rss?geo=${geo}`, `https://trends.google.com/trends/trendingsearches/daily/rss?geo=${geo}`]) {
    try {
      const xml = await text(url);
      const out = items(xml).map((it) => ({ title: field(it, 'title'), traffic: field(it, 'ht:approx_traffic'), news: field(it, 'ht:news_item_title') })).filter((t) => t.title);
      if (out.length) return out;
    } catch (e) {
      log('trends', e.message);
    }
  }
  return [];
}

/** Ek channel ki taza 15 videos (RSS), views ke saath; ratio = us channel ki apni median se kitna zyada */
async function channelFeed(channelId) {
  const xml = await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
  const channel = field(xml.split('<entry')[0], 'title') || channelId;
  const vids = items(xml, 'entry').map((e) => ({
    channel,
    channel_id: channelId,
    title: field(e, 'title'),
    video_id: field(e, 'yt:videoId'),
    published: field(e, 'published').slice(0, 10),
    views: Number(attr(e, 'media:statistics', 'views') || 0),
  })).filter((v) => v.title);
  const sorted = vids.map((v) => v.views).filter(Boolean).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  for (const v of vids) v.ratio = median ? Math.round((v.views / median) * 10) / 10 : 1;
  return vids;
}

async function competitors(ids) {
  const out = [];
  for (const id of ids) {
    try {
      out.push(...(await channelFeed(id)));
    } catch (e) {
      log('competitor feed', id, e.message);
    }
  }
  // Jo apne channel par sab se zyada chali, pehle
  return out.sort((a, b) => b.ratio - a.ratio);
}

async function news() {
  const out = [];
  for (const f of NEWS_FEEDS) {
    try {
      const xml = await text(f.url);
      out.push(...items(xml).slice(0, 12).map((it) => ({ title: field(it, 'title'), source: f.source })).filter((t) => t.title));
    } catch (e) {
      log('news', f.source, e.message);
    }
  }
  return out;
}

async function wikiTop(lang = 'en') {
  try {
    const d = addDays(todayPK(), -1).replace(/-/g, '/');
    const j = JSON.parse(await text(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${lang}.wikipedia/all-access/${d}`));
    const skip = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Talk:|User:|Template:|Category:|-$)/;
    return (j.items?.[0]?.articles || []).filter((a) => !skip.test(a.article)).slice(0, 40).map((a) => ({ title: a.article.replace(/_/g, ' '), views: a.views }));
  } catch (e) {
    log('wiki top', e.message);
    return [];
  }
}

async function ytTrending(region = 'PK') {
  if (!ENV.YT_API_KEY) return [];
  try {
    const j = JSON.parse(await text(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=${region}&maxResults=25&key=${ENV.YT_API_KEY}`));
    return (j.items || []).map((v) => ({ title: v.snippet.title, channel: v.snippet.channelTitle, views: Number(v.statistics?.viewCount || 0), video_id: v.id }));
  } catch (e) {
    log('yt trending', e.message);
    return [];
  }
}

/** Wikipedia ka saaf text (research ke liye), ~4000 chars har article */
async function wikiExtract(title, lang = 'en') {
  try {
    const j = JSON.parse(await text(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&format=json&titles=${encodeURIComponent(title)}`));
    const page = Object.values(j.query?.pages || {})[0];
    if (!page || page.missing || !page.extract) return '';
    return `## ${page.title}\n${page.extract.slice(0, 4500)}`;
  } catch {
    return '';
  }
}

async function signals(competitorIds) {
  if (MOCK) return require('./mock').signals();
  const [trends, comp, nws, wiki, yt] = await Promise.all([googleTrends(), competitors(competitorIds || DEFAULT_COMPETITORS), news(), wikiTop('en'), ytTrending()]);
  return { trends, competitors: comp, news: nws, wiki, yt_trending: yt, at: new Date().toISOString() };
}

module.exports = { signals, channelFeed, wikiExtract, DEFAULT_COMPETITORS, NEWS_FEEDS };
