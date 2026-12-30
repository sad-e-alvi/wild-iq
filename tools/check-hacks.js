'use strict';
/**
 * tools/check.js ka hissa (Hacky Tips, 2026-12-20): purane channel ke Urdu / Islami tests (check-deen, Urdu fehrist)
 * ki jagah. Bina keys, bina ffmpeg, nakli AI (lib/mock.js).
 *   safetyRules    code ke qaide (lib/safety.js hardRule): har khatarnak qisam pakdi jati hai, warning wala jumla nahi,
 *                  aam hacks par koi ghalat pakar nahi
 *   safetyPass     checkHacks: qaide se hata, AI se hata, AI ka safety tip, AI na chale = ghalti (kabhi bina jaanch nahi),
 *                  AI ka jawab kisi hack par chup = woh hack hata
 *   safetyScript   safeScript poori script par: sab theek = kuch nahi badla; ek hack hata = fehrist dobara gini, title ki
 *                  ginti kam, chapters; 3 se kam bache = ruk (StopError); first aid = emergency ki line; tip ki line
 *   englishList    fehrist angrezi mein: cleanPlan ginti seedhi, fitTitle, unnumber ("Number one:" katta hai), nakli
 *                  AI ki poori script ("Number one / two / three" + Shorts + products)
 *   shopLinks      Shop links library: link ki safai, products ka mel, description ka block + disclosure (Amazon ki
 *                  line sirf Amazon par), pinned comment, koi link khud se nahi banta, kami ki fehrist
 *   shopRegions    link ki jagah (Pakistan / Worldwide), ek product ke do links, description ke do hisse, API
 *   voiceEnglish   awaaz ki request "en", teen suggested English awaazein, account mein kuch add nahi
 *   uploadEnglish  upload guide: English, Pets & Animals, shop links par Paid promotion, AI clip par AI use = Yes
 *   promptsEnglish AI ke sawal angrezi: system mein SAFETY, Urdu / Islami lafz nahi; apni explanation (WHY, product
 *                  detail, aam ghalti) aur har video ki alag shakal (SHAPES)
 */
const fail = (what) => (m) => {
  throw new Error(`${what}: ${m}`);
};

async function quiet(fn) {
  const keep = console.log;
  const said = [];
  console.log = (...a) => said.push(a.join(' '));
  try {
    return { out: await fn(), said };
  } finally {
    console.log = keep;
  }
}

function safetyRules() {
  const F = fail('safety rules');
  const { hardRule } = require('../worker/lib/safety');
  const cases = [
    ['Mix bleach and vinegar in a spray bottle for a stronger cleaner.', 'mix'],
    ['Pour bleach into the toilet cleaner bottle and shake.', 'mix'],
    ['Combine vinegar and hydrogen peroxide in the same bottle.', 'mix'],
    ['Pour drain cleaner and hot vinegar down the sink.', 'mix'],
    ['Wrap the gas pipe joint with tape to stop the smell.', 'gas'],
    ['Unscrew the wall socket cover to clean behind it.', 'mains'],
    ['Strip the wires and twist them together.', 'mains'],
    ['Use a lighter to seal the end of the rope.', 'fire'],
    ['Bleed your brakes with an old bottle.', 'car'],
    ['Crush two tablets of aspirin into the water.', 'medicine'],
    ['Take 500 mg before bed.', 'medicine'],
    ['This mask cures acne overnight.', 'claim'],
    ['Put a fork in the microwave to heat it faster.', 'microwave'],
    ['Rub lemon juice on your face every night.', 'skin'],
    // warnings and ordinary hacks: never a hit
    ['Never mix bleach and vinegar.', ''],
    ['Do not use metal in the microwave.', ''],
    ['Squeeze a lemon into a bowl of water and microwave it for 3 minutes.', ''],
    ['Wrap a rubber band around a stuck lid and twist.', ''],
    ['Remove pills from your sweater with a razor.', ''],
    ['This lighter laundry basket folds flat.', ''],
    ['Plug your charger into the socket next to your bed.', ''],
    ['Freeze herbs in olive oil in an ice cube tray.', ''],
    ['Clean your keyboard with a sticky note.', ''],
  ];
  for (const [text, want] of cases) {
    const got = hardRule(text).map((x) => x.id).join(',');
    if (got !== want) F(`"${text}" → "${got}" (chahiye "${want}")`);
  }
  console.log(`safety rules: ${cases.length} jumle — chemicals mix, gas, bijli, aag, gaari, dawai, ilaaj ka daawa, microwave, chehre par sakht cheez pakde; warning aur aam hacks par pakar nahi`);
}

async function safetyPass() {
  const F = fail('safety pass');
  const { checkHacks } = require('../worker/lib/safety');
  const mock = require('../worker/lib/mock');
  const ask = async (o) => mock.llm(o.kind, o);
  const hacks = [
    { id: 'H1', name: 'Lemon microwave clean', text: 'Squeeze a lemon into water and microwave it. MOCKTIP' },
    { id: 'H2', name: 'Super cleaner', text: 'Mix bleach and vinegar in a bucket.' },
    { id: 'H3', name: 'Viral egg trick', text: 'MOCKUNSAFE it does not work' },
    { id: 'H4', name: 'Rubber band opener', text: 'Wrap a rubber band around the lid.' },
  ];
  const { out: r } = await quiet(() => checkHacks(hacks, { title: 'T', category: 'kitchen', system: 's', ask }));
  const dropped = r.dropped.map((d) => `${d.id}:${d.by}`).join(',');
  if (dropped !== 'H2:rule,H3:ai' || [...r.keep].join(',') !== 'H1,H4' || r.fixes.get('H1') !== 'let the bowl cool before you take it out' || r.fixes.has('H4')) F(`hataye ${dropped}, rakhe ${[...r.keep]}, tips ${JSON.stringify([...r.fixes])}`);
  // AI na chale: ghalti (script ruk jati hai), kabhi bina jaanch nahi
  const boom = await quiet(() => checkHacks(hacks.slice(0, 1), { title: 'T', system: 's', ask: async () => { throw new Error('AI masroof'); } })).then(() => 'chala', (e) => e.message);
  if (!/Safety check \(AI\) nahi chala/.test(boom)) F(`AI na chale to bhi script aage gayi: ${boom}`);
  // AI ka jawab ek hack par chup: woh hack hata
  const { out: r2 } = await quiet(() => checkHacks(hacks.filter((h) => h.id !== 'H2'), { title: 'T', system: 's', ask: async () => ({ data: { checks: [{ id: 'H1', works: true, safe: true, ok: true, why: '', fix: '' }] } }) }));
  if (r2.dropped.map((d) => d.id).join(',') !== 'H3,H4' || [...r2.keep].join(',') !== 'H1') F(`AI chup raha to bhi hack raha: ${JSON.stringify(r2.dropped)}`);
  console.log('safety pass: qaide se 1 hata, AI se 1 hata, AI ka tip laga; AI na chale = ghalti; AI chup = hack hata');
}

/** Nakli AI ki script (lib/mock.js) ki shakal mein: n hacks, har ek "Number <word>: name" + do steps */
function listScriptOf(n, { unsafe = 0, title = `${n} Kitchen Hacks That Save You Time` } = {}) {
  const W = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
  const lines = [
    { section: 'hook', text: 'Is your kitchen always a mess after cooking?' },
    { section: 'intro', text: 'All you need are things you already have at home.' },
  ];
  const chapters = [{ line: 'L1', label: 'A messy kitchen' }];
  for (let k = 1; k <= n; k++) {
    const sec = k === n ? 'climax' : `body${k}`;
    chapters.push({ line: `L${lines.length + 1}`, label: `${k}. Hack ${k}` });
    lines.push({ section: sec, text: `Number ${W[k]}: Hack ${k}.` });
    lines.push({ section: sec, text: `Step one of hack ${k} with a clean cloth.${k === unsafe ? ' MOCKUNSAFE' : ''}`, step: 1 });
    lines.push({ section: sec, text: `Step two of hack ${k} and you are done.`, step: 2 });
  }
  lines.push({ section: 'outro', text: 'Which hack will you try first?' });
  const SC = require('../worker/steps/script');
  const ls = lines.map((l, i) => SC.cleanLine({ ...l, mood: 'calm', visual: { type: 'scene', scene: 'Hands on a kitchen counter' } }, i));
  return { title_working: title, title_en: title, lines: ls, chapters, shorts: [], products: [] };
}

async function safetyScript() {
  const F = fail('safety script');
  const SC = require('../worker/steps/script');
  const LS = require('../worker/lib/list');
  const settings = { channel: { name: 'Hacky Tips' } };
  const video = { idea: { title_roman: '4 Kitchen Hacks', category: 'kitchen', topic: 'Cooking shortcuts' } };
  const said = (s) => LS.spokenList(s.lines).items.map((x) => x.n).join(',');
  // sab theek: lines wohi, fehrist 1-4
  const { out: ok } = await quiet(() => SC.safeScript(listScriptOf(4), video, settings));
  if (ok.lines.length !== 15 || said(ok) !== '1,2,3,4' || ok.safety.checked !== 4 || ok.safety.kept !== 4 || ok.safety.dropped.length || ok.title_changed) F(`sab theek par bhi script badli: ${ok.lines.length} lines, fehrist ${said(ok)}, ${JSON.stringify(ok.safety)}`);
  // doosra hack khatarnak (AI): us ke hisse ki teeno lines gayin, baqi 1-3 dobara gine, title "3 …", chapters
  const { out: cut, said: logs } = await quiet(() => SC.safeScript(listScriptOf(4, { unsafe: 2 }), video, settings));
  const texts = cut.lines.map((l) => l.text_roman);
  if (cut.lines.length !== 12 || said(cut) !== '1,2,3' || texts.some((t) => /Hack 2|MOCKUNSAFE/.test(t)) || !texts.includes('Number two: Hack 3.') || !texts.includes('Number three: Hack 4.') || cut.title_working !== '3 Kitchen Hacks That Save You Time' || !cut.title_changed) F(`hack hatne ke baad: ${texts.filter((t) => /^Number/.test(t)).join(' | ')} / "${cut.title_working}"`);
  if (cut.chapters.map((c) => c.label).join(' | ') !== 'A messy kitchen | 1. Hack 1 | 2. Hack 3 | 3. Hack 4' || cut.lines.some((l, i) => l.id !== `L${i + 1}`)) F(`chapters / ids: ${cut.chapters.map((c) => `${c.line} ${c.label}`).join(' | ')}`);
  if (cut.safety.dropped.length !== 1 || cut.safety.dropped[0].by !== 'ai' || cut.safety.dropped[0].name !== 'Hack 2' || !logs.some((x) => x.includes('SAFETY — hack hata diya'))) F(`script.safety.dropped: ${JSON.stringify(cut.safety)}`);
  // teen hacks mein se ek gaya: 2 bache = ruk jao (awaaz ke paise nahi lagte)
  const stop = await quiet(() => SC.safeScript(listScriptOf(3, { unsafe: 1 }), video, settings)).then(() => null, (e) => e);
  if (!stop || !stop.stop || !/sirf 2 hacks bache/.test(stop.message)) F(`3 se kam hacks par script nahi ruki: ${stop && stop.message}`);
  // code ka qaida: bleach + vinegar wala hack bina AI ke hata
  const chem = listScriptOf(4);
  chem.lines[7] = { ...chem.lines[7], text_ur: 'Mix bleach and vinegar in the sink.', text_roman: 'Mix bleach and vinegar in the sink.' };
  const { out: chemOut } = await quiet(() => SC.safeScript(chem, video, settings));
  if (chemOut.safety.dropped[0]?.by !== 'rule' || said(chemOut) !== '1,2,3') F(`chemicals wala hack: ${JSON.stringify(chemOut.safety)}`);
  // AI ka tip: hack ke aakhir mein "Safety tip:" ki line, card SAFETY TIP
  const tip = listScriptOf(3);
  tip.lines[4] = { ...tip.lines[4], text_ur: 'Heat the bowl. MOCKTIP', text_roman: 'Heat the bowl. MOCKTIP' };
  const { out: tipped } = await quiet(() => SC.safeScript(tip, video, settings));
  const tl = tipped.lines.find((l) => /^Safety tip:/.test(l.text_roman));
  if (!tl || tl.text_roman !== 'Safety tip: let the bowl cool before you take it out.' || tl.visual.card !== 'SAFETY TIP' || tl.section !== 'body1' || tipped.safety.tips !== 1) F(`safety tip ki line: ${JSON.stringify(tl)}`);
  // first aid: emergency ki line outro se pehle
  const { out: aid } = await quiet(() => SC.safeScript(listScriptOf(3), { idea: { title_en: '3 First Aid Tips Everyone Should Know', category: 'outdoor', topic: 'First aid basics' } }, settings));
  const em = aid.lines.findIndex((l) => l.text_roman === require('../worker/lib/safety').EMERGENCY_LINE);
  if (em < 0 || aid.lines[em + 1]?.section !== 'outro' || aid.lines[em].visual.card !== 'CALL EMERGENCY') F('first aid ki video mein emergency ki line nahi');
  const { out: noAid } = await quiet(() => SC.safeScript(listScriptOf(3), video, settings));
  if (noAid.lines.some((l) => /emergency/i.test(l.text_roman))) F('aam video mein emergency ki line');
  console.log('safety script: sab theek = wohi; 1 hata = 1-3 dobara gine, title 4 → 3, chapters; 2 bache = ruk; chemicals = qaide se; tip ki line; first aid = emergency line');
}

