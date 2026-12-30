# Sad e Alvi — Studio

**Ilm · Imaan · Sabaq.** Yeh ek robot + dashboard hai aap ke Islamic YouTube channel **Sad e Alvi** ke liye.

Robot 60 categories (Hijri calendar ke saath) se topic chunta hai, research karta hai, Urdu script likhta hai
(Quran / Hadith ke tasdeeq-shuda hawale), **aap ki approval ke baad** ElevenLabs se awaaz banata hai, Cloudflare Workers AI
se tasveerein banata hai, ffmpeg se lambi video + 2 Shorts render karta hai, SEO likhta hai aur upload guide deta hai.

- **4 lambi videos hafte mein** (Mon, Wed, Fri, Sun), shaam **7 baje Pakistan**; 8–10 minute (ameer kahani 12–15, bharti nahi).
- Har video ki **2 Shorts**. Captions Roman Urdu. Halki hawa ki aawaz, music nahi.
- Aap ka kaam: script **Approve** karna, phir upload guide se haath se upload (Category Education, Altered content: Yes).

Dashboard Vercel par (free), robot GitHub Actions par. Live: `https://sad-e-alvi.vercel.app`.

## Kahan se shuru karein

1. **`docs/SETUP.md`** — qadam ba qadam setup (accounts, secrets, Settings → Keys page, pehla test).
2. **`CLAUDE.md`** — project ka haal, rules, architecture. Kuch badalne se pehle parhein.
3. `docs/TOOLS.md` — aage kaunse tool lagane hain.

**Keys kabhi chat, code ya git mein nahi.** Service ki keys sirf dashboard ke **Settings → Keys** page par lagti hain.

## Check chalana

```bash
node tools/check.js    # bina kisi key ke: "CHECK OK" aana chahiye
```

## Folder map

```
api/index.js          Vercel function (dashboard ka server)
public/               Dashboard (plain JS, koi framework nahi)
worker/               Robot: run.js, steps/ (pipeline), lib/ (tools)
.github/workflows/    run.yml — robot ka server
tools/                check.js (test), dev.js (local server)
brand/                logo, fonts, sfx
docs/                 SETUP.md, TOOLS.md, notes/
CLAUDE.md             rules + architecture
```
