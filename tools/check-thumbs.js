'use strict';
/**
 * tools/check.js ka hissa (2026-12-18): nayi thumbnails (worker/lib/thumb.js + makeThumbs, package C).
 *   newLook()  har thumbnail par wahi sabz-sunehri frame + logo + channel ka naam (settings se); koi chehra / asli insaan ki
 *              tasveer / laal daira / teer / list ki patti ka rasta baqi nahi; manzar na ho to saada geometric pas-e-manzar;
 *              teen shaklein alag; manzar chunna seedha aur har dafa wahi; lafz YouTube ke kone aur logo se door;
 *              makeThumbs poora (nakli makeThumb / storage / download) — naam settings.channel.name se, manzar video ke apne.
 * Koi network nahi, sharp nahi (hisaab wale hisse), ffmpeg nahi.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const fail = (m) => {
  throw new Error(`thumbnails (naya roop): ${m}`);
};
const rootFile = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

/** visuals ki ek line: AI manzar (Contract 2) */
const aiShot = (line, n) => ({ kind: 'image', ai: true, source: 'Cloudflare FLUX', credit: 'AI image', url: `/files/videos/v1/scenes/${line}-${n}.jpg` });
const vline = (id, shots) => ({ id, url: shots[0]?.url || '', shots });
function sampleVideo() {
  return {
    id: 'v1',
    script: { lines: [{ id: 'L1', section: 'hook' }, ...[2, 3, 4, 5, 6, 7].map((n) => ({ id: `L${n}`, section: 'body1' }))] },
    visuals: {
      lines: [
        vline('L1', [aiShot('L1', 1)]),
        vline('L2', [{ kind: 'ayah', url: 'ayah:12:4' }]),
        vline('L3', [aiShot('L3', 1), aiShot('L3', 2)]),
        vline('L4', [{ kind: 'image', url: 'https://upload.wikimedia.org/x/Kaaba.jpg', source: 'Wikimedia Commons' }]), // asli tasveer: thumbnail par nahi
        vline('L5', [aiShot('L5', 1)]),
        vline('L6', [{ kind: 'card', url: 'card:Imam Bukhari' }]),
        vline('L7', [aiShot('L7', 1)]),
      ],
    },
  };
}

