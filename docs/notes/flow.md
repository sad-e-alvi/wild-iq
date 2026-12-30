# Package D — flow, Keys page, dashboard (feat/flow)

Written 2026-12-18. Checked with `node tools/check.js` (through the lock helper) and its new part, `tools/check-flow.js`.
Nothing has been run against real services: there are no keys on the laptop and the tests use MOCK.

## What it does now

### Keys in one place (owner brief point 16)
- **Base keys**, set once:
  - GitHub Secrets: `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `KEYS_SECRET`.
  - Vercel env: `APP_PASSWORD`, `AUTH_SECRET`, `KEYS_SECRET`, `GH_TOKEN`, `GH_REPO`, `CRON_SECRET`, and the Upstash pair.
- **Service keys** go on **Settings → Keys**. They are kept in db key `keys`, encrypted with AES-256-GCM.
  - The cipher key comes from scrypt over `KEYS_SECRET` with a fixed salt.
  - The key name is used as AAD, so a value copied under another name will not open.
  - Code: `worker/lib/keys.js`.
- **Write-only page.** It shows Set / Not set / Locked / From env, the last 4 characters, the save date and who saved it.
  - Each key has a paste field, **Save** and **Delete**; each card has a **Test** button.
  - Every response goes through `Keys.scrub()`, which replaces any key value found in a response with `••••`.
- **Audit log.** Every save, delete and test is logged with the user's name and the key name only.
  - A test entry is logged as `NAME: OK / FAIL / not set`.
- **Wrong or missing `KEYS_SECRET`.** Every key shows "not set" (Locked) and nothing throws.
  - Save refuses with a clear message (503).
  - The page shows a red alert.
  - If the robot reports keys it could not open (the two secrets differ), the page shows a yellow alert.
- **The robot (`worker/run.js main`).** It calls `Keys.loadKeys()` before it logs anything.
  - First it prints `::add-mask::<value>` for every stored value, then it sets the env.
  - A real env value always wins over the stored one.
  - `run.yml` passes only the base secrets. The old per-service secrets stay as optional fallbacks.
  - `selftest` gets an empty `KEYS_SECRET` and `MOCK=1`, so it never sees the real database.
- **The dashboard.** It runs `loadKeys({ maxAge: 60 s })` on the server only, which covers the voice preview, Test and YouTube.
  - On the first request in a new process it saves its own URL to db `app`. The robot reads `APP_URL` from there for the Telegram link.

### Script approval (Contract 3)
- **Settings → Review** has the switch; it is **On** by default.
- **The gate.** After the script step the video gets status `review`, step `script`. No voice call is made.
  - Telegram sends "📝 Script tayyar hai — approve karein" with the line count, the voice characters and the cost.
  - The message goes out once per script (`review.asked_at`).
- **Today shows a "Script waiting for approval" card.**
  - It lists every line with its section, and the Quran or Hadith reference for that line.
  - Fixed lines carry a "Verified · locked" tag.
  - It shows the voice characters, the cost and the length.
  - Its buttons are **Approve script**, **Edit line** and **Rewrite script**.
- **Approve** calls `POST /api/videos/:id/approve-script`.
  - It records `review.approved_at`, `review.by` and `review.hash`; the hash is `guards.scriptHash`, so the approval is bound to that exact script.
  - It then sends the robot `make --from voice`. The characters check runs first (402 if there are too few).
- **Edit line** calls `POST /api/videos/:id/edit-line`.
  - It refuses digits (Latin or Urdu) and Latin letters in `text_ur`, an empty line, more than 600 characters, and `fixed` lines (409).
  - Each edit is stored in `review.edits` as `{line, at, by, from, to, from_roman, to_roman}` and goes to the audit log.
- **Rewrite script** is `retry from script`.
  - When approval is on, there is no voice-budget check, because voice is not made.
  - It clears `review`, so the new script needs a new approval.
- `selftest`, and `from voice` (an owner action), skip the gate.
- The drawer of a review video has an **Approve script** button.
- The Library has a "Script to approve" filter.

### Script one day early
- The daily run (about 6 AM PKT) also handles **tomorrow** when tomorrow is an upload day. The video's date stays the upload day.
- **Approval on:** the run makes the research and script, then stops at the gate. The owner approves at any time that day, and the video is made right away.
- **Approval off:** the whole video is made the day before.
- **On the upload day:** if the video is still in review, a Telegram `review_reminder` goes out once (`review.reminded`).
- **Today's own work comes first.** This covers a missing video, a resume or a carry-over. Tomorrow is handled only when today is fine and this run made nothing.
- **One new video per run-day** (`run.made_new`). A second run that day does not start another.
- **Cloudflare neurons wait.** Package B's error has `wait: 'neurons'` and `until`.
  - The video is marked `wait` / `wait_until`, and a Telegram info message goes out instead of "failed".
  - The daily plan is `later` until `until` has passed, then `resume`. It does **not** count against the two resumes.
- Calendar slots show "Script `<day before>`". Today shows a "Tomorrow is an upload day" line.
- **Hidden setting `schedule.day_before`** (default true; it is not in `DEFAULT_SETTINGS` and not in the UI).
  - `false` means the old same-day behaviour.
  - The old tests in `tools/check.js` start with `review.script_approval:false` and `schedule.day_before:false`.

### Other
- **Step minutes.** Every step logs `== <step> (<id>) done · N.N min` or `failed · N.N min`. The drawer stepper already shows `steps[x].ms`.
- **Upload guide:** category Education (27), with `seo.js category_id '27'`; not made for kids; altered content **Yes** whenever the pictures are AI-made (`ai:true`, Cloudflare/FLUX source, or "AI image" credit); playlist from `categories.playlistOf`.
  - The golden hashes in `check.js` were updated. Only the `altered` and `category` hints changed.
- **Settings tabs:** Channel, Voice, **Video** (length 8–15, captions, music **Off**, ambience **On**), Schedule (Mon/Wed/Fri/Sun recommended), **Review**, Categories ("Sensitive — starts off" badge on the 9 sensitive ones), Publishing (the synthetic-label switch is gone), **Keys**, System.
- **System tab:** the rows for Claude, Pixabay, Pexels and Google AI images are gone, and Cloudflare is required.
  - Its text points service keys to Settings → Keys.
  - A new "Database usage" card shows the estimate below.
- **Setup checklist:** no stock-video key. It asks for Gemini, ElevenLabs and Cloudflare, each with a link to Settings → Keys.
- **Old-channel text removed:**
  - "Clips" is now "Pictures".
  - The competitor and trend "signals" card is gone.
  - The "Pakistan mein bijli" placeholder is gone.
  - The voice hint no longer says "facts aur raaz".
- `tools/dev.js` local password is `alvi-local` (was the other channel's).

## Upstash Free (500,000 commands a month, 10,000/s, 250 MB, iad1)
- `db.commands()` counts Redis commands: GET, SET, DEL and MGET count 1 each, `update` counts 2, and each SCAN page counts 1.
- `tools/check-flow.js dbCost` measured on MOCK + local db, 2026-12-18:

  | What | Commands |
  |---|---|
  | One `/api/state` from a new process (keys read too) | 13 |
  | One `/api/state` in a warm process | 12 |
  | One whole video (`make`) | 306 |
  | One daily run when tomorrow's video already exists | 28–30 |
  - `worker/lib/db.js COST = { state: 15, video: 400, daily: 40 }`. The check fails if a measured count is higher.
  - A real voice step writes progress per take, so a real video may cost a bit more than the MOCK count.
- **Polling** (`public/app.js`):
  - Every 5 s only while a job is queued or running.
  - Otherwise every 3 min.
  - It stops after 20 min with no mouse, key or touch, and while the tab is hidden. Any input refreshes at once.
- **Estimate**, if the dashboard is open 8 h a day: 160 refreshes × 13 × 30 ≈ 62,000 a month. The robot adds 17 videos × 306 + 30 runs × 28 ≈ 6,000.
  - Total ≈ 70,000 a month, about 14 % of the Free limit. Settings → System shows the same estimate.
- Job and health writes from `run.yml` steps are included only through `make` / `daily`. The started.js and finish steps add a few more each.

## The look
- In this branch, commit 32ca067:
  - The real logo (`brand/logo.jpg`, shown round) is used for the favicon, the login and the sidebar.
  - Green #0F3D2E, gold #C9A227 and cream #F4EBD9 tokens.
  - The 8-point star replaces the globe.
  - The channel name and tagline come only from `settings.channel` (`paintName`; the HTML has no name in it).
- The distinct composition is done by the style helper on `feat/style`: serif headings, the new login, the girih motif and the gold rules.
- At the end of `style.css` this branch only **appends** classes for the new panels: `.rv-*`, `.key-row`, `.key-test`, `.tag.lock`, `.tag.sensitive`, `.next-day`, `.script-day`. They use the tokens with fallbacks.

## Not verified (needs the first real runs)
- **Keys page on Vercel:**
  1. Save a key; the robot's next run should log `keys: store se N … · KEYS_SECRET ok`.
  2. The GitHub log should show `***` instead of the values.
  3. The Test button should show OK for Gemini, ElevenLabs, Cloudflare and Telegram. The Telegram test sends one message.
- **First real `daily` run on the day before an upload day:**
  - Expect: research + script → status `review` → the Telegram message → **no** ElevenLabs characters used.
  - After Approve: a `make --from voice` job → ready.
- **Neurons wait** with real Cloudflare: a `wait_until` should appear on the record, and the next run should resume without a resume count.
- **`selftest`** must still finish with MOCK and no database (the gate is skipped for selftest).
- The UI was checked only in a vm (`dashboardViews`). It has not been looked at in a browser at laptop or phone width.

## Requests for other packages
- **Whoever owns `worker/steps/publish.js` and `worker/lib/youtube.js`**: the API upload path still falls back to category `'24'`; it should be `'27'`.
  - `brandfx.js`, `prompts.js` and the selftest in `run.js` still hard-code the name "Sad e Alvi". The channel name should come from `settings.channel.name`; the owner chose "Sadaa-e-Alvi".
- **Package A (script):** after an Edit line, `script.chars` / `voice_chars` are not recomputed. The voice estimate uses `guards.voiceNeed`, which counts the lines, so it is still right. The stored number is stale.
- **Package C** (selftest): it relies on the gate being skipped when `ACTION === 'selftest'`.
- **`worker/steps/check.js`** was in nobody's ownership table. Package D took it for the Keys Test button (`testKey`, `KEY_TESTS`), and the robot's "Test connections" still uses `checkAll`.
- **Docs** (feat/docs): the names match this UI: "Settings → Keys", "Settings → System → Test connections", "Locked", "KEYS_SECRET set nahi". The local dev password is now `alvi-local` if the docs mention one.
