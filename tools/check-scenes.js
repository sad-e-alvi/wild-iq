'use strict';
/**
 * tools/check.js ka hissa (package B "AI pictures", 2026-12-18): video ke manzar — steps/visuals.js, lib/scenes.js,
 * lib/aiimage.js, lib/stock.js. Har test us qaide ke baghair fail hota hai jise woh parakhta hai.
 *   1  koi insaan wala raasta nahi: Wikipedia / Wikidata / stock sites / Archive / NASA / Commons video — kuch nahi;
 *      Commons se sirf jagah ke naam ki photo talash (nakli fetch)
 *   2  muqaddas line ke prompt mein koi insaan ka lafz / muqaddas naam nahi; kisi bhi prompt mein muqaddas naam nahi
 *   3  baqi lines par insaan sirf door ke chhote saaye (peeche se)
 *   4  kisi prompt mein likhai nahi (text, letters, calligraphy, sign, banner, khuli kitab…)
 *   5  andaaz ka jumla har tasveer par wahi (dobara bani par bhi)
 *   6  aankh ne rad ki → sakht prompt se dobara → phir rad → qareeb ki line (muqaddas line ko sirf be-insaan) → saada manzar
 *   7  aankh na chale → qadam rukta hai (koi bin jaanchi tasveer nahi), bani tasveerein mehfooz
 *   8  neurons ki had: bani tasveerein mehfooz, phir UserError 429 { wait: 'neurons', until }; agle din sirf baqi
 *   9  doosri dafa 0 tasveerein (yaad), aankh ka sawal bhi nahi
 *   10 place line: Commons ki photo; painting / miniature (naam ya aankh se) nahi; sab rad → jagah ki AI tasveer door se
 *   11 ayat / hadees / naam: card ke shots, koi tasveer nahi
 *   12 Replace clip: sirf apni line ki nayi tasveer (naya zaviya), baqi wahi
 *   13 cliptest: sirf naqsha (koi tasveer, aankh ya kharch nahi)
 *   14 Wikimedia ki ghari (purane commonsVideo block se): raftaar, User-Agent, Retry-After, ghari peeche
 *   15 asli clips (2026-12-19, Pexels / Pixabay nakli): pehli koshish clip; doosri video wali clip nahi; muqaddas line par
 *      insaan wali rad; line se mel na khaye (fit) to 3 clips ke baad AI tasveer; ek clip ek dafa; yaad, credit, thumbnail
 *   16 AI clips (fal nakli): hadd (pehle hook, phir beech), aankh, yaad (dobara paisa nahi), mahana hadd, rad / ruk jaye = tasveer
 *   17 clips ke chhote qaide: aankh ka sawal (STOCK CLIP / AI CLIP / fit), talash ke lafz saaf, hadd, render ki raftaar
 * Network nahi (fetch nakli), ffmpeg nahi. Test ki files (.data/files/videos/check-scenes-*) aur db ki chabiyan aakhir mein hat-ti hain.
 */
const fs = require('fs');
const path = require('path');

const fail = (msg) => {
  throw new Error(`scenes: ${msg}`);
};
const ROOT = path.join(__dirname, '..');
const RUN = `check-scenes-${process.pid}`;
const vidId = (tag) => `${RUN}-${tag}`;

const PERSON = /\b(figures?|man|men|woman|women|people|persons?|crowds?|army|soldiers?|prophets?|messengers?|angels?|companions?|brothers?|sahaba|he|she|his|her|him|they|them|their)\b/i;
const HOLY = /\b(allah|muhammad|mohammad|ahmad|mustafa|yusuf|joseph|musa|moses|ibrahim|abraham|isa|jesus|nuh|noah|umar|omar|ali|fatima|aisha|khadija|bilal|jibreel|jibrael|gabriel|hazrat|prophet|nabi|rasool)\b/i;
const WRITING = /\b(text|letters?|lettering|writing|written|writes?|words?|calligraph\w*|inscriptions?|signs?|signboards?|banners?|scripts?|pages?|reading|quran|verses?|scrolls? with)\b/i;
const FAR = /(a far-away (?:crowd|army) of tiny figures seen from behind|a tiny distant figure seen from behind|tiny distant figures seen from behind)/gi;

/** console.log chup (CHECK_LOUD=1 par dikhta hai); wapas { res, logs } ya ghalti (e.logs ke saath) */
async function quiet(fn) {
  const real = console.log;
  const logs = [];
  console.log = (...a) => {
    logs.push(a.join(' '));
    if (process.env.CHECK_LOUD) real(...a);
  };
  try {
    return { res: await fn(), logs };
  } catch (e) {
    e.logs = logs;
    throw e;
  } finally {
    console.log = real;
  }
}
const line = (n, visual, extra = {}) => ({ id: `L${n}`, section: 'body', text_ur: 'متن', text_roman: `Line ${n} ki baat`, mood: 'calm', visual: { type: 'scene', ...visual }, ...extra });
const video = (tag, lines, dur = () => 4) => ({ id: vidId(tag), idea: { category: 'seerat', title_en: 'Hijrat to Madinah' }, script: { lines }, audio: { lines: lines.map((l) => ({ id: l.id, dur: dur(l) })) } });
const okAll = async (items) => ({ verdicts: items.map((_, n) => ({ n, ok: true, why: '', people: false })) });
/** mock.draw ke gird ginti (aur prompt yaad) */
function counter() {
  const mock = require('../worker/lib/mock');
  const c = { n: 0, prompts: [] };
  c.draw = async (o) => {
    c.n++;
    c.prompts.push(o.prompt);
    return mock.draw(o);
  };
  return c;
}

/* ------------------------------------------------------------------ nakli network */

