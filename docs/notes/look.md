# Package C — the new look (branch `feat/look`)

Owner: "purany chanel ka koi andaz ni achi ab andaz dena hy". Deep green `#0F3D2E`, gold `#C9A227`, cream `#F4EBD9`.
On-video text gold is lighter: `#E2C25A` (`LOOK.light`, ASS `&H5AC2E2&`), because `#C9A227` sinks into deep green and
into AI pictures. The channel name and tagline are always read from `settings.channel.name` / `.tagline`. A test
(`check-look lookFrames`) fails if any version of the name ("Sad e Alvi", "Sadaa-e-Alvi"…) appears in brandfx.js,
render.js, steps/render.js or in run.js `brand()` / `selftest()`.

Commits: `a1e2193` (brandfx + logo), `375275c` (render, captions, steps/render, run, tests), then notes + README.

## What was built

| File | What |
|---|---|
| `worker/lib/brandfx.js` | Rewritten. `LOOK`, `assColor`, `BISMILLAH` (exact codepoints, `\u` escapes), `THANKS`. Shapes: `star8` (two squares, the second turned 45°, they draw themselves with a dash), `latticePattern` (star-and-cross), `frameSvg` (gold double line + star corners, class `lookframe`; `corners[2]=false` keeps the bottom-right free), `rule`, `logoSvg`, `subscribePill`, `bellIcon` (picture only). Frames: `introFrame` (5 s), `bismFrame` (2 s, wide + tall), `outroFrame` (10 s), `shortEndFrame` (1080x1920, `SE.dur` 3.4 s). Sounds: wind bed + soft whoosh + soft clicks, no tones, no bell chime. Cards: `ayahSpec`, `hadithSpec`, `nameSpec` → `{svg, texts, box, title, key}`; `cardPng(spec, file)` renders with sharp. Ambience: `AMB`, `ambienceKind`, `ambienceSource`, `ambienceGain`. Fonts: `brandFonts()` downloads OFL fonts into `~/.local/share/fonts`, from Google Fonts with a jsDelivr mirror. |
| `worker/lib/render.js` | Card shots (`LOOK_KINDS` card / ayah / hadith → `lookCard` makes the PNG, `lookArgs` adds a gentle push-in to 1.03, no vignette; if ffmpeg fails it falls back to a still card, then to a green gradient, and sets `job.lost`). `lookSrc` in `fetchAssets` (ayah needs `line.quran.arabic`, hadith needs `line.hadith.book(_name)`, otherwise KHABARDAR and the line borrows the neighbour's picture; name cards never get a photo). New `cardBox` from the brandfx boxes. `tl.ayah = true` only when the ayah card really showed. `shotSrc` sets `warm` on every real image or video, so `WARM` colorbalance runs before the vignette. Green gradient fallback. `mixAudio(..., amb)` → `ambienceMix`, 28 dB under the measured voice (fixed level 0.03 when it can't measure). `ambLast` feeds the Bismillah. Music only when `brand.music === true`. `makeBismillah` (brandfx, then `simpleBismillah` with libass + Amiri Quran, then skip with KHABARDAR). Order: `cold + intro + bismillah + main + outro`. `introDur` = logo + Bismillah (`logoDur`, `bismDur` are returned too). `honorFont` puts Amiri into fontsdir as `honorific-amiri.ttf`. Simple intro/outro/Short card are green with "JazakAllah Khair" and no `brand/intro.mp3`. Old `CARD`, `cardPlan`, `cardTexts` removed. |
| `worker/lib/captions.js` | `GOLD` = `CAP_GOLD` = `&H5AC2E2&`. Honorifics (ﷺ, `(AS) (RA) (RAH) (SAW)…`, Roman phrases such as "sallallahu alaihi wasallam") are always gold, and so are up to 4 capitalised words just before them ("Hazrat Yusuf (AS)", even at the start of a line; only 2 words on Title Case lines). `honorSwitch`: `{\fnAmiri}ﷺ{\fn<caption font>}` in both layers. Urdu honorific phrases are gold. Lines with `l.ayah` get no caption and no fx. SRT is unchanged. |
| `worker/steps/render.js` | `brandOf(settings, video, cat, files)`: `music: video.music === true`, `ambience: Boolean(video.ambience)`. `MOCK_INTRO` = 5 + 2. `bism_dur` is added to the render record. Thumbnail frames are never taken from card lines. |
| `worker/run.js` | `brand()` also builds the Bismillah and three sample cards (`lookPreviews`), so their previews get uploaded. `selftest()`: the fake Canva intro is gone, so the real intro, Bismillah and outro previews land in the artifact. It adds `brand_preview_look_{ayah,hadith,name}.jpg`, `brand_preview_look_captions.jpg` (a warm AI-style shot with captions showing the gold name, (AS) and ﷺ) and `brand_preview_look_short.jpg` (end card of short_1). The name comes from settings. Sample ayah: Al-Fatiha 1:1 (Bismillah), Jalandhari Urdu. |
| `brand/README.md` | Describes the new look. |
| `tools/check-look.js` | `lookFrames`, `lookCards`, `lookCaptions`, `lookSound`, `lookFlow`, `shortEndCard` (moved out of check.js and rewritten). Called by one line in `tools/check.js`. |
| Old tests adjusted | `check.js`: old `brandFrames` and `shortEndCard` removed; the 5 fx gold strings are now `&H5AC2E2&`. `check-people`: card geometry tests replaced by box-in-band tests; the number-on-card cases use name and hadith cards; colours updated. `check-captions`: the Urdu "no gold" check uses `C.CAP_GOLD`. `check-speed`: the record is read with the old colours mapped to the new ones; old and new card commands and log lines are left out of the comparison; L8 is no longer a nakami1 failure; `cardPng` and `bismillah` are stubbed. |

