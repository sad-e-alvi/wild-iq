'use strict';
/**
 * shop.js — "Buy it here" links (owner's main idea, 2026-12-20). The owner keeps a library on Settings → Shop links:
 * product name, store, link, category, active on/off (db key "shop"). The script / SEO step lists which products a
 * video uses (script.products); this file puts ONLY the owner's own links in the description and the pinned comment.
 * It never invents a link: a product without a library link is reported as "missing" (review card: "add a link
 * for: microfiber cloth"). A disclosure line is always added; for Amazon links also Amazon's required sentence.
 *
 * Where a link sells (owner, 2026-12-21: the videos are for the whole world, his first buy links are Pakistani): every
 * link has a region, 'pk' (Pakistan) or 'world'. A product may have one link of each; the description then shows two
 * groups ("Worldwide" / "Pakistan"), so a viewer abroad does not open a store that cannot ship to him. A product with
 * only a Pakistani link is reported as "pk_only" (the owner adds the worldwide link later).
 * Tests: tools/check-hacks.js shopLinks.
 */
const { db } = require('./db');

const KEY = 'shop';
const MAX_LINKS = 500;
const STORES = ['Amazon', 'Daraz', 'AliExpress', 'Own store', 'Other'];
const REGIONS = ['world', 'pk']; // the order of the groups in the description
const REGION_LABEL = { world: 'Worldwide', pk: 'Pakistan' };
const DISCLOSURE = 'Some links are affiliate links: I may earn a small commission at no extra cost to you.';
const AMAZON_LINE = 'As an Amazon Associate I earn from qualifying purchases.';

