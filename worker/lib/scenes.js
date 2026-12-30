'use strict';
/**
 * scenes.js — what a script line shows, and what the AI's eye accepts (Wild IQ; written 2026-12-21 for life hacks,
 * moved to wildlife footage 2026-12-22). Words only: no
 * network, no storage (those are in steps/visuals.js).
 *
 * Hacky Tips shows real, moving footage of hands doing ordinary things at home (owner, 2026-12-20: "video mein saare
 * clips honge, images nahi"). The rules of the engine this was copied from (no people, old times, painted look) do
 * not apply here and are gone. The rules now:
 *   - clean (sanitize): the writer's scene sentence, made safe for a stock search and an AI model — plain ASCII, and
 *     any part that asks for writing / logos, something unsafe (flames, gas, wiring, medicine, weapons, blood) or
 *     something immodest is cut. An AI model draws whatever is named, so a banned thing is never named at all.
 *     Hands and ordinary people doing the task are fine.
 *   - look (styleOf): one look for every AI picture — a bright, clean, real home, close-up, daylight. AI pictures are
 *     only the first frame of an AI clip (and thumbnails); a still picture is never a shot of the video.
 *   - plan (planLine): every line is a 'scene'.
 *   - the AI's eye (visionPrompt / readVerdicts): every clip is shown to Gemini (4 frames) before it is used. It fails
 *     what would hurt the channel: a watermark or someone else's video, a brand as the subject, unsafe or immodest
 *     things, AI deformities, and footage that does not show what the line says ("fit").
 * Names kept from the old engine so that callers do not change: holy (always false), era ('present'), place ('').
 */
const { hash } = require('./core');

const list = (s) => s.split(' ').filter(Boolean);
const rx = (words) => new RegExp(`\\b(?:${words.map((w) => w.replace(/_/g, '[\\s-]+')).join('|')})\\b`, 'i');

