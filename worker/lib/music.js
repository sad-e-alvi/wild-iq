'use strict';
/**
 * music.js — background music. brand/music/ mein apni MP3 ho to wohi (render.js pickMusic).
 * Warna Kevin MacLeod (incompetech.com) ki free music, license CC BY 4.0: YouTube description mein credit lazmi —
 * credit() wahi line deta hai aur seo.js use description mein daalta hai. Render ke waqt GitHub Actions par download hoti hai.
 * Mood = categories.js ka mood. Har mood ke liye sirf halki, pas-e-manzar wali tracks (awaaz ke neeche dabi rehti hain).
 *
 * Apni copy (2026-12-17): Venona wali video (20261215-47ba) dobara bani to incompetech.com teeno tracks par ETIMEDOUT deta
 * raha aur video bina music ke bani ("music nahi"); usi waqt doosre run par wahi site chal rahi thi. Ab jo track ek dafa
 * utar jaye us ki copy apni storage mein rehti hai (`music/<naam>.mp3`, GitHub Releases), aur agli dafa pehle wahi copy
 * li jati hai; site se sirf woh track jis ki copy abhi nahi. Sab na milein to 20 second ruk kar poori list ek dafa aur.
 * Copy wahi file hai (CC BY 4.0 dobara baantne ki ijazat deta hai); credit wahi rehta hai.
 */
const path = require('path');
const files = require('./files');
const { log } = require('./core');

const LIB = {
  horror: ['Dark Fog', 'Ossuary 6 - Air', 'The Descent'],
  dark: ['Lightless Dawn', 'Deep Haze', 'Aftermath'],
  suspense: ['Lightless Dawn', 'Long Note Four', 'Crypto'],
  serious: ['Impact Prelude', 'Echoes of Time v2', 'Aftermath'],
  curious: ['Comfortable Mystery 4', 'Impact Moderato', 'Floating Cities'],
  tech: ['Crypto', 'Floating Cities', 'Mesmerize'],
  epic: ['Echoes of Time v2', 'Impact Moderato'],
  calm: ['Impact Prelude', 'Mesmerize', 'Floating Cities'],
};

const urlOf = (title) => `https://incompetech.com/music/royalty-free/mp3-royaltyfree/${encodeURIComponent(title)}.mp3`;
const credit = (title) => `Music: "${title}" by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0)`;
/** Apni storage mein track ki copy ka raasta */
const copyPath = (title) => `music/${String(title).replace(/[^\w-]+/g, '_')}.mp3`;
const AGAIN_MS = 20e3; // sab tracks na milein to itna ruk kar poori list ek dafa aur

const IO = {
  download: (url, file, headers) => files.downloadTo(url, file, headers),
  find: (name) => files.findFile(name),
  put: (name, file) => files.putFile(name, `file:${file}`, 'audio/mpeg'),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** Ek track: pehle apni copy, phir site (aur us ki copy rakhna). Wapas 'copy' | 'site' | throw */
async function oneTrack(title, file, io) {
  const kept = await Promise.resolve(io.find(copyPath(title))).catch(() => '');
  if (kept) {
    try {
      await io.download(kept, file);
      return 'copy';
    } catch (e) {
      log(`music "${title}": apni copy nahi utri —`, e.message);
    }
  }
  await io.download(urlOf(title), file, { 'user-agent': 'Mozilla/5.0 (HackyTips render)' });
  if (!kept) {
    try {
      await io.put(copyPath(title), file);
    } catch (e) {
      log(`music "${title}": copy storage mein nahi rakhi ja saki —`, e.message); // agli dafa phir site se
    }
  }
  return 'site';
}

/** Mood ki ek track dir mein utaaro. Wapas { file, title, credit, from } ya null (net ka masla: video bina music ke banti hai). */
async function libraryTrack(dir, mood, io = IO) {
  const list = LIB[mood] || LIB.serious;
  const start = Math.floor(Math.random() * list.length);
  for (let round = 0; round < 2; round++) {
    if (round) {
      log(`music: koi track nahi aayi — ${Math.round(AGAIN_MS / 1000)} second baad ek dafa aur`);
      await io.wait(AGAIN_MS);
    }
    for (let i = 0; i < list.length; i++) {
      const title = list[(start + i) % list.length];
      const file = path.join(dir, `music_${round}_${i}.mp3`);
      try {
        const from = await oneTrack(title, file, io);
        if (from === 'copy') log(`music "${title}": apni copy se (incompetech.com se nahi)`);
        return { file, title, credit: credit(title), from };
      } catch (e) {
        log(`music "${title}" nahi aayi —`, e.message);
      }
    }
  }
  return null;
}

/**
 * Sab tracks ki apni copy pehle se (2026-12-17: Venona ki do re-renders par incompetech.com har track par timeout deta
 * raha, jab ke us waqt koi copy bani hi nahi thi). "Test connections" (check) aur brand chalne par jin tracks ki copy
 * nahi woh site se utar kar rakh di jati hain. Wapas { have, added, failed } (ginti). Kuch na ho sake to bhi koi ghalti nahi.
 */
async function ensureCopies(dir, io = IO) {
  const titles = [...new Set(Object.values(LIB).flat())];
  let have = 0;
  let added = 0;
  let failed = 0;
  for (const [i, title] of titles.entries()) {
    try {
      if (await Promise.resolve(io.find(copyPath(title))).catch(() => '')) {
        have++;
        continue;
      }
      const file = path.join(dir, `music_copy_${i}.mp3`);
      await io.download(urlOf(title), file, { 'user-agent': 'Mozilla/5.0 (HackyTips render)' });
      await io.put(copyPath(title), file);
      added++;
    } catch (e) {
      failed++;
      log(`music "${title}": copy nahi bani —`, e.message);
    }
  }
  log(`music: apni copiyan — ${have} pehle se, ${added} nayi, ${failed} nahi bani (kul ${titles.length})`);
  return { have, added, failed };
}

module.exports = { libraryTrack, ensureCopies, credit, LIB, copyPath, AGAIN_MS };