Arabic shaping: **Pango**. Ayah Arabic and Urdu go through sharp `text` input (HarfBuzz + FriBidi, word wrap, autofit
inside the box). The Bismillah frames are SVG `<text direction="rtl">`, which librsvg also shapes with Pango. libass is
used only for the fallback Bismillah and for ﷺ in captions.

## Log lines to look for (first selftest / real run)

- `brand: fonts — Cormorant Garamond OK, … Amiri Quran OK, …` (each font should say OK)
- `brand: intro 5s …`, `brand: bismillah 2s …`, `brand: outro 10s …`, and `chamak nahi` should NOT appear
- `render: awaaz — music nahi, bahut halki ambience`, `render: ambience wind (main_mix.m4a) — awaaz ausat … → 0.0… (awaaz se 28 dB neeche)`
- `render: ﷺ ka font — Amiri`, `render: tarteeb — … + intro.mp4 + bismillah.mp4 + main_full.mp4 + outro.mp4`
- `render: ayat ka card Surah … — Arabic + Urdu Pango se` (`SVG se` means Pango failed), `shot N: ayat ka card "…"`
- `selftest: look — ayah card … (Pango: arabic, urdu)`, `… captions …`, `… Short ka end card …`

## Not verified (no sharp / ffmpeg on the laptop)

Everything visual and audible. The first selftest artifact must show:
1. `brand_preview_intro_*.jpg`: the star draws, the round logo sits in the centre, the name is gold and readable, nothing is clipped.
2. `brand_preview_bismillah_1.jpg`: Bismillah shaped correctly. Alif wasla, shadda + fatha and the dagger alif must be placed right, with no boxes.
3. `brand_preview_look_ayah.jpg`: Arabic right-to-left and joined, Urdu Nastaliq under it, "Surah Al-Fatiha 1:1" small and gold. Pango's autofit size looks right.
4. `brand_preview_look_hadith.jpg` and `_name.jpg`: text inside the panel.
5. `brand_preview_look_captions.jpg`: the name and (AS) in gold, ﷺ drawn in Amiri (not a box) and sized sensibly. The width estimate (`HONOR_W` 1100) is a guess.
6. `brand_preview_outro_*.jpg`: "JazakAllah Khair", button press, bell icon. `brand_preview_*_sound.jpg` and the `awaaz mean/max` level: the ambience must be faint.
7. `brand_preview_look_short.jpg`: the Short end card.

Also: the warm-grade strength (WARM) and the ambience level (28 dB under the voice) need the owner's ears and eyes.

## Requests for other packages, and owner decisions

- **A (script/seo):** `seo.js makeSeo` still has `category_id: '24'`. The brief says Education → `'27'`. `hookText` adds "KA RAAZ?", which is the old mystery tone. The mock script (`lib/mock.js`) should get one ayah, one hadith and one name line (with `quran` / `hadith`), so the selftest's main video shows the cards too.
- **B (visuals):** `aiimage.defaultScene` still holds the old recipes (faces, arrows, shock). The thumbnails (helper, `feat/thumbs`) reuse the video's scene pictures, but the recipes should change at the source.
- **short.js owner:** the Short `brand` passes no `ambience` / `mood`, so standalone Shorts have no ambience (`ambOf(brand)` is ready).
- **demo.js:** still uses `music: settings.video.music !== false`. It is harmless with the default `false`, but `brandOf` from `steps/render.js` could be reused.
- **Owner:** (1) the logo artwork has a human figure (the dervish) with a face. It is fine on the intro and outro, but the thumbnail rule says "no faces", so please decide. (2) The bell is an icon only, with no bell sound (Sahih Muslim 2114). (3) There is no "Is waqia se sabaq" heading card; sabaq/dua lines stay normal lines.
- **Integrator:** the name default changes to "Sadaa-e-Alvi" at merge. Nothing in this package hard-codes it. Thumbnails are in `feat/thumbs` (helper); they use `LOOK`, `frameSvg`, `assColor` and `cardPng`, and those keep their names and shapes.

## Fixes after the first selftest (run 50355276820, branch `fix/look-frames`)

