'use strict';
/**
 * segments.js — Wild IQ ka "khaas hissa" (malik 2026-12-22: "4 5 unique chezein save ki ho, 1 1 ho sb pr lg jye, phr
 * whoi chezien wapis repeat ho"). Har lambi video mein EK segment, bari bari: quiz → guess the animal → who wins →
 * true or false → myth or fact → phir quiz. Ginti db key `segment:n` mein; script dobara likhi jaye to wohi segment
 * (video.script.segment) rehta hai, ginti nahi barhti.
 *
 * Screen par:
 *   - quiz wale 4 (quiz, animal, versus, truefalse): line.quiz = { head, q, options[2-3], answer } — awaaz sawal aur
 *     options parhti hai, phir 3 second ki khamoshi mein ulti ginti (fx.js "Q-" waqfa, captions.js quizCard), agli
 *     line ke shuru mein sahi jawab sunehra (reveal).
 *   - myth: purani mohar (TRUE / MYTH) har video mein, sirf myths wale group mein nahi.
 */
const { db } = require('./db');

// 2026-12-28 (malik: "bar bar quiz bhi long video mai aisa hona chye?" — log 1:22 se 2:37 par chhor rahe the): quiz har
// cheez par nahi, sirf TEEN dafa (pehli, beech wali, aakhri cheez). Har quiz ke baad 3 sec ki khamoshi hoti hai.
const QUIZ_MAX = 3;
const QUIZ_LINE = (example, kind) => `- ${kind}: in exactly THREE item parts (the FIRST item, the MIDDLE item and the LAST item), the line right after the announcement ("Number <n>: ...") is a quiz question that the narrator asks the viewer, and it SAYS the options aloud (example from another video: "${example}"). Give that line a "quiz" field (see below). The NEXT line starts with the answer ("The answer is ...", "It's ...") and then explains it. The right answer is a fact from the research; the wrong options are believable but clearly wrong. Never more than one quiz line in an item, never in the hook, intro, recap or outro. Every OTHER item part has NO quiz question and NO quiz field: it simply tells its facts.`;

const SEGMENTS = [
  {
    id: 'quiz',
    name: 'Wild IQ Quiz',
    head: 'WILD IQ QUIZ',
    quiz: true,
    rule: QUIZ_LINE('Quick quiz: how fast can a cheetah run? 30, 50 or 70 mph?', 'WILD IQ QUIZ') + ' The question is about a number (speed, size, weight, age, count); 3 options.',
    hook: 'In the hook, after the first line, say once: "Play along: three quiz questions are coming. Count your score."',
    outro: 'In the outro ask: "How many did you get right? Tell me your Wild IQ score in the comments."',
  },
  {
    id: 'animal',
    name: 'Guess the Animal',
    head: 'GUESS THE ANIMAL',
    quiz: true,
    rule: QUIZ_LINE('Which animal has three hearts: a squid, an octopus or a jellyfish?', 'GUESS THE ANIMAL') + ' The question gives one surprising clue and asks which animal it is; 3 animal options. Because the viewer must guess, the announcement line of each item does NOT name the animal: "Number one: The animal with three hearts." The answer line names it.',
    hook: 'In the hook, after the first line, say once: "Three times I will hide the animal. Can you guess it before I tell you?"',
    outro: 'In the outro ask: "How many of the three did you guess? Tell me in the comments."',
  },
  {
    id: 'versus',
    name: 'Who Wins?',
    head: 'WHO WINS?',
    quiz: true,
    rule: QUIZ_LINE('Who is faster: the cheetah or the greyhound?', 'WHO WINS') + ' The question compares the item\'s animal with ONE other well-known animal on one measurable thing (speed, strength of bite, size, jump, lifespan) that the research gives; exactly 2 options, the two animal names. Never a fight to the death, never blood: only a contest of numbers.',
    hook: 'In the hook, after the first line, say once: "Three match-ups are coming. Pick who you think wins."',
    outro: 'In the outro ask: "Which match-up surprised you most? Tell me in the comments."',
  },
  {
    id: 'truefalse',
    name: 'True or False?',
    head: 'TRUE OR FALSE?',
    quiz: true,
    rule: QUIZ_LINE('True or false: a snail can sleep for three years?', 'TRUE OR FALSE') + ' The question states one surprising claim about the item\'s animal and asks true or false; exactly 2 options, "TRUE" and "FALSE". Mix them: in the video some answers are true and some are false (a false claim is a common belief that the research shows is wrong).',
    hook: 'In the hook, after the first line, say once: "Three times I will ask you: true or false?"',
    outro: 'In the outro ask: "How many did you get right? Tell me your score in the comments."',
  },
  {
    id: 'myth',
    name: 'Myth or Fact?',
    head: 'MYTH OR FACT?',
    quiz: false,
    rule: '- MYTH OR FACT: every item\'s part tests one popular belief about that animal from the research (say it as a question: "Do goldfish really forget everything in 3 seconds?"), then gives the true answer. The screen shows a TRUE or MYTH stamp after it. Use only beliefs the research settles.',
    hook: 'In the hook, after the first line, say once: "Let\'s find out which animal facts are real and which are myths."',
    outro: 'In the outro ask: "Which myth did you believe? Tell me in the comments."',
  },
];

