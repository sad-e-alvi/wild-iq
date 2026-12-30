'use strict';
/**
 * prompts.js — what we ask the AI. Every line here decides the channel's quality. Output is always JSON.
 *
 * Wild IQ is an ENGLISH animal-facts channel for a worldwide audience (owner, 2026-12-22, moved from life hacks):
 * simple, global English; every video a numbered list of true, surprising animal facts, shown with real wildlife
 * footage. Truth and respect first (lib/safety.js enforces the rules in code too): only facts from reliable sources;
 * never advice to touch, feed, chase or keep a wild animal; no gore; bites and stings = "call emergency services",
 * never a home remedy; a famous animal myth only clearly labelled "Myth busted".
 *
 * Field names are kept from the copied engine (CLAUDE.md Contract 1): a script line has text_ur (what the voice reads)
 * and text_roman (the captions). On this channel BOTH are the same English sentence: the AI writes "text" and the code
 * fills both (steps/script.js cleanLine). The research JSON keeps its old keys so that the code does not change: one
 * "hack" = one list item = one animal or one fact; needs = the animals it is about; steps = its facts in order;
 * result = the wow fact; why = how or why it works; product_tip = a comparison from daily life; mistake = what most
 * people wrongly believe.
 *
 * Long videos are numbered lists ("10 Ocean Animals With Real Superpowers"): plan() decides the items, write()
 * writes the parts. Shorts tell ONE fact (shortScript).
 */
const { CATEGORIES, byId, startsOn } = require('./categories');
const { listParts, mayList, spokenList } = require('./list');

// voice tones (voice.js MOOD_TAG has a tag for each)
const MOODS = ['calm', 'serious', 'curious', 'warm', 'sad'];

const SAFETY = `TRUTH AND SAFETY (never break these):
- Only real facts from reliable sources (zoos, universities, museums, national wildlife bodies, National Geographic, BBC Earth, peer-reviewed studies). Never invent an animal, a number, a record or a behaviour. Give estimates as "about" or "up to". When you are not sure, leave it out.
- Never suggest that a viewer touches, feeds, chases, picks up, takes a selfie with or keeps a wild animal, or goes near one. Respect and distance, always.
- Bites, stings and attacks: never a home remedy (never "suck out the venom", no tourniquet, no cutting, no ice, no "pee on a jellyfish sting"). The only advice: stay calm, keep still and call emergency services.
- Hunting and predators are told as nature, never as entertainment: no gore, no blood, no kill described in detail, no suffering.
- Pets: no human foods that are toxic to pets (chocolate, grapes, onions, xylitol), no medicine or doses for animals ("ask a vet").
- Humans: no medical claims (an animal never "cures" anything), no fear-mongering about any animal.
- A famous animal myth may appear only as a clearly labelled "Myth busted" item that says it is not true and gives the real fact, and only when the group allows myths.
- Never a real public figure's face, never a promise of views or money.`;

/*
 * Why the narration must carry value of its own (owner, 2026-12-21: "monetization mein masla na aaye"): the pictures are
 * stock or AI clips, so YouTube's reviewers judge OUR part — the explanation and the editing. YouTube's channel
 * monetization policies (support.google.com/youtube/answer/1311392): "reused content" needs significant original
 * commentary or substantive editing, and "inauthentic / mass-produced content" (videos that look template-made,
 * with minimal narrative or educational value) does not earn. So every fact gets a WHY, a comparison the viewer can
 * picture and, where known, the common myth — and the videos do not all open and close the same way (SHAPES).
 */
const OWN_VALUE = `OUR OWN EXPLANATION (the pictures are stock or AI clips, so the narration itself must teach something):
- Every item has, besides its facts: one line on WHY or HOW it works (the body part, the sense, the science behind it), and one line that COMPARES it with something from daily life so the viewer can picture it ("A cheetah goes from 0 to 60 mph in 3 seconds. That is faster than most sports cars."). When the research names it, also the MYTH most people believe ("Most people think ostriches hide their heads in the sand. They never do.").
- Comparisons are true and simple: a car, a bus, a football field, a house, a human hand. Only from the research or plain arithmetic on its numbers. Never a brand, never a price, never "link in the description".
- Explain like a wildlife guide who loves these animals and is showing a friend: specific, in your own words, with the facts connected ("because", "so", "that is why"). Never read out a list of facts.
- Do not use one sentence pattern for every item: vary how items open and how facts are said, so that the video does not sound like one template repeated.`;

// One shape per video, picked from its title (the same video always gets the same one): how it opens, and one extra beat.
const SHAPES = [
  { hook: 'Open with a question about the most surprising fact, the way a curious viewer would ask it ("Why can an owl turn its head almost all the way around?").', extra: 'In the recap, name the one fact that surprised you most and say why.' },
  { hook: 'Open with the most surprising number of the video, said plainly, without naming the animal yet.', extra: 'After one item of your choice add a short "myth busted" beat: what most people believe about it, and the real fact.' },
  { hook: 'Open with something most people believe about these animals that is not quite true, and promise the real story.', extra: 'For one item add a "you might think / actually" pair of beats.' },
  { hook: 'Open by asking the viewer to guess ("Which animal do you think ...?") and promise the answer at the end.', extra: 'In the recap, give the answer to the opening guess clearly.' },
  { hook: 'Open with a short, vivid picture of one animal doing its most amazing thing, in plain words, without inventing details.', extra: 'In the recap, say which animal you would most like to see in real life and why.' },
];
const shapeOf = (idea) => SHAPES[[...String(idea?.title_en || idea?.title_roman || '')].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % SHAPES.length];

const system = (channel) => `You write for "${channel?.name || 'Wild IQ'}", an English YouTube channel of amazing, true animal facts for a global audience.
Voice: one warm, clear narrator, like a wildlife guide who loves animals and shares the most surprising things about them. Curious and calm, never shouting, never clickbait.
Language: simple, global English that a viewer whose first language is not English understands: short sentences, common words, no slang, no idioms, no jokes that need culture.
Units: most viewers are American. Everything you write (narration, quiz options, words on screen, titles, descriptions) uses US units only: miles, feet, inches, pounds, tons, gallons, mph, °F. Never kilometers, meters, centimeters, kilograms, liters, km/h or Celsius, not even in brackets. When a source gives only metric, convert it correctly (1 km = 0.62 miles, 1 m = 3.3 feet, 1 kg = 2.2 pounds) and round it the way a person says it ("5 miles", not "4.97 miles"). The one exception: a narration that is already finished, or words the channel owner wrote, are never changed, and titles and screen words for them repeat their numbers with the same unit.
Every fact is shown, not just told: the animal, the fact, how it works, and a comparison the viewer can picture.
${SAFETY}
Quality: the video delivers exactly what its title promises; every line carries one concrete, true detail; the viewer learns something they can tell a friend.
Always answer with valid JSON only.`;

/** Is the group on? (Settings → Categories; not set = categories.js startsOn) */
const isOn = (c, settingsCats) => !c.special && (settingsCats?.[c.id]?.on ?? startsOn(c));
/** The groups for a prompt: name, description and topics (only groups that are on) */
const catList = (settingsCats) => CATEGORIES.filter((c) => isOn(c, settingsCats)).map((c) => `- ${c.id}: ${c.label} — ${c.desc || ''} Topics: ${(c.topics || []).join('; ')}`).join('\n');
const careNote = (idea) => {
  const c = byId(idea?.category);
  return c.care ? `\nSAFETY NOTE FOR THIS GROUP: ${c.care}` : '';
};

const STYLE = {
  top10: 'List: one item (one animal or one fact) per body part. The SECOND most surprising item comes first (most people decide in the first minute whether to stay), the most surprising one last, in the climax. Tease that last item in the hook without naming it.',
};

// a myths group may show an animal myth — clearly labelled
const MYTHS_RULE = '- MYTH BUSTED: this video may include a famous animal myth, ONLY to show clearly that it is not true: the first line of that item says "Myth busted" and the item gives the real fact. Everything presented as true must be true.';
const segNote = (idea) => (idea?.segment ? `\n${require('./segments').promptRule(idea.segment)}` : '');
const mythsNote = (idea) => (byId(idea?.category).myths ? `\n${MYTHS_RULE}` : '');
// kept for old callers (no fiqh on this channel)
const FIQH_RULE = '';

