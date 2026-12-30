'use strict';
/** Step 2 — research: Wikipedia text + AI (with web search when it works) → candidate hacks (needs, steps, result, why, product_tip, mistake, safety, source), facts, products, sources */
const { llmJson, provider } = require('../lib/llm');
const prompts = require('../lib/prompts');
const { wikiExtract } = require('../lib/sources');
const { MOCK, log } = require('../lib/core');
const US = require('../lib/units'); // miles, pounds (malik 2026-12-30)

async function research(video, settings) {
  const idea = video.idea;
  const system = prompts.system(settings.channel);
  // 1) Wikipedia: kaunse articles? (sasta call) → unka text
  let wikiText = '';
  try {
    const { data } = await llmJson({ kind: 'entities', system, prompt: prompts.entities({ idea }), temperature: 0.2 });
    const titles = (data.wikipedia || []).slice(0, 5);
    const texts = MOCK ? [] : await Promise.all(titles.map((t) => wikiExtract(t)));
    wikiText = texts.filter(Boolean).join('\n\n');
    log(`research: wikipedia ${titles.length} titles, ${wikiText.length} chars`);
  } catch (e) {
    log('research wiki', e.message);
  }
  // 2) AI research. Gemini/Claude dono web search ke saath (grounded); fail ho to bina search
  let out;
  try {
    out = await llmJson({ kind: 'research', system, prompt: prompts.research({ idea, wikiText, grounded: true }), grounded: true, temperature: 0.3 });
  } catch (e) {
    log('grounded research failed, plain:', e.message);
    out = await llmJson({ kind: 'research', system, prompt: prompts.research({ idea, wikiText, grounded: false }), grounded: false, temperature: 0.3 });
  }
  const d = US.deep(out.data || {});
  const facts = (d.facts || []).filter((f) => f && f.fact).map((f) => ({ fact: String(f.fact).slice(0, 400), source: String(f.source || '').slice(0, 300), confidence: ['high', 'medium', 'low'].includes(f.confidence) ? f.confidence : 'medium' }));
  const str = (x, n) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const hacks = (Array.isArray(d.hacks) ? d.hacks : []).filter((h) => h && h.name).slice(0, 16).map((h) => ({ name: str(h.name, 90), needs: (Array.isArray(h.needs) ? h.needs : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 8), steps: (Array.isArray(h.steps) ? h.steps : []).map((x) => str(x, 240)).filter(Boolean).slice(0, 6), result: str(h.result, 240), why: str(h.why, 240), product_tip: str(h.product_tip, 240), mistake: str(h.mistake, 240), safety: str(h.safety, 200), source: str(h.source, 300), confidence: ['high', 'medium', 'low'].includes(h.confidence) ? h.confidence : 'medium', myth: h.myth === true }));
  if (hacks.length + facts.length < 5) throw new Error(`Research mein sirf ${hacks.length} hacks aur ${facts.length} facts mile; topic badlein ya dobara chalayein.`);
  log(`research: ${hacks.length} hacks (${hacks.filter((h) => h.confidence === 'high').length} high), ${facts.length} facts`);
  const srcUrls = new Set([...out.sources.map((s) => s.url), ...facts.map((f) => f.source), ...hacks.map((h) => h.source)].filter((u) => /^https?:\/\//i.test(u)));
  const tc = d.title_check && typeof d.title_check === 'object' ? d.title_check : null;
  if (tc) log(`research: title ka dawa "${String(tc.claim || '').slice(0, 120)}" → ${tc.verdict || '?'}`);
  return {
    // title jo wada karta hai, kya woh sach hai? script ka plan isi se title theek karta hai
    title_check: tc ? { claim: String(tc.claim || '').slice(0, 300), verdict: ['true', 'partly', 'false'].includes(tc.verdict) ? tc.verdict : 'partly', explain: String(tc.explain || '').slice(0, 600) } : null,
    summary: String(d.summary || '').slice(0, 3000),
    hacks,
    facts,
    products: (Array.isArray(d.products) ? d.products : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 12),
    timeline: (d.timeline || []).slice(0, 25),
    people_places: (d.people_places || []).slice(0, 20),
    visual_entities: (d.visual_entities || []).slice(0, 20),
    twists: (d.twists || []).slice(0, 8),
    open_questions: (d.open_questions || []).slice(0, 8),
    // ayat / ahadith ke hawale (script ki jaanch inhe API se parkhti hai) aur kitabein (description ke "Sources")
    quran_refs: (Array.isArray(d.quran_refs) ? d.quran_refs : []).filter((q) => q && (q.ref || typeof q === 'string')).slice(0, 12).map((q) => ({ ref: String(q.ref || q).slice(0, 20), about: String(q.about || '').slice(0, 200) })),
    hadith_refs: (Array.isArray(d.hadith_refs) ? d.hadith_refs : []).filter((h) => h && h.book && h.number).slice(0, 12).map((h) => ({ book: String(h.book).slice(0, 40), number: String(h.number).slice(0, 12), about: String(h.about || '').slice(0, 200) })),
    books: (Array.isArray(d.books) ? d.books : []).map((b) => String((b && typeof b === 'object' ? b.title || b.name : b) || '').replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 8),
    sensitivity: d.sensitivity || {},
    sources: [...srcUrls].slice(0, 25),
    provider: out.model || provider(),
    wiki_chars: wikiText.length,
  };
}

module.exports = { research };