const byId = (id) => SEGMENTS.find((s) => s.id === id) || null;

/**
 * Agle segment ki bari (db ginti). Script ka purana segment ho to wohi. Db na chale to video id se (koi error nahi).
 * short: akeli Short — sirf 4 quiz wale (mohar Short mein nahi), apni alag ginti `segment:short:n`.
 */
async function forVideo(video, { store = db, short = false } = {}) {
  const list = short ? SEGMENTS.filter((x) => x.quiz) : SEGMENTS;
  const had = byId(video?.script?.segment || video?.idea?.segment);
  if (had && list.includes(had)) return had;
  const key = short ? 'segment:short:n' : 'segment:n';
  try {
    const n = Number(await store.get(key)) || 0;
    await store.set(key, n + 1);
    return list[n % list.length];
  } catch {
    const h = [...String(video?.id || '')].reduce((a, c) => a + c.charCodeAt(0), 0);
    return list[h % list.length];
  }
}

/** Akeli Short ka qaida: pehli line hi quiz (log 2 second mein faisla karte hain), doosri line jawab se shuru */
// 2026-12-23 (malik ne ants Short dekhi: sirf 32% dekhi gayi): hairani ki baat PEHLE lafzon mein, phir sawal + options
const SHORT_EXAMPLE = {
  quiz: 'Three hearts in one body! Which animal is it: a shark, an octopus or a jellyfish?',
  animal: 'Eight arms and blue blood! Guess the animal: a squid, an octopus or a crab?',
  versus: 'One of them runs 70 mph! Who is faster, the cheetah or the greyhound?',
  truefalse: 'A snail can sleep for three years! True or false?',
};
function shortRule(id) {
  const x = byId(id);
  if (!x?.quiz) return '';
  return [
    `SPECIAL SEGMENT — "${x.name}" (the channel's recurring game):`,
    `- Line 1 (section "hook") IS the quiz, at most 18 words: the surprising fact FIRST, in its first 3 to 6 words (never "Guess in 3 seconds", "Did you know" or a greeting first — viewers swipe away within two seconds), then the question with the options said aloud (example from another video: "${SHORT_EXAMPLE[x.id]}"). This one line is the exception to the 10-word hook rule. Give it a "quiz" field. The screen then shows a 3-second countdown.`,
    '- Line 2 starts with the answer ("It\'s 70 mph.", "The octopus!", "True!") and the Short goes on with how it works and the comparison.',
    `- The right answer is the Short's one fact from the research.${x.id === 'versus' ? ' Exactly 2 options, the two animal names; a contest of numbers only, never a fight.' : x.id === 'truefalse' ? ' Exactly 2 options: "TRUE" and "FALSE".' : ' Exactly 3 options: the names of three different, well-known animals that are easy to find on film (the right one is this Short\'s animal; the other two are believable but clearly wrong), 1 or 2 words each. Never numbers: the screen shows a moving clip of each option.'}`,
    '- The last line (section "outro") is ONE easy question about this animal that anyone can answer in one or two words in the comments, at most 12 words (style from another topic: "Would you swim with an octopus? Yes or no?"). Never "full video", "subscribe" or "next video".',
    '- quiz field (only on line 1): "quiz":{"q":"the question for the screen, UPPERCASE, at most 40 characters","options":["2 or 3 short options, UPPERCASE, at most 18 characters each, in the order the narrator says them"],"answer":<index of the right option, 0 = first>,"fact":"the right answer\'s key fact in 2 to 4 words, UPPERCASE, at most 22 characters, for example 3 HEARTS"}.',
  ].join('\n');
}

/**
 * Akeli Short ka ANDAZ (malik 2026-12-25: Shorts ~1,000 views par ruki hain; "andaz find kr jo ziada chal rha ho aur
 * video bhi andaz k hisab sy bny"). Dashboard ke "Create Short" mein malik chunta hai; khaali = Auto (purana raasta:
 * 4 quiz bari bari). Har andaz: us ka quiz (segment), research ka rukh (angle) aur script ka qaida (title, pehli
 * line, clips). Yeh chunao meri raye se hai: animal Shorts ki koi pakki public ranking nahi mili.
 */
