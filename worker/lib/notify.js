'use strict';
/**
 * notify.js — phone par message (Telegram bot). Keys na hon to chup rehta hai; dashboard par sab waise bhi dikhta hai.
 * Setup: @BotFather se bot banao → bot token; bot ko message karo → chat id; dono dashboard ke Settings → Keys mein (docs/SETUP.md).
 */
const { ENV, MOCK, fetchRetry, log } = require('./core');
const { isShort } = require('./state');

const on = () => Boolean(ENV.TELEGRAM_BOT_TOKEN && ENV.TELEGRAM_CHAT_ID) && !MOCK;
const esc = (s) => String(s ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);

async function telegram(text, photoUrl) {
  if (!on()) return false;
  // GitHub storage ke links "/gh/…" hote hain: Telegram ko poora pata chahiye (APP_URL na ho to tasveer ke baghair)
  if (photoUrl && photoUrl.startsWith('/')) photoUrl = ENV.APP_URL ? `${ENV.APP_URL.replace(/\/+$/, '')}${photoUrl}` : '';
  try {
    const base = `https://api.telegram.org/bot${ENV.TELEGRAM_BOT_TOKEN}`;
    const body = photoUrl
      ? { chat_id: ENV.TELEGRAM_CHAT_ID, photo: photoUrl, caption: text.slice(0, 1000), parse_mode: 'HTML' }
      : { chat_id: ENV.TELEGRAM_CHAT_ID, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true };
    const res = await fetchRetry(`${base}/${photoUrl ? 'sendPhoto' : 'sendMessage'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 'Telegram', 2);
    if (!res.ok) log('telegram', res.status);
    return res.ok;
  } catch (e) {
    log('telegram', e.message);
    return false;
  }
}

const appLink = () => (ENV.APP_URL ? `\n<a href="${ENV.APP_URL}">Dashboard kholein</a>` : '');
/** "2026-12-21" → "Mon, Dec 21" (upload ka din) */
const uploadDay = (date) => {
  try {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  } catch {
    return String(date || '');
  }
};

// Akeli Short (record par kind: 'short'): "aaj ki video" nahi, is liye us ka apna message
const shortReady = (v) => `✅ <b>Short tayar hai</b>\n${esc(v.seo?.titles?.[0] || v.idea?.title_roman || '')}\n${v.render?.duration || 0} sec · awaaz ke ${v.audio?.chars || 0} characters\n\nDashboard se MP4 download karein, title aur description copy kar ke YouTube par daalein.${appLink()}`;

// SEO ka AI sawal nakam hua tha (steps/seo.js makeSeo fallback): titles aur description sirf script se — dashboard bhi yahi kehta hai
const noAiSeo = (v) => (v?.seo?.by === 'fallback' ? '\n\n⚠️ SEO AI ke baghair bana (sirf script se). Approve se pehle "Redo SEO" dabayein.' : '');

const messages = {
  ready: (v) => (isShort(v) ? shortReady(v) : `✅ <b>Aaj ki video tayar hai</b>\n${esc(v.seo?.titles?.[0] || v.idea?.title_roman || '')}\n${esc(v.idea?.category || '')} · ${Math.round((v.render?.duration || 0) / 60)} min · ${v.render?.shorts?.length || 0} Shorts${v.render?.silent?.length ? `\n\n<b>KHABARDAR:</b> ${esc(v.render.silent.join(', '))} ki awaaz render mein nahi lagi (sirf music). Upload se pehle "Re-render video" dabayein (muft).` : ''}${noAiSeo(v)}\n\nDekh kar "Theek hai" dabayein.${appLink()}`),
  failed: (v, step, err) => `❌ <b>${isShort(v) ? 'Short' : 'Video'} ruk gayi</b> (${esc(step)})\n${esc(v?.idea?.title_roman || v?.id || '')}\n${esc(String(err).slice(0, 300))}\n\nDashboard par "Dobara chalao" dabayein.${appLink()}`,
  published: (v) => `🚀 <b>Upload ho gayi</b>\n${esc(v.seo?.titles?.[v.seo?.chosen_title || 0] || '')}\n${esc(v.youtube?.url || '')}`,
  kit: (v) => `📦 <b>Upload kit tayar</b> (haath se upload)\n${esc(v.seo?.titles?.[v.seo?.chosen_title || 0] || '')}\nDashboard se MP4 download karein aur YouTube Studio mein daalein.${appLink()}`,
  info: (t) => `ℹ️ ${esc(t)}${appLink()}`,
  // Script ban gayi, awaaz se PEHLE malik ki manzoori (Contract 3): koi paisa abhi nahi laga
  review: (v, c = {}) => `📝 <b>Script tayyar hai — approve karein</b>\n${esc(v.idea?.title_roman || v.script?.title_working || v.id)}\n${isShort(v) ? 'Short' : `Upload: ${esc(uploadDay(v.date))}`} · ${(v.script?.lines || []).length} lines${c.chars ? ` · awaaz ke ≈ ${Number(c.chars).toLocaleString('en-US')} characters${c.usd ? ` (≈ $${c.usd})` : ''}` : ''}\n\nDashboard par har line parh kar "Approve script" dabayein. Approve ke baad hi awaaz banegi.${appLink()}`,
  // Upload ka din aa gaya aur script abhi bhi manzoori ke intezar mein (roz ka run, din mein ek dafa)
  review_reminder: (v) => `⏰ <b>Aaj upload ka din hai — script abhi approve nahi hui</b>\n${esc(v.idea?.title_roman || v.id)}\n\n"Approve script" dabate hi video banni shuru ho jayegi (taqreeban 1–2 ghante).${appLink()}`,
};

// MOCK (laptop / check): message bheja nahi jata, yahan rakha jata hai (aakhri 50) — tools/check-flow.js dekhta hai ke
// sahi waqt par sahi message bana ("Script tayyar hai — approve karein")
const outbox = [];
// tasveer: video ka thumbnail; akeli Short ka thumbnail nahi banta, us ka ek frame
const notify = (kind, ...a) => {
  const text = messages[kind] ? messages[kind](...a) : String(a[0] || '');
  if (MOCK) {
    outbox.push({ kind, text, at: new Date().toISOString() });
    if (outbox.length > 50) outbox.shift();
  }
  return telegram(text, kind === 'ready' ? a[0]?.seo?.thumbnails?.[0]?.url || (isShort(a[0]) ? a[0]?.render?.frames?.[0] : undefined) : undefined);
};

module.exports = { notify, telegram, on, outbox };
module.exports.messages = messages; // tools/check.js (renderPreflight: "ready" mein khamosh lines)
