'use strict';
/**
 * uploadkit.js — ek video ko YouTube Studio mein upload karne ka poora naqsha, tarteeb se: "file download karein" se
 * "publish ke baad" tak, aur channel ki ek dafa wali settings. Pure function: na net, na database.
 *
 *   uploadGuide(video, settings, { now }) → { v, video_id, ready, why, can, groups[], steps[], legacy, ticks, left }
 *
 * Guide wohi kehti hai jo channel ABHI kar sakta hai (can): naye channel ke paas "Advanced features" nahi hote, is
 * liye comment pin, thumbnail ka A/B test, Shorts ka Related video aur doosri zuban ka title tab tak nahi dikhte jab
 * tak owner ek dafa "Advanced features are on" par tick na kar de; apna thumbnail phone verify ke baad lagta hai.
 *
 * Har qadam:
 *   id       kabhi nahi badalta (tick isi se yaad rehta hai)
 *   group    GROUPS ki id (Studio ke safhon ki tarteeb)
 *   title    chhota, English
 *   hint     ek line, saada Roman Urdu: kya chunna hai aur kyun
 *   items    [{ kind: 'copy', label, text } | { kind: 'file', label, url, name } | { kind: 'link', label, url } |
 *             { kind: 'pick', label, text }]  — copy = paste karne ka lafz ba lafz matn, pick = Studio mein chunne wala option
 *   save     tick kahan yaad rehta hai:
 *              'browser'  → localStorage "dx-kit-<videoId>" (wohi purani jagah; ab us mein qadam ki ids ki list)
 *              'settings' → settings.youtube.setup_done (ids ki list; PUT /api/settings) — channel ki ek dafa wali settings
 *              'auto'     → `done` server se aata hai (video ka link save hua, Short "Mark done" hua, handle likha gaya)
 *   done     sirf 'settings' aur 'auto' wale qadmon par
 *   src      YouTube ke woh safhe jin se is qadam ki baat li gayi (dashboard ke apne qadmon par khaali)
 *   once     channel ki ek dafa wali setting · optional: na karein to bhi upload poora hai · missing: file / matn nahi (wajah)
 *
 * YouTube ke baare mein har baat YouTube ke apne safhon se hai (2026-12-14 ko parhe gaye; har qadam ke `src` mein).
 * Wild IQ (English animal facts; 2026-12-22 life hacks se badla): zuban English, category Pets & Animals (15); description
 * mein malik ke shop links hon to "Paid promotion" ka qadam (answer/154235: "commercial relationships"; affiliate link
 * ka naam us safhe par nahi, is liye hint yahi kehta hai); AI se bani asli jaisi tasveer / clip par AI use = Yes
 * (answer/14328491); description ke links Advanced features ke baad click hote hain, Shorts ke kabhi nahi (answer/13748639).
 * Kisi hint mein views ya rank ka wada nahi: sirf yeh ke kya karna hai aur YouTube us ke baare mein kya kehta hai.
 */
const { pkParts, fmtDate, addDays, dayShortTimes } = require('./core');
const { PLAYLISTS, playlistOf } = require('./categories');

const GUIDE_V = 1;
const STUDIO = 'https://studio.youtube.com';
const H = (...ids) => ids.map((n) => `https://support.google.com/youtube/answer/${n}`);

const GROUPS = [
  { id: 'setup', title: 'Channel setup (one time)' },
  { id: 'upload', title: 'Upload' },
  { id: 'details', title: 'Details' },
  { id: 'more', title: 'Details → Show more' },
  { id: 'elements', title: 'Video elements' },
  { id: 'visibility', title: 'Checks and visibility' },
  { id: 'after', title: 'After publishing' },
  { id: 'shorts', title: 'Shorts' },
];

/** Purani checklist ki 7 lines (public/video.js, tick = line ka number) → naye qadmon ki ids */
const LEGACY = { 0: ['file'], 1: ['studio'], 2: ['title', 'description', 'tags'], 3: ['thumbnail', 'captions'], 4: ['playlist', 'audience', 'language'], 5: ['visibility'], 6: ['pin'] };