const SHORT_STYLES = [
  {
    id: 'versus',
    label: 'Kaun jeetega? (do janwar ka muqabla)',
    name: 'Who Wins?',
    segment: 'versus',
    angle: 'A head-to-head: compare this animal with ONE other well-known animal on one measurable thing (speed, bite force, size, jump, lifespan). Find the real number for BOTH animals.',
    rule: [
      '- The whole Short is ONE match-up: this topic\'s animal against ONE other well-known animal, on one measurable thing from the research. A contest of numbers only, never a fight.',
      '- title: "<Animal A> vs <Animal B>: Who <Is Faster / Bites Harder / Jumps Higher>?". hook_text: "<A> VS <B>".',
      '- The body gives the number of EACH animal (one line each), names the winner clearly, then says HOW the winner does it.',
      '- Scenes show the two animals in turn: every scene names which of the two is on screen, alone, in the middle of the frame.',
      '- The last line asks who the viewer picked ("Did you pick the cheetah? Yes or no?").',
      '- versus field, at the TOP level of the JSON (next to "lines"), for the score board on screen: "versus":{"what":"what is compared, UPPERCASE, at most 16 characters (TOP SPEED, BITE FORCE, WEIGHT)","a":{"name":"first animal, UPPERCASE, at most 14 characters","value":"its number with the unit, exactly as the narration says it, at most 12 characters (70 MPH)","num":70},"b":{"name":"...","value":"...","num":45},"winner":"a or b"}. The same two animals in the same order as the quiz options, both numbers in the same unit, and the same numbers as the narration.',
    ],
  },
  {
    id: 'danger',
    label: 'Sab se khatarnak',
    name: 'Most Dangerous',
    segment: 'truefalse',
    angle: 'What makes this animal dangerous: one true, measured fact (venom strength, bite force, speed of the strike, how many people it harms a year). Real numbers from trusted sources only.',
    rule: [
      '- The Short is about what makes this animal dangerous: ONE measured fact from the research (venom, bite force, strike speed, people harmed a year).',
      '- title pattern: "Why You Should Never Touch a <Animal>" or "The Most Dangerous <Kind of Animal> on Earth" (only if the research supports "most"). hook_text: the number ("ONE BITE: 100 PEOPLE").',
      '- Calm and factual: no gore, no attack on a person, no kill. Scenes show the animal doing common things (moving, resting, looking around) and its dangerous body part up close.',
      '- One line says how people stay safe (keep away, never touch); never a how-to for handling the animal.',
    ],
  },
  {
    id: 'baby',
    label: 'Cute bachay',
    name: 'Cute Babies',
    segment: 'animal',
    angle: 'The BABY of this animal: one true, surprising fact about the young (its size at birth, what it is called, how fast it grows, how its mother carries or feeds it).',
    rule: [
      '- The Short is about the BABY of this animal: ONE surprising fact about the young from the research (size at birth, its name, how fast it grows, how its mother cares for it).',
      '- title pattern: "Baby <Animals> Are Born <fact>" or "Why Baby <Animals> <do this>". hook_text names the baby ("A BABY THE SIZE OF A BEAN").',
      '- Warm, gentle tone (mood "calm" or "curious"). Every scene shows a baby or young animal, or a mother with her young: write "baby" or "young" in each scene.',
      '- The last line is a feeling question ("Would you cuddle one? Yes or no?").',
    ],
  },
  {
    id: 'pets',
    label: 'Paltu: kutta / billi',
    name: 'Pets Explained',
    segment: 'truefalse',
    angle: 'A pet animal (dog, cat, or the pet named in the topic): the true reason behind ONE everyday thing it does, from vets or animal-behaviour researchers.',
    rule: [
      '- The Short explains ONE everyday thing a pet does (a dog or a cat, or the pet in the topic) with its true reason from the research.',
      '- Speak to the owner: "your dog", "your cat". title pattern: "Why Does Your <Cat / Dog> <do this>?". hook_text: the behaviour ("WHY CATS KNEAD YOU").',
      '- Scenes show that pet at home doing this exact thing or an ordinary thing (sitting, looking at the camera, walking, playing).',
      '- No medical or feeding advice. The last line asks about the viewer\'s own pet ("Does your cat do this? Yes or no?").',
    ],
  },
  {
    id: 'weird',
    label: 'Ajeeb janwar',
    name: 'Weird Animals',
    segment: 'animal',
    angle: 'The strangest true thing about this animal: an odd body part or ability that sounds made up but is real.',
    rule: [
      '- The Short is about ONE strange body part or ability of this animal that sounds made up but is true in the research.',
      '- title pattern: "This Animal Has <strange thing>" or "The <Animal> That <strange ability>". hook_text: the strange thing itself ("IT HAS 3 HEARTS").',
      '- Scenes show that body part or the animal up close. Say plainly that it is real ("Yes, this is real.") once, in the body.',
    ],
  },
  {
    id: 'record',
    label: 'Record (sab se tez / bara)',
    name: 'Animal Records',
    segment: 'quiz',
    angle: 'A record: in what measurable thing is this animal the fastest, biggest, smallest, loudest, strongest or longest-living? The exact number and what it is compared with.',
    rule: [
      '- The Short is about ONE record this animal holds in the research (fastest, biggest, smallest, loudest, strongest, longest-living), with its exact number.',
      '- title pattern: "The <Fastest / Loudest / Strongest> <Kind of Animal> on Earth". hook_text: the number ("242 MPH DIVE").',
      '- The payoff compares the number with something from daily life (a car, a house, a person). Say "the fastest" only if the research says so; else "one of the fastest".',
    ],
  },
];
const styleById = (id) => SHORT_STYLES.find((s) => s.id === id) || null;
/** Dashboard / API: chunne ki fehrist (Auto ke baghair) */
const styleList = () => SHORT_STYLES.map((s) => ({ id: s.id, label: s.label, name: s.name }));
/**
 * Topic dekh kar andaz khud (malik 2026-12-30: "ya bhi auto select hona chye us k hisab sy" — "Lion Roars" par pichhli
 * dafa ka "Cute bachay" chuna hua tha). Upar se pehla jo mile; phir category; warna '' = Auto. Dashboard yahi qaide
 * /api/state se le kar chalata hai (app.js guessStyle), robot ki khud ki Short styleFor se.
 */
