# TOOLS — abhi kya laga hai, aage kya lagana hai

Naye laptop par clone kar ke code behtar karna ho to yeh file + `CLAUDE.md` parhein. Har tool ke saath likha hai
**kahan** plug hota hai aur **kitna** kharcha.

## Abhi laga hua (v1)

| Kaam | Tool | File | Kharcha |
|---|---|---|---|
| Topic/trend signals | Google Trends PK RSS, competitor YouTube RSS, news RSS, Wikipedia | `worker/lib/sources.js` | free |
| Research, script, SEO | **Gemini** (JSON mode; grounded search research ke liye) | `worker/lib/llm.js`, `prompts.js` | free tier |
| Script quality upgrade | Claude Opus 5.5 (`LLM_PROVIDER=claude`) | `llm.js` | pay-as-you-go |
| Awaaz | **ElevenLabs** `eleven_v3` mood tags, fallback `eleven_multilingual_v2` | `worker/lib/voice.js` | $22/mahina (Creator) |
| Clips / photos | **Pexels**, **Pixabay** (free), **Wikimedia Commons** (real/map) | `worker/lib/stock.js` | free |
| Render | **ffmpeg** on GitHub Actions (ubuntu) | `worker/lib/render.js`, `ffmpeg.js`, `captions.js` | free (2,000 min/mahina) |
| Thumbnail | **sharp** (frame + text) | `worker/lib/thumb.js` | free |
| Upload | Manual kit (default) / YouTube Data API v3 | `worker/steps/publish.js`, `youtube.js` | free |
| Analytics | YouTube Analytics API | `worker/steps/analytics.js` | free |
| Notification | Telegram bot | `worker/lib/notify.js` | free |
| Data / files | Upstash Redis + Vercel Blob | `db.js`, `files.js` | free |
| Dashboard | Vercel Hobby, plain HTML/JS | `public/`, `api/index.js` | free |

## Aage lagane ki tarteeb (sab se zyada faida pehle)

### 1. YouTube API mode (zero kharcha, sab se bara faida)
- Google audit pass → Settings → YouTube → **API**. Upload, schedule, thumbnail, Urdu captions sab auto.
- Code pehle se hai. Sirf secrets + audit. Dekhein `docs/SETUP.md` Qadam 10.

### 2. Background music library (free)
- Abhi `brand/music/` khaali hai → video bina music ke banti hai (ya placeholder).
- YouTube Audio Library / Pixabay Music se **royalty-free** MP3 download karein, naam mein mood ka lafz rakhein:
  `horror-1.mp3`, `suspense-1.mp3`, `serious-1.mp3`, `curious-1.mp3`, `tech-1.mp3`, `epic-1.mp3`, `calm-1.mp3`
  (poori list `brand/README.md`). `render.js pickMusic(mood)` naam se chunta hai. Commit kar dein (< 5 MB har file).

### 3. AI images jab stock na mile (fal.ai FLUX, ~$0.03/image)
- Hook: `worker/lib/stock.js findVisual()` — sab sources fail hon aur `hasKey('fal')` ho to generate.
- Prompt: `visual.query` + "cinematic, documentary still, no text". Size 1920x1080, Shorts ke liye crop ho jata hai.
- Realistic AI images ke baad Settings → **synthetic label** on karein (YouTube policy).
- Alternative: Gemini image model (free tier) agar fal nahi lena.

### 4. Claude script writer (quality jump, ~$0.10–0.30/video)
- `LLM_PROVIDER=claude` + `ANTHROPIC_API_KEY` GitHub Secrets mein. Gemini research ke liye rehta hai (free grounded search).
- Fine-tune: `worker/lib/prompts.js script()` — Haider Tv style ke 2–3 real script excerpts "example" ke tor par dalein.

### 5. Thumbnail 2.0
- Abhi: video frame + bara yellow text. Agla: **AI image + chehra/reaction** (fal FLUX) ya **2 panel** (before/after).
- Hook: `worker/lib/thumb.js makeThumb({bgFile,...})` — bgFile koi bhi image ho sakti hai.
- YouTube Studio "Test & compare" (3 thumbnails) manual mode mein bhi free hai — robot 3 banata hi hai.

### 6. Learning loop 2.0
- Abhi: category weights views se. Agla: **hook ka style** (sawal / number / dar) aur **title pattern** bhi track karein.
  `worker/steps/analytics.js` mein `learned` object barhayein; `prompts.js topics()` ko `learned` pehle se milta hai.
- YouTube Analytics `audienceWatchRatio` se "kahan log chhor gaye" → script prompt mein "pehle 30 sec" ki sakhti.

### 7. Comments + community (API mode ke baad)
- Pinned comment auto (code: `publish.js` mein `commentThreads.insert` add karna; SEO `pinned_comment` pehle se hai).
- Comments ke top 20 ka Urdu reply (Gemini) — naya step `worker/steps/comments.js`, Settings mein on/off.
- Community post (poll) har video ke saath — Data API support nahi, skip ya manual.

### 8. Shorts 2.0
- Abhi: lambi video se 2 cut (hook title + end card). Agla: **alag se likhe hue 45-sec scripts** (prompt `script()` mein
  `shorts[]` pehle se hai, sirf render ko alag TTS dena hai) → zyada viral, awaaz +$0.10/Short.

### 9. Doosri zabanein (scale)
- Same pipeline, `prompts.js system()` mein language param → Hindi channel (Roman Hindi captions pehle se hain).
  Naya channel = naya repo clone + apne secrets. Mat milayein ek repo mein (simple rakhein).

### 10. Render tez / sasta
- GitHub free minutes khatam hon (7 videos/hafta par mumkin) → **self-hosted runner** (koi bhi purana PC/VPS $5)
  — `run.yml` mein `runs-on: self-hosted`. Ya Modal/Fly machine. Code same.

## Jo kabhi NAHI lagana
- Doosre channels ki clips/ audio (copyright + policy).
- Fully auto publish pehle 30 din (Approve mode rakhein; "mass-produced" policy).
- Keys dashboard/code/chat mein.
- Framework (React/Next) ya build step — maqsad simple rakhna hai.