const CF_KEYS = ['CF_ACCOUNT_ID', 'CF_AI_TOKEN', 'CF_DAY_NEURONS', 'CF_IMAGE_MODELS'];
const page = (i, title, { w = 4000, h = 2250, lic = 'CC BY-SA 4.0', desc = '', cats = '', mime = 'image/jpeg' } = {}) => {
  const file = encodeURIComponent(title.replace(/ /g, '_'));
  return {
    title: `File:${title}`, index: i,
    imageinfo: [{ url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${file}`, thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/1920px-${file}`, width: w, height: h, mime, descriptionurl: `https://commons.wikimedia.org/wiki/File:${file}`,
      extmetadata: { LicenseShortName: { value: lic }, Artist: { value: '<a href="x">Check Photographer</a>' }, ImageDescription: { value: desc }, Categories: { value: cats } } }],
  };
};
/** fetch nakli: Cloudflare (tasveer) + Commons (pages) — har sawal calls mein */
function fakeNet(pages = []) {
  const png = require('../worker/lib/mock').testPng(2);
  const calls = [];
  const fetch = async (url, opt = {}) => {
    const u = String(url);
    const prompt = opt.body && typeof opt.body.get === 'function' ? opt.body.get('prompt') : '';
    calls.push({ url: u, prompt });
    if (u.startsWith('https://api.cloudflare.com/')) return new Response(JSON.stringify({ success: true, result: { image: png.toString('base64') } }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.startsWith('https://commons.wikimedia.org/w/api.php')) return new Response(JSON.stringify({ batchcomplete: true, query: { pages: Object.fromEntries(pages.map((p, k) => [String(k + 1), p])) } }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('nahi', { status: 404 });
  };
  return { calls, fetch };
}

async function cleanup() {
  const { db } = require('../worker/lib/db');
  for (const k of await db.keys('scene:').catch(() => [])) {
    const v = await db.get(k).catch(() => null);
    if (String(v?.url || '').includes(RUN)) await db.del(k).catch(() => {});
  }
  for (const k of await db.keys('aiclip:').catch(() => [])) {
    const v = await db.get(k).catch(() => null);
    if (String(v?.url || '').includes(RUN)) await db.del(k).catch(() => {});
  }
  for (const k of await db.keys(`scenes-n:${RUN}`).catch(() => [])) await db.del(k).catch(() => {});
  for (const k of await db.keys('placeok:').catch(() => [])) {
    const v = await db.get(k).catch(() => null);
    if (v && v.check === RUN) await db.del(k).catch(() => {});
  }
  const dir = path.join(ROOT, '.data', 'files', 'videos');
  for (const d of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (d.startsWith(RUN)) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
}

/* ------------------------------------------------------------------ tests */

async function scenes() {
  const V = require('../worker/steps/visuals');
  const Sc = require('../worker/lib/scenes');
  const AI = require('../worker/lib/aiimage');
  const stock = require('../worker/lib/stock');
  const { db } = require('../worker/lib/db');
  const { hash } = require('../worker/lib/core');
  const keep = { fetch: global.fetch, env: Object.fromEntries(CF_KEYS.map((k) => [k, process.env[k]])), ledger: await db.get(AI.dayKey()), clock: { ...stock.wikimediaTurn.clock }, sent: stock.wikimediaTurn.clock.sent.slice(), off: AI.off.cf };
  const mecca = [
    page(1, 'Ottoman miniature of Mecca and the Masjid al-Haram.jpg'), // naam se painting
    page(2, 'Masjid al-Haram view.jpg', { cats: 'Paintings of Mecca|Masjid al-Haram' }), // category se painting
    page(3, 'Masjid al-Haram at night, Mecca.jpg', { desc: 'The Masjid al-Haram in Mecca at night' }),
    page(4, 'Masjid al-Haram from the clock tower.jpg', { desc: 'Masjid al-Haram, Mecca' }),
    page(5, 'Portrait of a man at Masjid al-Haram.jpg'), // insaan saamne
    page(6, 'Masjid al-Haram tall.jpg', { w: 1500, h: 2000 }), // khari
    page(7, 'Masjid al-Haram nonfree.jpg', { lic: 'Copyrighted' }),
  ];
  const clock = stock.wikimediaTurn.clock;
  let now = 2e12;
  const done = [];
  try {
    clock.now = () => now;
    clock.sleep = async (ms) => {
      now += ms;
    };
    clock.sent.length = 0;
    clock.hold = 0;
    AI.dayReset();
    AI.off.cf = '';
    for (const k of CF_KEYS) delete process.env[k];
    process.env.CF_ACCOUNT_ID = 'check-acc';
    process.env.CF_AI_TOKEN = 'check-tok';
    process.env.CF_DAY_NEURONS = '100000';

    // ---- 1, 2, 4, 5, 10, 11: poori video asli raaste par (Cloudflare + Commons nakli) ----
    const net = fakeNet(mecca);
    global.fetch = net.fetch;
    const holyLines = [
      line(1, { scene: "Prophet Yusuf's brothers stand around a deep well in the desert at dusk, one of them holding his torn shirt", holy: true }),
      line(2, { scene: 'Musa (AS) and his people cross the dry sea bed between two tall walls of water', holy: true }),
      line(3, { scene: 'Hazrat Umar walks alone through the sleeping streets of Madinah at night' }),
      line(4, { scene: 'The companions of the Prophet gather in the mosque of Madinah' }, { text_roman: 'Sahaba masjid mein jama hue' }),
    ];
    const peopleLines = [
      line(5, { scene: 'Soldiers of the Muslim army ride camels across the plain of Badr' }),
      line(6, { scene: 'A merchant counts coins in the busy bazaar of old Baghdad' }),
      line(7, { scene: 'Crowds of pilgrims walk around a great stone courtyard' }),
      line(8, { scene: 'Two men talk quietly by the city gate at sunset' }),
    ];
    const textLines = [
      line(9, { scene: 'A scholar writes in a large book by an oil lamp' }),
      line(10, { scene: 'An open Quran rests on a wooden stand' }),
      line(11, { scene: 'A sign above the shop door in the old market' }),
      line(12, { scene: 'Arabic calligraphy covers the walls of the mosque' }),
      line(13, { scene: 'A banner with words hangs over the city gate' }),
    ];
    const cardLines = [
      line(14, { type: 'ayah' }, { quran: { ref: '12:4', surah_no: 12, ayah_from: 4, surah_name: 'Yusuf' } }),
      line(15, { type: 'hadith' }, { hadith: { book: 'bukhari', book_name: 'Sahih al-Bukhari', number: 1, grade: 'sahih' } }),
      line(16, { type: 'name', name: 'Bilal ibn Rabah' }),
    ];
    const placeLine = line(17, { type: 'place', place: 'Masjid al-Haram, Mecca' });
    const all = [...holyLines, ...peopleLines, ...textLines, ...cardLines, placeLine];
    const v1 = video('full', all, (l) => (l.id === 'L5' ? 11 : 4)); // L5 lambi: do tasveerein
    const { res: r1 } = await quiet(() => V.pickVisuals(v1, null, { channel: {} }, { draw: (o) => AI.drawScene(o), places: (p) => stock.searchPlaces(p), vision: okAll }));
    const by = Object.fromEntries(r1.lines.map((l) => [l.id, l]));
    // 1) koi insaan wala raasta nahi
    const notAllowed = net.calls.filter((c) => !(c.url === 'https://api.cloudflare.com/client/v4/accounts/check-acc/ai/run/@cf/black-forest-labs/flux-2-klein-4b' || (c.url.startsWith('https://commons.wikimedia.org/w/api.php?') && new URL(c.url).searchParams.get('gsrsearch') === 'filetype:bitmap Masjid al-Haram, Mecca')));
    if (notAllowed.length) fail(`insaan / stock / film ka raasta chala: ${notAllowed.map((c) => c.url.slice(0, 120)).join(' | ')}`);
    if (net.calls.some((c) => /wikipedia\.org|wikidata|pexels|pixabay|archive\.org|nasa\.gov|filetype:video|videoinfo/i.test(c.url))) fail('Wikipedia / Wikidata / stock / Archive / NASA / Commons video ka sawal gaya');
    const prompts = net.calls.filter((c) => c.prompt).map((c) => c.prompt);
    const drawnLines = r1.lines.filter((l) => !['ayah', 'hadith', 'name'].includes(l.picked));
    if (prompts.length !== drawnLines.length || r1.missing) fail(`${prompts.length} tasveerein bani (chahiye ${drawnLines.length}: har tasveer wali line ki ek, L5 ki do, place line ki photo), khaali ${r1.missing}`);
    // 2) muqaddas naam kabhi model tak nahi; muqaddas line par koi insaan nahi
    if (prompts.some((p) => HOLY.test(p))) fail(`muqaddas naam model tak gaya: ${prompts.find((p) => HOLY.test(p))}`);
    for (const l of holyLines) {
      const got = by[l.id];
      if (!got.holy || PERSON.test(got.scene) || HOLY.test(got.scene)) fail(`muqaddas line ${l.id} ke manzar mein insaan / naam: "${got.scene}"`);
    }
    // 3) baqi lines par insaan sirf door ke chhote saaye
    for (const l of peopleLines) {
      const s = by[l.id].scene;
      if (!FAR.test(s) || PERSON.test(s.replace(FAR, ' '))) fail(`line ${l.id} par insaan door ke saaye ki tarah nahi: "${s}"`);
      FAR.lastIndex = 0;
    }
    // 4) likhai kabhi nahi
    const wrote = prompts.filter((p) => WRITING.test(p));
    if (wrote.length) fail(`prompt mein likhai: ${wrote.join(' /// ')}`);
    for (const l of textLines) if (WRITING.test(by[l.id].scene)) fail(`line ${l.id} ke manzar mein likhai: "${by[l.id].scene}"`);
    // 5) andaaz ka jumla har tasveer par wahi
    if (r1.style !== Sc.styleOf(v1) || !/^Set in Arabia in the 7th century\. /.test(r1.style) || prompts.some((p) => !p.endsWith(` ${r1.style}`))) fail(`andaaz har tasveer par ek nahi: ${r1.style}`);
    // 10) place line: Commons ki photo (painting / miniature / insaan / khari / non-free nahi)
    const pl = by.L17;
    const plUrls = pl.shots.map((s) => s.url).join(' ');
    if (pl.picked !== 'place' || pl.source !== 'Wikimedia Commons' || !/Masjid_al-Haram_at_night/.test(pl.url) || /miniature|view\.jpg|Portrait|tall|nonfree/i.test(plUrls) || !pl.credit.includes('Check Photographer') || !r1.photo_credits.some((c) => c.startsWith('Masjid al-Haram, Mecca — Check Photographer')) || r1.sources.join() !== 'Wikimedia Commons') fail(`jagah ki photo ghalat: ${pl.picked} ${plUrls} / ${r1.photo_credits.join(' · ')}`);
    // 11) ayat / hadees / naam: card ke shots
    const cards = cardLines.map((l) => `${by[l.id].kind}:${by[l.id].shots.map((s) => `${s.kind}=${s.url}`).join('+')}`).join(' | ');
    if (cards !== 'ayah:ayah=ayah:12:4 | hadith:hadith=hadith:bukhari:1 | card:card=card:Bilal ibn Rabah' || by.L14.shots[0].surah_no !== 12 || by.L15.shots[0].book_name !== 'Sahih al-Bukhari') fail(`card wali lines ghalat: ${cards}`);
    // shot ki shakal (Contract 2) aur file ka naam — thumbnails inhi ko parhte hain
    const ai = by.L6.shots[0];
    if (ai.kind !== 'image' || ai.ai !== true || ai.source !== 'Cloudflare FLUX' || ai.credit !== 'AI image' || !ai.scene || ai.w !== 1024 || ai.h !== 576 || !new RegExp(`/files/videos/${v1.id}/scenes/L6-1\\.jpg\\?v=`).test(ai.url)) fail(`AI shot ki shakal ghalat: ${JSON.stringify(ai)}`);
    if (by.L5.shots.length !== 2 || by.L5.shots[0].url === by.L5.shots[1].url || !/\/L5-2\.jpg/.test(by.L5.shots[1].url)) fail(`lambi line (11 s) ki do tasveerein nahi: ${by.L5.shots.map((s) => s.url).join(' ')}`);
    done.push('insaan ka raasta nahi', 'muqaddas line be-insaan', 'door ke saaye', 'likhai nahi', 'ek andaaz', 'Commons photo', 'card');

    // ---- 6: rad → sakht → qareeb → saada manzar ----
    const seen = {};
    const judge = async (items) => ({
      verdicts: items.map((x, n) => {
        const k = x.scene;
        const kind = (/market street/.test(k) && 'market') || k;
        seen[kind] = (seen[kind] || 0) + 1;
        if (Sc.FALLBACK_SCENES.includes(k)) return { n, ok: x.holy === true, why: x.holy ? '' : 'holy', people: false };
        if (kind === 'market') return seen[kind] === 1 ? { n, ok: false, why: 'text', people: true } : { n, ok: true, why: '', people: true };
        if (/river valley/.test(k)) return { n, ok: false, why: 'face', people: true };
        if (/hill outside/.test(k)) return { n, ok: false, why: 'holy', people: true };
        return { n, ok: true, why: '', people: false };
      }),
    });
    const c6 = counter();
    const v6 = video('reject', [line(1, { scene: 'A quiet market street in old Baghdad at dawn' }), line(2, { scene: 'A wide river valley with palm trees at sunset' }), line(3, { scene: 'A calm hill outside Makkah under the stars', holy: true })]);
    const { res: r6 } = await quiet(() => V.pickVisuals(v6, null, { channel: {} }, { draw: c6.draw, vision: judge }));
    const p6 = r6.lines.map((l) => l.picked).join(' ');
    if (p6 !== 'redraw near fallback' || r6.lines[1].url !== r6.lines[0].url || !Sc.FALLBACK_SCENES.includes(r6.lines[2].shots[0].scene) || c6.n !== 2 + 2 + 2 + 3) fail(`rad ka raasta ghalat: ${p6} (${c6.n} tasveerein)`);
    if (!c6.prompts.filter((p) => /market street/.test(p))[1]?.includes('seen from far away, quiet and empty') || c6.prompts.some((p) => !p.endsWith(` ${r6.style}`))) fail(`dobara tasveer sakht prompt / wahi andaaz se nahi: ${c6.prompts.join(' /// ')}`);
    done.push('rad → sakht → qareeb → saada');

    // ---- 7: aankh na chale → qadam rukta hai, bani tasveerein mehfooz ----
    const c7 = counter();
    const v7 = video('blind', [line(1, { scene: 'A quiet desert road at dawn' }), line(2, { scene: 'Palm trees beside a small well at noon' })]);
    const down = async () => {
      throw Object.assign(new Error('Gemini ke models abhi masroof hain'), { status: 503, user: true });
    };
    const e7 = await quiet(() => V.pickVisuals(v7, null, { channel: {} }, { draw: c7.draw, vision: down })).then(() => null, (e) => e);
    if (!e7 || e7.status !== 503 || !/jaanch \(Gemini vision\) nahi chali/.test(e7.message) || c7.n !== 2) fail(`aankh band par qadam nahi ruka / ghalti saaf nahi: ${e7?.message || 'chal gaya'}`);
    const empty = async () => ({ verdicts: [] }); // jawab aaya magar faisla nahi (dobara poochne par bhi)
    const e7b = await quiet(() => V.pickVisuals(v7, null, { channel: {} }, { draw: c7.draw, vision: empty })).then(() => null, (e) => e);
    if (!e7b || e7b.status !== 503 || c7.n !== 2) fail(`adhoore jawab par bhi tasveer lag gayi / dobara bani: ${e7b?.message || 'chal gaya'} (${c7.n})`);
    const { res: r7 } = await quiet(() => V.pickVisuals(v7, null, { channel: {} }, { draw: c7.draw, vision: okAll }));
    if (c7.n !== 2 || r7.lines.some((l) => l.picked !== 'ai')) fail(`aankh wapas aane par bani tasveerein dobara bani (${c7.n})`);
    done.push('aankh band = qadam ruka');

    // ---- 8: neurons ki had ----
    AI.dayReset();
    await db.del(AI.dayKey());
    process.env.CF_DAY_NEURONS = '130'; // 1024x576 ≈ 59: do tasveerein (118), teesri had se bahar
    const net8 = fakeNet();
    global.fetch = net8.fetch;
    const v8 = video('cap', [1, 2, 3, 4].map((n) => line(n, { scene: `A quiet valley number ${n} at dawn` })));
    const e8 = await quiet(() => V.pickVisuals(v8, null, { channel: {} }, { draw: (o) => AI.drawScene(o), vision: okAll })).then(() => null, (e) => e);
    const stored = [];
    for (const k of await db.keys('scene:')) {
      const x = await db.get(k);
      if (String(x?.url || '').includes(`/${v8.id}/`)) stored.push(x.url);
    }
    const cfAsked = () => net8.calls.filter((c) => c.url.startsWith('https://api.cloudflare.com/')).length;
    if (!e8 || e8.status !== 429 || e8.wait !== 'neurons' || e8.until !== AI.nextReset() || !/mehfooz/.test(e8.message) || cfAsked() !== 2 || stored.length !== 2 || !stored.every((u) => fs.existsSync(require('../worker/lib/files').localPathOf(u)))) fail(`neurons ki had: ${e8?.status} ${e8?.wait} ${e8?.until} · ${cfAsked()} sawal · ${stored.length} mehfooz`);
    const day8 = await AI.dayInfo();
    if (day8.used !== 118 || (await db.get(AI.dayKey()))?.pics !== 2) fail(`din ka hisaab ghalat: ${JSON.stringify(day8)}`);
    process.env.CF_DAY_NEURONS = '100000'; // "agla din"
    AI.dayReset();
    await db.del(AI.dayKey());
    const { res: r8 } = await quiet(() => V.pickVisuals(v8, null, { channel: {} }, { draw: (o) => AI.drawScene(o), vision: okAll }));
    if (cfAsked() !== 4 || r8.missing || r8.counts.reused !== 2 || r8.counts.drawn !== 2) fail(`agle din sirf baqi tasveerein nahi bani: ${cfAsked()} sawal, ${JSON.stringify(r8.counts)}`);
    done.push('neurons ki had');

    // ---- 9: doosri dafa 0 tasveerein, aankh ka sawal bhi nahi ----
    const c9 = counter();
    let asked9 = 0;
    const count9 = async (items) => {
      asked9++;
      return okAll(items);
    };
    const v9 = video('cache', [1, 2, 3].map((n) => line(n, { scene: `A small garden courtyard number ${n} in soft light` })));
    const { res: a9 } = await quiet(() => V.pickVisuals(v9, null, { channel: {} }, { draw: c9.draw, vision: count9 }));
    const [n9, q9] = [c9.n, asked9];
    const { res: b9 } = await quiet(() => V.pickVisuals({ ...v9, visuals: null }, null, { channel: {} }, { draw: c9.draw, vision: count9 }));
    const { res: c9r } = await quiet(() => V.pickVisuals({ ...v9, visuals: a9 }, null, { channel: {} }, { draw: c9.draw, vision: count9 }));
    if (n9 !== 3 || c9.n !== 3 || asked9 !== q9 || b9.lines.map((l) => l.url).join() !== a9.lines.map((l) => l.url).join() || c9r.lines.map((l) => l.url).join() !== a9.lines.map((l) => l.url).join()) fail(`doosri dafa tasveerein dobara bani / aankh se dobara poocha: ${c9.n - n9} tasveerein, ${asked9 - q9} sawal`);
    done.push('yaad (0 nayi)');

    // ---- 10b: aankh photo ko painting kahe → agli photo; sab rad → jagah ki AI tasveer door se ----
    global.fetch = fakeNet(mecca).fetch;
    const paint = (bad) => async (items) => ({ verdicts: items.map((x, n) => (!x.ai && bad(x) ? { n, ok: false, why: 'painting', people: false } : { n, ok: true, why: '', people: false })) });
    const v10 = video('place', [placeLine]);
    const first = paint(() => false);
    const { res: r10a } = await quiet(() => V.pickVisuals(v10, null, { channel: {} }, { draw: counter().draw, places: (p) => stock.searchPlaces(p), vision: first }));
    const firstUrl = r10a.lines[0].url;
    for (const k of [firstUrl]) await db.set(`placeok:${hash(k)}`, { ok: false, why: 'painting', people: false, check: RUN }); // aankh ne pehli photo ko painting kaha (yaad)
    const { res: r10b } = await quiet(() => V.pickVisuals(video('place2', [placeLine]), null, { channel: {} }, { draw: counter().draw, places: (p) => stock.searchPlaces(p), vision: first }));
    if (r10b.lines[0].picked !== 'place' || r10b.lines[0].url === firstUrl || !/clock_tower/.test(r10b.lines[0].url)) fail(`aankh ne painting kaha phir bhi woh photo lagi / agli nahi: ${r10b.lines[0].url}`);
    for (const p of mecca) await db.del(`placeok:${hash(p.imageinfo[0].thumburl)}`); // pichhle faisle bhula do
    const c10 = counter();
    const { res: r10c } = await quiet(() => V.pickVisuals(video('place3', [placeLine]), null, { channel: {} }, { draw: c10.draw, places: (p) => stock.searchPlaces(p), vision: paint(() => true) }));
    if (r10c.lines[0].picked !== 'place-ai' || !r10c.lines[0].shots[0].ai || !/seen from far away across the landscape/.test(c10.prompts[0] || '') || r10c.photo_credits.length || r10c.sources.length) fail(`sab photos rad par jagah ki AI tasveer door se nahi: ${r10c.lines[0].picked} / ${c10.prompts[0]}`);
    for (const p of mecca) await db.del(`placeok:${hash(p.imageinfo[0].thumburl)}`);
    done.push('painting rad');

    // ---- 12: Replace clip sirf apni line ----
    const c12 = counter();
    const v12 = video('reshoot', [1, 2, 3].map((n) => line(n, { scene: `A wide open plain number ${n} under a clear sky` })), (l) => (l.id === 'L2' ? 10 : 4));
    const { res: a12 } = await quiet(() => V.pickVisuals(v12, null, { channel: {} }, { draw: c12.draw, vision: okAll }));
    const shoot = (rec, id) => {
      const x = JSON.parse(JSON.stringify(rec));
      const l = x.lines.find((y) => y.id === id);
      l.rejected = [...new Set([...(l.rejected || []), l.url, ...l.shots.map((s) => s.url)])];
      l.url = '';
      l.shots = [];
      return x;
    };
    const n12 = c12.n;
    const { res: b12 } = await quiet(() => V.pickVisuals({ ...v12, visuals: shoot(a12, 'L2') }, null, { channel: {} }, { draw: c12.draw, vision: okAll }));
    const oldL2 = a12.lines[1].shots.map((s) => s.url);
    const newL2 = b12.lines[1].shots.map((s) => s.url);
    if (c12.n - n12 !== 2 || newL2.length !== 2 || newL2.some((u) => oldL2.includes(u)) || b12.lines[0].url !== a12.lines[0].url || b12.lines[2].url !== a12.lines[2].url || !c12.prompts.slice(n12).every((p) => /seen from a wider angle|seen from a low angle/.test(p))) fail(`Replace clip ne sirf L2 nahi badli / naya zaviya nahi: ${c12.n - n12} tasveerein · ${newL2.join(' ')} · ${c12.prompts.slice(n12).join(' /// ')}`);
    const { res: c12r } = await quiet(() => V.pickVisuals({ ...v12, visuals: shoot(b12, 'L2') }, null, { channel: {} }, { draw: c12.draw, vision: okAll }));
    if (c12r.lines[1].shots.some((s) => [...oldL2, ...newL2].includes(s.url)) || c12r.lines[1].round !== 2) fail('doosri dafa Replace clip par purani tasveer wapas aayi');
    done.push('Replace clip sirf apni line');

    // ---- 13: cliptest = sirf naqsha ----
    const net13 = fakeNet();
    global.fetch = net13.fetch;
    const { res: plan, logs: planLogs } = await quiet(() => V.scenePlan(video('plan', [holyLines[0], cardLines[0], placeLine]), { places: async () => [] }));
    if (net13.calls.length || plan.plans.map((p) => p.type).join() !== 'scene,ayah,place' || !planLogs.some((x) => /cliptest L17 \[place\] .*talash "Masjid al-Haram, Mecca" → 0 photo mili/.test(x)) || !planLogs.some((x) => /koi tasveer nahi bani, kuch kharch nahi hua/.test(x))) fail(`cliptest ne naqshe ke ilawa kuch kiya: ${net13.calls.length} sawal`);
    done.push('cliptest naqsha');

    // ---- 15: asli clips (Pexels / Pixabay nakli): pehli koshish clip, aankh ke qaide, ek clip ek hi dafa ----
    const Clips = require('../worker/lib/clips');
    const T = require('../worker/lib/thumb');
    const ST = require('../worker/lib/seotext');
    const clipOf = (id, q) => ({ provider: id.startsWith('pexels') ? 'Pexels' : 'Pixabay', id, url: `https://videos.example/${id.replace(':', '-')}.mp4`, peek: `https://videos.example/${id.replace(':', '-')}-sd.mp4`, w: 1920, h: 1080, dur: 12, thumb: `https://images.example/${id.replace(':', '-')}.jpg`, credit: 'Check Maker', page: `https://example.org/${id}`, q });
    const clipIdOf = (x) => Buffer.from(String(x.img?.data || ''), 'base64').toString('utf8');
    const stockIo = () => {
      const s = { asked: [], searched: [], marks: [], sheets: 0 };
      s.used = new Map([['pexels:900', 'some-other-video']]);
      s.io = {
        queries: async (items) => {
          s.asked.push(...items.map((x) => x.id));
          return new Map(items.map((x) => [x.id, { q: x.id === 'L3' ? ['nothing here'] : [`q ${x.id}`, `mood ${x.id}`], gist: `meaning of ${x.id}` }]));
        },
        search: async (q) => {
          s.searched.push(q);
          if (q === 'nothing here') return [];
          const n = q.replace(/\D/g, '');
          return q.startsWith('q ') ? [clipOf('pexels:900', q), clipOf(`pexels:${n}1`, q), clipOf(`pixabay:${n}2`, q)] : [clipOf(`pexels:${n}5`, q)];
        },
        usedBy: async (id) => s.used.get(id) || null,
        mark: async (id, vid) => s.marks.push([id, vid]),
      };
      return s;
    };
    const sheet = async (c) => ({ mime: 'image/jpeg', data: Buffer.from(c.id || c.url).toString('base64'), dur: c.dur || 6, w: 1280, h: 720 });
    const seen15 = [];
    const judge15 = async (items) => ({
      verdicts: items.map((x, n) => {
        if (!x.clip) return { n, ok: true, why: '', people: false };
        const id = clipIdOf(x);
        seen15.push({ id, holy: x.holy, gist: x.gist, clip: x.clip });
        if (id === 'pexels:21') return { n, ok: false, why: 'holy', people: true }; // muqaddas line par insaan
        if (/:5\d$/.test(id)) return { n, ok: false, why: 'fit', people: false }; // L5: koi clip line se mel nahi khati
        return { n, ok: true, why: '', people: false };
      }),
    });
    const v15 = video('clips', [
      line(1, { scene: 'A wide desert under a pale dawn sky' }),
      line(2, { scene: 'A quiet hill near Makkah at night', holy: true }),
      line(3, { scene: 'An old caravan road across the dunes' }),
      line(4, { scene: 'Palm trees moving in a strong wind' }),
      line(5, { scene: 'A dry well in an empty courtyard' }),
      line(6, { type: 'ayah' }, { quran: { ref: '3:134', surah_no: 3, ayah_from: 134, surah_name: 'Aal-i-Imran' } }),
    ], (l) => (l.id === 'L4' ? 11 : 4));
    const s15 = stockIo();
    const c15 = counter();
    const { res: r15, logs: l15 } = await quiet(() => V.pickVisuals(v15, null, { channel: {} }, { draw: c15.draw, vision: judge15, stock: s15.io, sheet }));
    const b15 = Object.fromEntries(r15.lines.map((l) => [l.id, l]));
    const ids15 = (l) => l.shots.map((s) => s.clip_id || s.kind).join('+');
    if (s15.asked.join() !== 'L1,L2,L3,L4,L5') fail(`clip ki talash ke lafz ghalat lines ke liye maange: ${s15.asked.join()}`);
    const sh1 = b15.L1.shots[0];
    if (b15.L1.picked !== 'clip' || b15.L1.kind !== 'video' || sh1.kind !== 'video' || sh1.source !== 'Pexels' || sh1.credit !== 'Pexels / Check Maker' || sh1.clip_id !== 'pexels:11' || sh1.dur !== 12 || b15.L1.poster !== 'https://images.example/pexels-11.jpg' || b15.L1.q.join('|') !== 'q L1|mood L1' || b15.L1.gist !== 'meaning of L1') fail(`asli clip ka shot ghalat: ${JSON.stringify(b15.L1)}`);
    if (r15.lines.some((l) => l.shots.some((s) => s.clip_id === 'pexels:900'))) fail('doosri video mein lagi clip dobara lagi');
    if (ids15(b15.L2) !== 'pixabay:22' || !seen15.some((x) => x.id === 'pexels:21' && x.holy === true)) fail(`muqaddas line par insaan wali clip rad ho kar agli nahi aayi: ${ids15(b15.L2)}`);
    if (b15.L3.picked !== 'ai' || b15.L3.kind !== 'image') fail(`clip na mile to AI tasveer nahi: ${b15.L3.picked}`);
    if (ids15(b15.L4) !== 'pexels:41+pixabay:42') fail(`lambi line ki do alag clips nahi: ${ids15(b15.L4)}`);
    const l5 = seen15.filter((x) => /:5\d$/.test(x.id));
    if (b15.L5.picked !== 'ai' || l5.length !== 3 || l5.some((x) => x.gist !== 'meaning of L5' || x.clip !== 'stock')) fail(`teen clips rad hone par AI tasveer nahi / aankh ko maani nahi gaya: ${b15.L5.picked}, ${l5.map((x) => x.id).join(' ')}`);
    if (b15.L6.picked !== 'ayah' || s15.searched.some((q) => /L6/.test(q))) fail('ayat ki line par clip dhoondi gayi');
    const picked15 = r15.lines.flatMap((l) => l.shots.filter((s) => s.clip_id).map((s) => s.clip_id));
    if (new Set(picked15).size !== picked15.length || s15.marks.map((m) => m[0]).sort().join() !== [...picked15].sort().join() || s15.marks.some((m) => m[1] !== v15.id) || r15.counts.clips !== picked15.length) fail(`clips ki yaad ghalat: ${JSON.stringify(s15.marks)}`);
    if (r15.sources.join() !== 'Pexels,Pixabay' || !ST.creditsBlock({ video: { visuals: r15 } }).includes('Footage: Pexels, Pixabay')) fail(`clips ka credit nahi: ${r15.sources}`);
    if (!l15.some((x) => /visuals L1 \[scene\] asli clip \(Pexels, "q L1"\)/.test(x)) || !l15.some((x) => /visuals: clips — asli 4 \(nayi 4\), AI 0/.test(x))) fail(`clips ki log line nahi: ${l15.filter((x) => /clip/.test(x)).join(' | ')}`);
    // thumbnails: AI manzar (clips ke poster nahi); sirf clips hon to un ke poster
    const tc = T.sceneCandidates({ script: v15.script, visuals: r15 });
    if (tc.length !== 2 || tc.some((x) => !/\/scenes\/L[35]-/.test(x.url))) fail(`thumbnail ke manzar ghalat: ${tc.map((x) => x.url).join(' ')}`);
    const onlyClips = { visuals: { lines: [b15.L1, b15.L2] } };
    if (T.sceneCandidates(onlyClips).map((x) => x.url).join() !== 'https://images.example/pexels-11.jpg,https://images.example/pixabay-22.jpg') fail('sirf clips wali video ki thumbnail ke liye poster nahi');
    // doosri dafa: sab pichhli (koi talash nahi); Replace (L1): nayi clip, purani nahi, lafz dobara nahi maange
    s15.asked.length = 0;
    s15.searched.length = 0;
    const { res: r15b } = await quiet(() => V.pickVisuals({ ...v15, visuals: r15 }, null, { channel: {} }, { draw: c15.draw, vision: judge15, stock: s15.io, sheet }));
    if (s15.asked.length || s15.searched.length || r15b.lines.map(ids15).join() !== r15.lines.map(ids15).join()) fail(`doosri dafa clips dobara dhoondi gayin: ${s15.searched.join()}`);
    const { res: r15c } = await quiet(() => V.pickVisuals({ ...v15, visuals: shoot(r15, 'L1') }, null, { channel: {} }, { draw: c15.draw, vision: judge15, stock: s15.io, sheet }));
    const n15 = r15c.lines[0];
    if (s15.asked.length || n15.picked !== 'clip' || n15.shots[0].clip_id === 'pexels:11' || picked15.includes(n15.shots[0].clip_id)) fail(`Replace ke baad clip ghalat: ${ids15(n15)} (lafz maange: ${s15.asked.join()})`);
    // kuch bhi na mile (talash ke lafz hi nahi aaye): sirf tasveerein, video nahi rukti
    const { res: r15d } = await quiet(() => V.pickVisuals(video('clips-none', [line(1, { scene: 'A wide desert' })]), null, { channel: {} }, { draw: counter().draw, vision: okAll, sheet, stock: { ...stockIo().io, queries: async () => { throw new Error('AI masroof'); } } }));
    if (r15d.lines[0].picked !== 'ai' || r15d.missing) fail('talash ke lafz na aaye to tasveer nahi lagi');
    done.push('asli clips');

    // ---- 16: AI clips (fal nakli): hadd, pehle hook, aankh, yaad, rad / ruk jaye to tasveer ----
    const animIo = (o = {}) => {
      const a = { calls: [], spent: 0, n: 0 };
      a.io = {
        cap: o.cap ?? 2, month_usd: o.month ?? 5, model: 'hailuo', price: async () => 0.27,
        clip: async ({ buf, prompt }) => {
          a.calls.push({ prompt, bytes: buf.length });
          if (o.fail) throw Object.assign(new Error('fal.ai 403: account locked'), { status: 403, stop: true });
          return { buf: Buffer.from(`mp4${'x'.repeat(4000)}`), model: 'fal-ai/minimax/hailuo-02/standard/image-to-video', name: 'Hailuo-02', secs: 6 };
        },
        reserve: async (usd, cap) => {
          if (a.spent + usd > cap + 1e-9) return false;
          a.spent += usd;
          a.n++;
          return true;
        },
        refund: async (usd) => {
          a.spent -= usd;
        },
      };
      return a;
    };
    const hookLine = { ...line(1, { scene: 'A lone lantern glowing on a desert night' }), section: 'hook' };
    const v16 = video('anim', [hookLine, ...[2, 3, 4, 5, 6, 7].map((n) => line(n, { scene: `An open valley number ${n} at sunset`, holy: n === 5 }))]);
    const a16 = animIo();
    const aiSeen = [];
    const judge16 = async (items) => ({ verdicts: items.map((x, n) => (x.clip === 'ai' && aiSeen.push(x) ? { n, ok: true, why: '', people: false } : { n, ok: true, why: '', people: false })) });
    const { res: r16, logs: l16 } = await quiet(() => V.pickVisuals(v16, null, { channel: {} }, { draw: counter().draw, vision: judge16, sheet, anim: a16.io }));
    const anim16 = r16.lines.filter((l) => l.shots.some((s) => s.kind === 'video' && s.ai)).map((l) => l.id);
    if (anim16.join() !== 'L1,L5' || a16.calls.length !== 2 || Math.abs(a16.spent - 0.54) > 1e-9) fail(`AI clips: hook + beech wali line nahi (${anim16.join()}), ${a16.calls.length} clips, $${a16.spent}`);
    const s16 = r16.lines[0].shots[0];
    if (s16.credit !== 'AI clip' || s16.source !== 'fal.ai (Hailuo-02)' || !/\/scenes\/L1-1\.jpg/.test(s16.from) || !/\/scenes\/L1-2\.mp4/.test(s16.url) || s16.dur !== 6 || r16.lines[0].kind !== 'video' || r16.lines[0].poster !== s16.from || !r16.lines[0].anim) fail(`AI clip ka shot ghalat: ${JSON.stringify(s16)}`);
    if (aiSeen.length !== 2 || !aiSeen.some((x) => x.holy === true) || !a16.calls.some((c) => /No people at all appear/.test(c.prompt)) || a16.calls.some((c) => !c.bytes)) fail('AI clip aankh se nahi guzri / muqaddas line ka prompt be-insaan nahi');
    if (!ST.creditsBlock({ video: { script: v16.script, visuals: r16 } }).includes('tasveerein aur clips AI se bane khayali manzar')) fail('AI clips ka jumla description mein nahi');
    if (T.sceneCandidates({ script: v16.script, visuals: r16 }).filter((x) => /\.mp4/.test(x.url)).length || !T.sceneCandidates({ script: v16.script, visuals: r16 }).some((x) => x.url === s16.from)) fail('thumbnail ne AI clip ki apni tasveer nahi li');
    if (!l16.some((x) => /visuals: clips — asli 0 \(nayi 0\), AI 2 \(nayi 2 ≈ \$0\.54, yaad se 0\)/.test(x)) || !l16.some((x) => /visuals L1 \[scene\] AI tasveer → AI clip/.test(x))) fail(`AI clips ki log line nahi: ${l16.filter((x) => /clip/.test(x)).join(' | ')}`);
    // doosri dafa: rakhi hui clips hadd mein ginti hain — koi nayi clip / kharch nahi
    const a16b = animIo();
    const { res: r16b } = await quiet(() => V.pickVisuals({ ...v16, visuals: r16 }, null, { channel: {} }, { draw: counter().draw, vision: judge16, sheet, anim: a16b.io }));
    if (a16b.calls.length || a16b.n || r16b.lines.filter((l) => l.anim).length !== 2) fail(`doosri dafa AI clips dobara bani: ${a16b.calls.length}`);
    // yaad: wahi tasveer, nayi video record → db se clip (paisa nahi)
    const a16c = animIo();
    const { res: r16c } = await quiet(() => V.pickVisuals({ ...v16, visuals: null }, null, { channel: {} }, { draw: counter().draw, vision: judge16, sheet, anim: a16c.io }));
    if (a16c.calls.length || r16c.counts.ai_clips_reused !== 2 || r16c.lines[0].shots[0].url !== s16.url) fail(`yaad wali AI clip dobara bani: ${a16c.calls.length} calls`);
    // mahana hadd: $0.30 mein sirf ek
    const a16d = animIo({ month: 0.3 });
    const { res: r16d, logs: l16d } = await quiet(() => V.pickVisuals(video('anim-cap', v16.script.lines), null, { channel: {} }, { draw: counter().draw, vision: okAll, sheet, anim: a16d.io }));
    if (a16d.calls.length !== 1 || r16d.lines.filter((l) => l.anim).length !== 1 || !l16d.some((x) => /AI clips ruk gayin — is mahine ki hadd \$0\.3 poori/.test(x))) fail(`mahana hadd par AI clips nahi rukin: ${a16d.calls.length}`);
    // aankh ne rad ki: tasveer hi; key / balance ki ghalti: baqi koi nahi, tasveerein, video bani
    const reject16 = async (items) => ({ verdicts: items.map((x, n) => (x.clip === 'ai' ? { n, ok: false, why: 'body', people: false } : { n, ok: true, why: '', people: false })) });
    const { res: r16e } = await quiet(() => V.pickVisuals(video('anim-rad', v16.script.lines), null, { channel: {} }, { draw: counter().draw, vision: reject16, sheet, anim: animIo().io }));
    if (r16e.lines.some((l) => l.anim || l.shots.some((s) => s.kind === 'video')) || r16e.missing) fail('rad AI clip video mein lagi');
    const a16f = animIo({ fail: true, cap: 4 });
    const { res: r16f, logs: l16f } = await quiet(() => V.pickVisuals(video('anim-stop', v16.script.lines), null, { channel: {} }, { draw: counter().draw, vision: okAll, sheet, anim: a16f.io }));
    if (a16f.calls.length > 2 || r16f.lines.some((l) => l.anim) || r16f.missing || !l16f.some((x) => /AI clips ruk gayin — fal\.ai 403/.test(x))) fail(`fal ki ghalti par AI clips nahi rukin: ${a16f.calls.length} calls`);
    done.push('AI clips');

    // ---- 17: clips ke chhote qaide (aankh ka sawal, talash ke lafz, hadd, render ki raftaar) ----
    const vp = Sc.visionPrompt([{ clip: 'stock', ai: false, holy: true, old: true, era: '7th century Arabia', gist: 'patience in hardship', place: '' }, { clip: 'stock', ai: false, holy: false, old: true, place: 'Masjid al-Haram', gist: 'the sacred mosque' }, { clip: 'ai', ai: true, holy: false, old: true, scene: 'A lantern in the desert' }]);
    const rows = vp.split('\n').slice(-3);
    if (!/^0 — STOCK CLIP .*· HOLY LINE · OLD ERA \(7th century Arabia\)\. Line is about: patience in hardship$/.test(rows[0]) || /OLD ERA/.test(rows[1]) || !/should show "Masjid al-Haram"/.test(rows[1]) || !/^2 — AI CLIP .*Wanted: A lantern in the desert/.test(rows[2]) || !/- fit: \(only for STOCK CLIP\)/.test(vp) || !/- holy: \(only for HOLY LINE\)/.test(vp)) fail(`clip ka aankh wala sawal ghalat: ${rows.join(' | ')}`);
    if (Sc.readVerdicts({ verdicts: [{ n: 0, ok: false, why: 'fit' }] }, 1)[0].why !== 'fit') fail('aankh ka "fit" jawab nahi parha');
    const rq = Clips.readQueries({ lines: [{ id: 'L1', q: ['Desert Dunes at Sunset Golden Light', 'women walking', 'desert dunes at sunset'], gist: 'x' }, { id: 'L2', q: ['man praying silhouette', 'starry night sky'], gist: 'y' }, { id: 'L9', q: ['x y z'] }] }, [{ id: 'L1', holy: false }, { id: 'L2', holy: true }]);
    if (JSON.stringify([...rq]) !== JSON.stringify([['L1', { q: ['desert dunes at sunset'], gist: 'x' }], ['L2', { q: ['starry night sky'], gist: 'y' }]])) fail(`talash ke lafz saaf nahi hue: ${JSON.stringify([...rq])}`);
    if (!/HOLY LINE: no people at all/.test(Clips.queryPrompt([{ id: 'L1', roman: 'Sabr', scene: 'x', holy: true }]))) fail('talash ke sawal mein muqaddas line ka qaida nahi');
    const as0 = Clips.aiSettings({}, false);
    const as1 = Clips.aiSettings({ clips: { ai_month_usd: 9999, ai_per_short: 99, ai_model: 'nope' } }, true);
    if (as0.month_usd !== 0 || as0.cap !== 8 || as0.model !== 'hailuo' || as1.month_usd !== 500 || as1.cap !== 12 || as1.model !== 'hailuo') fail(`AI clips ki hadd ghalat: ${JSON.stringify([as0, as1])}`);
    if (!/No people at all appear/.test(Clips.motionPrompt('x', true)) || !/seen from behind; no faces/.test(Clips.motionPrompt('x', false))) fail('AI clip ka harkat wala prompt ghalat');
    const R = require('../worker/lib/render');
    if (R.clipSlow({ kind: 'video', dur: 5 }, 7) !== 1.4 || R.clipSlow({ kind: 'video', dur: 5 }, 12) !== 1.6 || R.clipSlow({ kind: 'video', dur: 10 }, 7) !== 1 || R.clipSlow({ kind: 'image', dur: 5 }, 9) !== 1 || R.shotSrc({ kind: 'video', url: 'u', dur: 6 }, 'a.mp4').dur !== 6 || 'dur' in R.shotSrc({ kind: 'image', url: 'u', dur: 6 }, 'a.jpg')) fail('chhoti clip ki raftaar (render) ghalat');
    done.push('clips ke qaide');

    // ---- 14: Wikimedia ki ghari ----
    const turns = async (n, t0) => {
      const at = [];
      for (let i = 0; i < n; i++) {
        await stock.wikimediaTurn();
        at.push(now - t0);
      }
      return at;
    };
    const fresh = () => {
      clock.sent.length = 0;
      clock.hold = 0;
      now += 10 * 60e3;
      return now;
    };
    const same = (got, want, what) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${what}: ${JSON.stringify(got)} (chahiye ${JSON.stringify(want)})`);
    };
    const uaWas = process.env.WIKIMEDIA_UA;
    try {
      delete process.env.WIKIMEDIA_UA;
      let t0 = fresh();
      same(await turns(12, t0), [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 60000, 61000, 62000], 'ghari, pehchan ke baghair');
      if (stock.wikimediaUA() !== 'WildIQ/1.0 (https://www.youtube.com/@WildIQ; free stock clips and photos)' || stock.wikimediaKnown()) fail(`WIKIMEDIA_UA ke baghair aam User-Agent nahi: ${stock.wikimediaUA()}`);
      process.env.WIKIMEDIA_UA = 'SomeBot/1.0';
      t0 = fresh();
      if (stock.wikimediaUA() !== 'SomeBot/1.0' || stock.wikimediaKnown()) fail('contact ke baghair User-Agent "pehchan" maan liya gaya');
      same(await turns(3, t0), [0, 1000, 2000], 'ghari, contact ke baghair User-Agent');
      const KNOWN = 'ExampleBot/1.0 (https://example.org/bot; bot@example.org)';
      process.env.WIKIMEDIA_UA = `${KNOWN}${String.fromCharCode(10)}ک`;
      t0 = fresh();
      if (stock.wikimediaUA() !== KNOWN || !stock.wikimediaKnown()) fail(`contact wala User-Agent nahi pehchana / saaf nahi hua: ${JSON.stringify(stock.wikimediaUA())}`);
      same(await turns(5, t0), [0, 400, 800, 1200, 1600], 'ghari, contact wale User-Agent ke saath');
      delete process.env.WIKIMEDIA_UA;
      t0 = fresh();
      stock.wikimediaHold(30e3);
      same(await turns(1, t0), [30000], 'ghari, Retry-After 30s');
      t0 = fresh();
      stock.wikimediaHold(3600e3);
      same(await turns(1, t0), [60000], 'ghari, bohat lamba Retry-After');
      fresh();
      stock.wikimediaHold(3600e3);
      now += 10 * 60e3;
      same(await turns(1, now), [0], 'ghari, waqfa guzar chuka');
      t0 = fresh();
      await turns(9, t0);
      now -= 3600e3;
      same(await turns(2, now), [0, 1000], 'ghari, waqt peeche chala gaya');
      fresh();
      stock.wikimediaHold(30e3);
      now -= 3600e3;
      same(await turns(1, now), [60000], 'ghari, waqt peeche chala gaya aur waqfa baqi tha');
    } finally {
      if (uaWas === undefined) delete process.env.WIKIMEDIA_UA;
      else process.env.WIKIMEDIA_UA = uaWas;
    }
    done.push('Wikimedia ki ghari');
  } finally {
    global.fetch = keep.fetch;
    for (const k of CF_KEYS) keep.env[k] === undefined ? delete process.env[k] : (process.env[k] = keep.env[k]);
    Object.assign(clock, { now: keep.clock.now, sleep: keep.clock.sleep, hold: keep.clock.hold });
    clock.sent.splice(0, clock.sent.length, ...keep.sent);
    AI.off.cf = keep.off;
    AI.dayReset();
    await (keep.ledger == null ? db.del(AI.dayKey()) : db.set(AI.dayKey(), keep.ledger)).catch(() => {});
    for (const p of mecca) await db.del(`placeok:${hash(p.imageinfo[0].thumburl)}`).catch(() => {});
    await cleanup();
  }
  console.log(`scenes: ${done.length} qaide — ${done.join(', ')}`);
}

module.exports = { scenes };
