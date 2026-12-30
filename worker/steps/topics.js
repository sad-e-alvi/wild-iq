'use strict';
/**
 * Step 1 — topic: choose a group (Settings → Categories: on/off + weight, analytics weights, not the last 2 groups),
 * take that group's next topic that is not done yet (categories.nextTopic, the owner's own order), then ask the AI
 * for 5 video ideas on that topic → db "ideas:<date>". Ideas of a group that is turned off never come.
 * The AI is told every title already made, so a hack list is never repeated.
 */
const { db } = require('../lib/db');
const { llmJson } = require('../lib/llm');
const prompts = require('../lib/prompts');
const { chooseCategory, byId, nextTopic } = require('../lib/categories');
const { getSettings, doneTopics, getWeights, listVideos, isShort } = require('../lib/state');
const { todayPK, log, uid, norm, MOCK } = require('../lib/core');

/** The AI sometimes answers [...] or {"topics":[...]} instead of {"ideas":[...]}: take the ideas from any shape */
function pickIdeas(data) {
  if (Array.isArray(data)) return data.length === 1 && Array.isArray(data[0]?.ideas) ? data[0].ideas : data;
  if (!data || typeof data !== 'object') return [];
  for (const k of ['ideas', 'topics', 'video_ideas', 'items', 'results']) if (Array.isArray(data[k])) return data[k];
  return Object.values(data).find((v) => Array.isArray(v) && v.some((x) => x && typeof x === 'object')) || [];
}
const shapeOf = (data) => (Array.isArray(data) ? `array(${data.length})` : data && typeof data === 'object' ? `{${Object.keys(data).slice(0, 8).join(',')}}` : typeof data);

/**
 * Log YouTube par aaj ke topic ko kin lafzon mein dhoondte hain (malik 2026-12-28: "long video aisy topic k bany jo
 * rank wala ho, acha SEO wala" — lambi videos par 1, 24, 36 views, titles aam the: "Baby Animal Facts You Did Not Know").
 * YouTube ke search box ke suggestions (lib/suggest.js, muft, key nahi), America ke (gl US): channel ka nishana wahi hai.
 * Kabhi fail nahi karta: kuch na mile to khaali list, aur ideas pehle ki tarah bante hain.
 */
const OFF_SEARCH = /\b(hindi|urdu|telugu|tamil|bangla|bengali|malayalam|kannada|marathi|punjabi|spanish|arabic|kids?|toddlers?|kindergarten|preschool\w*|nursery|class \d+|grade \d+)\b/i;
async function realSearches(topic, io = {}) {
  if (MOCK && !io.lookup) return [];
  const t = String(topic || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t) return [];
  try {
    const lookup = io.lookup || require('../lib/suggest').lookup;
    const seeds = [t, /\bfacts?\b/.test(t) ? `amazing ${t}` : `${t} facts`, `top 10 ${t}`, `${t} explained`];
    const r = await lookup(seeds, { gl: 'US', topic: t, cache: false, keep: 20 });
    // doosri zaban wali aur bachon ke liye wali searches nahi: channel angrezi hai aur "made for kids" nahi
    const found = (r?.found || []).map((x) => x.text).filter((x) => x && !OFF_SEARCH.test(x)).slice(0, 12);
    log(`topics: YouTube ki ${found.length} asli searches${found.length ? ` — ${found.slice(0, 5).join(' | ')}` : ' (nahi milin: ideas un ke baghair)'}`);
    return found;
  } catch (e) {
    log('topics: searches nahi milin —', e.message);
    return [];
  }
}

/**
 * Jis akeli Short ko sab se zyada log dekh rahe hain (malik 2026-12-29): usi janwar par lambi video, aur Short se us ka link
 * ("Related video", malik haath se lagata hai: lib/uploadkit.js). Lambi videos ke views Shorts feed se hi aate hain (94%).
 * Shart: 45 din ke andar, HIT_VIEWS+ views, hamari Shorts ke aam (beech wale) views se HIT_TIMES guna, aur us janwar par lambi
 * video abhi na bani ho. 2026-12-30: aadhi se kam dekhi gayi Short nahi (HIT_AVP; wood ants: 1,016 views, 39 mein se 13
 * second) aur band category wali bhi nahi (cats). Wapas: { id, animal, title, views, url } ya null.
 */
const HIT_VIEWS = 300;
const HIT_TIMES = 1.3;
const HIT_AVP = 45;
const HIT_DAYS = 45;
function bestShort(videos, now = Date.now(), cats = null) {
  const at = (v) => Date.parse(v.published_at || v.youtube?.at || v.date || 0) || 0;
  const shorts = videos.filter((v) => isShort(v) && v.status === 'published' && v.analytics?.views > 0);
  if (shorts.length < 3) return null; // "aam" ka andaza nahi
  const views = shorts.map((v) => v.analytics.views).sort((a, b) => a - b);
  const usual = views[Math.floor((views.length - 1) / 2)];
  const noun = (a) => String(a).toLowerCase().split(/\s+/).pop().replace(/(?:es|s)$/, '');
  const long = videos.filter((v) => !isShort(v) && !v.replaced).map((v) => `${v.idea?.title_en || ''} ${v.idea?.title_roman || ''} ${v.script?.title_working || ''}`.toLowerCase());
  const titleOf = (v) => v.seo?.titles?.[v.seo?.chosen_title || 0] || v.script?.title_working || v.idea?.title_en || '';
  return shorts.filter((v) => now - at(v) < HIT_DAYS * 864e5 && v.analytics.views >= Math.max(HIT_VIEWS, usual * HIT_TIMES))
    .filter((v) => !(v.analytics.avp > 0 && v.analytics.avp < HIT_AVP) && (!cats || !v.idea?.category || prompts.isOn(byId(v.idea.category), cats)))
    .sort((a, b) => b.analytics.views - a.analytics.views)
    .map((v) => ({ id: v.id, animal: String(v.script?.clipfit?.action?.animal || '').toLowerCase(), title: titleOf(v), views: v.analytics.views, url: v.youtube?.url || '' }))
    .find((x) => x.animal && !long.some((t) => new RegExp(`\\b${noun(x.animal)}`).test(t))) || null;
}