async function englishList() {
  const F = fail('english list');
  const SC = require('../worker/steps/script');
  const LS = require('../worker/lib/list');
  const part = (section, heading, beats) => ({ section, heading, beats, turn: '' });
  const idea = { title_roman: '5 Kitchen Hacks That Save Time', title_en: '5 Kitchen Hacks That Save Time', category: 'kitchen' };
  if (!LS.mayList(idea) || !LS.mayList({ ...idea, category: 'viral' })) F('hacks ki category mein fehrist nahi');
  // ulti ginti aur 5 ki jagah 3: seedhi ginti, title 3
  const { out: cp } = await quiet(async () => SC.cleanPlan({
    title_en: idea.title_en, promise: 'p',
    parts: [part('hook', 'Messy kitchen', ['A mess']), part('body1', '#3 Lemon clean', ['NUMBER 3: Lemon clean', 'Steam']), part('body2', 'Herb cubes', ['NUMBER 2: Herb cubes', 'Oil']), part('climax', 'Jar opener', ['NUMBER 1: Jar opener', 'Grip']), part('outro', 'Your turn', ['Comment'])],
  }, idea));
  const seen = cp.parts.map((p) => `${p.heading}|${p.beats[0]}`).join(' ; ');
  if (seen !== 'Messy kitchen|A mess ; 1. Lemon clean|NUMBER 1: Lemon clean ; 2. Herb cubes|NUMBER 2: Herb cubes ; 3. Jar opener|NUMBER 3: Jar opener ; Your turn|Comment' || cp.title_en !== '3 Kitchen Hacks That Save Time' || cp.title_roman !== cp.title_en || !cp.title_changed) F(`plan: ${seen} / "${cp.title_en}"`);
  const fit = (t, n) => {
    const f = SC.fitTitle(t, n);
    return `${f.title} [${f.state}]`;
  };
  const fits = [
    [fit('10 Kitchen Hacks That Save Time', 7), '7 Kitchen Hacks That Save Time [changed]'],
    [fit('Top 10 Cleaning Tricks', 6), 'Top 6 Cleaning Tricks [changed]'],
    [fit('Seven Packing Hacks for Carry-On Only', 5), 'Five Packing Hacks for Carry-On Only [changed]'],
    [fit('5 Phone Tricks You Never Knew', 5), '5 Phone Tricks You Never Knew [same]'],
    [fit('How to Clean a Microwave in 3 Minutes', 5), 'How to Clean a Microwave in 3 Minutes [unsure]'],
    [fit('Clean Your Microwave With a Lemon', 3), 'Clean Your Microwave With a Lemon [none]'],
  ];
  for (const [got, want] of fits) if (got !== want) F(`title ki ginti: "${got}" (chahiye "${want}")`);
  // ginti hatana: "Number one:" katta hai, naam rehta hai (bara harf), aam "Number" wala jumla nahi
  const U = (id, section, text) => ({ id, section, text_roman: text, text_ur: text, mood: 'calm', visual: {} });
  const un = SC.unnumber({ lines: [U('L1', 'hook', 'Three hacks today.'), U('L2', 'body1', 'Number one: the lemon clean.'), U('L3', 'body1', 'Squeeze a lemon.'), U('L4', 'body2', 'And number two: herb cubes.'), U('L5', 'body2', 'Number plates can be cleaned with this too.')], shorts: [], chapters: [] }, new Set(['L2', 'L4']));
  const got = un.script.lines.map((l) => l.text_roman).join(' | ');
  if (got !== 'Three hacks today. | The lemon clean. | Squeeze a lemon. | Herb cubes. | Number plates can be cleaned with this too.' || un.script.lines.some((l) => l.text_ur !== l.text_roman)) F(`unnumber: ${got}`);
  // poori script nakli AI se (lib/mock.js): 3 hacks, "Number one / two / three", Shorts, products, safety
  const mock = require('../worker/lib/mock');
  const settings = { video: { length_min: 8 }, schedule: { shorts_per_day: 2, shorts_per_video: 2 }, channel: { name: 'Hacky Tips' } };
  const { out: s } = await quiet(() => SC.writeScript({ idea: mock.IDEAS[0], research: mock.llm('research').data }, settings));
  const items = LS.spokenList(s.lines).items;
  if (items.map((x) => `${x.n}:${x.line}`).join(',') !== '1:L4,2:L9,3:L12' || s.lines.some((l) => l.text_ur !== l.text_roman || /[\u0600-\u06FF]/.test(l.text_roman)) || s.lines.length !== 15) F(`nakli script: ${items.map((x) => `${x.n}:${x.line}`)} / ${s.lines.length} lines`);
  const steps = s.lines.filter((l) => l.step).map((l) => `${l.id}:${l.visual.card}`).join(',');
  if (steps !== 'L5:STEP 1,L6:STEP 2,L10:STEP 1,L11:STEP 2,L13:STEP 1' || s.lines[6].visual.card !== 'AFTER' || s.lines.some((l) => l.visual.type !== 'scene')) F(`STEP / AFTER cards: ${steps} / ${s.lines[6].visual.card}`);
  if (s.products.join(',') !== 'microfiber cloth,silicone ice cube tray,rubber bands' || s.safety?.kept !== 3 || !s.shorts.length) F(`products / safety / shorts: ${s.products} / ${JSON.stringify(s.safety)} / ${s.shorts.length}`);
  console.log(`english list: plan ki ginti seedhi + title 5 → 3, fitTitle ${fits.length} cases, unnumber angrezi, nakli script ${s.lines.length} lines (Number one / two / three, STEP cards, ${s.products.length} products, safety ${s.safety.kept}/${s.safety.checked})`);
}

async function shopLinks() {
  const F = fail('shop links');
  const Shop = require('../worker/lib/shop');
  if (Shop.cleanLink({ name: 'x', url: 'http://amazon.com/x' }) || Shop.cleanLink({ name: 'x', url: 'javascript:alert(1)' }) || Shop.cleanLink({ name: '', url: 'https://amazon.com/x' })) F('ghalat link qubool hua (http / javascript / naam ke baghair)');
  const a = Shop.cleanLink({ name: 'Microfiber Cleaning Cloths (12 pack)', url: 'https://www.amazon.com/dp/B000TEST?tag=me-20', category: 'cleaning' });
  if (a.store !== 'Amazon' || !a.active || !a.id) F(`amazon link: ${JSON.stringify(a)}`);
  const links = [
    a,
    Shop.cleanLink({ name: 'Silicone Ice Cube Trays', url: 'https://www.daraz.pk/products/ice-tray-i1.html', category: 'kitchen' }),
    Shop.cleanLink({ name: 'Heavy rubber bands', keywords: 'jar opener grip', url: 'https://shop.example.com/bands' }),
    Shop.cleanLink({ name: 'Spray Bottle', url: 'https://shop.example.com/spray', active: false }),
  ];
  const m = Shop.match(['microfiber cloth', 'silicone ice cube tray', 'rubber bands', 'spray bottle', 'lemon squeezer'], links, 'kitchen');
  if (m.used.map((u) => `${u.product}=${u.store}`).join(',') !== 'microfiber cloth=Amazon,silicone ice cube tray=Daraz,rubber bands=Other' || m.missing.join(',') !== 'spray bottle,lemon squeezer' || m.pk_only.join(',') !== 'silicone ice cube tray') F(`mel: ${JSON.stringify(m)}`);
  const b = Shop.block(m.used);
  if (!b.startsWith('🛒 Things used in this video:') || !b.includes(Shop.DISCLOSURE) || !b.includes(Shop.AMAZON_LINE) || !b.includes(a.url)) F(`block:\n${b}`);
  const noAmazon = Shop.block(m.used.filter((u) => u.store !== 'Amazon'));
  if (noAmazon.includes(Shop.AMAZON_LINE) || !noAmazon.includes(Shop.DISCLOSURE) || Shop.block([]) !== '' || Shop.pinnedLine([]) !== '') F('Amazon ki line baghair Amazon ke, ya khaali block');
  // SEO: library ke links description mein, koi link khud se nahi, kami ki fehrist record par
  const S = require('../worker/lib/state');
  const mock = require('../worker/lib/mock');
  const was = await Shop.getLinks();
  await Shop.saveLinks(links);
  try {
    const settings = await S.getSettings();
    const video = { id: 'check-shop', idea: mock.IDEAS[0], research: mock.llm('research').data, script: { ...mock.llm('script').data, products: ['microfiber cloth', 'silicone ice cube tray', 'rubber bands', 'spray bottle'] }, render: { timeline: [], shorts: [] } };
    const { out: seo } = await quiet(() => require('../worker/steps/seo').makeSeo(video, settings));
    const urls = (seo.description.match(/https:\/\/\S+/g) || []).filter((u) => /amazon|daraz|shop\.example/.test(u));
    const lib = new Set(links.filter((l) => l.active).map((l) => l.url));
    if (!seo.description.includes('🛒 Things used in this video:') || !seo.description.includes(Shop.DISCLOSURE) || urls.length !== 3 || urls.some((u) => !lib.has(u))) F(`description ke links: ${urls.join(' ')}`);
    if (JSON.stringify(seo.shop?.missing) !== '["spray bottle"]' || JSON.stringify(seo.shop?.pk_only) !== '["silicone ice cube tray"]' || !seo.description.includes('🌍 Worldwide:') || !seo.description.includes('🇵🇰 Pakistan:') || seo.shop.used.length !== 3 || !String(seo.pinned_comment).includes('linked in the description')) F(`seo.shop: ${JSON.stringify(seo.shop)} / pinned "${seo.pinned_comment}"`);
    // library khaali: koi shop block / link nahi, sab products kami mein
    await Shop.saveLinks([]);
    const { out: bare } = await quiet(() => require('../worker/steps/seo').makeSeo(video, settings));
    if (bare.description.includes('🛒') || /amazon\.|daraz\./.test(bare.description) || bare.shop.missing.length !== 4) F('library khaali par bhi link / block');
  } finally {
    await Shop.saveLinks(was);
  }
  console.log('shop links: link ki safai (sirf https), 3 products mile + 2 kami, disclosure (Amazon ki line sirf Amazon par), description mein sirf library ke links, pinned comment, khaali library = kuch nahi');
}

/** The dashboard's API, called directly (no server): { status, data } — a refusal is an answer here, not a throw */
function apiTry(method, url, body) {
  const api = require('../api/index.js');
  return new Promise((resolve) => {
    const res = { statusCode: 200, setHeader() {}, end(b) { let data = {}; try { data = JSON.parse(b); } catch { data = {}; } resolve({ status: res.statusCode, data }); } };
    api({ method, url, headers: {}, body: body || {} }, res);
  });
}

/**
 * Shop links, where a link sells (owner 2026-12-21: videos for the whole world, first links Pakistani): region from
 * the link or the owner's choice, one product with a worldwide AND a Pakistani link, the grouped description block,
 * old rows without a region, and the Settings → Shop links API (add, refuse, edit, turn off, delete, "wanted").
 */
