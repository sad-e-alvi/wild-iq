'use strict';
/**
 * logo.js — channel ka logo video par lagane ke liye tayyar karna (kone ka nishan, Shorts, thumbnail).
 *
 * Gol artwork wala chokor logo (JPG / bhara hua PNG) video par apne andhere konon ke saath ek chokor dabba lagta hai.
 * Is liye use gol kaat dete hain: kone transparent, logo poora daira bharta hai.
 * (Owner, 2026-12-08: "logo crop kr k circle shape mai add kro" — video ke kone mein chokor dabba nazar aa raha tha.)
 * Transparent logo ya lamba / chaura logo jaisa hai waisa rehta hai.
 */

const CUT = 0.995; // daire ka radius = aadhi chaurai ka itna hissa (artwork ki apni ring rahe, file ke kinare ki lakeer kat jaye)

/** Kya yeh logo gol kaatna hai? (bhara hua, taqreeban chokor) */
async function isSquareOpaque(file) {
  const sharp = require('sharp');
  const meta = await sharp(file, { density: 300 }).metadata();
  const ratio = (meta.width || 1) / (meta.height || 1);
  if (ratio < 0.92 || ratio > 1.08) return false;
  const { data } = await sharp(file, { density: 300 }).ensureAlpha().resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
  return clear / (data.length / 4) < 0.06;
}

/** Logo ka PNG (Buffer), size x size ke andar; chokor bhara hua logo gol kata hua. */
async function roundLogo(file, size = 512) {
  const sharp = require('sharp');
  if (!(await isSquareOpaque(file))) return sharp(file, { density: 300 }).resize(size, size, { fit: 'inside' }).png().toBuffer();
  const square = await sharp(file, { density: 300 }).resize(size, size, { fit: 'cover' }).ensureAlpha().png().toBuffer();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${((size / 2) * CUT).toFixed(2)}" fill="#fff"/></svg>`);
  return sharp(square).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
}

module.exports = { roundLogo, isSquareOpaque, CUT };
