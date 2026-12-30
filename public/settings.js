'use strict';
/* Studio — Settings page (tabs: Channel, Voice, Video, Schedule, Review, Categories, Shop links, Publishing, Keys, System).
   app.js baad mein load hoti hai; uske helpers ($, esc, ico, state, api, toast, badge, saveSettings, runRobot, connState, jobActive …)
   sirf functions ke andar istemal hote hain. Headings/labels English, chhoti hints Roman Urdu. */

const SET_TABS = [['channel', 'Channel'], ['voice', 'Voice'], ['video', 'Video'], ['schedule', 'Schedule'], ['review', 'Review'], ['categories', 'Categories'], ['shop', 'Shop links'], ['publishing', 'Publishing'], ['keys', 'Keys'], ['system', 'System']];
const SET_DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const SET_DAYS_FOR = { 1: ['sat'], 2: ['wed', 'sat'], 3: ['tue', 'thu', 'sat'], 4: ['mon', 'wed', 'fri', 'sun'], 5: ['mon', 'tue', 'wed', 'thu', 'sat'], 6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], 7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] };

/* chhote builders */
const setRow = (title, about, controls) => `<div class="form-row"><div class="about"><h4>${title}</h4>${about ? `<p>${about}</p>` : ''}</div><div>${controls}</div></div>`;
const setOpt = (value, label, on) => `<option value="${value}" ${on ? 'selected' : ''}>${label}</option>`;
const setFoot = (hint, act) => `<div class="card-foot"><span class="hint">${hint}</span><button type="button" class="btn primary" data-act="${act}">Save changes</button></div>`;
const setBusyBtn = (busy, act, label, busyLabel, icon, cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner sm"></span>' : ico(icon)} ${busy ? busyLabel : label}</button>`;
/**
 * Roz ki video ka switch (Schedule tab ki pehli line): On / Paused. Dabte hi lagta hai (app.js "pause-daily"), is tab ke
 * "Save changes" ka intezaar nahi karta — Today aur Calendar ka "Resume" bhi yahi kaam karta hai.
 */
function pauseRow(d) {
  const paused = Boolean(d.settings.schedule.paused);
  const opt = (v, label, on) => `<button type="button" data-act="pause-daily" data-v="${v}" class="${on ? 'on' : ''}" aria-pressed="${on}">${label}</button>`;
  return `<div class="form-row" id="pauseRow"><div class="about"><h4>Daily video</h4><p>Video wale din robot khud video banata hai.</p></div><div>
    <div class="row"><div class="seg" role="group" aria-label="Daily video">${opt(0, 'On', !paused)}${opt(1, 'Paused', paused)}</div>${paused ? badge('warn', 'Paused') : badge('ok', 'On')}</div>
    <div class="hint">${paused ? 'Roz ki video khud nahi banegi. Robot ka baqi kaam (Shorts ka waqt, safai, stats) chalta rehta hai; "Create now" aur "Create Short" bhi chalte hain.' : '"Paused" karne par roz ki video khud nahi banti; "Create now" aur "Create Short" phir bhi chalte hain.'} Yeh foran lagta hai, Save ki zaroorat nahi.</div></div></div>`;
}

/* --------------------------------------------- Video → clips (2026-12-19) */
// Asli clips (Pexels / Pixabay) muft: key lagte hi. AI clips (fal.ai) paid: sirf mahana hadd ($) 0 se zyada ho to, aur
// har video mein ginti ki hadd tak. Kharch robot ke aakhri run tak ka (system.worker.aiclips).
const AI_MODELS = [['hailuo', 'Hailuo-02 — 6 s, $0.27 (recommended)', 0.27], ['kling', 'Kling 2.5 Turbo Pro — 5 s, $0.35', 0.35]];
function clipRows(d) {
  const c = d.settings.clips || {};
  const w = d.system?.worker || {};
  const month = Number(c.ai_month_usd) || 0;
  const perV = Number(c.ai_per_video ?? 8);
  const perS = Number(c.ai_per_short ?? 3);
  const model = AI_MODELS.find((m) => m[0] === c.ai_model) || AI_MODELS[0];
  const spent = w.aiclips && w.aiclips.month ? `Is mahine: $${Number(w.aiclips.usd || 0).toFixed(2)} (${Number(w.aiclips.clips || 0)} clips).` : '';
  const stock = w.clips?.stock ? badge('ok', 'On') : badge('', 'Key not set');
  const fal = w.clips?.fal ? (month > 0 ? badge('ok', 'On') : badge('warn', 'Off — limit $0')) : badge('', 'Key not set');
  const nums = (list, on) => list.map((n) => setOpt(n, String(n), n === on)).join('');
  return `${setRow('Real clips', 'Pexels / Pixabay ki asli chalti clips (muft). Har clip AI ki aankh se: koi chehra nahi, line se mel.', `<div class="row">${stock}</div><div class="hint">Keys: Settings → Keys → Pexels, Pixabay.</div>`)}
        ${setRow('AI clips', 'Imagination wali lines par AI tasveer se chalti clip (fal.ai, paid). Pehle hook, phir video bhar mein barabar.', `<div class="row">${fal}</div>
          <div class="field"><label for="aiMonth">Monthly limit ($)</label><input id="aiMonth" type="number" min="0" max="500" step="1" value="${esc(String(month))}"></div>
          <div class="field"><label for="aiPerVideo">Per long video</label><select id="aiPerVideo">${nums([0, 4, 6, 8, 10, 12, 16], perV)}</select></div>
          <div class="field"><label for="aiPerShort">Per Short</label><select id="aiPerShort">${nums([0, 2, 3, 4, 6], perS)}</select></div>
          <div class="field"><label for="aiModel">Model</label><select id="aiModel">${AI_MODELS.map((m) => setOpt(m[0], m[1], m === model)).join('')}</select></div>
          <div class="hint">Ek lambi video par zyada se zyada ≈ $${(perV * model[2]).toFixed(2)}, ek Short par ≈ $${(perS * model[2]).toFixed(2)}. Hadd poori ho to baqi lines par tasveer. ${spent}</div>`)}`;
}

const SET_VIEW = {
  /* ------------------------------------------------------- Channel */
  channel(d) {
    const c = d.settings.channel;
    // #t=<sec>: ruki hui tasveer design wali ho (pehla frame kaala hota hai)
    const player = (url, empty, at = 0) => `<div class="player">${url ? `<video src="${esc(url)}#t=${at}" controls preload="metadata" onended="this.currentTime=${at}"></video>` : `<span>${empty}</span>`}</div>`;
    return `
    <section class="card">
      <div class="card-head"><div><h3>Channel profile</h3><div class="desc">Naam, tagline aur logo — intro, outro aur description mein lagte hain.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${setRow('Name &amp; tagline', 'Intro aur video ke kone mein dikhta hai.', `<div class="grid2">
          <div class="field"><label for="chName">Channel name</label><input id="chName" value="${esc(c.name)}"></div>
          <div class="field"><label for="chTag">Tagline</label><input id="chTag" value="${esc(c.tagline)}"></div></div>`)}
        ${setRow('YouTube handle', 'Description mein channel ka link banta hai.', `<div class="field"><label for="chHandle">Handle</label><input id="chHandle" placeholder="@WildIQ" value="${esc(c.handle)}"></div>`)}
        ${setRow('End screen line', 'Video ke aakhir mein outro par likha aata hai.', `<div class="field"><label for="chTease">Line</label><input id="chTease" value="${esc(c.end_tease)}"></div>`)}
        ${setRow('Logo', 'Square PNG ya SVG, 4 MB tak.', `<div class="row logo-row">
          <img class="logo-prev" src="${esc(c.logo_url || '/logo.jpg')}" alt="Channel logo">
          <div><label class="btn">${ico('upload')} Upload logo<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-upload="logo" hidden></label>
          <div class="hint">Logo badalne ke baad neeche "Rebuild intro &amp; outro" dabayein.</div></div></div>`)}
      </div></div>
      ${setFoot('Sirf naam, tagline, handle aur end line save hoti hain; logo upload hote hi lag jata hai.', 'save-channel')}
    </section>
    <section class="card">
      <div class="card-head"><div><h3>Intro &amp; outro</h3><div class="desc">Har video ke shuru aur aakhir mein lagte hain. Robot logo aur naam se khud banata hai. Shorts ka end card bhi yahi button banata hai.</div></div>
        ${setBusyBtn(jobActive('brand'), 'run-brand', 'Rebuild intro &amp; outro', 'Rebuilding…', 'redo')}</div>
      <div class="card-body"><div class="grid2">
        <div class="stack sm"><h4>Intro (4 sec)</h4>${player(c.intro_url, 'Abhi nahi bana — pehli video ke saath khud ban jayega', 3.6)}
          <div class="row"><label class="btn sm">${ico('upload', 'sm')} Upload intro.mp4<input type="file" accept="video/mp4" data-upload="intro" hidden></label>
            <a class="btn sm ghost" href="https://www.canva.com/youtube-intros/templates/" target="_blank" rel="noopener">${ico('spark', 'sm')} Make in Canva</a></div></div>
        <div class="stack sm"><h4>Outro (10 sec)</h4>${player(c.outro_url, 'Abhi nahi bana', 6.5)}
          <div class="row"><label class="btn sm">${ico('upload', 'sm')} Upload outro.mp4<input type="file" accept="video/mp4" data-upload="outro" hidden></label>
            <a class="btn sm ghost" href="https://www.canva.com/templates/?query=youtube%20end%20screen" target="_blank" rel="noopener">${ico('spark', 'sm')} Make in Canva</a></div></div>
      </div><div class="hint mt-16">Professional intro: Canva (free) → dark "logo reveal" template, apna logo aur naam, 4–6 sec → Download MP4 → yahan Upload. File 4 MB se chhoti ho (bari ho to 720p mein download karein). Size ya fps ki fikr nahi, robot khud theek kar leta hai.</div></div>
    </section>`;
  },

  /* --------------------------------------------------------- Voice */
  voice(d) {
    const v = d.settings.voice;
    const voices = state.voices || [];
    const opts = voices.length
      ? `${v.voice_id ? '' : '<option value="">Choose a voice…</option>'}${voices.map((x) => `<option value="${esc(x.id)}" data-name="${esc(x.name)}" ${x.id === v.voice_id ? 'selected' : ''}>${esc(x.name)}${x.suggested ? ' · Suggested' : ''}${x.gender ? ` · ${esc(x.gender)}` : ''}${x.recommended ? ' · Recommended' : ''}</option>`).join('')}`
      : `<option value="${esc(v.voice_id)}">${esc(v.voice_name || v.voice_id || 'Loading voices…')}</option>`;
    const recV = voices.find((x) => x.recommended);
    const rec = !recV ? '' : recV.id === v.voice_id
      ? `<div class="alert ok mt-12">${ico('check')}<div><b>Recommended voice is selected.</b> ${esc(recV.why || '')}</div></div>`
      : `<div class="alert info mt-12 mid">${ico('spark')}<div class="grow"><b>Recommended: ${esc(recV.name)}</b><div class="small">${esc(recV.why || 'Clear English narrator')} — life-hack videos ke liye munasib. Pehle sun lein.</div></div><button type="button" class="btn sm primary" data-act="voice-use-rec" data-id="${esc(recV.id)}">Use this voice</button></div>`;
    const u = d.usage;
    let credits = '';
    if (u?.limit) {
      const pct = Math.max(0, Math.min(100, Math.round((u.used / u.limit) * 100)));
      // baqi = meter − pichhle 3 ghante ki awaaz (app.js charsNow): robot bhi isi se ginta hai
      const left = charsNow()?.now ?? Math.max(0, u.limit - u.used);
      const per = voiceCost('video').chars; // ek video ki awaaz ka andaza (app.js): Today ke tile aur confirm wala hi number
      const mins = Number(d.cost?.minutes) || Number(d.settings.video.length_min) || 0; // Settings → Schedule mein chuni hui lambai
      const perShort = voiceCost('short').chars;
      const late = lateNote();
      credits = setRow('Voice credits', 'Is mahine ElevenLabs ke kitne characters lage.', `<div class="row between small mb-8"><span><b>${Number(u.used).toLocaleString('en-US')}</b> of ${Number(u.limit).toLocaleString('en-US')} characters used</span><span class="muted">${pct}%</span></div>
        <div class="meter ${pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : ''}" role="img" aria-label="${pct}% of voice credits used"><i style="width:${pct}%"></i></div>
        <div class="hint">${per ? `≈ ${Math.floor(left / per)} videos left (ek ${mins}-minute video taqreeban ${per.toLocaleString('en-US')} characters${perShort ? `, ek Short taqreeban ${perShort.toLocaleString('en-US')}` : ''})` : ''}${u.reset_at ? ` · Resets ${esc(fmtDateTime(u.reset_at))}` : ''}${u.stale ? ' · purana number' : ''}</div>
        ${late ? `<div class="hint">${esc(late)}</div>` : ''}`);
    } else if (u?.error) {
      credits = setRow('Voice credits', '', `<div class="muted small">Credits not available. ElevenLabs key ko "User: Read" permission dein, phir yahan number aayega.</div>`);
    }
    return `
    <section class="card">
      <div class="card-head"><div><h3>Narrator voice</h3><div class="desc">Har video isi awaaz mein banti hai. Awaaz ElevenLabs se aati hai (paid).</div></div>
        ${v.voice_id ? badge('ok', esc(v.voice_name || 'Chosen')) : badge('warn', 'Not chosen')}</div>
      <div class="card-body">
        ${state.voicesErr ? `<div class="alert bad mb-20">${ico('alert')}<div>${esc(state.voicesErr)}</div></div>` : ''}
        <div class="form-rows">
          ${setRow('Voice', 'English narrator awaazein upar hain; 3 par "Suggested" likha hai. Teeno sun kar ek chunein.', `<div class="field"><label for="voiceSel">Narrator</label><select id="voiceSel">${opts}</select></div>${rec}
            <div class="row mt-12"><button type="button" class="btn" data-act="voice-preview">${ico('play')} Play sample</button><button type="button" class="btn ghost" data-act="voices-refresh">${ico('redo')} Reload voices</button></div>
            <div id="voicePlayer" class="voice-player"></div>
            <div class="hint">Sample ≈ 100 characters kharch karta hai; ek dafa ban kar save ho jata hai.</div>`)}
          ${setRow('Model', 'Model badal kar "Play sample" se sun lein.', `<div class="field"><label for="voiceModel">Model</label><select id="voiceModel">
            ${setOpt('eleven_v4', 'Eleven v4 — newest, best for narration (recommended)', v.model !== 'eleven_v3')}
            ${setOpt('eleven_v3', 'Eleven v3 — previous model', v.model === 'eleven_v3')}</select></div>`)}
          ${setRow('Style', 'Creative = zyada jazbaat, Robust = zyada thehrao.', `<div class="field"><label for="voiceStab">Delivery</label><select id="voiceStab">
            ${setOpt('0', 'Creative — more expression', Number(v.stability) === 0)}
            ${setOpt('0.5', 'Natural (recommended)', Number(v.stability) === 0.5)}
            ${setOpt('1', 'Robust — very steady', Number(v.stability) === 1)}</select></div>`)}
          ${credits}
        </div>
      </div>
      ${setFoot('Awaaz badalne se purani videos nahi badalti; agli video se lagti hai.', 'save-voice')}
    </section>`;
  },

  /* ------------------------------------------------------ Schedule */
  schedule(d) {
    const s = d.settings.schedule;
    const days = s.days || SET_DAYS_FOR[s.videos_per_week] || SET_DAYS_FOR[4];
    return `
    <section class="card">
      <div class="card-head"><div><h3>Schedule</h3><div class="desc">Robot roz subah 6 baje (Pakistan time) chalta hai. Upload se ek din pehle script banti hai; baqi din Shorts.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${pauseRow(d)}
        ${setRow('Videos per week', 'Jitne din chunein, utni videos. Har video ki script ek din pehle (subah 6 baje) banti hai.', `<div class="field"><label for="perWeek">How many</label><select id="perWeek">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => setOpt(n, `${n} video${n > 1 ? 's' : ''} per week${n === 1 ? ' (recommended)' : ''}`, Number(s.videos_per_week) === n)).join('')}</select></div>
          <div class="field mt-16"><label>Days</label><div class="row" id="dayBoxes">${SET_DAYS.map(([k, l]) => `<label class="check-pill ${days.includes(k) ? 'on' : ''}"><input type="checkbox" value="${k}" ${days.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></div>`)}
        ${setRow('Publish times', 'Pakistan time (PKT).', `<div class="grid3">
            <div class="field"><label for="videoTime">Long video</label><input type="time" id="videoTime" value="${esc(s.video_time)}"></div>
            <div class="field"><label for="short1">Short 1</label><input type="time" id="short1" value="${esc(s.short_times?.[0] || '13:00')}"></div>
            <div class="field"><label for="short2">Short 2</label><input type="time" id="short2" value="${esc(s.short_times?.[1] || '21:30')}"></div></div>
          <div class="hint">Waqt Pakistan ka likhein. America (New York) Pakistan se 10 ghante peeche hai (garmi mein 9): raat 11:00 = wahan dopahar 1:00, raat 2:00 = shaam 4:00, subah 4:00 = shaam 6:00. Har Short apni lambi video ke baad lagti hai, aur do Shorts ek hi waqt par nahi lagti: aap ki "Create Short" wali Short agla khaali waqt leti hai.</div>`)}
        ${setRow('Shorts from each video', 'Har lambi video ki kitni Shorts robot banaye. Baqi din aap ki apni "Create Short" wali Shorts — jo topic chal jaye us ki lambi video bhi bana lein.', `<div class="field"><label for="perVideo">Shorts</label><select id="perVideo">${[1, 2, 3, 4].map((n) => setOpt(n, `${n} Short${n > 1 ? 's' : ''} per video${n === 2 ? ' (recommended)' : ''}`, Number(s.shorts_per_video || 2) === n)).join('')}</select></div>`)}
      </div></div>
      ${setFoot('Naya schedule agle din se lagta hai.', 'save-schedule')}
    </section>`;
  },

  /* --------------------------------------------------------- Video */
  video(d) {
    const vid = d.settings.video;
    const seg = (id, on, items) => `<div class="seg" id="${id}" role="group">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${on === v ? 'on' : ''}" aria-pressed="${on === v}">${l}</button>`).join('')}</div>`;
    const lens = [5, 6, 7, 8, 9, 10, 12, 15];
    const len = lens.includes(Number(vid.length_min)) ? Number(vid.length_min) : 6;
    return `
    <section class="card">
      <div class="card-head"><div><h3>Video</h3><div class="desc">Har lambi video ki lambai, likhai aur awaaz ke peeche kya chale.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${setRow('Length', 'Abhi 6 minute behtar hai: log video poori dekhte hain aur YouTube usay aage dikhata hai. Channel monetise ho jaye to 8 ya zyada chunein: tab YouTube beech mein bhi ads laga sakta hai.', `<div class="field"><label for="lenMin">Minutes</label><select id="lenMin">${lens.map((n) => setOpt(n, `${n} min${n === 6 ? ' (recommended)' : ''}`, len === n)).join('')}</select></div>`)}
        ${setRow('Captions on video', 'Video ke neeche chalti likhai.', `<div class="field"><label for="caps">Captions</label><select id="caps">
            ${setOpt('roman', 'Roman Urdu', vid.captions === 'roman')}${setOpt('urdu', 'Urdu script', vid.captions === 'urdu')}${setOpt('none', 'None', vid.captions === 'none')}</select></div>
          <div class="hint">Roman Urdu India ki audience bhi parh sakti hai.</div>`)}
        ${setRow('Background music', 'Shuru mein Off: sirf awaaz aur clips.', `${seg('musicSeg', vid.music === true ? '1' : '0', [['0', 'Off'], ['1', 'On']])}`)}
        ${setRow('Ambience', 'Awaaz ke peeche bohat halki hawa / mahol ki awaaz (music nahi).', `${seg('ambSeg', vid.ambience === false ? '0' : '1', [['1', 'On'], ['0', 'Off']])}`)}
        ${clipRows(d)}
      </div></div>
      ${setFoot('Yeh agli video se lagta hai.', 'save-video')}
    </section>`;
  },

  /* -------------------------------------------------------- Review */
  review(d) {
    const on = d.settings.review?.script_approval !== false;
    return `
    <section class="card">
      <div class="card-head"><div><h3>Script approval</h3><div class="desc">Awaaz banne se pehle aap har line parhte hain. Approve ke baad hi kharcha hota hai.</div></div>${on ? badge('ok', 'On') : badge('warn', 'Off')}</div>
      <div class="card-body"><div class="form-rows">
        ${setRow('Approve every script', 'On: script ban kar Today par rukti hai, Telegram par message aata hai. Off: robot poori video khud bana deta hai.', `<div class="seg" id="reviewSeg" role="group" aria-label="Script approval"><button type="button" data-v="1" class="${on ? 'on' : ''}" aria-pressed="${on}">On</button><button type="button" data-v="0" class="${on ? '' : 'on'}" aria-pressed="${!on}">Off</button></div>
          <div class="hint">${on ? 'Script upload se ek din pehle banti hai: aap din mein kabhi bhi "Approve script" dabayein, video usi waqt banni shuru hoti hai (1–2 ghante). Upload ke din tak approve na ho to Telegram par yaad-dihani.' : 'Off par poori video (awaaz samet) upload se ek din pehle khud banti hai.'}</div>`)}
        ${setRow('Edit line', 'Today par har line ke saath "Edit line".', '<div class="small">Line simple English mein likhein; safety ke rule (chemicals, gas, bijli, aag, dawai) wali line save nahi hoti. Har edit Activity ke audit log mein aap ke naam se.</div>')}
      </div></div>
      ${setFoot('Yeh agli script se lagta hai.', 'save-review')}
    </section>`;
  },

  /* ---------------------------------------------------- Categories */
  categories(d) {
    const s = d.settings;
    const cats = (d.categories || []).filter((c) => !c.special).map((c) => {
      const cs = s.categories?.[c.id] || { on: !c.sensitive, weight: c.weight };
      // sensitive: ehtiyat wala topic group — shuru mein band (categories.js startsOn); malik khud chalaye
      return `<label class="cat ${cs.on ? '' : 'off'}"><input type="checkbox" data-cat="${esc(c.id)}" ${cs.on ? 'checked' : ''}>
        <span class="grow"><span class="name">${esc(c.label)}</span>${c.sensitive ? ` <span class="tag sensitive" title="Ehtiyat: shuru mein band. Chalane se pehle soch lein.">Sensitive — starts off</span>` : ''}<br><span class="muted small">${esc(c.example)}</span></span>
        <select data-catw="${esc(c.id)}" aria-label="How often: ${esc(c.label)}">${setOpt('0.6', 'Less', cs.weight < 0.85)}${setOpt('1', 'Normal', cs.weight >= 0.85 && cs.weight <= 1.15)}${setOpt('1.5', 'More', cs.weight > 1.15)}</select></label>`;
    }).join('');
    return `
    <section class="card">
      <div class="card-head"><div><h3>Categories</h3><div class="desc">Robot har dafa alag category chunta hai; jo zyada chale uska number khud barhta hai. "Sensitive" wali shuru mein band hain.</div></div></div>
      <div class="card-body"><div class="cats">${cats}</div></div>
      ${setFoot('Tick hatayein to us category par video nahi banegi.', 'save-cats')}
    </section>`;
  },

  /* ---------------------------------------------------- Publishing */
  publishing(d) {
    const s = d.settings;
    const yt = connState('youtube');
    const seg = (id, cur, items) => `<div class="seg" id="${id}">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    return `
    <section class="card">
      <div class="card-head"><div><h3>Publishing</h3><div class="desc">Video tayar hone ke baad kya ho: aap dekhein ya robot khud upload kare.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${setRow('Review mode', 'Approve first: aap dekh kar "Approve" dabate hain.', `${seg('modeSeg', s.mode, [['approve', 'Approve first'], ['auto', 'Full auto']])}
          <div class="hint">Pehle 30 din "Approve first" rakhein — YouTube ki "mass-produced" policy ke liye insaani check zaroori hai.</div>`)}
        ${setRow('YouTube upload', 'Manual: upload kit milta hai (download + copy, 2 minute).', `${seg('ytSeg', s.youtube.mode, [['manual', 'Manual (upload kit)'], ['api', 'API (automatic)']])}
          <div class="row mt-12">${badge(yt.kind, yt.label)}${s.youtube.channel_title ? `<span class="small muted">${esc(s.youtube.channel_title)}</span>` : ''}${d.system?.keys?.ytoauth?.dash ? `<button type="button" class="btn sm" data-act="yt-channel">${ico('yt', 'sm')} Check channel</button>` : ''}</div>
          <div class="hint">API tab chunein jab Google ka audit pass ho jaye, warna videos private lock ho jati hain.</div>`)}
        ${setRow('Altered content (AI)', 'YouTube ka "altered or synthetic content" sawal.', '<div class="small">Is channel ki tasveerein AI se banti hain, is liye upload guide har aisi video par <b>Yes</b> kehti hai. Yeh batane se video ki pohanch ya kamai kam nahi hoti.</div>')}
      </div></div>
      ${setFoot('Yeh settings agli video se lagti hain.', 'save-publishing')}
    </section>
    ${socialAccountsCard(d)}
    ${channelSetupCard(d)}`; // YouTube channel ki ek dafa wali settings (video.js; upload guide ke popup se "Open channel setup")
  },

  /* ---------------------------------------------------------- Keys */
  /* --------------------------------------------------- Shop links */
  // "Buy it here" (owner, 2026-12-20/21): description mein SIRF yeh links jate hain (worker/lib/shop.js), robot koi link
  // khud nahi banata. Har link ki jagah: Worldwide ya Pakistan — ek product ke dono ho sakte hain. Data: GET /api/shop
  // (state.shop), tab khulne par; Save / Delete ka jawab bhi yahi shakal deta hai.
  shop() {
    const k = state.shop;
    if (!k) {
      if (!state.shopLoading && !state.shopErr) loadShopPage(); // ghalti ke baad khud dobara nahi ("Try again")
      return state.shopErr ? `<div class="alert bad">${ico('alert')}<div><b>Shop links nahi khule.</b> ${esc(state.shopErr)} <button type="button" class="link-btn" data-act="shop-reload">Try again</button></div></div>` : '<div class="stack"><div class="skeleton sk-strip"></div><div class="skeleton sk-hero"></div></div>';
    }
    const edit = k.links.find((l) => l.id === state.shopEdit) || null;
    const f = edit || state.shopDraft || {};
    const region = f.region === 'pk' ? 'pk' : 'world';
    const regionName = (id) => (k.regions.find((r) => r.id === id) || {}).label || id;
    const host = (u) => {
      try {
        return new URL(u).hostname.replace(/^www\./, '');
      } catch {
        return '';
      }
    };
    const seg = k.regions.map((r) => `<button type="button" data-v="${esc(r.id)}" class="${r.id === region ? 'on' : ''}" aria-pressed="${r.id === region}">${esc(r.label)}</button>`).join('');
    const form = `<div class="shop-form">
        <div class="field"><label for="shopName">Product</label><input id="shopName" maxlength="80" autocomplete="off" placeholder="e.g. Microfiber cleaning cloths" value="${esc(f.name || '')}"></div>
        <div class="field"><label for="shopUrl">Link</label><input id="shopUrl" type="url" inputmode="url" maxlength="600" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…" value="${esc(f.url || '')}"></div>
        <div class="field"><label id="shopRegionLabel">Where it sells</label><div class="seg" id="shopRegion" role="group" aria-labelledby="shopRegionLabel">${seg}</div></div>
        <div class="field"><label for="shopKeys">Other names for it (optional)</label><input id="shopKeys" maxlength="160" autocomplete="off" placeholder="e.g. dusting cloth, glass cloth" value="${esc(f.keywords || '')}"></div>
        <div class="foot"><button type="button" class="btn primary" data-act="shop-save">${ico(edit ? 'check' : 'plus')}${edit ? 'Save link' : 'Add link'}</button>${edit || state.shopDraft ? '<button type="button" class="btn ghost" data-act="shop-cancel">Cancel</button>' : ''}
          <span class="hint">Pakistan = Pakistan ki dukaan (Daraz). Worldwide = bahar ke viewers ke liye (Amazon). Ek product ke dono link rakh sakte hain.</span></div>
      </div>`;
    const rows = k.links.map((l) => `<tr class="${l.active ? '' : 'off'}">
        <td class="c-grow"><span class="strong">${esc(l.name)}</span>${l.keywords ? `<div class="muted small">Also: ${esc(l.keywords)}</div>` : ''}</td>
        <td class="nowrap"><span class="tag">${esc(regionName(l.region))}</span> <span class="muted small">${esc(l.store)}</span></td>
        <td class="hide-sm"><a class="shop-link" href="${esc(l.url)}" target="_blank" rel="noopener nofollow">${esc(host(l.url))} ${ico('ext', 'sm')}</a></td>
        <td class="nowrap">${badge(l.active ? 'ok' : '', l.active ? 'On' : 'Off')}</td>
        <td class="nowrap shop-acts"><button type="button" class="btn sm" data-act="shop-toggle" data-id="${esc(l.id)}">${l.active ? 'Turn off' : 'Turn on'}</button><button type="button" class="btn sm" data-act="shop-edit" data-id="${esc(l.id)}">${ico('edit', 'sm')}Edit</button><button type="button" class="icon-btn" data-act="shop-delete" data-id="${esc(l.id)}" aria-label="Delete ${esc(l.name)}">${ico('trash', 'sm')}</button></td>
      </tr>`).join('');
    const list = k.links.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th>Where</th><th class="hide-sm">Link</th><th>In videos</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="glyph">${ico('list', 'lg')}</div><h3>No links yet</h3><p>Upar product ka naam aur apna link daal kar "Add link" dabayein. Jab tak yahan link nahi, description mein koi link nahi jata.</p></div>`;
    const want = (x, r) => `<button type="button" class="chip" data-act="shop-want" data-name="${esc(x.name)}" data-region="${r}">${ico('plus', 'sm')}${esc(x.name)}${x.videos > 1 ? ` · ${x.videos} videos` : ''}</button>`;
    const wanted = k.wanted.length || k.world_wanted.length
      ? `<section class="card">
      <div class="card-head"><div><h3>Products your videos used</h3><div class="desc">In ke link library mein nahi the. Naam dabayein: upar ka form bhar jata hai, aap sirf link paste karein.</div></div></div>
      <div class="card-body"><div class="stack sm">
        ${k.wanted.length ? `<div><h4 class="shop-h">No link yet</h4><div class="chips">${k.wanted.map((x) => want(x, 'world')).join('')}</div></div>` : ''}
        ${k.world_wanted.length ? `<div><h4 class="shop-h">Only a Pakistan link — add a worldwide one</h4><div class="chips">${k.world_wanted.map((x) => want(x, 'world')).join('')}</div></div>` : ''}
      </div></div>
    </section>`
      : '';
    const n = k.links.length;
    const pk = k.links.filter((l) => l.region === 'pk').length;
    return `
    <section class="card">
      <div class="card-head"><div><h3>${edit ? 'Edit link' : 'Add a shop link'}</h3><div class="desc">Description mein sirf yahi links jate hain. Robot koi link khud nahi banata.</div></div>${badge(n ? 'ok' : 'warn', n ? `${n} ${n === 1 ? 'link' : 'links'}` : 'No links yet')}</div>
      <div class="card-body">${form}</div>
    </section>
    ${wanted}
    <section class="card">
      <div class="card-head"><div><h3>Your links</h3><div class="desc">${n ? `${n - pk} Worldwide · ${pk} Pakistan. "Off" wala link kisi video mein nahi jata.` : 'Abhi library khaali hai.'}</div></div></div>
      ${list}
    </section>
    <section class="card">
      <div class="card-head"><div><h3>How the links show on YouTube</h3><div class="desc">Yeh baatein YouTube ke apne rules se hain.</div></div></div>
      <div class="card-body"><ul class="bullets">
        <li>Description mein do hisse bante hain: <b>Worldwide</b> aur <b>Pakistan</b>. Sirf Pakistan ke links hon to un par "Pakistan" likha aata hai, taake bahar ka viewer samajh jaye.</li>
        <li>Har description mein yeh line khud lagti hai: <i>${esc(k.disclosure)}</i></li>
        <li><b>Lambi video:</b> description ke links tab click hote hain jab channel ke Advanced features on hon (Settings → Publishing → Channel setup).</li>
        <li><b>Shorts:</b> YouTube Shorts ki description aur comments ke links click nahi hote. Shorts ke viewers ke liye apna link channel ke profile mein lagayein.</li>
        <li>Links thore aur kaam ke rakhein. YouTube sirf links phelane wale channels ko spam maanta hai.</li>
      </ul></div>
    </section>`;
  },

  // Service keys EK jagah (owner brief point 16). Page sirf likhne ka hai: "Set / Not set", aakhri 4 harf, tareekh aur kis
  // ne — key kabhi wapas browser mein nahi aati. Data: GET /api/keys (state.keys), tab khulne par aur har Save / Delete /
  // Test ke jawab se. Paste ki hui key sirf input mein rehti hai (state.draft mein nahi), Save ke baad khaali.
  keys() {
    const k = state.keys;
    if (!k) {
      if (!state.keysLoading && !state.keysErr) loadKeyPage(); // ghalti ke baad khud dobara nahi ("Try again")
      return state.keysErr ? `<div class="alert bad">${ico('alert')}<div><b>Keys page nahi khula.</b> ${esc(state.keysErr)} <button type="button" class="link-btn" data-act="keys-reload">Try again</button></div></div>` : '<div class="stack"><div class="skeleton sk-strip"></div><div class="skeleton sk-hero"></div></div>';
    }
    const GROUP = {
      gemini: ['AI writer — Gemini', 'Research, script aur SEO. aistudio.google.com → Get API key.'],
      eleven: ['Voice — ElevenLabs', 'Narrator ki awaaz (paid). elevenlabs.io → Developers → API keys ("User: Read" bhi dein, credits dikhenge).'],
      cloudflare: ['Pictures — Cloudflare Workers AI', 'Video ki tasveerein aur thumbnails (muft hadd). dash.cloudflare.com → account ID, aur "Workers AI" token.'],
      pexels: ['Real clips — Pexels (free)', 'Asli chalti clips (muft). pexels.com/api → "Get Started" → apni key.'],
      pixabay: ['Real clips — Pixabay (free)', 'Asli chalti clips (muft). pixabay.com/api/docs → login ke baad "Your API key".'],
      fal: ['AI clips — fal.ai (paid)', 'Tasveer se 6 second ki AI clip (≈ $0.27). fal.ai/dashboard/keys. Kharch ki hadd: Settings → Video → AI clips.'],
      meta: ['Facebook & Instagram — Meta app', 'Social posting ki app (wohi jo Deep Explorer ki hai). developers.facebook.com → app → App settings → Basic: App ID aur App secret; Facebook Login for Business → Configurations: configuration ID.'],
      tiktok: ['TikTok — TikTok app', 'Social posting ki app (wohi jo Deep Explorer ki hai). developers.tiktok.com → app → Credentials: Client key aur Client secret.'],
      telegram: ['Phone alerts — Telegram', 'Script tayyar, video tayyar, ya ruk gayi: phone par message. @BotFather se bot token, apna chat ID.'],
      youtube: ['YouTube upload (later)', 'Abhi zaroori nahi: videos haath se upload hoti hain (upload guide). Google audit ke baad.'],
    };
    const secretNote = {
      missing: '<b>KEYS_SECRET set nahi.</b> Netlify → Keys and secrets mein KEYS_SECRET (16+ harf) lagayein aur dobara deploy karein — us ke baghair keys save nahi hotin. Wahi value GitHub Secrets mein bhi.',
      short: '<b>KEYS_SECRET bohat chhota hai</b> (16 harf se kam). Lamba rakhein — Netlify aur GitHub Secrets dono mein ek jaisa.',
    }[k.secret];
    const r = k.robot;
    const robotNote = !r ? '' : r.secret !== 'ok' ? '<b>Robot ko KEYS_SECRET nahi mila.</b> GitHub → Settings → Secrets → Actions mein KEYS_SECRET wahi lagayein jo Netlify mein hai.' : r.locked?.length ? `<b>Robot ${r.locked.length} ${r.locked.length === 1 ? 'key' : 'keys'} nahi khol saka</b> (${esc(r.locked.join(', '))}). GitHub aur Vercel ka KEYS_SECRET ek jaisa nahi — dono mein wahi value rakhein.` : '';
    const tested = (test) => {
      const t = k.tests?.[test];
      if (!t) return '<span class="muted small">Not tested yet</span>';
      return `${t.ok === true ? badge('ok', 'Working') : t.ok === null ? badge('', 'Not set') : badge('bad', 'Failed')}<span class="muted small">${esc(t.detail || '')} · ${esc(ago(t.at))}${t.by ? ` · ${esc(t.by)}` : ''}</span>`;
    };
    const keyRow = (x) => {
      const state_ = x.set ? badge('ok', 'Set') : x.locked ? badge('warn', 'Locked') : x.env ? badge('info', 'From env') : badge('', 'Not set');
      const meta = x.set ? `•••• ${esc(x.last4)} · saved ${esc(fmtDateTime(x.saved_at))}${x.by ? ` by ${esc(x.by)}` : ''}` : x.locked ? 'Saved, lekin is KEYS_SECRET se nahi khulti — dobara paste karein' : 'Not set';
      return `<div class="key-row"><div class="row between"><label class="strong" for="key-${esc(x.name)}">${esc(x.label)}</label>${state_}</div>
        <div class="muted small">${meta}${x.env ? ' · Netlify / GitHub env mein bhi hai: wahi chalti hai' : ''}</div>
        <div class="composer-row"><input type="password" id="key-${esc(x.name)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${x.set ? 'Paste a new value to replace' : 'Paste here'}" aria-label="${esc(x.label)}">
          <button type="button" class="btn primary" data-act="key-save" data-name="${esc(x.name)}" ${k.secret === 'ok' ? '' : 'disabled'}>Save</button>${x.set || x.locked ? `<button type="button" class="btn danger" data-act="key-delete" data-name="${esc(x.name)}">${ico('trash', 'sm')}Delete</button>` : ''}</div></div>`;
    };
    const groups = [...new Set(k.keys.map((x) => x.group))].map((g) => {
      const list = k.keys.filter((x) => x.group === g);
      const [title, hint] = GROUP[g] || [g, ''];
      return setRow(esc(title), hint, `<div class="stack sm">${list.map(keyRow).join('')}
        <div class="row key-test"><button type="button" class="btn sm" data-act="key-test" data-name="${esc(list[0].name)}">${ico('plug', 'sm')}Test</button>${tested(list[0].test)}</div></div>`);
    }).join('');
    return `
    <section class="card">
      <div class="card-head"><div><h3>Service keys</h3><div class="desc">Har key yahan ek dafa paste karein. Database mein tale mein (encrypted) rehti hai; page sirf "Set" aur aakhri 4 harf dikhata hai, key kabhi wapas nahi dikhti.</div></div>${k.secret === 'ok' ? badge('ok', 'Locked with KEYS_SECRET') : badge('bad', 'KEYS_SECRET missing')}</div>
      ${secretNote || robotNote ? `<div class="card-body tight">${secretNote ? `<div class="alert bad">${ico('alert')}<div>${secretNote}</div></div>` : ''}${robotNote ? `<div class="alert warn">${ico('alert')}<div>${robotNote}</div></div>` : ''}</div>` : ''}
      <div class="card-body"><div class="form-rows">${groups}</div></div>
      <div class="card-foot"><span class="hint">Har Save, Delete aur Test Activity ke audit log mein aap ke naam se (key ki value kabhi nahi). Robot agle run se nayi key leta hai.</span></div>
    </section>`;
  },

  /* -------------------------------------------------------- System */
  system(d) {
    const sys = d.system || {};
    const testing = jobActive('check');
    const rows = [
      ['db', 'Database', 'Upstash Redis', 'Settings, videos, activity', false],
      ['storage', 'File storage', sys.storage === 'blob' ? 'Vercel Blob' : 'GitHub', 'Videos, audio, pictures', false],
      ['github', 'Robot', 'GitHub Actions', 'Runs every task', false],
      ['gemini', 'AI writer', 'Gemini', 'Research, script, SEO', false],
      ['eleven', 'Voice', 'ElevenLabs', 'Narration', false],
      ['cfimage', 'Pictures', 'Cloudflare Workers AI', 'Video pictures and thumbnails (free limit)', false],
      ['commons', 'Free clips (2nd library)', 'Wikimedia Commons', 'Clips when Pixabay has none (no key needed)', true],
      ['youtube', 'YouTube API', '', 'Automatic upload (manual works without it)', true],
      ['telegram', 'Telegram alerts', '', 'Phone message: script ready, video ready, stopped', true],
    ].map(([key, name, vendor, use, optional]) => {
      const c = connState(key);
      return `<tr><td class="c-1 c-grow"><div class="row nowrap"><span class="strong nowrap">${name}</span>${optional ? '<span class="tag">Optional</span>' : ''}</div>${vendor ? `<div class="muted small">${vendor}</div>` : ''}</td>
        <td class="muted hide-sm">${use}</td><td class="c-2">${badge(c.kind, esc(c.label))}</td><td class="wrap muted small c-full">${esc(c.detail || '')}</td></tr>`;
    }).join('');
    const mn = d.minutes;
    const mpct = mn?.limit ? Math.min(100, Math.round((mn.used / mn.limit) * 100)) : 0;
    const minutesCard = mn?.limit ? `<section class="card"><div class="card-head"><div><h3>Robot minutes (GitHub Actions)</h3><div class="desc">Har video, Short, re-render aur test GitHub ke minute leta hai. Free plan: ${fmtN(mn.limit)} minute har mahine (1 tareekh ko naye).</div></div></div>
      <div class="card-body"><div class="row between small mb-8"><span><b>${fmtN(mn.used)}</b> of ${fmtN(mn.limit)} minutes used · ${esc(mn.month)}${mn.running ? ` · ${mn.running} run chal rahi` : ''}</span><span class="muted">${fmtN(mn.left)} left</span></div>
      <div class="meter ${mn.left < 60 ? 'bad' : mn.left < 200 ? 'warn' : ''}"><i style="width:${mpct}%"></i></div>
      <div class="hint">Andaza: ek lambi video ~45, video dobara (New clips / Re-render) ~35–40, akeli Short ~15, Rebuild intro &amp; outro ~20, roz ka khaali run ~1 minute. Hafte ki 3 videos ≈ 13 mahine mein ≈ 600 minute.${mn.at ? ` Updated ${esc(ago(mn.at))}.` : ''}</div></div></section>` : '';
    return `
    ${minutesCard}
    <section class="card">
      <div class="card-head"><div><h3>Connections</h3><div class="desc">Service keys <a href="#settings/keys">Settings → Keys</a> mein lagti hain; bunyadi keys (database, GitHub, password) Netlify aur GitHub Secrets mein. Yahan sirf haalat dikhti hai.</div></div>
        ${setBusyBtn(testing, 'run-check', 'Test connections', 'Testing…', 'plug', 'primary')}</div>
      ${sys.worker ? '' : `<div class="card-body tight"><div class="alert info">${ico('info')}<div>Robot ne abhi tak report nahi di, is liye kuch keys ki haalat maloom nahi. <b>Test connections</b> dabayein (1–2 minute).</div></div></div>`}
      <div class="table-wrap"><table class="table fold"><thead><tr><th>Service</th><th class="hide-sm">Used for</th><th>Status</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="card-foot"><span class="small muted">Last test: ${sys.checks?.at ? esc(ago(sys.checks.at)) : 'Not tested yet'} · Robot last seen: ${sys.worker?.at ? esc(ago(sys.worker.at)) : 'never'}</span>
        ${sys.worker?.run_url ? `<a class="btn sm ghost" href="${esc(sys.worker.run_url)}" target="_blank" rel="noopener">Last robot log ${ico('ext', 'sm')}</a>` : ''}</div>
    </section>
    ${dbUsageCard(sys)}
    <section class="card">
      <div class="card-head"><div><h3>Maintenance</h3><div class="desc">Yeh kaam robot khud bhi karta hai; zaroorat ho to yahan se abhi chalayein.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${setRow('Update video stats', 'YouTube se views aur watch time laata hai (YouTube API juri ho to).', setBusyBtn(jobActive('analytics'), 'run-analytics', 'Update stats', 'Updating…', 'redo'))}
        ${setRow('Rebuild intro &amp; outro', 'Logo ya channel ka naam badla ho to. Robot ~2 minute leta hai.', setBusyBtn(jobActive('brand'), 'run-brand', 'Rebuild', 'Rebuilding…', 'film'))}
        ${sys.repo ? setRow('Robot logs', 'Har run ka poora log GitHub par milta hai.', `<a class="btn" href="https://github.com/${esc(sys.repo)}/actions" target="_blank" rel="noopener">Open GitHub Actions ${ico('ext', 'sm')}</a>`) : ''}
      </div></div>
    </section>`;
  },
};

