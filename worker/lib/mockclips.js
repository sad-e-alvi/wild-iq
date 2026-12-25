'use strict';
/**
 * mockclips.js — MOCK=1: a fake clip library in place of Pexels / Pixabay (steps/visuals.js). No net, no money.
 * A video is made of clips only, so MOCK needs clips too: with ffmpeg (GitHub Actions selftest) real small test clips
 * are made once, so the whole render runs on video shots; without ffmpeg (the laptop) the clips are only names — the
 * laptop's MOCK render makes no file anyway (steps/render.js).
 */
const fs = require('fs');
const path = require('path');
const F = require('./ffmpeg');
const { hash } = require('./core');
const { MOCK_DIR, testPng } = require('./mock');

const SECS = 10; // every test clip is this long
const made = new Map();
/** With ffmpeg: a real test clip (test pattern, colour by n), made once → "file:<path>". Without: a name only. */
function testClip(n, tall) {
  const name = `clip_${tall ? 'tall' : 'wide'}_${n}.mp4`;
  if (!F.available()) return Promise.resolve(`mock:${name}`);
  if (!made.has(name)) {
    made.set(name, (async () => {
      fs.mkdirSync(MOCK_DIR, { recursive: true });
      const file = path.join(MOCK_DIR, name);
      if (!fs.existsSync(file)) await F.run(['-f', 'lavfi', '-i', `testsrc2=s=${tall ? '720x1280' : '1280x720'}:r=30:d=${SECS}`, '-vf', `hue=h=${n * 90}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-an', name], MOCK_DIR);
      return `file:${file}`;
    })());
  }
  return made.get(name);
}

/**
 * The clip's small picture (poster) as a real file: thumbnails take a stock clip's poster (lib/thumb.js
 * sceneCandidates) and download it like any link, so it must be something that can be copied — "file:<path>".
 */
function poster(n) {
  const file = path.join(MOCK_DIR, `clip_poster_${n}.png`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(MOCK_DIR, { recursive: true });
    fs.writeFileSync(file, testPng(n));
  }
  return `file:${file}`;
}

const num = (s) => parseInt(hash(String(s)).slice(0, 6), 16);
const wordsOf = (s) => (String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !['close', 'with', 'into', 'from', 'the', 'and', 'hands', 'hand'].includes(w));

/** Search terms like the AI gives: the scene's own words, a shorter one, a wide one */
async function queries(items) {
  const out = new Map();
  for (const x of items || []) {
    const w = wordsOf(x.scene || x.roman);
    if (!w.length) continue;
    out.set(x.id, { q: [...new Set([w.slice(0, 3).join(' '), w.slice(0, 2).join(' '), 'home kitchen'])], gist: String(x.scene || x.roman || '').slice(0, 100), wide: 2 });
  }
  return out;
}

/** Three clips for a search term (the same term always gives the same three) */
async function search(q, { tall = false } = {}) {
  const base = num(q);
  const out = [];
  for (let k = 0; k < 3; k++) {
    const n = (base + k) % 4;
    const url = await testClip(n, tall);
    out.push({ provider: 'Pixabay', id: `mock:${base}:${k}`, url, peek: url, w: tall ? 720 : 1280, h: tall ? 1280 : 720, dur: SECS, thumb: poster(n), credit: 'Mock clips', page: '' });
  }
  return out;
}

/** The object steps/visuals.js expects in place of the real library */
const stock = () => ({ queries, search, usedBy: async () => null, mark: async () => {} });

module.exports = { stock, queries, search, testClip, poster, SECS };
