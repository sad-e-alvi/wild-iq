'use strict';
/**
 * ffmpeg.js — ffmpeg/ffprobe chalana (GitHub Actions ke ubuntu par dono pehle se hain), fonts dhoondna.
 * Har command tmp folder ke andar (cwd) chalti hai taake file ke naam chhote rahein (filter mein ':' ka masla na ho).
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { ENV, ROOT, UserError, log } = require('./core');

const FFMPEG = ENV.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = ENV.FFPROBE_PATH || 'ffprobe';
const FPS = 30;
const ENC_V = (crf = 23) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.1', '-r', String(FPS), '-video_track_timescale', '30000'];
const ENC_A = ['-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2'];
// .mp3 file ke liye (silence.mp3): AAC ko mp3 ke dabbe mein ffmpeg 8 nahi leta (2026-12-22: quiz wali Short ka render
// "Nothing was written into output file" par ruka) — mp3 ka apna encoder
const ENC_MP3 = ['-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', '-ac', '2'];

let avail;
function available() {
  if (avail === undefined) {
    try {
      avail = spawnSync(FFMPEG, ['-version'], { windowsHide: true }).status === 0;
    } catch {
      avail = false;
    }
  }
  return avail;
}
function need() {
  if (!available()) throw new UserError('ffmpeg nahi mila. Yeh kaam GitHub Actions (robot) par hota hai, laptop par nahi.', 503);
}

/** ffmpeg chalao; wapas stderr ka aakhri hissa. cwd = kaam ka folder. */
function run(args, cwd) {
  need();
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { cwd, windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => {
      err += d;
      if (err.length > 60000) err = err.slice(-60000);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg (${code}): ${err.split('\n').filter(Boolean).slice(-4).join(' | ').slice(0, 600)}`))));
  });
}

/** { dur, w, h, audio, video } */
function probe(file, cwd) {
  if (!available()) return Promise.resolve({ dur: 0, w: 0, h: 0, audio: false, video: false });
  return new Promise((resolve) => {
    const p = spawn(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file], { cwd, windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve({ dur: 0, w: 0, h: 0, audio: false, video: false }));
    p.on('close', () => {
      try {
        const j = JSON.parse(out);
        const v = (j.streams || []).find((s) => s.codec_type === 'video');
        resolve({ dur: Number(j.format?.duration || 0), w: v?.width || 0, h: v?.height || 0, audio: (j.streams || []).some((s) => s.codec_type === 'audio'), video: Boolean(v) });
      } catch {
        resolve({ dur: 0, w: 0, h: 0, audio: false, video: false });
      }
    });
  });
}

/* ---------------------------------------------------------------- fonts */

function fcMatch(pattern) {
  try {
    const r = spawnSync('fc-match', ['-f', '%{file}|%{family}', pattern], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) return null;
    const [file, family] = String(r.stdout || '').trim().split('|');
    return file ? { file, family: family || '' } : null;
  } catch {
    return null;
  }
}

/**
 * Fonts: Latin bold (captions, cards) aur Urdu Nastaliq (Urdu captions, optional).
 * brand/fonts/ mein apni .ttf rakhein to wohi pehle istemal hoti hai.
 */
async function fonts() {
  const dir = path.join(ROOT, 'brand', 'fonts');
  const own = (await fsp.readdir(dir).catch(() => [])).filter((f) => /\.(ttf|otf)$/i.test(f));
  const ownUrdu = own.find((f) => /nastaliq|urdu|jameel|noori/i.test(f));
  const ownBold = own.find((f) => /bold|black|heavy/i.test(f) && !/nastaliq|urdu/i.test(f));
  const bold = ownBold ? { file: path.join(dir, ownBold), family: path.basename(ownBold, path.extname(ownBold)) } : fcMatch('Noto Sans:bold') || fcMatch('DejaVu Sans:bold') || fcMatch('sans-serif:bold');
  let urdu = ownUrdu ? { file: path.join(dir, ownUrdu), family: 'Noto Nastaliq Urdu' } : fcMatch('Noto Nastaliq Urdu');
  if (urdu && !/nastaliq/i.test(urdu.family) && !ownUrdu) urdu = null; // fc-match ne koi aur font de diya
  if (!urdu) {
    // Google Fonts se ek dafa utaar lo (OFL license), brand/fonts mein rakho
    try {
      const { downloadTo } = require('./files');
      const file = path.join(dir, 'NotoNastaliqUrdu.ttf');
      await downloadTo('https://github.com/google/fonts/raw/main/ofl/notonastaliqurdu/NotoNastaliqUrdu%5Bwght%5D.ttf', file);
      urdu = { file, family: 'Noto Nastaliq Urdu' };
    } catch (e) {
      log('urdu font', e.message);
    }
  }
  return { bold: bold?.file || '', boldFamily: bold?.family?.split(',')[0] || 'DejaVu Sans', urdu: urdu?.file || '', urduFamily: 'Noto Nastaliq Urdu', dir };
}

/**
 * Font file ka naam aur wazan, file khud parh kar (bina kisi package ke): { family (name table ID 1, Windows / en-US —
 * wohi naam jis se libass dhoondta hai), full (ID 4), weight (OS/2 usWeightClass) } ya null (file font nahi / tooti).
 * render.js capFonts isi se ASS ko captions ke font ka naam deta hai.
 */
function fontInfo(file) {
  try {
    const b = fs.readFileSync(file);
    const tag = b.toString('latin1', 0, 4);
    if (b.length < 1024 || !(b.readUInt32BE(0) === 0x00010000 || tag === 'true' || tag === 'OTTO')) return null;
    const T = {};
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) {
      const o = 12 + i * 16;
      T[b.toString('latin1', o, o + 4)] = b.readUInt32BE(o + 8);
    }
    if (T.name == null || T['OS/2'] == null) return null;
    const nm = T.name;
    const store = nm + b.readUInt16BE(nm + 4);
    const names = {};
    for (let i = 0, n = b.readUInt16BE(nm + 2); i < n; i++) {
      const r = nm + 6 + i * 12;
      const [pid, , lid, id, len, off] = [0, 2, 4, 6, 8, 10].map((k) => b.readUInt16BE(r + k));
      if (pid !== 3 || lid !== 0x409 || (id !== 1 && id !== 4)) continue;
      let s = '';
      for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(b.readUInt16BE(store + off + k));
      names[id] = s;
    }
    const weight = b.readUInt16BE(T['OS/2'] + 4);
    return names[1] ? { family: names[1], full: names[4] || names[1], weight } : null;
  } catch {
    return null;
  }
}

/** drawtext ke text option ke liye escape (hum ziada tar textfile use karte hain, yeh chhote labels ke liye) */
const escText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\u2019").replace(/:/g, '\\:').replace(/%/g, '%%').replace(/[\[\]{}]/g, ' ').replace(/[\r\n]+/g, ' ');

module.exports = { FFMPEG, FPS, ENC_V, ENC_A, ENC_MP3, available, need, run, probe, fonts, escText, fontInfo };