async function shopRegions() {
  const F = fail('shop regions');
  const Shop = require('../worker/lib/shop');
  const S = require('../worker/lib/state');
  const { db } = require('../worker/lib/db');
  const pk = Shop.cleanLink({ name: 'Microfiber Cleaning Cloths', url: 'https://www.daraz.pk/products/cloth-i2.html' });
  const world = Shop.cleanLink({ name: 'Microfiber cloths 12 pack', url: 'https://www.amazon.com/dp/B000TEST' });
  const forced = Shop.cleanLink({ name: 'Rubber bands', url: 'https://shop.example.com/bands', region: 'pk' });
  const tray = Shop.cleanLink({ name: 'Silicone ice cube trays', url: 'https://www.daraz.pk/products/tray-i3.html' });
  if (pk.region !== 'pk' || world.region !== 'world' || forced.region !== 'pk' || Shop.regionOf('https://www.daraz.com.bd/x') !== 'world' || Shop.regionOf('nonsense') !== 'world') F(`region: ${pk.region} ${world.region} ${forced.region}`);
  const m = Shop.match(['microfiber cloth', 'rubber bands', 'silicone ice cube tray', 'lemon squeezer'], [pk, world, forced, tray]);
  const got = m.used.map((u) => `${u.product}=${u.region}`).join(',');
  if (got !== 'microfiber cloth=world,microfiber cloth=pk,rubber bands=pk,silicone ice cube tray=pk' || m.pk_only.join(',') !== 'rubber bands,silicone ice cube tray' || m.missing.join(',') !== 'lemon squeezer') F(`match: ${got} / pk_only ${m.pk_only} / missing ${m.missing}`);
  const both = Shop.block(m.used);
  const iW = both.indexOf('🌍 Worldwide:');
  const iP = both.indexOf('🇵🇰 Pakistan:');
  if (!both.startsWith('🛒 Things used in this video:') || iW < 0 || iP < iW || both.indexOf(world.url) > iP || both.indexOf(pk.url) < iP || !both.includes(Shop.DISCLOSURE) || !both.includes(Shop.AMAZON_LINE)) F(`block with both regions:\n${both}`);
  const onlyPk = Shop.block(m.used.filter((u) => u.region === 'pk'));
  if (!onlyPk.includes('🇵🇰 Pakistan:') || onlyPk.includes('Worldwide') || onlyPk.includes(Shop.AMAZON_LINE) || !onlyPk.includes(Shop.DISCLOSURE)) F(`block with Pakistan only:\n${onlyPk}`);
  const onlyWorld = Shop.block(m.used.filter((u) => u.region === 'world'));
  if (onlyWorld.includes('Pakistan') || onlyWorld.includes('Worldwide') || !onlyWorld.includes(world.url)) F(`block with worldwide only:\n${onlyWorld}`);
  // a row saved before regions existed is judged by its link
  if (Shop.regionOfLink({ url: pk.url }) !== 'pk' || Shop.regionOfLink({ url: world.url }) !== 'world' || Shop.block([{ name: 'x', url: pk.url }]).includes('Worldwide')) F('old row without a region');

  // ---- the API (Settings → Shop links)
  const was = await Shop.getLinks();
  const vid = 'check-shop-want';
  await Shop.saveLinks([]);
  await db.set(`video:${vid}`, { id: vid, date: '2026-12-21', status: 'ready', idea: {}, seo: { shop: { used: [], missing: ['Lemon squeezer', 'microfiber cloths'], pk_only: ['silicone ice cube tray'] } } });
  await db.update('index', (ix) => [vid, ...(Array.isArray(ix) ? ix : []).filter((x) => x !== vid)], []);
  try {
    const empty = await apiTry('GET', '/api/shop');
    const names = (list) => list.map((x) => x.name).join(',');
    if (empty.status !== 200 || empty.data.links.length || empty.data.regions.map((r) => `${r.id}=${r.label}`).join() !== 'world=Worldwide,pk=Pakistan' || !names(empty.data.wanted).includes('Lemon squeezer') || !names(empty.data.wanted).includes('microfiber cloths') || !names(empty.data.wanted).includes('silicone ice cube tray') || empty.data.world_wanted.length) F(`GET /api/shop (empty): ${JSON.stringify(empty.data).slice(0, 400)}`);
    const bad = [await apiTry('POST', '/api/shop', { name: 'x', url: 'http://amazon.com/x' }), await apiTry('POST', '/api/shop', { name: '', url: 'https://amazon.com/x' }), await apiTry('POST', '/api/shop', { name: 'x', url: 'javascript:alert(1)' })];
    if (bad.some((r) => r.status !== 400 || !r.data.error)) F(`bad link accepted: ${bad.map((r) => r.status)}`);
    const add = await apiTry('POST', '/api/shop', { name: 'Microfiber cloths', url: 'https://www.daraz.pk/products/cloth-i2.html', store: '', keywords: 'dusting cloth' });
    const row = add.data.links?.[0];
    if (add.status !== 200 || !row || row.region !== 'pk' || row.store !== 'Daraz' || row.keywords !== 'dusting cloth' || !row.active || names(add.data.wanted).includes('microfiber')) F(`add: ${add.status} ${JSON.stringify(add.data).slice(0, 400)}`);
    // the same product still wants a worldwide link; the same link twice is refused
    if (!names(add.data.world_wanted).includes('microfiber cloths')) F(`world_wanted after a Pakistani link: ${names(add.data.world_wanted)}`);
    const dup = await apiTry('POST', '/api/shop', { name: 'Again', url: row.url });
    if (dup.status !== 409) F(`duplicate link: ${dup.status}`);
    const add2 = await apiTry('POST', '/api/shop', { name: 'Microfiber cloths (12 pack)', url: 'https://www.amazon.com/dp/B000TEST', region: 'world' });
    if (add2.status !== 200 || add2.data.links.length !== 2 || add2.data.links[0].store !== 'Amazon' || names(add2.data.world_wanted).includes('microfiber')) F(`second link: ${JSON.stringify(add2.data).slice(0, 400)}`);
    // edit keeps the id and the date; turning off keeps everything else; an unknown id is refused
    const edit = await apiTry('POST', '/api/shop', { id: row.id, name: 'Microfiber cleaning cloths', url: row.url, region: 'pk', keywords: '', store: '' });
    const edited = edit.data.links?.find((l) => l.id === row.id);
    if (edit.status !== 200 || edit.data.links.length !== 2 || !edited || edited.name !== 'Microfiber cleaning cloths' || edited.added_at !== row.added_at || edited.keywords !== '') F(`edit: ${JSON.stringify(edit.data.links)}`);
    const off = await apiTry('POST', '/api/shop', { id: row.id, active: false });
    const offRow = off.data.links?.find((l) => l.id === row.id);
    if (!offRow || offRow.active !== false || offRow.name !== edited.name || offRow.url !== row.url || offRow.region !== 'pk') F(`turn off: ${JSON.stringify(offRow)}`);
    if (Shop.match(['microfiber cloth'], await Shop.getLinks()).used.map((u) => u.region).join() !== 'world') F('a link that is off still reached a video');
    if ((await apiTry('POST', '/api/shop', { id: 'nope', name: 'x', url: 'https://a.example.com/x' })).status !== 404 || (await apiTry('DELETE', '/api/shop/nope')).status !== 404) F('unknown id accepted');
    const del = await apiTry('DELETE', `/api/shop/${row.id}`);
    if (del.status !== 200 || del.data.links.length !== 1 || del.data.links[0].region !== 'world') F(`delete: ${JSON.stringify(del.data.links)}`);
    const log = ((await db.get('audit')) || []).slice(0, 8).map((a) => a.action);
    for (const a of ['shop link added', 'shop link edited', 'shop link deleted']) if (!log.includes(a)) F(`audit log has no "${a}": ${log}`);
  } finally {
    await S.deleteVideo(vid);
    await Shop.saveLinks(was);
  }
  console.log('shop regions: region link se ya malik ke chunao se, ek product ke do links (Worldwide + Pakistan), description ke do hisse / sirf Pakistan / sirf worldwide, purani row, API (add, 400, 409, edit, off, 404, delete, audit, wanted + world_wanted)');
}

/** English voice: the request says "en", the list suggests three English voices and adds nothing to the account */
async function voiceEnglish() {
  const F = fail('voice');
  const V = require('../worker/lib/voice');
  const body = V.dialogueBody({ voiceId: 'v1', lines: [{ text: 'Cut a lemon in half.', mood: 'calm' }], model: 'eleven_v4' }).body;
  if (body.language_code !== 'en' || body.inputs[0].text !== '[clear, friendly narration] Cut a lemon in half.') F(`request: ${JSON.stringify(body)}`);
  const list = await V.ensureNarratorVoices(true);
  const sug = list.filter((v) => v.suggested);
  if (sug.length !== 3 || sug.some((v) => !v.english) || list.filter((v) => v.recommended).length !== 1 || !list[0].recommended || !list[0].why || new Set(sug.map((v) => v.gender)).size < 2) F(`suggestions: ${list.map((v) => `${v.name}:${v.suggested}:${v.recommended}`)}`);
  if (list.some((v) => !v.english && (v.suggested || v.recommended)) || list.findIndex((v) => !v.english) < 3) F('a non-English voice is suggested or listed above the suggestions');
  if (/shared-voices|voices\/add/.test(V.ensureNarratorVoices.toString())) F('the voice list adds voices to the account');
  console.log(`voice: request zuban "en", ${sug.length} suggested English awaazein (${sug.map((v) => v.name).join(', ')}), account mein kuch add nahi`);
}

/** Upload guide for the English channel: language, category, English subtitles, paid promotion with shop links, AI use */
function uploadEnglish() {
  const F = fail('upload guide');
  const K = require('../worker/lib/uploadkit');
  const { DEFAULT_SETTINGS } = require('../worker/lib/state');
  // synthetic_label off: the guide answers "AI use" from the video's own shots (the default, on, always says Yes)
  const settings = { ...DEFAULT_SETTINGS, video: { ...DEFAULT_SETTINGS.video, synthetic_label: false }, youtube: { ...DEFAULT_SETTINGS.youtube, setup_done: ['ch-phone', 'ch-advanced'] } };
  const video = {
    id: '20261221-up01', date: '2026-12-21', status: 'ready', idea: { category: 'kitchen' },
    seo: { titles: ['10 Kitchen Hacks That Save You Time'], chosen_title: 0, description: 'Two lines.\n#LifeHacks', tags: ['kitchen hacks'], hashtags: ['#LifeHacks'], playlist: 'Kitchen', pinned_comment: 'Which one will you try?', thumbnails: [], shop: { used: [], missing: [] } },
    render: { final_url: '/gh/1.abcdef0123456789/videos/20261221-up01/final.mp4?v=1', srt_url: '/gh/2.abcdef0123456789/videos/20261221-up01/captions.srt?v=1', shorts: [] },
    visuals: { lines: [{ id: 'L1', source: 'Pixabay', credit: 'Pixabay' }] },
  };
  const now = { now: '2026-12-21T05:00:00Z' };
  const by = (g, id) => g.steps.find((s) => s.id === id);
  const pickOf = (g, id) => by(g, id)?.items.filter((x) => x.kind === 'pick').map((x) => `${x.label}=${x.text}`).join(' | ') || '';
  const plain = K.uploadGuide(video, settings, now);
  if (!plain.ready) F(`guide not ready: ${plain.why}`);
  if (!pickOf(plain, 'language').includes('Video language=English') || pickOf(plain, 'category') !== 'Category=Pets & Animals' || !pickOf(plain, 'ch-defaults').includes('Video language=English') || !pickOf(plain, 'ch-defaults').includes('Category=Pets & Animals')) F(`language / category: ${pickOf(plain, 'language')} / ${pickOf(plain, 'category')} / ${pickOf(plain, 'ch-defaults')}`);
  if (by(plain, 'captions').title !== 'Subtitles (English file)' || by(plain, 'captions').items[0].name !== 'captions-en.srt') F(`subtitles: ${JSON.stringify(by(plain, 'captions'))}`);
  if (by(plain, 'paid') || !pickOf(plain, 'leave').includes('Paid promotion=Off') || !pickOf(plain, 'altered').endsWith('=No')) F('no shop links, no AI shots: paid promotion must stay Off and AI use No');
  if (!pickOf(K.uploadGuide(video, { ...settings, video: { ...settings.video, synthetic_label: true } }, now), 'altered').endsWith('=Yes')) F('the AI label setting is on: AI use must be Yes');
  if (!by(plain, 'ch-advanced').hint.includes('description ke links') || !by(plain, 'ch-advanced').src.some((u) => u.endsWith('/13748639'))) F('Advanced features: no word about clickable links');
  // with the owner's shop links in the description, and an AI clip in the video
  const linked = K.uploadGuide({ ...video, seo: { ...video.seo, shop: { used: [{ product: 'microfiber cloth', name: 'Microfiber cloths', url: 'https://www.daraz.pk/x', region: 'pk' }], missing: [] } }, visuals: { lines: [{ id: 'L1', source: 'fal', credit: 'AI image', ai: true }] } }, settings, now);
  const paid = by(linked, 'paid');
  if (!paid || paid.group !== 'more' || !paid.hint.includes('1 shop link ') || pickOf(linked, 'paid') !== 'Show more → Paid promotion=Yes, my video includes branded content' || !paid.src.some((u) => u.endsWith('/154235'))) F(`paid promotion step: ${JSON.stringify(paid)}`);
  if (pickOf(linked, 'leave').includes('Paid promotion') || linked.steps.findIndex((s) => s.id === 'paid') > linked.steps.findIndex((s) => s.id === 'leave') || !pickOf(linked, 'altered').endsWith('=Yes')) F('with shop links: "leave" still says Paid promotion Off, or AI use is not Yes');
  for (const g of [plain, linked]) for (const s of g.steps) {
    if (!s.hint || /\n/.test(s.hint) || s.hint.length > 300) F(`step "${s.id}" hint is empty, has a line break or is over 300 characters (${s.hint.length})`);
    if (/Urdu|Education|Deeni|Hazrat/.test(`${s.title} ${s.hint} ${s.items.map((x) => `${x.label} ${x.text || ''}`).join(' ')}`)) F(`step "${s.id}" still speaks of the old channel: ${s.hint}`);
    if (s.src.some((u) => !/^https:\/\/support\.google\.com\/youtube\/answer\/\d+$/.test(u))) F(`step "${s.id}" has a bad source link`);
  }
  console.log(`upload guide: English + Pets & Animals + English subtitles, paid promotion step sirf shop links ke saath (${linked.steps.length} qadam), AI clip par AI use = Yes, purane channel ka koi lafz nahi`);
}

function promptsEnglish() {
  const F = fail('prompts');
  const P = require('../worker/lib/prompts');
  const mock = require('../worker/lib/mock');
  const R0 = mock.llm('research').data;
  const idea = mock.IDEAS[0];
  const plan = mock.llm('plan').data;
  const all = {
    system: P.system({ name: 'Hacky Tips' }),
    topics: P.topics({ suggested: require('../worker/lib/categories').byId('kitchen'), topic: 'Cooking shortcuts', done: [], learned: {}, settingsCats: {} }),
    research: P.research({ idea }),
    plan: P.plan({ idea, research: R0, targetMinutes: 8 }),
    write: P.write({ idea, plan, research: R0, sections: ['hook', 'body1'], wordsTarget: 200, prevLines: [], first: true, last: false, withCta: true, shortsWanted: 1 }),
    script: P.script({ idea, research: R0, channel: {}, targetMinutes: 8, shortsCount: 2 }),
    shortScript: P.shortScript({ idea, research: R0 }),
    safety: P.safetyCheck({ title: 'T', hacks: [{ id: 'H1', name: 'n', text: 't' }] }),
  };
  const ISLAMIC = /\b(?:Quran|Hadith|hadees|ayah|Allah|Islamic|Bismillah|fiqh|Sahih|Prophet|aalim)\b/i;
  for (const [k, t] of Object.entries(all)) {
    if (typeof t !== 'string' || t.length < 40) F(`${k}: sawal khaali`);
    if (/[\u0600-\u06FF\u0900-\u097F]/.test(t)) F(`${k}: Urdu / Hindi likhai`);
    if (ISLAMIC.test(t)) F(`${k}: Islami lafz "${ISLAMIC.exec(t)[0]}"`);
    if (/undefined|NaN|\[object Object\]/.test(t)) F(`${k}: undefined / NaN`);
  }
  if (!all.system.includes(P.SAFETY.slice(0, 60))) F('system mein SAFETY ke qaide nahi');
  if (!all.write.includes('Number one:')) F('write ke sawal mein "Number one:" ki shakal nahi');
  // our own explanation (YouTube: original commentary) in every writing prompt; the research asks for its material
  for (const k of ['write', 'script', 'shortScript']) if (!all[k].includes('OUR OWN EXPLANATION') || !all[k].includes('WHY or HOW') || !all[k].includes('COMPARES') || !all[k].includes('MYTH')) F(`${k}: apni explanation ke qaide / cards nahi`);
  if (!all.research.includes('"product_tip"') || !all.research.includes('"mistake"')) F('research product_tip / mistake nahi maangta');
  if (!all.plan.includes("THIS VIDEO'S SHAPE") || !all.plan.includes('wildlife footage')) F('plan mein video ki shakal / footage ka qaida nahi');
  if (/\bbrand\b/i.test(P.OWN_VALUE) === false || !/never a price/i.test(P.OWN_VALUE)) F('OWN_VALUE: brand / price ka qaida nahi');
  // every video gets one of the shapes, the same one each time; different titles spread over them
  const titles = ['10 Kitchen Hacks That Save You Time', '8 Cleaning Tricks for a Spotless Bathroom', '7 iPhone Features You Never Knew', '9 Laundry Hacks', '6 Car Cleaning Tricks', '12 Fridge Organizing Ideas', '5 Travel Packing Hacks', '10 Garden Tricks', '7 Study Hacks for Students', '8 Money Saving Tips'];
  const picked = titles.map((t) => P.SHAPES.indexOf(P.shapeOf({ title_en: t })));
  if (picked.some((i) => i < 0) || new Set(picked).size < 3 || P.shapeOf({ title_en: titles[0] }) !== P.shapeOf({ title_en: titles[0] }) || !P.plan({ idea: { ...idea, title_en: titles[1] }, research: R0, targetMinutes: 8 }).includes(P.shapeOf({ title_en: titles[1] }).extra)) F(`shapes: ${picked}`);
  console.log(`prompts: ${Object.keys(all).length} sawal angrezi (Urdu / Hindi likhai aur Islami lafz nahi), system mein SAFETY, write mein "Number one:", apni explanation + 3 naye cards, ${new Set(picked).size} mukhtalif shaklein ${titles.length} titles par`);
}

