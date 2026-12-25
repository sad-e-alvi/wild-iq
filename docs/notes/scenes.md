# Package B — AI pictures (`feat/scenes`, 2026-12-18)

The clip picker is gone: there are no stock clips, no Wikipedia or person pictures, no Archive, NASA or Commons
videos, and no name-card painting. Every script line now gets a scene, an AI picture or a card.

## What was built

| File | What it does |
|---|---|
| `worker/lib/scenes.js` (new) | Wording rules only, with no network. `sanitize` removes holy names (prophets, Ahl-e-Bait, Sahaba, angels, names of Allah) and on a holy line removes every person. On other lines people are kept only as "a tiny distant figure seen from behind", "a far-away crowd / army of tiny figures seen from behind" or "a distant caravan of camels". It removes writing (Quran → "a closed old book wrapped in green cloth on a carved wooden stand", books → closed, scrolls → rolled up; text, signs, banners and calligraphy are taken out), and modern things in an old era, immodesty, idols and crosses, gore, glowing robed figures, faces and bodies. Prompts are positive only: a forbidden thing is never named. Also: `styleOf` (era + one fixed look), `planLine` (scene / place / ayah / hadith / name → plan + `sig`), `isHoly`, `visionPrompt` / `readVerdicts`, `FALLBACK_SCENES`, `VIEWS`. |
| `worker/lib/aiimage.js` | Cloudflare FLUX.2 klein only (the Gemini image route is removed). `drawScene({prompt})` draws a 1024x576 picture on the cheap model (≈59 neurons, upper bound 104) and retries 3 times on busy (429/3040/5xx). Daily ledger: db `cf-neurons:<UTC day>` = `{n, pics}`, cap `CF_DAY_NEURONS` (default 9,500). Over the cap it throws `capError()` = `UserError(…, 429)` + `{ wait: 'neurons', until: <next 00:00 UTC ISO>, cap: true }`. Quota 3036 does the same. `cfTest` also books its 7 neurons. Thumbnails: `canDraw`/`canDrawFree` are false, `drawImage` returns null, and `defaultScene` / `panelScene` give only respectful recipes (desert at dawn, empty courtyard, oil lamp, or the named place from far away; no face, person, holy figure, arrow or shock). |
| `worker/steps/visuals.js` | `pickVisuals(video, onLine, settings, io)`, the scene drawer (below). `scenePlan(video)` = cliptest. `thumbData` is kept for seo.js. |
| `worker/lib/stock.js` | Slimmed to: `placePhotos(place)` (Commons `filetype:bitmap <place name>` only, CC/PD, JPEG/PNG, wide 1.15–2.6 and ≥1000 px; rejects painting / drawing / miniature / manuscript / engraving / illustration / calligraphy / map / portrait / people-in-front by title, description and categories; the place's own words must appear; 30-day cache), `searchPlaces` (the same search without cache), the Wikimedia clock, `fetchTo`, `wmThumb`, `wmDownloads`, `isWm`, `socialFile`, `clipFile`, `clipStart`. `findPhoto` returns null (seo.js still imports it). |
| `worker/lib/mock.js` (picture part) | `draw` (4 test patterns: a real 1024x576 JPEG "AI scene n" with ffmpeg, otherwise a 64x36 PNG checkerboard), `vision` (all ok, no people), `placePhotos` (one test photo with ffmpeg, otherwise none), `testPng`. The old clip / portrait / film media are removed. |
| `worker/run.js` | `visuals:` line (no aicard), `cliptest` = `scenePlan(v)`. |
| Deleted | `worker/lib/aicard.js`, `onscreen.js`, `sources/{archive,commonsvideo,nasa}.js`, `tools/check-people.js`, `tools/check-sources.js`. |
| `tools/check-scenes.js` | 15 rules (below). |
| `tools/check.js` | Old clip / source / aicard / bracket-name blocks removed. Their still-valid parts are in `sceneLeftovers()` (thumbPlan, hookText/labelFor, sceneSubject, aiLift, Wikimedia links, `#t=`, cfWhy kinds, canDraw false) and `fxWithin()` (within + fx timeout). thumbLists now tests the respectful recipes instead of the old FLUX/thumbPrompt recipes. Two expectations changed because of this package: upload guide "Altered content" is now **Yes** on the MOCK video (it has AI pictures), and the demo keeps `videos/<id>/scenes/<line>-1.jpg` files. |

## How a line is filled (pickVisuals)

1. `planLine` for each line. `ayah` → `{kind:'ayah', url:'ayah:12:4', ref, surah_no, surah_name}`, `hadith` →
   `{kind:'hadith', url:'hadith:bukhari:1', book, number, book_name, grade}`, `name` → `{kind:'card', url:'card:Name', name, sub:''}`;
   no picture. An old line shape (`stock/real/map + query`) is treated as `scene`.
2. Reuse: when the record is the same version (`v: 1`) and style, a line with the same `sig` and shots is kept as it is.
3. Slots: one per picture line, two when the voice is ≥ 9 s (`audio.lines[].dur`). Each slot's tries are:
   - scene: picture → strict (people-free, "seen from far away, quiet and empty");
   - place: Commons photos (up to 4) → AI picture of the place from far away → strict;
   - second shot: one try only; if it fails, the line has one shot.
   Drawing runs 3 at a time, then the vision check runs in batches of 6, round after round.
4. Still nothing → the passed picture of a line up to 3 lines away (a holy line only takes one with `people:false`)
   → a fallback scene (`FALLBACK_SCENES`, checked by the holy-line rule) → `picked:'none'`. If more than 1/3 of the
   picture lines are empty → `UserError 503`.
5. The vision check is fail-closed. An error with a status (key, quota, busy), or a missing verdict asked twice,
   gives `UserError 503` "Tasveeron ki jaanch (Gemini vision) nahi chali …". Pictures drawn so far stay stored.
   A plain error (bad or blocked answer) → the batch is asked one by one; a single blocked picture is rejected.
6. Memory: every picture is stored as `videos/<id>/scenes/<line>-<n>.jpg` (JPEG via sharp when available, otherwise
   the bytes as they came) and in db `scene:<hash(video|line|model|size|prompt)>` = `{url, model, w, h, neurons, at,
   verdict}` for 400 days. File numbers come from `scenes-n:<id>` and never overwrite an older file. Place verdicts
   are kept in `placeok:<hash(url)>` (30 days). Re-render, Retry and the day after a neuron stop draw nothing again.
7. Replace clip (`run.reshoot` empties a line and adds its urls to `rejected`): that line's `round` goes up by 1, so
   both shots get new angles (`VIEWS`), and rejected urls are never used again. Other lines are kept.

Record (Contract 2): `{ v:1, script_key, style, era, model, lines:[{ id, type, holy, sig, kind, url, poster:'',
source, credit, page, shots, picked, rejected, round, scene, place, subject }], missing, subjects:[],
photo_credits:['<place> — <artist, licence>'], sources:['Wikimedia Commons'] (only when a photo is used), counts:{drawn,
reused, neurons}, seen:{n, ok, why}, at }`.
AI shot: `{kind:'image', url, ai:true, source:'Cloudflare FLUX', credit:'AI image', scene, w:1024, h:576}`.
Photo shot: `{kind:'image', url, source:'Wikimedia Commons', credit, page, w, h}`.
`picked`: `ai | redraw | place | place-ai | near | fallback | ayah | hadith | name | none`.

## Log lines after a real run

- `visuals L7 [scene, muqaddas] AI tasveer ×2 — "<scene>"`: one line per script line. "KHAALI" means no picture.
- `visuals L7: AI tasveer rad (people) — agli koshish`: every vision rejection.
- `visuals: 60 lines — AI 58 (nayi tasveerein 64, yaad se 0), asli photo 2, card 6 · dobara bani 3, qareeb ki 1, saada 0, khaali 0 · neurons is dafa ≈3,800, aaj 3,800/9,500`
- `visuals: jaanch (vision) — 70 dekhi, 66 theek, rad: people 3, text 1`
- `visuals: Wikimedia — 3 sawal, 2s intezar, 0× 429/503`
- `ai tasveer: flux-2-klein-4b → …`: a Cloudflare answer that was not a picture.
- cliptest: `cliptest: andaaz — Set in …`, then `cliptest L5 [place] prompt: … | talash "…" → 2 photo mili: …`.

## Not checked on the laptop (the first real run must show)

- A real Cloudflare answer (multipart, `result.image`), the real neuron count against the Cloudflare dashboard
  (my estimate is 59 per picture), and the 3036 text.
- A real Gemini vision answer to `visionPrompt` (format `{"verdicts":[…]}`, numbering from 0), and how strict it is.
  Watch the `rad:` tally. Too many `people` rejections on non-holy lines means the redraw / fallback share goes up.
- A real Commons search for Islamic places (Masjid al-Haram, Masjid an-Nabawi, Jabal al-Nour…) through the filters.
  The aliases (Makkah/Mecca, Madinah/Medina) are a small list. Run `cliptest` on a real script first (free).
- sharp is not on the laptop, so JPEG conversion and the 512 px vision thumbnail ran only through the fallback path.
- The quality of the pictures themselves. First real run: open 10 pictures and check for faces, letters and figures
  on holy lines.
- `selftest`: should show test-pattern scenes ("AI scene n") on every non-card line.

## Requests to other packages / integrator

- **D (flow):** when the visuals step throws with `e.wait === 'neurons'`, record `e.wait`/`e.until` (run.js keeps
  only `e.budget` today) and resume the video after `until` (00:00 UTC = 5 am PKT) with `from:'visuals'`. Nothing
  else is needed: the drawn pictures are in memory. Remove the Pexels / Pixabay key tests (steps/check.js, public
  `OPTIONAL_CONN`), the paid `aiimage` / `GEMINI_IMAGE_KEY` row, and the cliptest `from=lite/none` input (it is
  ignored now). `uploadkit` "Altered content" = Yes is correct now: every video has AI pictures. The dashboard
  shows "Replace clip" on ayah / hadith / name lines too (their `url` is `ayah:…`). It is harmless, because the
  same card comes back, but it could be hidden (`x.kind !== 'image'`).
- **C (look):** draw the `ayah` / `hadith` / `card` shots (render.js today downloads `clipFile(s.url)` and falls back
  to a neighbour). Thumbnails: use shots with `ai:true` (files `videos/<id>/scenes/<line>-<n>.jpg`). `aiimage`
  `canDraw()` is false and `drawImage()` returns null, and `defaultScene`/`panelScene` are respectful if called. Remove
  the `findPhoto` call (it returns null). The mock no longer gives a portrait, a pillar picture or an archive film,
  so those render paths are no longer covered by selftest.
- **A (deen):** `prompts.subjects` / the clip-pick prompt (prompts.js ~322–344) are no longer called and can go.
  Please give `visual.scene` in plain English that describes a place, objects and light. Keep people optional; the
  sanitiser handles them. Give `visual.place` as "Name, City" (the part before the comma is matched against
  Commons), and set `visual.holy` on every line about a prophet, Sahabi or Ahl-e-Bait. The MOCK script should
  contain scene / place / ayah / hadith / name lines so that the full flow covers the cards. seotext's AI sentence
  ("…jahan asli tasveer nahi mili") is no longer accurate, because all scenes are AI now.
- **Integrator:** CLAUDE.md should say the old clip rules (stock, Wikipedia subjects, Archive / NASA / Commons
  video, aicard, onscreen) are gone. The default model list `CF_IMAGE_MODELS` stays 4b, then 9b, and 9b is never
  used for scenes (over 120 neurons).

## Moving clips (2026-12-19)

The owner asked for fewer still pictures: "short mai sary images he lgi hy, clip bna kr lagany ya dhond kr", "imagination
k liye ai sy clips bnwa lo", "clips real lgy, image kahi kahi agar zaroori ho", and later "8 min ki video par kharcha kam
aaye lekin video bohat achhi bane". New file `worker/lib/clips.js`; the order on every picture line is now:

1. **Real stock clip (free)** from Pexels and Pixabay. This runs only when PEXELS_API_KEY or PIXABAY_API_KEY is set
   (Settings → Keys).
   - One Gemini call per video (`clips.queries`, in groups of 40 lines) gives each picture line two search terms
     (1–4 English words) and a `gist` (what the line means).
   - Terms with banned words, and person words on holy lines, are dropped in code (`readQueries`).
   - The first shot tries up to 3 clips (term 1, term 1, term 2). The second shot of a long line tries 1 clip, then
     its one picture try.
   - The vision check sees 4 frames of the part the video will show (the first 14 s) in one 2×2 sheet. The sheet is
     made with ffmpeg on the runner from the clip's smallest file (`frameSheet`).
   - The prompt row is `STOCK CLIP … Line is about: <gist>`. The same rules apply as for pictures, plus `fit`: the
     clip does not suit the line, or would look out of place in a calm Islamic video. On a holy line any human figure
     fails. OLD ERA applies except on place lines (a place as it is today is fine).
   - A clip is used once per video (`ctx.taken`) and never in another video (`clipused:<id>`, kept 365 days).
     Search results are cached 7 days (`clips:<hash>`).
   - Shot: `{ kind:'video', url, source:'Pexels'|'Pixabay', credit:'Pexels / <maker>', page, w, h, dur, poster,
     clip_id, query }`. The line gets `picked:'clip'`, `poster`, `q`, `gist`. `visuals.sources` adds Pexels and
     Pixabay, so the description says "Footage: Pexels, Pixabay".
2. **AI picture**: the path above, unchanged.
3. **AI clip (paid, fal.ai)**. This runs only when FAL_KEY is set and Settings → Video → AI clips → Monthly limit is
   above $0. The default limit is $0, so AI clips are off.
   - It runs after the picks (`animate`), on the line's own AI pictures (`ai` / `redraw` / `place-ai`, never `near` or
     `fallback`).
   - Cap: 8 per long video and 3 per Short. Clips already on kept lines count toward the cap.
   - Order: hook lines first, then evenly spaced through the rest of the video.
   - Model: Hailuo-02 by default (6 s, $0.27; Kling 2.5 Turbo Pro, 5 s, $0.35, is the other choice). The price comes
     from fal's pricing API, or from the table if that API is down.
   - The spend is written **before** the request (`aiclips:<YYYY-MM>`). It is refunded only when fal never queued the
     request (`e.unsent`).
   - The picture goes as a data URI, through the queue REST API (submit, poll status_url, read response_url).
   - The clip is stored as `videos/<id>/scenes/<line>-<n>.mp4` and remembered in `aiclip:<hash>`, so a retry never
     pays again. Its 4 frames go through the vision check (`AI CLIP` row).
   - Shot: `{ kind:'video', url, ai:true, source:'fal.ai (Hailuo-02)', credit:'AI clip', scene, from:<picture url>,
     dur }`.
   - If the clip is rejected, fails, hits the limit, or the key or balance fails (401/402/403 or "balance", which stops
     the rest), the picture stays. The video never stops because of AI clips.