const STYLE_RULES = [
  ['versus', '\\bvs?\\b|\\bversus\\b|\\bwho (?:wins|would win|is (?:the )?\\w+er\\b)|\\bbeat an? '],
  ['pets', '\\byour (?:dog|cat|pet)|^(?:why |how )?(?:do |does )?(?:pet |house ?)?(?:dogs?|cats?)\\b|\\b(?:pets?|pupp(?:y|ies)|kittens?|hamsters?)\\b'],
  ['baby', '\\b(?:bab(?:y|ies)|cubs?|calf|calves|chicks?|joeys?|newborns?|hatchlings?|born|mothers?)\\b'],
  ['danger', '\\b(?:dangerous|deadl(?:y|iest)|venom\\w*|poison\\w*|toxic|kills?|killers?|attacks?)\\b|\\bnever (?:touch|swim|go near|run)\\b'],
  ['record', '\\b(?:fast|bigg|larg|strong|loud|tall|heavi|long|small|high|deep|quick|smart)est\\b|\\bhow (?:far|fast|big|strong|loud|high|tall|heavy|long|deep|much|many)\\b|\\b(?:records?|top speed|bite force|roars?|mph|km/h|weighs?)\\b|\\b(?:fast|bigg|larg|strong|loud|tall|heavi|long|high|deep)er than\\b'],
  ['weird', '^(?:why|how)\\b|\\b(?:weird|strange|odd|secret|hearts?|blood|brains?|eyes?|tongues?|skin|teeth|tooth|sweat|freez\\w*|glow\\w*|see in the dark)\\b'],
];
const STYLE_GROUPS = { versus: 'versus', danger: 'danger', records: 'record', cute: 'baby' };
function styleFor(idea) {
  const t = String(idea?.title_en || idea?.title_roman || '').toLowerCase().trim();
  return (STYLE_RULES.find(([, re]) => new RegExp(re, 'i').test(t)) || [])[0] || STYLE_GROUPS[idea?.category] || '';
}
/** Naye Short ke idea par andaz: us ka quiz aur research ka rukh. Andaz na ho (Auto) to idea waisa hi. */
function withStyle(idea, id) {
  const st = styleById(id);
  if (!st || !idea) return idea;
  return { ...idea, style: st.id, segment: st.segment, angle: [idea.angle, st.angle].filter(Boolean).join(' ') };
}
/**
 * "Kaun jeetega?" ka score board (malik 2026-12-28: "video mai kch aisa add kro jis sy frk pry, sbka aik he style").
 * AI ke "versus" field ka saaf roop, ya null: do naam, do number (ek hi paimana), jeetne wala. Screen par
 * captions.js versusBoard banata hai. Field na ho ya adhoora ho to board nahi banta (Short phir bhi banti hai).
 */
