# CLAUDE.md — Hacky Tips

Read this before changing anything. The owner speaks Roman Urdu: reply to them in short, simple Roman Urdu.
Dashboard language: **headings, navigation, labels, buttons and badges are English**; short helper hints, confirm
texts, API error messages, notifications and owner docs are simple Roman Urdu. **Everything a viewer sees or hears
(narration, captions, titles, descriptions, tags, cards) is simple global English.**

## Where things stand — read this first (last updated 2026-12-30)

### 2026-12-22: the channel is now **Wild IQ** (@WildIQ), English animal facts for a worldwide audience
- Owner made the YouTube name/handle match (@WildIQ) and uploaded the logo + banner: `brand/wildwow/FINAL-logo.png`,
  `FINAL-banner.png` (realistic ChatGPT images, fitted by `brand/wildwow/chatgpt/banner-fit.html`).
- Converted (PUSHED 4f14d32, 2026-12-22): 10 animal groups in `categories.js` (unknown id →
  ocean); `prompts.js` animal facts (item = one animal/fact; research keys kept: needs = animals, steps = facts,
  result = wow fact, why = how it works, product_tip = daily-life comparison, mistake = myth); `safety.js` rules
  (remedy, touch/feed, gore, pet-toxic, "take N mg" dose; emergency line for bites/stings); scenes/clips/clipfit
  wildlife wording; YouTube category **15 Pets & Animals**; end lines "Subscribe for more animal facts".
- Look: intro/outro/Short card green + gold, bulb → paw (`hackyfx.js`, previewed OK). Dashboard "theme v4" block at
  the END of `public/style.css` (green sidebar, gold active, Montserrat 900 wordmark, last word of the name gold).
- Tests (parts, one batch at a time): check-hacks, check-clips, check-langs, lookAll, newLook, captionStyle OK.
  Still failing (old Islamic test data, listed below): ownFlow, socialFlow, seoPro, thumbLists, sceneLeftovers.
  `worker/lib/mock.js` is still kitchen hacks (tests read it).