const LANGS = require('./seotext').TR_LANGS; // 2026-12-21: Spanish, Portuguese, Hindi, Arabic, Indonesian

const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const has = (s) => Boolean(one(s));
const wordsOf =(s) => one(s).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const ampm = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return Number.isFinite(h) ? `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}` : '';
};
const minutes = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : 0;
};
/** PKT ki tareekh + waqt guzar chuka? (p = pkParts(now)) */
const isPast = (date, time, p) => !date || date < p.date || (date === p.date && p.hour * 60 + p.minute >= minutes(time));
const copy = (label, text) => ({ kind: 'copy', label, text: String(text ?? '') });
const file = (label, url, name) => ({ kind: 'file', label, url, name });
const link = (label, url) => ({ kind: 'link', label, url });
const pick = (label, text) => ({ kind: 'pick', label, text });

/**
 * Ek Short ka qadam. ("Short only" wali video bhi isi se apna qadam bana sakti hai: wohi baatein, wohi lafz.)
 * done = record se (POST /api/videos/:id/manual-done { kind: 'short', index }).
 * related = lambi video ka title (Short ke player mein us ka link "Related video" se lagta hai).
 */
function shortStep({ index = 0, url, title, description, duration = 0, done = false, when = '', related = '', deleted = false, tags = '', altered = null }) {
  const n = index + 1;
  const long = Number(duration) > 60;
  return {
    id: `short-${n}`,
    group: 'shorts',
    title: `Short ${n}${when ? ` · ${when}` : ''}`,
    hint: `Lambi video ki tarah CREATE → Upload videos se upload karein.${related ? ' Related video lambi video ke public hone ke baad lagta hai; Short ki description ka link click nahi hota.' : ''}${long ? ' Yeh Short 1 minute se lamba hai: is par copyright claim aaye to YouTube ise block kar deta hai.' : ''}`,
    items: [
      url ? file(`Download Short ${n}`, url, `short-${n}.mp4`) : null,
      copy('Title', title),
      copy('Description', description),
      tags ? copy('Tags', tags) : null,
      pick('Thumbnail', 'Chhor dein (Shorts mein frame khud lagta hai)'),
      pick('Playlists', 'Koi nahi — playlist sirf lambi videos ki'),
      pick('Audience', 'No, it\'s not made for kids'),
      altered === null ? null : pick('Show more → AI use / Altered content', altered ? 'Yes' : 'No'),
      pick('Show more → Shorts remixing', 'Allow only audio remixing'),
      related ? pick('Video elements → Related video', related) : null,
      pick('Visibility', 'Public → Publish'),
    ].filter(Boolean),
    save: 'auto',
    done: Boolean(done),
    index,
    src: H(12779649, ...(related ? [14075157, 13748639] : []), ...(long ? [15424877] : [])),
    ...(url ? {} : { missing: deleted ? 'Short file deleted (Storage)' : 'No Short file (test mode)' }),
  };
}

/**
 * Channel ki ek dafa wali settings (YouTube Studio mein ek hi dafa, har video par nahi). Video ke baghair bhi chalti hai:
 * Settings → Publishing ka "YouTube channel setup (one time)" card isi se banta hai (/api/state → channel_setup), aur
 * uploadGuide inhi qadmon ko apne sab se pehle hisse "setup" mein rakhta hai (wohi shakal, wohi tarteeb). Tick: settings.
 * youtube.setup_done (ch-handle ka "done" Settings → Channel ke handle se). ch-phone / ch-advanced ka tick hi batata hai
 * ke video ki guide kya kahe (apna thumbnail, pin, A/B test, doosri zuban ka title, Shorts ka Related video).
 */
