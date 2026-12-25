# SETUP — qadam ba qadam (ek dafa, ~1 ghanta)

**Koi key kabhi chat, code ya git mein nahi.** Keys sirf neeche likhi jagahon par lagti hain.

Keys ka asool (ek jagah):
- **Bunyadi keys** (thori si) ek dafa **Vercel** aur **GitHub Secrets** mein lagti hain — Qadam 4 aur 5.
- **Har service ki key** (Gemini, ElevenLabs, Cloudflare, Telegram) dashboard ke **Settings → Keys** page par lagti hai
  (Qadam 7). Woh page **write-only** hai: key paste hoti hai, database mein **KEYS_SECRET** se encrypt ho kar rehti hai,
  wapas kabhi dikhai nahi deti — sirf **set / not set** nazar aata hai.
- Agar kisi key ka wahi naam Vercel env ya GitHub Secret mein bhi ho, to **wohi jeetti hai**.

> Yeh setup 2026-12-18 ko shuru hua. Live link: `https://sad-e-alvi.vercel.app`.
> `main` par push hote hi Vercel khud naya version laga deta hai.

---

## Qadam 1 — GitHub account aur repo (ho chuka)

- GitHub account: **sad-e-alvi**.
- Private repo: **sad-e-alvi/sad-e-alvi**.
- Laptop par (sirf local test ke liye):

```bash
git clone https://github.com/sad-e-alvi/sad-e-alvi.git
cd sad-e-alvi
node tools/check.js    # "CHECK OK" aana chahiye (koi key nahi chahiye)
```

## Qadam 2 — Vercel (ho chuka)

- Vercel **Hobby** (free) project **sad-e-alvi**, GitHub account `sad-e-alvi` se. Apna hi account — kisi company ki team nahi.
- Framework: **Other**. Build settings kuch nahi badalna (`vercel.json` sab set karta hai).
- Link: `https://sad-e-alvi.vercel.app`.

## Qadam 3 — Database: Upstash for Redis (ho chuka, free)

- Vercel project → **Storage** → **Upstash for Redis** (free plan) → Connect to project.
- Upstash apne variables khud Vercel mein laga deta hai (`KV_REST_API_URL`, `KV_REST_API_TOKEN` waghera).
- Videos, Shorts, awaaz aur thumbnails ki files isi repo ke **Releases** mein rehti hain — kuch alag banana nahi.
  Releases ko haath se na hatayein: dashboard ka **Storage** page istemal karein.

## Qadam 4 — Random secrets banana

Teen secrets chahiye: `AUTH_SECRET`, `CRON_SECRET`, `KEYS_SECRET`. Har ek ke liye PowerShell mein yeh ek line chalayein.
Yeh screen par kuch nahi chhapti, random value **clipboard** mein copy kar deti hai:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | % { $_.ToString('x2') }) | Set-Clipboard
```

Chalayein → seedha us jagah paste karein jahan lagani hai → agle secret ke liye dobara chalayein.
**`KEYS_SECRET` ek hi value ho, Vercel aur GitHub dono mein.** Isse kam az kam 16 harf chahiye (yeh 64 hain).
`KEYS_SECRET` kho gaya to Keys page ki saari keys dobara lagani paregi — kahin mehfooz likh lein (git mein nahi).

## Qadam 5 — Bunyadi keys (ek dafa)

**GitHub token (`GH_TOKEN`)** — dashboard robot ko isi se chalata hai:
1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → sirf `sad-e-alvi/sad-e-alvi`.
3. Repository permissions: **Actions: Read and write** aur **Contents: Read and write**.
4. Expiry lamba rakhein; generate kar ke seedha Vercel mein paste karein.

**Vercel** → Project → Settings → Environment Variables:

| Variable | Kya | Kahan se |
|---|---|---|
| `APP_PASSWORD` | Dashboard ka password (mazboot) | aap |
| `AUTH_SECRET` | cookie sign karne ka random secret | Qadam 4 |
| `KEYS_SECRET` | Keys page ka taala (GitHub wali ke **bilkul same**) | Qadam 4 |
| `CRON_SECRET` | Vercel cron ke liye random secret | Qadam 4 |
| `APP_URL` | `https://sad-e-alvi.vercel.app` | Vercel |
| `GH_REPO` | `sad-e-alvi/sad-e-alvi` | — |
| `GH_TOKEN` | upar wala fine-grained token | GitHub |