/**
 * Upstash Free ki hadd (500,000 commands MAHINA): andaza /api/state ke system.db_budget se — ek /api/state, ek video aur
 * ek roz ke run ke commands (tools/check-flow.js ginta hai, worker/lib/db.js COST). Asal ginti Upstash ke dashboard par.
 */
function dbUsageCard(sys) {
  const b = sys.db_budget;
  if (!b?.month) return '';
  const n = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
  const perWeek = Number(state.data?.settings?.schedule?.videos_per_week) || 4;
  const dash = b.state * 20 * 8 * 30; // tab din mein 8 ghante khula, har 3 minute ek refresh (20 minute bina hile band)
  const robot = b.video * perWeek * 4.3 + b.daily * 30;
  const pct = Math.min(100, Math.round(((dash + robot) / b.month) * 100));
  return `<section class="card"><div class="card-head"><div><h3>Database usage</h3><div class="desc">Upstash Free: ${n(b.month)} commands a month, 10,000 a second, 250 MB. Yeh andaza hai — asal ginti Upstash ke dashboard par.</div></div>${badge(pct >= 80 ? 'warn' : 'ok', `≈ ${pct}% a month`)}</div>
    <div class="card-body"><div class="meter ${pct >= 80 ? 'warn' : ''}" role="img" aria-label="About ${pct}% of the monthly limit"><i style="width:${Math.max(pct, 1)}%"></i></div>
      <div class="hint">≈ ${n(dash + robot)} a month: dashboard ≈ ${n(b.state)} har refresh (khula tab har 3 minute; 20 minute bina hile polling band) · robot ≈ ${n(b.video)} har video aur ≈ ${n(b.daily)} har roz ka run.</div></div></section>`;
}