function cleanVersus(x) {
  if (!x || typeof x !== 'object') return null;
  const side = (o) => {
    const name = up(o?.name, 14);
    const value = up(o?.value, 12);
    const num = Number(o?.num);
    return name.length >= 2 && value && Number.isFinite(num) && num > 0 ? { name, value, num } : null;
  };
  const a = side(x.a);
  const b = side(x.b);
  if (!a || !b || a.name === b.name) return null;
  const w = String(x.winner || '').trim().toLowerCase();
  const winner = w === 'a' || w === 'b' ? w : up(x.winner, 14) === a.name ? 'a' : up(x.winner, 14) === b.name ? 'b' : a.num >= b.num ? 'a' : 'b';
  return { what: up(x.what, 16), a, b, winner };
}

/** Script ke sawal ka hissa (prompts.shortScript) */
function styleRule(id) {
  const st = styleById(id);
  if (!st) return '';
  return [`THIS SHORT'S STYLE — "${st.name}" (the owner chose it; the title, the first line, the scenes and the quiz all follow it; only facts from the research):`, ...st.rule].join('\n');
}

/** Prompt ka hissa: segment ka qaida + hook / outro ki line + quiz field ki shakal */
function promptRule(id) {
  const s = byId(id);
  if (!s) return '';
  return [
    `THIS VIDEO'S SPECIAL SEGMENT — "${s.name}" (the channel's recurring game; it makes viewers play along):`,
    s.rule,
    `- ${s.hook}`,
    `- ${s.outro}`,
    s.quiz ? `- quiz field (only on the quiz line): "quiz":{"q":"the question for the screen, UPPERCASE, at most 40 characters","options":["2 or 3 short options, UPPERCASE, at most 18 characters each, in the order the narrator says them"],"answer":<index of the right option, 0 = first>}. Every other line has no quiz field.` : '',
  ].filter(Boolean).join('\n');
}

const up = (x, max) => String(x || '').replace(/[^\x20-\x7E]/g, '').replace(/[{}\\]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max).trim();

/** AI ke quiz field ka saaf roop, ya null (2-3 options, jawab unhi mein se) */
function cleanQuiz(x, head = 'WILD IQ QUIZ') {
  if (!x || typeof x !== 'object') return null;
  const q = up(x.q, 44);
  const options = (Array.isArray(x.options) ? x.options : []).map((o) => up(o, 20)).filter(Boolean);
  // jawab: number (0 = pehla); AI kabhi lafz ("OCTOPUS") ya harf ("B") de deta hai — woh bhi qubool
  const rawA = String(x.answer ?? '').trim();
  let answer = typeof x.answer === 'number' ? x.answer : /^\d+$/.test(rawA) ? Number(rawA) : NaN;
  if (!Number.isInteger(answer)) {
    const a = up(rawA, 20);
    answer = options.indexOf(a) >= 0 ? options.indexOf(a) : /^[ABC]$/.test(a) ? 'ABC'.indexOf(a) : NaN;
  }
  if (q.length < 3 || options.length < 2 || options.length > 3 || new Set(options).size !== options.length) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  const fact = up(x.fact, 24); // sahi jawab ki chhoti baat ("3 HEARTS"): jawab ke saath screen par (captions.js quizPanels)
  return { head: up(head, 24) || 'WILD IQ QUIZ', q, options, answer, ...(fact.length >= 3 ? { fact } : {}) };
}

/** Dashboard (Today): agle 3 segment lambi video aur akeli Short ke — sirf parhna, ginti nahi barhti */
async function upcoming({ store = db } = {}) {
  const next = async (key, list) => {
    const n = Number(await store.get(key).catch(() => 0)) || 0;
    return [0, 1, 2].map((k) => list[(n + k) % list.length].name);
  };
  return { long: await next('segment:n', SEGMENTS), short: await next('segment:short:n', SEGMENTS.filter((x) => x.quiz)), names: Object.fromEntries(SEGMENTS.map((x) => [x.id, x.name])), styles: styleList(), style_rules: STYLE_RULES, style_groups: STYLE_GROUPS };
}

module.exports = { SEGMENTS, QUIZ_MAX, SHORT_STYLES, byId, styleById, styleList, styleFor, STYLE_RULES, STYLE_GROUPS, withStyle, styleRule, cleanVersus, forVideo, promptRule, shortRule, cleanQuiz, upcoming };