async function findIdeas({ date = todayPK(), customTopic = '', io = {} } = {}) {
  const settings = await getSettings();
  const [done, learned, recent] = await Promise.all([doneTopics(), getWeights(), listVideos(30)]);
  // the groups of the last 10 LONG videos (a Short alone is outside the schedule)
  const long = recent.filter((v) => !isShort(v));
  const recentCats = long.slice(0, 10).map((v) => v.idea?.category).filter(Boolean);
  const suggested = chooseCategory(settings.categories, learned, recentCats);
  const topic = nextTopic(suggested, done);
  const hit = customTopic ? null : bestShort(recent, Date.now(), settings.categories);
  log(`topics: group ${suggested.id}, topic "${topic}"${hit ? `; hamari chalti hui Short: "${hit.title}" (${hit.views} views) — pehla idea ${hit.animal} par` : ''}`);
  const searches = await realSearches(customTopic || (hit ? `${hit.animal} facts` : topic), io);
  const ask = () => (io.llm || llmJson)({ kind: 'topics', system: prompts.system(settings.channel), prompt: prompts.topics({ suggested, topic, done, learned, customTopic, settingsCats: settings.categories, searches, hit }), temperature: 0.9 });
  let { data, model } = await ask();
  const ok = (i) => i && typeof i === 'object' && (i.title_en || i.title_roman || i.title || i.topic);
  let raw = pickIdeas(data).filter(ok);
  log(`topics: model ${model || '?'}, answer ${shapeOf(data)}, ${raw.length} ideas`);
  if (!raw.length) {
    ({ data, model } = await ask());
    raw = pickIdeas(data).filter(ok);
    log(`topics (again): model ${model || '?'}, answer ${shapeOf(data)}, ${raw.length} ideas`);
  }
  if (!raw.length) throw new Error(`AI ka jawab samajh nahi aaya (model ${model || '?'}, jawab ${shapeOf(data)}). Dobara chalayein.`);
  const doneSet = new Set((done || []).map(norm));
  let ideas = raw.map((i, k) => {
    const title = String(i.title_en || i.title_roman || i.title || i.topic).slice(0, 90);
    const cat = byId(i.category || suggested.id);
    return {
      id: `${date.replace(/-/g, '')}-${uid(2)}`,
      rank: k + 1,
      title_roman: title, // field names kept from the copied engine: on this channel every "roman" text is English
      title_en: title,
      category: cat.id,
      topic: String(i.topic && cat.topics.includes(i.topic) ? i.topic : cat.id === suggested.id ? topic : nextTopic(cat, done)).slice(0, 80),
      kind: 'evergreen',
      angle: String(i.angle || '').slice(0, 300),
      why_now: String(i.why_now || '').slice(0, 200),
      hook: String(i.hook || '').slice(0, 200),
      search_terms: Array.isArray(i.search_terms) ? i.search_terms.slice(0, 6) : [],
      ...(searches[Number(i.search) - 1] ? { search: searches[Number(i.search) - 1] } : {}), // jis asli search par title bana
      ...(hit && !k ? { from_short: hit } : {}),
      products: Array.isArray(i.products) ? i.products.map((p) => String(p).slice(0, 60)).slice(0, 8) : [],
      score: Math.max(1, Math.min(100, Number(i.score) || 50)),
    };
  }).filter((i) => MOCK || !doneSet.has(norm(i.title_en))); // test mode: the same 5 mock ideas every time
  if (!ideas.length) throw new Error('AI ne jo ideas diye woh sab pehle ban chuke hain. Dobara chalayein, ya apna topic likhein.');
  // no idea of a group that is off (Settings → Categories); all off = keep what came (with a log line)
  const on = ideas.filter((i) => prompts.isOn(byId(i.category), settings.categories));
  if (on.length < ideas.length) log(`topics: ${ideas.length - on.length} ideas band groups ke the${on.length ? ' — hata diye' : ' — sab band, phir bhi rakhe'}`);
  if (on.length) ideas = on.map((i, k) => ({ ...i, rank: k + 1 }));
  ideas = ideas.slice(0, 6);
  const pack = { date, at: new Date().toISOString(), suggested: suggested.id, topic, ideas, signals_summary: { trends: [], top_competitor: [], news: [] } };
  await db.set(`ideas:${date}`, pack, 14 * 86400);
  return pack;
}

module.exports = { findIdeas, realSearches, bestShort };
