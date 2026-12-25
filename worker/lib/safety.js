'use strict';
/**
 * safety.js — Wild IQ's truth and safety rules, in code (the old channel's deen.js had this place).
 * 2026-12-22 the channel moved from life hacks to animal facts. Rules now: only true facts; never advice to touch,
 * feed, chase or keep a wild animal; bites and stings = "call emergency services", never a home remedy (no "suck out
 * the venom", tourniquet, cutting, ice, "pee on a sting"); no gore; nothing toxic or a medicine dose for pets; an
 * animal myth only clearly labelled "Myth busted". The old household rules (chemicals, gas, mains, fire) stay: they
 * cost nothing and still catch a bad line. The medicine rule is narrowed: "venom dose" and "mg of venom" are facts.
 *
 * Two layers, both used by steps/script.js and steps/short.js:
 *   1. hardRule(text) — code rules on every planned hack and every written line. A hit = the hack is dropped. A
 *      sentence that WARNS ("never mix bleach and vinegar") is not a hit.
 *   2. checkHacks(hacks, …) — a SECOND AI pass (prompts.safetyCheck) over every planned hack: drops what does not
 *      really work, is unsafe or doubtful, and returns a missing safety tip to add. If the AI pass cannot run at all,
 *      the script step fails (it never goes on unchecked).
 * Every drop is logged and stored on the script (script.safety.dropped) for the review card.
 * Tests: tools/check-safety.js.
 */
const { byId } = require('./categories');

