'use strict';
/**
 * American units (owner 2026-12-30, the lion Short's title said "8 Kilometers": "kro" = miles and pounds everywhere).
 * Most viewers are in the USA. The research often comes back in metric, and an AI that converts in its head makes
 * mistakes, so the CODE does the maths: toUS() rewrites every metric measure in a text, deep() a whole AI answer.
 * Used on the research (steps/research.js, steps/short.js) and on what the robot writes from it. NEVER on the owner's
 * own words (own_script, ownLines, ownShort). A text that is already in US units comes back unchanged.
 */

const NUM = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const NEAR = '(?:about|around|roughly|nearly|almost|over|approximately|approx\\.?|up to|or|~|≈)?\\s*';
// "50", "50 to 80", "50-80", "50, 80 or 110": every number in front of one unit
const LIST = `${NUM}(?:(?:\\s*,\\s*${NUM})*\\s*,?\\s*(?:to|or|and|-|–)\\s*${NUM})?`;
const END = '(?![\\w²³/])';

/** [metric words, factor, singular, plural]; the first match wins, so km/h stands before km */
const UNITS = [
  ['km\\/h|kph|kmph|kmh|km per hour|kilomet(?:er|re)s? (?:per|an) hour', 0.621371, 'mph', 'mph'],
  ['m\\/s|met(?:er|re)s? per second', 2.23694, 'mph', 'mph'],
  ['km²|km2|sq\\.? ?km|square kilomet(?:er|re)s?', 0.386102, 'square mile', 'square miles'],
  ['m²|m2|square met(?:er|re)s?', 10.7639, 'square foot', 'square feet'],
  ['hectares?', 2.47105, 'acre', 'acres'],
  ['km|kms|kilomet(?:er|re)s?', 0.621371, 'mile', 'miles'],
  ['mm|millimet(?:er|re)s?', 0.0393701, 'inch', 'inches'],
  ['cm|cms|centimet(?:er|re)s?', 0.393701, 'inch', 'inches'],
  ['met(?:er|re)s?|m(?=[ -](?:long|tall|high|wide|deep|away|across|in (?:length|height))\\b)', 3.28084, 'foot', 'feet'],
  ['kg|kgs|kilos?|kilograms?|kilogrammes?', 2.20462, 'pound', 'pounds'],
  ['grams?|grammes?', 0.035274, 'ounce', 'ounces'],
  ['tonnes?|metric tons?', 1.10231, 'ton', 'tons'],
  ['ml|millilit(?:er|re)s?', 0.033814, 'fluid ounce', 'fluid ounces'],
  ['lit(?:er|re)s?', 0.264172, 'gallon', 'gallons'],
].map(([re, k, one, many]) => ({ k, one, many, re: new RegExp(`(?:\\b(an?) )?(?<![\\d.,$€£\\w])(${LIST})( (?:thousand|million|billion))?(\\s?|-)(${re})${END}`, 'gi') }));
const METRIC = 'km\\/h|kph|kmph|km per hour|kilomet(?:er|re)s?(?: (?:per|an) hour)?|km|cm|mm|m|met(?:er|re)s?|centimet(?:er|re)s?|millimet(?:er|re)s?|kg|kilos?|kilograms?|grams?|g|tonnes?|metric tons?|lit(?:er|re)s?|ml|°\\s?C|(?:degrees? )?celsius';
const US = 'mph|miles?(?: (?:per|an) hour)?|feet|foot|ft|inch(?:es)?|yards?|pounds?|lbs?|ounces?|oz|tons?|gallons?|acres?|°\\s?F|(?:degrees? )?fahrenheit';
// "110 km/h (68 mph)" → the source's own US number; "68 mph (110 km/h)" → the bracket goes
const METRIC_US = new RegExp(`(?<![\\d.,$\\w])${LIST}(?:\\s?|-)(?:${METRIC})\\s*(?:\\((?:or )?(${NEAR}${LIST}(?:\\s?|-)(?:${US}))\\)|/\\s*(${LIST}\\s?(?:${US}))\\b)`, 'gi');
const US_METRIC = new RegExp(`(\\d\\s?-?(?:${US}))\\s*\\(${NEAR}${LIST}(?:\\s?|-)(?:${METRIC})\\)`, 'gi');
// a difference ("2°C warmer", "by 5 °C") is not a temperature: left alone
const TEMP = new RegExp(`(?<!\\bby )(?<![\\d.,\\w])(minus |[-−])?(${NUM})(?:(\\s*(?:to|or|and|-|–)\\s*)(minus |[-−])?(${NUM}))?\\s?(°\\s?C|degrees? (?:celsius|centigrade|C))\\b(?!\\s*(?:warmer|colder|cooler|hotter|higher|lower|above|below|more|less|rise|drop|difference|change|increase))`, 'gi');