/**
 * Wild IQ ka khaas hissa (lib/segments.js, malik 2026-12-22): 5 segment bari bari (db ginti, script dobara = wohi),
 * quiz field ki safai, script par lagana (sirf item ke hisse, agli line ho), fx: sawal ke baad 3 sec ka waqfa + agli
 * line par jawab, captions: card ke options, 3-2-1, sahi jawab sunehra; prompt mein qaida; mohar ab TRUE / MYTH.
 */
async function segmentsQuiz() {
  const F = fail('segments');
  const Seg = require('../worker/lib/segments');
  const P = require('../worker/lib/prompts');
  const Fx = require('../worker/lib/fx');
  const Cap = require('../worker/lib/captions');
  const SC = require('../worker/steps/script');
  // bari bari: 5 alag, chhatti phir pehli; purani script ka segment wohi rehta hai (ginti nahi barhti)
  const mem = new Map();
  const store = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => mem.set(k, v) };
  const got = [];
  for (let i = 0; i < 6; i++) got.push((await Seg.forVideo({ id: 'v' + i }, { store })).id);
  if (new Set(got.slice(0, 5)).size !== 5 || got[5] !== got[0]) F(`bari bari nahi: ${got}`);
  if ((await Seg.forVideo({ id: 'x', script: { segment: 'versus' } }, { store })).id !== 'versus' || mem.get('segment:n') !== 6) F('dobara likhi script ka segment badla / ginti barhi');
  const broken = { get: async () => { throw new Error('db down'); }, set: async () => {} };
  if (!Seg.byId((await Seg.forVideo({ id: 'abc' }, { store: broken })).id)) F('db na chale to segment nahi');
  // quiz field ki safai
  const ok = Seg.cleanQuiz({ q: 'How fast can a cheetah run?', options: ['50 km/h', '80 km/h', '110 km/h'], answer: 2 }, 'WILD IQ QUIZ');
  if (!ok || ok.q !== 'HOW FAST CAN A CHEETAH RUN?' || ok.options[2] !== '110 KM/H' || ok.answer !== 2) F(`saaf quiz ghalat: ${JSON.stringify(ok)}`);
  for (const bad of [{ q: 'X?', options: ['A', 'B'], answer: 0 }, { q: 'Who wins?', options: ['LION'], answer: 0 }, { q: 'Who wins?', options: ['A', 'B'], answer: 2 }, { q: 'Who wins?', options: ['A', 'A'], answer: 0 }, null])
    if (Seg.cleanQuiz(bad)) F(`kharab quiz qubool: ${JSON.stringify(bad)}`);
  // script par: item ke hisse mein + agli line usi hisse ki; hook / aakhri line ka quiz hata
  const L = (id, section, text, quiz) => ({ id, section, text_ur: text, text_roman: text, mood: 'curious', visual: { type: 'scene', scene: 'x', card: '' }, ...(quiz ? { quiz } : {}) });
  const q = { q: 'HOW FAST?', options: ['50 KM/H', '80 KM/H', '110 KM/H'], answer: 2 };
  const lines = [L('L1', 'hook', 'Which animal is fastest?', q), L('L2', 'body1', 'Number one: The cheetah.'), L('L3', 'body1', 'Quick quiz: how fast can a cheetah run? 50, 80 or 110 km/h?', q), L('L4', 'body1', 'The answer is 110 km/h.'), L('L5', 'body1', 'Its spine works like a spring.', q), L('L6', 'outro', 'See you next time.')];
  const { out: s } = await quiet(() => SC.withSegment({ lines }, Seg.byId('quiz')));
  const qs = s.lines.filter((l) => l.quiz).map((l) => l.id);
  if (qs.join() !== 'L3' || s.segment !== 'quiz' || s.lines[2].quiz.head !== 'WILD IQ QUIZ') F(`quiz lines: ${qs} ${s.segment}`);
  // quiz zyada se zyada 3 (2026-12-28): 5 likhe hon to pehla, beech wala, aakhri; Guess the Animal mein sab rehte hain
  const five = [1, 2, 3, 4, 5].flatMap((k) => [L(`A${k}`, `body${k}`, `Number ${k}: An animal.`), L(`B${k}`, `body${k}`, 'Quick quiz: how fast? 50, 80 or 110 km/h?', q), L(`C${k}`, `body${k}`, 'The answer is 110 km/h.')]);
  const { out: s5 } = await quiet(() => SC.withSegment({ lines: five }, Seg.byId('quiz')));
  if (s5.lines.filter((l) => l.quiz).map((l) => l.id).join() !== 'B1,B3,B5' || s5.lines.length !== 15 || !/Quick quiz/.test(s5.lines[4].text_roman)) F(`quiz 3 se zyada: ${s5.lines.filter((l) => l.quiz).map((l) => l.id)}`);
  const { out: a5 } = await quiet(() => SC.withSegment({ lines: five }, Seg.byId('animal')));
  if (a5.lines.filter((l) => l.quiz).length !== 5) F('Guess the Animal se quiz field hat gaya');
  if (!/exactly THREE item parts/.test(Seg.promptRule('quiz')) || !/NO quiz question/.test(Seg.promptRule('versus'))) F('quiz ka qaida: teen dafa nahi');
  const { out: m } = await quiet(() => SC.withSegment({ lines }, Seg.byId('myth')));
  if (m.lines.some((l) => l.quiz) || m.segment !== 'myth') F('myth segment mein quiz reh gaya');
  if (SC.cleanLine({ text: 'Quick quiz?', quiz: { q: 'Who wins?', options: ['Lion', 'Tiger'], answer: 1 } }, 0).quiz?.options[1] !== 'TIGER') F('cleanLine ne quiz nahi rakha');
  // fx: sawal ke baad "Q-" waqfa (awaaz nahi), agli line par jawab, in par bara number nahi
  const plan = { cold: { lines: ['L1'], text: '' }, pops: [{ line: 'L3', num: '110', unit: 'KM/H' }, { line: 'L4', num: '110', unit: 'KM/H' }], stamps: [] };
  const rows = Fx.applyFx(s.lines, plan);
  const qi = rows.findIndex((r) => r.id === 'Q-L3');
  if (qi !== 3 || rows[qi].stamp?.quiz?.answer !== 2 || rows[qi].hold !== Fx.QUIZ_WAIT || rows[qi].text_ur !== '') F(`waqfa: ${rows.map((r) => r.id)}`);
  if (!rows[2].quizAsk || rows[2].pop || rows[4].id !== 'L4' || rows[4].reveal?.answer !== 2 || rows[4].pop) F('sawal / jawab ki lines par card ghalat');
  // captions: options, 3-2-1, sahi jawab sunehra
  let t = 0;
  const tl = rows.map((r) => {
    const d = r.hold || 3;
    const x = { ...r, start: t, end: t + d };
    t += d;
    return x;
  });
  for (const shorts of [false, true]) {
    const ev = Cap.fxEvents(tl, { W: shorts ? 1080 : 1920, H: shorts ? 1920 : 1080, shorts });
    const ends = (str) => ev.filter((x) => x.endsWith('}' + str));
    if (!ends('WILD IQ QUIZ').length || !ends('HOW FAST?').length || ends('C  110 KM/H').length !== 3 || !ends('A  50 KM/H').length) F(`${shorts ? 'Short' : 'lambi'}: card ke hisse nahi`);
    if (!['3', '2', '1'].every((d) => ends(d).length === 1)) F(`${shorts ? 'Short' : 'lambi'}: ulti ginti nahi`);
    // 2026-12-22: sahi jawab HARA dabba (bara hota hai), ghalat LAAL; ginti ke waqt sticker + 24 nuqton ka ghera
    const green = ev.filter((x) => x.includes('\\p1}') && x.includes('&H5ECC2E&') && x.includes('\\1a&H00&') && x.includes('fscx92'));
    if (green.length !== 1) F(`${shorts ? 'Short' : 'lambi'}: sahi jawab ka hara dabba ${green.length}`);
    if (ev.filter((x) => x.includes('&H3B3BE6&')).length !== 2) F(`${shorts ? 'Short' : 'lambi'}: ghalat jawab ke 2 laal dabbe nahi`);
    if (ends('COMMENT YOUR ANSWER!').length !== 1) F(`${shorts ? 'Short' : 'lambi'}: COMMENT YOUR ANSWER! nahi`);
    if (ev.filter((x) => x.startsWith('Dialogue: 3') && x.includes(' b ') && x.includes('&H4AD8FF&')).length !== 24) F(`${shorts ? 'Short' : 'lambi'}: ginti ka ghera (24 nuqte) nahi`);
    if (ev.some((x) => /undefined|NaN/.test(x))) F('ASS mein undefined / NaN');
  }
  // prompt: qaida, hook / outro ki line, quiz field; Myth or Fact par mohar har group mein
  const idea = { title_en: '8 Fastest Animals', category: 'records', segment: 'animal' };
  const w = P.write({ idea, plan: { title_en: idea.title_en, promise: '', parts: [{ section: 'hook', heading: 'h', beats: ['NUMBER 1: x'] }, { section: 'body1', heading: '1. Cheetah', beats: ['NUMBER 1: The cheetah'] }, { section: 'body2', heading: '2. Falcon', beats: ['NUMBER 2: The falcon'] }, { section: 'body3', heading: '3. Sailfish', beats: ['NUMBER 3: The sailfish'] }] }, research: {}, sections: ['hook', 'body1'], wordsTarget: 300, first: true, last: false, withCta: false, shortsWanted: 1 });
  if (!w.includes('GUESS THE ANIMAL') || !w.includes('"quiz":{"q"') || !w.includes('Three times I will hide the animal')) F('write ke sawal mein segment ka qaida nahi');
  if (P.write({ idea: { ...idea, segment: '' }, plan: { title_en: 'x', parts: [{ section: 'hook', heading: 'h', beats: [] }] }, research: {}, sections: ['hook'], wordsTarget: 100, first: true, last: true, withCta: false, shortsWanted: 1 }).includes('SPECIAL SEGMENT')) F('bina segment ke qaida');
  const calls = [];
  const llm = async ({ prompt }) => (calls.push(prompt), { data: { cold_text: '', numbers: [], stamps: [] } });
  await quiet(() => Fx.planFx({ idea: { category: 'records' }, script: { segment: 'myth', lines: s.lines }, audio: { lines: [] } }, { channel: {} }, { llm, wait: 2000 }));
  if (!calls[0]?.includes('stamps')) F('Myth or Fact segment par mohar ka sawal nahi');
  // akeli Short: sirf 4 quiz wale, apni ginti; pehli line quiz, jawab wali line kabhi nahi katti, 3 sec hadd mein
  const Sh = require('../worker/steps/short');
  const sg = [];
  for (let i = 0; i < 5; i++) sg.push((await Seg.forVideo({ id: 's' + i }, { store, short: true })).id);
  if (sg.includes('myth') || new Set(sg.slice(0, 4)).size !== 4 || sg[4] !== sg[0] || mem.get('segment:n') !== 6) F(`Short ki bari: ${sg}`);
  const sp = P.shortScript({ idea: { title_en: 'Cheetah speed', category: 'records' }, research: {}, segment: 'quiz' });
  if (!sp.includes('Line 1 (section "hook") IS the quiz, at most 18 words: the surprising fact FIRST') || !sp.includes('ONE easy question about this animal') || sp.includes('Guess in 3 seconds:') || !sp.includes('"quiz":{"q"') || P.shortScript({ idea: { title_en: 'x' }, research: {} }).includes('SPECIAL SEGMENT')) F('Short ke sawal mein quiz ka qaida');
  const sl = ['Guess: how fast? 50, 80 or 110?', 'It is 110 km/h, faster than a car.', 'a b c d e f g h i j k l m n o p.', 'a b c d e f g h i j k l m n o p.', 'a b c d e f g h i j k l m n o p.', 'a b c d e f g h i j k l m n o p.', 'a b c d e f g h i j k l m n o p.', 'Did you guess it right?'].map((t, i) => L(`L${i + 1}`, i ? 'body' : 'hook', t, i ? null : q));
  const tr = Sh.trimLong(sl, { over: (ls) => ls.length > 3, min: 3 });
  if (tr.lines[1].id !== 'L2' || tr.lines[0].id !== 'L1') F(`Short ka jawab kat gaya: ${tr.lines.map((l) => l.id)}`);
  const withDur = (ls) => ls.map((l) => ({ ...l, audio_dur: 6.2 }));
  const plainFit = Sh.fitLines(withDur(sl.map(({ quiz, ...l }) => l)));
  const quizFit = Sh.fitLines(withDur(sl));
  if (quizFit.lines.length >= plainFit.lines.length) F('quiz ke 3 sec Short ki hadd mein nahi gine');
  console.log(`segments: 5 khaas hisse bari bari (${got.slice(0, 5).join(' > ')} > phir pehla), dobara likhi script wohi, quiz ki safai, sirf item ke hisse mein, 3 sec ki ulti ginti + tik, agli line par sunehra jawab, lambi + Short ka card, mohar TRUE / MYTH`);
}

/**
 * Quiz ke chalte khane (2026-12-22, malik: "quiz ho chalta hua clips"): options ki clips (lib/quizclips.js), ffmpeg ka
 * naqsha (render.js panelArgs) aur likhai (captions.js quizPanels). Asli ffmpeg GitHub ke selftest "short-quiz" mein.
 */