function channelSetup(settings) {
  const st = settings || {};
  const setupDone = new Set(Array.isArray(st.youtube?.setup_done) ? st.youtube.setup_done : []);
  const steps = [];
  const once = (id, heading, hint, items = [], extra = {}) => steps.push({ id, group: 'setup', title: heading, hint, items: items.filter(Boolean), save: 'settings', src: [], once: true, done: setupDone.has(id), ...extra }); // tarteeb wohi jo pehle uploadGuide ke andar thi
  once('ch-handle', 'Channel handle in the dashboard', 'Dashboard → Settings → Channel mein apna YouTube handle (@…) likhein: har description mein Subscribe ka link isi se banta hai.', [], { save: 'auto', done: Boolean(one(st.channel?.handle)) });
  once('ch-phone', 'Verify your phone number', 'Is ke baad hi apna thumbnail lagta hai aur 15 minute se lambi video upload hoti hai. Code SMS ya call se aata hai; ho jaye to yahan tick kar dein.', [link('Open YouTube Studio', STUDIO), pick('Settings → Channel → Feature eligibility → Intermediate features', 'VERIFY PHONE NUMBER')], { src: H(9891124, 171664) });
  once('ch-advanced', 'Advanced features are on', 'Naye channel ko yeh baad mein milte hain (ID ya video ki tasdeeq se, ya channel ki history se). Jab mil jayen tab yahan tick karein: description ke links ka click hona, comment pin, thumbnail ka A/B test aur Shorts ka Related video tabhi chalte hain.', [pick('Settings → Channel → Feature eligibility → Advanced features', 'Verify with ID or video (or wait for channel history)')], { src: H(9890437, 9891124, 13748639) });
  once('ch-audience', 'Channel audience: not made for kids', "Yeh videos aam logon ke liye hain, khaas bachon ke liye nahi. Made for kids par comments, end screen aur bell band ho jate hain.", [pick('Settings → Channel → Advanced settings → Audience', "No, set this channel as not made for kids. I almost never upload content that's made for kids.")], { src: H(9527654, 9528076) });
  once('ch-defaults', 'Upload defaults', 'Studio → Settings → Upload defaults mein yeh ek dafa rakh dein: computer ke browser se upload hone wali har video par yeh khud aa jate hain.', [pick('Video language', 'English'), pick('Category', 'Pets & Animals'), pick('Comments', 'On'), pick('Comment moderation', 'Basic')], { src: H(2660027, 4409780) });
  once('ch-country', 'Channel country', 'Apna mulk chunein: YouTube Partner Program (kamai) ki ahliyat isi setting ke mulk se dekhi jati hai.', [pick('Settings → Channel → Basic info → Country/region', 'Your own country (Pakistan)')], { src: H(2976814) });
  return steps;
}

/**
 * Poora naqsha. `now` (Date ya ISO) sirf is liye ke jis "Schedule" ka waqt guzar chuka ho wahan "abhi" likha jaye.
 */
