'use strict';
/**
 * tools/check.js ka hissa (2026-12-18): video ki captions ki nayi shakal, Short ka hook title aur Hindi subtitles.
 * Malik: "subtitle tum khud sai kro abhi bohut bura lg rha aisa rekho jo bohut acha lgy 100x professional jaisy bary
 * chanel krty", aur Short "DHAKA KI AKHRI FLIGHT?" ke upar ke title par: "ya bhi is trha acha ni lg rha".
 *   captionStyle()  ASS ki shakal: safed Montserrat, lakeer + saye ki tah, tukre (lafz, chaurai, do lines tak), jure
 *                   hue waqt (khala / jhapak nahi), fade, Short ka pop, naam sunehre, Urdu likhai, captions ki jagah
 *                   (card / naam / number ki patti se bahar), font utarna (capFonts, nakli download) aur us ke baghair.
 *   shortHook()     Short ka hook title ASS mein (Anton, beech mein, do lines, doosri sunehri), logo / card / number /
 *                   mohar / captions se door; renderShort mein drawtext wali kaali patti nahi.
 *   hindiSubs()     Hindi lines (nakli AI): sawal ki shakal, naam, jaanch, chhoot gayi lines ka doosra sawal, purana
 *                   jawab (koi sawal nahi), ghalti / der = file nahi; SRT ka waqt Urdu jaisa; upload guide ka qadam.
 * Koi network nahi, ffmpeg nahi (F.run nakli). Asli shakal GitHub ka selftest dikhata hai (frames dekhe jate hain).
 */
const os = require('os');
const fs = require('fs');
const path = require('path');

const fail = (msg) => {
  throw new Error(`captions: ${msg}`);
};

/** Dialogue line ke hisse: { layer, start, end, style, tags, text, plain } */
function parseEv(line) {
  const m = /^Dialogue: (\d+),([^,]+),([^,]+),([^,]+),,0,0,0,,(.*)$/.exec(line);
  if (!m) return null;
  const body = m[5];
  const tags = (/^\{([^}]*)\}/.exec(body) || [])[1] || '';
  return { layer: Number(m[1]), start: m[2], end: m[3], style: m[4], tags, text: body.slice(tags ? tags.length + 2 : 0), plain: body.replace(/\{[^}]*\}/g, '') };
}
const secs = (t) => {
  const [h, m, s] = t.split(':');
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
};
const pos = (tags) => (/\\pos\((-?\d+),(-?\d+)\)/.exec(tags) || []).slice(1).map(Number);

/** Chhoti si nakli TTF: sirf name (ID 1, 4) aur OS/2 (wazan) — F.fontInfo isi ko parhta hai */
function fakeFont(family, full, weight) {
  const be = (s) => Buffer.from(s, 'utf16le').swap16();
  const f1 = be(family);
  const f4 = be(full);
  const nh = Buffer.alloc(6 + 24);
  nh.writeUInt16BE(0, 0);
  nh.writeUInt16BE(2, 2);
  nh.writeUInt16BE(30, 4);
  [[1, f1.length, 0], [4, f4.length, f1.length]].forEach(([id, len, off], i) => [3, 1, 0x409, id, len, off].forEach((v, k) => nh.writeUInt16BE(v, 6 + i * 12 + k * 2)));
  const name = Buffer.concat([nh, f1, f4]);
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(4, 0);
  os2.writeUInt16BE(weight, 4);
  const head = Buffer.alloc(12 + 32);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(2, 4);
  [['OS/2', head.length + name.length, os2.length], ['name', head.length, name.length]].forEach(([tag, off, len], i) => {
    head.write(tag, 12 + i * 16, 'latin1');
    head.writeUInt32BE(off, 12 + i * 16 + 8);
    head.writeUInt32BE(len, 12 + i * 16 + 12);
  });
  return Buffer.concat([head, name, os2, Buffer.alloc(2048)]);
}

const MONT_LONG = { family: 'Montserrat', weight: 700 };
const MONT_SHORT = { family: 'Montserrat ExtraBold', weight: 800 };