- 2026-12-22 later — **special segment per video** (owner: "4 5 unique chezein … 1 1 ho sb pr lg jye, phr wapis
  repeat"): `worker/lib/segments.js`, rotation quiz → Guess the Animal → Who Wins? → True or False? → Myth or Fact?
  (db `segment:n`; Rewrite script keeps `script.segment`). Quiz kinds: the script line after "Number n:" asks the
  question aloud with options (`line.quiz = {head,q,options,answer}`), fx.js inserts a 3 s silent `Q-<id>` row
  (stamp.quiz, tick sound `render.js quizSound`) with 3-2-1, the next line reveals the gold answer (`captions.js
  quizCard`). Myth or Fact = TRUE / MYTH stamp in any group. Stamp words now English (TRUE / MYTH). clipfit drops a
  rewritten line's quiz. Test `segmentsQuiz` in check-hacks. Not yet seen in a real render (look not eyeballed).
  Pre-existing failures also seen: videoFx, listFx, shortFlow.
  PUSHED b7d8cd2. Then standalone Shorts too (owner "DALO"): line 1 IS the quiz ("Guess in 3 seconds: …"), line 2 the
  answer; only the 4 quiz kinds, own counter db `segment:short:n`; trimLong never cuts the answer line; fitLines counts
  the 3 s countdown; renderShort makes the tick + silence for it. PUSHED a4815c5.
  Dashboard: video head tag = its segment (summary.segment / script.segment), Today tile "Next segment" (long next +
  after, Short next) from /api/state segments (segments.upcoming, read only).
- Owner after push: Settings → Channel (name Wild IQ, tagline, logo, end line — saved settings override the code
  defaults), Settings → Rebuild intro & outro, Settings → Categories (reset old saved weights/ids), Shop links =
  animal books / binoculars / pet products.

### 2026-12-22 evening — YouTube module, first real Short, fixes
- **YouTube module** (owner: separate module, schedule from the dashboard, preview + Approve / Reject, Private test first,
  Overview / Setup / History, comment pin manual): `worker/lib/ytmodule.js` (history db `yt:history`, sync db
  `yt:overview`, afterPublish = live_at + channel comment, testUpload), `worker/lib/youtube.js` (OAuth start/callback,
  analytics, comments, notify=false), `api/index.js` routes `youtube/*` + `videos/<id>/reject`, `public/youtube.js`
  (pages #youtube, #ytsetup, #ythistory; dark studio look = CSS block "YouTube module" at the end of style.css), cron
  runs afterPublish + sync, worker action `yttest`. Auto mode (`settings.youtube.mode = 'api'`) only after
  `settings.youtube.test.ok`. Policy 2026-11-02: unverified API projects may upload public (engineering rule 7 below
  is OUTDATED). Test `tools/check-yt.js`. Owner's Google Cloud setup NOT done yet.
- Netlify video delete hides the video at once (removed from db `index` before the robot deletes files).
- First real Wild IQ Short (20261222-e50b) came out BLACK (no clip on any line) and clipfit had rewritten the quiz
  question. Clipfit now never rewrites a quiz line, its answer or a Short's last line (f5ba3b4). Render logs each
  line's clip + shot brightness (`asset: …`, `shots ki roshni`). The owner's Re-render (run 51057454920) was FINE
  (7 real clips, brightness 68–102, 17 MB) and it had to pick the clips again: the first run's `visuals` were no
  longer on the record. Most likely cause: a stale Upstash read right after the visuals write, then a read-modify-write
  (setStep) wrote the old copy back. Fixes (2026-12-22 night): `db.js` sends Upstash's `upstash-sync-token`
  (read-your-writes); `run.js make()` re-reads after every step and writes again if the result is missing (3 tries,
  then the step fails); `render.js fetchAssets` refuses a video where no spoken line has a clip (no black video; Retry
  is free). The stale-read cause is inferred from the logs, not reproduced.
- **New quiz look (owner approved 2026-12-22 night: "hn bnao", "sai lga hy mujhe")** — NOT built in the robot yet,
  only an animated HTML mock (scratchpad `quizlive/live.html`, not in the repo). Four kinds, options are MOVING CLIPS:
  1 Which animal? (3 stacked clip panels A/B/C, 3 s countdown bar + big 3-2-1 + heartbeat, wrong panels grey with a
  red cross, the right panel grows to full screen, name + fact slam, confetti); 2 Guess the animal (blurred clip gets
  sharper with every clue and tick, 3 option chips); 3 Who wins? (two clips split by a diagonal line, VS badge, winner
  takes the screen, number counts up); 4 True or false? (statement, gauge needle swings, MYTH! / TRUE! stamp). Each
  kind has its own colour (gold / green / red / blue). The robot must find a clip for every option animal (wrong ones
  too); no clip → swap that option for an animal that has one. Long videos: 5th segment Myth or Fact stays. The
  quiz look committed in 4079290 (boxes, tick / cross, ring) is the fallback when option clips are missing.
- **Clip quiz, stage 1 BUILT (2026-12-23, Shorts only):** `lib/quizclips.js` (a clip per animal option: clipfit's
  search + Gemini eye; any option without a clip → null → old box look), `segments.js` (Short quiz kinds quiz / animal
  ask for 3 animal options + `quiz.fact`), `run.js` Short `visuals` → `visuals.quiz = { line, clips }`, `short.js
  renderLines` (quizClips on the ask / wait / answer rows), `render.js` (`fetchAssets` panels, `panelArgs` /
  `panelShot`: 300 px header + 2–3 stacked clip bands, slide-in on the first shot, clips continue across ask → wait →
  reveal, wrong bands grey; `renderShort` splits the answer line into 1.1 s reveal panels + its own clip; a failed
  panel shot → plain clip + old look), `captions.js quizPanels` (header chip + question, A/B/C + names, shrinking bar,
  big 3-2-1, COMMENT sticker, tick / cross, then "B IS CORRECT" + name + fact + confetti; `nocap`, `capFrom`,
  `hookFrom`), quiz sound = tick + heartbeat + ding. Free real-ffmpeg test: workflow action `selftest`, topic
  `short-quiz` (mock quiz Short in `mock.js` under MOCK_QUIZ; frames `frame_quiz_*.jpg` in the artifact) — passed on
  branch `quiz-panels` (run 51134390753; 6 frames eyeballed, mock clips are colour bars). NOT yet seen with real
  animal clips: the owner's first real Short after the push is that test. Versus = 2 bands for now. LEFT: Guess the
  animal (blur + clues), Who wins? (diagonal split + VS + count-up), True or false? (gauge + stamp), long videos.
- **2026-12-23 (later): all four Short quiz looks are built and each passed a real-ffmpeg self-test** on branch
  `quiz-panels`: `short-quiz` (3 panels, gold), `short-vs` (2 panels, red; run 51146728017), `short-tf` (True or
  False: `captions.js quizGauge` — statement, gauge with a swinging needle, TRUE / FALSE pills, slam stamp; no extra
  clips; run 51146634811). Frames eyeballed (mock clips = colour bars). A small artifact `selftest-frames` holds only
  the pictures. LEFT: long videos (still the box look), blur-and-clues for Guess the animal, diagonal split for Who
  wins. NOT yet seen with real animal clips.
- First real Short after the clip quiz went live (20261223-a9eb) FAILED at visuals: only 2 of 7 lines got a clip,
  because the deleted octopus Short of the day before still held the octopus clips (`clipused:<hash>`), and the AI gave
  no `quiz` field. Fixes: `clips.js usedBy` frees clips whose video record no longer exists; `segments.cleanQuiz`
  accepts the answer as a word or a letter; `short.js` takes a top-level `quiz` and asks once more when the quiz is
  missing. The voice of a9eb is saved (Retry = no new voice, but that script has no quiz).
- Also found by that test and already LIVE (a2eac2d): `silence.mp3` was written with the AAC encoder, ffmpeg 8 on the
  runners refuses it — every Short with a quiz row stopped at the render. Now `F.ENC_MP3` (libmp3lame).
- The owner's Retry of a9eb then worked (5 real clips, 29 s) but without a quiz (old script). Owner: "mujhe isi video
  mai bhi chye, ya short mujhe acha laga hy" → **Add quiz** (2026-12-23): `steps/short.js addQuiz` — the AI writes
  ONE new opening line (question + 3 animals, `prompts.shortQuizLine`, kind `shortquiz`), id **L0** (old ids and
  their audio files stay), the audio is written back as `partial` so the voice step records only that line (~120
  characters; refused when Settings → Voice differs from the Short's voice, else the whole voice would be paid again),
  visuals keep every old clip and find the new line's clip + the 3 option clips, render again, SEO untouched.
  Dashboard: Short → More actions → "Add quiz" (only when the Short has no quiz) → `POST /api/videos/<id>/addquiz`
  → robot `make --from quiz` (`run.js addQuiz`). Tests: `addQuizPart` in check-hacks; selftest topic
  `short-addquiz` (real ffmpeg run 51163745648 passed, frames eyeballed). PUSHED 2026-12-23 (owner: "push").
  First real run = the owner's click on a9eb (run 51171631064, success): only 114 characters of new voice, 7 old lines
  kept, real Pixabay clips for SEA TURTLE / OCTOPUS / JELLYFISH, 38 s, 25 MB. The first quiz with real animal clips;
  the picture itself was not seen by me (only the log) — the owner's eyes are the check.
- **Long-video quiz (2026-12-23, PUSHED on the owner's "push"):** every quiz of the script
  gets option clips (`quizclips.forScript` → `visuals.quizzes`), 16:9 panels are side-by-side columns under a 190 px
  header (`render.js bodyShots`, `panelArgs`), the True or False gauge has a wide geometry, number-option quizzes
  keep the box look. Selftest topics `long-animal | long-vs | long-tf`; long-animal passed with real ffmpeg (run
  51157837774, frames eyeballed). Found there: the corner tag ("1/3 NAME") sat on the question → `captions.js itemTags`
  now hides the tag while panels are on screen. long-tf (run 51163818547: wide gauge; the tag stays beside the gauge,
  no overlap) and long-vs (run 51164890424: 2 columns, tag hidden) passed too, frames eyeballed. A real long video has
  NEVER been made for Wild IQ: the first one is the real test of clips + quiz.
- **Schedule (2026-12-23, owner: "schedule update kro"; audience = America first, then the rest; owner has a big
  voice account):** long video Wed / Fri / Sun 23:00 PKT (1 PM New York), Shorts 02:00 and 04:00 PKT (4 PM and 6 PM New
  York), 4 Shorts cut from each long video = 12 a week (the night before Wednesday has none). One time for all days
  (per-day times only if Analytics asks for it after 3–4 weeks). Applied ONCE by `state.js migrateSettings` (`US_PLAN`,
  flag `schedule.us_plan_at`; not in MOCK; `paused` untouched; a later change by the owner in Settings → Schedule
  stays). Saved on the real db 2026-12-23 (check run 51169067437). The daily 06:00 PKT run makes a long video by
  itself on Wed / Fri / Sun unless Schedule is paused; in approve mode it waits for the owner's Approve. **Owner the
  same night:** Daily video = PAUSED on the dashboard, and "mai aik video ka 2 short bnaounga baki do manual waly add
  krunga" → 2 Shorts per video (their own Save), the other Short times are for their "Create Short" Shorts.
  `publish.js freeShortSlot` (API mode): every Short, cut or standalone, takes the next FREE Short time — after its own
  long video, and never a time another scheduled Short already holds (`takenShortSlots`); test in check-yt. Schedule
  page hint now explains the America time difference. PUSHED a763d32 (owner: "push"). Automatic scheduling is ON
  (seen on the owner's YouTube page), so these rules are the live path.
- **YouTube → Overview → "Next uploads" (2026-12-23, owner: "is screen pr pta chaly k jo video honi uski konsi video
  lgi … ni hogi tou likha ajye koi video ni publish ni hogi"):** `ytmodule.upcoming` (read only) lists every coming
  time of the next 3 days (long time on video days, Short times daily, PKT + New York time) with what goes there:
  Scheduled (already on YouTube) · Needs your Approve (ready; a ready Short's time is the next free one, a guess until
  Approve) · Being made · Stopped · or the plain line "Koi video nahi — is waqt kuch publish nahi hoga" (long video:
  "Daily video Paused hai", or "robot subah 6 baje khud banayega" while that day's run is still to come). API field
  `upcoming` in `ytPage`, table class `yts-upnext` (`.yts-next` is the Setup pill — do not reuse). Test in check-yt.
  PUSHED db36c8d (owner: "push"); seen only on the MOCK dashboard, not with the owner's real data.
- **2026-12-23 (night), PUSHED on the owner's "jldi kr k push kro":**
  - **Clips may be shared between videos** (owner: "ya wali had abhi utar do … aur ant pr video bnani ho tou wohi clip
    use ho sky ya long bni ho us mai"): `visuals.js clipCand` and `clipfit.js gather` take NEW clips first; a clip that
    another video already used gets its turn only when that search term has no new clip left (shot carries
    `shared: <other video id>`, the log says so). Never twice inside one video. `settings.video.reuse_clips: false`
    brings the old rule back (no dashboard switch). Tests in check-clips (case 2b, clipFit numbers).
  - **YouTube → Overview order** (owner: "ya section nichy show hona chye, uper jo public ho gyi wo ani chye", "dono
    schedule hy"): Published is at the top, Next uploads at the bottom; an uploaded video is in ONE list — Scheduled
    until its time, Published after it (`ytPage wentPublic`; status reads Public once the time has passed and the last
    sync is older than that time). History shows Pakistan time instead of the raw UTC text (`youtube.js ytDetail`); the
    Approve line of a Short no longer shows the long-video time. Tests in check-yt.
  - Robot setup: ONE short apt try (60 s + 150 s limits), then the static ffmpeg at once (apt hung twice in the ants
    Short run and cost 9 minutes). Self-test run 51180762980 passed on the normal apt path.
  - **Video page → "YouTube details" card** (owner: "guide ka button bhi ni hy jisy mujhe pta chaly k youtube pr kis kis
    details video upload hui"; automatic upload only — manual mode keeps the upload guide): `worker/lib/ytmeta.js` is
    the ONE place for what goes to YouTube (`longMeta` / `cutShortMeta` / `soloMeta`); `steps/publish.js` uploads from
    it and writes what it really sent on the record (`youtube.sent`, `youtube.shorts[i].sent`: title, description,
    tags, category, AI label, languages, thumbnail set / failed + reason, captions). `ytmeta.details` → API
    `GET /api/videos/:id` field `ytd` → `state.ytd` → `youtube.js ytDetailsCard` (before upload: "Approve karte hi yeh
    jayega"; after: status + Pakistan / New York time, thumbnail, captions, comment, each cut Short). An upload made
    before this change has no `sent`: the card shows the record's current details and says so. A failed thumbnail now
    writes a History line (usual cause: channel phone not verified, youtube.com/verify). A cut Short's description now
    ends "Full video: <link>" (was the Roman Urdu "Poori video:"; no cut Short had been uploaded yet). Tests in
    check-yt (`uploadDetails`: mock upload of a long video + cut Short + solo Short). The card was seen only as a
    standalone render with the real CSS, not inside the live drawer.
  - **YouTube → Comments tab** (owner: "comment bhi show hony chye … AI write k jawab de skun", "apne msg jo kiya hoga
    wo show ni hoga"): `#ytcomments`, `YT.listComments` (commentThreads allThreadsRelatedToChannelId, newest 60),
    `ytmodule.comments / commentAi / commentReply`, routes `GET youtube/comments`, `POST youtube/comments/ai` (only
    fills the box), `POST youtube/comments/reply` (only on the owner's "Send reply"; History line). The channel's own
    comments are not listed; viewer replies under them are; the owner's replies show small under each comment. Filter
    Not replied / All. Overview Views card now uses the larger of Analytics (2–3 days late) and the sum of public
    videos' live counts (owner saw 0 on top, 106 on the video); "Top countries" (Analytics dimension country, in
    sync → `overview.countries`) under Traffic sources. Tests in check-yt. NOT tried with the real YouTube API yet.
  - **Thumbnails, real look** (owner: "attractive ni bn rhy … click krny pr majboor … cartoon look na dy real dy"):
    `thumb.js realFrames` grabs full-resolution frames straight from the video's real clips with ffmpeg (3 points per
    clip, up to 8 clips, best by sharpness / light / size, hook line first, vertical clips last on long videos);
    `realGrade` (cover + 8% zoom, contrast, colour, sharpen); `realSvg` = vignette + side/bottom/top shade + Anton text,
    white with a thick black outline, last line yellow, up to 4 lines (no word dropped), away from the duration corner.
    No frame, stars, panel, logo or channel name any more (Permanent Marker + gold frame made it look like a cartoon).
    Falls back to the old poster pictures when ffmpeg / frames fail. Video page → More actions → "New thumbnails"
    (`POST videos/<id>/thumbs` → `make --from thumbs` → `run.js remakeThumbs`: same words, new pictures, free; not
    for Shorts or already-uploaded videos). Every run uploads made thumbnails as artifact "thumbnails". Layout checked
    in a Chrome render only; NOT yet seen with real clip frames.
  - **Clip check fixes after the first long video** (Amazon, 20261223-b3d5; owner: "electric eel wali animals pr bs samundar
    k clips", "thank you watching wali do bar boli gyi"): the eye rejected every Pixabay "electric eel" clip, and the
    item swap gave up after jaguar + frog so the eel was never tried. Now groups are tried worst-first, a new animal is
    taken when at most 25% of its lines lack a clip (was 1 line), a rewritten line may not copy another line
    (`clipfit.sameLine`, 80% word match — L84 had become a second "Thank you for watching"), and recap / outro / cta
    lines are never rewritten. Tests in check-clips. Root cause stays: Pixabay alone is thin for rarer animals.
  - **Wikimedia Commons = second free clip library** (owner "HAAN", 2026-12-23; Pexels has stopped giving new keys): no
    key. `clips.js wikimedia / more / wmLicence / wmClip`. Asked only when a search term's Pixabay clips are used up
    (`visuals.js clipCand moreOf`, `clipfit.js gather`), because Commons allows only 9 asks / minute without
    WIKIMEDIA_UA (stock.js clock). Only CC0, public domain or CC BY; never CC BY-SA / NC / ND / GFDL / restricted /
    non-free / unknown. Files 640 px to 1080p (Commons animal videos are often old 640x480 ogg), downloads with the User-Agent (`stock.fetchTo`; UA carries the channel link youtube.com/@WildIQ, owner OK 2026-12-23). Commons search often answers "too busy" from GitHub runners: then `wmByCategory` (Wikidata wbsearchentities → P373 category → files of it and up to 4 sub-categories), proven on Actions (electric eel → Electrophorus electricus). The eye judges
    every clip as before. CC BY credit ("Title" by Author, licence, link) goes in the long description, the solo Short
    description and every cut Short (`seotext.clipCredits`; quiz clips counted too). Results kept 7 days (db
    `clipswm:<hash>`). `WIKIMEDIA_CLIPS=0` turns it off. Settings → System has a "Free clips (2nd library)" row (check
    action `commons`). Commons cannot be reached from the owner's laptop network: only the GitHub check proves it (check runs on quiz-panels 2026-12-23: search 14 eel videos, 10 CC BY but 9 of them 640x480 → hence 640).
    Test `wikimediaPart` in check-clips.
  - **Short hook + comment question** (2026-12-23, owner saw the ants Short at 32% viewed; "1 3 kr dety … quiz ayega na?",
    "2 rhny do" = length unchanged): standalone Short line 1 = the surprising fact in its first words (quiz Shorts: fact FIRST,
    then the question + options, `segments.SHORT_EXAMPLE`; no "Guess in 3 seconds" opener), last line = one easy yes/no or
    one-word question about the animal (`prompts.shortScript`, `segments.shortRule`, Add quiz `shortQuizLine`). Cut Shorts of a
    long video start at the line AFTER "Number n:" (its quiz question or its most surprising fact). Prompt-only; quiz stays.
  - **One-off deep clip search** (2026-12-23, Black panther Shorts 094c / 0d44 stopped at visuals; owner: "kahi na kahi sy
    tou mil jyengy dhndo"): workflow action `clipfill` (`--video`, `--line` empty = all lines, `--topic "name=description|alias|…"`,
    `--from dry`), `worker/lib/clipfill.js` + `run.js clipFill`: every alias gets its turn (30 each, 150 max), 3 Pixabay pages
    (`clips.pixabay` page/per, hits carry `tags`) + Commons, only clips whose tags / title name the animal reach the eye, the eye
    checks only the animal (real, living, no text / faces), clips round-robin over the lines (a repeat continues at #t=),
    visuals record built when the step had failed, quiz panels via `quizclips.forScript`, then render + seo. Dry runs:
    "black panther" alone = 149 junk clips ("black" clouds / crows); with tags 54 clips, only 1 real all-black panther
    (pixabay 263698). No dashboard button. Test `clipFillPart` in check-clips. The owner then saw spotted leopards in 0d44
    (my topic had said "all-black or spotted"): "yaha black panthar ka clips nia ana chye tha" → strict run with "an ALL-BLACK
    leopard or jaguar … never a golden spotted one" (run 51360709423): only 1 passed (pixabay 263698, real black jaguar in a
    zoo, 5 s), so it stopped (min 3). The owner then found more on the Pixabay website: the API search never returns them,
    and Pixabay itself marks all six as `type: animation` (AI / animated: 331444, 325759, 329245, 360793, 272753, 120409;
    dry run 51362700254). So: free real footage of an all-black panther = ONE clip. clipfill topic aliases may now be
    `pixabay:<id>` (`clips.pixabay({ id })`, no name filter, eye still checks, only `type: film`), and with `--line` one
    good clip is enough (whole video still needs 3). DONE (pushed 20d11da, run 51365621292): 263698 on 0d44 L3 + L7, spotted
    clips stay on the lines that say leopard / jaguar. A second black panther Short = the same single clip (owner told).
    The owner asked again ("us mai sary clips black color k panthar k jyen"): advice = no new Short (voice cost), make 0d44
    all-black instead. Pexels' website lists 4 clips titled black panther (ids 30835585, 37343834, 37156661, 37156662; not
    yet looked at); the robot has no Pexels key, so the owner downloads them by hand ("Free download") and they must then
    be put into the robot. The owner downloaded the 4 clips on 2026-12-24 (Downloads: 15817645 77 MB 4K, 15740813
    21 MB 4K, 15740806 15 MB 4K, 13190143 9 MB vertical; the numbers are Pexels file ids, not the page ids above).
    **Own-clip path BUILT 2026-12-24, PUSHED de1dd43 on the owner's "push":** a clipfill alias
    `own:<place>/<name>` = the storage file `own/<place>/<name>.mp4` (Release `dx-files`, asset
    `own__<place>__<name>.mp4`; found with `files.findFile`), no name filter, the eye still checks, length and size
    come from the frame sheet, provider = the place ("Pexels"). Alias `only` = no search by name, only the picked
    clips (`own:` / `pixabay:<id>`). The files are put there from the laptop with `node tools/own-upload.js
    pexels <file> …` (token from git's credential store, never printed), only after the owner's yes for that upload. Test in
    `clipFillPart`. DONE the same day: all four files uploaded (121 MB), dry run 51569149532 on quiz-panels (all five
    clips passed the eye), then the real run 51569777477 on main, topic `black panther=an ALL-BLACK leopard or jaguar
    with black fur, never a golden spotted one|own:pexels/13190143|own:pexels/15740806|own:pexels/15817645|pixabay:263698|only`:
    0d44 L1 + L5 = 13190143 (vertical, 9/10), L2 + L6 = 15740806, L3 + L7 = pixabay 263698, L4 = 15817645 (behind
    leaves, 5/10); render 3.9 min, no new voice. 15740813 was left out on purpose: a spotted leopard rests beside the
    black panther in it (the owner had complained about spotted ones). The quiz panels still show the three option
    animals (cheetah, leopard, lion) — that is the quiz itself. Picture not seen by me (log only): the owner's eyes
    are the check before Approve.
  - **2026-12-24, corrected fact:** the scheduled daily run (51486151624, 6:52–8:17 AM PKT) made Friday's long video
    **20261225-a8d5** by itself, so "Daily video" was not paused then (I had told the owner it was). Its thumbnails were
    made before the HERO push: "New thumbnails" on it gives the HERO look (free).
  - **Thumbnail after upload** (2026-12-23, owner approved b3d5 before making new thumbnails: "aisa button ho phr schedule
    wali video mai bhi thumbnail update ho jye"): "New thumbnails" now also on uploaded long videos; after making them the
    robot sets the chosen one on YouTube (`publish.js sendThumb`: thumbnails.set, `youtube.sent.thumbnail` set / failed,
    History line kind `thumb` or error with the youtube.com/verify hint). Clicking another thumbnail on an uploaded video
    sends it at once (`POST videos/<id>/choose` → `yt_thumb`, toast). YouTube takes ONE thumbnail per video; Shorts none.
    Test in check-yt (uploadDetails 1b). PUSHED 20d11da. Under the thumbnails: Download 1 / 2 / 3 (`.thumb-dl`) for YouTube
    Studio's "Test & compare" A/B test, which has NO API (owner: "jaisy title des krta hy" — not possible). Amazon b3d5 =
    YouTube CX7nEBZMEWU (its thumbnail was set at upload; cut Shorts gX8ooD-RZ2I, Y1a6j21I9b4). "Open in Studio" links
    (owner: "ya link video mai he laga ho schedule mai"): YouTube details card head, the thumbnail download row, and every
    Scheduled row of Next uploads (`youtube.js studioUrl`, from the youtu.be link). Pushed; not eyeballed on the live page.
  - **Thumbnails, HERO look** (2026-12-23, the owner rejected the real look too, third rejection: "abhi bhi thumbnail aisy ni hy
    jisko dekh kr log majboor ho jye click krny pr"). LIVE on main since 2026-12-24 (see the end of this bullet).
    Every thumbnail = ONE animal. `thumb.js heroPicks`: one Gemini call (kind `thumbwords`) picks up to 5 animals and writes
    two-part words from the narration (a = big yellow punch, at most 11 characters; b = white on a red slanted tag, at most
    15; one "wait, what?" fact, no kg / cm punch, everyday verbs are too weak; a number the narration does not contain drops
    the entry — `readHeroWords`). Per animal `heroFrames` takes PNG frames from that animal's own clips (3 points, up to 4
    clips, real still pictures too; a frame that fast seek did not produce is read again from the start), the Gemini eye
    (`heroEye`, at most 6 small frames) picks the clearest face and returns head / body boxes ([ymin, xmin, ymax, xmax],
    0–1000) and which way the animal looks. `heroCrop`: head about 60% of the height at 70% / 30% of the width, mirror
    padding at most 30%, the animal looks toward the words. `heroImage` (sharp): animal sharp and bright, the rest blurred
    and dark (soft ellipse, `heroFocus`). `heroSvg`: words tilted −4°, black outline + hard shadow, yellow arrow to the
    animal. A thumbnail that cannot be made this way (no box, sharp error) uses the real look; MOCK / no ffmpeg = old path.
    Record: `layout: 'hero'`, `lines: [a, b]`, `animal`. `make --from thumbsdry` puts the thumbnails in the run artifact
    only (record, storage and YouTube untouched). `realFrames` writes PNG too (the JPEG encoder failed on some clips).
    Clicking a thumbnail on an uploaded video now asks first (owner saw 3 History lines from 3 clicks: "puch bhi ni").
    Test `heroLook` in check-thumbs (pure parts only; sharp is not on the laptop). Dry runs with b3d5 on quiz-panels
    (no sharp error in any): 51375208092, 51376404761, 51377368494, 51380427560, 51382131388, then one more after aec431f.
    Pictures SEEN (owner allowed the artifact download each time) for 51377368494 and 51382131388: eel "860 VOLTS | IN ONE
    SHOCK" good, glass frog "SEE-THROUGH | WHEN SLEEPING" good, dart frog fine, jaguar bad (the eye kept choosing a frame
    where it lies upside down). Fixes after seeing them: enlarge at most ~1.3x and a lighter grade (the frog had been
    blown up 1.6x and over-sharpened), eye reports `upright` (false = never used), up to 8 candidate animals, frames
    rated 7+ first, 5–6 as spares, then a picked animal's other clip, only then the real look; frames from up to 8 clips
    spread over the animal's lines (first 4 only = the eel's good picture was found in some runs only).
    The eye's choice still varies between runs. Weak spot: words depend on the narration ("WEBBED PAWS | HUNT IN RIVERS").
    **Amazon b3d5: the owner uploaded the eel thumbnail by hand in YouTube Studio at 10:35 PM PKT, before the 11 PM
    release** (file from run 51377368494; copies in Desktop\WildIQ-thumbnails). The dashboard record still holds the old
    three: pressing "New thumbnails" there would replace the hand-set one on YouTube (owner told not to press it yet).
    Later the same night (runs 51406595298, 51407663550, 51409115704): a far-away head (under 15% of the frame) is
    refused, 12 stills, 10 frames to the eye, glued words ("INBUGS") and lone everyday verbs refused.
    **Words in three steps (2026-12-24).** One call that picked the fact AND wrote the phrase
    gave broken words on the free lite models ("860 VOLTS | HOUSEHOLD LAMPS", "158 KG | SWIMS RIVERS") and took the quiz
    answers as facts ("The answer is 158 kg"). Now `thumb.js heroWords`: (1) kind `thumbwords` — two facts per animal,
    never a size / weight sentence (`HERO_METRIC`: such an entry is refused; an entry whose words alone were refused
    stays, without words); (2) kind `thumbphrase` — 4 phrases per fact, written from the fact sentence only; (3) kind
    `thumbjudge` — a strict editor picks ONE phrase per fact (best, next, hook 1–10, broken = not used). Code rules
    (`heroWordRules`): no kg / cm anywhere, every number is in the narration, BIGGEST / ONLY / DEADLY / INVISIBLE …
    only when the narration says that word, no animal name. Candidates reach the eye in hook order. `heroRows` reads
    the lite model's answer in any shape (list, named list, {"1": …}; two dry runs lost a whole step to a changed
    shape). The eye's {"best":-1} is final:
    a second look "without judging the species" put an ordinary green frog under "SEE-THROUGH | BODY" (run 51420758098,
    removed) — the video's glass frog lines carry clips of a common frog, so the glass frog often gets no hero
    thumbnail, and that is correct. Step 2 or 3 failing = the earlier step's words. Tests in
    `heroLook`. Seven more dry runs, 51412583984 … 51420758098. The last one: eel L58 "860 VOLTS | LIGHT UP LAMPS",
    jaguar L10 "WEBBED PAWS | PADDLE CURRENTS", glass frog L49 "SEE-THROUGH | BODY" — three animals, true and readable;
    the editor's taste is still a lite model's (the bigger flash models answer 429 / 503 on the free key almost every
    time). Pictures SEEN for 51420758098 only (owner: "hn dekho"): eel strong, jaguar picture good but soft and the
    words awkward, frog = wrong animal (see above). Run 51432580082 SEEN too, all three bad for layout reasons: the
    eel's "head" box covered the whole body (words on its head), the frog's short arrow curled up into the words, the
    jaguar came from a portrait clip, from behind in water (the eye had been told the words and matched them instead
    of the face), with a second jaguar in the mirror padding. Fixes (f151e0b): `heroEye` asks the boxes again on the
    chosen frame alone at 1024 px (`heroBoxPrompt`), `heroCrop` keeps mirror padding away from the head and moves the
    words to the other side when the head cannot leave theirs, the arrow needs 170 px of room, `heroFrames` drops
    portrait frames when 3+ landscape ones exist, the eye is no longer told the words. Run 51434823798 after that
    (log only): eel L59 "860 VOLTS | FROM BATTERIES", dart frog L22 "TOXIC SKIN | STUNS ATTACKERS", jaguar L10
    "WEBBED PAWS | PADDLE RIVERS". That run SEEN: dart frog excellent, jaguar fine, layouts clean, but the eel came
    from a grainy 1280 px photo (its best still was outside the sample of 12, and full-size sharpness counts noise).
    Fix 6d287bc: up to 24 stills, sharpness measured on a 480 px copy, 1920 px counts more than 1280, the eye sees each
    frame's size and the sharpest-first order; phrase and editor calls use the small model first (the three word
    calls had taken 6.5 minutes waiting on busy big models). Run 51563229180 SEEN (2026-12-24 afternoon): eel L58
    "860 VOLTS | ONE SHOCK" excellent, dart frog L22 "NO POISON | MADE INSIDE" excellent, frog L49 "HIDES BLOOD | TO
    VANISH" clean but the animal is the common green frog the video itself shows on the glass frog lines (the eye
    accepts it in some runs; owner told). Regression parts OK: heroLook, newLook, check-yt, check-clips, check-hacks.
    PUSHED 30944b8 on the owner's "push" (2026-12-24, 3:27 PM PKT): mirror run OK, the live dashboard serves the
    click confirm. Copies of the good ones are in Desktop\WildIQ-thumbnails (5, 6, 7). First real use = the next long
    video's SEO step, or "New thumbnails" on b3d5 (that replaces the hand-set eel thumbnail on YouTube).
  - **Automatic deep search in every video** (2026-12-23, owner: "ab har video aisy he dhondi chye gi" → "KRDO"; PUSHED
    05afb95): `worker/lib/deepclips.js`. (1) Normal search first, as before. (2) clipfit, after its
    rewrites: lines still without a clip → ONE Gemini call (kind `deepanimals`) lists the video's animals (name, 2–4 aliases
    incl. the wider kind / scientific name, "looks", line ids); per animal with 2+ lacking lines (every animal when the video is
    near the limit = force) `clipfill.goodClips` with smaller caps (20 per name, 60 max, frames 3 at a time), eye checks only the
    animal; results in db `deep:<hash(topic)>` 7 days (empty 1 day), at most 4 new searches per step. A clip serves at most 3
    lines (continues at #t= inside the eye's 14 s), never a clip already in this video, another video's clip only after new ones.
    (3) Still fewer than ceil(n/3) + 1 (Short) / + 2 (long) lines with a clip → the script step STOPS before the voice
    (UserError 503, "awaaz ka koi paisa nahi laga"); not when the eye is down or in MOCK (old path). `script.clipfit.deep =
    { animals, lines }`. visuals step "3b" (before neighbours): lines without their own clip get the deep shot (`picked:
    'clip'`, `deep: <animal>`, log "gehri talash"), cached clips come back without a new Gemini look. clipfill's manual action
    now also takes frames 3 at a time. Test `deepPart` in check-clips. NOT yet run for real (first real Short = the test).
  - **One-off eel photos** (2026-12-23, owner: "bs isi ko complete k liye images laga rhy … next bar images use ni krni"):
    workflow action `photos` (`--video --line --topic "electric eel"`, `--from dry` = only find + eye, record untouched),
    `worker/lib/photofill.js` + `run.js photoFill`: real Commons photos of the animal's category (Wikidata P373), only
    CC0 / PD / CC BY, 1200 px+, Gemini eye (living animal, no text / faces), one photo per line (`kind: 'image'`, photoMove;
    tall → pillar), then render + seo; CC BY credit via `clipCredits`. NO dashboard button and visuals / clipfit never
    use photos: videos stay moving clips. Dry run 51332677446 (quiz-panels): 58 files, 15 licence-safe, 9 passed the eye.
    Meant ONLY for 20261223-b3d5 L58–L76. Test `photoFillPart` in check-clips.
  - **"Upload again"** (2026-12-23): the octopus Short stayed "Uploading" (status approved, no youtube.video_id) and NO
    publish run exists for it on GitHub. Cause not proven (the dispatch never reached GitHub?). Now: the drawer shows
    "Upload again" for an approved video in API mode without a YouTube id (`videoCan.upload`, same approve route; publish
    never uploads twice), and the approve route puts the old status back when the dispatch fails.
  - **Short time picker + cut Shorts on separate days** (owner 2026-12-23: "button pr wo time na puchy", "dono short usi
    din … k aik dusra?"). Approve / Upload again of a solo Short (API mode) shows the next 6 free Short times (PKT + New
    York, first one ticked): `GET videos/<id>/slots` (`publish.freeShortSlots`), the choice goes as `{ at }` to approve
    (checked against the free list again) → `video.yt_pick` → `publishSolo` uses it while still free and 20+ minutes ahead.
    Cut Shorts of a long video: the first one at the first free time after the long video, the next one on the FOLLOWING
    day (`publish.cutShortSlot`, also in leftovers and the Next uploads guess). Tests in check-yt. Picker not eyeballed.
  - **Social = three pages** (owner 2026-12-23: "teeno alg alg kro … usi k color"): sidebar group "Social media" →
    `#facebook` (blue), `#instagram` (gradient), `#tiktok` (black + cyan/pink); old `#social` opens Facebook.
    `public/social.js renderSm` on the YouTube module's white cards: account bar (Connect / Reconnect / Disconnect),
    setup steps + redirect / privacy / terms links when not connected, Views / Posted / Coming up / Failed, Posts table
    (PKT + New York, status, views, Retry / Posted it / Open), comments (FB / IG). Setup steps of all three are on ONE
    page `#smsetup` "Social setup" (owner: "ya teeno setup mai daldo yaha bs connect ho"; `social.js renderSmSetup`, green
    tick per finished step); a platform page that is not connected shows only Connect (no keys → disabled Connect + "Open
    Social setup"). `Social.overview` now also returns
    `uploads` (one line per post). Connect now returns to the platform's page. **Approve also starts social posting**
    (`api autoSocial`: any connected account, only when no plan exists; `settings.social.auto === false` turns it off;
    a failure never stops the upload). Eyeballed with seeded MOCK data (headless Chrome). Owner still has to make the
    Meta developer app + Page + Instagram professional account and put the keys in Settings → Keys; TikTok after its
    approval. check-social socialFlow was already failing before this change (old test data).
  - Owner must verify the channel's phone once (youtube.com/verify) or the robot's thumbnail is refused; comment pin
    stays manual (the API has no pin).
- **Title = what the animal does, and a quiz in every Short (2026-12-24; owner on beaver Short 20261224-bd2d: "title kah
  rha animal bhi wohi kaam kry aur is mai quiz bhi ni aya"):** "How Beavers Cut Trees With Iron Teeth" showed beavers only
  swimming (both eyes checked only the animal). New `worker/lib/actionfit.js`, standalone Shorts only, first thing in
  `clipFit` (before the voice): Gemini kinds `actpromise` (animal + the action the title promises), clips of that action
  and animal via `clipfill.goodClips` (`io.keys`, `io.action` → every clip carries `doing`; the eye is NOT told the hoped
  action), `actmatch` (clips per line, `title_ok`), and when no clip shows the action `actrewrite` (title, hook, lines;
  2 tries), else UserError before the voice. The chosen clip = `line.visual.pin`, visuals uses it (`pinned`), not after
  "Replace clip". Record: `script.clipfit.action = { animal, action, shown, title_from }`; `shortSeo` gets `shown`. Gemini
  down = the old path. Quiz: the answer written after a safety refusal was never checked for a quiz; now
  `short.js quizLine` (shared with Add quiz) writes only the quiz line, 3 tries, else the script stops before the voice.
  Tests: `actionPart` (check-clips), `addQuizPart` (check-hacks). NOT yet run with real clips. Long videos: unchanged.
  REPLACED 2026-12-29 by the next bullet (no more title / line rewriting); the quiz part still holds.
- **Shorts: every clip shows what its line says, else the robot asks the owner (2026-12-29; owner on the egg-eating snake Short
  20261229-8cd6: "jo script kah rahi hai clips mein wohi hona chahiye … clip na mile to mujhe kaho k AI se banwa kr add karun …
  aisi clips add na hon jo script se match na karein"):** the script said "swallows an egg", every clip showed a snake lying on
  a branch, and the old check had rewritten real facts into filler ("the snake rests quietly"). `worker/lib/actionfit.js
  strictFit` is now the WHOLE clip check of a standalone Short (owner's own script too), called first in `clipFit`. Words are
  NEVER changed. (1) `actneeds`: per line `shows` + `must` (a visible action; a number, name, body part or question is not
  must: any good clip of that animal). (2) clips per animal (`clipfill.goodClips`, up to 3 animals, so versus works).
  (3) `actshow` proposes clips by their description, then the eye looks at the frames again with one question (`seePrompt`), and
  the code rule `idle()` refuses a resting / crawling animal for any action even when the AI says yes. (4) Every line gets
  `visual.pin` (+ `visual.shows`, `visual.must`). A line without a clip = stop before the voice, `e.clips.groups`: one clip for up
  to 2 lines, "Clip mein yeh dikhna chahiye", every one required (`need_clips.strict`). AI down or half an answer = stop with
  "Retry", never an unchecked clip. "Replace clip" on such a line sends MUST SHOW to the visuals eye; a new pin beats an old
  script's clip. Consequence: Shorts about rare actions stop and ask more often. Long videos: see "Long videos rebuilt" below.
  Tests: `actionPart`, `needClipsPart`. FIRST REAL RUN 52378415905 (8cd6, 9.2 min): worked, asked for 4 clips; but Pixabay
  163305, described as "swallowing an egg", was a snake eating a LIZARD in the second look, refused for the egg line and still
  pinned on the 3 lines without an action. Fixed: `confirm` returns `bad` (something else happens in it) = on no line; and
  `needclips.take` (`ridersOf`, `actionfit.claims`) puts such a line of an older list on the owner's own clip.
- **Short title / tags / description from real searches (2026-12-29; owner: "title bhi tags bhi description bhi strong ni …
  seo k mutabiq … jo run kr rhy ho title"):** the snake Short was titled "The African Egg-Eating Snake". `worker/lib/shortseo.js`:
  YouTube suggestions (gl US) for the animal and the action, titles + views of the most watched short videos on it
  (`youtube.topShorts`, YouTube Data API with the channel's own login, 101 quota units, silent when not connected; style only,
  a copy is refused), `prompts.shortSeo` (main search first, 3 titles, 3 description lines, 10 tags), then `titleWhy` in code
  (names the animal, more than the name, search words in the first 45 characters, number must be in the narration, no shock
  word) with one second try. Tags = the searches this Short answers + AI + animal, max 15. Record: `seo.main`, `seo.searches`.
  "Redo SEO" now also on a Short that is not on YouTube yet. Test: `shortSeoPart` (check-hacks). Never promise views.
- **Long videos rebuilt (2026-12-29; owner: "long video ko bhi perfect banana hai" → "bnao"; the three long videos had 1 / 24 / 36
  views and people left after ~2 of 7–8 minutes):**
  (1) Length: 6 minutes, 5 or 6 items (`script.js` MIN 5, DEF 6; `state.js` one-time move `video.six_min_at`), hook max 40 words
  that starts with the biggest surprise, no intro part, item 1 within 20 seconds, logo sting max 2.2 s (`render.js quickIntro`,
  NOT yet seen in a real render), strongest facts only. 8+ minutes again when the channel is monetised (mid-roll ads).
  (2) Clips: `worker/lib/longfit.js longFit` = the Shorts rule on the whole script, before the voice. `actneeds` per part (opening +
  ending, then two items a question), clips per animal (landscape only, Commons only when Pixabay gives < 3), the same proposal +
  second look, one clip for the hook and the item that repeat a scene (`link`). Missing = ONE list for the owner (16:9 AI prompt),
  first minute on top. More than MAX_ASK 8 (what the free AI tools give in a day; owner had agreed to max 20) = the item with the
  fewest clips becomes another researched animal (2 tries, safety pass, its clips checked first), else the item is dropped (min 4
  stay; count, title, chapters, Shorts fixed). Never an item named or shown in the opening / ending, never in a one-animal
  video, never the owner's own script. AI down = stop with Retry. Record: `clipfit.strict`, `clipfit.hacks`, `action.animals`.
  (3) SEO: `suggest.searchTerms` asked Pakistan's searches ("tiger facts in urdu", gl PK) and showed the AI titles of two Urdu
  channels. Now `seedsUS` + gl US, off-topic / kids / other-language searches out, titles + views of the most watched 4–20 minute
  videos (`youtube.topVideos`), answered searches go into the tags. `seedsFor` is only used by old tests.
  (4) Shorts → long: `topics.bestShort` (300+ views, 2x our usual, 45 days, no long video on that animal yet) makes idea #1 a list
  about that animal; `idea.from_short` puts "Link your Short to this video" (Related video, by hand) in the upload guide.
  (5) `clips.js tallOf` read height / width but clips carry h / w: portrait clips reached long videos. Fixed. AI prompts
  (`needclips.flowPrompt`) rewritten with what worked in Flow. Shorts: formation / direction / background never refuse a clip
  ("a pod in a line" had refused two good pod clips). Vision calls time out after 60 s, not 200 s.
  Tests: `longPart` (check-clips), `longSeoPart` (check-hacks), `scriptLength`. NOT run with real AI, clips or ffmpeg yet: the first
  real long video is the test. `seoPro` and `seoRound2` in check.js failed before this change too (old Urdu prompt fields).
- **Short from the owner's own script (2026-12-29; owner: "bna do, mainy is trha ki he script deni jo tumko bheji hy"):**
  Ideas → "Paste your script" now has two buttons: "Create Short" and "Create long video" (needs 800+ characters). The owner
  pastes a whole AI answer (title, Style, Duration, Hook, Main story, Ending question, instruction, "Meri advice").
  `lib/ownshort.js parseOwn` (CODE, no AI) splits it: `lines` (spoken, his words unchanged, one sentence = one line), `notes`
  (instruction / advice / visual: never spoken), `skipped` (Style, Duration, hashtags), `title`, `why` (why it cannot be a
  Short: under 25 words, over ~50 s, not English). `POST /api/own/preview` shows exactly those lines before he confirms; `run`
  { action 'short', own_text } stores it as `own:<id>`; `run.js startShort` → record source 'own' + `own_script`.
  `short.js writeOwn`: AI (`prompts.ownShort`) only fills mood, scene, card, hook text, category; a quiz only when his own
  line 1 says the options; no research; an untrue / unsafe claim stops before the voice with the reason. `script.notes` goes
  into `actionfit.needsPrompt` (close-ups, "avoid ravens"). `shortseo.make` keeps his title when `titleWhy` finds no fault.
  Test: `check-own.js ownShortFlow`. Popup eyeballed on the MOCK dashboard (desktop + phone). PUSHED 9c982d4.
  52bd141 (same day, PUSHED): a wish for the pictures never makes a line "must". Crow Short 1737 built and uploaded.
- **US units everywhere (2026-12-30; the lion Short's title said "8 Kilometers" to Americans; owner: "kro"):** miles, feet, pounds, mph, °F in
  narration, quiz, screen words, titles. The rule is in `prompts.system` (it used to say "Metric first"), every example in the prompts is in US
  units, and `lib/units.js` does the maths in code: `US.deep` on the research (steps/research.js, short.js) and on what the AI writes from it
  (shortscript, script, plan, write). NEVER on the owner's own words; finished videos keep their units (titles repeat the narration's number,
  `shortseo` checks it). Differences ("2°C warmer") and kg/cm² are left to the AI. Test: `check-trend.js units`. No real video made with it yet.
- **Big animals only, one long video a week, robot finds its own Short topics (2026-12-30; owner saw the numbers: "views achy ni arhy",
  "category change krni chey short aur long ki", then "bnao"):** Shorts of big / dangerous animals held 60%+ (black panther 1,232 views,
  honey badger 948, lion vs tiger 513, orca vs shark 745); wood ants 1,016 views but 13 of 39 s, frog 14 of 37 s; long videos 2 / 24 / 36.
  - `state.migrateSettings` → `bigAnimals()` ONCE (`big_animals_at`), at the next robot run: only predators, versus, danger, records are
    on; long video Sunday only. The owner can change both in Settings afterwards. An owner's own topic may still be any group.
  - `steps/analytics.js learnWeights`: weights now come from SHORTS (half views, half % watched), also Shorts cut from long videos
    (`youtube.shorts[i].stats`); long videos count only when they average 100+ views. Before, only long videos counted, so predators got 0.6.
  - `lib/trending.js` (new): one US search per group a day (`youtube.runningShorts`, ~410 of 10,000 units), then Gemini writes OUR ideas on
    those animals. Other channels' titles are only proof of the subject; code drops look-alike titles, groups that are off, animals of our
    last 8 Shorts, ideas without proof. db `trend:<date>`, `trend-latest` (dashboard). Runs in `daily` and in "Find new ideas".
  - Ideas page → "Trending in the USA": Create Short, and the switch "Robot makes 1 Short a day" (`settings.auto_short.on`, OFF by
    default: ~850 voice characters a day; the owner turns it on). `run.js autoShort`: one a day, second topic when free clips are missing,
    not when paused / 3 Shorts wait for Publish / credits low or unknown. Upload stays the owner's Publish button.
  - Long video topic = our best Short (`topics.bestShort`): 1.3 x the usual views, watched 45%+, group on.
  - First line of every video: a close shot first, then an animal in action (`actionfit.opener`; the eye now answers "close").
  Test: `tools/check-trend.js`. Card and switch eyeballed on the MOCK dashboard. First real run 52735070999 worked: the lion roar Short (20261230-a2d5) came from it.
  PUSHED 5c71aec.
  - "Short ka andaz" picks itself from the topic (`segments.styleFor` / `STYLE_RULES`; app.js `guessStyle` uses the same rules from
    `/api/state`); the last choice is no longer remembered ("Cute bachay" was left on for "Lion Roars"). The owner can still change it.
  First real one (crow, 20261229-1737, run 52550492502): words and split right, but the wish "show crows looking around" made
  the AI mark 3 lines `must` ("crow staring"), so it asked for 3 clips with 22 good crow clips in hand. Fixed: the prompt says
  must comes from the narration alone, and `actionfit.onlyGlance` (code) drops `must` when the picture is only looking /
  standing / turning the head and the line itself says nothing like that. LEFT: Retry on 1737 after the push.
- **Which animal is it + safety tips (2026-12-24; owner on long video 20261225-a8d5: "pta ni chal rha kis animal ki bat ho
  rhi", "bar bar safety tip"):** the lite model hid "Number four:" inside a long sentence, so the whole count was dropped: no
  number card, no corner tag, names not spoken. Now `script.js sayNames` repairs every answer in code (own line "Number
  four: The Mouse.", or "Guess this animal." before a Guess the Animal quiz, whose answer line then starts with the name);
  `fx.js sectionNames` + `applyFx({ names })` put "4/8 · THE MOUSE" in the corner from the chapters (body parts + climax, the last item) even without a spoken
  count (hidden as GUESS THE ANIMAL until the quiz answer). Safety tips: at most ONE per video (`safeScript`, prompts);
  `steps/render.js withoutTips` leaves out all "Safety tip:" lines when an old script has 2+ (record and voice files stay).
  Clipfit's item swap refuses an animal already in the video (a8d5 has the macaw twice, items 3 and 8). Tests:
  `namesPart` (check-hacks), `hackSwap` (check-clips). a8d5 re-rendered with this on the owner's "sai kro" (run 51608800344: 7 tips out, 7:04 long, names 1-7; the climax item had no name and the count said /7 — fixed afterwards in `sectionNames`, a8d5 needs one more render to show it).
- **Short style choice (2026-12-25; owner: Shorts stop near 1,000 views, "andaz find kr jo ziada chal rha ho aur
  video bhi andaz k hisab sy bny"; topic stays animals).** "Create Short" confirm has a "Short ka andaz" select: Auto
  (old rotation of 4 quizzes) or one of 6 styles in `worker/lib/segments.js SHORT_STYLES`: versus (Who wins),
  danger, baby, pets, weird, record. Path: `app.js askShort` → `/api/run` `style` → robot input `line` =
  `style:<id>` (no new run.yml input) → `run.js startShort` → `withStyle(idea)` sets `idea.style`, `idea.segment`
  (the paired quiz) and adds the research angle → `prompts.shortScript` adds `styleRule`. The Short page shows the
  style tag. The list is my judgement: no solid public ranking of animal Short styles was found; never promise views.
  Tests: `segmentsQuiz` (check-hacks) + API lines in `shortOnly` (check.js; that part runs only in the long flow).
  Pushed 7a6a01e (2026-12-25); no Short made with a style yet: watch the first one (title, scenes, quiz fit the style).
- **"Who wins" score board in Shorts (2026-12-28; owner: "video mai kch aisa add kro jis sy frk pry, sbka aik he
  style").** Only for the versus style. The script returns a top-level `versus` field (rule in `SHORT_STYLES`,
  cleaned by `segments.cleanVersus` → `script.versus`). `short.js renderLines` marks the line after the answer
  (`versus`) and the next one (`versusHold`); `render.js` keeps both on the Short timeline; `captions.js versusBoard`
  draws a dark panel under the hook: two rows (name, number, a bar that fills by its number), a green WINNER chip at
  1.5 s, the loser row dims; max 8 s; the big number pop is off while the board shows. No field → no board, the
  Short is still made. Tests in `quizPanels` (check-hacks). The earlier style tests sat in `quizPanels` with
  undefined names and had never run (I had run only `segmentsQuiz`): fixed 12-28, they pass now.
  Seen only in my browser preview, never in a real render: watch the first versus Short. Planned next, not built:
  danger meter (danger style), counting number (record style).
- **Long video: quiz 3 times + search-led topics (2026-12-28; owner: "bar bar quiz bhi long video mai aisa hona
  chye?", "long video aisy topic k bany jo rank wala ho acha SEO wala"; numbers that day: long videos 1 / 24 / 36
  views, average view 1:22 to 2:37 of 7-8 min, 94% of all views from the Shorts feed).** (1) Quiz segments ask in
  only THREE item parts (first, middle, last): `segments.QUIZ_LINE` + `QUIZ_MAX`, plan prompt point 7, hooks reworded;
  `script.js withSegment` keeps first/middle/last if the AI still writes more (only the `quiz` field goes, the spoken
  question stays; never stripped in Guess the Animal, where the field hides the name). (2) `topics.js realSearches`
  asks YouTube suggestions for the day's topic with gl US (no kids / other-language phrases) and `prompts.topics`
  gets them + the SEARCH FIRST rule: number, then the phrase people type, in the first 5 words; no vague titles.
  Idea keeps `search`. Tests: `segmentsQuiz`, `seoTopics` (check-hacks). Seen in no real video yet. Still open:
  the first minute (why viewers leave) was judged from numbers only, nobody watched it; `suggest.js` default is
  still gl PK for the SEO step (its test sits in the long flow, not changed).
- **"Clips needed": the owner gives the missing clips himself (2026-12-28; owner: "dashboard mai option daldo jo clips
  na mily uska link de de … clips upload kr k phr video chala dounga … links bhi na mily tou … uska script lekh dy …
  jitny chahiye hongy clips sbka bta dy").** `worker/lib/needclips.js`. When the robot stops for lack of clips
  (`clipfit` / `actionfit` before the voice, `visuals` after it) the error carries `e.clips`; `run.js` stores
  `video.need_clips` = lines without a clip, `want` (the minimum), search links (Pexels, Pixabay, Wikimedia), a ready
  Google Flow prompt per line, and (before the voice) the finished script + idea. `actionfit` hands over the ORIGINAL
  title and lines; the lines that show the title's action are `key` ("Needed for the title", at least one must be given).
  Dashboard: badge "Clips needed", panel `clipsPanel` in the video drawer, "Give clips" on Today and the top bar.
  API: `videos/:id/clip` (file in 4 MB parts because of Vercel's body limit, joined on the last part, 60 MB max, MP4 /
  MOV / WebM), `clip-remove`, `clips-go`. `take()` puts the script on the record and each clip on its line as
  `visual.pin` (visuals uses a pin without search or eye), then approval → voice → clips as usual; after-voice stops
  keep the voice. "Upload AI clip" sets `shot.ai` → YouTube "altered content" = Yes. Stop before the robot starts puts
  the clips back (`guards.keepUndo`); the daily run leaves such a video alone (`HOLD_CLIPS`). Retry = new script (asks
  first). Tests: `needClipsPart` (check-clips); also clicked through in a headless browser with a real 12 MB MP4 on the
  mock server. Not yet seen on the live site. Videos that failed before this have no list: Retry once. Old failures, same
  before this work: `buttons`, `flowGuards`, `shortFlow` in check.js.
- **Full-screen card before every new animal (2026-12-24/25; owner: "dusry animal ki uper phly pura screen pr kch aye jis pta
  chaly k dusra animal shuru hogya"):** long videos only. Five designs were shown; the owner CHOSE the film-title look
  (2026-12-25, with its picture: "ya krdo ya sai hy simple"). Rejected: plain green sheet (rendered in a8d5, run
  51615356016), slanted green panel (ecaae14), claw slash on dark, colour-pop sunburst (both only local commits, still in
  the history). The chosen look (`captions.js nextCard`): the animal's own clip FULL screen, 1.25x with the animal pushed
  right (`render.js CARD_ZOOM`, `cardClips`, `src.side`), black cinema bars top and bottom, soft shade on the left, slanted
  gold chip (FIRST UP / UP NEXT / LAST ONE / CAN YOU GUESS?) + "ANIMAL 4 OF 8", huge hollow gold number, name rising from
  behind a mask, progress bars, a gold line filling along the bottom bar for the card's length, and a three-colour
  slanted wipe that covers the screen exactly at both cuts. Guess the Animal sections: name hidden, clip blurred
  (`src.mystery`), big "?". Script without a spoken count: `fx.js applyFx` puts a silent row `N-<line id>` (`stamp.next`,
  2.6 s, sound `nextSound`) before the section; with a spoken "Number four: …" the card covers that line (`item.full`, no
  caption). Cut Shorts never get it. Test `namesPart`. Seen as a browser drawing of the ASS events; the hollow number
  (\1a FF + border) is not yet seen in a real libass render. Do not redesign this card again unless the owner asks.
- **YouTube login reminder (2026-12-24; owner: "sath din pury hony sy phly … dashbaord pr msg", "highlight msg", "kch block krdo"):**
  `ytmodule.loginReminder / loginNote / needLogin`, `app.js ytLoginAlert` (every page, `.yt-remind`): yellow from 2 days
  before the 7-day end (counted from the Connect), red after it, with the steps + "Connect again". Hidden for good once
  Google accepts the login after day 7 (app "In production"; `yt:overview.login_ok_at`). Approve (API mode) is refused
  after day 7 only when Google itself says the login is dead (invalid_grant); the video stays ready. Test in check-yt.
- YouTube: owner's Google Cloud project "Wild IQ" (APIs on, OAuth client, app stays in Testing: the login ends every
  7 days, owner accepts "Connect again" weekly; Publish app was greyed out). Connected 2026-12-22. Private test upload
  DONE (2026-12-23 1:03 AM PKT, with a9eb). Automatic scheduling (Setup step 5) is the owner's switch.
- Earlier today: ffmpeg static fallback when apt fails (9837b4b), Storage delete crash (unused 8 s timer) + quick
  commands no longer cancel each other (fe97cf9), safety AI answer matched without exact id (d6d30aa). All pushed.

### Hosting NOW (2026-12-22 night): Vercel, https://wild-iq.vercel.app
- Netlify's free credits ran out (production deploys paused until the next cycle; old site still up, old code).
- Dashboard now on the owner's **sad-e-alvi Vercel** (owner's decision). Vercel Hobby only deploys repos of its own
  GitHub account, so `.github/workflows/mirror.yml` sends a snapshot of every push (WITHOUT .github, commit authored
  as sad-e-alvi) to the private repo **sad-e-alvi/wild-iq** (secret MIRROR_TOKEN = sad-e-alvi fine-grained token,
  wild-iq only). Robot, files (Releases) and Actions minutes stay on hackytips01-star/hacky-tips. Never touch the
  sad-e-alvi repo / project itself.
- The hacky-tips repo was deleted by mistake and RESTORED the same evening: code + Releases came back, Actions
  secrets did not. GitHub Secrets now: APP_URL, KEYS_SECRET (NEW — so Settings → Keys must be re-entered),
  MIRROR_TOKEN, UPSTASH_REDIS_REST_URL / _TOKEN (workflows accept KV_* or UPSTASH_* names). Vercel env: APP_PASSWORD,
  APP_URL, GH_REPO, GH_TOKEN, UPSTASH_REDIS_REST_URL / _TOKEN, KEYS_SECRET, AUTH_SECRET, CRON_SECRET. vercel.json has
  no crons (GitHub dashboard-cron does them).
- YouTube pages: white YouTube Studio look with red (owner), CSS blocks at the end of style.css.

### Hosting (2026-12-21): Netlify (paused, see above)
- Vercel blocked the new account ("requires further verification"; owner's appeal pending). Render wanted a $1 card
  check and the owner's card was declined. **Decision: Netlify free** (no card, GitHub login, does not sleep).
- `netlify.toml` (pages from `public/`) + `netlify/functions/api.mjs` (translator: Netlify Request → the unchanged
  `api/index.js` req/res; paths /api/*, /gh/*, /healthz). It sets `HOSTED_ON=netlify` → `core.ON_VERCEL` true
  (password, secure cookie, robot dispatched to GitHub); db/files guards refuse clearly when KV / GH env is missing.
- Netlify limit: one answer max **10 s**. Daily social posting runs on GitHub (`.github/workflows/dashboard-cron.yml`
  → `tools/cron.js`), not through the dashboard. `server.js` + `render.yaml` stay for a normal Node host.
- Long buttons on Netlify go to GitHub: `api/index.js` SLOW_ON_HOST (social post / retry / refresh, video delete,
  storage delete) saves the command in db `quick:<nonce>` → `worker/run.js` action "quick" runs the same handler on
  Actions (no ffmpeg step, ~1 min). Dashboard gets 202 { queued } + a toast. Voice preview: GitHub save capped at 4 s.
  Tested locally (mock): queue 202, robot success and failure paths. Key tests / AI reply stay direct (usually < 10 s).
- Netlify env (owner enters): APP_PASSWORD, AUTH_SECRET, KEYS_SECRET, CRON_SECRET, APP_URL, GH_REPO, GH_TOKEN,
  KV_REST_API_URL, KV_REST_API_TOKEN. GitHub Secrets: KV_REST_API_URL, KV_REST_API_TOKEN, KEYS_SECRET, APP_URL.

Keep this section current in every commit: when something is finished, decided or newly waiting, change it here.

Hacky Tips = an English life-hacks YouTube robot, copied (without git history) from the Sadaa-e-Alvi robot
(`../sad-e-alvi`, READ ONLY — never edit, commit, push, or use its Vercel project, Upstash db, Secrets or Releases).
Logo: `brand/logo.jpg` (black, bright yellow, white brush text, yellow ring, bulb; "Small Tricks, Big Difference!").

### Owner decisions (2026-12-20)
- Name **Hacky Tips**. Videos use **moving clips only** (no still pictures): free-licence stock clips (Pixabay) or
  AI clips (fal.ai, owner's monthly $ limit, default $0). Never other creators' videos. No fitting clip → AI clip
  within the limit, else the step is dropped.
- The robot **approves scripts itself** (`review.script_approval: false`); the safety check runs on every script.
- Design from the logo: black / yellow / white. No music by default.
- GitHub: owner's new account **hackytips01-star** (made 2026-12-20), private repo
  https://github.com/hackytips01-star/hacky-tips. Repo-local git identity = `hackytips01-star`
  <371436660+hackytips01-star@users.noreply.github.com> (Vercel Hobby blocks commits by anyone else). Push with the
  account in the URL (remote origin already has it). Never Maple54 / Techwynd identities.
- Affiliate store: **Amazon Associates (Amazon.com, US)**, joined from Pakistan, paid through Payoneer — owner
  signs up himself after 2–3 videos are live (the form asks for the channel link). Daraz maybe later.
- Keys never in chat: base keys in Vercel env + GitHub Secrets by the owner, service keys on Settings → Keys.

### Done (pushed to origin/main)
- English content engine: `worker/lib/categories.js` (owner's 22 groups × 10 topics, robot rotates, never repeats),
  `worker/lib/prompts.js` (English, SAFETY block), `steps/topics|research|script|short|seo.js`, `lib/seotext.js`,
  `lib/seotitles.js`. Contract 1 kept: `text_ur` and `text_roman` BOTH hold the same English sentence; new
  `line.step` and `visual.card` ("STEP 1", "AFTER", "SAFETY TIP"). Every long video is a numbered list
  ("Number one: …").
- Safety (`worker/lib/safety.js`): code rules + a second AI pass after writing; unsafe / not-working hacks dropped,
  list renumbered, title count lowered, safety-tip lines, emergency line for first-aid topics; fails closed;
  `script.safety` on the record.
- Shop links (`worker/lib/shop.js`): library in db key `shop`; only library links go in the description + pinned
  comment, disclosure line (+ Amazon's sentence for Amazon links), missing products in `seo.shop.missing`.
- Removed: deen / adab / hijri / hindi modules and their tests; Bismillah card no longer rendered; comment-reply
  prompt English. Look: palette black #0B0B0C / yellow #FFC814 / white, Permanent Marker + Anton fonts, captions
  yellow, "Thanks for watching!", end cards English.
- Tests: `tools/check-hacks.js` (safety, English list, shop, English prompts) replaces the Urdu list tests.
  `tools/check.js` now collects every failing part (CHECK_ONLY=name1,name2 runs only those parts).

- Dashboard look = "theme v3" (2026-12-21, owner: "aur behtar khubsurat karo"), the block at the END of `public/style.css`:
  black sidebar, white flat cards, yellow only for the active page / main button, Bricolage Grotesque headings + Manrope
  body, a yellow marker swipe behind every page title, the logo ring in the empty Today card. No all-caps labels, no
  double frames. Change the look there, not in the old rules above it. Preview without a build: `MOCK=1 PORT=44xx node
  server.js` + headless Chrome `--screenshot` (mock video: `MOCK=1 node worker/run.js --action make --topic ...`).

### Not done yet (next, in this order)
1. Remaining old tests in `tools/check*.js` still expect Urdu / Islamic data (last run: 18 parts failing — scenes,
   thumbs, seoPro, seoRound2, socialFlow, ownFlow, flow, buttons, flowGuards …). Adapt each to the English mock.
2c. 2026-12-21 (pushed after owner go): clip check right after the script, before voice (`worker/lib/clipfit.js`, wired in run.js for long videos and Shorts). A line with no new clip (exact or simple term; not used in another video) is rewritten by Gemini to a common, filmable thing, checked by the safety rules, max 2 rounds; owner's own script never changes. Test: `clipFitPart` in `tools/check-clips.js`. PUSHED (c16fe9b).
2d. 2026-12-21, owner: "clips bilkul us hack k sath k hon" (committed locally, push only on owner's word): (a) a hack (long video, item section) with 2+ lines without a clip is replaced by a spare researched hack (same "Number n:" head, same line count, safety checkHacks, its clips found first, max 2 tries; chapters / Shorts names follow) — test `hackSwap`; (b) clipfit now shows each candidate clip to the same Gemini eye as visuals (`visuals.judge`), one clip per pass, up to 4 per line; a clip counts only if the eye passes it; verdicts saved in db `vj:<hash(video|clip|line text)>` 8 days and visuals reuses them (no second Gemini look) — test `eyeFit`; (c) the vision `fit` rule is STRICT again (main object handled in the line's way; room only fails; LOOSE judged the same). Old videos that already have a voice do not go through clipfit on Retry (only Rewrite script does). PUSHED 84cc6b1.
2e. 2026-12-21 (committed locally, push on owner word): (a) categories.js weights: filmable + searched groups up (kitchen 2.0, food 1.8, cleaning 1.8, home 1.5, fashion 1.5, travel 1.2), hard-to-film down (tech 0.5, money 0.4, digital 0.3, study/office/photo 0.5); 19 new search-style topics put FIRST in kitchen/food/cleaning/fashion/home/travel (239 topics). NOTE: saved Settings → Categories weights override these defaults. (b) Translated title + description in es, pt, hi, ar, id: one Gemini call in seo.js translateSeo → d.tr (kept in seo.ai via AI_KEEP), seotext.translations checks the script per language; upload guide shows them (needs Advanced features), API upload sends localizations; API language fixed ur→en, captions English, category 26. Translated caption files NOT made (YouTube auto-translates English captions). Test tools/check-langs.js.
2b. DONE 2026-12-21: own intro (4 s), outro end screen (10 s, two "Watch next" boxes) and Short end card (3 s) in `worker/lib/hackyfx.js` (bulb, yellow brush, paper plane; own tune C-Am-F-G + pop/ding/click, all made in code so no Content ID claim). brandfx.js only builds them; old noor/star frames left for old code paths only. Test: `tools/check-brand.js`. Owner must press Settings → Rebuild intro & outro once.
2. DONE 2026-12-21: visuals clips-only (`steps/visuals.js`, `lib/clips.js`, `lib/scenes.js`, `lib/mockclips.js`, test `tools/check-clips.js`): every shot is a moving clip (Pexels/Pixabay, or fal AI clip within the monthly limit); a line with no clip continues the neighbour clip (`#t=`); too few own clips = the run stops with a clear message; Pixabay key required. Real-clip path not yet run on Actions.
3. Dashboard (`public/*`): Settings → Shop links page, review card shows `script.safety.dropped`
   and `seo.shop.missing`, remove Islamic UI. API routes for the shop library.
4. uploadkit: Howto & Style, affiliate disclosure reminder; sources.js without PK feeds; dead ayah/hadith card code
   in brandfx/render/captions; docs/README.
5. Owner questions still open (ask one at a time): GitHub username, affiliate store(s), audience country (upload
   times), Shorts/day + long/week, ElevenLabs voice (3 suggestions).

**Everything below this line describes the copied Sadaa-e-Alvi engine.** Architecture, contracts and engineering
rules still apply; the religious rules do not (replaced by the safety rules above).

## What this is

A robot and a dashboard for the owner's Islamic YouTube channel **"Sad e Alvi"** (about 1.5k subscribers on
2026-12-18). The robot picks a topic from the owner's 60 categories (following the Hijri calendar), researches it,
writes an Urdu script with verified Quran and Hadith references, waits for the owner's approval, makes the ElevenLabs
voice, draws cinematic AI "imagination" pictures that follow the narration line by line (free, Cloudflare Workers
AI), puts moving clips on them where it can (free Pixabay clips first, AI clips from fal.ai within the owner's monthly
limit), renders a long video (8–10 minutes, up to 12–15 for a rich story) and 2 Shorts with ffmpeg on GitHub Actions,
writes SEO (Urdu / Roman / Hindi), and hands the owner a step-by-step upload guide. The dashboard runs on Vercel.

Guiding rule from the owner: **"100X" = complete but simple.** No extra features, no clever UI. One clear flow.

## Rules

### Religious accuracy (non-negotiable; each one is enforced in code and has a test in `tools/check*.js`)

1. **No depiction of holy figures.** Never a picture, painting, miniature, AI image, silhouette or actor of any
   Prophet (AS), the Prophet Muhammad ﷺ, his family / the Ahl-e-Bait, the Sahaba (RA) or angels — not a face, not
   from behind, not a silhouette. On their lines: places, light, nature, objects, calligraphy, mosques,
   manuscripts, maps. **No person pictures at all in this channel**: no Wikipedia / Wikimedia person photo or
   painting (Commons holds Persian miniatures of Prophets), no stock clip with people on a holy figure's line. A
   name card is a calligraphy-style card drawn by code. Ordinary people (crowds, armies, traders) appear in AI
   pictures only far away, from behind or as silhouettes, never with a clear face. Every AI picture prompt carries
   these rules, and every picture is checked once by the vision model before it is used. No AI picture carries
   text or letters; no Arabic is ever drawn by the AI.
2. **Quran.** Arabic only from a verified source (`api.alquran.cloud`, edition `quran-uthmani`, Tanzil's text),
   never typed by the AI. Every ayah is given as Surah name + number:ayah ("Surah Yusuf 12:4"). The Urdu
   translation is **Fateh Muhammad Jalandhari** (edition `ur.jalandhry`; he died in 1960, so the translation is out
   of copyright in Pakistan — credited in every description). The AI voice never recites Arabic: the Arabic is on
   screen, the voice reads the translation.
3. **Hadith.** Only with the book, the number and the grade (Sahih / Hasan). Every reference is checked against the
   free hadith API on jsDelivr (`cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-<book>/<n>.json`): the
   hadith must exist and say what the script says; a reference that cannot be verified is dropped with its line. A
   weak or fabricated narration may appear only in the category "Islamic Myths vs Facts", clearly labelled so.
4. **Honorifics.** ﷺ after the Prophet's name, (AS) for Prophets, (RA) for Sahaba and the Ahl-e-Bait — in the
   script, the captions, the titles and the description. In `text_ur` (what the voice reads) they are written out:
   صلی اللہ علیہ وسلم, علیہ السلام, رضی اللہ عنہ / عنہا / عنہم.
5. **No sectarian topics, no fatwas.** For Fiqh masail say where the madhabs differ, and end with "Mazeed tafseel ke
   liye apne qareebi mustanad aalim se zaroor poochein".
6. **The owner approves every script before the paid voice** (`settings.review.script_approval`, default ON). A
   mistake in religion is worse than a late video.
7. **Sources.** Every description lists its sources: ayah references, hadith references (book, number, grade),
   books.
8. **Tone.** Respectful and informative: no fear-mongering, no shock clickbait, no fake shock faces. Titles may be
   attractive but must stay true to the video.
9. **Audio.** No music. Never a reciter's tilawat or a nasheed from the internet (Content ID). At most a very low
   ambience (wind, desert, rain) made with ffmpeg or from a CC0 source, credited.

### Working rules (the owner's standing rules)

- **Keys never in chat.** Base keys live in GitHub Secrets / Vercel env (set once); every service key is saved on the
  dashboard's Settings → Keys page, encrypted in the database. The dashboard shows only "set / not set", the last 4
  characters and the date. Never print a key.
- **Personal accounts only.** Never the Maple54, Techwynd or "Maple Ads" accounts or git identity. This channel has its
  own GitHub account, Vercel Hobby account, Upstash database, Cloudflare account, Google Cloud project (Gemini) and
  ElevenLabs account (the owner's second one, $20 plan).
- **Never touch the other channel's project**: never edit, commit or push in `Desktop\Maple54\deep-explorer-tv` or any
  `deep-explorer-tv-*` folder, never use its Vercel project, database, secrets or releases. Reading its `CLAUDE.md`
  for engineering background is fine. "Hidayah Animation Studio" (`Desktop\Maple54\yt-cartoon`) is a separate project.
- **Money:** ask before any run that spends ElevenLabs characters or any paid credit. Free options first.
- **The laptop has 16 GB shared with other work:** no `npm install`, no ffmpeg, no builds on it. Only
  `node tools/check.js`, through the shared lock: `node "C:/Users/Usman Ghani/AppData/Local/Temp/claude/s/581023214556/scratchpad/heavy.js" "<project folder>"`
  (it waits while another heavy job runs; on another laptop where that file does not exist, run `node tools/check.js` alone). Real renders only through the free `selftest` action on GitHub. Count
  Actions minutes before test runs (2,000 a month on the free plan, counted per account).
- **Videos:** one run at a time on a video. Never promise views or ranking. Never upload more than the schedule
  (YouTube's "inauthentic / mass-produced content" rule: every video has its own research, pictures and words; no
  template text repeated across videos).
- **Asking:** ask before starting new work; report done / in progress / left in short Roman Urdu; links the owner must
  open go in the LAST message as plain URLs. Leave no extra worktree folders behind.

### Engineering rules (kept from the code this was copied from)

1. Keep it simple: before adding a feature, ask whether it removes a step for the owner.
2. Resumable steps: a step is idempotent and stores its full result on the video record; `make(id, { from })`
   re-runs from a step. Voice is made again only when the script text, the narrator voice or the model changed, or
   on "Redo voice".
3. Run `node tools/check.js` after every change (through the lock). After a change in `llm.js`, `voice.js`,
   `aiimage.js` or a network adapter, run a free real action (`check`) on GitHub before calling it done.
4. No frameworks, no build step: plain HTML / CSS / JS, Node 20, three npm deps.
5. Dates and times shown to the owner: PKT, `Dec 7, 2026` / `7:00 PM`.
6. `patchVideo(id, fn)`: write callbacks with a block body (an arrow that returns a value once destroyed a record).
7. Manual YouTube mode is the default (API uploads of an unverified app are locked private).

## Owner's decisions (2026-12-18)

- Name "Sad e Alvi" (this spelling). Handle and logo: still to come.
- A new free GitHub account and a Vercel Hobby account on it; every key new.
- ElevenLabs: the owner's second account ($20 plan), separate from the other channel; they will add credits. They
  choose the narrator from 3 suggested voices after listening in the Voice Library.
- 4 long videos a week: **Mon, Wed, Fri, Sun, 7 PM PKT.** 8–10 minutes (never under 8); a rich story 12–15 minutes,
  never padded. 2 Shorts per video.
- Keys: the "one place" way (brief point 16). Gemini from a new Google Cloud project; Cloudflare a new free account
  on another e-mail.
- Captions: Roman Urdu. Sound: a very light wind, no music at all.

**Budget notes for the owner** (to repeat when relevant): 4 videos of ~9 minutes ≈ 17 videos a month × ~8,000
characters ≈ 140,000 characters; the $20 plan's monthly credits are less than that, so credits must be added or
fewer videos made. Actions minutes: a video is about 45 minutes of Actions; 17 videos ≈ 800 a month (free: 2,000).
Cloudflare: about 65 pictures a video at ~60 neurons ≈ 4,000 of the 10,000 free neurons a day.

## Build plan (2026-12-18) — work packages and the contracts between them

Four packages are built in parallel on their own branches (worktrees `..\sad-e-alvi-<pkg>`, removed after the
merge). Each package writes its own notes to `docs/notes/<pkg>.md` (what was built, how to read its log lines, what
is not checked) and its tests to its own `tools/check-<pkg>.js`, called from `tools/check.js` with one line. Only the
integrator edits this file.

| Pkg | Branch | Owns (other packages do not edit these, except the one line named) |
|---|---|---|
| A — script + religious accuracy | `feat/deen` | `worker/lib/prompts.js` (all of it), `worker/steps/script.js`, `research.js`, `topics.js`, `short.js` (its script part), `worker/lib/fx.js`, `list.js`, `seotext.js`, `seotitles.js`, `titlecheck.js`, `hindi.js`, new `worker/lib/deen.js` (Quran, Hadith, honorifics), new `worker/lib/hijri.js`, the mock script in `worker/lib/mock.js`, `tools/check-deen.js` |
| B — AI pictures | `feat/scenes` | `worker/steps/visuals.js`, new `worker/lib/scenes.js`, `worker/lib/aiimage.js`, `aicard.js`, `stock.js`, `onscreen.js`, `worker/lib/sources/*`, the mock pictures in `mock.js`, the `visuals:` and `cliptest` lines of `worker/run.js`, `tools/check-scenes.js` (and retiring `tools/check-people.js` / `check-sources.js`) |
| C — the new look | `feat/look` | `worker/lib/brandfx.js`, `render.js`, `captions.js`, `thumb.js`, `music.js`, `logo.js`, `ffmpeg.js` (fonts), the thumbnail half of `worker/steps/seo.js` (`makeThumbs` and its helpers), `worker/steps/render.js`, the `brand` / `selftest` parts of `run.js`, `brand/README.md`, `tools/check-look.js` |
| D — flow, Keys page, dashboard | `feat/flow` | `worker/run.js` (all but the lines above), `api/index.js`, `public/*`, `worker/lib/state.js`, `core.js`, `system.js`, `guards.js`, `notify.js`, `uploadkit.js`, `db.js`, new `worker/lib/keys.js`, `.github/workflows/*.yml`, `vercel.json`, `docs/SETUP.md`, `README.md`, `tools/check-flow.js` |

### Contract 1 — a script line (A writes it; B, C, D read it)

```
script.lines[] = {
  id: 'L7', section: 'hook' | 'body1' … | 'sabaq' | 'dua' | 'outro', text_ur, text_roman, mood,
                             // ayah line: text_roman = quran.arabic, exact (an ayah is never written in Roman, 12-19)
  visual: {
    type: 'scene' | 'place' | 'ayah' | 'hadith' | 'name',
    scene: 'English, 12–40 words: what the picture shows — setting, era, light, objects; people only far away',
    place: 'English Wikipedia title of a real place as it is TODAY (type place only): Kaaba, Masjid al-Haram,
            Al-Masjid an-Nabawi, Al-Aqsa Mosque, Dome of the Rock, Mount Uhud, Cave of Hira …',
    holy: true | false,     // the line is about a Prophet, the Prophet ﷺ, the Ahl-e-Bait, a Sahabi or an angel
    name: 'Imam Bukhari',    // type name only: the name for a calligraphy card (never a picture of the person)
  },
  quran:  { ref: '12:4', surah_no: 12, ayah_from: 4, ayah_to: 4, surah_name: 'Yusuf', surah_ar: 'سُورَةُ يُوسُفَ',
            arabic: '…', urdu: '…', translator: 'Fateh Muhammad Jalandhari', source: 'alquran.cloud (Tanzil)' },
                             // type ayah only, filled by code from the API — text_ur of the line IS `urdu`
  hadith: { book: 'bukhari', book_name: 'Sahih Bukhari', number: 1, grade: 'Sahih', grader: '', text_en: '…',
            url: 'https://sunnah.com/bukhari:1' },   // type hadith only, filled and verified by code
  fixed: true,               // text_ur came from a verified source (an ayah): no AI step and no hand edit may change it
}
```
- An ayah is shown on one line of its own; the line before it says where it is from ("Allah Ta'ala Surah Yusuf mein
  farmata hai"). The voice reads the Jalandhari translation; the Arabic is only on screen.
- Sections: the hook question first (cold open, before the logo intro), the body, then **`sabaq`** ("Is waqia se
  sabaq") and **`dua`** (one short dua; a Quranic dua is an ayah line), then a short outro line. The Bismillah card is
  not a script line: the render puts it after the intro.
- Every line is reviewed by the owner before the voice (D's gate); a line with `fixed: true` cannot be edited by hand.

### Contract 2 — the pictures (B writes `visuals`; C renders it)

- The `visuals` record keeps the shape the render already reads (`visuals.lines[]` with `url`, `kind`, `shots[]`).
  Shot kinds: `image` (an AI picture or a real place photo, moved by `render.js photoMove`), `ayah`
  (`url: 'ayah:12:4'`, drawn by C from `script.lines[].quran`), `hadith` (`url: 'hadith:bukhari:1'`, drawn by C from
  `script.lines[].hadith`), `card` (`url: 'card:<Name>'`, a calligraphy name card drawn by C). An AI shot carries
  `ai: true`, `source: 'Cloudflare FLUX'`, `credit: 'AI image'`, `scene` (the prompt sentence). A real place photo
  carries the Wikimedia credit and licence as before.
- `visuals.style` = the one style sentence of the whole video (era, palette, light), chosen once and reused on every
  picture and every redraw.
- Every AI picture is stored (`videos/<id>/scenes/<line>-<n>.jpg`) and remembered by a hash of its prompt, so a
  re-render or a retry never draws it again.

### Contract 3 — flow states (D)

- A script waiting for the owner: `video.status = 'review'`, `video.step = 'script'`,
  `video.review = { asked_at, approved_at, by, edits: [{ line, at, by, from, to }] }`. "Approve script" starts
  `make(id, { from: 'voice' })` at once. The script is made the day BEFORE an upload day.

### Contract 4 — keys (D)

- `worker/lib/keys.js`: AES-256-GCM, key derived from `KEYS_SECRET` (never in the database); db key `keys`. The robot
  loads and decrypts them at the start of every run, prints `::add-mask::` for each, and sets `process.env` only where
  the env has no value (an env key wins). The API never sends a key to the browser.

## Architecture

```
public/ (static dashboard)  ──fetch──►  api/index.js (Vercel Node function, 120 s max)
                                            │  reads/writes Upstash Redis (db.js); files = GitHub Releases (files.js)
                                            │  GET /gh/<file> → 302 to a 5-minute signed GitHub link (playback)
                                            │  POST /api/run → GitHub workflow_dispatch (github.js)
                                            ▼
.github/workflows/run.yml  ──►  worker/run.js (ubuntu runner: ffmpeg, fonts, Node 20)
                                  steps: research → script → (owner approves) → voice → visuals → render → seo
                                  same Redis; files with the run's own GITHUB_TOKEN
```
- Vercel cannot render, so all heavy work runs on GitHub Actions. The API reads state, saves settings, makes voice
  previews, uploads brand files and dispatches the workflow. Every dispatch creates a job (Activity page).
- Timezone: everything user-facing is PKT (UTC+5). Helpers in `worker/lib/core.js`.
- `MOCK=1`: no real API / ffmpeg (`worker/lib/mock.js`). `node tools/dev.js` = MOCK dashboard on :4400.
- Engineering background of every copied file (clip choice history, voice joins, render speed, storage, the
  dashboard) is in the other project's `CLAUDE.md` (read only). This file keeps only what holds for Sad e Alvi.

## Testing

```bash
node tools/check.js          # through the lock helper; must print CHECK OK
node tools/dev.js            # MOCK dashboard on :4400
# GitHub → Actions → Run workflow → action: selftest   (real ffmpeg render, mock AI; frames in the artifact)
# Dashboard → Settings → System → Test connections      (action: check — real keys, no video, no cost)
```

## Status log

- 2026-12-18: project created from the other channel's code (commit 64b2fde of its `main`); renamed, 60 categories,
  new defaults; the owner's answers recorded above; the four build packages started.
