'use strict';
/**
 * tools/check.js ka hissa (Hacky Tips, 2026-12-21; malik: "title description baki langauge mai bhi"): doosri zubanon ke
 * title + description. Bina keys, bina net. Akela bhi chalta hai: MOCK=1 node tools/check-langs.js
 */
process.env.MOCK = process.env.MOCK || '1';
const T = require('../worker/lib/seotext');
const Keep = require('../worker/lib/seokeep');
const { translateSeo } = require('../worker/steps/seo');

const fail = (what) => (msg) => {
  throw new Error(`${what}: ${msg}`);
};

async function all() {
  const F = fail('langs');
  if (Object.keys(T.TR_LANGS).join() !== 'es,pt,hi,ar,id') F(`zubanein: ${Object.keys(T.TR_LANGS)}`);
  // AI ka jawab: ar ghalat likhai, pt khaali, id ka title nahi
  let asked = '';
  const ask = async ({ kind, prompt }) => {
    asked = `${kind}|${prompt}`;
    return { data: {
      es: { titles: ['5 trucos de cocina', 'Trucos rapidos', 'Cocina facil'], description: 'Trucos sencillos.\nPrueba uno hoy.' },
      hi: { titles: ['रसोई के 5 टिप्स'], description: 'आसान टिप्स।' },
      ar: { titles: ['Kitchen tricks'], description: 'x' },
      pt: {},
      id: { description: 'tanpa judul' },
    } };
  };
  const tr = await translateSeo({ titles: ['5 Kitchen Hacks', 'Quick Tricks', 'Easy Kitchen'], d: { description: 'Simple tricks.\nTry one today.' }, ask });
  if (!asked.startsWith('seotr|') || !asked.includes('Spanish (es)') || !asked.includes('Indonesian (id)') || !asked.includes('"5 Kitchen Hacks"') || !asked.includes('Try one today')) F('sawal mein zubanein / titles / description nahi');
  if (Object.keys(tr).join() !== 'es,hi,ar') F(`tarjuma: ${Object.keys(tr)}`);
  const video = { id: 'x', script: { lines: [], chapters: [] }, render: {}, visuals: {} };
  const settings = { channel: { name: 'Hacky Tips', url: 'https://www.youtube.com/@hackytips' } };
  const out = T.translations({ d: { tr, hashtags: ['#lifehacks'] }, video, settings });
  if (Object.keys(out).join() !== 'es,hi') F(`lagi zubanein: ${Object.keys(out)} (Arabi likhai ke baghair ar nahi lagni chahiye)`);
  if (out.es.title !== '5 trucos de cocina' || out.es.titles[1] !== 'Trucos rapidos' || !/^Trucos sencillos\./.test(out.es.description) || !out.es.description.includes('#lifehacks')) F(`es: ${JSON.stringify(out.es)}`);
  // dobara render par AI ke baghair: tarjuma seo.ai mein yaad
  const seo = { titles: ['a'], description: 'b' };
  Keep.stamp(seo, { d: { description: 'b', tr }, video });
  if (!seo.ai.tr?.es?.titles?.length) F('tarjuma seo.ai mein yaad nahi');
  // AI ne kuch na diya: null (sirf English)
  if ((await translateSeo({ titles: ['a'], d: {}, ask: async () => ({ data: {} }) })) !== null) F('khaali jawab par null nahi');
  console.log('langs: 5 zubanon (es, pt, hi, ar, id) ke title + description, ghalat likhai / khaali zuban nahi lagti, chuna hua title, dobara render par yaad');
}

module.exports = { all };

if (require.main === module) {
  all().then(() => console.log('CHECK-LANGS OK'), (e) => {
    console.error('FAIL', e.message);
    process.exit(1);
  });
}