function uploadGuide(video, settings, opts = {}) {
  const v = video || {};
  const st = settings || {};
  const seo = v.seo || {};
  const r = v.render || {};
  const yt = v.youtube || {};
  const sched = st.schedule || {};
  const setupDone = new Set(Array.isArray(st.youtube?.setup_done) ? st.youtube.setup_done : []);
  // Naya channel yeh do cheezein baad mein pata hai, is liye guide wohi kehti hai jo channel abhi kar sakta hai:
  //   phone verify (tick "ch-phone")      → apna thumbnail lag sakta hai
  //   Advanced features (tick "ch-advanced") → comment pin, chapters, thumbnail ka A/B test, Shorts ka Related video,
  //                                            doosri zuban ka title (in ke qadam tick ke baad hi aate hain)
  const can = { custom_thumbnail: setupDone.has('ch-phone'), advanced: setupDone.has('ch-advanced') };
  const out = { v: GUIDE_V, video_id: v.id || '', ready: false, why: '', can, groups: [], steps: [], legacy: LEGACY, ticks: { browser: `dx-kit-${v.id || ''}`, settings: 'youtube.setup_done' }, left: { setup: 0 } };
  const titles = (Array.isArray(seo.titles) ? seo.titles : []).map(one).filter(Boolean);
  if (!titles.length) return { ...out, why: 'Is video ke title aur description abhi bane nahi.' };

  const title = titles[seo.chosen_title || 0] || titles[0];
  const thumbs = (seo.thumbnails || []).filter((t) => t?.url);
  const thumb = seo.thumbnails?.[seo.chosen_thumb || 0]?.url ? seo.thumbnails[seo.chosen_thumb || 0] : thumbs[0];
  const gone = Boolean(v.files_deleted_at);
  // Akeli Short ("Short only", steps/short.js): record par kind 'short', render.final_url khaali, render.shorts[0] = wohi
  // Short, seo.titles[0] / seo.description = us ka title aur description. Us ke qadam kam hain (thumbnail, subtitles ki
  // file, end screen, A/B test aur "Shorts" ka hissa nahi) aur woh schedule se bahar hai.
  const solo = v.kind === 'short' || r.kind === 'short';
  const clip = (solo && r.shorts?.[0]) || {};
  const p = pkParts(opts.now ? new Date(opts.now) : new Date());
  const at = sched.video_time || '19:00';
  const passed = isPast(v.date, at, p);
  // title ke hint mein "log yeh likhte hain" sirf tab, jab phrase waqai YouTube ke suggestions se aaya ho aur title mein maujood ho
  const main = one(seo.search_terms?.main);
  const inTitle = wordsOf(title);
  const typed = Boolean(main) && seo.search_terms?.from === 'youtube' && wordsOf(main).every((w) => inTitle.includes(w));
  // AI se bani tasveer / clip video ke ANDAR ho (thumbnail nahi) ya owner ne Settings mein label on rakha ho → Yes.
  // YouTube: "realistic" AI cheez batani hai ("Generates a realistic scene that didn't actually occur"); is channel ki
  // AI tasveerein aur clips asli ghar / haath jaisi banti hain (Contract 2: ai: true, credit 'AI image'): un par Yes.
  // AI awaaz (text to speech) aur AI se likhi script batani zaroori nahi.
  const aiPictures = (v.visuals?.lines || []).some((l) => [l, ...(l?.shots || [])].some((s) => s && (s.ai === true || s.source === 'fal' || /cloudflare|flux/i.test(String(s.source || '')) || /^ai image$/i.test(String(s.credit || '')))));
  const altered = Boolean(st.video?.synthetic_label) || aiPictures;

  const steps = [];
  const add = (group, id, heading, hint, items = [], extra = {}) => steps.push({ id, group, title: heading, hint, items: items.filter(Boolean), save: 'browser', src: [], ...extra });

  // ---- channel ki ek dafa wali settings (tick ke baad dobara nahi dikhti): channelSetup — Settings → Publishing bhi yahi dikhata hai
  steps.push(...channelSetup(st));

  // ---- upload
  const fileUrl = solo ? clip.url : r.final_url;
  add('upload', 'file', solo ? 'Download the Short' : 'Download the video', 'File computer par utaar lein; YouTube par yahi file jati hai.', [fileUrl ? file(solo ? 'Download Short' : `Download MP4${r.size_mb ? ` (${r.size_mb} MB)` : ''}`, fileUrl, solo ? 'short-1.mp4' : 'final.mp4') : null], fileUrl ? {} : { missing: `${solo ? 'Short' : 'Video'} file ${gone ? 'deleted (Storage)' : 'not made (test mode)'}` });
  add('upload', 'studio', 'Open YouTube Studio → CREATE → Upload videos', 'Computer par Studio kholein, upar dayen CREATE → Upload videos dabayein aur utari hui file chunein. Window beech mein band ho jaye to video Private save rehti hai.', [link('Open YouTube Studio', STUDIO)], { src: H(57407) });

  // ---- details
  add('details', 'title', 'Title', typed ? `Title ke khane mein yeh paste karein. Is mein wohi lafz hain jo log YouTube par likh kar dhoondte hain: "${main}".` : 'Title ke khane mein yeh paste karein.', [copy('Title', title)], { src: H(57407, 12340300) });
  const chapters = /^00:00 /m.test(seo.description || ''); // description mein waqt ki list hai (lib/seotext.js chaptersBlock)
  add('details', 'description', 'Description', `Poori description paste karein. Pehli lines woh hain jo viewer sab se pehle dekhta hai; aakhir ke sources aur credits licence ki shart hain, unhein na hatayein.${chapters && !can.advanced ? ' Is ke waqt (00:00 …) chapters tab bante hain jab Advanced features mil jayen.' : ''}`, [has(seo.description) ? copy('Description', seo.description) : null], { src: H(57407, 12948449, ...(chapters ? [9884579] : [])), ...(has(seo.description) ? {} : { missing: 'No description' }) });
  if (!solo) add('details', 'thumbnail', 'Thumbnail', can.custom_thumbnail ? 'Thumbnail ke neeche Upload file se yeh tasveer lagayein.' : 'Pehle Channel setup mein phone number verify karein: us ke baghair YouTube apna thumbnail lagane nahi deta. Phir Thumbnail ke neeche Upload file se yeh tasveer lagayein.', [thumb ? file('Download thumbnail', thumb.url, 'thumbnail.jpg') : null], { src: H(72431, 171664), ...(thumb ? {} : { missing: 'No thumbnail' }) });
  // Playlist: channel ki paanch pakki playlists mein se, video ki category se (categories.js playlistOf; 2026-12-17). Purane
  // record par AI ka diya hua naam (har video ka alag) is se badal jata hai; jis record mein playlist hi nahi us ka qadam nahi.
  const playlist = has(seo.playlist) ? playlistOf(v.idea?.category) || one(seo.playlist) : '';
  if (playlist) add('details', 'playlist', 'Playlist', `Channel ki sirf ${PLAYLISTS.length} playlists hain; yeh video "${playlist}" mein jati hai. Pehli dafa yeh playlist na ho to isi naam se bana lein; agli dafa wohi chunein, nayi playlist na banayein.`, [copy('Playlist name', playlist)], { src: H(57407) });
  add('details', 'audience', 'Audience', 'Yeh videos aam logon ke liye hain, khaas bachon ke liye nahi, is liye No. Yes par comments, end screen aur bell band ho jate hain.', [pick('Audience', "No, it's not 'Made for Kids'"), pick('Age restriction (advanced)', 'Leave as it is')], { src: H(9527654, 9528076, 2950063) });

  // ---- details → show more (Studio ki tarteeb mein)
  add('more', 'altered', 'AI use (altered content)', altered
    ? 'Yes chunein: is video mein AI se bani tasveerein ya clips hain jo asli lagti hain. YouTube ke mutabiq sirf yeh batane se video ki pohanch ya kamai kam nahi hoti.'
    : 'No chunein: video ke andar koi AI tasveer ya AI clip nahi. AI awaaz aur AI se likhi script batani zaroori nahi. Asli jaisi AI tasveer ya clip video ke andar ho to Yes.', [pick('AI use / Altered content', altered ? 'Yes' : 'No')], { src: H(57407, 14328491) });
  if ((seo.tags || []).length) add('more', 'tags', 'Tags', 'Show more → Tags mein paste karein. YouTube ke mutabiq tags ka kaam mukhtalif hijjon ko pakarna hai, is liye in mein mauzu ke doosre hijje hain.', [copy('Tags', seo.tags.join(', '))], { src: H(57407, 146402) });
  add('more', 'language', 'Language and caption certification', 'Awaaz English hai, is liye English: YouTube isi se viewers ko un ki zuban ki videos dhoondne mein madad deta hai. Caption certification sirf America ke TV par chali cheezon ke liye hai.', [pick('Video language', 'English'), pick('Caption certification', 'Leave empty')], { src: H(6304325, 2789511) });
  add('more', 'category', 'Category', 'YouTube ke mutabiq category se viewers ko video dhoondne mein asani hoti hai. Jaanwaron ke facts wali videos ke liye Pets & Animals (category 15) munasib hai.', [pick('Category', 'Pets & Animals')], { src: H(57407) });
  add('more', 'comments', 'Comments', 'Comments On rakhein, warna pin wala comment nahi lag sakta. Basic na-munasib lagne wale comments ko rok leta hai.', [pick('Comments', 'On'), pick('Comment moderation', 'Basic')], { src: H(4409780) });
  // Shop links (malik ke affiliate links, lib/shop.js) description mein hon: Paid promotion = Yes. YouTube ka safha
  // "endorsements, or other commercial relationships" kehta hai; commission wala link wohi rishta hai.
  const shopLinks = (seo.shop?.used || []).length;
  if (shopLinks) add('more', 'paid', 'Paid promotion (shop links)', `Is description mein aap ke ${shopLinks} shop ${shopLinks === 1 ? 'link' : 'links'} hain. YouTube kehta hai: video mein endorsement ya koi commercial relationship ho to yeh Yes karein; commission wala link isi mein aata hai. Links affiliate na hon to No rehne dein.`, [pick('Show more → Paid promotion', 'Yes, my video includes branded content')], { src: H(154235, 9054257) });
  add('more', 'leave', 'Leave the rest as it is', `Show more ke baqi khane waise hi rehne dein: ${shopLinks ? '' : 'koi brand shamil nahi, '}licence Standard, aur subscribers ko nayi video ki khabar jati rahe.`, [shopLinks ? null : pick('Paid promotion', 'Off'), pick('Automatic chapters', 'Ticked'), pick('Featured places', 'As it is'), pick('Recording date and location', 'Empty'), pick('License', 'Standard YouTube license'), pick('Publish to subscriptions feed and notify subscribers', 'Ticked'), pick('Shorts remixing', 'As it is')], { optional: true, src: H(57407, 154235, 2797468, 7457584, 10623810) });

  // ---- video elements (akeli Short par nahi: us ke lafz video ke andar hi hain)
  if (!solo) {
    add('elements', 'captions', 'Subtitles (English file)', 'Yeh .srt file narration ke asli lafz aur sahi waqt deti hai; YouTube ke khud banaye subtitles ki jagah yahi lagayein (video ki zuban English rakhi ho).', r.srt_url ? [file('Download captions (.srt)', r.srt_url, 'captions-en.srt'), pick('Add subtitles', 'Upload file → With timing')] : [], { src: H(2734796, 2734698, 6373554), ...(r.srt_url ? {} : { missing: gone ? 'Captions file deleted (Storage)' : 'No captions file' }) });
    // Hindi file (2026-12-18, lib/hindi.js): wohi alfaaz Devanagari mein, Urdu file ke baad isi video par doosri zuban.
    // Sirf jab file bani ho (AI ka jawab na aaye to yeh qadam nahi aata); chahein to chhor dein.
    if (r.srt_hi_url) add('elements', 'captions-hi', 'Subtitles (Hindi file)', 'Hindustan ke viewers Urdu likhai nahi parhte: yeh wohi alfaaz Hindi (Devanagari) likhai mein hain, wohi waqt. Urdu file ke baad Subtitles mein ADD LANGUAGE se Hindi chunein, phir is file ko With timing ke saath upload karein.', [file('Download Hindi captions (.srt)', r.srt_hi_url, 'captions-hi.srt'), pick('Studio → Subtitles → this video → ADD LANGUAGE', 'Hindi'), pick('Hindi → Subtitles → ADD', 'Upload file → With timing')], { optional: true, src: H(2734796, 2734698) });
    add('elements', 'endscreen', 'End screen', 'Chahein to video ke aakhri hisse (outro) par ek video ka element (Best for viewer) aur Subscribe ka element rakh dein. Add cards chhor sakte hain.', [pick('Video', 'Best for viewer'), pick('Subscribe', 'Add')], { optional: true, src: H(6388789, 6140493) });
  }

  // ---- checks + visibility
  const longShort = solo && Number(clip.duration) > 60;
  add('visibility', 'checks', 'Checks', `Copyright check ka nateeja aane dein. Koi masla dikhaye to publish se pehle use dekh lein.${longShort ? ' Yeh Short 1 minute se lamba hai: is par copyright claim aaye to YouTube ise block kar deta hai.' : ''}`, [], { src: H(57407, ...(longShort ? [15424877] : [])) });
  if (solo) add('visibility', 'visibility', 'Visibility', 'Yeh Short schedule se bahar hai: Public chun kar jab chahein publish kar dein.', [pick('Visibility', 'Public')], { src: H(57407) });
  else add('visibility', 'visibility', 'Visibility', passed ? 'Schedule ka waqt guzar chuka hai: Public chun kar video abhi publish kar dein.' : 'Schedule chunein aur yeh tareekh, waqt aur Pakistan ka time zone dein. Us waqt tak video private rehti hai, phir khud public ho jati hai.', [pick('Visibility', passed ? 'Public' : `Schedule → ${fmtDate(v.date)} · ${ampm(at)} (Pakistan time)`)], { src: H(57407, 1270709) });
  const link0 = yt.url || (solo ? [yt.shorts?.[0]?.url, yt.shorts?.[0]?.manual_url].find((u) => /^https?:/.test(u || '')) : '') || '';
  add('visibility', 'uploaded', 'Save the YouTube link in the dashboard', 'Video ka link copy kar ke dashboard mein paste karein aur "Mark as uploaded" dabayein.', link0 ? [link('Open on YouTube', link0)] : [], { save: 'auto', done: Boolean(yt.url || (solo && (yt.shorts?.[0]?.manual_url || yt.shorts?.[0]?.video_id))) });

  // ---- publish ke baad
  // Comment likhna har channel kar sakta hai; use pin karna sirf Advanced features ke saath
  if (has(seo.pinned_comment)) add('after', 'pin', can.advanced ? 'Pin the comment' : 'Post the first comment', can.advanced ? 'Video public hone ke baad yeh comment likhein, phir us comment ke More → Pin: pin kiya hua comment sab se upar rehta hai.' : 'Video public hone ke baad yeh comment apne channel se likh dein. Ise pin karna tab mumkin hoga jab Advanced features mil jayen.', [copy('Comment', seo.pinned_comment)], { src: H(6000964) });
  for (const [code, name] of Object.entries(LANGS)) {
    const tr = seo.translations?.[code];
    if (solo || !can.advanced || !has(tr?.title)) continue; // "Multi-language features" Advanced features ki list mein hain
    add('after', `lang-${code}`, `${name} title and description`, 'YouTube ke mutabiq tarjuma shuda title aur description us zuban ke viewers ki search mein dikh sakte hain. Paste kar ke Publish dabayein.', [pick('Subtitles → this video → ADD LANGUAGE', `${name} → "Title and description" → Add`), copy(`${name} title`, (Array.isArray(tr.titles) && tr.titles[Number(seo.chosen_title) || 0]) || tr.title), has(tr.description) ? copy(`${name} description`, tr.description) : null], { optional: true, src: H(6289575, 2780526) });
  }
  // teeno thumbnails ka muqabla (A/B testing): sirf Advanced features ke saath, aur Shorts par nahi hota
  if (!solo && can.advanced && thumbs.length >= 2) add('after', 'ab-test', `A/B testing: all ${thumbs.length} thumbnails`, 'Video public hone ke baad (private video par yeh nahi hota) computer par yeh sab thumbnails dein. Titles bhi isi tarah test hote hain.', [pick('Details → Thumbnail → Experiments', 'A/B testing'), ...thumbs.map((t, i) => file(`Thumbnail ${(seo.thumbnails || []).indexOf(t) + 1 || i + 1}`, t.url, `thumbnail-${(seo.thumbnails || []).indexOf(t) + 1 || i + 1}.jpg`))], { optional: true, src: H(16391400) });
  // yeh video hamari chalti hui Short ke janwar par bani (steps/topics.js bestShort): us Short se is video ka link
  const hit = solo ? null : v.idea?.from_short;
  if (hit?.title) add('after', 'short-link', 'Link your Short to this video', `"${hit.title}" par ${hit.views} views aa chuke hain, aur yeh video usi janwar par hai. Video public hone ke baad Studio mein us Short ko kholein: Video elements → Related video → yeh video chunein, phir Save. Short dekhne wale yahan aayenge.`, [hit.url ? link('Open the Short', hit.url) : null, pick('Video elements → Related video', title)], { src: H(14075157) });
  add('after', 'day-one', 'After 24 hours: check Analytics', '24 ghante baad YouTube Analytics mein Home aur Suggested ka CTR dekhein, aur yeh ke log kin lafzon se video tak pohanche; jo lafz description mein nahi, woh add kar dein.', [], { src: H(12340300, 12948449) });

  // ---- Shorts (lambi video ke): lambi video ke BAAD (2026-12-18, malik: "schedule video sath us ka shorts ni dalna?") —
  // Short ka "Related video" link tabhi lagta hai jab poori video public ho. Settings → Schedule ke Short ke waqton par,
  // din mein shorts_per_day: pehli Short video wale din video ke baad wale waqt par (7 PM video → 9:30 PM), phir agle din.
  // Video ka waqt guzar chuka ho (video ab upload ho rahi hai) to abhi ke baad wale pehle waqt se.
  const times = (Array.isArray(sched.short_times) ? sched.short_times.filter(Boolean) : []).slice().sort((a, b) => minutes(a) - minutes(b));
  const perDay = Math.max(1, Number(sched.shorts_per_day) || times.length || 2);
  const slots = [];
  if (times.length && v.date) {
    const from = passed ? { day: p.date, min: p.hour * 60 + p.minute } : { day: v.date, min: minutes(at) };
    for (let d = 0; slots.length < (r.shorts || []).length && d < 60; d++) {
      const day = addDays(from.day, d);
      for (const t of dayShortTimes(settings, day, { longDay: day === v.date }).slice(0, perDay)) if (d > 0 || minutes(t) > from.min) slots.push({ day, t }); // lambi video ke baghair din: 9:30 PM → 7 PM (core.js)
    }
  }
  (solo ? [] : r.shorts || []).forEach((s, i) => {
    const meta = seo.shorts?.[i] || {};
    const y = yt.shorts?.[i] || {};
    const slot = slots[i]?.t || '';
    const day = slots[i]?.day || '';
    steps.push(shortStep({
      index: i,
      url: s?.url,
      title: meta.title || `${one(s?.title_roman) || `Short ${i + 1}`} #Shorts`,
      description: meta.description || 'Full video on the channel.',
      duration: s?.duration,
      done: y.manual_url || y.video_id,
      when: !slot || !day ? '' : isPast(day, slot, p) ? 'upload now' : `${fmtDate(day)} · ${ampm(slot)}`,
      related: can.advanced ? title : '', // "Related video" ka khana Advanced features ke saath milta hai
      deleted: gone,
      tags: (seo.tags || []).slice(0, 6).join(', '),
      altered,
    }));
  });

  const used = new Set(steps.map((s) => s.group));
  return { ...out, ready: true, groups: GROUPS.filter((g) => used.has(g.id)), steps, left: { setup: steps.filter((s) => s.once && !s.done).length } };
}

module.exports = { uploadGuide, channelSetup, shortStep, GUIDE_V, GROUPS, LEGACY };