/** Keys page ka data (GET /api/keys): tab khulne par ek dafa; Save / Delete / Test ka jawab bhi yahi shakal deta hai */
async function loadKeyPage() {
  state.keysLoading = true;
  try {
    state.keys = await api('GET', '/api/keys', undefined, undefined, true);
    state.keysErr = '';
  } catch (e) {
    state.keys = null;
    state.keysErr = e.message || 'Keys nahi aayin';
  } finally {
    state.keysLoading = false;
  }
  if (state.view === 'settings' && state.tab === 'keys') render();
}
/** Shop links page ka data (GET /api/shop): tab khulne par ek dafa; Save / Delete ka jawab bhi yahi shakal deta hai */
async function loadShopPage() {
  state.shopLoading = true;
  try {
    state.shop = await api('GET', '/api/shop', undefined, undefined, true);
    state.shopErr = '';
  } catch (e) {
    state.shop = null;
    state.shopErr = e.message || 'Shop links nahi aaye';
  } finally {
    state.shopLoading = false;
  }
  if (state.view === 'settings' && state.tab === 'shop') render();
}
/** Keys page dobara banao lekin doosre khanon mein paste ki hui (abhi save nahi hui) key na mite */
function redrawKeys() {
  const typed = $$('input[id^="key-"]').map((i) => [i.id, i.value]).filter(([, v]) => v);
  render();
  for (const [id, v] of typed) if (document.getElementById(id)) document.getElementById(id).value = v;
}