Upstash ke variables Vercel khud laga chuka hai (Qadam 3).

**GitHub** → Repo → Settings → Secrets and variables → Actions → New repository secret. Sirf yeh 3:

| Secret | Value |
|---|---|
| `KV_REST_API_URL` | Vercel mein Upstash wali value (copy) |
| `KV_REST_API_TOKEN` | Vercel mein Upstash wali value (copy) |
| `KEYS_SECRET` | Vercel wali ke bilkul same |

`KV_REST_API_TOKEN` dono jagah **same** ho — file ke links ka dastakhat isi se banta hai; alag ho to video "403" deti hai.
Phir Vercel → Deployments → **Redeploy** (naye env vars ke baad).

## Qadam 6 — Service accounts banana (har ek nayi)

**Gemini (free)** — script aur research ke liye.
1. Google AI Studio (aistudio.google.com) mein naye Google account se jayein.
2. Ek **NAYA Google Cloud project** banayein, usi mein **API key** banayein (free tier).

**ElevenLabs** — awaaz ke liye (aap ka **doosra** account, $20 plan).
1. Naye account par plan lein; model **eleven_v4**.
2. **Voice Library** mein awaaz **"Amjid"** dhoondein → **Add to My Voices**.
3. Settings → **API Keys** → nayi key banayein. (Dashboard mein awaaz chunna Qadam 9 mein hai.)
4. Credits kam hon to video ruk jati hai aur dashboard batata hai — credits add karein.

**Cloudflare Workers AI** — AI tasveeron (FLUX) ke liye, free.
1. Nayi e-mail se **naya free Cloudflare account** banayein.
2. **Account ID** copy karein (dashboard ke right side par).
3. **API token** banayein jis mein **Workers AI** ki ijazat ho.
4. Free hadd: roz **10,000 neurons**; Pakistan ke waqt subah **5 baje** reset. Ek video ~4,000 leti hai.

**Telegram (optional — chhor sakte hain)** — "video tayar hai" ka message.
1. Telegram mein **@BotFather** → `/newbot` → **bot token** mile ga.
2. Apne bot ko ek message bhejein (Start).
3. Browser mein `https://api.telegram.org/bot<TOKEN>/getUpdates` kholein → `"chat":{"id":...}` wala number = **chat id**.
   (Is link ko kisi ko na dikhayein — usmein token hai.)

Pixabay / Pexels ki zaroorat **nahi** — channel stock video istemal nahi karta.

## Qadam 7 — Keys page par keys lagana

1. Dashboard kholein → login (`APP_PASSWORD`).
2. **Settings → Keys**.
3. Har card mein key paste karein → **Save**. Yeh keys lagti hain:

| Card | Key ka naam | Kahan se |
|---|---|---|
| Gemini | `GEMINI_API_KEY` | Qadam 6 |
| ElevenLabs | `ELEVENLABS_API_KEY` | Qadam 6 |
| Cloudflare | `CF_ACCOUNT_ID`, `CF_AI_TOKEN` | Qadam 6 |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Qadam 6 (optional) |
| YouTube | `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` | **abhi nahi** (Qadam 11) |

4. Save ke baad sirf **set** likha aata hai (aur aakhri 4 harf). Value dobara nahi dikhti — badalni ho to nayi paste karein.

## Qadam 8 — Pehla test

**(a) Keys ka test — 1 minute, koi paisa nahi.** **Settings → System → Test connections**. Activity bar mein kaam chalta
dikhega (Queued → Running → Done). Har service ke aage **Connected** ya **Failed** (wajah ke saath) likha hoga.

**(b) Render ka test (optional) — nakli AI + asli ffmpeg.**
1. Repo → **Actions** → worker → **Run workflow** → action: `selftest` → Run.
2. ~5–8 minute. Green ho to **Artifacts** se `final.mp4`, `short_1.mp4` aur thumbnails download kar ke dekhein.
3. Red ho to log kholein; aakhri lines mein Roman Urdu mein masla likha hoga.

## Qadam 9 — Dashboard mein pehli tayari