async function newLook() {
  const T = require('../worker/lib/thumb');
  const B = require('../worker/lib/brandfx');
  const NAME = 'Test Channel Name';
  const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
  const texts = ['RAAT KA RAAZ', 'A', 'EK DO TEEN CHAR', 'DUNIYA KA SAB SE BADA SABAQ AAJ'];

  // 1. frame teeno shaklon par (manzar ke saath bhi aur saade pas-e-manzar par bhi), logo, naam, lafz
  const svgs = [];
  for (const scene of [true, false]) {
    for (const variant of [0, 1, 2]) {
      const svg = T.thumbSvg({ variant, text: 'RAAT KA RAAZ', name: NAME, logoUri: LOGO, scene });
      svgs.push(svg);
      if (!svg.includes('class="lookframe"') || (svg.match(/class="lookframe"/g) || []).length !== 1) fail(`shakal ${variant} (manzar ${scene}): sabz-sunehri frame nahi / do dafa`);
      if (!svg.includes('stroke-width="6"')) fail('frame ke geometric kone nahi');
      if (!svg.includes(`<image `) || !svg.includes(LOGO)) fail(`shakal ${variant}: channel ka logo nahi`);
      if (!svg.includes('RAAT') || !svg.includes('RAAZ')) fail(`shakal ${variant}: title ka lafz nahi`);
      if (!svg.includes(NAME.toUpperCase())) fail(`shakal ${variant}: channel ka naam nahi`);
      if (svg.includes('fill="url(#bg)"') !== !scene) fail(`shakal ${variant}: saada pas-e-manzar ${scene ? 'nahi chahiye tha' : 'nahi bana'} (manzar na ho to sabz-sunehri geometric pas-e-manzar)`);
      if (!scene && !svg.includes('class="star8"')) fail('saade pas-e-manzar par 8 konon wala sitara nahi');
    }
  }
  if (T.thumbSvg({ text: 'X', name: NAME }).includes('<image ')) fail('logo ke baghair bhi logo ki tasveer lagi');

  // 2. purani shakl ka koi rasta nahi: chehra / asli insaan ki tasveer / laal daira, teer / list ki patti
  const src = rootFile('worker', 'lib', 'thumb.js');
  const old = ['circlePhoto', 'circleCaption', 'ringSvg', 'listThumb', 'listGeometry', 'listSizes', 'stripLayer', 'badgeSvg', 'E50914', 'photos', 'circleAi', 'bgFile', 'countBlock'];
  const left = old.filter((w) => src.includes(w));
  if (left.length) fail(`thumb.js mein purani shakl ke nishan baqi: ${left.join(', ')}`);
  if (svgs.some((s) => /E50914|<polygon|<circle[^>]*fill="#fff"/i.test(s))) fail('thumbnail SVG mein laal / teer / safed daira');
  const seoSrc = rootFile('worker', 'steps', 'seo.js');
  const oldSeo = ['circleChooser', 'photoCandidates', 'thumbPhotos', 'thumbPlan', 'listPictures', 'aiBackgrounds', 'aiPanels', 'circleLabel', 'drawImage'];
  const leftSeo = oldSeo.filter((w) => seoSrc.includes(w));
  if (leftSeo.length) fail(`seo.js mein purani thumbnail ka rasta baqi: ${leftSeo.join(', ')}`);
  // naya AI sawal nahi: thumb.js / makeThumbs aiimage ko nahi chhuti
  const mk = seoSrc.slice(seoSrc.indexOf('async function makeThumbs'), seoSrc.indexOf('function scriptAnswer'));
  if (/aiimage|AI\.(newRun|drawImage|canDraw)/.test(src) || /aiimage|AI\./.test(mk) || !mk) fail('thumbnail ne aiimage ko chhua (naya AI sawal nahi hona chahiye)');

  // 3. channel ka naam sirf settings se: do alag naam do alag SVG, aur file mein koi likha hua naam nahi
  const a = T.thumbSvg({ text: 'X', name: 'Pehla Channel' });
  const b = T.thumbSvg({ text: 'X', name: 'Doosra Channel' });
  if (!a.includes('PEHLA CHANNEL') || a.includes('DOOSRA') || !b.includes('DOOSRA CHANNEL')) fail('naam settings ke hisaab se nahi badla');
  if (/sad[\s-]*e[\s-]*alvi|sadaa/i.test(src) || /sad[\s-]*e[\s-]*alvi/i.test(mk)) fail('thumbnail ke code mein channel ka naam likha hua hai');

  // 4. teen shaklein alag: lafz ki jagah, aur poora SVG
  const places = [0, 1, 2].map((v) => T.layout(v, 'RAAT KA RAAZ', NAME).place).join(' ');
  if (places !== 'bottom-left center top-left' || new Set([0, 1, 2].map((v) => T.thumbSvg({ variant: v, text: 'RAAT KA RAAZ', name: NAME, scene: true }))).size !== 3 || new Set([0, 1, 2].map((v) => T.thumbSvg({ variant: v, text: 'RAAT KA RAAZ', name: NAME, scene: false }))).size !== 3) fail(`teen shaklein alag nahi: ${places}`);

  // 5. lafz YouTube ke neeche-daayein kone aur logo se door, frame ke andar
  const probs = [];
  const logoBox = { x: T.W - 110 - 70, y: 110 - 70, w: 140, h: 140 };
  const hit = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  for (const v of [0, 1, 2]) {
    for (const t of texts) {
      const L = T.layout(v, t, NAME);
      if (!L.panel) {
        probs.push(`${v}/${t}: lafz nahi`);
        continue;
      }
      const stamp = { x: T.W - T.STAMP.w, y: T.H - T.STAMP.h, w: T.STAMP.w, h: T.STAMP.h };
      if (hit(L.panel, stamp)) probs.push(`${v}/${t}: YouTube ke kone mein`);
      if (hit(L.panel, logoBox)) probs.push(`${v}/${t}: logo par`);
      if (L.panel.x < 20 || L.panel.y < 20 || L.panel.x + L.panel.w > T.W - 20 || L.panel.y + L.panel.h > T.H - 20) probs.push(`${v}/${t}: frame se bahar`);
      if (L.lines.length > 3 || L.lines.some((l) => l.size < 40)) probs.push(`${v}/${t}: lafz bahut chhote / ${L.lines.length} lines`);
    }
    const n = T.layout(v, 'X', NAME).name;
    if (!n || hit({ x: n.x, y: n.y - 30, w: 400, h: 40 }, { x: T.W - T.STAMP.w, y: T.H - T.STAMP.h, w: T.STAMP.w, h: T.STAMP.h }) || hit({ x: n.x, y: n.y - 30, w: 400, h: 40 }, logoBox)) probs.push(`${v}: naam ki jagah ghalat`);
  }
  if (probs.length) fail(probs.join(' ; '));
  if (T.layout(0, '', NAME).panel !== null || T.thumbSvg({ text: '', name: NAME }).includes('class="tpanel"')) fail('lafz na ho to dabba nahi banna chahiye');

  // 6. Urdu / Arabic likhai code se (SVG ka text, Amiri, daayein se baayein), upper-case nahi
  const ar = T.thumbSvg({ text: '\u0628\u0650\u0633\u0652\u0645\u0650 \u0627\u0644\u0644\u0647', name: NAME, scene: true });
  if (!ar.includes('direction="rtl"') || !ar.includes('Amiri') || !ar.includes('\u0628\u0650\u0633\u0652\u0645\u0650')) fail('Arabic likhai code se nahi likhi gayi');

  // 7. manzar sirf video ke apne AI manzar (Contract 2: kind image + ai true), asli tasveer / ayah / card nahi
  const video = sampleVideo();
  const cands = T.sceneCandidates(video);
  const names = cands.map((c) => `${c.line}-${c.n + 1}${c.hook ? '*' : ''}`).join(' ');
  if (names !== 'L1-1* L3-1 L3-2 L5-1 L7-1') fail(`manzar ke umeedwar ghalat: ${names}`);
  if (T.sceneCandidates({}).length || T.sceneCandidates({ visuals: { lines: [{ id: 'L1', shots: [{ kind: 'image', ai: false, url: 'x.jpg' }] }] } }).length) fail('asli tasveer manzar ban gayi');

  // 8. manzar chunna: seedha aur har dafa wahi — pehla hook line ka, baqi barabar fasle par alag alag
  const pick = (c) => T.pickScenes(c).map((p) => `${p.line}-${p.n + 1}`).join(' ');
  const p1 = pick(cands);
  if (p1 !== 'L1-1 L3-2 L5-1' || pick(cands) !== p1 || pick([...cands]) !== p1) fail(`manzar chunna ghalat / badalta hai: ${p1}`);
  if (new Set(T.pickScenes(cands).map((p) => p.url)).size !== 3) fail('teeno thumbnails par alag manzar nahi');
  const noHook = cands.map((c) => ({ ...c, hook: false }));
  if (pick(noHook) !== 'L1-1 L3-2 L5-1' || pick(cands.slice(1)) !== 'L3-1 L5-1 L7-1') fail('hook ke baghair chunna ghalat');
  const fewer = [pick(cands.slice(0, 1)), pick(cands.slice(0, 2)), pick(cands.slice(0, 3)), pick([])].join(' | ');
  if (fewer !== 'L1-1 L1-1 L1-1 | L1-1 L3-1 L1-1 | L1-1 L3-1 L3-2 | ') fail(`kam manzar par chunna ghalat: ${fewer}`);
  // hook ka manzar na ho (hook par sirf ayah) to sab se pehla
  const hookless = T.sceneCandidates({ ...video, script: { lines: [{ id: 'L2', section: 'hook' }] } });
  if (hookless.some((c) => c.hook) || T.pickScenes(hookless)[0].line !== 'L1') fail('hook line ka manzar na ho to sab se pehla nahi chuna');

  // 9. makeThumbs poora: nakli makeThumb / storage / download. Naam settings.channel.name se, manzar video ke apne, manzar na ho to khaali
  const stock = require('../worker/lib/stock');
  const files = require('../worker/lib/files');
  const seoPath = require.resolve('../worker/steps/seo');
  const keep = { make: T.makeThumb, fetch: stock.fetchTo, put: files.putFile, down: files.downloadTo, seo: require.cache[seoPath] };
  const made = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-'));
  try {
    // (seo.js makeThumb ko load par pakadta hai: is liye ek hi nakli, jis ka kaam neeche badla jata hai)
    let how = async (o) => {
      made.push({ ...o, sceneUrl: o.scene ? fs.readFileSync(o.scene, 'utf8') : '' });
      fs.writeFileSync(o.out, 'jpg');
      return o.out;
    };
    T.makeThumb = (o) => how(o);
    stock.fetchTo = async (url, file) => fs.writeFileSync(file, url);
    files.putFile = async (key) => `/files/${key}`;
    files.downloadTo = async () => '';
    delete require.cache[seoPath];
    const Seo = require('../worker/steps/seo');
    const settings = { channel: { name: NAME } };
    const run = async (v) => {
      made.length = 0;
      return Seo.makeThumbs({ video: v, settings, texts: ['AAA', 'BBB', 'CCC'], titles: ['t'], scenes: [], info: null, keep: [] });
    };
    const r = await run(video);
    const got = made.map((m) => `${m.variant}:${m.name}:${m.text}:${m.sceneUrl.split('/').pop()}`).join(' | ');
    if (made.length !== 3 || got !== `0:${NAME}:AAA:L1-1.jpg | 1:${NAME}:BBB:L3-2.jpg | 2:${NAME}:CCC:L5-1.jpg`) fail(`makeThumbs ne ghalat banayi: ${got}`);
    if (r.thumbs.length !== 3 || r.kept || r.thumbs.some((t, i) => t.variant !== i || t.layout !== 'real' || (t.photos || []).length || !/thumb-\d\.jpg$/.test(t.url)) || r.thumbs[0].scene !== 'L1') fail(`thumbnail ke record ghalat: ${JSON.stringify(r.thumbs)}`);
    const none = await run({ id: 'v2', script: { lines: [] }, visuals: { lines: [{ id: 'L1', shots: [{ kind: 'image', ai: false, url: 'real.jpg' }] }] } });
    if (made.length !== 3 || made.some((m) => m.scene !== '' || m.name !== NAME) || none.thumbs.length !== 3 || none.thumbs.some((t) => t.ai || t.scene)) fail('manzar na ho to saada pas-e-manzar par teeno nahi baneen');
    // nakami: teeno na baneen to pichhle rahein; ek na bane to baqi do
    how = async () => {
      throw new Error('sharp nahi');
    };
    const log = console.log;
    console.log = () => {};
    let lost;
    let partial;
    try {
      const prev = [{ url: 'purana', text: 'P', variant: 0 }];
      lost = await Seo.makeThumbs({ video, settings, texts: ['A', 'B', 'C'], keep: prev });
      const nothing = await Seo.makeThumbs({ video, settings, texts: ['A', 'B', 'C'] });
      let k = 0;
      how = async (o) => {
        if (k++ === 1) throw new Error('ek nahi bani');
        fs.writeFileSync(o.out, 'jpg');
      };
      partial = await Seo.makeThumbs({ video, settings, texts: ['A', 'B', 'C'], keep: prev });
      if (nothing.thumbs.length || nothing.kept) fail('nakami par bhi record bane');
    } finally {
      console.log = log;
    }
    if (!lost.kept || lost.thumbs[0].url !== 'purana' || partial.kept || partial.thumbs.length !== 2) fail('thumbnails ki nakami par pichhle rakhne / baqi do banne ka tareeqa ghalat');
  } finally {
    T.makeThumb = keep.make;
    stock.fetchTo = keep.fetch;
    files.putFile = keep.put;
    files.downloadTo = keep.down;
    delete require.cache[seoPath];
    if (keep.seo) require.cache[seoPath] = keep.seo;
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('thumbnails (naya roop): teeno shaklon par wahi sabz-sunehri frame + logo + settings wala naam, saada geometric pas-e-manzar, koi chehra / insaan / laal daira nahi, manzar video ke apne (hook pehle), lafz YouTube ke kone aur logo se door');
}

/**
 * HERO roop (2026-12-23, malik: "abhi bhi thumbnail aisy ni hy jisko dekh kr log majboor ho jye click krny pr"): har
 * thumbnail EK janwar — bara chehra ek taraf, do tukron ke lafz (peela + laal patti), teer. Yahan hisaab aur AI ke
 * jawab ki parakh (sharp / ffmpeg ke baghair); asli tasveer GitHub par "thumbsdry" se dekhi jati hai.
 */
async function heroLook() {
  const T = require('../worker/lib/thumb');
  const bad = (m) => {
    throw new Error(`thumbnails (HERO): ${m}`);
  };
  // 1. crop: sar oonchai ka ~60%, janwar jidhar dekhta hai us ki ulti taraf, aaina 30% se zyada nahi
  const c = T.heroCrop(1920, 1080, { head: [1100, 300, 1500, 760], body: [700, 250, 1800, 1080], faces: 'left' });
  if (c.side !== 'right' || Math.abs((c.head.ry * 2) / T.H - T.HERO.share) > 0.02 || Math.abs(c.head.cx / T.W - T.HERO.cx) > 0.02 || !c.body) bad(`crop ghalat: ${JSON.stringify(c)}`);
  if (c.padL > c.width * T.HERO.maxPad + 1 || c.padR > c.width * T.HERO.maxPad + 1) bad('aaina had se zyada');
  const l = T.heroCrop(1920, 1080, { head: [200, 300, 600, 760], faces: 'right' });
  if (l.side !== 'left' || Math.abs(l.head.cx / T.W - (1 - T.HERO.cx)) > 0.02 || l.body) bad(`daayein dekhta janwar baayein nahi: ${l.side}`);
  if (T.heroCrop(1920, 1080, { head: [200, 300, 600, 760], faces: 'camera' }).side !== 'left' || T.heroCrop(1920, 1080, { head: [1300, 300, 1700, 760] }).side !== 'right') bad('camera ki taraf dekhta janwar apni jagah nahi raha');
  // sar frame ke daayein kinare par aur janwar daayein dekhta hai (dry run 51432580082): aaine mein doosra sar nahi banta,
  // lafz baayein chale jate hain (sar ke neeche nahi rehte). Lete hue frame ka mendak aur khari clip ka jaguar.
  for (const [fw, fh, head] of [[1920, 1080, [1382, 32, 1843, 475]], [1080, 1920, [853, 845, 1037, 1190]]]) {
    const e = T.heroCrop(fw, fh, { head, faces: 'right' });
    if (e.side !== 'right' || e.head.cx / T.W <= 0.5 || e.padR > fw - head[2] + 1 || e.padL > e.width * T.HERO.maxPad + 1) bad(`kinare ke sar ka crop ghalat (${fw}x${fh}): ${JSON.stringify(e)}`);
  }
  const none = T.heroCrop(1920, 1080, {});
  if (none.side !== 'center' || none.head !== null) bad('dabbe ke baghair bhi sar mila');
  if (T.heroCrop(1920, 1080, { head: [900, 500, 960, 560] }).height < 1080 * 0.42 - 1) bad('chhote sar par had se zyada zoom');
  if (T.heroCrop(1920, 1080, { head: [5, 5, 'x', 9] }).head) bad('kharab dabba maan liya');
  const f = T.heroFocus(c);
  if (!(f.rx > c.head.rx && f.ry > c.head.ry) || T.heroFocus(none) !== null) bad('focus ka daira sar se chhota / dabbe ke baghair');

  // 2. lafz ke do tukre
  const two = T.heroLines('HIDDEN ANIMAL POWERS');
  if (two.length !== 2 || two.join(' ') !== 'HIDDEN ANIMAL POWERS') bad(`lafz ghalat bate: ${two}`);
  if (T.heroLines('x', ['8 km', ' you can hear it ']).join('|') !== '8 KM|YOU CAN HEAR IT') bad('diye hue tukre nahi rakhe');

  // 3. jagah: lafz canvas ke andar, janwar ki taraf nahi, daayein hon to video ki lambai wale kone se upar
  for (const side of ['right', 'left']) {
    for (const ws of [['600 VOLTS', 'IN ONE SHOCK'], ['8 KM', 'YOU CAN HEAR IT'], ['BONE CRUSHER', 'STRONGEST BITE EVER'], ['DEADLY']]) {
      const L = T.heroLayout(ws, side);
      const b = L.box;
      if (b.x0 < 20 || b.x1 > T.W - 20 || b.y0 < 30 || b.y1 > T.H - 30) bad(`lafz canvas se bahar (${side}, ${ws}): ${JSON.stringify(b)}`);
      if (side === 'right' ? b.x1 > T.W * 0.56 : b.x0 < T.W * 0.44) bad(`lafz janwar par charh gaye (${side}, ${ws}): ${JSON.stringify(b)}`);
      if (side === 'left' && b.y1 > T.H - T.STAMP.h) bad('daayein lafz video ki lambai wale kone par');
      if (ws[1] && !(L.b.size < L.a.size && L.b.tag.w > 0)) bad('doosra tukra pehle se chhota / patti par nahi');
    }
  }

  // 4. SVG: peela bara lafz, laal patti, teer, jhukao; koi tasveer / frame nahi; lafz XML mein mehfooz
  const svg = T.heroSvg({ lines: ['600 VOLTS', 'IN ONE SHOCK'], side: 'right', head: c.head });
  for (const need of ['class="htext"', 'class="htag"', 'class="harrow"', T.HERO.yellow, T.HERO.red, `rotate(${T.HERO.tilt} `, '600 VOLTS', 'IN ONE SHOCK']) if (!svg.includes(need)) bad(`SVG mein nahi: ${need}`);
  if (/<image |tframe|tname/.test(svg)) bad('HERO SVG mein tasveer / frame / naam');
  if (!T.heroSvg({ lines: ['A&B', '<X>'], side: 'left', head: l.head }).includes('A&amp;B')) bad('lafz XML mein mehfooz nahi');
  if (T.heroSvg({ lines: ['DEADLY'], side: 'right', head: null }).includes('class="harrow"')) bad('sar ke baghair teer');
  // lafz aur sar ke beech jagah na ho to teer nahi (chhota teer mur kar lafz ki taraf uth jata tha)
  if (T.heroSvg({ lines: ['NEED DIET', 'FOR POISON'], side: 'left', head: { cx: 596, cy: 250, rx: 225, ry: 216 } }).includes('class="harrow"')) bad('tang jagah mein bhi teer bana');

  // 5. AI ke lafz: ids sirf script ki, ids na hon to naam se, mana lafz / lambe / be-line jawab nahi
  const lines = [{ id: 'L1', text: 'The jaguar bites through turtle shells. It swims in rivers.' }, { id: 'L2', text: 'An electric eel makes 600 volts in one shock.' }];
  const w = T.readHeroWords({ thumbs: [
    { animal: 'Electric Eel', lines: ['L2', 'L9'], a: '600 volts', b: 'in one shock' },
    { animal: 'jaguar', lines: [], a: 'bites', b: 'through shells?' },
    { animal: 'frog', lines: ['L1'], a: 'SHOCKING', b: 'poison' },
    { animal: 'sloth', lines: ['L1'], a: 'THE VERY SLOWEST ANIMAL', b: 'x' },
    { animal: 'ghost', lines: ['L77'], a: 'BOO', b: '' },
    { animal: 'eel', lines: ['L2'], a: '600 VOLTS', b: 'IN ONE SHOCK' },
    { animal: 'jaguar', lines: ['L1'], a: 'SWIMS', b: 'IN RIVERS' },
    { animal: 'eel', lines: ['L2'], a: 'MAKES VOLTS', b: 'INSHOCK' },
    { animal: 'eel', lines: ['L2'], a: 'LIVING', b: 'POWER PLANT' },
    { animal: 'jaguar', lines: ['L1'], a: 'CRUSHES', b: 'INSHELLS' },
  ] }, lines);
  if (w.length !== 2 || JSON.stringify(w[0]) !== JSON.stringify({ animal: 'electric eel', lines: ['L2'], a: '600 VOLTS', b: 'IN ONE SHOCK', fact: '' }) || w[1].lines.join() !== 'L1' || w[1].b !== 'THROUGH SHELLS') bad(`AI ke lafz ghalat parhe: ${JSON.stringify(w)}`);
  if (T.readHeroWords(null, lines).length || T.readHeroWords({ thumbs: 'x' }, lines).length) bad('kharab jawab par bhi lafz');
  const wp = T.heroWordsPrompt(lines, 'Amazon Animals');
  if (!wp.includes('L2: An electric eel makes 600 volts in one shock.') || !wp.includes('SHOCKING') || !wp.includes(`at most ${T.HERO_MAX.a} characters`) || !wp.includes('"Amazon Animals"') || !/Never invent/.test(wp)) bad('lafz ke sawal mein narration / mana lafz / had / sach ka usool nahi');

  // 5b. lafz ke teen qadam: kg ka punch rad, har haqeeqat ke jumle, editor ke number, sab se zyada hook wala jumla lagta hai
  const rule = T.heroWordRules(lines);
  if (!/kg/.test(rule('600 KG', 'IN ONE SHOCK')) || !/kg/.test(rule('ONE SHOCK', 'OF 600 KG')) || rule('600 VOLTS', 'IN ONE SHOCK')) bad('kg ki ginti nahi ruki / acha lafz ruk gaya');
  if (!/barha/.test(rule('DEADLIEST', 'SHOCK')) || !/barha/.test(rule('ONLY 600', 'VOLTS')) || rule('ONE SHOCK', 'OF 600 VOLTS')) bad('barha kar kaha hua lafz nahi ruka');
  // qad / wazan wali haqeeqat: lafz ache hon tab bhi nahi, aur doosre qadam ke liye bhi nahi rakhi jati
  const sp = [];
  const ws = T.readHeroWords({ thumbs: [{ animal: 'jaguar', lines: ['L1'], fact: 'The answer is 158 kg, the largest cat.', a: 'BITES', b: 'THROUGH SHELLS' }, { animal: 'eel', lines: ['L2'], fact: 'It makes 600 volts.', a: 'SWIMS', b: 'IN RIVERS' }] }, lines, sp);
  if (ws.length || sp.length !== 1 || sp[0].animal !== 'eel' || sp[0].a !== '' || sp[0].fact !== 'It makes 600 volts.') bad(`qad / wazan ki haqeeqat ya rad lafz ka janwar ghalat: ${JSON.stringify([ws, sp])}`);
  const cs = [{ animal: 'electric eel', lines: ['L2'], fact: 'An electric eel makes 600 volts in one shock.', a: '600 VOLTS', b: 'ELECTRIC' }, { animal: 'jaguar', lines: ['L1'], fact: '', a: 'BITES', b: 'THROUGH SHELLS' }];
  const pp = T.heroPhrasePrompt(cs, lines);
  if (!pp.includes('1. electric eel — An electric eel makes 600 volts in one shock.') || !pp.includes('2. jaguar — The jaguar bites through turtle shells. It swims in rivers.') || !pp.includes('SHOCKING') || !pp.includes(`at most ${T.HERO_MAX.b} characters`)) bad('jumlon ke sawal mein haqeeqat / mana lafz / had nahi');
  const po = T.readHeroPhrases({ animals: [{ n: 1, options: [{ a: '600 volts', b: 'in one shock' }, { a: '600 VOLTS', b: 'IN ONE SHOCK' }, { a: 'EEL MAKES', b: '600 VOLTS' }, { a: '900 VOLTS', b: 'IN ONE SHOCK' }] }, { n: 7, options: [{ a: 'X', b: 'Y' }] }] }, cs, rule);
  if (JSON.stringify(po) !== JSON.stringify([[{ a: '600 VOLTS', b: 'IN ONE SHOCK' }, { a: '600 VOLTS', b: 'ELECTRIC' }], [{ a: 'BITES', b: 'THROUGH SHELLS' }]])) bad(`jumlon ke options ghalat parhe: ${JSON.stringify(po)}`);
  const jo = [[{ a: '600 VOLTS', b: 'IN ONE SHOCK' }, { a: 'ONE SHOCK', b: 'OF 600 VOLTS' }, { a: '600 VOLTS', b: 'ELECTRIC' }], [{ a: 'BITES', b: 'THROUGH SHELLS' }]];
  const jp = T.heroJudgePrompt(cs, jo, lines);
  for (const need of ['1. electric eel — fact: "An electric eel makes 600 volts in one shock."', '   B: ONE SHOCK | OF 600 VOLTS', '2. jaguar — fact: "The jaguar bites through turtle shells. It swims in rivers."', '   A: BITES | THROUGH SHELLS', '"broken"']) if (!jp.includes(need)) bad(`editor ke sawal mein nahi: ${need}`);
  const jr = T.readHeroJudge({ animals: [{ n: 2, best: 'a', next: 'A', hook: 14, broken: 'false' }, { n: 1, best: 'C', next: 'B', hook: '8', broken: false }, { n: 5, best: 'A' }] }, cs, jo);
  if (JSON.stringify(jr) !== JSON.stringify([{ best: 2, next: 1, hook: 8, broken: false }, { best: 0, next: -1, hook: 10, broken: false }])) bad(`editor ka jawab ghalat parha: ${JSON.stringify(jr)}`);
  const jl = T.readHeroJudge([{ best: 'B', hook: 7 }, { best: 'A', broken: true }], cs, jo);
  if (JSON.stringify(jl) !== JSON.stringify([{ best: 1, next: -1, hook: 7, broken: false }, { best: 0, next: -1, hook: 5, broken: true }])) bad(`editor ki seedhi list ghalat parhi: ${JSON.stringify(jl)}`);
  if (T.readHeroJudge(null, cs, jo).some(Boolean) || T.readHeroJudge({ animals: [{ n: 1, best: 'F' }, { n: 2, best: 'B' }] }, cs, jo).some(Boolean)) bad('kharab editor jawab maan liya');
  // jumlon ka jawab doosri shaklon mein: seedhi list ([a, b] bhi), { "1": … }, naam se, "A | B"
  const shapes = [
    [{ options: [{ a: '600 volts', b: 'in one shock' }] }, { options: [['bites', 'turtle shells']] }],
    { 2: [{ a: 'bites', b: 'turtle shells' }], 1: { options: [{ a: '600 VOLTS', b: 'IN ONE SHOCK' }] } },
    { facts: [{ animal: 'jaguar', phrases: ['BITES | TURTLE SHELLS'] }, { animal: 'Electric Eel', phrases: [{ a: '600 VOLTS', b: 'IN ONE SHOCK' }] }, { animal: 'x', phrases: [] }] },
  ];
  for (const sh of shapes) {
    const r = T.readHeroPhrases(sh, cs, rule);
    if (r[0][0].b !== 'IN ONE SHOCK' || r[1][0].b !== 'TURTLE SHELLS' || r[1][1].b !== 'THROUGH SHELLS') bad(`jumlon ki shakal nahi parhi: ${JSON.stringify(sh).slice(0, 80)}`);
  }
  // naqli AI. Qadam 1: jaguar, eel. Qadam 2: eel ke 2 naye jumle (A, B; us ka pehla lafz C). Editor har janwar ka ek chunta hai
  const fake = (judge) => async ({ kind }) => {
    if (kind === 'thumbwords') return { data: { thumbs: [
      { animal: 'jaguar', lines: ['L1'], fact: 'The jaguar bites through turtle shells.', a: 'BITES', b: 'THROUGH SHELLS' },
      { animal: 'electric eel', lines: ['L2'], fact: 'An electric eel makes 600 volts in one shock.', a: '600 VOLTS', b: 'ELECTRIC' },
    ] } };
    if (kind === 'thumbphrase') return { data: { animals: [{ n: 2, options: [{ a: '600 VOLTS', b: 'IN ONE SHOCK' }, { a: 'ONE SHOCK', b: 'OF 600 VOLTS' }] }] } };
    if (kind === 'thumbjudge') return judge();
    throw new Error(`anjaan sawal: ${kind}`);
  };
  const h1 = await T.heroWords(lines, 'Amazon Animals', fake(() => ({ data: { animals: [{ n: 1, best: 'A', next: '', hook: 6, broken: false }, { n: 2, best: 'B', next: 'A', hook: 9, broken: false }] } })));
  if (h1.length !== 2 || h1[0].animal !== 'electric eel' || h1[0].a !== 'ONE SHOCK' || h1[0].b !== 'OF 600 VOLTS' || h1[0].hook !== 9 || h1[0].alts.length !== 2 || h1[0].alts[0].b !== 'IN ONE SHOCK' || h1[1].animal !== 'jaguar' || h1[1].hook !== 6 || h1[0].lines.join() !== 'L2') bad(`editor ke baad lafz ghalat: ${JSON.stringify(h1)}`);
  for (const dead of [() => { throw new Error('masroof'); }, () => ({ data: { x: 1 } })]) {
    const h2 = await T.heroWords(lines, '', fake(dead));
    if (h2.length !== 2 || h2[0].animal !== 'jaguar' || h2[1].b !== 'IN ONE SHOCK' || h2[1].alts.length !== 2 || h2[1].hook !== 5) bad(`editor na chale to lafz ghalat: ${JSON.stringify(h2)}`);
  }
  const h3 = await T.heroWords(lines, '', fake(() => ({ data: { animals: [{ n: 1, best: 'A', hook: 6 }, { n: 2, best: 'A', hook: 9, broken: true }] } })));
  if (h3.length !== 1 || h3[0].animal !== 'jaguar') bad(`toote jumlon wala janwar nahi nikla: ${JSON.stringify(h3)}`);
  // pehle qadam ke lafz rad hue (akela aam fe'l): janwar rehta hai, doosre qadam ka jumla lagta hai; naya jumla na bane to nikal jata hai
  const weak = (phrases) => async ({ kind }) => {
    if (kind === 'thumbwords') return { data: { thumbs: [{ animal: 'electric eel', lines: ['L2'], fact: 'An electric eel makes 600 volts in one shock.', a: '600 VOLTS', b: 'IN ONE SHOCK' }, { animal: 'jaguar', lines: ['L1'], fact: 'The jaguar bites through turtle shells.', a: 'SWIMS', b: 'IN RIVERS' }] } };
    if (kind === 'thumbphrase') return { data: { animals: phrases } };
    throw new Error('masroof');
  };
  const h5 = await T.heroWords(lines, '', weak([{ n: 2, options: [{ a: 'BITES', b: 'TURTLE SHELLS' }] }]));
  if (h5.length !== 2 || h5[1].animal !== 'jaguar' || h5[1].a !== 'BITES' || h5[1].b !== 'TURTLE SHELLS' || h5[1].alts.length) bad(`rad lafz wala janwar naye jumle ke saath nahi raha: ${JSON.stringify(h5)}`);
  const h6 = await T.heroWords(lines, '', weak([]));
  if (h6.length !== 1 || h6[0].animal !== 'electric eel') bad(`jumle ke baghair janwar reh gaya: ${JSON.stringify(h6)}`);
  if (!T.heroBoxPrompt('electric eel').includes('[ymin, xmin, ymax, xmax]') || !T.heroBoxPrompt('electric eel').includes('HEAD only')) bad('dabbe ke sawal mein tarteeb / sirf sar nahi');

  // 6. aankh ka jawab: [ymin, xmin, ymax, xmax] 0–1000 → 0–1; kharab jawab = null
  const e = T.readHeroEye({ best: 1, head: [100, 500, 500, 800], body: [50, 300, 900, 950], faces: 'Left', quality: 8 }, 3);
  if (!e || JSON.stringify(e.head) !== JSON.stringify({ x0: 0.5, y0: 0.1, x1: 0.8, y1: 0.5 }) || e.faces !== 'left' || e.quality !== 8 || !e.body) bad(`aankh ka jawab ghalat parha: ${JSON.stringify(e)}`);
  for (const d of [{ best: -1 }, { best: 5, head: [1, 2, 300, 400] }, { best: 0, head: [1, 2, 3] }, { best: 0, head: [100, 100, 110, 110] }, { best: 0 }, null]) if (T.readHeroEye(d, 3)) bad(`kharab aankh ka jawab maan liya: ${JSON.stringify(d)}`);
  const flip = T.readHeroEye({ best: 0, head: [100, 500, 500, 800], upright: false, quality: 8 }, 3);
  if (flip.upright !== false || flip.quality !== 5) bad('ulte chehre ke number kam nahi hue');
  if (flip.small || !T.readHeroEye({ best: 0, head: [300, 810, 420, 890], quality: 8 }, 3).small) bad('door ke janwar (chhota sar) ki pehchan ghalat');
  if (!T.heroEyePrompt('jaguar', 4).includes('[ymin, xmin, ymax, xmax]') || !T.heroEyePrompt('jaguar', 4).includes('4 frames')) bad('aankh ke sawal mein dabbe ki tarteeb nahi');

  // 7. MOCK mein asli AI / ffmpeg nahi: koi HERO mansooba nahi (makeThumbs purane raste par)
  if ((await T.heroPicks({ script: { lines: [{ id: 'L1', text_roman: 'x' }] } }, '.', { llm: async () => bad('MOCK mein AI se poochha') })).length) bad('MOCK mein HERO mansooba bana');
  console.log('thumbnails (HERO): ek janwar ka bara chehra ek taraf, do tukron ke lafz (peela + laal patti) doosri taraf, teer; AI ke lafz aur aankh ke dabbe parakh kar');
}

module.exports = { newLook, heroLook };