// Writing: the word itself is taken out ("typing a text message" stays a scene). Unsafe / immodest: the whole part of
// the sentence that names it is cut, the rest stays.
const WRITING = rx(list('text texts caption captions subtitle subtitles logo logos watermark watermarks lettering headline headlines slogan slogans typography title_card word_art'));
const UNSAFE = rx(list('flame flames fire fires burning blowtorch cigarette_lighter lighter_flame matchstick matchsticks lit_candle gas_stove gas_cylinder gas_pipe gas_line bare_wire bare_wires exposed_wires wiring open_socket fuse_box pill pills medicine medicines syringe syringes injection gun guns weapon weapons blood bloody wound wounds injury injuries bleach_and brake_line airbag carcass carcasses gore killing kill_shot dead_animal dead_animals roadkill poacher poachers poaching hunting_rifle trophy_hunt'));
const IMMODEST = rx(list('bikini swimsuit lingerie underwear naked nude shirtless sexy kiss kissing alcohol wine beer whisky vodka cocktail cigarette cigarettes smoking vape vaping casino gambling'));
const NEVER = [UNSAFE, IMMODEST];
// people words: only the strict retry of an AI picture leaves them out (AI hands are what the eye fails most)
const PEOPLE = /\b(?:(?:a|an|the|two|some)\s+)?(?:(?:young|old|smiling|happy)\s+)?(?:woman|women|man|men|person|people|girl|boy|child|children|kid|kids|someone|hands?|fingers?|fingertips?)(?:'s)?\b/gi;
const STOP = new Set(list('a an the of on in at to with and or for from into onto over under by its their his her your my this that these those is are being'));

const ascii = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘`]/g, "'").replace(/[^\x20-\x7E]+/g, ' ');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').trim();
const words = (s) => String(s || '').toLowerCase().match(/[a-z][a-z'-]*/g) || [];
const content = (s) => words(s).filter((w) => !STOP.has(w));

/**
 * The scene sentence → a safe sentence for the stock search and the AI model ('' when nothing usable is left).
 * strict: the second try of an AI picture — the things only, no people. (holy / old are accepted and ignored: old callers.)
 */
function sanitize(scene, { strict = false } = {}) {
  const s = squash(ascii(scene).replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/["<>{}\\]/g, ' ')).slice(0, 320);
  let parts = s.split(/[.;:!?]+|,\s*|\s+(?:while|and then|then)\s+/i).map(squash).filter(Boolean);
  parts = parts.filter((p) => !NEVER.some((re) => re.test(p))).map((p) => squash(p.replace(new RegExp(WRITING.source, 'gi'), ' '))).filter(Boolean);
  if (strict) parts = parts.map((p) => squash(p.replace(PEOPLE, ' ').replace(/^(?:close-?up of|of|with|and)\s+/i, ''))).filter(Boolean);
  let out = squash(parts.join(', ')).replace(/^[,\s]+|[,\s]+$/g, '');
  if (content(out).length < 2) return '';
  if (strict) out = `Close-up of ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** A search term from the scene itself (when the AI gave no search terms): its first content words */
function queryOf(scene, n = 3) {
  const skip = new Set(['close-up', 'closeup', 'close', 'up', 'view', 'shot', 'bright', 'clean', 'white', 'soft', 'light', 'daylight', 'morning', 'natural', 'hand', 'hands', 'fingers', 'half', 'few', 'everyday', 'things', 'next']);
  return content(sanitize(scene)).filter((w) => !skip.has(w)).slice(0, n).join(' ');
}

// When a line has no usable scene: a wide wildlife / nature shot
const FALLBACK_SCENES = [
  'A herd of elephants walking across golden savanna grass at sunset',
  'Sunlight shining through a green rainforest canopy with birds flying',
  'A sea turtle swimming slowly over a bright coral reef in clear blue water',
];
// "Replace clip" of an AI picture: a new view every time
const VIEWS = ['seen from a slightly higher angle', 'seen from the side', 'a little closer', 'in a wider shot of its habitat', 'seen at eye level'];

/* ------------------------------------------------------------------ look */

const LOOK = 'Realistic wildlife photo, the animal in its natural habitat, natural light, sharp detail, true colours, telephoto lens, shallow depth of field, the look of a nature documentary.';
/** Kept for old callers: this channel is always today */
const eraOf = () => ({ id: 'present', text: 'the present day', old: false });
/** One look sentence for every AI picture of every video */
const styleOf = () => `Set in the present day. ${LOOK}`;
const oldOfStyle = () => false;
const eraOfStyle = (style) => (/^Set in (.+?)\. /.exec(String(style || '')) || [])[1] || '';

const end = (s) => String(s || '').trim().replace(/[.,;\s]+$/, '');
/** The AI model's prompt: the safe scene + a view (variant) + the look. variant: '' | 'second' | 1, 2… (VIEWS) | 'strict' */
function promptOf(scene, style, variant = '') {
  const v = variant === 'second' ? 'seen from a different angle' : variant === 'strict' ? 'simple and uncluttered' : typeof variant === 'number' && variant > 0 ? VIEWS[(variant - 1) % VIEWS.length] : '';
  return `${end(scene)}${v ? `, ${v}` : ''}. ${style}`;
}

/* ------------------------------------------------------------------ the line's plan */

/**
 * What a line shows: { id, type: 'scene', holy: false, scene (safe), raw, place: '', ref: '', shots: [], sig }.
 * sig: the line's mark — when the scene changes ("Edit line", "Rewrite script") the old clip does not stay on it.
 */
function planLine(line, { i = 0 } = {}) {
  const v = line?.visual || {};
  const raw = String(v.scene || v.query || '').trim();
  const scene = sanitize(raw) || FALLBACK_SCENES[i % FALLBACK_SCENES.length];
  const p = { id: line?.id, type: 'scene', holy: false, scene, raw, place: '', ref: '', shots: [] };
  p.sig = hash(`${p.type}|${p.holy}|${p.raw}|${p.place}|${p.ref}`);
  return p;
}
const isHoly = () => false;
const ayahRef = () => '';

/* ------------------------------------------------------------------ the AI's eye (vision) */

const VISION_SYSTEM = 'You check video clips and pictures for an English animal-facts YouTube channel before they are used in a video. The channel earns from ads and uses only its own licensed footage, so a watermark, a brand shown as the subject, gore or anything unsafe or immodest, or footage that does not show the animal the narration is about must fail. When in doubt, fail it. Reply with JSON only.';
const WHY = ['watermark', 'text', 'brand', 'unsafe', 'immodest', 'famous', 'child', 'body', 'cartoon', 'quality', 'fit'];

/**
 * The question. items: [{ clip: 'stock' | 'ai' | '' (an AI picture), scene, gist, q, loose }]
 * A clip arrives as 4 frames of the part the video will show, in one 2x2 picture. loose: the clip came from the wide
 * search of the line (its room or activity) — it only has to suit the line, not show the exact action.
 */
function visionPrompt(items) {
  const rows = items.map((x, n) => {
    const kind = x.clip === 'stock' ? `STOCK CLIP${x.loose ? ' · LOOSE' : ''} (4 frames of one real video in a 2x2 grid: judge every frame)` : x.clip === 'ai' ? 'AI CLIP (4 frames of one AI video in a 2x2 grid: judge every frame)' : 'AI PICTURE';
    const about = String(x.gist || x.scene || '').slice(0, 160);
    return `${n} — ${kind}${x.must ? `. MUST SHOW: ${String(x.must).slice(0, 160)}` : about ? `. The line shows: ${about}` : ''}`;
  });
  const must = items.some((x) => x.must); // akeli Short (lib/actionfit.js): jo line kehti hai wohi nazar aaye
  return [
    'Look at each picture (numbered from 0, in the order given below) and decide if it may be used. It FAILS if any of these is true:',
    '- watermark: a stock-site watermark, a channel logo, a username or handle, burnt-in subtitles or captions, or the frame of another app or video (TikTok, Reels, YouTube, a TV broadcast) — anything showing that this is someone else\'s published video.',
    '- text: big readable words are the main thing in the frame (a title card, a slide, a poster filling the frame). Small real-world writing is fine: a product label in the background, a book spine, a keyboard, a phone screen.',
    '- brand: a brand logo or branded packaging is the subject of the shot and clearly readable. Plain, turned-away or far-away packaging is fine.',
    '- unsafe: blood, a kill, a carcass or an injured or dead animal; an animal in distress, in a small cage or kept badly; a person touching, feeding, riding or teasing a wild animal; weapons or hunting; fire; anybody doing something that could hurt them.',
    '- immodest: nudity, underwear or swimwear, sexual content, alcohol, smoking or vaping, gambling.',
    '- famous: a recognisable public figure, or footage of a film, TV show, sports broadcast, news report, music video or video game.',
    '- child: a child is the main subject of the shot.',
    '- body: (AI PICTURE or AI CLIP) deformed, extra or missing fingers or limbs, melted or impossible objects; on an AI CLIP also shapes that change between the frames.',
    '- cartoon: (STOCK CLIP) an animation, cartoon, drawing or 3D render instead of real camera footage.',
    '- quality: very dark, blurred or shaky, black bars, or a small picture inside a frame.',
    // fit phir sakht (2026-12-21, malik: "clips match ni kr rhy", "videos aisi bnani usko sai hack smjh aye"). Ab
    // lib/clipfit.js awaaz se PEHLE isi aankh se clips dekhta hai aur na milne par line / poora hack badalta hai,
    // is liye sakht qaida video ko rokta nahi.
    '- fit: the viewer must see the animal the line is about. The footage PASSES only when it clearly shows the line\'s animal (the right species, or a very close one: any shark for "sharks", a leopard is NOT a cheetah), best when it does what the line says (hunting, flying, swimming, sleeping). It FAILS when that animal is missing, when a different animal is shown, or when only the habitat is shown on a line about the animal. A line that names no animal (a greeting, the hook, a summary, subscribe) passes with nature footage of the same kind of habitat or animal group. A LOOSE clip is judged exactly the same way: the animal must be in it.',
    ...(must ? ['- A picture with MUST SHOW fails as "fit" unless the frames clearly show exactly that. The same animal only resting, lying, coiled or moving along is not enough.'] : []),
    'People are not needed: an animal clip passes without them; a wildlife guide or scientist far away is fine. Also say whether a person\'s face is clearly visible ("people": true or false).',
    `Return {"verdicts":[{"n":0,"ok":true,"why":"","people":false}]} with one entry for every picture, in order. "why" is one of: ${WHY.join(', ')} — empty when ok.`,
    '',
    'Pictures:',
    ...rows,
  ].join('\n');
}

/** The answer → one verdict per picture { ok, why, people } (null when no answer came for it) */
function readVerdicts(data, n) {
  const out = new Array(n).fill(null);
  const got = Array.isArray(data?.verdicts) ? data.verdicts : Array.isArray(data) ? data : [];
  got.forEach((v, k) => {
    const i = v?.n != null && v.n !== '' && Number.isInteger(Number(v.n)) ? Number(v.n) : k;
    if (i < 0 || i >= n || out[i]) return;
    const why = String(v?.why || '').toLowerCase().trim();
    const ok = v?.ok === true && !why;
    out[i] = { ok, why: ok ? '' : WHY.find((w) => why.includes(w)) || why.slice(0, 20) || 'rad', people: v?.people === true };
  });
  return out;
}

module.exports = { sanitize, queryOf, isHoly, styleOf, eraOf, oldOfStyle, eraOfStyle, promptOf, planLine, ayahRef, visionPrompt, readVerdicts, VISION_SYSTEM, FALLBACK_SCENES, VIEWS, LOOK, WHY };
