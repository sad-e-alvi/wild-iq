# brand/ — channel ki pehchan (naya look, 2026-12-18)

Rang: gehra sabz `#0F3D2E`, sunehra `#C9A227`, cream `#F4EBD9`. Video par likhai ka sunehra zara halka: `#E2C25A`
(gehre sabz aur AI ki tasveer par `#C9A227` dab jata hai). Sab `worker/lib/brandfx.js` mein (`LOOK`).
Channel ka naam aur tagline hamesha **settings** se (`channel.name`, `channel.tagline`) — code mein kahin likha hua nahi.

| File / folder | Kya | Kaise lagta hai |
|---|---|---|
| `logo.jpg` | Channel ka asli logo (gol, sunehri kinari, chaand, masjid, laltain, naam). Badalna ho to dashboard **Settings → Logo lagao** (PNG square 512+ ya SVG), ya yahi file badal dein. | Settings se upload → storage, `settings.channel.logo_url`. Woh link na khule to robot yahan se leta hai: `logo.png`, phir `logo.jpg`, phir `logo.svg`. Gol logo `worker/lib/logo.js roundLogo` kaat-ta hai. |
| `logo.svg` | Purana placeholder. Sirf tab jab upar wali koi file na ho. | — |
| `music/` | **Is channel par music nahi** (malik: "music bilkul nahi"). `settings.video.music` default `false`; sirf us ke `true` hone par `render.js pickMusic(mood)` yahan se ya `worker/lib/music.js` se laata hai. Qari ki tilawat ya nasheed kabhi background mein nahi. | — |
| `sfx/` | Khaali. Intro / outro ki naram awaaz (hawa, whoosh, click) ffmpeg khud banata hai. | — |
| `fonts/` | Optional: koi `*Nastaliq*.ttf` (Urdu) aur koi `*Bold*.ttf`. Render yahan `captions-w700/800.ttf` (Montserrat) aur `honorific-amiri.ttf` (ﷺ ke liye) bhi rakhta hai. | `worker/lib/ffmpeg.js fonts()`. Naye look ke fonts (Cormorant Garamond, Playfair Display, Montserrat, Amiri Quran, Amiri, Noto Nastaliq Urdu — sab OFL, Google Fonts) runner par `~/.local/share/fonts` mein utarte hain (`brandfx.brandFonts`). |

## Robot kya banata hai (`worker/lib/brandfx.js`)

| Hissa | Kya |
|---|---|
| Intro (5 s) | Sabz par halki sunehri jaali (sitara-aur-salib), sunehra 8 konon wala sitara (do chokor) khud ko kheenchta hai, beech mein gol logo, phir naam (Cormorant Garamond, sunehra), lakeer, tagline. Awaaz: bahut halki hawa + naram whoosh. Music nahi. |
| Bismillah (2 s) | Intro ke baad, video se pehle: بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ (Amiri Quran, harf ba harf brandfx.BISMILLAH) sabz par sitare ke naqsh ke saath. Awaaz: sirf ambience (ya khamoshi). |
| Ayat ka card | Line ke `quran` se: gehra sabz panel, sunehri kinari, Arabic Amiri Quran mein (Pango: daayein se baayein, shaping), neeche Urdu tarjuma Noto Nastaliq mein, hawala chhota sunehra ("Surah Yusuf 12:4"). Us line par caption nahi. |
| Hadees ka card | Line ke `hadith` se: kaghaz jaisa panel — kitab ("Sahih Bukhari"), "Hadees No. N", "Darja: Sahih". |
| Naam ka card | Channel ke rangon mein naam (khushkhat jaisa), kabhi kisi insaan ki tasveer nahi. |
| Outro (10 s) | Logo sunehri ring mein, "JazakAllah Khair", end line, Subscribe button aur bell ka **nishan** (bell ki awaaz nahi — Sahih Muslim 2114), sirf do naram click. "Agli video" ka khana nahi. |
| Short ka end card | Isi look mein, 1080x1920, ~3.4 s ("Poori video channel par" / "Subscribe zaroor karein"). |
| Ambience | `settings.video.ambience` on ho to awaaz ke neeche bahut halki hawa (mood: epic → registan, serious → barish), awaaz se 28 dB neeche. |

Settings → **"Intro/outro dobara banao"** (brand action) intro, outro aur Short ke card bana kar storage mein rakhta hai;
log mein preview tasveerein (`brand/preview/…`) — Bismillah aur teen namoone ke card bhi. Apna banaya hua intro / outro
(MP4) Settings se upload ho sakta hai; tab robot ka intro nahi lagta (Bismillah phir bhi lagta hai).

Files 5 MB se chhoti rakhein (repo halka rahe).