1. **Hadith card:** the panel height now comes from its text (`HAD`: frame 18, gap 8, clear 30). The lowest line, "(Imam Bukhari)", sits 31 px above the inner frame line in both wide and Short. Test: every text line stays at least 20 px inside the inner line.
2. **Outro:** stars are now 220 / 184 px (were 245 / 205) and the logo moved up to y 300. The heading is at y 630, the end line at 696, the buttons at 840. The lowest star point is 520 and the heading's letters start about 561. Test: across the outro, the lowest star point stays at least 16 px above the heading's cap top, and the end line stays clear of the button.
3. **ﷺ in captions:** libass sizes a font by winAscent + winDescent. Amiri's are 1850 + 910 = 2.76 em (measured from Amiri-Regular.ttf), so at the same `\fs` its ﷺ was only 0.35 fs tall, against 0.448 fs for Montserrat capitals. ﷺ now gets `\fs` × 1.6 (`HONOR.scale`), which makes it about 1.25 × the capital height; the body of the sign is about cap height. `HONOR_W` = 1055 / 2760 × 1000 × 1.6 = 612 (was 1100). Side effect: a caption line that contains ﷺ is slightly taller, so a bottom-anchored line sits about 20 px higher. Urdu captions keep the same size (Nastaliq's own metrics are also large); not checked.
4. **Bismillah marks:** Amiri Quran's mark glyphs are drawn very high (fatha yMin 843, dagger alif 881, em 1000). GPOS mark-to-base anchoring is what pulls them down onto the letters. The SVG `<text>` (librsvg) route left them floating, while the Pango route used for the ayah card did not. The 2 s Bismillah is now rendered once by Pango from the Amiri Quran font file (`bismArt`) and put in each frame as an `<image>` (`aria-label` = exact text). If Pango fails, the old SVG text is used, with a KHABARDAR line. Log line: `brand: bismillah — Pango (Amiri Quran, WxH)`.
   - Not sure from code alone whether Amiri Quran (Pango) or Amiri sits closer, like a printed mushaf. `brand_preview_look_bismcheck.jpg` (selftest and brand action) shows the same text four ways: 1 SVG Amiri Quran (old), 2 Pango Amiri Quran (new), 3 Pango Amiri, 4 SVG Amiri. If row 3 looks best, swap the font in `bismArt` and `ayahSpec`. Each is a one-word change (font + file).

## The "noor" rebuild of intro, Bismillah, outro and Short end card (2026-12-19)

The owner asked for the intro and outro to be rebuilt at a much higher finish ("100X professional, koi kami na rahe").
Colours, fonts, the star, the timings of the clicks and every test rule stay; what changed is depth and material.

- **Backdrop** (`artBackdrop(w, h, cx, cy)`, made once per size and cached): `art` is a half-size JPEG of emerald
  fractal-noise clouds with warm gold around the light centre and soft light shafts from above; `rays` is a 640 px
  transparent PNG of soft spokes. Both are blurred once by sharp. A frame only places them (`fxBackdrop`): the art
  zooms slowly, the rays turn behind the logo, gold dust floats up, the lattice shows only near the edges. No SVG
  filter runs per frame. If sharp cannot make the pictures the same frames fall back to a plain gradient (logged).
- **Metal gold** (`fxDefs`): `metal` (ring and star line, a light band that turns), `g3` (bevelled 3D text face),
  `shine` (a light that crosses the text). Helpers: `starFx`, `logoFx` (ring, bezel ticks, comet light, sheen),
  `goldText`, `glint`, `flankRule`, `subscribeBtn`, `bellBtn`, `cursorSvg`, `clickWaves`.
- **Intro (5 s):** light comes up, the star draws itself, at `I.reveal` (1.5 s) a soft flash and a thin lens streak,
  the logo settles into the ring, the name wipes open in 3D gold at `I.tName` (2.0 s), a shine crosses it, rule,
  tagline, slow push-in, fade out.
- **Bismillah (2 s):** the same backdrop, kept calm: a dark soft area behind the calligraphy, very faint star lines.
  The calligraphy itself is unchanged (Pango, Amiri Quran) and has no effect on it.
- **Outro (10 s) and Short card (3.4 s):** same scene; a cursor presses Subscribe (it turns to SUBSCRIBED) and then the
  bell icon (it turns gold and swings). Still no bell sound.
- **Sound:** everything is filtered noise (`air` and its forms `whoosh`, `swell`, `bloom`, `shimmer`, `tap`):
  rising air while the star draws, a soft low breath at the reveal, a whoosh on the name, a thin airy shimmer on the
  shine. The intro has no tone at all; outro and Short card keep exactly two short clicks. Tests enforce both.
- **Cost:** a frame takes about 1 to 1.8 s on the laptop (sharp, 1920x1080). The brand action renders about 650 frames
  (intro 150, outro 300, two Short cards 102 each) plus 60 for the Bismillah sample; every video renders its own 60
  Bismillah frames.
- **Local preview without ffmpeg:** single frames can be rendered with any installed sharp (SVG to JPG) and a rough
  bloom; fonts need `FONTCONFIG_PATH`, `FONTCONFIG_FILE` and `PANGOCAIRO_BACKEND=fontconfig` set in the shell
  before node starts. The real look (ffmpeg bloom, sound) only comes from the `brand` action.