async function captionStyle() {
  const C = require('../worker/lib/captions');
  const R = require('../worker/lib/render');
  const F = require('../worker/lib/ffmpeg');
  const line = (id, start, end, text_roman, extra = {}) => ({ id, start, end, gap: 0.2, text_roman, text_ur: 'یہ ایک لائن ہے۔', ...extra });
  const tl = [
    line('L1', 0, 6, 'Yeh Malaysia Airlines ki parwaz teen so sattar thi, Kuala Lumpur se Beijing ja rahi thi.'),
    line('L2', 6, 10.2, 'Pilot ne kaha: Good night. Phir Venona project aur Arlington Hall ke log aaye.'),
    line('L3', 10.2, 14, 'Switzerland Mein Har Janwar Ka Apna Haq Hai'),
    { id: 'S-L3', start: 14, end: 17, stamp: { claim: 'X', verdict: 'sach' } },
    line('L4', 17, 20, 'Duniya ki sab se bari talash shuru hui. Chhabbees mulk, samandar ke lakhon murabba kilometer.', { gap: 0.5 }),
  ];
  const evOf = (ass, style = 'Cap') => ass.split('\n').map(parseEv).filter((e) => e && e.style === style);

  // (1) style: safed, Montserrat ka naam aur wazan, lakeer 3 / 6, saya alag tah (style mein shadow 0)
  const wide = C.buildAss(tl, { lang: 'roman', capLong: MONT_LONG, fontBold: 'Noto Sans', fx: false });
  const tall = C.buildAss(tl, { lang: 'roman', shorts: true, capShort: MONT_SHORT, fontBold: 'Noto Sans', fx: false });
  const styleOf = (ass) => (/^Style: Cap,(.*)$/m.exec(ass) || [])[1]?.split(',') || [];
  const sw = styleOf(wide);
  const st = styleOf(tall);
  // Format: Fontname, Fontsize, Primary, Secondary, Outline, Back, Bold, … Outline(15), Shadow(16), Alignment(17)
  if (sw[0] !== 'Montserrat' || sw[1] !== String(C.CAP.wide.fs) || sw[2] !== '&H00FFFFFF' || sw[6] !== '700' || sw[15] !== '3' || sw[16] !== '0') fail(`lambi video ka Cap style ghalat (safed Montserrat Bold, lakeer 3 chahiye): ${sw.join(',')}`);
  if (st[0] !== 'Montserrat ExtraBold' || st[1] !== String(C.CAP.tall.fs) || st[2] !== '&H00FFFFFF' || st[6] !== '800' || st[15] !== '6') fail(`Short ka Cap style ghalat (safed ExtraBold, moti lakeer): ${st.join(',')}`);
  if (/&H0000E5FF/.test(wide + tall)) fail('purana peela rang abhi bhi captions mein');
  // font na ho: purana bold font, wohi safed shakal, do lines utni hi jagah mein (size × 0.78)
  const plain = styleOf(C.buildAss(tl, { lang: 'roman', fontBold: 'DejaVu Sans', fx: false }));
  if (plain[0] !== 'DejaVu Sans' || plain[1] !== String(Math.round(C.CAP.wide.fs * C.MONT.pitch)) || plain[6] !== '-1' || plain[2] !== '&H00FFFFFF') fail(`font ke baghair captions ghalat: ${plain.join(',')}`);

  // (2) har tukra do tahein: pehle saya (bharai shaffaf, dhundli moti lakeer, zara neeche), phir likhai — wohi waqt, \pos
  for (const [what, ass, g] of [['lambi', wide, C.CAP.wide], ['Short', tall, C.CAP.tall]]) {
    const ev = evOf(ass);
    if (!ev.length || ev.length % 2) fail(`${what}: tahein jodi mein nahi (${ev.length})`);
    for (let i = 0; i < ev.length; i += 2) {
      const [glow, txt] = [ev[i], ev[i + 1]];
      if (!/\\1a&HFF&/.test(glow.tags) || !/\\blur\d/.test(glow.tags) || /\\1a&HFF&/.test(txt.tags) || glow.start !== txt.start || glow.end !== txt.end || glow.layer !== 1 || txt.layer !== 1) fail(`${what}: saya / likhai ki tah ghalat:\n  ${glow.tags}\n  ${txt.tags}`);
      const [gx, gy] = pos(glow.tags);
      const [x, y] = pos(txt.tags);
      if (gx - x !== g.glow.dx || gy - y !== g.glow.dy || glow.plain !== txt.plain) fail(`${what}: saya likhai ke neeche nahi: ${glow.tags} / ${txt.tags}`);
    }
  }

  // (3) tukre: lambi video 8 lafz tak, Short 4 tak; har line chaurai (lineMax) mein; do se zyada lines kabhi nahi
  for (const [what, ass, g, cf] of [['lambi', wide, C.CAP.wide, MONT_LONG], ['Short', tall, C.CAP.tall, MONT_SHORT]]) {
    const txt = evOf(ass).filter((e) => !/\\1a&HFF&/.test(e.tags));
    for (const e of txt) {
      const rows = e.plain.split('\\N');
      const words = e.plain.replace(/\\N/g, ' ').split(' ').filter(Boolean);
      if (rows.length > 2 || words.length > g.words || rows.some((r) => C.capWidth(r, g.fs, cf.weight) > g.lineMax)) fail(`${what}: tukra bohat lamba: "${e.plain}" (${words.length} lafz, ${rows.map((r) => Math.round(C.capWidth(r, g.fs, cf.weight))).join(' / ')} px)`);
    }
    // sab lafz, isi tarteeb mein (koi lafz gum ya dohra nahi)
    const said = txt.map((e) => e.plain.replace(/\\N/g, ' ')).join(' ');
    const want = tl.filter((l) => l.text_roman).map((l) => l.text_roman).join(' ');
    if (said !== want) fail(`${what}: tukron mein lafz badle:\n  ${said}\n  ${want}`);
  }
  const longTxt = evOf(wide).filter((e) => !/\\1a&HFF&/.test(e.tags));
  if (longTxt.some((e) => e.plain.split(' ').length < 3)) fail(`lambi video mein bohat chhota tukra: ${longTxt.map((e) => e.plain).join(' | ')}`);

  // (4) waqt: tukra agle ke shuru par khatam (pehle 0.05 s ka khala: har tukre par ek frame kuch nahi); mohar ke waqfe
  //     se pehle wala aur aakhri tukra 80 ms mein jata hai, baqi seedhe badalte hain; naya tukra 80 ms (Short 60) mein
  for (const [what, ass, g] of [['lambi', wide, C.CAP.wide], ['Short', tall, C.CAP.tall]]) {
    const txt = evOf(ass).filter((e) => !/\\1a&HFF&/.test(e.tags));
    txt.forEach((e, i) => {
      const next = txt[i + 1];
      const gapAfter = !next || secs(next.start) - secs(e.end) > 0.02;
      if (next && !gapAfter && next.start !== e.end) fail(`${what}: tukron ke beech khala: ${e.end} → ${next.start}`);
      if (next && secs(next.start) < secs(e.end)) fail(`${what}: do tukre ek saath screen par: ${e.end} > ${next.start}`);
      const fad = (/\\fad\((\d+),(\d+)\)/.exec(e.tags) || []).slice(1).map(Number);
      if (fad[0] !== g.fadeIn || fad[1] !== (gapAfter ? C.CAP.fadeOut : 0)) fail(`${what}: fade ghalat (${e.start}–${e.end}, aage khala ${gapAfter}): ${e.tags}`);
    });
    const l3end = txt.filter((e) => secs(e.end) <= 14 + 1e-6).pop();
    if (l3end.end !== '0:00:14.00' || txt.find((e) => e.start === '0:00:17.00') == null) fail(`${what}: mohar ke waqfe ke gird captions ghalat`);
  }
  // Short: har tukra 90% se 100% "pop" (80 ms); lambi video mein uchhal nahi
  if (evOf(tall).some((e) => !e.tags.includes(`\\fscx90\\fscy90\\t(0,${C.CAP.tall.pop},\\fscx100\\fscy100)`)) || evOf(wide).some((e) => /\\fsc|\\t\(/.test(e.tags))) fail('Short ka pop / lambi video mein uchhal ghalat');

  // (5) naam sunehre: line / jumle ka pehla lafz nahi, "kaha:" ke baad nahi, comma safed, Title Case line mein koi nahi
  const gold = C.CAP_GOLD;
  const g1 = longTxt.filter((e) => secs(e.start) < 6).map((e) => e.text).join(' | ');
  if (!g1.includes(`Yeh {\\1c${gold}}Malaysia Airlines {\\1c&HFFFFFF&}ki`) || !g1.includes(`{\\1c${gold}}Kuala Lumpur {\\1c&HFFFFFF&}se {\\1c${gold}}Beijing {\\1c&HFFFFFF&}ja`)) fail(`L1 ke naam sunehre nahi: ${g1}`);
  const g2 = longTxt.filter((e) => secs(e.start) >= 6 && secs(e.start) < 10.2).map((e) => e.text).join(' | ');
  if (/1c[^}]*\}(Pilot|Good|Phir)/.test(g2) || !g2.includes(`{\\1c${gold}}Venona`) || !g2.includes(`{\\1c${gold}}Arlington Hall {\\1c&HFFFFFF&}ke`)) fail(`L2 ke naam ghalat (Pilot / Good / Phir sunehre nahi, Venona aur Arlington Hall sunehre): ${g2}`);
  const g3 = longTxt.filter((e) => secs(e.start) >= 10.2 && secs(e.start) < 14).map((e) => e.text).join(' | ');
  if (g3.includes(gold)) fail(`Title Case line mein naam sunehre ho gaye: ${g3}`);
  const words = 'Raat ko Lahore, Karachi aur Aap ne "Venona" ke baare mein suna aur dekha. Kot Diji ki baat MH370 ka X sa'.split(' ');
  const flags = C.goldFlags(words);
  const goldWords = words.filter((w, i) => flags[i]).join(' ');
  if (goldWords !== 'Lahore, Karachi "Venona" Diji MH370') fail(`goldFlags ghalat (Raat, Aap, jumle ka pehla Kot aur akela X nahi): ${goldWords}`);
  if (C.goldText([{ w: 'Lahore,', gold: true }, { w: '"Venona"', gold: true }, { w: 'ka', gold: false }]) !== `{\\1c${gold}}Lahore{\\1c&HFFFFFF&}, "{\\1c${gold}}Venona{\\1c&HFFFFFF&}" ka`) fail(`goldText: ${C.goldText([{ w: 'Lahore,', gold: true }, { w: '"Venona"', gold: true }, { w: 'ka', gold: false }])}`);
  // naam par khatam hone wali line ke baad rang safed (do lines wale tukre ki doosri line sunehri se shuru na ho)
  if (C.goldText([{ w: 'se', gold: false }, { w: 'Kuala', gold: true }]) !== `se {\\1c${gold}}Kuala{\\1c&HFFFFFF&}`) fail('line ke aakhir mein rang safed nahi hua');
  // ek akela lafz line se lamba: us tukre ka size chhota (frame se bahar nahi), baqi tukre poore size par
  const longWord = [{ id: 'L1', start: 0, end: 4, text_roman: 'Yeh Kuala Lumpur ka Ghulamabad-Shamsabad-Rahimabad wala hawai adda hai' }];
  for (const [what, opts, g, wt] of [['Short', { shorts: true, capShort: MONT_SHORT }, C.CAP.tall, 800], ['lambi', { capLong: MONT_LONG }, C.CAP.wide, 700]]) {
    const ev = evOf(C.buildAss(longWord, { lang: 'roman', fx: false, ...opts })).filter((e) => !/\\1a&HFF&/.test(e.tags));
    const scaled = ev.map((e) => Number((/\\fscx(\d+)\\fscy\d+(?:\\fad|$)/.exec(e.tags) || /\\t\(0,\d+,\\fscx(\d+)/.exec(e.tags) || [0, 100])[1]));
    const over = ev.filter((e, i) => e.plain.split('\\N').some((r) => (C.capWidth(r, g.fs, wt) * scaled[i]) / 100 > g.lineMax + 0.5));
    if (over.length || ev.map((e) => e.plain.replace(/\\N/g, ' ')).join(' ') !== longWord[0].text_roman || (what === 'Short' && !scaled.some((k) => k < 100)) || scaled.filter((k) => k < 100).length > 1) fail(`${what}: lambe lafz wala tukra frame se bahar: ${ev.map((e, i) => `${scaled[i]}% ${e.plain}`).join(' | ')}`);
  }

  // (6) jagah: lambi video ka dabba neeche se 118 px (progress bar se oopar), Short ka 0.64H se, 65–72% ke beech;
  //     naam ke card / bare number ki patti (freeBand) captions ke dabbe se 16 px oopar khatam; Short ke kone ka naam bhi
  const aw = C.capArea(1080, false);
  const at = C.capArea(1920, true);
  if (aw.bottom !== 1080 - 118 || aw.top !== 831 || at.top !== 1232 || at.bottom !== Math.round(1232 + 2 * C.MONT.pitch * C.CAP.tall.fs) || at.bottom > 1920 * 0.74) fail(`captions ka dabba: ${JSON.stringify(aw)} / ${JSON.stringify(at)}`);
  if (C.fxEvents.freeBand(1080).bottom !== aw.top - 16 || C.fxEvents.freeBand(1920, true).bottom !== at.top - 16 || C.fxEvents.freeBand(1920, true).top !== Math.round(1920 * 0.26)) fail('freeBand captions ke dabbe se nahi juri');
  for (const e of longTxt) {
    const [x, y] = pos(e.tags);
    const rows = e.plain.split('\\N').length;
    if (x !== 960 || y !== aw.bottom || !e.tags.includes('\\an2') || y - rows * C.MONT.pitch * C.CAP.wide.fs < aw.top - 1) fail(`lambi video ki caption ki jagah: ${e.tags}`);
  }
  for (const e of evOf(tall).filter((x) => !/\\1a&HFF&/.test(x.tags))) {
    const [x, y] = pos(e.tags);
    const half = (e.plain.split('\\N').length * C.MONT.pitch * C.CAP.tall.fs) / 2;
    if (x !== 540 || !e.tags.includes('\\an5') || y - half < at.top - 0.5 || y + half > at.bottom + 0.5 || y / 1920 < 0.65 || y / 1920 > 0.72) fail(`Short ki caption ki jagah: ${e.tags}`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-caps-'));
  const realLog = console.log;
  const said = [];
  try {
    const nameT = R.nameCaption(tmp, { label: 'KIM PHILBY', label2: '1912–1988' }, { w: 1080, h: 1920 }, '', 'c1');
    const ny = Number((/:y=(\d+)/.exec(nameT[0]) || [])[1]);
    const ny2 = Number((/:y=(\d+)/.exec(nameT[1]) || [])[1]);
    if (!(ny2 + 34 * 1.25 <= at.top - 16 + 1) || ny < C.fxEvents.freeBand(1920, true).top) fail(`Short mein kone ka naam captions par: y ${ny} / ${ny2}`);

    // (7) Urdu likhai: Nastaliq, safed + lakeer, har line ek caption, fade, koi sunehra / \pos nahi
    const ur = C.buildAss(tl, { lang: 'urdu', fontUrdu: 'Noto Nastaliq Urdu', fx: false });
    const us = (/^Style: CapU,(.*)$/m.exec(ur) || [])[1]?.split(',') || [];
    const ue = evOf(ur, 'CapU');
    if (us[0] !== 'Noto Nastaliq Urdu' || us[2] !== '&H00FFFFFF' || us[15] !== '3' || ue.length !== 4 || ue.some((e) => !/\\fad\(80,\d+\)/.test(e.tags) || (/\\pos/.test(e.tags + e.text) || (e.tags + e.text).includes(C.CAP_GOLD)) || e.plain !== 'یہ ایک لائن ہے۔') || /Style: Cap,/.test(ur)) fail(`Urdu captions ghalat: ${us.join(',')}\n  ${ue.map((e) => e.tags + e.text).join('\n  ')}`);
    if (C.buildAss(tl, { lang: 'none', capLong: MONT_LONG, fx: false }).includes('Dialogue:')) fail('captions band par bhi captions');

    // (8) font: pehli jagah na mile to doosri; ghalat wazan wali file nahi; dobara render par download nahi; kuch na mile
    //     to {} aur KHABARDAR — buildAss phir purana bold font leta hai
    console.log = (...a) => said.push(a.join(' '));
    const asked = [];
    const get = async (url, file) => {
      asked.push(`${path.basename(file)}<${url.split('/')[2]}`);
      if (url.includes('JulietaUla') && file.endsWith('w700.ttf')) throw new Error('nakli 404');
      if (url.includes('JulietaUla')) return fs.writeFileSync(file, fakeFont('Montserrat ExtraBold', 'Montserrat ExtraBold', 400)); // ghalat wazan
      if (file.endsWith('w700.ttf')) return fs.writeFileSync(file, fakeFont('Montserrat Thin', 'Montserrat Thin Bold', 700));
      return fs.writeFileSync(file, fakeFont('Montserrat Thin ExtraBold', 'Montserrat Thin ExtraBold', 800));
    };
    const fonts = { dir: path.join(tmp, 'fonts'), boldFamily: 'DejaVu Sans' };
    const got = await R.capFonts(fonts, { get });
    if (JSON.stringify(got) !== JSON.stringify({ capLong: { family: 'Montserrat Thin', weight: 700 }, capShort: { family: 'Montserrat Thin ExtraBold', weight: 800 } }) || asked.join(' ') !== 'captions-w700.ttf<github.com captions-w700.ttf<cdn.jsdelivr.net captions-w800.ttf<github.com captions-w800.ttf<cdn.jsdelivr.net') fail(`capFonts: ${JSON.stringify(got)} | ${asked.join(' ')}`);
    if (!said.some((x) => x.includes('render: captions ka font — Montserrat Thin Bold (700), Montserrat Thin ExtraBold (800)'))) fail(`capFonts ka log: ${said.join(' | ')}`);
    asked.length = 0;
    const again = await R.capFonts(fonts, { get });
    if (asked.length || again.capLong?.family !== 'Montserrat Thin') fail('dobara render par font phir utara');
    const none = await R.capFonts({ dir: path.join(tmp, 'f2'), boldFamily: 'DejaVu Sans' }, { get: async () => { throw new Error('nakli: net band'); } });
    if (Object.keys(none).length || fs.readdirSync(path.join(tmp, 'f2')).length || !said.some((x) => x.includes('KHABARDAR — captions ka font nahi utra — baqi purane bold font (DejaVu Sans) mein'))) fail(`font na mile to: ${JSON.stringify(none)} | ${said.slice(-2).join(' | ')}`);
    const fi = F.fontInfo(path.join(fonts.dir, 'captions-w800.ttf'));
    if (fi?.family !== 'Montserrat Thin ExtraBold' || fi.weight !== 800 || F.fontInfo(path.join(tmp, 'nahi.ttf')) !== null || F.fontInfo(__filename) !== null) fail(`fontInfo: ${JSON.stringify(fi)}`);
  } finally {
    console.log = realLog;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`captions: safed Montserrat (lambi ${C.CAP.wide.fs}/Bold, Short ${C.CAP.tall.fs}/ExtraBold), lakeer + saye ki tah, tukre ${C.CAP.wide.words}/${C.CAP.tall.words} lafz aur ek line ki chaurai, jure hue waqt + fade, Short ka pop, naam sunehre (pehla lafz / Title Case nahi), Urdu safed, jagah freeBand ke saath, font na mile to purana font`);
}

async function shortHook() {
  const C = require('../worker/lib/captions');
  const R = require('../worker/lib/render');
  const F = require('../worker/lib/ffmpeg');
  const A = C.fxEvents.METRICS.anton;
  const tl = [{ id: 'L1', start: 0, end: 4, gap: 0.2, text_roman: 'Pilot ne kaha good night.' }, { id: 'L2', start: 4, end: 9.5, gap: 0.5, text_roman: 'Phir jahaz gayab ho gaya.' }];
  const hookOf = (ass) => ass.split('\n').map(parseEv).filter((e) => e && e.style === 'Fx' && e.layer === 2 && !/\\p1/.test(e.tags) && !/\\1a&HFF&/.test(e.tags));
  const H = 1920;
  const band = C.fxEvents.freeBand(H, true);
  const check = (hook, wantRows, goldRow) => {
    const ass = C.buildAss(tl, { lang: 'roman', shorts: true, capShort: MONT_SHORT, fxFont: 'Anton', fxAnton: true, hook });
    const rows = hookOf(ass);
    const glow = ass.split('\n').map(parseEv).filter((e) => e && e.style === 'Fx' && /\\1a&HFF&/.test(e.tags));
    const rule = ass.split('\n').map(parseEv).find((e) => e && e.style === 'Fx' && /\\p1/.test(e.tags));
    if (rows.map((r) => r.plain).join(' / ') !== wantRows || glow.length !== rows.length || !rule) fail(`hook "${hook}": lines ${rows.map((r) => r.plain).join(' / ')} (chahiye ${wantRows}), saya ${glow.length}, lakeer ${Boolean(rule)}`);
    let top = Infinity;
    let bottom = 0;
    for (const r of rows) {
      const [x, y] = pos(r.tags);
      const fsz = Number((/\\fs(\d+)/.exec(r.tags) || [])[1]);
      const mid = y + A.mid * fsz;
      top = Math.min(top, mid - (fsz * A.cap * 1.04) / 2 - 7);
      bottom = Math.max(bottom, mid + (fsz * A.cap * 1.04) / 2 + 7);
      if (x !== 540 || !r.tags.includes('\\an5') || r.end !== '0:00:09.50' || !/\\bord7/.test(r.tags) || fsz * A.cap > 84.5) fail(`hook ki line ghalat: ${r.tags}`);
    }
    const ry = pos(rule.tags)[1] + 6;
    // logo (36–156 px) aur YouTube ke upar ke buttons se neeche; card / number ki patti (0.26H) se pehle khatam; mohar ka sawal 0.3H par
    if (top < 200 || Math.max(bottom, ry) + 14 > band.top || ry > H * 0.24 + 1) fail(`hook "${hook}" ki jagah: ${Math.round(top)}–${Math.round(Math.max(bottom, ry))} px (patti ${band.top})`);
    const gold = rows.map((r) => r.text.includes(C.CAP_GOLD));
    if (gold.join() !== goldRow.join()) fail(`hook "${hook}" ka sunehra: ${rows.map((r) => r.text).join(' | ')}`);
    return rows;
  };
  check('Dhaka ki akhri flight?', 'DHAKA KI / AKHRI FLIGHT?', [false, true]);
  const one = check('MH370', 'MH370', [true]);
  if (!one[0].text.startsWith(`{\\1c${C.CAP_GOLD}}MH370`)) fail('ek lafz ka hook poora sunehra nahi');
  const solo = check('Jahaz Gayab', 'JAHAZ GAYAB', [true]);
  if (!solo[0].text.startsWith('JAHAZ {\\1c')) fail(`ek line ke hook ka aakhri lafz sunehra nahi: ${solo[0].text}`);
  check('Samandar ne solah mahine baad kya wapas kiya?', 'SAMANDAR NE SOLAH MAHINE / BAAD KYA WAPAS KIYA?', [false, true]);
  if (hookOf(C.buildAss(tl, { lang: 'roman', capLong: MONT_LONG, fxFont: 'Anton', fxAnton: true, hook: 'X Y' })).length) fail('lambi video mein hook ka title aa gaya');
  if (!hookOf(C.buildAss(tl, { lang: 'none', shorts: true, fxFont: 'Anton', fxAnton: true, hook: 'Raat ka raaz' })).length) fail('captions band hon to bhi hook ka title chahiye');

  // renderShort: hook ASS mein, filter mein drawtext ki kaali patti nahi
  const keep = { run: F.run, probe: F.probe, log: console.log };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-hook-'));
  const runs = [];
  try {
    console.log = () => {};
    F.run = async (args) => (runs.push(args), '');
    F.probe = async () => ({ dur: 0, w: 0, h: 0, audio: false, video: false });
    const fonts = { dir, bold: '', boldFamily: 'DejaVu Sans', urduFamily: 'Noto Nastaliq Urdu', fxFamily: 'Anton', fxAnton: true, capShort: MONT_SHORT };
    const row = (id) => ({ id, audio_dur: 3.8, gap: 0.2, srcs: [{ kind: 'none' }], afile: 'silence.mp3', section: 'a', text_roman: `Line ${id} ki baat` });
    await R.renderShort(dir, { assets: [row('L1'), row('L2')], timeline: [], seg: { from: 'L1', to: 'L2', hook: 'Dhaka ki akhri flight?' }, brand: { name: 'Check', captions: 'roman', shortEndFile: '' }, logo: null, fonts, index: 7, music: null });
    const graph = runs.map((a) => a[a.indexOf('-filter_complex') + 1] || '').find((g) => g.includes('subtitles=s7_caps.ass')) || '';
    const ass = fs.readFileSync(path.join(dir, 's7_caps.ass'), 'utf8');
    if (!graph || /drawtext/.test(graph) || fs.existsSync(path.join(dir, 's7_hook.txt')) || !ass.includes('}DHAKA KI') || !ass.includes('AKHRI FLIGHT?') || !/^Style: Cap,Montserrat ExtraBold,/m.test(ass)) fail(`renderShort ka hook: ${graph}`);
  } finally {
    Object.assign(F, { run: keep.run, probe: keep.probe });
    console.log = keep.log;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('Short ka hook title: Anton ke bare huroof beech mein, do lines tak (doosri / aakhri lafz sunehra), saya + sunehri lakeer, logo se neeche aur card / number ki patti se pehle, drawtext ki kaali patti nahi');
}

module.exports = { captionStyle, shortHook, parseEv, fakeFont };