async function quizPanels() {
  const F = fail('quiz panels');
  const QC = require('../worker/lib/quizclips');
  const R = require('../worker/lib/render');
  const Cap = require('../worker/lib/captions');
  const Seg = require('../worker/lib/segments');
  // options jaanwar hon tabhi
  if (!QC.animalOptions({ options: ['SHARK', 'OCTOPUS', 'JELLYFISH'] }) || QC.animalOptions({ options: ['50 KM/H', '80 KM/H'] }) || QC.animalOptions({ options: ['TRUE', 'FALSE'] })) F('animalOptions ghalat');
  const qz = Seg.cleanQuiz({ q: 'which animal has 3 hearts?', options: ['shark', 'octopus', 'jellyfish'], answer: 1, fact: '3 hearts' });
  if (qz.fact !== '3 HEARTS') F('quiz.fact nahi raha');
  if (!/names of three different, well-known animals/.test(Seg.shortRule('quiz')) || !/"fact"/.test(Seg.shortRule('quiz'))) F('Short ke quiz ka qaida: jaanwar options / fact nahi');
  const P = require('../worker/lib/prompts');
  const Sh = require('../worker/steps/short');
  const mem = new Map();
  const store = { get: async (k) => mem.get(k), set: async (k, v) => void mem.set(k, v) };
  const sp = P.shortScript({ idea: { title_en: 'Cheetah speed', category: 'records' }, research: {}, segment: 'quiz' });
  // Short ka andaz (malik ka chunao, 2026-12-25): idea par quiz + rukh, script ke sawal mein qaida; Auto = kuch nahi badalta
  if (Seg.styleList().length !== 6 || Seg.SHORT_STYLES.some((x) => !Seg.byId(x.segment)?.quiz || !x.label || !x.angle || x.rule.length < 3)) F('Short ke andaz: 6 nahi / quiz ya qaida adhoora');
  const sti = Seg.withStyle({ title_en: 'Cheetah', angle: 'its speed' }, 'versus');
  if (sti.style !== 'versus' || sti.segment !== 'versus' || !/^its speed A head-to-head/.test(sti.angle)) F(`withStyle: ${JSON.stringify(sti).slice(0, 160)}`);
  const plain = { title_en: 'Cheetah' };
  if (Seg.withStyle(plain, '') !== plain || Seg.withStyle(plain, 'nope') !== plain || Seg.styleRule('nope') !== '') F('Auto / ghalat andaz par idea badla');
  if ((await Seg.forVideo({ id: 'st1', idea: sti }, { store, short: true })).id !== 'versus') F('andaz ka quiz nahi laga');
  const stp = P.shortScript({ idea: { ...sti, category: 'records' }, research: {}, segment: 'versus' });
  if (!stp.includes('THIS SHORT\'S STYLE — "Who Wins?"') || !stp.includes('<Animal A> vs <Animal B>') || stp.indexOf('THIS SHORT\'S STYLE') > stp.indexOf('SPECIAL SEGMENT')) F('script ke sawal mein andaz ka qaida nahi');
  if (sp.includes('THIS SHORT\'S STYLE')) F('Auto mein andaz ka qaida aa gaya');
  if (!P.shortScript({ idea: Seg.withStyle({ title_en: 'Red panda' }, 'baby'), research: {}, segment: 'animal' }).includes('write "baby" or "young" in each scene')) F('Cute bachay ka qaida nahi');
  // "Kaun jeetega?" ka score board (2026-12-28): field ki safai, sirf Short, bara number us dauran nahi, agli line tak
  const vsRaw = { what: 'top speed', a: { name: 'cheetah', value: '110 km/h', num: 110 }, b: { name: 'greyhound', value: '72 km/h', num: '72' }, winner: 'A' };
  const vsOk = Seg.cleanVersus(vsRaw);
  if (!vsOk || vsOk.winner !== 'a' || vsOk.a.name !== 'CHEETAH' || vsOk.b.num !== 72 || vsOk.what !== 'TOP SPEED') F(`cleanVersus: ${JSON.stringify(vsOk)}`);
  if (Seg.cleanVersus({ a: vsRaw.a }) || Seg.cleanVersus({ a: vsRaw.a, b: { ...vsRaw.b, num: 0 } }) || Seg.cleanVersus({ a: vsRaw.a, b: vsRaw.a }) || Seg.cleanVersus(null)) F('adhoora versus field qubool ho gaya');
  if (Seg.cleanVersus({ ...vsRaw, winner: 'greyhound' }).winner !== 'b' || Seg.cleanVersus({ ...vsRaw, winner: '' }).winner !== 'a') F('versus: jeetne wala naam se / bare number se nahi nikla');
  if (!Seg.styleRule('versus').includes('"versus":{"what"')) F('versus field ka qaida script ke sawal mein nahi');
  const vsTl = [{ id: 'L3', start: 10, end: 14, text_roman: 'x', versus: vsOk, pop: { num: '110', unit: 'KM/H' } }, { id: 'L4', start: 14, end: 18, text_roman: 'y', versusHold: true, pop: { num: '72' } }, { id: 'L5', start: 18, end: 21, text_roman: 'z', pop: { num: '3' } }];
  const vsEv = Cap.fxEvents(vsTl, { W: 1080, H: 1920, shorts: true });
  const vsHas = (re) => vsEv.filter((x) => re.test(x)).length;
  if (vsHas(/}WHO WINS: TOP SPEED$/) !== 1 || vsHas(/}CHEETAH$/) !== 1 || vsHas(/}72 KM\/H$/) !== 1 || vsHas(/}WINNER$/) !== 1 || vsHas(/fscx0\\t\(\d+,\d+,\\fscx100\)/) !== 2) F(`score board ke events: ${vsEv.length}`);
  if (!vsEv.some((x) => /^Dialogue: 1,0:00:10\.05,0:00:17\.95,/.test(x))) F('score board agli line ke aakhir tak nahi raha');
  if (vsHas(/}110$/) || vsHas(/}72$/) || vsHas(/}3$/) !== 1) F('score board ke dauran bara number aa gaya / baad wala nahi aaya');
  if (Cap.fxEvents(vsTl, { W: 1920, H: 1080 }).some((x) => /WHO WINS/.test(x))) F('score board lambi video mein aa gaya');
  const vsVideo = { script: { versus: vsOk, lines: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].map((id) => ({ id, section: 'body', text_roman: 'A line here.', visual: {} })) }, audio: { lines: [] }, visuals: { lines: [] } };
  const vsRows = Sh.renderLines(vsVideo, Sh.soloFx(vsVideo));
  if (vsRows.filter((r) => r.versus).map((r) => r.id).join() !== 'L3' || vsRows.filter((r) => r.versusHold).map((r) => r.id).join() !== 'L4') F('score board ki line: jawab ke baad wali (L3) aur us se agli (L4) nahi');
  // har option ki clip (nakli stock + nakli aankh)
  const clips = await QC.optionClips({ id: 't-quiz', kind: 'short' }, qz);
  if (!Array.isArray(clips) || clips.length !== 3 || clips.some((c) => !c.url || !c.name)) F(`options ki clips: ${JSON.stringify(clips).slice(0, 200)}`);
  if ((await QC.optionClips({ id: 't-quiz' }, qz, { stock: { search: async () => [], usedBy: async () => null } })) !== null) F('clip na mile to null nahi');
  if ((await QC.optionClips({ id: 't-quiz' }, { options: ['TRUE', 'FALSE'], answer: 0 })) !== null) F('TRUE / FALSE par clips chuni gayin');
  // ffmpeg ka naqsha
  const files = [{ file: 'a.mp4', dur: 10 }, { file: 'b.mp4', dur: 6 }, { file: 'c.mp4', dur: 12 }];
  const size = { w: 1080, h: 1920 };
  const intro = R.panelArgs({ D: 4.5, out: 'o.mp4', size, src: { kind: 'panels', clips: files, t0: 0, intro: true } });
  const rev = R.panelArgs({ D: 1.1, out: 'o.mp4', size, src: { kind: 'panels', clips: files, t0: 7.5, reveal: 1 } });
  if ((intro.graph.match(/overlay=/g) || []).length !== 3 || !/y=300/.test(intro.graph) || !/y=840/.test(intro.graph) || !/y=1380/.test(intro.graph) || !/scale=1080:540/.test(intro.graph)) F(`teen khane sahi jagah nahi: ${intro.graph.slice(0, 200)}`);
  if ((intro.graph.match(/pow\(1-min/g) || []).length !== 3 || /pow\(/.test(rev.graph)) F('khane sirf pehle shot mein side se aate hain');
  if ((rev.graph.match(/hue=s=0/g) || []).length !== 2 || /\[1:v\][^;]*hue=s=0/.test(rev.graph)) F('jawab par sirf ghalat khane be-rang');
  if (rev.args[rev.args.indexOf('-ss') + 1] !== '7.500' || rev.args.filter((x) => x === '-ss').length !== 3 || !rev.args.includes('2.000')) F(`clips wahin se nahi chalti jahan chhori thin: ${rev.args.slice(0, 14).join(' ')}`);
  const two = R.panelArgs({ D: 3, out: 'o.mp4', size, src: { kind: 'panels', clips: files.slice(0, 2), t0: 0 } });
  if (!/scale=1080:810/.test(two.graph) || !/y=1110/.test(two.graph)) F('do options: do khane (810 px)');
  // likhai
  const tl = [
    { id: 'L1', start: 0, end: 4.5, text_roman: 'Guess in 3 seconds', quizAsk: qz, panels: { n: 3 }, nocap: true },
    { id: 'Q-L1', start: 4.5, end: 7.5, text_roman: '', stamp: { quiz: qz }, hold: 3, panels: { n: 3 } },
    { id: 'L2', start: 7.5, end: 12, text_roman: 'The octopus!', reveal: qz, panels: { n: 3 }, revealDur: 1.1 },
    { id: 'L3', start: 12, end: 15, text_roman: 'Two hearts pump blood.' },
  ];
  const ev = Cap.fxEvents(tl, { W: 1080, H: 1920, shorts: true });
  const ends = (s) => ev.filter((x) => x.endsWith('}' + s)).length;
  if (ev.some((x) => /NaN|undefined|Infinity/.test(x))) F('ASS mein NaN / undefined');
  if (ends('WILD IQ QUIZ') !== 3 || ends('OCTOPUS') !== 4 || ends('SHARK') !== 3) F(`patti / naam: ${ends('WILD IQ QUIZ')} ${ends('OCTOPUS')} ${ends('SHARK')}`);
  if (![3, 2, 1].every((d) => ends(String(d)) === 1) || ends('COMMENT A, B OR C!') !== 1) F('ginti / COMMENT ki parchi nahi');
  if (ends('B IS CORRECT') !== 1 || ends('3 HEARTS') !== 1 || ev.filter((x) => x.includes('\\move(')).length !== 40) F('jawab: B IS CORRECT / 3 HEARTS / rangeen kaghaz nahi');
  if (ev.filter((x) => x.includes('&H3B3BE6&')).length !== 4 || ev.filter((x) => x.includes('\\fscx100\\t(0,3000,\\fscx0)')).length !== 1) F('laal kaat (2 khane x 2) ya ghat-ti patti nahi');
  // khane na hon to purana look (rangeen dabbe): A  SHARK
  const old = Cap.fxEvents(tl.map(({ panels, nocap, revealDur, ...x }) => x), { W: 1080, H: 1920, shorts: true });
  if (!old.some((x) => x.endsWith('}A  SHARK')) || old.some((x) => x.endsWith('}B IS CORRECT'))) F('khanon ke baghair purana quiz look nahi');
  // sawal ki line par caption nahi, hook title jawab ke baad
  const ass = Cap.buildAss(tl, { shorts: true, lang: 'roman', fontBold: 'Noto Sans', fxFont: 'Anton', fxAnton: true, hook: 'THREE HEARTS', hookFrom: 11.2 });
  if (/,Cap,[^\n]*Guess/.test(ass)) F('sawal ki line par caption aa gaya');
  if (!/Dialogue: 2,0:00:11\.[34]\d,[^\n]*THREE/.test(ass)) F('hook title jawab ke baad nahi');
  // True or False? (Short): sui wala paimana — koi alag clip nahi, sirf likhai
  const tq = Seg.cleanQuiz({ q: 'a snail can sleep for 3 years?', options: ['true', 'false'], answer: 1 }, 'TRUE OR FALSE?');
  const tt = [
    { id: 'L1', start: 0, end: 4.2, text_roman: 'True or false', quizAsk: tq, nocap: true },
    { id: 'Q-L1', start: 4.2, end: 7.2, text_roman: '', stamp: { quiz: tq }, hold: 3 },
    { id: 'L2', start: 7.2, end: 12, text_roman: 'False! It is closer to weeks.', reveal: tq },
  ];
  const ge = Cap.fxEvents(tt, { W: 1080, H: 1920, shorts: true });
  const gEnds = (s) => ge.filter((x) => x.endsWith('}' + s)).length;
  if (ge.some((x) => /NaN|undefined|Infinity/.test(x))) F('paimana: ASS mein NaN / undefined');
  if (gEnds('TRUE OR FALSE?') !== 3 || gEnds('TRUE') !== 3 || gEnds('FALSE') !== 3 || gEnds('COMMENT TRUE OR FALSE!') !== 1 || gEnds('FALSE!') !== 1 || gEnds('TRUE!') !== 0) F('paimana: naam / dabbe / parchi / mohar ghalat');
  if (ge.filter((x) => x.includes('\\frz-50')).length !== 1 || !ge.some((x) => x.includes('\\t(0,170,\\frz-58)'))) F('paimana: sui nahi jhoolti ya FALSE (daen) par nahi rukti');
  if (ge.some((x) => x.endsWith('}A  TRUE'))) F('Short ke True or False par purane dabbe aa gaye');
  // number wale options (clips nahi): lambi video mein rangeen dabbe hi
  const nq = Seg.cleanQuiz({ q: 'how fast can a cheetah run?', options: ['50 km/h', '80 km/h', '110 km/h'], answer: 2 });
  const nt = [{ id: 'L1', start: 0, end: 4, text_roman: 'Quick quiz', quizAsk: nq }, { id: 'Q-L1', start: 4, end: 7, text_roman: '', stamp: { quiz: nq }, hold: 3 }, { id: 'L2', start: 7, end: 11, text_roman: 'It is 110.', reveal: nq }];
  if (!Cap.fxEvents(nt, { W: 1920, H: 1080, shorts: false }).some((x) => x.endsWith('}C  110 KM/H'))) F('number wala quiz rangeen dabbon mein nahi raha');
  // lambi video (chauri): khane saath saath, patti 190 px; paimana dawa baen / paimana daen
  const wide = R.panelArgs({ D: 4, out: 'o.mp4', size: { w: 1920, h: 1080 }, src: { kind: 'panels', clips: files, t0: 0, intro: true } });
  if (!/scale=640:890/.test(wide.graph) || !/overlay=x=640:y='190\+H\*pow/.test(wide.graph) || !/overlay=x=1280/.test(wide.graph)) F(`chauri video: teen khane saath saath nahi: ${wide.graph.slice(0, 240)}`);
  const wide2 = R.panelArgs({ D: 1.1, out: 'o.mp4', size: { w: 1920, h: 1080 }, src: { kind: 'panels', clips: files.slice(0, 2), t0: 3, reveal: 0 } });
  if (!/scale=960:890/.test(wide2.graph) || !/overlay=x=960:y=190/.test(wide2.graph) || (wide2.graph.match(/hue=s=0/g) || []).length !== 1) F('chauri video: do khane / jawab ka be-rang khana ghalat');
  const we = Cap.fxEvents(tl, { W: 1920, H: 1080, shorts: false });
  const wEnds = (s) => we.filter((x) => x.endsWith('}' + s)).length;
  if (we.some((x) => /NaN|undefined|Infinity/.test(x)) || wEnds('OCTOPUS') !== 4 || wEnds('B IS CORRECT') !== 1 || wEnds('COMMENT A, B OR C!') !== 1 || we.some((x) => x.endsWith('}B  OCTOPUS'))) F('chauri video: khanon ki likhai ghalat');
  const wg = Cap.fxEvents(tt, { W: 1920, H: 1080, shorts: false });
  if (wg.some((x) => /NaN|undefined|Infinity/.test(x)) || wg.filter((x) => x.endsWith('}FALSE!')).length !== 1 || wg.some((x) => x.endsWith('}A  TRUE'))) F('chauri video: True or False ka paimana nahi');
  // script ke saare quiz ki clips (lambi video): ek clip do quiz mein nahi
  const QCl = require('../worker/lib/quizclips');
  const many = await QCl.forScript({ id: 't-long', script: { lines: [{ id: 'L5', quiz: qz }, { id: 'L9', quiz: { ...qz, options: ['OCTOPUS', 'SHARK'], answer: 0 } }, { id: 'L12', quiz: tq }] } }, { lines: [] });
  if (!many.quizzes || !many.quizzes.L5 || many.quizzes.L5.length !== 3 || many.quizzes.L12) F(`forScript: quizzes ghalat: ${Object.keys(many.quizzes || {})}`);
  if (!QCl.clipsOf({ visuals: many }, { id: 'L5', quiz: qz }) || QCl.clipsOf({ visuals: many }, { id: 'L6', quiz: qz }) || !QCl.clipsOf({ visuals: { quiz: { line: 'L1', clips: clips } } }, { id: 'L1', quiz: qz })) F('clipsOf: naya / purana record ghalat');
  console.log('quiz panels: options ki clips, 3 / 2 khane (khari aur chauri), side se andar, ghalat be-rang, likhai (patti, naam, 3-2-1, COMMENT, tick / kaat, B IS CORRECT, 3 HEARTS, kaghaz), purana look bacha; True or False ka paimana (sui, dabbe, mohar); script ke saare quiz ki clips');
}

/**
 * Bani hui Short mein quiz (steps/short.js addQuiz): ek nayi pehli line "L0", purani lines / ids / awaaz wahi, awaaz
 * adhoori (sirf nayi line record hogi), narrator badla ho to inkaar (poori awaaz ke paise na lagein).
 */
/** Lambi video ke topic: YouTube ki asli searches sawal mein, title search wale lafzon par (2026-12-28) */
async function seoTopics() {
  const F = fail('seo topics');
  const P = require('../worker/lib/prompts');
  const T = require('../worker/steps/topics');
  const base = { suggested: { id: 'predators', label: 'Predators & Hunters' }, topic: 'Tiger facts', done: [], learned: {} };
  const p0 = P.topics(base);
  if (!p0.includes('SEARCH FIRST') || !p0.includes('6 Tiger Facts That Sound Made Up') || !p0.includes('LIST video of 5 or 6 items') || !p0.includes('nobody searches for those words') || p0.includes('REAL YOUTUBE SEARCHES')) F('searches ke baghair sawal: SEARCH FIRST nahi / khaali fehrist aa gayi');
  const p1 = P.topics({ ...base, searches: ['tiger facts for kids', 'siberian tiger facts'] });
  if (!p1.includes('1. tiger facts for kids\n2. siberian tiger facts') || !p1.includes('give its number in "search"') || !p1.includes('"search":0')) F('asli searches sawal mein nahi');
  const asked = [];
  const got = await quiet(() => T.realSearches('Tiger  Facts', { lookup: async (seeds, opts) => (asked.push([seeds, opts]), { found: [{ text: 'tiger facts for kids' }, { text: 'tiger fun facts' }, { text: 'tiger facts in telugu' }, { text: 'white tiger facts' }] }) }));
  if (got.out.join() !== 'tiger fun facts,white tiger facts' || asked[0][0][0] !== 'tiger facts' || asked[0][0][1] !== 'amazing tiger facts' || asked[0][1].gl !== 'US' || asked[0][0].length !== 4) F(`realSearches: ${JSON.stringify(got.out)} ${JSON.stringify(asked[0])}`);
  if ((await quiet(() => T.realSearches('Tiger facts', { lookup: async () => { throw new Error('net'); } }))).out.length !== 0) F('searches ki nakami par ideas ruk gaye');
  if ((await quiet(() => T.realSearches('Tiger facts'))).out.length !== 0) F('test mode mein asli net par gaya');
  console.log('seo topics: sawal mein SEARCH FIRST + asli searches (America), nakami par khaali list');
}

/** Lambi video: America ki searches + chalte hue titles (lib/suggest.js), aur jo Short chale us par lambi video (steps/topics.js) */
async function longSeoPart() {
  const F = fail('long seo');
  const Sg = require('../worker/lib/suggest');
  const T = require('../worker/steps/topics');
  const P = require('../worker/lib/prompts');
  const Tx = require('../worker/lib/seotext');
  const video = { id: 'lv', idea: { title_en: '6 Tiger Facts That Sound Made Up', search: 'tiger facts', search_terms: ['tiger facts', 'how strong is a tiger'], category: 'predators' }, script: { title_working: '6 Tiger Facts That Sound Made Up', promise: 'x', lines: [], chapters: [], shorts: [], clipfit: { action: { animals: ['tiger'] } } } };
  const seeds = Sg.seedsUS(video);
  if (seeds.join(' | ') !== 'tiger facts | how strong is a tiger' || seeds.some((s) => /urdu|\bki\b/.test(s)) || Sg.seedsUS({}).length) F(`sawal: ${seeds.join(' | ')}`);
  const two = Sg.seedsUS({ idea: { title_en: '5 Deep Sea Animals With Superpowers', search_terms: ['true horror stories'] }, script: { clipfit: { action: { animals: ['anglerfish', 'giant squid', 'octopus'] } } } });
  if (two.join(' | ') !== 'deep sea animals | anglerfish facts | giant squid facts') F(`sawal (kai janwar): ${two.join(' | ')}`);

  // asli raasta: gl=US, doosri zaban / bachon wali searches nahi; chalte titles isi mauzu ke
  const real = global.fetch;
  const urls = [];
  global.fetch = async (url) => (urls.push(String(url)), { ok: true, status: 200, text: async () => JSON.stringify(['q', ['tiger facts for kids', 'tiger facts in hindi', 'tiger facts documentary', 'tiger bite force'], []]) });
  let st;
  try {
    const top = async (q) => (q !== 'tiger facts' && F(`chalte titles ka sawal: ${q}`), [{ title: 'Why Tigers Are Stronger Than Lions #tiger', views: 3e6 }, { title: '10 Lion Facts You Need To Know', views: 9e6 }, { title: 'Tiger Drawing For Kids', views: 8e6 }, { title: 'Tiger Facts Nobody Watched Yet', views: 90 }]);
    ({ out: st } = await quiet(() => Sg.searchTerms(video, { channel: {} }, { real: true, cache: false, gap: 0, timeout: 100, top })));
  } finally {
    global.fetch = real;
  }
  if (!urls.length || urls.some((u) => !/gl=US/.test(u)) || st.found.map((f) => f.text).join() !== 'tiger facts documentary,tiger bite force' || st.running.map((v) => v.title).join() !== 'Why Tigers Are Stronger Than Lions') F(`searches: ${urls[0]} ${JSON.stringify(st)}`);
  const p = P.seo({ idea: video.idea, script: video.script, channel: { name: 'Wild IQ' } });
  if (!/1\. tiger facts documentary/.test(p) || !/THAT GOT THE MOST VIEWS in the USA/.test(p) || !/"Why Tigers Are Stronger Than Lions" \(3M views\)/.test(p) || /Pakistan/.test(Sg.promptBlock({}))) F(`SEO ka sawal: ${p.slice(0, 1800)}`);
  const tg = Tx.tags({ d: { main_phrase: 'tiger facts', checked: { phrase: { delivered: ['tiger bite force'] } }, tags: ['wild cats'] }, video, settings: { channel: { name: 'Wild IQ' } } });
  if (tg.join() !== 'tiger facts,tiger bite force,wild cats,Wild IQ') F(`tags: ${tg}`);

  // jo Short chale us ka janwar: aam se 2 guna, 300+, 45 din, us par lambi video abhi nahi
  const now = Date.parse('2026-12-29T00:00:00Z');
  const sh = (id, animal, views, o = {}) => ({ id, kind: 'short', status: 'published', published_at: '2026-12-20T00:00:00Z', analytics: { views }, idea: {}, seo: { titles: [`${animal} title`] }, youtube: { url: `https://youtu.be/${id}` }, script: { clipfit: { action: { animal } } }, ...o });
  const list = [sh('a', 'beaver', 40), sh('b', 'egg-eating snake', 900), sh('c', 'orca', 4000), sh('d', 'owl', 60), sh('f', 'fox', 50), sh('e', 'gecko', 9000, { published_at: '2026-10-01T00:00:00Z' })];
  if (T.bestShort(list, now)?.animal !== 'orca' || T.bestShort(list, now).url !== 'https://youtu.be/c') F(`chalti Short: ${JSON.stringify(T.bestShort(list, now))}`);
  if (T.bestShort([...list, { id: 'l', kind: 'video', status: 'published', idea: { title_en: '5 Orcas Facts' } }], now)?.animal !== 'egg-eating snake') F('jis janwar par lambi video hai woh dobara');
  if (T.bestShort(list.slice(0, 2), now) || T.bestShort([sh('a', 'beaver', 40), sh('b', 'owl', 90), sh('c', 'fox', 60)], now)) F('kam Shorts / kam views par bhi');
  const base = { suggested: { id: 'predators', label: 'x' }, topic: 'Tiger facts', done: [], learned: {}, searches: ['orca facts'] };
  const h = P.topics({ ...base, hit: { animal: 'orca', title: 'Orca vs Shark', views: 4000 } });
  if (!/OUR OWN SHORT IS GETTING VIEWS: "Orca vs Shark" \(4000 views\)/.test(h) || !/SEARCHES on the orca/.test(h) || /OUR OWN SHORT|undefined/.test(P.topics(base)) || !/SEARCHES on today's topic/.test(P.topics(base))) F('topics ka sawal');
  // guide: us Short se is video ka link
  const U = require('../worker/lib/uploadkit');
  const S = require('../worker/lib/state');
  const steps = JSON.stringify(U.uploadGuide({ ...video, kind: 'video', date: '2026-12-30', status: 'ready', idea: { ...video.idea, from_short: { title: 'Orca vs Shark', views: 4000, url: 'https://youtu.be/c' } }, seo: { titles: ['X'], thumbnails: [] }, render: { final_url: 'https://x/y.mp4', shorts: [] } }, S.DEFAULT_SETTINGS));
  if (!/Link your Short to this video/.test(steps) || !/youtu\.be\/c/.test(steps)) F('guide mein Short ka link nahi');
  console.log('long seo: sawal aur searches America ke (Urdu / PK nahi), chalte hue titles, asli searches tags mein; chalti Short ke janwar par lambi video + "Related video" ki yaad');
}

/**
 * Akeli Short ka title / tags / description logon ki asli searches se (lib/shortseo.js, malik 2026-12-29, saanp ki Short ka
 * title "The African Egg-Eating Snake": sirf janwar ka naam).
 */
async function shortSeoPart() {
  const F = fail('short seo');
  const SS = require('../worker/lib/shortseo');
  const Short = require('../worker/steps/short');
  const P = require('../worker/lib/prompts');
  const texts = ['This snake swallows an egg three times wider than its head!', 'Its jaws stretch around the shell.', 'Then it spits out the crushed shell.', 'Would you hold one? Yes or no?'];
  const video = {
    id: 't-seo', kind: 'short', idea: { title_roman: 'Egg-eating snake', search_terms: ['egg eating snake'] },
    script: { title_working: 'The Snake That Swallows Whole Eggs', promise: '', comment_question: 'Would you hold one?', lines: texts.map((t, i) => ({ id: `L${i + 1}`, text_roman: t, text_ur: t })), clipfit: { action: { animal: 'egg-eating snake', action: 'swallowing an egg', search: ['snake swallowing egg', 'snake egg'], shown: ['a snake swallowing a whole egg'] } } },
  };
  const o = { animal: 'egg-eating snake', script: video.script, running: [{ title: 'Snake Eats Huge Egg In One Bite', views: 9e6 }], banned: P.BANNED_WORDS };
  const main = 'snake eating egg';
  const table = [
    ['The African Egg-Eating Snake', 'only the animal'], ['Snake Eats an Egg 3 Times Wider Than Its Head', ''], ['How a Snake Eats a Whole Egg, Then Spits the Shell', ''],
    ['Snake Eats an Egg 5 Times Wider Than Its Head', 'number 5'], ['Snake Eats Huge Egg in One Bite', 'copy'], ['Why This Reptile Loves a Big Breakfast', 'does not name'],
    ['The Most Amazing and Strange Jaws of Any Living Snake', 'words people type'], ['snake eats an egg bigger than its head', 'capitals'], ['SNAKE EATS A GIANT EGG WITHOUT ANY TEETH', 'capitals'],
    ['Scary Snake Eats an Egg Whole in Seconds', 'shock word'], ['Snake Eats Egg', 'too short'], ['Snake Eats an Egg Whole \u{1F631} You Must See This', 'emoji'],
  ];
  for (const [t, want] of table) {
    const got = SS.titleWhy(t, main, o);
    if (want ? !got.includes(want) : got) F(`"${t}": "${got}" (chahiye "${want}")`);
  }
  for (const [a, b] of [['snake', 'snakes'], ['swallows', 'swallowing'], ['wolf', 'wolves'], ['run', 'running'], ['eats', 'eating'], ['octopus', 'octopuses'], ['butterfly', 'butterflies']]) if (SS.stem(a) !== SS.stem(b)) F(`${a} / ${b}: ${SS.stem(a)} ${SS.stem(b)}`);

  // searches: America, apne janwar aur kaam par; cartoon / paalne wali nahi. Nakami = khaali
  const asked = [];
  const lookup = async (seeds, opts) => (asked.push([seeds, opts]), { found: ['snake eating egg', 'snake eating egg and spitting out shell', 'snake eating egg animation', 'egg eating snake pet', 'egg eating snake facts', 'snake egg in hindi'].map((text) => ({ text })) });
  const found = (await quiet(() => SS.findSearches(video, { lookup }))).out;
  if (found.join() !== 'snake eating egg,snake eating egg and spitting out shell,egg eating snake facts' || asked[0][1].gl !== 'US' || asked[0][0][0] !== 'snake swallowing egg' || !asked[0][0].includes('egg-eating snake facts')) F(`searches: ${found} / ${JSON.stringify(asked[0])}`);
  if ((await quiet(() => SS.findSearches(video, { lookup: async () => { throw new Error('net'); } }))).out.length || (await quiet(() => SS.findSearches(video))).out.length) F('nakami / test mode mein khaali nahi');
  // chalte hue titles: angrezi, usi janwar ke, 10,000+ views, zyada pehle
  const top = async () => [{ title: 'Snake eats egg #shorts', views: 2e6 }, { title: 'Snake swallows a giant egg #snake', views: 9e6 }, { title: 'Dog eats an egg very fast', views: 9e7 }, { title: 'Tiny snake egg video', views: 50 }];
  const running = (await quiet(() => SS.findRunning(video, { top }))).out;
  if (running.map((v) => v.title).join('|') !== 'Snake swallows a giant egg|Snake eats egg') F(`chalte titles: ${JSON.stringify(running)}`);

  // poora: pehla jawab kamzor → wajah bata kar dobara; title, tags, 3 line, hashtags
  const prompts = [];
  const answers = [
    { main_pick: 1, delivered: [1, 2], titles: ['The African Egg-Eating Snake', 'Amazing Snake'], description: 'Snake eating egg: watch it swallow the egg whole.\nIt has no teeth and spits out the shell.\nWould you hold one?', hashtags: ['#Shorts', '#Snake', '#AnimalFacts', '#Wildlife'], tags: ['dasypeltis', 'snake eating egg', 'how do snakes eat eggs'] },
    { main_pick: 1, titles: ['Snake Eats an Egg 9 Times Its Size', 'Snake Eating an Egg 3 Times Wider Than Its Head'] },
  ];
  const { out: r } = await quiet(() => SS.make(video, { channel: { name: 'Wild IQ' } }, { ask: async (p) => (prompts.push(p), answers[prompts.length - 1]), io: { lookup, top } }));
  if (prompts.length !== 2 || !/1\. snake eating egg\n2\. snake eating egg and spitting out shell/.test(prompts[0]) || !/"Snake swallows a giant egg" \(9M views\)/.test(prompts[0]) || /These were refused/.test(prompts[0]) || !/"The African Egg-Eating Snake": is only the animal's name/.test(prompts[1])) F(`sawal: ${prompts.length} ${prompts[0].slice(0, 1500)}`);
  const c = Short.cleanSeo(r.data, video, { channel: { name: 'Wild IQ' } });
  if (c.title !== 'Snake Eating an Egg 3 Times Wider Than Its Head' || c.text.split('\n').length !== 3 || c.hashtags.join(' ') !== '#Shorts #Snake #AnimalFacts #Wildlife' || r.main !== 'snake eating egg') F(`natija: ${JSON.stringify(c)} ${r.main}`);
  if (c.tags.slice(0, 4).join() !== 'snake eating egg,snake eating egg and spitting out shell,dasypeltis,how do snakes eat eggs' || !c.tags.includes('animal facts') || c.tags.join(', ').length > 420 || c.tags.length > 15) F(`tags: ${c.tags}`);

  // AI band: script ka title, tags phir bhi; dono dafa kamzor titles: jhoota hindsa kabhi nahi
  const { out: r0 } = await quiet(() => SS.make(video, { channel: { name: 'Wild IQ' } }, { ask: async () => { throw new Error('busy'); }, io: { lookup, top } }));
  if (r0.data.title !== 'The Snake That Swallows Whole Eggs' || !r0.data.tags.includes('egg-eating snake')) F(`AI band: ${JSON.stringify(r0.data)}`);
  const { out: r9 } = await quiet(() => SS.make(video, { channel: { name: 'Wild IQ' } }, { ask: async () => ({ titles: ['Snake Eats an Egg 9 Times Its Size'] }), io: { lookup, top } }));
  if (/9/.test(r9.data.title)) F(`jhoota hindsa: ${r9.data.title}`);

  // short.js seo: wahi script = wahi title; "Redo SEO" = naya
  const settings = JSON.parse(JSON.stringify(require('../worker/lib/state').DEFAULT_SETTINGS || {}));
  settings.channel = { ...(settings.channel || {}), name: 'Wild IQ' };
  const { out: s1 } = await quiet(() => Short.seo({ ...video, visuals: {} }, settings, { io: { lookup, top } }));
  const mine = { ...video, visuals: {}, seo: { ...s1, titles: ['My Own Title'] } };
  const { out: s2 } = await quiet(() => Short.seo(mine, settings, { io: { lookup, top } }));
  const { out: s3 } = await quiet(() => Short.seo(mine, settings, { redo: true, io: { lookup, top } }));
  if (s2.titles[0] !== 'My Own Title' || s3.titles[0] === 'My Own Title' || !s1.tags.length || !s1.searches.length || s1.description.split('\n').length < 3) F(`seo: ${s1.titles} / ${s2.titles} / ${s3.titles}`);
  console.log('short seo: title asli searches ke lafz se shuru (sirf naam / jhoota hindsa / naqal / shock rad, wajah bata kar dobara), 3 line, 15 tak tags searches se, #Snake; AI band = script se; Redo SEO = naya');
}

async function addQuizPart() {
  const F = fail('add quiz');
  const Short = require('../worker/steps/short');
  const V = require('../worker/lib/voice');
  const VS = require('../worker/steps/voice');
  const G = require('../worker/lib/guards');
  const QC = require('../worker/lib/quizclips');
  const Fx = require('../worker/lib/fx');
  const settings = JSON.parse(JSON.stringify(require('../worker/lib/state').DEFAULT_SETTINGS || {}));
  settings.channel = { ...(settings.channel || {}), name: 'Wild IQ' };
  const model = V.TTS_MODELS[0];
  settings.voice = { ...(settings.voice || {}), voice_id: 'v1', model, paragraphs: false };
  const line = (id, section, text) => ({ id, section, text_ur: text, text_roman: text, mood: 'calm', visual: { type: 'scene', scene: `An octopus on the sea floor, ${id}` } });
  const lines = [line('L1', 'hook', 'An octopus has three hearts.'), line('L2', 'body', 'Two hearts push blood through the gills.'), line('L3', 'payoff', 'That is why it would rather crawl than swim.'), line('L4', 'outro', 'Did you know this one?')];
  const audio = { lines: lines.map((l) => ({ id: l.id, url: `https://files.test/${l.id}.mp3`, dur: 3, text: l.text_ur, model })), voice_id: 'v1', model, want_model: model, total_dur: 12, chars: 120 };
  const video = { id: 't-addquiz', kind: 'short', idea: { title_roman: 'Why Octopuses Have Three Hearts' }, script: { kind: 'short', title_working: 'Why Octopuses Have Three Hearts', hook: 'THREE HEARTS', lines, shorts: [{ title_roman: 'x', hook: 'THREE HEARTS', from: 'L1', to: 'L4' }], words: 27 }, audio, steps: { voice: { status: 'done' } } };
  const { out: r } = await quiet(() => Short.addQuiz(video, settings));
  const got = r.script.lines;
  if (got.length !== 5 || got[0].id !== 'L0' || got.slice(1).map((l) => l.id).join() !== 'L1,L2,L3,L4') F(`lines ke ids ghalat: ${got.map((l) => l.id)}`);
  if (JSON.stringify(got.slice(1)) !== JSON.stringify(lines)) F('purani lines badal gayin');
  const q = got[0].quiz;
  if (!q || q.head !== 'WILD IQ QUIZ' || q.options.join() !== 'SHARK,OCTOPUS,JELLYFISH' || q.answer !== 1 || q.fact !== '3 HEARTS' || !QC.animalOptions(q)) F(`quiz ghalat: ${JSON.stringify(q)}`);
  if (got[0].section !== 'hook' || !/three hearts\?/.test(got[0].text_ur) || got[0].text_ur !== got[0].text_roman || !got[0].visual?.scene) F('nayi line ki shakal ghalat');
  if (r.script.segment !== 'quiz' || r.script.shorts[0].from !== 'L0' || r.script.shorts[0].to !== 'L4' || r.script.hook !== 'THREE HEARTS' || r.script.words <= 27) F('script ke upar wale khane ghalat');
  // awaaz: adhoori, purani 4 lines rakhi, sirf L0 ki ek take; hisaab bhi sirf usi line ke characters
  if (r.audio.partial !== true || r.audio.lines.length !== 4) F('awaaz adhoori nahi likhi gayi');
  const after = { ...video, script: r.script, audio: r.audio, steps: { voice: {} } };
  const kept = V.reusableLines(after, settings);
  const takes = VS.takesFor(r.script.lines, kept, false);
  if (kept.size !== 4 || takes.length !== 1 || takes[0].length !== 1 || takes[0][0].id !== 'L0') F(`sirf nayi line record honi chahiye: rakhi ${kept.size}, takes ${JSON.stringify(takes.map((t) => t.map((l) => l.id)))}`);
  if (G.voiceDone(after)) F('adhoori awaaz "done" gini gayi');
  if (r.need < 60 || r.need > 160) F(`nayi line ke characters ajeeb: ${r.need}`);
  // fx: nayi line sawal, us ke baad 3 sec ki ginti, phir purani pehli line par jawab
  const durs = new Map([['L0', 6], ...lines.map((l) => [l.id, 3])]);
  const fx = Fx.buildPlan(r.script.lines, null, (id) => durs.get(id), Fx.keyOf(r.script.lines));
  const rows = Fx.applyFx(r.script.lines.map((l) => ({ ...l, audio_dur: durs.get(l.id), shots: [] })), { ...fx, cold: { lines: [], text: '' }, stamps: [] });
  if (!rows[0].quizAsk || rows[1].id !== 'Q-L0' || !rows[1].stamp?.quiz || rows[2].id !== 'L1' || !rows[2].reveal) F(`rows ghalat: ${rows.slice(0, 3).map((x) => x.id)}`);
  // inkaar: quiz pehle se, awaaz adhoori, lambi video, narrator badla (poori awaaz ke paise lagte)
  const refuses = async (v, s, re, what) => {
    const e = await quiet(() => Short.addQuiz(v, s)).then(() => null, (x) => x);
    if (!e || !e.user || !re.test(e.message)) F(`${what}: inkaar nahi hua (${e ? e.message : 'chal gaya'})`);
  };
  await refuses({ ...video, script: r.script }, settings, /pehle se/, 'quiz pehle se');
  await refuses({ ...video, audio: { ...audio, partial: true } }, settings, /awaaz poori nahi/, 'adhoori awaaz');
  await refuses({ ...video, audio: { ...audio, lines: audio.lines.slice(1) } }, settings, /awaaz poori nahi/, 'ek line ki awaaz nahi');
  await refuses({ ...video, script: { ...video.script, kind: 'video' } }, settings, /akeli Short/, 'lambi video');
  await refuses(video, { ...settings, voice: { ...settings.voice, voice_id: 'v2' } }, /Settings → Voice/, 'narrator badla');
  // AI ka jawab kharab (options number): ek dafa dobara, phir bhi kharab = inkaar, record ka kuch nahi banta
  let asked = 0;
  const bad = async () => (asked++, { data: { text: 'Guess in 3 seconds: how many hearts does an octopus have? One, two or three?', quiz: { q: 'HOW MANY HEARTS?', options: ['1', '2', '3'], answer: 2 } } });
  const e2 = await quiet(() => Short.addQuiz(video, settings, { llm: bad })).then(() => null, (x) => x);
  if (!e2 || !e2.user || asked !== 2) F(`kharab jawab: ${asked} sawal, ${e2 ? e2.message : 'chal gaya'}`);
  // script mein quiz na aaye (beaver Short, 2026-12-24): safety ke baad wala jawab bhi bina quiz → sirf quiz ki line alag se;
  // woh bhi na bane → awaaz se pehle ruk
  const mock = require('../worker/lib/mock');
  const plain = { ...mock.llm('shortscript').data, lines: ['An octopus has three hearts and blue blood.', 'The octopus lives on the sea floor and hides in small caves.', 'Two hearts push the blood through its gills all day.', 'The third heart sends that blood to the rest of the body.', 'That third heart stops when the octopus swims away fast.', 'It is like a car that stops one engine on the highway.', 'So the octopus would rather crawl than swim very far.', 'Would you hold an octopus? Yes or no?'].map((text, i, a) => ({ section: i === 0 ? 'hook' : i === a.length - 1 ? 'outro' : 'body', text, mood: 'calm', visual: { type: 'scene', scene: 'An octopus on the sea floor' } })) };
  const kinds = [];
  const llm = (quizOk) => async ({ kind, prompt }) => {
    kinds.push(kind);
    if (kind === 'shortscript') return { data: JSON.parse(JSON.stringify(plain)) };
    if (kind === 'shortquiz') return quizOk ? mock.llm('shortquiz', {}) : { data: {} };
    if (kind === 'safety') { const first = kinds.filter((k) => k === 'safety').length === 1; return { data: { checks: [{ id: 'H1', works: true, safe: !first, ok: !first, why: first ? 'approaching wild animals' : '', fix: '' }] } }; }
    return mock.llm(kind, { prompt });
  };
  const draft = { id: 't-noquiz', kind: 'short', idea: { title_roman: 'Octopus hearts', category: 'ocean' }, research: mock.llm('research', {}).data, script: { segment: 'versus' } };
  const { out: w } = await quiet(() => Short.writeScript(draft, settings, { llm: llm(true) }));
  const w0 = w.script.lines[0];
  if (!w0.quiz || w0.quiz.head !== 'WILD IQ QUIZ' || w0.id !== 'L1' || w.script.segment !== 'quiz' || w.script.lines[1].text_roman !== plain.lines[0].text) F(`bina quiz ki script: ${JSON.stringify(w0).slice(0, 300)}`);
  if (kinds.filter((k) => k === 'shortscript').length < 3 || kinds.filter((k) => k === 'shortquiz').length !== 1) F(`sawal: ${kinds}`);
  kinds.length = 0;
  const e3 = await quiet(() => Short.writeScript(draft, settings, { llm: llm(false) })).then(() => null, (x) => x);
  if (!e3?.user || !/quiz nahi ban saka/.test(e3.message) || kinds.filter((k) => k === 'shortquiz').length !== 3) F(`quiz na bane to ruka nahi: ${e3 && e3.message}`);
  console.log('add quiz: nayi pehli line L0 (sawal + 3 jaanwar), purani lines / ids wahi, awaaz adhoori (sirf L0 ki ek take), fx sawal → ginti → jawab, 5 inkaar, kharab jawab par 2 sawal');
}

/**
 * Kis janwar ki baat ho rahi hai (malik 2026-12-24, a8d5): elaan code theek karta hai, naam bola jata hai, kone mein naam
 * (quiz mein jawab ke baad), "Safety tip" poori video mein ek se zyada nahi, purani video ke render se sab tips bahar.
 */
async function namesPart() {
  const F = fail('names');
  const SC = require('../worker/steps/script');
  const LS = require('../worker/lib/list');
  const Fx = require('../worker/lib/fx');
  const RS = require('../worker/steps/render');
  const Cap = require('../worker/lib/captions');
  const R = require('../worker/lib/render');
  const ln = (section, text, more = {}) => ({ section, text, text_ur: text, text_roman: text, visual: { type: 'scene', scene: 'x', card: '' }, ...more });
  const quiz = { q: 'WHICH BIRD?', options: ['PUFFIN', 'HERRING GULL', 'PELICAN'], answer: 1 };
  const got = [
    ln('body1', 'Number one: The Herring Gull.'), ln('body1', 'Which bird is it: a puffin, a herring gull or a pelican?', { quiz }), ln('body1', 'It taps a red spot.'),
    ln('body2', 'Number two: The young bird that takes an epic flight.'), ln('body2', 'It flies far.'), ln('body2', 'It never stops.'),
    ln('body3', 'Number three: the small mammal that tightens its eyes when it feels bad and shows it.'), ln('body3', 'Its ears move too.'),
    ln('body4', 'This animal has blue blood.'), ln('body4', 'It has three hearts.'),
  ];
  const mine = [['body1', 1, 'The Herring Gull'], ['body2', 2, 'The Arctic Tern'], ['body3', 3, 'The Mouse'], ['body4', 4, 'Octopus: three hearts']].map(([section, n, name], i) => ({ i, section, n, name }));
  const { out: r } = await quiet(() => SC.sayNames(got, [{ from: 7, to: 8 }, { from: 1, to: 3 }], mine, 'animal'));
  const tx = r.got.map((l) => l.text_ur);
  if (tx[0] !== 'Number one: Guess this animal.' || tx[2] !== 'The herring gull! It taps a red spot.') F(`quiz wala hissa: ${tx.slice(0, 3).join(' | ')}`);
  if (tx[3] !== 'Number two: The Arctic Tern.' || tx[6] !== 'Number three: The Mouse.' || !/^The small mammal/.test(tx[7]) || tx[9] !== 'Number four: Octopus.' || tx[10] !== 'This animal has blue blood.') F(`elaan: ${tx.slice(3).join(' | ')}`);
  if (r.shorts.map((s) => `${s.from}-${s.to}`).join() !== '7-9,1-3') F(`Shorts ki hadein: ${JSON.stringify(r.shorts)}`);
  if (LS.spokenList(r.got.map((l, i) => ({ ...l, id: `L${i + 1}` }))).items.length !== 4 || got[3].text_ur !== 'Number two: The young bird that takes an epic flight.') F('ginti poori nahi ya asli jawab badal gaya');
  const fine = [ln('body1', 'Number one: The Mouse.'), ln('body1', 'A mouse squints.')];
  const { out: same } = await quiet(() => SC.sayNames(fine, [], [{ i: 0, section: 'body1', n: 1, name: 'The Mouse' }], 'quiz'));
  if (JSON.stringify(same.got) !== JSON.stringify(fine)) F('theek hissa badal gaya');

  // kone ka naam: awaaz mein ginti nahi (a8d5 jaisi script), naam chapters se; quiz mein jawab ke baad
  const lines = [['hook', 'Hello.'], ['hook', 'Hi.'], ['body1', 'A bird.'], ['body1', 'Which bird?'], ['body1', 'The gull!'], ['body1', 'Safety tip: keep your distance.'], ['body2', 'A mouse.'], ['cta', 'Subscribe.'], ['climax', 'A hydra.'], ['climax', 'Safety tip: do not touch.'], ['outro', 'Bye.']]
    .map(([s, t], i) => ({ ...ln(s, t), id: `L${i + 1}`, mood: 'calm', audio_dur: 4, shots: [], ...(i === 3 ? { quiz: { ...quiz, head: 'GUESS THE ANIMAL' } } : {}) }));
  const script = { lines, chapters: [{ line: 'L1', label: 'Start' }, { line: 'L3', label: '1. The Herring Gull' }, { line: 'L7', label: 'The Mouse' }, { line: 'L9', label: 'Blue-and-Yellow Macaw Blushing' }], shorts: [{ from: 'L3', to: 'L6' }, { from: 'L9', to: 'L10' }] };
  const names = Fx.sectionNames(script);
  const plan = Fx.buildPlan(lines, null, () => 4, 'k');
  const rows = Fx.applyFx(lines, plan, { names });
  const tag = rows.map((x) => `${x.id}:${x.tag ? `${x.tag.n}/${x.tag.total} ${x.tag.name}` : ''}`).join(' ; ');
  if (tag !== 'L1: ; L2: ; N-L3: ; L3:1/3 GUESS THE ANIMAL ; L4:1/3 GUESS THE ANIMAL ; Q-L4:1/3 GUESS THE ANIMAL ; L5:1/3 THE HERRING GULL ; L6:1/3 THE HERRING GULL ; N-L7: ; L7:2/3 THE MOUSE ; L8: ; N-L9: ; L9:3/3 BLUE-AND-YELLOW MACAW ; L10:3/3 BLUE-AND-YELLOW MACAW ; L11:') F(`kone ke naam: ${tag}`);
  if (Fx.applyFx(lines, plan).some((x) => x.tag) || Fx.sectionNames({ lines, chapters: script.chapters.slice(0, 3) }).size) F('Short / 3 se kam hisson par bhi tag');
  // har naye janwar se pehle poori screen ka card: bola na jaye to apna waqfa, bola jaye to usi line par (waqfa nahi)
  const cards = rows.filter((x) => x.stamp?.next).map((x) => `${x.item.n}/${x.item.total} ${x.item.name} ${x.hold}`).join(' ; ');
  if (cards !== '1/3 GUESS THE ANIMAL 2.6 ; 2/3 THE MOUSE 2.6 ; 3/3 BLUE-AND-YELLOW MACAW 2.6') F(`poori screen ke card: ${cards}`);
  if (Fx.applyFx(lines, plan).some((x) => x.stamp?.next)) F('bina naamon ke bhi poori screen ka card');
  const said = Fx.applyFx(lines, { ...plan, items: [{ line: 'L3', n: 1, name: 'GULL' }, { line: 'L7', n: 2, name: 'MOUSE' }, { line: 'L9', n: 3, name: 'MACAW' }] }, { names });
  if (said.some((x) => x.stamp?.next) || said.filter((x) => x.item?.full).map((x) => x.id).join() !== 'L3,L7,L9') F('bole hue elaan par card do dafa ya nahi');
  let t = 0;
  const timeline = rows.map((x) => { const e = { ...x, start: t, end: t + 4 }; t += 4; return e; });
  const ev = Cap.fxEvents(timeline, { W: 1920, H: 1080 });
  const texts = (Array.isArray(ev) ? ev : String(ev).split('\n')).filter((x) => /^Dialogue: 3/.test(x));
  if (!texts.some((x) => /THE HERRING GULL$/.test(x)) || !texts.some((x) => /THE MOUSE$/.test(x))) F('screen par naam nahi bana');

  const list = Array.isArray(ev) ? ev : String(ev).split('\n');
  const on = (re) => list.filter((x) => re.test(x)).length;
  if (on(/^Dialogue: 10,.*move/) !== 6 || on(/^Dialogue: 7,.*clip\(/) !== 5 || on(/^Dialogue: 7,.*}(GUESS THE|ANIMAL|THE MOUSE|BLUE-AND-YELLOW|MACAW)$/) !== 5 || on(/^Dialogue: 7,.*}(CAN YOU GUESS\?|UP NEXT|LAST ONE)$/) !== 3 || on(/^Dialogue: 7,.*}\?$/) !== 1) F('poori screen ka parda, naam ya sawaliya nishan nahi bana');
  if (list.some((x) => /undefined|NaN/.test(x))) F('card ke naap mein NaN');
  const vid = (file, more = {}) => ({ kind: 'video', file, start: 0, dur: 12, fit: 'pillar', ...more });
  const as = [{ id: 'L6', section: 'body1', srcs: [vid('a')] }, { id: 'N-L7', section: 'body2', stamp: { next: true }, item: { full: true, hide: true }, srcs: [vid('a')] }, { id: 'L7', section: 'body2', srcs: [vid('b')] }, { id: 'L8', section: 'body2', srcs: [vid('c')] }, { id: 'L9', section: 'body2', srcs: [vid('c', { start: 4 })] }, { id: 'L10', section: 'body3', item: { full: true }, srcs: [vid('d')] }];
  R.cardClips(as);
  const [c1, c2] = [as[1].srcs[0], as[5].srcs[0]];
  if (c1.file !== 'c' || c1.start !== 2.5 || !c1.mystery || !c1.side || c1.fit || c2.file !== 'd' || c2.mystery || !c2.side || as[2].srcs[0].side) F(`card ki clip: ${JSON.stringify([c1, c2])}`);
  const vf = R.shotArgs({ dir: '', src: c1, D: 2.6, out: 'x.mp4', size: { w: 1920, h: 1080 }, zoomIn: true, index: 1 }).vf;
  if (!/gblur=sigma=34.*scale=2400:1350,crop=1920:1080:0:\(ih-oh\)\/2/.test(vf) || /scale=2400/.test(R.shotArgs({ dir: '', src: { ...c1, plain: true }, D: 2.6, out: 'x.mp4', size: { w: 1920, h: 1080 }, index: 1 }).vf)) F(`card ke shot ka filter: ${vf}`);
  if (Cap.fxEvents(timeline, { W: 1080, H: 1920, shorts: true }).some((x) => /^Dialogue: 10,.*move/.test(x))) F('Short mein bhi poori screen ka parda');

  // tips: render mein 2+ hon to sab bahar, record waisa hi; 1 ho to rehti hai
  const video = { id: 'x', script };
  const { out: v } = await quiet(async () => RS.withoutTips(video));
  if (v.script.lines.map((l) => l.id).join() !== 'L1,L2,L3,L4,L5,L7,L8,L9,L11' || v.script.shorts.map((s) => s.from + s.to).join() !== 'L3L5,L9L9' || video.script.lines.length !== 11) F(`tips render se: ${v.script.lines.map((l) => l.id)} ${JSON.stringify(v.script.shorts)}`);
  const one = { script: { ...script, lines: lines.filter((l) => l.id !== 'L10') } };
  if (RS.withoutTips(one) !== one) F('akeli tip bhi nikal gayi');
  const tip = listScriptOf(3);
  for (const k of [4, 7]) tip.lines[k] = { ...tip.lines[k], text_ur: `Heat it ${k}. MOCKTIP`, text_roman: `Heat it ${k}. MOCKTIP` };
  const { out: tipped } = await quiet(() => SC.safeScript(tip, { idea: { title_roman: '3 Kitchen Hacks', category: 'kitchen' } }, { channel: { name: 'Wild IQ' } }));
  if (tipped.lines.filter((l) => /^Safety tip:/.test(l.text_roman)).length !== 1) F('do cheezon par do tips');
  console.log('names: elaan code ne theek kiye (naam bola jata hai, quiz mein jawab ke baad), kone mein har janwar ka naam, tips zyada se zyada ek, purani video ke render se sab bahar');
}

async function all() {
  safetyRules();
  await safetyPass();
  await safetyScript();
  await englishList();
  await shopLinks();
  await shopRegions();
  await voiceEnglish();
  uploadEnglish();
  promptsEnglish();
  await seoTopics();
  await shortSeoPart();
  await longSeoPart();
  await segmentsQuiz();
  await quizPanels();
  await addQuizPart();
  await namesPart();
}

module.exports = { shortSeoPart, longSeoPart, seoTopics, namesPart, segmentsQuiz, quizPanels, addQuizPart, all, safetyRules, safetyPass, safetyScript, englishList, shopLinks, shopRegions, voiceEnglish, uploadEnglish, promptsEnglish, listScriptOf };