1. **Settings → Channel**: naam/tagline check, logo lagayein, handle `@...`.
2. **Settings → Voice**: awaaz **Amjid** chunein (Qadam 6 mein "Add to My Voices" kar chuke hon) → sun kar dekhein → Save.
3. **Settings → Schedule**: **4 videos/hafta — Mon, Wed, Fri, Sun, shaam 7 baje (Pakistan)**; har video ki **2 Shorts**.
4. Video ki lambai: **8–10 minute**; ameer kahani ho to 12–15 minute — kabhi bharti ke baghair.
5. Awaaz: halki hawa ki aawaz, **music nahi**. Captions **Roman Urdu**.
6. **Categories**: aap ki 60 categories hain; 9 hassas category pehle se **OFF** hain — jab chahein On karein.

## Qadam 10 — Roz ka kaam: script approve, phir upload

Robot **video ke ek din pehle** script banata hai. **Aap har script khud parhte hain** — us ke baad hi paisay wali
awaaz banti hai.
1. Dashboard → **Today** → naya script kholein → Quran / Hadith ke hawale dekhein.
2. Theek ho to **Approve**. Ghalat ho to topic badal dein ya script ko wapas bhejein. **Approve ke baghair awaaz nahi banti.**
3. Approve ke baad robot awaaz, AI tasveerein, video aur 2 Shorts banata hai (~45 minute).
4. Video tayar hone par Today page (aur Telegram laga ho to message) batata hai → **Approve** → **upload guide** khulta hai.
5. YouTube Studio mein haath se upload karein: **Category: Education (27)**, **Altered content: Yes**
   (AI tasveeron aur awaaz ki wajah se). Guide har qadam par title, description, tags aur files deta hai.
6. Link paste kar ke **Mark as uploaded** dabayein.

Apna topic chahiye? **New video** → topic likhein → **Create now** ya **Add to queue**.

## Qadam 11 — YouTube API (baad mein, optional)

Abhi upload **manual** hai (upload guide ke saath). Jab Google audit karwana ho tab `YT_CLIENT_ID`, `YT_CLIENT_SECRET`,
`YT_REFRESH_TOKEN` Keys page par lagayein. Tafseel `docs/research-youtube-upload.md` mein. Is ke baghair sab chalta hai.

## Masle

| Masla | Hal |
|---|---|
| Keys page par "Locked" / "KEYS_SECRET set nahi" | `KEYS_SECRET` Vercel aur GitHub dono mein lagayein (kam az kam 16 harf, same value), Redeploy (Qadam 4–5) |
| Key save hone par "bohat chhoti" / "beech mein jagah" | Sirf key paste karein — aage peeche ki jagah ya nayi line na ho |
| Saari keys achanak "not set" | `KEYS_SECRET` badal gaya ya ghalat hai. Purani value wapas lagayein, ya sab keys dobara paste karein |
| Robot "Not connected" | Vercel `GH_TOKEN` / `GH_REPO` theek karein + Redeploy (Qadam 5) |
| Activity mein **No response** | Repo → **Actions** tab dekhein. Zyada tar `GH_TOKEN` mein **Actions: Read and write** nahi, ya token expire |
| Upload / delete par "GitHub token ko likhne ki ijazat nahi", ya video link par 502 | `GH_TOKEN` → **Contents: Read and write** (Qadam 5) |
| Video / tasveer nahi khulti (403) | Vercel aur GitHub mein `KV_REST_API_TOKEN` alag hain — same karein, Redeploy |
| Test connections: Gemini **Failed** | Keys page par Gemini key dobara paste karein; key nayi Google Cloud project ki ho |
| Test connections: Cloudflare **Failed** | `CF_ACCOUNT_ID` aur token ki Workers AI ijazat check karein |
| Tasveerein beech mein ruk gayin | Roz ke 10,000 free neurons khatam; subah 5 baje (Pakistan) reset ke baad dobara chalayein |
| Awaaz nahi bani / "credits" | ElevenLabs ke credits khatam — add karein; script approve hua tha? (Qadam 10) |
| "Narrator ki awaaz chuni nahi" | Pehle Voice Library mein Amjid **Add to My Voices**, phir Settings → Voice → chunein → Save |
| Telegram message nahi aata | `getUpdates` mein chat id dobara dekhein; bot ko Start kiya? |
| Kaam do dafa nahi chalta ("pehle se chal raha hai") | Wahi kaam chal raha hai — Activity mein dekhein, khatam hone dein |
| Files kitni der rehti hain | 30 din purani final / Short / awaaz ki files khud hat jati hain; pehle hatani hon to **Storage** page |
