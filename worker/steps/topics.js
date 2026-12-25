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

async function findIdeas({ date = todayPK(), customTopic = '' } = {}) {
  const settings = await getSettings();
  const [done, learned, recent] = await Promise.all([doneTopics(), getWeights(), listVideos(30)]);
  // the groups of the last 10 LONG videos (a Short alone is outside the schedule)
  const long = recent.filter((v) => !isShort(v));
  const recentCats = long.slice(0, 10).map((v) => v.idea?.category).filter(Boolean);
  const suggested = chooseCategory(settings.categories, learned, recentCats);
  const topic = nextTopic(suggested, done);
  log(`topics: group ${suggested.id}, topic "${topic}"`);
  const ask = () => llmJson({ kind: 'topics', system: prompts.system(settings.channel), prompt: prompts.topics({ suggested, topic, done, learned, customTopic, settingsCats: settings.categories }), temperature: 0.9 });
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

module.exports = { findIdeas };