const STOP = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'with', 'set', 'pack', 'pcs', 'piece', 'pieces', 'pk', 'x', 'new', 'best', 'mini', 'small', 'large', 'big']);
/** Words of a product name for matching ("Microfiber Cleaning Cloths (12-pack)" → microfiber, cleaning, cloth) */
const tokens = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)).map((w) => (w.length > 3 && w.endsWith('es') && /(?:sh|ch|x|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

/** A link is a real web link (https, no spaces) */
const isUrl = (u) => /^https:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(String(u || '').trim());
const isAmazon = (u) => /^https:\/\/(?:[\w-]+\.)*(?:amazon\.[a-z.]+|amzn\.(?:to|eu|asia))(?:\/|$)/i.test(String(u || ''));

/** Where a link sells when the owner did not say: a Pakistani site (daraz.pk, anything ending in .pk) → 'pk', else 'world' */
function regionOf(url) {
  try {
    return /\.pk$/i.test(new URL(String(url || '').trim()).hostname) ? 'pk' : 'world';
  } catch {
    return 'world';
  }
}
const regionOfLink = (l) => (REGIONS.includes(l?.region) ? l.region : regionOf(l?.url));

/** One library row, cleaned (or null when it is not usable) */
function cleanLink(x, old = null) {
  const name = String(x?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const url = String(x?.url || '').trim().slice(0, 600);
  if (!name || !isUrl(url)) return null;
  const store = STORES.includes(x?.store) ? x.store : isAmazon(url) ? 'Amazon' : /daraz\./i.test(url) ? 'Daraz' : /aliexpress\./i.test(url) ? 'AliExpress' : 'Other';
  return {
    id: String(x?.id || old?.id || `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`).replace(/[^\w-]/g, '').slice(0, 24),
    name,
    store,
    url,
    region: REGIONS.includes(x?.region) ? x.region : regionOf(url),
    category: String(x?.category || '').replace(/[^\w-]/g, '').slice(0, 24),
    keywords: String(x?.keywords || '').replace(/\s+/g, ' ').trim().slice(0, 160), // other names of the same product
    active: x?.active !== false,
    added_at: old?.added_at || x?.added_at || new Date().toISOString(),
  };
}

async function getLinks() {
  const d = await db.get(KEY, null);
  return Array.isArray(d?.links) ? d.links.filter((l) => l && l.id && l.url) : [];
}
async function saveLinks(links) {
  const clean = (links || []).map((l) => cleanLink(l, l)).filter(Boolean).slice(0, MAX_LINKS);
  await db.set(KEY, { links: clean, at: new Date().toISOString() });
  return clean;
}

/**
 * Match a video's products to the library: a link fits a product when every word of the product's name is in the
 * link's name or keywords (singular / plural alike). Only active links. Best = the most shared words, then the same
 * group — the best link of EACH region, so a product can bring a worldwide link and a Pakistani one.
 * Returns { used: [{ product, id, name, store, url, region }], missing: [product], pk_only: [product] } — each link
 * used once. pk_only = products that have a Pakistani link but no worldwide one.
 */
function match(products, links, category = '') {
  const used = [];
  const missing = [];
  const pkOnly = [];
  const taken = new Set();
  const live = (links || []).filter((l) => l && l.active !== false && isUrl(l.url));
  for (const p of [...new Set((products || []).map((x) => String(x || '').trim()).filter(Boolean))]) {
    const want = tokens(p);
    if (!want.length) continue;
    const best = {}; // region → { link, score }
    for (const l of live) {
      if (taken.has(l.id)) continue;
      const have = new Set([...tokens(l.name), ...tokens(l.keywords)]);
      if (!want.every((w) => have.has(w))) continue;
      const score = want.length * 10 + (category && l.category === category ? 1 : 0) - have.size * 0.01;
      const r = regionOfLink(l);
      if (!best[r] || score > best[r].score) best[r] = { link: l, score };
    }
    const got = REGIONS.map((r) => best[r]?.link).filter(Boolean);
    if (!got.length) {
      missing.push(p);
      continue;
    }
    for (const l of got) {
      taken.add(l.id);
      used.push({ product: p, id: l.id, name: l.name, store: l.store, url: l.url, region: regionOfLink(l) });
    }
    if (!best.world) pkOnly.push(p);
  }
  return { used, missing, pk_only: pkOnly };
}

/**
 * The description block: the products with their links, then the disclosure ('' when nothing is used).
 * Worldwide and Pakistani links both → two named groups; only Pakistani links → one group named "Pakistan" (a viewer
 * abroad sees at once that these stores are in Pakistan); only worldwide links → a plain list.
 */
function block(used) {
  if (!used?.length) return '';
  const row = (u) => `• ${u.name}: ${u.url}`;
  const of = (r) => used.filter((u) => regionOfLink(u) === r);
  const world = of('world');
  const pk = of('pk');
  const lines = ['🛒 Things used in this video:'];
  if (world.length && pk.length) lines.push('', '🌍 Worldwide:', ...world.map(row), '', '🇵🇰 Pakistan:', ...pk.map(row));
  else if (pk.length) lines.push('🇵🇰 Pakistan:', ...pk.map(row));
  else lines.push(...world.map(row));
  lines.push('', DISCLOSURE);
  if (used.some((u) => isAmazon(u.url))) lines.push(AMAZON_LINE);
  return lines.join('\n');
}

/** The pinned comment's shop line ('' when nothing is used) */
const pinnedLine = (used) => (used?.length ? `🛒 Everything used in this video is linked in the description (${DISCLOSURE.replace(/^Some links/, 'some links')})` : '');

/** For one video: { used, missing, block, pinned } from its script.products and the library */
async function forVideo(video, links = null) {
  const lib = links || (await getLinks());
  const products = video?.script?.products?.length ? video.script.products : video?.idea?.products || [];
  const m = match(products, lib, video?.idea?.category || '');
  return { ...m, block: block(m.used), pinned: pinnedLine(m.used) };
}

module.exports = { getLinks, saveLinks, cleanLink, match, block, pinnedLine, forVideo, tokens, isAmazon, isUrl, regionOf, regionOfLink, STORES, REGIONS, REGION_LABEL, DISCLOSURE, AMAZON_LINE, MAX_LINKS };
