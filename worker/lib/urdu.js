'use strict';
/**
 * urdu.js — awaaz ke liye Urdu text ki safai. ElevenLabs hindse (1313) aur English huroof ghalat parhta hai,
 * is liye script ka text_ur sirf Urdu huroof mein hona chahiye. AI phir bhi kabhi hindse chhor deta hai:
 * spellNumbers() unhein Urdu lafzon mein badal deta hai (1313 → تیرہ سو تیرہ, 50,000 → پچاس ہزار).
 */

const ONES = (
  'صفر ایک دو تین چار پانچ چھ سات آٹھ نو دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس ' +
  'بیس اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس اڑتیس انتالیس ' +
  'چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس پچاس اکاون باون ترپن چوون پچپن چھپن ستاون اٹھاون انسٹھ ' +
  'ساٹھ اکسٹھ باسٹھ ترسٹھ چونسٹھ پینسٹھ چھیاسٹھ سڑسٹھ اڑسٹھ انہتر ستر اکہتر بہتر تہتر چوہتر پچھتر چھہتر ستتر اٹھہتر اناسی ' +
  'اسی اکیاسی بیاسی تراسی چوراسی پچاسی چھیاسی ستاسی اٹھاسی نواسی نوے اکانوے بانوے ترانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے ننانوے'
).split(' ');

/** 0 … 999,999,999,999 → Urdu lafz (lakh / crore / arab ka nizam) */
function urduNumber(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (n < 100) return ONES[n];
  const parts = [];
  const step = (size, word) => {
    if (n >= size) {
      parts.push(`${urduNumber(Math.floor(n / size))} ${word}`);
      n %= size;
    }
  };
  step(1e9, 'ارب');
  step(1e7, 'کروڑ');
  step(1e5, 'لاکھ');
  step(1e3, 'ہزار');
  step(100, 'سو');
  if (n) parts.push(ONES[n]);
  return parts.join(' ');
}

/** Saal / 1100–1999 aise parhe jate hain: 1313 → تیرہ سو تیرہ, 1947 → انیس سو سینتالیس */
const yearStyle = (n) => (n >= 1100 && n <= 1999 ? `${ONES[Math.floor(n / 100)]} سو${n % 100 ? ` ${ONES[n % 100]}` : ''}` : urduNumber(n));

const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const toAscii = (s) => String(s).replace(/[۰-۹]/g, (d) => URDU_DIGITS.indexOf(d)).replace(/[٠-٩]/g, (d) => ARABIC_DIGITS.indexOf(d));

/** Text ke sab hindse Urdu lafzon mein: 50,000 · 2.5 · 15% · 1313 · ۱۹۴۷ */
function spellNumbers(text) {
  return toAscii(text)
    .replace(/(\d[\d,٬]*)(?:[.٫](\d+))?\s*(%|٪)?/g, (_, int, frac, pct) => {
      const digits = int.replace(/[,٬]/g, '');
      const n = Number(digits);
      let out = digits.length === 4 && !/[,٬]/.test(int) && !frac ? yearStyle(n) : urduNumber(n);
      if (frac) out += ` اعشاریہ ${[...frac].map((d) => ONES[Number(d)]).join(' ')}`;
      if (pct) out += ' فیصد';
      return `${out} `;
    })
    .replace(/ +([،۔؟!,.])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const hasLatin = (s) => /[A-Za-z]/.test(String(s || ''));
const hasDigits = (s) => /[0-9۰-۹٠-٩]/.test(String(s || ''));

module.exports = { urduNumber, spellNumbers, hasLatin, hasDigits };