Other changes:
- render.js: a clip shorter than its shot plays slower, up to 1.6×, and only then loops (`clipSlow`). `shotSrc`
  passes `dur`.
- Thumbnails use an AI clip's own picture (`from`). Stock posters are used only when a video has no AI picture at all.
- "Replace picture" rejects the AI clip's picture too (`from`, run.js `reshoot`).
- The description says "Is video ki aksar tasveerein aur clips AI se bane khayali manzar hain." when AI clips are in
  the video.
- The upload guide's "Altered content: Yes" already counts `ai: true`.
- Key tests: Keys page → Pexels / Pixabay (one search, no download) and fal (pricing API, no clip, no cost).
- Settings → Video has a Real clips status, plus the AI clips monthly limit, per video, per Short and model. The
  Approve-script dialog adds "AI clips: N tak (≈ $X)".

Log lines to look for:
- `visuals L7 [scene] asli clip (Pexels, "desert dunes")`
- `visuals L7: clip (Pixabay, "…") rad (fit) — agli koshish`
- `visuals L1 [scene] AI tasveer → AI clip`
- `visuals: clips — asli N (nayi N), AI N (nayi N ≈ $X, yaad se N), khari tasveerein N · AI clips ki hadd 8 / video, $40 / mahina`
- `visuals: AI clips ruk gayin — …`

Not verified yet (no keys on 2026-12-19):
- A real Pexels or Pixabay search.
- The ffmpeg frame sheet on the runner.
- A real fal request: data URI accepted, field names `image_url`, `prompt`, `duration` "6", `resolution` "768P"
  (taken from fal's OpenAPI pages), and the error shown when the balance is empty.
- How often Gemini says `fit`.

Check the first real run's log for the lines above, and look at 5 clips by eye.