function topics({ suggested, topic = '', done, learned, customTopic, settingsCats = null, searches = [], hit = null }) {
  const learnedTxt = Object.entries(learned || {}).filter(([, v]) => v !== 1).map(([k, v]) => `${k}: ${v > 1 ? 'performing well' : 'performing weak'} (x${v})`).join(', ');
  return `Find today's best video ideas for the channel.

GROUPS (use only these ids):
${catList(settingsCats)}

Today's group: ${suggested.id} — ${suggested.label}. Today's topic in it: "${topic}". Give at least 3 of the 5 ideas on this topic.
${learnedTxt ? `What our own analytics say: ${learnedTxt}\n` : ''}${customTopic ? `The owner asked specifically for this topic, make idea #1 about it: "${customTopic}"\n` : ''}${hit ? `OUR OWN SHORT IS GETTING VIEWS: "${hit.title}" (${hit.views} views). Its viewers want more of this animal: idea #1 is a list video about the ${hit.animal} (facts about it, or it against its closest rivals), with other facts than the Short told.\n` : ''}
${searches.length ? `REAL YOUTUBE SEARCHES on ${hit ? `the ${hit.animal}` : 'today\'s topic'} (what people in the USA type into YouTube right now):\n${searches.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\n` : ''}ALREADY MADE (never repeat these or near-duplicates, and never the same facts again):
${(done || []).slice(0, 80).map((d) => `- ${d}`).join('\n') || '(none yet)'}

Rules:
- 5 ideas, ranked. Each idea is a LIST video of 5 or 6 items on one clear theme, titled like "5 Ocean Animals With Real Superpowers", "6 Facts About Owls That Sound Made Up", "Top 5 Fastest Animals on Earth". Never more than 6: the video is about 6 minutes, and only the strongest items go in.
- SEARCH FIRST (people must be able to FIND the video): right after the number, the title names the animal or the phrase people type into YouTube search ("6 Tiger Facts That Sound Made Up", "Top 5 Fastest Animals on Earth", "5 Lion vs Tiger Differences Most People Get Wrong"). That phrase stands in the first 5 words.${searches.length ? ' When a search itself has a number ("top 10 fastest animals"), use its words with 5 or 6. At least 3 of the 5 titles are built on one of the REAL YOUTUBE SEARCHES above (its main words, in natural English); give its number in "search", 0 when none.' : ''}
- Never a vague title that names no animal and no clear animal group ("Baby Animal Facts You Did Not Know", "Surprising Facts About Animal Childhood", "Curious Behaviours of Baby Animals"): nobody searches for those words.
- Every item in it must be true and come from reliable sources (see the rules above). A theme that needs doubtful facts is a bad idea.
- The title is a promise the video keeps: true, simple English, 40-70 characters, no fake shock words ("insane", "you won't believe", "terrifying").
- Items must be FILMABLE: well-known animals that free wildlife footage shows (lions, sharks, owls, dolphins, ants ...). Avoid animals almost nobody has filmed.
- products: 2-6 things a fan of this topic might buy, for the shop links: a book about these animals, a field guide, binoculars, a plush toy, a pet product when the video is about pets (e.g. "ocean animals book", "binoculars", "cat scratching post").
- topic: the exact topic name from the group's topics this idea belongs to.
- score 0-100 = how many people search for the title's main phrase (a real search above scores higher than a clever angle). search_terms: 3-6 English search terms; the FIRST one is the exact phrase the title is built on.

Return JSON:
{"ideas":[{"id":"i1","title_en":"English title (<=70 chars)","category":"<group id>","topic":"<topic name>","angle":"one sentence: what makes this list surprising","why_now":"one sentence","hook":"first line of the video: a question the viewer would ask","products":["..."],"search_terms":["..."],"search":0,"score":85}]}`;
}

/**
 * Ideas for our own Shorts from what people in the USA are watching right now (lib/trending.js). list: running Shorts of
 * other channels, only as proof of the SUBJECT; their words are never used (the code also rejects a similar title).
 */
function trending({ list, groups, done = [], recent = [] }) {
  return `These animal Shorts are getting the most views in the USA right now. They belong to other channels. They only tell us WHICH ANIMALS and WHICH KIND OF QUESTION people want to watch this month:
${list.map((v, i) => `${i + 1}. "${v.title}" — ${v.views} views in ${v.days} days (${v.group})`).join('\n')}

GROUPS (use only these ids):
${groups.map((c) => `- ${c.id}: ${c.label} — ${c.desc || ''}`).join('\n')}

Write 8 ideas for OUR OWN Shorts (25-45 seconds, one fact each) about the animals in this list.
Rules:
- Every idea is ours: our own question, our own fact, our own angle. NEVER copy, translate or reword a title from the list, and never retell that Short. Same animal, a different fact.
- from: the numbers of the Shorts in the list that prove people want this animal now. animals: the animal (or the two animals of a match-up), by common English name; it must be named in that Short's title.
- The best subjects for us: big, strong, famous animals (lion, tiger, black panther, leopard, bear, wolf, gorilla, crocodile, shark, orca, hippo, honey badger) and "who is bigger / stronger / faster" match-ups. Each idea is about a different animal.
- title_en: 25-55 characters, the animal's name in the first words, simple true English, a question or a surprising fact ("Lion vs Tiger: Who Is Heavier?"). No shock words, no emoji, no hashtag.
- The fact must be true and easy to check, about something free wildlife footage can show: size, weight, speed, bite, eyes, teeth, fur, strength. Never a kill, blood, a fight to the death, an attack on a person, or a rare action nobody has filmed.
${recent.length ? `- Not these animals, our last Shorts were about them: ${recent.join(', ')}.\n` : ''}${done.length ? `- Never one of these, we made them already:\n${done.slice(0, 40).map((t) => `  - ${t}`).join('\n')}\n` : ''}- hook: the first line of the Short, at most 10 words: the surprising fact itself.
- angle: one sentence: the one fact this Short tells and why it surprises.
- search_terms: 2-4 phrases people type into YouTube for this.

Return JSON:
{"ideas":[{"from":[1],"animals":["lion"],"title_en":"...","category":"<group id>","angle":"...","hook":"...","search_terms":["..."]}]}`;
}

function entities({ idea }) {
  return `Topic: "${idea.title_en || idea.title_roman}". Angle: ${idea.angle || ''}.
List 2-5 English Wikipedia article titles (exact titles if you know them) that hold useful background facts for this video: the animals, their senses or bodies, their habitats (e.g. "Octopus", "Cephalopod intelligence", "Echolocation").
Return JSON: {"wikipedia":["Octopus"]}`;
}

function research({ idea, wikiText, grounded }) {
  const cat = byId(idea.category);
  return `Research this animal-facts video and return structured facts.

Topic: "${idea.title_en || idea.title_roman}"
Angle: ${idea.angle || ''}
Group: ${cat.label} — topic "${idea.topic || ''}"${careNote(idea)}
${grounded ? 'Use web search. Prefer reliable sources: zoos and aquariums, universities, natural history museums, national wildlife bodies (NOAA, US Fish and Wildlife, WWF, IUCN), National Geographic, BBC Earth, Smithsonian, peer-reviewed studies. Cite the source for every item.' : 'Use the reference text below plus what you reliably know. Mark anything uncertain as medium/low confidence.'}
${wikiText ? `\nREFERENCE TEXT (from Wikipedia):\n${wikiText.slice(0, 14000)}\n` : ''}
First check the title itself: what exactly does it promise, and can true facts deliver it?
Collect 12-15 candidate items (one animal or one fact each). For each: the animals it is about, its facts in order, the single most surprising fact, WHY or HOW it works (the body part, sense or science), a comparison from daily life that makes the size, speed or number easy to picture, the myth most people believe, a safety note when relevant, and your confidence that it is true. Leave the comparison or the myth empty rather than guess. Mark a famous myth that is NOT true as "myth": true.

Return JSON (the keys are fixed: "hacks" holds the items):
{"title_check":{"claim":"what the title promises the viewer, in one sentence","verdict":"true|partly|false","explain":"2-3 sentences"},
 "summary":"4-6 sentence summary of the theme",
 "hacks":[{"name":"short name of the item, e.g. 'Octopus: three hearts'","needs":["the animals it is about, e.g. 'octopus'"],"steps":["its facts, one per entry, in the order to tell them"],"result":"the single most surprising fact","why":"why or how it works, one sentence","product_tip":"a true comparison from daily life, or ''","mistake":"the myth most people believe about it, or ''","safety":"safety note or ''","source":"URL / organisation","confidence":"high|medium|low","myth":false}],
 "facts":[{"fact":"one precise sentence","source":"URL / organisation","confidence":"high|medium|low"}],
 "products":["things a fan of this topic might buy: a book, a field guide, binoculars, a plush toy, a pet product"],
 "open_questions":["what is not sure"],
 "sensitivity":{"notes":"what to avoid"}}`;
}

const researchText = (r) => JSON.stringify({ title_check: r?.title_check, summary: r?.summary, items: r?.hacks, facts: r?.facts, products: r?.products, open_questions: r?.open_questions, sensitivity: r?.sensitivity }).slice(0, 16000);

/*
 * A list video: the plan gives every item its own part, and that part's first beat is "NUMBER n: name"; the writer
 * makes that beat the spoken announcement ("Number one: The octopus."). The number card on screen comes on that
 * line (lib/fx.js items; rules lib/list.js).
 */
const COUNT_RULE = 'How many items: exactly as many as the title counts, at most 10. Fewer only when the research cannot back that many true items: then tell only those and lower the number in the title (title_changed true); the title\'s number is never raised. When the title does not say how many: 5 or 6 items, the strongest ones only. Never fewer than 3.';
const listPlan = (targetMinutes) => `5. NUMBERED LIST — every long video of this channel is a numbered list. The viewer must always know which number they are on:
   - Every item gets its own part, in rising order, number 1 first. The most surprising item is the last number and its part is "climax".
   - ${COUNT_RULE}
   - The FIRST beat of an item's part is exactly "NUMBER <n>: <item name>" (in a list of ocean animals the first item could be "NUMBER 1: The octopus"). Its heading starts with the number too ("1. The octopus"). No other beat of the plan starts with "NUMBER".
   - The other beats of an item's part: the surprising fact FIRST, then the details that back it up, how or why it works, the comparison from daily life, and the myth to bust when the research names one.
   - Only the STRONG facts of an item: what a viewer would tell a friend. Leave out textbook lines (where it lives, what it weighs) unless they are the surprise.
   - FILMABLE: at most 3 beats of one item need one exact, hard-to-film action (swallowing an egg, spitting water). The other beats (numbers, size, senses, how it works, the comparison) go well with any clear shot of that animal.
   - One part never holds two items. The hook, intro, recap and outro parts hold no item and name none: the hook says how many items there are and teases the last one without naming it.${targetMinutes >= 5 ? '\n   - Few items are told in depth: with 4 items give each part 6 to 8 beats.' : ''}`;

const listWrite = (first, count) => `- NUMBERED LIST: a part whose first beat reads "NUMBER <n>: <name>" is item <n>. This video counts exactly ${count} items: wherever the narration says how many there are, say ${count}. The first line of an item's part is ONLY the spoken announcement: "Number <n as a word>: <item name>." — 3 to 9 words, nothing else (example from another video: "Number one: The mantis shrimp."). Use the plan's number, written as a word (one, two, three, four, five, six, seven, eight, nine, ten). This one line is the exception to the 8-18 words rule. Its mood is "curious". The facts start on the next line. No other line starts with the word "Number".${first ? `\n- HOOK of a numbered list: line 1 is the surprise itself (see HOOK above). Then ONE short line: these ${count} animals or facts, what they have in common, and that the last one is the most surprising. Name no item in the hook; tease the last one without its name.` : ''}`;

const PLAIN_WRITE = '- Do not number the items: no line starts with the word "Number".';

const LIST_ONESHOT = `- NUMBERED LIST: give every item its own section in rising order (body1, body2 ... and the last item is the "climax" section). ${COUNT_RULE} The first line of each item is ONLY its spoken announcement, "Number <n as a word>: <item name>." (3 to 9 words). The hook says how many items there are and names none. No other line starts with the word "Number".`;

const lengthNote = (targetMinutes) => `LENGTH: about ${targetMinutes} minutes. Never pad: every beat must be a real, true detail. If the research has less, plan fewer beats rather than empty ones.`;

/** Step 3a — plan: what the title promises + what every part says. write() writes it. */
function plan({ idea, research: r, targetMinutes }) {
  const cat = byId(idea.category);
  return `Plan one video before it is written. A separate step writes the narration from this plan.

IDEA TITLE: "${idea.title_en || idea.title_roman || ''}"
ANGLE: ${idea.angle || ''}
HOOK IDEA: ${idea.hook || ''}
GROUP: ${cat.label} — topic "${idea.topic || ''}". ${STYLE.top10}${careNote(idea)}
${lengthNote(targetMinutes)}

RESEARCH (the only facts you may use; "items" are the candidate list items):
${researchText(r)}

Decide:
1. promise — the ONE thing the title promises the viewer. Deliver exactly this.
2. title_en — the final title, true and simple English (40-70 characters). If the research cannot fully deliver the idea title, change the title so that it promises only what true facts deliver.
3. parts — in this order: hook, one part per item (body1, body2 ... climax), recap, outro. NO intro part: item 1 starts right after the hook, within the first 20 seconds of the video. For each part:
   - heading: 2-6 words, used as the chapter name.
   - beats: 3-7 specific things to show or say.
   - turn: the line that leads into the next part.
   The hook is 2-3 short lines and starts with the most surprising thing of the WHOLE video, never with a greeting, "in this video" or a general sentence about nature. ${shapeOf(idea).hook} Its last beat says why to stay until the end. The recap: 1 line with the 2-3 most surprising facts. The outro: one question for the comments ("Which animal surprised you most?") and a friendly goodbye, 1-2 lines in all.
4. products — things a fan of this topic might buy (a book about these animals, a field guide, binoculars, a plush toy, a pet product when the video is about pets), 2-10 items.
5. comment_question — one question for the pinned comment.
6. THIS VIDEO'S SHAPE — ${shapeOf(idea).extra}${mythsNote(idea)}
${listPlan(targetMinutes)}${idea.segment ? `\n7. SPECIAL SEGMENT "${require('./segments').byId(idea.segment)?.name || ''}" — ${require('./segments').byId(idea.segment)?.quiz ? 'ONLY three item parts get one beat for it: the first item, the middle item and the last item; mark that beat "QUIZ". No other part has it' : 'every item part gets one beat for it'} (the writer gets the exact rule).` : ''}

Every item in the plan must pass TRUTH AND SAFETY above; leave out any fact you are not sure about. Every beat should be something wildlife footage of that animal can show.

Return JSON:
{"title_en":"<=70 chars","title_changed":false,"promise":"one sentence","parts":[{"section":"hook","heading":"...","beats":["..."],"turn":"..."}],"products":["..."],"comment_question":"..."}`;
}

const LINE_RULES = `EACH LINE (one line = one or two short sentences, 8-18 words):
- text: the English narration, exactly what the narrator says. Simple, global English. Numbers as digits are fine ("60 mph", "3 hearts").
- mood: one of ${MOODS.join(', ')}. Most lines are curious or calm; warm for cute animals and the goodbye; serious only for a safety warning.
- step: always 0.
- visual: {"type":"scene","scene":"","card":""}
  scene: what the viewer SEES while this line is spoken, as ONE English sentence for a stock video search and an AI clip: the line's animal itself, in the wild, doing what the line says ("A cheetah sprinting across dry savanna grass in golden light"). Name the animal in every scene. HOOK lines (the first seconds decide whether people stay): the animal whose fact the line tells, close, in the middle of doing that very thing: the strongest action shot of the whole video, never a landscape and never an animal that only sits or lies there. Recap, subscribe and outro lines: one of the video's own animals, close and lively. Real behaviour only; never blood or a kill, never a real public figure, no text or logos in the picture.
  card: the big on-screen text for this line, UPPERCASE, at most 22 characters: "DID YOU KNOW?" on the line with the surprising fact, "HOW IT WORKS" on the line that explains why or how, "THAT'S LIKE ..." style text on the comparison line (e.g. "FASTER THAN A CAR"), "MYTH BUSTED" on a myth line, "STAY SAFE" on a safety line, a short record ("WORLD RECORD") on a record line; otherwise "".`;

const HOW_TO_WRITE = `HOW TO WRITE (this decides whether people keep watching):
- Talk TO the viewer: "you", "imagine", "look at this".
- Surprise first, then explain: the fact, then how it works, then the comparison. Say numbers plainly ("It can see a rabbit from 2 miles away.").
- No "Safety tip" lines and no "keep your distance" sentences. Only when the fact itself could make a viewer walk up to a dangerous animal: ONE short note, at most once in the whole video.
- Name the animal: say its name at the start of its part and again every 2 or 3 lines ("the mouse", not only "it" or "this creature"), so a viewer who joins in the middle knows which animal it is.
- No filler ("this is amazing", "you won't believe"): say the surprising thing itself.
- Never invent facts or numbers. Use only the research.
${OWN_VALUE}`;

/**
 * Step 3b — write some parts of the plan (the other parts are asked separately).
 * plain: the list style had to be dropped half way (steps/script.js dropList) — the remaining parts without numbers.
 */
function write({ idea, plan: p, research: r, sections, wordsTarget, prevLines, first, last, withCta, shortsWanted, plain = false }) {
  const count = mayList(idea) ? listParts(p).length : 0;
  const list = count > 0;
  const outline = p.parts.map((x, i) => `${list ? '-' : `${i + 1}.`} ${x.section} — ${x.heading}: ${(x.beats || []).join(' | ')}${x.turn ? ` → turn: ${x.turn}` : ''}`).join('\n');
  const linesWanted = Math.max(4, Math.round(wordsTarget / 13));
  return `Write part of the English narration for one video. The other parts are written separately, so write ONLY the parts listed under WRITE NOW.

TITLE: "${p.title_en || p.title_roman || idea.title_en || idea.title_roman}"
PROMISE TO THE VIEWER: ${p.promise || idea.angle || ''}${careNote(idea)}

FULL PLAN (context; do not write parts that are not listed under WRITE NOW):
${outline}

WRITE NOW: ${sections.join(', ')}${withCta ? ' — and after the part before "cta" in this list, exactly one line with section "cta"' : ''}
LENGTH: about ${wordsTarget} English words for these parts together, that is about ${linesWanted} lines. Cover every beat of each part, one or two lines per beat.
${prevLines?.length ? `THE NARRATION SO FAR ENDED WITH:\n${prevLines.map((t) => `"${t}"`).join('\n')}\nContinue straight on from there. Do not greet, do not introduce the topic again, do not repeat facts already told.` : ''}

RESEARCH (use only this):
${researchText(r)}

${HOW_TO_WRITE}
${SAFETY}
${first ? '- HOOK (2-3 lines, at most 40 words): line 1 follows the first hook beat of the plan, at most 14 words: the most surprising thing of the whole video, said at once. No greeting, no channel name, no "in this video", no "did you know". The next line says plainly what the viewer gets and why to stay until the last one. Then item 1 starts.' : ''}
${withCta ? "- CTA: one natural line asking to subscribe for more animal facts, at most 14 words, then the narration continues." : ''}
${last ? '- CLIMAX: the most surprising item, told fully. RECAP: 1 line with the 2-3 most surprising facts. OUTRO (1-2 lines): one question for the comments and a friendly goodbye ("See you in the next one.").' : '- End on the "turn" of the last part you write, so the next part can pick it up.'}${mythsNote(idea)}${list ? `\n${listWrite(first, count)}${segNote(idea)}` : plain ? `\n${PLAIN_WRITE}` : ''}

${LINE_RULES}
- section: the part this line belongs to (${sections.join(' | ')}${withCta ? ' | cta' : ''}).

SHORTS: mark up to ${shortsWanted} runs of lines from YOUR answer that work alone as a YouTube Short: ONE whole item, from the line right AFTER its "Number n:" announcement (the quiz question when the item has one, else its most surprising fact: viewers swipe away within two seconds) to its last fact (25-45 seconds = 5-8 lines in a row; the first line must make sense alone): {"from":<number of the first line, counting your lines from 1>,"to":<number of the last line>,"title_roman":"the Short's English title","hook":"first words to show on screen, <=40 chars"}.

Return JSON:
{"lines":[{"section":"${sections[0]}","text":"...","mood":"curious","step":0,"visual":{"type":"scene","scene":"...","card":""}}],"shorts":[{"from":1,"to":6,"title_roman":"...","hook":"..."}]}`;
}

/** The old one-question way: only when plan/write fail. */
function script({ idea, research: r, channel, targetMinutes, shortsCount }) {
  const wordsTarget = Math.round(targetMinutes * 150);
  const listRule = mayList(idea);
  return `Write the full English narration script for one video of "${channel?.name || 'Wild IQ'}".

VIDEO: "${idea.title_en || idea.title_roman}" — ${idea.angle || ''}
HOOK IDEA: ${idea.hook || ''}${careNote(idea)}
TARGET: about ${targetMinutes} minutes ≈ ${wordsTarget} English words total (±10%). One line = 8-18 words, so the script needs about ${Math.round(wordsTarget / 13)} lines. Never pad.
The video must deliver exactly what its title promises.

RESEARCH (use only this; do not add facts that are not here):
${researchText(r)}

STRUCTURE (section names to use):
- hook (2-3 lines, at most 40 words): line 1 is the most surprising thing of the whole video, no greeting. ${shapeOf(idea).hook} Then what they get and why to stay. No intro section: item 1 starts right after the hook.
- body1..body9: one item each, in order: announcement, the surprising fact, how or why it works, the comparison from daily life. The second most surprising item comes first.
- cta (exactly 1 line, around 40% of the video): a natural ask to subscribe, max 14 words.
- climax: the most surprising item.
- recap (1-2 lines), outro (1-2 lines): a question for the comments and a friendly goodbye.${mythsNote(idea)}${listRule ? `\n${LIST_ONESHOT}${segNote(idea)}` : ''}

${HOW_TO_WRITE}
${SAFETY}

${LINE_RULES}
- section: one of the section names above.

ALSO:
- chapters: 5-10 entries {"line":"<line id where the chapter starts>","label":"short English label"}.
- shorts: ${shortsCount} candidates for YouTube Shorts: each ONE whole item (25-45 seconds), contiguous line ranges, not overlapping, starting at the line right AFTER the item's "Number n:" announcement (its quiz question or its most surprising fact; that line must make sense alone); {"title_roman":"English title","hook":"first words to show on screen (<=40 chars)","from":"L4","to":"L9"}.
- products: things a fan of this topic might buy (a book, a field guide, binoculars, a plush toy, a pet product).
- comment_question: the question for the pinned comment.

Return JSON:
{"title_working":"...","lines":[{"id":"L1","section":"hook","text":"...","mood":"curious","step":0,"visual":{"type":"scene","scene":"...","card":""}}],"chapters":[...],"shorts":[...],"products":["..."],"comment_question":"..."}`;
}

/**
 * The owner's own script ("Paste your script"): the AI only splits it into lines — the owner's words stay.
 * part / parts: a long script in parts (one question each).
 */
function ownLines({ title, text, part = 1, parts = 1 }) {
  return `The channel owner wrote this English narration script for the video "${title}". Split it into narration lines for the video.${parts > 1 ? ` This is part ${part} of ${parts}; the other parts are sent separately.` : ''}

OWNER'S SCRIPT:
<<<
${text}
>>>

RULES:
- Keep the owner's words: do not add, remove, shorten, reorder or improve anything. Only split into lines and fill the fields. Headings, notes to the editor and directions in brackets are not narration: leave them out of "text", but use a direction as the "scene" of the line it belongs to.
- section: hook for the first 1-3 lines, then intro, body1..body9 in order (a new animal or fact = a new body part), recap, outro.${parts > 1 && part > 1 ? ' This part continues the video: do not start with hook.' : ''}

${LINE_RULES}

Return JSON: {"lines":[{"section":"hook","text":"...","mood":"calm","step":0,"visual":{"type":"scene","scene":"...","card":""}}]}`;
}

/** The owner's script: lines are done — now chapters, Shorts, working title and the comment question */
function ownExtras({ title, lines, shortsCount }) {
  return `These are the narration lines of the video "${title}":
${lines.map((l) => `${l.id}: ${String(l.text_roman || '').slice(0, 160)}`).join('\n')}

Give:
- title_working: the video title (keep the owner's title "${title}" unless it is empty).
- chapters: 5-10 entries {"line":"<line id where the chapter starts>","label":"short English label"}; the first starts at L1.
- shorts: ${shortsCount} candidates for YouTube Shorts: each ONE whole item (25-45 seconds), contiguous line ranges, not overlapping; {"title_roman":"English title","hook":"first words to show on screen (<=40 chars)","from":"L4","to":"L9"}.
- products: things a fan of this topic might buy (a book, a field guide, binoculars, a plush toy, a pet product).
- comment_question: one question for the pinned comment.
Return JSON {"title_working":"...","chapters":[...],"shorts":[...],"products":["..."],"comment_question":"..."}`;
}

/** Too short (steps/script.js, under the minimum): more REAL facts in these parts — never filler */
const moreMaterial = (had, want) => `\n\nIMPORTANT: these parts came out too short (${had} English words; about ${want} are needed). Write them again in full with MORE REAL MATERIAL from the research: the animal, the facts, how it works and the comparison. Never pad: no repeated sentences, no empty praise. If the research has nothing more, keep it shorter.`;

/** kept for old callers: English needs no script cleanup */
function fixUrdu({ lines }) {
  return `Return JSON: {"lines":[${lines.map((l) => `{"id":"${l.id}","text_ur":${JSON.stringify(String(l.text_ur || ''))}}`).join(',')}]}`;
}

/**
 * Truth + safety self-check (lib/safety.js): a SECOND AI pass over every planned item. An item that is not true,
 * unsafe for a viewer to copy, or doubtful is dropped (with the reason, shown on the review card).
 */
function safetyCheck({ title, hacks, care = '', myths = false }) {
  return `You are the fact checker and safety checker of an animal-facts YouTube channel. Check every item below BEFORE it is filmed. Be strict: viewers will repeat these facts and children watch too.

VIDEO: "${title || ''}"${care ? `\nGROUP SAFETY NOTE: ${care}` : ''}

${SAFETY}

For each item decide (the JSON keys are fixed):
- works: is every fact in it TRUE as told (real numbers, real behaviour, not a viral myth)? ${myths ? 'An item clearly presented as "Myth busted" (the video says the myth is NOT true and gives the real fact) counts as fine when it is indeed a myth.' : 'This group does not allow myths: an item that is not true is "works": false.'}
- safe: does it avoid every rule above (no advice to touch or feed wild animals, no home remedies for bites or stings, no gore, nothing toxic for pets)?
- ok: true only when it is true AND safe AND you are sure. When in doubt, false.
- why: under 15 words, the reason when ok is false (e.g. "goldfish memory claim is a myth, not presented as one"); else "".
- fix: almost always "". Only when the text itself could make a viewer walk up to, touch or feed a dangerous animal: the one note to add (e.g. "keep your distance from wild elephants"). A plain fact about an animal needs no note.

ITEMS:
${hacks.map((h) => `${h.id}: ${h.name}${h.text ? ` — ${String(h.text).slice(0, 600)}` : ''}`).join('\n')}

Return JSON: {"checks":[{"id":"${hacks[0]?.id || 'H1'}","works":true,"safe":true,"ok":true,"why":"","fix":""}]}`;
}

/** Kept for old callers (no hadith on this channel) */
function hadithCheck() {
  return 'Return JSON: {"checks":[]}';
}

/** Kept for the old picture code (visuals.js / clips.js may still ask): what real thing each line is about */
function subjects({ title, lines }) {
  return `You are the picture editor of an animal-facts channel. Below is the full narration of one video, line by line.
For each line that is about one particular animal a stock video could show (e.g. "Octopus", "Bald eagle"), give its common English name; leave out every other line.

VIDEO: "${title || ''}"

NARRATION:
${lines.map((l) => `${l.id} [${l.section || ''}] ${l.text_roman || ''}`).join('\n')}

Return JSON: {"subjects":{"L5":{"subject":"Octopus","shot":""}},"where":{"Octopus":"ocean"},"kind":{"Octopus":"animal"}}`;
}

/** Choosing clips: the AI looks at each line's candidate thumbnails (kept from the copied engine, animal wording) */
function pickClips() {
  return `You are the video editor of an English animal-facts channel. Below are narration lines; after each line come its candidate clips as thumbnails, each one labelled like "L7 #2".
For each line choose the candidates that best SHOW the animal and the behaviour the line describes and look clean and professional.
- The clip must show the line's animal itself (the right species), ideally doing what the line says. A viewer should never wonder why it is there.
- Reject: text, logos or watermarks; a famous person's face; cartoons, drawings and 3D renders; vertical or badly framed shots; blurry or dark clips; blood, a kill or an injured animal; an animal in a small cage or kept badly.
- VIDEO BEFORE PHOTO: moving footage first.
- Choosing nothing is better than choosing a wrong animal.

Return JSON: {"picks":{"L1":[2,0],"L2":[]},"bad":{"L2":[0,3,5]}}
- picks: for each line the candidate numbers that fit, best first, at most 3; [] when none fits.
- bad: for each line ALL candidate numbers that must not be shown on it.`;
}

/**
 * Thumbnail words rule (the "thumb_texts" of the SEO JSON). list: a counted video ({ count }).
 * The examples are from other topics on purpose: a small model copies an example as its answer.
 */
const LIST_EXAMPLES = ['GARDEN TRICKS', 'BIKE FIXES'];
function thumbTextsRule(list) {
  if (list?.count) {
    const n = Number(list.count);
    return `3 thumbnail texts. This is a COUNTED LIST video: every thumbnail already shows the number ${n} very big, and your words are printed right after it. So each text is the 2-3 words that complete the number (4 at most): WHAT this video counts, with one true word about it. UPPERCASE English. Do NOT write the number ${n} or the word TOP yourself. Each must read as one phrase with the number in front of it, the way '${LIST_EXAMPLES[0]}' reads after a 7 in a gardening video or '${LIST_EXAMPLES[1]}' after a 5 in a cycling video (style only: never use these two). Three different texts, each true to the video.`;
  }
  return `3 thumbnail texts, 2-4 words, UPPERCASE English. Each shows the most surprising fact or the question the video answers, true to the video. Style only, from other videos: 'IT HAS 3 HEARTS', 'FASTER THAN A CAR?'. Never a fake claim, never shock words. Three different texts.`;
}

/** Hindi spellings: not used on this channel (kept for old callers) */
const hindiSpellings = () => '';

// clickbait words: never in titles / thumbnails (lib/seotitles.js also rejects them in code)
const BANNED_WORDS = ['SHOCKING', 'INSANE', 'HORROR', 'SCARY', 'TERRIFYING', 'GONE WRONG', "YOU WON'T BELIEVE", 'EXPOSED', 'MIRACLE', 'CURE', 'CURES', 'DOCTORS HATE', 'SECRET'];

/** The title rule: in seo and seo.retitle. lib/seotitles.js checks the same things in code. */
const TITLE_RULE = `3 titles, each one a headline a person wrote, 40-70 characters, in simple English. Normal title capitals: every main word starts with a capital letter; small words (and, the, of, in, to, a, for, with) are small inside a title; no word written fully in capitals unless it is an abbreviation (IQ, USA). Title 1 carries the words of the main phrase within its first 40 characters. The three titles take three different angles: one names the count and the animals ("5 Ocean Animals With Real Superpowers"), one asks the question the video answers ("Why Can Owls Turn Their Heads So Far?"), one leads with the most surprising fact the narration really tells. No two titles share three words in a row. True and honest: only what the narration delivers; never a fake or shock word (${BANNED_WORDS.slice(0, 10).join(', ')}), never a health or money promise. No emoji, no channel name. In the JSON, titles is an array of exactly three plain strings.`;

function seo({ idea, script: s, channel, list = null }) {
  const cat = byId(idea.category);
  const opening = s.lines.slice(0, 5).map((l) => l.text_roman).join(' ');
  const byChapter = (s.chapters || []).map((c) => {
    const i = s.lines.findIndex((l) => l.id === c.line);
    return `- ${c.label}: ${s.lines.slice(i, i + 2).map((l) => l.text_roman).join(' ')}`;
  }).join('\n');
  const real = require('./suggest').piecesFor(idea);
  return `Create the YouTube SEO pack for this video of channel "${channel.name}", an English animal-facts channel.

WORKING TITLE: "${s.title_working || idea.title_en || idea.title_roman}"
WHAT THE VIDEO DELIVERS: ${s.promise || idea.angle || ''}
GROUP (the playlist shelf; it does not describe the video): ${cat.label}
OPENING: ${opening}
WHAT EACH CHAPTER SAYS:
${byChapter || '(no chapters)'}
SHORTS: ${(s.shorts || []).map((x) => x.title_roman).join(' | ')}
PRODUCTS (shop links): ${(s.products || []).join(', ') || '(none listed)'}

${real.searches}
THIS VIDEO (judge every search against it): ${s.promise || idea.angle || s.title_working || ''}
ITS PARTS: ${(s.chapters || []).map((c) => c.label).join(' · ') || '(see the opening above)'}

SEARCHES THIS VIDEO ANSWERS: go through REAL SEARCHES one by one and give every one an entry in "phrases", with its number. "delivered" is true only when a viewer who typed exactly those words and then watched THIS video would say: this is what I was looking for. When in doubt, false.
MAIN PHRASE: "main_pick" is the number of the delivered search that names this video best, or 0 when none is delivered. Always write "topic_phrase": your own honest wording of what this video is about, 2-6 words a viewer would type.

${real.titles ? `${real.titles}\n\n` : ''}Audience: global, English. Write everything in simple English.
TITLES: ${TITLE_RULE} The main phrase is the search you chose as main_pick, or your topic_phrase when main_pick is 0.

Return JSON:
{"phrases":[{"n":1,"delivered":false,"why":"3-8 words"}],
 "main_pick":0,
 "topic_phrase":"2-6 words, lower case, as a viewer would type it",
 "secondary_phrases":["3-6 other phrases this video also answers"],
 "titles":["title 1","title 2","title 3"],
 "description":"4-6 lines, written for this video only. Line 1: one natural sentence with the words of the main phrase near its start (at most 140 characters) that says what the viewer will learn. Line 2: one sentence with two of the secondary phrases worked in naturally. Then an empty line, then 2-3 lines that sum up the facts in plain sentences. No line about the channel, no chapters, no hashtags, no links, no product list (we add those).",
 "learn":["3-6 points for an 'In this video:' list, each under 70 characters, each a fact the narration really tells"],
 "spellings":["2-4 other ways people search for this topic (e.g. 'facts about octopus', 'octopus facts for kids')"],
 "tags":["6-10 tags a person would really type: the animals, the topic, the facts, and one for the kind of video (such as: animal facts)"],
 "hashtags":["exactly 3 hashtags without spaces: the main animal or topic in one or two joined words, #AnimalFacts, one broad word (such as #Wildlife)"],
 "playlist":"playlist name for this group",
 "pinned_comment":"a question that makes people comment",
 "thumb_texts":["${thumbTextsRule(list)}"],
 "shorts":[{"title":"Short title <=60 chars ending with #Shorts","description":"1 line + 'Full video on the channel'"}],
 "end_tease":"one line for the end screen"}`;
}

/** New titles (lib/seotitles.js settle): the first answer's titles failed the code check — only titles, once more. */
function retitle({ idea, script: s, channel, main, kept = [], rejected = [] }) {
  return `Write new YouTube titles for this video of channel "${channel.name}", an English animal-facts channel.

WORKING TITLE: "${s.title_working || idea.title_en || idea.title_roman || ''}"
WHAT THE VIDEO DELIVERS: ${s.promise || idea.angle || ''}
ITS PARTS: ${(s.chapters || []).map((c) => c.label).join(' · ') || '(not given)'}
THE MAIN PHRASE (words viewers type for this topic): ${main || '(use the working title)'}
${kept.length ? `\nALREADY ACCEPTED (stay away from their wording):\n${kept.map((t) => `- ${t}`).join('\n')}\n` : ''}
REJECTED, and why:
${rejected.map((r) => `- "${r.title}": ${r.why}`).join('\n') || '- (none)'}

The title is a promise. Every title must be fully delivered by the video described above.
${TITLE_RULE}

Return JSON: {"titles":["...","...","..."]}`;
}
seo.retitle = retitle;

/**
 * On-screen graphics (lib/fx.js): the big opening question, which line shows which big number, a numbered list's
 * number cards — and ONLY in a myths group the "TRUE / MYTH" stamp. The voice does not change.
 */
function fx({ title, research: r, lines, myths = false }) {
  const list = spokenList(lines).items.length > 0;
  const kinds = 2 + (myths ? 1 : 0) + (list ? 1 : 0);
  const facts = JSON.stringify({ title_check: r?.title_check, items: (r?.hacks || []).map((h) => ({ name: h.name, result: h.result, myth: h.myth })), facts: (r?.facts || []).map((f) => ({ fact: f.fact, confidence: f.confidence })) }).slice(0, 9000);
  let k = 2;
  return `You are the graphics editor of an English animal-facts channel. Below is the finished narration of one video, line by line. The voice is already recorded, so you change nothing in it: you only choose ${['', '', 'two', 'three', 'four'][kinds]} kinds of on-screen graphics.

VIDEO: "${title || ''}"

1. cold_text — The video opens with line ${lines[0]?.id || 'L1'} alone, before the channel logo. Write the words shown big on screen during that line: its question or surprise in 3 to 7 words, English, UPPERCASE. Example from another video: "Why do cats knock things off tables?" gives "WHY DO CATS DO THIS?". Say only what the line itself says.

2. numbers — every line in which the narrator SAYS a number that carries a fact: a speed, a size, a weight, an age, a count. At most one per line.
   - num: what is written big on screen, in digits, at most 11 characters: "60", "3", "1/2".
   - unit: one or two short words under the number, UPPERCASE, at most 14 characters: "MPH", "HEARTS", "YEARS". "" when none.
   - say: the words of that line in which the narrator speaks the number, copied exactly as written there (for example "60 mph"). The graphic appears when these words are spoken.
   - Skip list positions ("number three").
${myths ? `
${++k}. stamps — this group may examine animal myths. For each myth the video tests:
   - claim: 2 to 5 words, UPPERCASE, naming what is judged, e.g. "GOLDFISH FORGET IN 3 SECONDS?".
   - verdict: "sach" when the research shows it is true; "afsana" when it is a myth. When the research cannot settle it, no stamp.
   - why: one short English sentence with the reason.
   - line: the id of the LAST line of that part (the stamp shows right after it).
   - At most one stamp per part. None for the hook, intro, subscribe line, recap or outro.
` : ''}
${list ? `${++k}. items — ONLY for the lines in which the narrator announces the next item ("Number one: ...", "Number two: ..."). Each gets a title card with that number. For every announcement line give:
   - line: the id of that line.
   - n: the number said in it, as a digit.
   - name: the item's name for the screen: UPPERCASE, at most 28 characters.
   - sub: optional small second line, UPPERCASE, at most 24 characters (e.g. "LIVES 200 YEARS"), only if the narration says it. Otherwise "".
   A narration without such announcement lines gets an empty list.

` : ''}RESEARCH:
${facts}

NARRATION:
${lines.map((l) => `${l.id} [${l.section || ''}] ${l.text_roman || ''}`).join('\n')}

Return JSON: {"cold_text":"...","numbers":[{"line":"L12","num":"60","unit":"MPH","say":"60 mph"}]${myths ? ',"stamps":[{"line":"L20","claim":"...","verdict":"afsana","why":"..."}]' : ''}${list ? ',"items":[{"line":"L9","n":1,"name":"...","sub":"..."}]' : ''}}`;
}

/* ------------------------------------------------------------ Short only (worker/steps/short.js) */

/** A standalone Short's research: ONE fact and its source. */
function shortResearch({ idea, wikiText, grounded }) {
  return `Research one YouTube Short of an English animal-facts channel: a 25-45 second vertical video that tells ONE true, surprising animal fact.

Topic: "${idea.title_en || idea.title_roman}"
${idea.angle ? `Angle: ${idea.angle}\n` : ''}${idea.category ? `Group: ${byId(idea.category).label}${careNote(idea)}\n` : ''}${grounded ? 'Use web search. Prefer zoos, universities, museums, national wildlife bodies, National Geographic and BBC Earth. Cite the source.' : 'Use the reference text below plus what you reliably know. Mark anything uncertain as medium/low confidence.'}
${wikiText ? `\nREFERENCE TEXT (from Wikipedia):\n${wikiText.slice(0, 9000)}\n` : ''}
${SAFETY}
Pick the single most surprising fact on this topic that is TRUE and can be shown with footage of the animal in 30 seconds. If the topic's own claim is a myth, say so in title_check.

"facts" must hold 4 to 6 MORE true facts on this topic besides the main one, each ONE sentence with its number or measure (for a match-up of two animals: the numbers of BOTH animals). Never fewer than 4.

Return JSON (the keys are fixed: "hacks" holds the one item):
{"title_check":{"claim":"what the topic promises","verdict":"true|partly|false","explain":"2 sentences"},
 "summary":"2-3 sentences: the fact and how it works",
 "hacks":[{"name":"short name","needs":["the animal"],"steps":["its facts in order"],"result":"the most surprising fact","why":"how or why it works","product_tip":"a comparison from daily life, or ''","safety":"","source":"...","confidence":"high|medium|low","myth":false}],
 "facts":[{"fact":"...","source":"...","confidence":"high|medium|low"}],
 "products":["..."],
 "sensitivity":{"notes":"what to avoid"}}`;
}

/** A standalone Short's script: 6–10 short lines (60–95 words): question, animal, fact, how, comparison, question. */
function shortScript({ idea, research: r, wordsMin = 60, wordsMax = 95, settingsCats = null, segment = '' }) {
  return `Write the English narration for ONE standalone YouTube Short (vertical, 25-45 seconds) of an animal-facts channel. It is complete by itself.

TOPIC: "${idea.title_en || idea.title_roman || ''}"
${idea.angle ? `ANGLE: ${idea.angle}\n` : ''}${idea.hook ? `HOOK IDEA: ${idea.hook}\n` : ''}${idea.category ? `GROUP: ${byId(idea.category).label}${careNote(idea)}\n` : ''}
RESEARCH (the only facts you may use):
${researchText(r)}

SHAPE (viewers swipe away within two seconds, so every line must earn the next one):
- LENGTH: ${wordsMin} to ${wordsMax} English words in total, in 6 to 10 lines. Every line is ONE short sentence of 5 to 14 words.
- Line 1, section "hook": the most surprising fact itself, said plainly in its first words, at most 10 words (never "Did you know", "Let's talk about", a greeting or the channel name first). Its scene is the most striking moment: the animal doing exactly this, filmed close (its face or whole body fills the frame) or in fast motion, never small and far away.
- Section "body": the animal (one line that names the exact animal: "the mantis shrimp", not just "this animal"), then the facts that back it up, then one line on HOW or WHY it works (always: this is what makes the Short ours).
- Section "payoff": the comparison from daily life that makes it easy to picture.
- Last line, section "outro": ONE easy question about this animal that anyone can answer in one or two words in the comments, at most 12 words (style from another topic: "Would you hold one? Yes or no?"). Never "full video", "link in description" or "next video".
- The viewer must SEE what the title and the hook say. Free wildlife footage shows animals doing common things (swimming, walking, flying, eating, resting, looking around). So never promise a rare action in the title or the hook (cutting down a tree, giving birth, a kill, a fight); build them on a body part, a number or a surprising quality instead ("Why Beaver Teeth Are Orange", not "How Beavers Cut Down Trees").
- Every line says something new from the research. Never a filler line about the animal just being there ("The snake rests quietly on a branch", "It moves slowly through the grass").
- Exactly ONE fact. If the research shows it is a myth (and the group allows myths), the Short says clearly "Myth busted" and gives the real fact.

${HOW_TO_WRITE}
${SAFETY}

${LINE_RULES}
- For this Short the length rule above wins: 5 to 14 words per line.
- The picture is cut to a tall 9:16 frame: scenes show the animal in the middle of the frame.
- section: hook | body | payoff | outro.

ALSO:
- title_roman: the Short's English title, at most 55 characters, honest.
- title_en: the same title.
- hook_text: the words shown at the top of the screen during the whole Short: the question or the fact, at most 34 characters, UPPERCASE English. Style only, from another topic: "IT HAS 3 HEARTS". Build it from what THIS Short says.
- category: the id from this list that fits best:
${catList(settingsCats)}
- products: things a fan of this topic might buy (a book, a plush toy, a pet product).
- comment_question: the question of the last line.
${idea.style ? `\n${require('./segments').styleRule(idea.style)}\n` : ''}${segment ? `\n${require('./segments').shortRule(segment)}\n` : ''}
Return JSON:
{"title_roman":"...","title_en":"...","hook_text":"...","category":"<group id>","lines":[{"section":"hook","text":"...","mood":"curious","step":0,"visual":{"type":"scene","scene":"...","card":""}},{"section":"body","text":"...","mood":"calm","step":0,"visual":{"type":"scene","scene":"...","card":"DID YOU KNOW?"}}],"products":["..."],"comment_question":"..."}`;
}

/**
 * The owner's own Short ("Paste your script" → Create Short, steps/short.js writeOwn). The words are final and the code
 * has split them (lib/ownshort.js): the AI only fills the fields around them, one entry per line id.
 */
function ownShort({ title, lines, notes = '', settingsCats = null }) {
  return `The channel owner wrote this finished English YouTube Short (vertical) for an animal-facts channel: "${title}". The narration is final. Do not write or change any narration; only fill the fields below.

THE NARRATION:
${lines.map((l) => `${l.id}: ${l.text_roman || l.text}`).join('\n')}
${notes ? `\nTHE OWNER'S WISHES FOR THE PICTURES (never spoken): "${notes}"\n` : ''}
Fill in:
- lines: one entry for EVERY id above:
  - mood: one of ${MOODS.join(', ')}. Most lines are curious or calm; warm for cute animals; serious only for a warning.
  - scene: what the viewer SEES during this line, one English sentence for a stock video search: the Short's own animal, named, doing what the line says, in the middle of a tall 9:16 frame. Follow the owner's wishes. Real behaviour only; never blood, a kill, readable text or a real public figure.
  - card: big on-screen text for this line, UPPERCASE, at most 22 characters, only words or facts that the line itself says; "" for most lines, never on line 1 and never on the last line.
- hook_text: the words at the top of the screen during the whole Short: the surprising fact of THIS Short, at most 34 characters, UPPERCASE English.
- category: the id from this list that fits best:
${catList(settingsCats)}
- products: things a fan of this animal might buy (a book, a plush toy, a pet product).
- comment_question: the question of the last line, or one easy question about this animal.
- quiz: ONLY when L1 itself says 2 or 3 answer options aloud AND the next line gives the right answer: {"q":"the question for the screen, UPPERCASE, at most 40 characters","options":["the options, UPPERCASE, at most 18 characters each, in the order they are said"],"answer":<index of the right one, 0 = first>,"fact":"the key fact in 2 to 4 words, UPPERCASE"}. Otherwise null.

Return JSON:
{"hook_text":"...","category":"<group id>","products":["..."],"comment_question":"...","quiz":null,"lines":[{"id":"L1","mood":"curious","scene":"...","card":""}]}`;
}

/**
 * ONE new opening line for a finished Short that has no quiz (steps/short.js addQuiz; owner 2026-12-23: "mujhe isi
 * video mai bhi chye"). Nothing else of the Short changes: its voice and clips stay. lines: the Short's spoken lines.
 */
function shortQuizLine({ title, lines }) {
  return `This finished YouTube Short of an animal-facts channel has no quiz yet. Write ONE new OPENING line for it: a quiz question to the viewer. Nothing else in the Short changes.

THE SHORT — "${title}" (its lines, in order):
${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}

RULES for the new line:
- "text": what the narrator says, 10 to 18 words: the surprising fact FIRST (its first 3 to 6 words), then one question that SAYS the three options aloud. Example from another video: "Three hearts in one body! Which animal is it: a shark, an octopus or a jellyfish?"
- The question asks WHICH ANIMAL has this Short's one surprising fact. The right answer is this Short's animal. After a 3-second countdown the viewer hears line 1 of the Short as the answer, so the question must fit it.
- Exactly 3 options: the names of three different, well-known animals that are easy to find on film (the right one is this Short's animal; the other two are believable but clearly wrong), 1 or 2 words each. Never numbers. The right one is not always in the middle.
- Use only facts that the Short itself states. No greeting, no channel name.
- "quiz": {"q":"the question for the screen, UPPERCASE, at most 40 characters","options":["the 3 options, UPPERCASE, at most 18 characters each, in the order the narrator says them"],"answer":<index of the right option, 0 = first>,"fact":"the right answer's key fact in 2 to 4 words, UPPERCASE, at most 22 characters, for example 3 HEARTS"}
- "scene": one English sentence, 12 to 25 words: a real clip that fits this line (this Short's animal, moving, in the middle of the frame).
- "mood": "curious".

Return JSON:
{"text":"...","mood":"curious","scene":"...","quiz":{"q":"...","options":["...","...","..."],"answer":0,"fact":"..."}}`;
}

/**
 * A standalone Short's upload text (lib/shortseo.js): the title starts with what people really type, three description
 * lines, search tags, hashtags. searches: YouTube's own suggestions (USA); running: titles of Shorts that got many views;
 * rejected: titles the code check refused (second ask).
 */
function shortSeo({ idea, script: s, channel, animal = '', searches = [], running = [], rejected = [] }) {
  const views = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1000)}K`);
  return `Create the upload text for ONE standalone YouTube Short of channel "${channel.name}", an English animal-facts channel. Most viewers are in the USA. It must be found by people who search for this topic, and make them stop scrolling.

WORKING TITLE: "${s.title_working || idea.title_en || idea.title_roman}"
${animal ? `THE ANIMAL: ${animal}\n` : ''}THE WHOLE SHORT: ${s.lines.map((l) => l.text_roman).join(' ')}
${s.clipfit?.action?.shown?.length ? `WHAT THE VIEWER SEES: ${s.clipfit.action.shown.join('; ')}. The title must not promise that the viewer will see the animal do anything else.\n` : ''}
${searches.length ? `WHAT PEOPLE REALLY TYPE INTO YOUTUBE (USA), most useful first:\n${searches.map((x, n) => `${n + 1}. ${x}`).join('\n')}` : 'WHAT PEOPLE TYPE INTO YOUTUBE: not known this time (main_pick is 0).'}
${running.length ? `\nSHORT VIDEOS ABOUT THIS ANIMAL THAT GOT THE MOST VIEWS (other channels). Learn from their first words, their length and what they promise. Never copy one:\n${running.map((v) => `- "${v.title}" (${views(v.views)} views)`).join('\n')}\n` : ''}
MAIN SEARCH: "main_pick" is the number of the search that names this Short best and that the Short really answers; 0 when none does. "topic_phrase": your own 2 to 5 words a viewer would type for this Short, always with the animal's name.
"delivered": the numbers of ALL searches that this Short truly answers.

TITLES: 3 different titles, the strongest first.
- 30 to 60 characters. The words of the main search come first, in natural grammar, inside the first 40 characters, and the animal is named (the everyday name people type: "Snake", not "Dasypeltis").
- Then the one concrete thing that makes a person stop: the strange part, a size, a number from the narration, or the question the Short answers.
- Shapes that work, from other topics: "Owl Turns Its Head 270 Degrees Without Dying", "How a Frog Freezes Solid and Comes Back to Life", "Why Flamingos Stand on One Leg", "This Shrimp Punches Faster Than a Bullet".
- Never only the animal's name or a label ("The African Egg-Eating Snake", "Amazing Snake Facts"): it gives no reason to watch.
- Every main word starts with a capital letter; no word fully in capitals, no emoji, no hashtag, no channel name. True to the narration: never more than it says, and never one of these: ${BANNED_WORDS.join(', ')}.
${rejected.length ? `- These were refused, do better:\n${rejected.map((r) => `  "${r.title}": ${r.why}`).join('\n')}\n` : ''}
DESCRIPTION: exactly 3 lines separated by \\n, plain sentences, no hashtags, no links.
- Line 1: one natural sentence that starts with the words of the main search and says what happens in this Short (at most 130 characters: YouTube search shows this part).
- Line 2: the two strongest facts of the narration, with their numbers, and one or two of the other delivered searches worked in naturally.
- Line 3: the question that makes people comment.

Return JSON:
{"main_pick":0,"topic_phrase":"...","delivered":[1,2],
 "titles":["...","...","..."],
 "description":"line 1\\nline 2\\nline 3",
 "hashtags":["#Shorts","3 more hashtags, one word each: the animal (such as #Snake), #AnimalFacts, one broad word (such as #Wildlife)"],
 "tags":["10 search tags in lower case that a person would type for THIS Short: the animal, the action, the question, other names of the animal"],
 "pinned_comment":"the question for the pinned comment"}`;
}

/** Hindi subtitles: not made on this channel (kept for old callers) */
function hindi({ lines }) {
  return `Return JSON: {"lines":[${(lines || []).map((l) => `{"id":"${l.id}","hi":""}`).join(',')}]}`;
}

/**
 * Title promise check (lib/titlecheck.js): does the narration deliver what every title and thumbnail text says?
 */
function titleCheck({ lines, chapters, titles, thumbs, count = 0 }) {
  return `Below is the narration of one English animal-facts YouTube video (line by line), its chapters, and the titles and thumbnail words written for it. Check whether each of them keeps its promise.

NARRATION:
${lines}

CHAPTERS: ${chapters || '(none)'}

TITLES:
${titles.map(([n, t]) => `${n}. ${t}`).join('\n') || '(none to check)'}

THUMBNAIL WORDS${count ? ` (the number ${count} is printed big in front of them, by itself)` : ''}:
${thumbs.map(([n, t]) => `${n}. ${t}`).join('\n') || '(none to check)'}

For each one: is EVERYTHING it promises delivered by the narration above?
- A count: the narration tells that many items, and they are the KIND of thing the text counts.
- Every animal, place and number in it is in the narration.
- Its main claim (a record, a speed, "the smartest") is what the narration says, not more.
Judge the truth only, not the style. Delivered: "ok": true. Not delivered: "ok": false, "why" (under 12 words) and "fix": the smallest change that makes it true.
A fixed title stays simple English, at most 70 characters, normal title capitals, no emoji.
Fixed thumbnail words: 2-4 words, UPPERCASE English${count ? `; never the number ${count} and never the word TOP` : ''}.

Return JSON: {"titles":[{"n":1,"ok":true,"why":"","fix":""}],"thumbs":[{"n":1,"ok":true,"why":"","fix":""}]}`;
}

module.exports = { OWN_VALUE, SHAPES, shapeOf, system, topics, trending, entities, research, plan, write, script, ownLines, ownExtras, fixUrdu, hadithCheck, safetyCheck, moreMaterial, subjects, pickClips, seo, fx, shortResearch, shortScript, ownShort, shortQuizLine, shortSeo, MOODS, thumbTextsRule, LIST_EXAMPLES, BANNED_WORDS, FIQH_RULE, MYTHS_RULE, SAFETY, hindi, titleCheck, hindiSpellings, catList, isOn };