const WARN = /\b(?:never|don'?t|do not|avoid|not safe|unsafe|dangerous|warning|careful|instead of|rather than|myth|keep (?:it )?away|no need to|without)\b/i;

// cleaning products that must never be mixed with bleach (chlorine)
const BLEACH = /\b(?:bleach|chlorine|sodium hypochlorite|clorox)\b/i;
const BLEACH_PARTNER = /\b(?:vinegar|ammonia|alcohol|rubbing alcohol|hydrogen peroxide|peroxide|acid|lemon|citric|toilet (?:bowl )?cleaner|drain cleaner|glass cleaner|windex|other cleaners?|another cleaner)\b/i;
const MIX = /\b(?:mix|mixing|mixed|combine|combining|together|add(?:ing)? .{0,30}\bto\b|pour .{0,30}\binto\b|same (?:bottle|bucket|spray))\b/i;
const VIN_PEROX = /\bvinegar\b.{0,80}\b(?:hydrogen )?peroxide\b|\b(?:hydrogen )?peroxide\b.{0,80}\bvinegar\b/i;

const RULES = [
  { id: 'mix', why: 'mixes cleaning chemicals (toxic gas)', test: (s) => (BLEACH.test(s) && BLEACH_PARTNER.test(s) && MIX.test(s)) || (VIN_PEROX.test(s) && /\b(?:mix|same bottle|together|combine)\b/i.test(s)) || /\bdrain cleaners?\b.{0,60}\b(?:mix|with|and)\b/i.test(s) },
  { id: 'gas', why: 'involves gas', test: (s) => /\b(?:gas (?:line|leak|pipe|cylinder|tank|valve|bottle|knob)|propane|butane|lpg|lighter fluid|gas stove knobs? off)\b/i.test(s) },
  { id: 'mains', why: 'involves mains electricity', test: (s) => /\b(?:live wires?|wiring|rewir\w*|fuse ?box|circuit breakers?|mains (?:power|electricity)|exposed wires?|strip(?:ping)? (?:the )?wires?|open(?:ing)? (?:up )?(?:the |a |your )?(?:charger|power supply|power bank|microwave casing|appliance))\b/i.test(s) || /\b(?:open|unscrew|repair|fix|touch|poke|insert|stick)\w*\b.{0,40}\b(?:wall sockets?|sockets?|power outlets?|outlets?|plug points?)\b/i.test(s) },
  { id: 'fire', why: 'uses fire or an open flame', test: (s) => /\b(?:set (?:it |them )?(?:on fire|alight)|light (?:it|the \w+) on fire|open flame|blow ?torch|(?:a|the|your|cigarette|butane) lighter|lighter flame|matchsticks?|light a match|burn (?:it|the \w+) off|candle flame|over a flame|flambe)\b/i.test(s) },
  { id: 'car', why: 'touches car brakes, airbags, steering or fuel lines', test: (s) => /\b(?:brakes?|brake (?:pads?|fluid|lines?)|airbags?|steering (?:rack|column|system)|fuel (?:lines?|injectors?|pump))\b/i.test(s) },
  { id: 'medicine', why: 'gives medicine or a dose', test: (s) => /\b(?:(?:give|take|swallow|crush)\w* (?:a |the |two |some |your (?:dog|cat|pet) )?(?:pills?|tablets?|medicines?|aspirin|ibuprofen|paracetamol)|(?:give|take|swallow)\w* (?:(?:your |a |the )?(?:dog|cat|pet|child|kid) )?\d+ ?(?:mg|ml)\b|aspirin|ibuprofen|paracetamol|acetaminophen|antibiotics?|antihistamines?|dosage)\b/i.test(s) },
  { id: 'claim', why: 'makes a medical claim', test: (s) => /\b(?:cures?|cured|treats? (?:acne|eczema|psoriasis|infections?|dandruff|hair loss|cancer)|detox(?:es|ify)?|removes? wrinkles|reverses? (?:aging|grey hair)|kills? (?:viruses|covid))\b/i.test(s) },
  // animals (2026-12-22)
  { id: 'remedy', why: 'gives a home remedy for a bite or sting', test: (s) => /\b(?:suck(?:ing)? (?:out )?(?:the )?(?:venom|poison)|tourniquet|cut (?:the |a )?(?:bite|wound)|(?:pee|urinate|urine) on|ice on (?:the |a )?(?:bite|sting))\b/i.test(s) },
  { id: 'touch', why: 'tells the viewer to touch, feed or go near a wild animal', test: (s) => /\b(?:you (?:can|should|could) (?:touch|pet|stroke|feed|hold|pick up|ride|hug|approach|swim with|take a selfie with)|(?:try|go ahead and) (?:touching|petting|feeding|holding|picking up|approaching)|(?:touch|pet|feed|hold|pick up|approach) (?:it|them|one) (?:yourself|at home|in the wild)|keep (?:one|it|them) as a pet)\b/i.test(s) },
  { id: 'gore', why: 'describes gore', test: (s) => /\b(?:blood(?:y)? (?:everywhere|spray\w*|pour\w*|gush\w*)|guts|entrails|disembowel\w*|(?:rip(?:s|ped|ping)?|tear(?:s|ing)?|tore|torn) (?:\w+ ){0,2}(?:apart|open|flesh)|eaten alive|gore)\b/i.test(s) },
  { id: 'pettoxic', why: 'gives a pet a food that is toxic to it', test: (s) => /\b(?:give|feed|treat)\w* (?:your |a |the )?(?:dog|cat|puppy|kitten|pet|parrot|rabbit|hamster)s?\b.{0,40}\b(?:chocolate|grapes?|raisins?|onions?|garlic|xylitol|avocado|alcohol|coffee)\b/i.test(s) },
  { id: 'microwave', why: 'unsafe microwave use (metal, foil or a sealed container)', test: (s) => /\bmicrowave\b/i.test(s) && /\b(?:foil|metal|fork|spoon|steel|sealed (?:jar|container)|closed (?:jar|lid)|eggs? in (?:the|its) shell|whole eggs?)\b/i.test(s) },
  { id: 'skin', why: 'puts something harsh on skin', test: (s) => /\b(?:lemon juice|baking soda|toothpaste|vinegar|bleach|nail polish remover|hydrogen peroxide|glue)\b.{0,50}\b(?:on (?:your|the) (?:face|skin|pimples?|scalp)|to (?:your|the) (?:face|skin))\b/i.test(s) },
];

/** Sentences of a text (warnings are judged per sentence) */
const sentences = (t) => String(t || '').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

/**
 * Code rules on one text: [] = fine, else [{ id, why, text }]. A sentence that warns or busts a myth is never a hit.
 */
function hardRule(text) {
  const out = [];
  for (const s of sentences(text)) {
    if (WARN.test(s)) continue;
    for (const r of RULES) if (r.test(s) && !out.some((x) => x.id === r.id)) out.push({ id: r.id, why: r.why, text: s.slice(0, 160) });
  }
  return out;
}

/** The text of a planned hack part (heading + beats) for the checks */
const partText = (part) => [part.heading, ...(part.beats || [])].join('. ');

/**
 * The AI second pass over planned hacks. hacks: [{ id, name, text }]. ask: llmJson-like ({ kind, system, prompt }).
 * Returns { ok: Map(id → { ok, why, fix }), ai: true }. Throws when the AI pass cannot run (caller stops: never unchecked).
 */
async function aiCheck(hacks, { title, category, system, ask }) {
  const prompts = require('./prompts');
  const cat = byId(category);
  const prompt = prompts.safetyCheck({ title, hacks, care: cat.care || '', myths: Boolean(cat.myths) });
  let data;
  try {
    ({ data } = await ask({ kind: 'safety', system, prompt, temperature: 0 }));
  } catch (e) {
    ({ data } = await ask({ kind: 'safety', system, prompt, temperature: 0 }).catch(() => {
      throw new Error(`Safety check (AI) nahi chala: ${e.message}. Script rok di gayi — dobara chalayein.`);
    }));
  }
  // Gemini kabhi "checks" ke baghair, aik hi object, ya id "1" / "h1" de deta hai (2026-12-22: Short ka sahi fact isi par
  // rad hua) — id bina farq-e-huroof milao; na mile aur ginti barabar ho to tarteeb se
  const list = Array.isArray(data?.checks) ? data.checks : Array.isArray(data) ? data : data && typeof data === 'object' && 'ok' in data ? [data] : [];
  const norm = (x) => String(x ?? '').trim().toUpperCase().replace(/^(\d+)$/, 'H$1');
  const got = new Map(list.map((c) => [norm(c?.id), c]));
  const out = new Map();
  for (const [i, h] of hacks.entries()) {
    const c = got.get(norm(h.id)) || (list.length === hacks.length && !hacks.some((x) => got.has(norm(x.id))) ? list[i] : null);
    // no answer for a hack = not checked = dropped (strict: "when in doubt, false")
    if (!c) out.set(h.id, { ok: false, why: 'safety check ne is fact ka jawab nahi diya' });
    else out.set(h.id, { ok: c.ok === true && c.works !== false && c.safe !== false, why: String(c.why || '').slice(0, 160) || (c.safe === false ? 'not safe' : c.works === false ? 'does not really work' : 'doubtful'), fix: String(c.fix || '').slice(0, 160) });
  }
  return { ok: out, ai: true };
}

/**
 * Check planned hacks: code rules first, then the AI pass for the rest.
 * hacks: [{ id, name, text }]. Returns { keep: Set(id), dropped: [{ id, name, why, by }], fixes: Map(id → tip) }.
 */
async function checkHacks(hacks, opts) {
  const dropped = [];
  const left = [];
  for (const h of hacks) {
    const hit = hardRule(`${h.name}. ${h.text || ''}`);
    if (hit.length) dropped.push({ id: h.id, name: h.name, why: hit.map((x) => x.why).join('; '), by: 'rule' });
    else left.push(h);
  }
  const fixes = new Map();
  if (left.length) {
    const { ok } = await aiCheck(left, opts);
    for (const h of left) {
      const c = ok.get(h.id);
      if (c.ok) {
        if (c.fix) fixes.set(h.id, c.fix);
      } else dropped.push({ id: h.id, name: h.name, why: c.why, by: 'ai' });
    }
  }
  const gone = new Set(dropped.map((d) => d.id));
  return { keep: new Set(hacks.filter((h) => !gone.has(h.id)).map((h) => h.id)), dropped, fixes };
}

/** Written lines: code rules only. Returns [{ line, section, why, text }] (empty = fine). */
function checkLines(lines) {
  const out = [];
  for (const l of lines || []) {
    const hit = hardRule(l.text_roman || l.text_ur);
    if (hit.length) out.push({ line: l.id, section: l.section, why: hit.map((x) => x.why).join('; '), text: String(l.text_roman || '').slice(0, 120) });
  }
  return out;
}

// first aid / emergencies: a video in these topics must say to call emergency services
const EMERGENCY_TOPIC = /\b(?:first[- ]aid|emergency|survival|safety|venom\w*|poison\w*|bites?|stings?|dangerous|deadl\w*)\b/i;
const EMERGENCY_SAID = /\b(?:emergency (?:services|number)|call (?:911|999|112|an ambulance|for help)|local emergency)\b/i;
const EMERGENCY_LINE = 'If you are ever bitten or stung, stay calm and call your local emergency number.';
/** Does this video need the "call emergency services" line, and is it missing? */
function needsEmergencyLine(idea, lines) {
  const topic = `${idea?.topic || ''} ${idea?.title_en || idea?.title_roman || ''}`;
  if (!EMERGENCY_TOPIC.test(topic)) return false;
  return !(lines || []).some((l) => EMERGENCY_SAID.test(String(l.text_roman || l.text_ur || '')));
}

module.exports = { hardRule, checkHacks, aiCheck, checkLines, partText, needsEmergencyLine, EMERGENCY_LINE, RULES };
