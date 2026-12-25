'use strict';
/**
 * YouTube par upload ke saath jane wali details — EK jagah (malik 2026-12-23: "pta chaly k youtube pr kis kis details
 * video upload hui"). steps/publish.js yahi bhejta hai aur dashboard (video ka page → "YouTube details") yahi dikhata
 * hai, is liye jo dikhta hai wohi jata hai.
 *
 *   longMeta / cutShortMeta / soloMeta → { title, description, tags, categoryId, synthetic, localizations? }
 *   sentOf(meta, extra)                → record par likhne wali chhoti copy (youtube.sent): jo sach mein bheja gaya
 *   details(video, settings)           → dashboard ka card: upload se pehle "yeh jayega", baad mein "yeh gaya"
 *
 * Koi network / db nahi: sirf record parhta hai.
 */

/** AI clip lagi ho to YouTube ka "altered or synthetic content" Yes (malik ki setting bhi) */
const syntheticOf = (video, settings) => Boolean(settings?.video?.synthetic_label) || (video?.visuals?.lines || []).some((l) => (l.shots || []).some((s) => s?.ai));

const CATEGORY = { 15: 'Pets & Animals', 22: 'People & Blogs', 24: 'Entertainment', 26: 'Howto & Style', 27: 'Education', 28: 'Science & Technology' };
const LANGS = { es: 'Spanish', pt: 'Portuguese', hi: 'Hindi', ar: 'Arabic', id: 'Indonesian', fr: 'French', de: 'German', ur: 'Urdu' };
// YouTube ki apni hadein (lib/youtube.js uploadVideo yahi kaat'ta hai)
const MAX = { title: 100, description: 4900, tags: 40 };

/** Lambi video */
function longMeta(video, settings) {
  const seo = video?.seo || {};
  const pick = seo.chosen_title || 0;
  const localizations = Object.fromEntries(Object.entries(seo.translations || {}).filter(([, t]) => t?.title).map(([c, t]) => [c, { title: String((Array.isArray(t.titles) && t.titles[pick]) || t.title).slice(0, MAX.title), description: String(t.description || '').slice(0, MAX.description) }]));
  return { title: seo.titles?.[pick] || '', description: seo.description || '', tags: seo.tags || [], categoryId: seo.category_id || '15', synthetic: syntheticOf(video, settings), localizations };
}

/** Lambi video se kati hui Short number i (0 se). Lambi video upload ho chuki ho to us ka link description mein */
function cutShortMeta(video, i, settings) {
  const s = video?.render?.shorts?.[i] || {};
  const meta = video?.seo?.shorts?.[i] || { title: `${s.title_roman || ''} #Shorts`.trim(), description: 'Full video on the channel. #Shorts' };
  const description = `${meta.description || ''}${video?.youtube?.url ? `\nFull video: ${video.youtube.url}` : ''}`;
  return { title: meta.title || '', description, tags: (video?.seo?.tags || []).slice(0, 10), categoryId: video?.seo?.category_id || '15', synthetic: syntheticOf(video, settings) };
}

/** Akeli Short (record par kind: 'short') */
function soloMeta(video, settings) {
  const s = video?.render?.shorts?.[0] || {};
  const seo = video?.seo || {};
  return { title: seo.titles?.[seo.chosen_title || 0] || `${s.title_roman || ''} #Shorts`.trim(), description: seo.description || '#Shorts', tags: (seo.tags || []).slice(0, 12), categoryId: seo.category_id || '15', synthetic: syntheticOf(video, settings) };
}

/** Jo sach mein bheja gaya us ki copy (record par youtube.sent / youtube.shorts[i].sent) */
function sentOf(meta, extra = {}) {
  return {
    at: new Date().toISOString(),
    title: String(meta.title || '').slice(0, MAX.title),
    description: String(meta.description || '').slice(0, MAX.description),
    tags: (meta.tags || []).slice(0, MAX.tags),
    category_id: String(meta.categoryId || '15'),
    synthetic: Boolean(meta.synthetic),
    languages: Object.keys(meta.localizations || {}),
    ...extra,
  };
}

const isShortRec = (v) => v?.kind === 'short';

/** Ek upload ki line: sent ho to wohi (sach), warna record se bani (jo jayega / jo gaya) */
function part(meta, sent, up) {
  const m = sent || sentOf(meta);
  return {
    title: m.title, description: m.description, tags: m.tags,
    category: CATEGORY[m.category_id] || `Category ${m.category_id}`,
    synthetic: Boolean(m.synthetic),
    languages: (m.languages || []).map((c) => LANGS[c] || c),
    uploaded: Boolean(up?.video_id), url: up?.url || '', public_at: up?.publish_at || '',
    saved: Boolean(sent), // details upload ke waqt likhi gayi thin (purane upload par nahi: tab record ki maujooda details)
    thumbnail: sent?.thumbnail || '', thumbnail_error: sent?.thumbnail_error || '', captions: sent?.captions || [],
  };
}

/**
 * Dashboard ka "YouTube details" card. wapas null: jab tak video bani nahi (SEO nahi).
 * { kind, uploaded, mode, main: part, shorts: [part + n], comment: { text, posted }, live_at, has_thumb, has_captions }
 */
function details(video, settings) {
  if (!video?.seo || !video?.render) return null;
  const y = video.youtube || {};
  const solo = isShortRec(video);
  const main = part(solo ? soloMeta(video, settings) : longMeta(video, settings), y.sent || null, y.video_id ? { video_id: y.video_id, url: y.url, publish_at: y.publish_at } : null);
  if (!main.title) return null;
  const shorts = solo ? [] : (video.render.shorts || []).map((s, i) => ({ n: i + 1, file: Boolean(s?.url), ...part(cutShortMeta(video, i, settings), y.shorts?.[i]?.sent || null, y.shorts?.[i]?.video_id ? y.shorts[i] : null) }));
  const seo = video.seo;
  return {
    kind: solo ? 'short' : 'long',
    uploaded: main.uploaded,
    mode: y.mode || '',
    main,
    shorts,
    live_at: y.live_at || '',
    comment: { text: String(seo.pinned_comment || '').trim(), posted: Boolean(y.comment_id) },
    has_thumb: !solo && Boolean(seo.thumbnails?.[seo.chosen_thumb || 0]?.url), // lambi video: robot apni thumbnail lagata hai
    has_captions: !solo && Boolean(video.render.srt_url),
  };
}

module.exports = { syntheticOf, longMeta, cutShortMeta, soloMeta, sentOf, details, CATEGORY, MAX };