function renderSettings(d) {
  const tab = SET_TABS.some(([id]) => id === state.tab) ? state.tab : 'channel';
  return `<div class="page-head"><div><h1>Settings</h1><div class="sub">Each tab has its own Save button.</div></div></div>
    <nav class="tabs" aria-label="Settings sections">${SET_TABS.map(([id, label]) => `<a href="#settings/${id}" class="${id === tab ? 'on' : ''}"${id === tab ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="stack">${SET_VIEW[tab](d)}</div>`;
}

/* ------------------------------------------------------------ actions */
/**
 * Settings → Publishing: Facebook / Instagram / TikTok ke accounts (2026-12-18). Connect = /api/social/<meta|tiktok>/start
 * (browser Facebook / TikTok par ja kar wapas aata hai). Neeche woh links jo Meta / TikTok ki app mein daalne hain.
 */
function socialAccountsCard(d) {
  const S = d.social || {};
  const acc = S.accounts || {};
  const apps = S.apps || {};
  const full = (u) => (String(u || '').startsWith('/') ? location.origin + u : u);
  const cb = (w) => full(S.callback?.[w] || `/api/social/${w}/callback`);
  const row = (which, label, sub, ok, names, warn) => {
    const can = which === 'meta' ? apps.meta : apps.tiktok;
    const connect = can ? `<a class="btn ${ok ? '' : 'primary'}" href="/api/social/${which}/start">${ico('plug')}${ok ? 'Reconnect' : 'Connect'}</a>` : `<button type="button" class="btn" disabled>${ico('plug')}Connect</button>`;
    const off = ok ? `<button type="button" class="btn ghost" data-act="soc-disconnect" data-which="${which}">Disconnect</button>` : '';
    const need = can ? '' : `<div class="hint">Pehle Settings → Keys mein ${which === 'meta' ? 'Meta ki App ID, App secret aur configuration ID' : 'TikTok ka client key aur client secret'} daalein (wohi apps jo Deep Explorer ki hain).</div>`;
    return setRow(label, sub, `<div class="row">${badge(ok ? 'ok' : '', ok ? 'Connected' : 'Not connected')}${names ? `<span class="small muted">${esc(names)}</span>` : ''}</div>${warn ? `<div class="hint">${esc(warn)}</div>` : ''}<div class="row mt-12">${connect}${off}</div>${need}`);
  };
  const fb = acc.facebook || {};
  const ig = acc.instagram || {};
  const tt = acc.tiktok || {};
  const names = [fb.connected ? `Page: ${fb.name}` : '', ig.connected ? `Instagram: ${ig.name}` : ''].filter(Boolean).join(' · ');
  const links = [['Facebook redirect URL', cb('meta')], ['TikTok redirect URI', cb('tiktok')], ['Privacy Policy URL', full('/privacy.html')], ['Terms of Service URL', full('/terms.html')]];
  return `<section class="card" id="socialAccounts">
      <div class="card-head"><div><h3>Social media accounts</h3><div class="desc">Facebook, Instagram aur TikTok — video ke page par "Post to …" ek click.</div></div></div>
      <div class="card-body"><div class="form-rows">
        ${row('meta', 'Facebook & Instagram', 'Facebook Page aur us se jura Instagram professional account.', Boolean(fb.connected), names, fb.connected && !ig.connected ? ig.why || 'Instagram jura nahi: Instagram ko Professional account bana kar is Page se jorein, phir Reconnect.' : '')}
        ${row('tiktok', 'TikTok', 'Video aap ke TikTok drafts mein aati hai; phone par "Post" dabana hota hai (TikTok ki manzoori tak).', Boolean(tt.connected), tt.name || '', '')}
        ${setRow('App settings', 'Meta / TikTok ki developer app mein yeh links daalein.', `<div class="stack-sm">${links.map(([l, u]) => `<div class="row"><span class="small muted grow trunc">${esc(l)}: ${esc(u)}</span>${copyBtn('Copy', u)}</div>`).join('')}</div>`)}
      </div></div>
    </section>`;
}
const SETTINGS_ACTIONS = {
  // Facebook & Instagram / TikTok ka connection hatao (tokens mit jate hain)
  'soc-disconnect': async (btn) => {
    const which = btn.dataset.which === 'tiktok' ? 'tiktok' : 'meta';
    if (!(await ask({ title: 'Disconnect?', body: `${which === 'meta' ? 'Facebook aur Instagram' : 'TikTok'} ka connection hat jayega; laga hua koi waqt wala post nahi jayega. Dobara "Connect" se wapas.`, ok: 'Disconnect', danger: true }))) return;
    await api('POST', `/api/social/${which}/disconnect`);
    toast('Disconnected');
    await refresh();
  },
  'save-channel': async () => {
    await saveSettings({ channel: { name: $('#chName').value.trim() || state.data.settings.channel.name, tagline: $('#chTag').value.trim(), handle: $('#chHandle').value.trim(), end_tease: $('#chTease').value.trim() } }, 'Saved');
  },
  'save-voice': async () => {
    const sel = $('#voiceSel');
    if (!sel.value) return toast('Choose a voice first', true);
    const opt = sel.options[sel.selectedIndex];
    await saveSettings({ voice: { voice_id: sel.value, voice_name: opt?.dataset.name || opt?.textContent || '', model: $('#voiceModel').value, stability: Number($('#voiceStab').value) } }, 'Voice saved');
  },
  'voice-use-rec': async (t) => {
    const sel = $('#voiceSel');
    sel.value = t.dataset.id;
    if (sel.value !== t.dataset.id) return toast('Voice list mein nahi mili — "Reload voices" dabayein', true);
    await SETTINGS_ACTIONS['save-voice']();
  },
  'voice-preview': async () => {
    const sel = $('#voiceSel');
    if (!sel.value) return toast('Choose a voice first', true);
    const box = $('#voicePlayer');
    box.innerHTML = `<span class="row small muted"><span class="spinner sm"></span> Making a sample…</span>`;
    try {
      const r = await api('POST', '/api/voices/preview', { voice_id: sel.value, model: $('#voiceModel').value });
      const now = $('#voicePlayer');
      if (now) now.innerHTML = r.url ? `<audio controls autoplay src="${esc(r.url)}" style="width:100%;max-width:420px"></audio><div class="hint">Model: ${esc(r.model || '')}</div>` : '<span class="muted small">Sample nahi bana</span>';
    } catch (e) {
      const now = $('#voicePlayer');
      if (now) now.innerHTML = '';
      throw e;
    }
  },
  'voices-refresh': async () => {
    await loadVoices(true);
    render();
    toast(state.voicesErr || 'Voices refreshed', Boolean(state.voicesErr));
  },
  'save-schedule': async () => {
    const days = $$('#dayBoxes input:checked').map((i) => i.value);
    if (!days.length) return toast('Choose at least one day', true);
    await saveSettings({
      schedule: { videos_per_week: days.length, days, video_time: $('#videoTime').value || '19:00', short_times: [$('#short1').value || '13:00', $('#short2').value || '21:30'], shorts_per_video: Number($('#perVideo')?.value) || 2 },
    }, 'Schedule saved');
  },
  'save-video': async () => {
    const month = Number($('#aiMonth')?.value);
    if (!Number.isFinite(month) || month < 0 || month > 500) return toast('Monthly limit: 0 se 500 dollar tak', true);
    const was = Number(state.data.settings.clips?.ai_month_usd) || 0;
    if (month > was && !(await ask({ title: `Allow up to $${Math.round(month)} a month for AI clips?`, body: `Robot har video mein AI clips banayega (fal.ai se paisa katega), is mahine kul $${Math.round(month)} tak. Hadd poori ho to baqi lines par tasveer hi lagegi.`, ok: 'Allow' }))) return;
    const clips = { ai_month_usd: Math.round(month), ai_per_video: Number($('#aiPerVideo')?.value ?? 8), ai_per_short: Number($('#aiPerShort')?.value ?? 3), ai_model: $('#aiModel')?.value || 'hailuo' };
    await saveSettings({ video: { length_min: Number($('#lenMin').value), captions: $('#caps').value, music: $('#musicSeg .on')?.dataset.v === '1', ambience: $('#ambSeg .on')?.dataset.v !== '0' }, clips }, 'Video settings saved');
  },
  'save-review': async () => {
    const on = $('#reviewSeg .on')?.dataset.v !== '0';
    if (!on && state.data.settings.review?.script_approval !== false && !(await ask({ title: 'Turn off script approval?', body: 'Robot script likh kar awaaz aur poori video khud bana dega (ek din pehle), aap se pooche baghair. Deeni channel par har script parhna behtar hai.', ok: 'Turn off' }))) return;
    await saveSettings({ review: { script_approval: on } }, on ? 'Script approval is on' : 'Script approval is off');
  },
  'save-cats': async () => {
    const categories = {};
    for (const i of $$('[data-cat]')) categories[i.dataset.cat] = { on: i.checked, weight: Number($(`[data-catw="${i.dataset.cat}"]`).value) };
    if (!Object.values(categories).some((c) => c.on)) return toast('Keep at least one category on', true);
    await saveSettings({ categories }, 'Categories saved');
  },
  'save-publishing': async () => {
    const mode = $('#modeSeg .on')?.dataset.v || 'approve';
    const ytMode = $('#ytSeg .on')?.dataset.v || 'manual';
    const cur = state.data.settings;
    if (mode === 'auto' && cur.mode !== 'auto' && !(await ask({ title: 'Turn on Full auto?', body: 'Robot video bana kar aap se pooche baghair aage barha dega. Pehle 30 din "Approve first" behtar hai.', ok: 'Turn on' }))) return;
    if (ytMode === 'api' && cur.youtube.mode !== 'api' && !(await ask({ title: 'Switch to API upload?', body: 'Sirf tab jab Google ka YouTube API audit pass ho chuka ho. Warna upload hui videos private lock ho jati hain.', ok: 'Switch to API' }))) return;
    await saveSettings({ mode, youtube: { mode: ytMode } }, 'Saved');
  },
  'yt-channel': async () => {
    const r = await api('GET', '/api/youtube/channel');
    toast(r.connected ? `Connected: ${r.channel?.title || 'channel'} (${fmtN(r.channel?.subscribers)} subscribers)` : 'YouTube is not connected', !r.connected);
    await refresh();
  },
  // ---- Keys page: value sirf input se seedha API ko (state mein kabhi nahi), jawab = page ka naya status
  'key-save': async (btn) => {
    const input = document.getElementById(`key-${btn.dataset.name}`);
    const value = String(input?.value || '').trim();
    if (!value) return toast('Pehle key paste karein', true);
    const r = await api('PUT', `/api/keys/${btn.dataset.name}`, { value });
    if (input) input.value = '';
    state.keys = r;
    toast('Key saved');
    redrawKeys();
  },
  'key-delete': async (btn) => {
    const x = (state.keys?.keys || []).find((k) => k.name === btn.dataset.name);
    if (!(await ask({ title: 'Delete this key?', body: `<b>${esc(x?.label || btn.dataset.name)}</b><br>Robot agle run se is key ke baghair chalega.`, ok: 'Delete', danger: true }))) return;
    state.keys = await api('DELETE', `/api/keys/${btn.dataset.name}`);
    toast('Key deleted');
    redrawKeys();
  },
  'key-test': async (btn) => {
    const r = await api('POST', `/api/keys/${btn.dataset.name}/test`);
    state.keys = r;
    const ok = r.result?.ok;
    toast(ok === true ? 'Working' : ok === null ? 'Key is not set' : `Failed: ${r.result?.detail || ''}`, ok === false);
    redrawKeys();
  },
  // ---- Shop links (Settings → Shop links): library of the owner's own buy links; the answer = the page's new data
  'shop-reload': () => {
    state.shopErr = '';
    return loadShopPage();
  },
  'shop-save': async () => {
    const name = String($('#shopName')?.value || '').trim();
    const url = String($('#shopUrl')?.value || '').trim();
    if (!name) return toast('Product ka naam likhein', true);
    if (!/^https:\/\/\S+\.\S+$/i.test(url)) return toast('Link https:// se shuru ho', true);
    const editing = Boolean(state.shopEdit);
    state.shop = await api('POST', '/api/shop', { id: state.shopEdit || undefined, name, url, region: $('#shopRegion .on')?.dataset.v || 'world', keywords: String($('#shopKeys')?.value || '').trim(), store: '' });
    Object.assign(state, { shopEdit: '', shopDraft: null });
    toast(editing ? 'Link saved' : 'Link added');
    render();
  },
  'shop-edit': (btn) => {
    Object.assign(state, { shopEdit: btn.dataset.id, shopDraft: null });
    render();
    $('#shopName')?.focus();
  },
  'shop-cancel': () => {
    Object.assign(state, { shopEdit: '', shopDraft: null });
    render();
  },
  'shop-toggle': async (btn) => {
    const l = (state.shop?.links || []).find((x) => x.id === btn.dataset.id);
    if (!l) return;
    state.shop = await api('POST', '/api/shop', { id: l.id, active: !l.active });
    toast(l.active ? 'Turned off: videos will not use this link' : 'Turned on');
    render();
  },
  'shop-delete': async (btn) => {
    const l = (state.shop?.links || []).find((x) => x.id === btn.dataset.id);
    if (!l) return;
    if (!(await ask({ title: 'Delete this link?', body: `<b>${esc(l.name)}</b><br>Agli videos ki description mein yeh link nahi jayega. Bani hui videos nahi badaltin.`, ok: 'Delete', danger: true }))) return;
    state.shop = await api('DELETE', `/api/shop/${l.id}`);
    if (state.shopEdit === l.id) state.shopEdit = '';
    toast('Link deleted');
    render();
  },
  // a product a video used: fill the form with its name, the owner only pastes the link
  'shop-want': (btn) => {
    Object.assign(state, { shopEdit: '', shopDraft: { name: btn.dataset.name || '', region: btn.dataset.region === 'pk' ? 'pk' : 'world' } });
    render();
    $('#shopUrl')?.focus();
  },
  'keys-reload': () => {
    state.keysErr = '';
    return loadKeyPage();
  },
  'run-brand': async () => runRobot({ action: 'brand' }, 'Rebuilding intro & outro (~2 min)'),
  'run-analytics': async () => runRobot({ action: 'analytics' }, 'Updating stats…'),
  'run-check': async () => runRobot({ action: 'check' }, 'Testing connections…'),
};

/* ------------------------------------------------------------- change */
async function setUpload(input) {
  const file = input.files?.[0];
  const kind = input.dataset.upload;
  if (!file) return;
  if (file.size > 4.4e6) {
    input.value = '';
    return toast('File 4 MB se chhoti honi chahiye', true);
  }
  try {
    toast('Uploading…');
    const r = await api('POST', `/api/upload?kind=${encodeURIComponent(kind)}`, undefined, { body: file, type: file.type || 'application/octet-stream' });
    if (r.settings && state.data) state.data.settings = r.settings;
    if (kind === 'logo' && r.url) for (const img of $$('.logo-prev')) img.src = r.url;
    toast('Uploaded');
    await refresh();
  } catch (e) {
    toast(e.message, true);
  } finally {
    input.value = '';
  }
}

/** app.js har "change" par bulata hai; true = yeh Settings ka tha */
function settingsChange(t) {
  if (!t || typeof t.matches !== 'function') return false;
  if (t.matches('#dayBoxes input')) {
    t.closest('.check-pill')?.classList.toggle('on', t.checked);
    const n = $$('#dayBoxes input:checked').length;
    if ($('#perWeek')) $('#perWeek').value = String(Math.max(1, n));
    return true;
  }
  if (t.matches('#perWeek')) {
    const days = SET_DAYS_FOR[Number(t.value)] || SET_DAYS_FOR[3];
    for (const i of $$('#dayBoxes input')) {
      i.checked = days.includes(i.value);
      i.closest('.check-pill')?.classList.toggle('on', i.checked);
    }
    return true;
  }
  if (t.matches('[data-cat]')) {
    t.closest('.cat')?.classList.toggle('off', !t.checked);
    return true;
  }
  if (t.matches('#shopUrl')) {
    if (!state.shopEdit) {
      let host = '';
      try {
        host = new URL(t.value.trim()).hostname;
      } catch {
        host = '';
      }
      if (host) for (const b of $$('#shopRegion button')) {
        const on = b.dataset.v === (/\.pk$/i.test(host) ? 'pk' : 'world');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      }
    }
    return true;
  }
  if (t.matches('[data-upload]')) {
    setUpload(t);
    return true;
  }
  return false;
}

/* Shop links ka "Where it sells" (Worldwide / Pakistan): sirf form ka chunao, "Add link" par jata hai */
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('#shopRegion button');
  if (!b) return;
  for (const x of b.parentElement.querySelectorAll('button')) {
    x.classList.toggle('on', x === b);
    x.setAttribute('aria-pressed', String(x === b));
  }
});

/* Settings ke segmented controls (Publishing, Video, Review): click par chunao badlo (bar bar chalne se farq nahi parta) */
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('#modeSeg button, #ytSeg button, #musicSeg button, #ambSeg button, #reviewSeg button');
  if (!b) return;
  for (const x of b.parentElement.querySelectorAll('button')) x.classList.toggle('on', x === b);
  if (typeof state !== 'undefined') state.dirty = true;
});