const val = (s) => Number(String(s).replace(/,/g, ''));
/** Rounded the way a person says it: 8 km = 5 miles, 110 km/h = 68 mph, 190 kg = 420 pounds, 389 km/h = 242 mph */
function nice(src, v) {
  if (v >= 10) {
    const digits = String(src).replace(/[.,]/g, '').replace(/^0+|0+$/g, '').length;
    const step = 10 ** Math.max(0, Math.floor(Math.log10(v)) + 1 - (digits >= 3 ? 3 : 2));
    return Math.round(v / step) * step;
  }
  const half = Math.round(v * 2) / 2;
  if (half && Math.abs(half - v) / v < 0.04) return half;
  return Math.round(v * 10) / 10 || Math.round(v * 100) / 100;
}
const show = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
/** The new unit is written like the old one: "110 KM/H" on screen → "68 MPH", "8 Kilometers" in a title → "5 Miles" */
const likeOld = (unit, word) => {
  if (/[A-Z]{2}/.test(unit) && unit === unit.toUpperCase()) return word.toUpperCase();
  return /^[A-Z][a-z]/.test(unit) && word !== 'mph' ? word.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : word;
};

/** One text: every metric measure → US */
function toUS(text) {
  let t = String(text ?? '');
  if (!/\d/.test(t)) return t;
  t = t.replace(METRIC_US, (m, inner, slash) => (inner || slash).replace(/(\d)\s?lbs?$/i, '$1 pounds').replace(/(\d)\s?ft$/i, '$1 feet').replace(/(\d)\s?oz$/i, '$1 ounces')).replace(US_METRIC, '$1');
  for (const u of UNITS) {
    t = t.replace(u.re, (m, a, list, big, sep, unit) => {
      const nums = list.match(new RegExp(NUM, 'g'));
      let { k, one, many } = u;
      const top = big ? 1 : Math.max(...nums.map(val)) * k;
      if (one === 'inch' && top >= 36) [k, one, many] = [k / 12, 'foot', 'feet'];
      if (one === 'ounce' && top >= 16) [k, one, many] = [k / 16, 'pound', 'pounds'];
      if (one === 'gallon' && top < 1) [k, one, many] = [k * 4, 'quart', 'quarts'];
      let last = 0;
      const out = list.replace(new RegExp(NUM, 'g'), (x, at) => {
        // "In 2019, 50 or 80 km/h": a year in front of the list stays a year
        if (/^(?:19|20)\d\d$/.test(x) && nums.length > 1 && at + x.length < list.length) return x;
        last = nice(x, val(x) * k);
        return show(last);
      });
      const word = sep === '-' || (nums.length === 1 && last === 1 && !big) ? one : many;
      const article = a ? `${/^(?:8|11(?!\d)|18(?!\d))/.test(out) ? (a[0] === 'A' ? 'An' : 'an') : a[0]} ` : ''; // "an 8-kilometer" → "a 5-mile"
      return `${article}${out}${big || ''}${sep === '-' ? '-' : ' '}${likeOld(unit, word)}`;
    });
  }
  return t.replace(TEMP, (m, s1, a, mid, s2, b, unit) => {
    const f = (sign, x) => {
      const n = Math.round((sign ? -1 : 1) * val(x) * 1.8 + 32);
      return n < 0 ? `${/minus/i.test(sign || '') ? 'minus ' : '-'}${-n}` : String(n);
    };
    return `${f(s1, a)}${b ? `${mid}${f(s2, b)}` : ''}${unit.includes('°') ? '°F' : ' degrees Fahrenheit'}`;
  });
}

const SKIP = new Set(['source', 'sources', 'url', 'id', 'line', 'from', 'to']);
/** A whole AI answer (objects, lists, texts); links and ids stay. "versus" numbers follow their text. */
function deep(x, key = '') {
  if (typeof x === 'string') return SKIP.has(key) ? x : toUS(x);
  if (Array.isArray(x)) return x.map((y) => deep(y, key));
  if (!x || typeof x !== 'object') return x;
  const out = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, SKIP.has(k) ? v : deep(v, k)]));
  if (typeof x.value === 'string' && 'num' in x && out.value !== x.value) out.num = val((out.value.match(new RegExp(NUM)) || [x.num])[0]);
  return out;
}

module.exports = { toUS, deep };
