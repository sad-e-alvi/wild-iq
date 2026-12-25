# YouTube upload research — primary sources only (read 2026-12-14)

## How to read this file

- Every page cited here was fetched live on 2026-12-14 in English (`?hl=en`) and read as page text. Nothing is filled from memory.
- `Q:` marks a verbatim quote from the page whose URL follows it. Inside a quote, `…` marks words left out, and bullet-list items from the page are joined with `;` or `/`. Nothing else is changed.
- `Recommended:` is my inference for this channel (Urdu facts/mystery, ~8-minute videos plus vertical Shorts, stock clips and real photos — written for the channel this code was copied from; Sad e Alvi uses AI pictures, a stock AI text-to-speech voice, burned-in captions, AI-drawn thumbnails, uploads by hand in desktop Studio, new channel). It is not a YouTube statement unless a quote is attached.
- `Not found` means no primary source was found for that point.
- Sources used: support.google.com/youtube (Help Center pages and two official TeamYouTube community posts), blog.youtube, youtube.com/howyoutubeworks, and developers.google.com (the official API reference, used only for the tag-length number).
- Limit of this research: the signed-in Studio screen could not be opened, so field names, options and order come from the Help Center pages. Where two help pages name the same field differently, both names are given (section 8).

---

## 0. Findings that most change what the guide should say

1. **Manual chapters, pinned comments, clickable external links in descriptions, A/B testing of titles/thumbnails and multi-language audio all need "Advanced features"**, which a new channel does not have until it builds channel history or passes ID/video verification (after phone verification). https://support.google.com/youtube/answer/9890437 and https://support.google.com/youtube/answer/9884579
2. **Custom thumbnails and videos longer than 15 minutes need phone verification.** https://support.google.com/youtube/answer/171664
3. **Thumbnail specs on the help page are no longer "1280×720, under 2 MB".** Today: recommended 3840×2160 (minimum width 640 px), JPG or PNG, up to 50 MB on desktop. https://support.google.com/youtube/answer/72431
4. **Urdu is not in the list of languages for automatic captions**, so YouTube will not caption an Urdu video by itself; an .srt file must be uploaded (plain UTF-8). https://support.google.com/youtube/answer/6373554 and https://support.google.com/youtube/answer/2734698
5. **Tags barely matter** ("minimal role", "Not important"); title, description and thumbnail matter more. https://support.google.com/youtube/answer/146402 and https://support.google.com/youtube/answer/141805
6. **Publish time and upload frequency are not ranking factors** according to YouTube's FAQ. https://support.google.com/youtube/answer/141805
7. **The AI disclosure field is described as "Altered content" on the upload page and as "AI use" in the "Attributes" section on the disclosure page.** A stock text-to-speech voice over real photos and stock footage is not in any of the listed must-disclose cases; AI-made thumbnails are listed as not needing disclosure. https://support.google.com/youtube/answer/14328491
8. **A Community Guidelines (Spam) rule now names "Automated or synthetic mass-production"**, with the example of channels "reading out an AI-generated script" over repetitive AI imagery and the same music. This can end in monetization suspension or channel termination, not only a refused application. https://support.google.com/youtube/answer/2801973
9. **Monetization policy today has four relevant sections**: "Generic or Repetitive Content", "Reused content", "Unsatisfying or Off-putting Content" and "AI Personas Related to Sensitive Topics". https://support.google.com/youtube/answer/1311392
10. **Partner Program entry thresholds rise on 1 February 2027** for new creators: 8,000 qualified watch hours in 365 days or 20M qualified Shorts views in 90 days, plus 1,000 subscribers (today: 4,000 hours / 10M Shorts views). https://support.google.com/youtube/answer/12843009
11. **A Short longer than one minute with any active copyright claim is blocked worldwide.** https://support.google.com/youtube/answer/15424877
12. **No current help page says `#Shorts` is needed.** Shorts are classified by shape and length. https://support.google.com/youtube/answer/15424877

---

## 1. The upload flow for a long video, in order

Main source for the order and field names: "Upload YouTube videos – Computer" https://support.google.com/youtube/answer/57407 (same field list in "Edit video settings" https://support.google.com/youtube/answer/57404).

### 1.0 Starting the upload

- Steps: sign in to Studio → top-right **CREATE** → **Upload videos** → select the file. https://support.google.com/youtube/answer/57407
- Q: "You can upload up to 15 videos at a time." https://support.google.com/youtube/answer/57407
- Q: "Privacy setting: If you close the upload window before you finish choosing your Visibility settings, your video will be saved as private on your Content page in YouTube Studio." https://support.google.com/youtube/answer/57407
- Q: "There's a limit to how many videos a channel can upload each day across desktop, mobile, and YouTube API." The number is not given. https://support.google.com/youtube/answer/57407
- Default length cap: Q: "By default, you can upload videos that are up to 15 minutes long. Verified accounts can upload videos longer than 15 minutes." Q: "The maximum file size you can upload is 256 GB or 12 hours, whichever is less." https://support.google.com/youtube/answer/71673
- Q: "Note: You can click REUSE DETAILS to copy select details from a previously uploaded video." https://support.google.com/youtube/answer/57407

### 1.1 Step "Details"

**Title**
- Help text: Q: "The title of your video." Q: "Video titles have a character limit of 100 characters and cannot include invalid characters." https://support.google.com/youtube/answer/57407
- Option inside the Title box: **A/B Testing** (up to 3 titles and/or thumbnails; desktop only; needs Advanced features; not for Shorts, Premieres, made-for-kids, age-restricted or private videos). https://support.google.com/youtube/answer/16391400
- Recommended: an accurate title with the 1–2 main words near the start, in the words viewers would type. Reasons: Q: "Be accurate. Make sure your title accurately represents the video. If not, viewers may stop watching, which can impact discoverability." Q: "Be succinct. Viewers may only see part of your title. So aim to keep it short and put the most important words near the beginning." Q: "Limit ALL CAPS and emoji." https://support.google.com/youtube/answer/12340300
- Does YouTube say it affects search/recommendations? **Yes (search).** Q: "To estimate relevance we look into many factors, such as how well the title, tags, description, and video content match your search query." https://support.google.com/youtube/answer/16090438
- Urdu script versus Roman Urdu in titles: **Not found** in any primary source.

**Description**
- Help text: Q: "Info that shows below your video." Q: "Video descriptions have a character limit of 5,000 characters and cannot include invalid characters." Q: "For formatted text in your descriptions, select bold, italicize, or strikethrough from the options at the bottom of the description box." https://support.google.com/youtube/answer/57407
- What goes in it: chapter timestamps (see 2.5), hashtags (see 2.4), a "Correction:" block if needed (Q: "Correction or Corrections must be in English regardless of the language of the video or the rest of the description." … "This section should appear after any video chapters."). https://support.google.com/youtube/answer/57407
- Recommended: describe the video in the first lines, use the 1–2 main words in both title and description, write a unique description for every video. Reasons: Q: "Consider using the first few lines of your description to describe your video because it’s what viewers will see first." Q: "Be sure that each video has a unique description; this makes it easier to find through search, and helps it stand out from similar videos." Q: "Identify 1-2 main words that describe your video and feature them prominently in both your description and title." https://support.google.com/youtube/answer/12948449
- Do not stuff keywords: Q: "Note : Adding excessive tags to your video description is against our policies on spam, deceptive practices, and scams." https://support.google.com/youtube/answer/146402 — Q: "Non-hashtags: While adding hashtags is allowed, adding ordinary descriptive tags or repetitive sentences in the description is (still) prohibited." https://support.google.com/youtube/answer/6390658
- Does YouTube say it affects search/recommendations? **Yes (search).** Q: "Writing descriptions with keywords can help viewers find your videos more easily through search." Q: "Descriptions tell the YouTube algorithm and your viewers what the video is about." Q: "Search terms are matched with the video and the text in the description, helping viewers find your content." https://support.google.com/youtube/answer/12948449
- Clickable external links in the description need Advanced features: Q: "* To add clickable external links, you must enable your channel’s access to advanced features." https://support.google.com/youtube/answer/13748639

**Thumbnail**
- Help text: Q: "The image viewers will view before choosing your video." https://support.google.com/youtube/answer/57407
- Options: **Upload file** (custom image) or **Get suggestions** (generated); auto-generated options exist. Q: "You can choose from auto generated suggested options, or upload your own if your account is verified." Q: "Below “Thumbnail,” click Upload file to create a custom video thumbnail from an image on your device or select Get suggestions to generate a thumbnail." https://support.google.com/youtube/answer/72431
- Also under Thumbnail: **Experiments** → A/B testing or Dynamic thumbnails (both desktop only, both need Advanced features, neither for Shorts). https://support.google.com/youtube/answer/16391400 and https://support.google.com/youtube/answer/18997321
- Recommended: upload a custom 16:9 image that shows what is really in the video (specs in 2.6). Reasons: Q: "Fun fact : 90% of the best-performing videos have custom thumbnails." https://support.google.com/youtube/answer/12340300 — and the policy bans Q: "A thumbnail that misleads viewers to think they’re about to view something that’s not in the video". https://support.google.com/youtube/answer/9229980
- Does YouTube say it affects search/recommendations? **Indirectly, through how viewers react.** Q: "Your video’s title, thumbnail, and description are more important pieces of metadata for your video’s discovery." https://support.google.com/youtube/answer/146402 — Q (on changing a title or thumbnail): "Maybe, but it’s because our systems are responding to how viewers are interacting with your video differently rather than the act of changing the video title or thumbnail." https://support.google.com/youtube/answer/141805

**Playlist**
- Help text: Q: "Add your video to one of your existing playlists, or create a playlist." https://support.google.com/youtube/answer/57407
- Recommended: add each video to a topic playlist (inference; lets end screens, cards and descriptions point to it).
- Does YouTube say it affects search/recommendations? **Not found.**

**Audience (made for kids)**
- Help text: Q: "To comply with the Children’s Online Privacy Protection Act (COPPA), you’re required to tell us whether your videos are made for kids." https://support.google.com/youtube/answer/57407
- Options: Q: "Yes, it’s 'Made for Kids'." / "No, it’s not 'Made for Kids'." https://support.google.com/youtube/answer/9527654
- Recommended: **No, it's not made for kids**, provided the videos are aimed at a general audience and not at children. Reasons: Q: "General audience content is content that could appeal to everyone, but isn’t intended specifically for children, or content that is intended for a teen or older audience. General audience content should be set as “not made for kids.”" https://support.google.com/youtube/answer/9528076 — and "made for kids" removes comments, cards, end screens, the notification bell, save-to-playlist and personalized ads. https://support.google.com/youtube/answer/9527654
- The choice is a legal declaration: Q: "it is your legal responsibility to comply with COPPA and/or other applicable laws and designate your content accurately." https://support.google.com/youtube/answer/9528076
- Does YouTube say it affects recommendations? **Yes.** Q: "Videos that are set as made for kids are more likely to be recommended alongside other kids’ videos. Content that is not correctly self-designated may not be recommended alongside other similar videos." https://support.google.com/youtube/answer/141805

**Age restriction (advanced)**
- Options: Q: "Yes, restrict my videos to viewers over 18" (or leave it off). https://support.google.com/youtube/answer/2950063
- When to consider it: Q: "you should consider whether the content shows: Violence / Disturbing imagery / Nudity / Sexually suggestive content / Portrayal of dangerous activities". https://support.google.com/youtube/answer/2950063
- Recommended: leave off unless a video really shows such material (inference).
- Does YouTube say it affects reach? **Yes.** Q: "When a video is age-restricted, viewers must be signed in and 18 years of age or older to view it. These videos are not shown in certain sections of YouTube. Age-restricted videos may also have limited or no ads." https://support.google.com/youtube/answer/2950063

**Related Video** (Shorts only — see 2.8)
- Q: "A video from your channel that appears as a link in the Shorts player to help direct viewers from your Shorts to your other YouTube content." https://support.google.com/youtube/answer/57407

### 1.2 "Show more" (bottom of Details)

Q: "At the bottom of the Details page, select SHOW MORE to choose your advanced settings." https://support.google.com/youtube/answer/57407 (The tags page calls the same link "MORE OPTIONS": https://support.google.com/youtube/answer/146402)

**Branded content / Paid promotion**
- Help text: Q: "Let viewers and YouTube know that your video has branded content." https://support.google.com/youtube/answer/57407
- Option: Q: "Under “Paid Promotion”, select “Yes, my video includes branded content”". https://support.google.com/youtube/answer/154235
- Recommended: leave off unless a brand paid for or supplied something for the video. Rule: Q: "If you feature branded content, sponsorships, endorsements, or other commercial relationships in your videos, you have to let YouTube know by selecting the paid promotion button in your video details." https://support.google.com/youtube/answer/154235
- Search/recommendations: **Not found.**

**Altered content / AI use**
- Help text on the upload page: Q: "Altered content: To follow YouTube’s policy, you’re required to tell us if your content is altered or synthetic and seems real." https://support.google.com/youtube/answer/57407
- Help text on the disclosure page: Q: "In the Attributes section, under “AI use,” select Yes if your content meets the disclosure requirements or No if not." https://support.google.com/youtube/answer/14328491
- Options: **Yes / No.** https://support.google.com/youtube/answer/14328491
- Recommended: see section 4 for the decision rule.
- Search/recommendations: YouTube says no effect. Q: "Note: Disclosing AI content alone won’t limit a video’s audience or impact its eligibility to earn money." https://support.google.com/youtube/answer/14328491 — Q: "Videos that are made with AI can be recommended as broadly as videos made without AI." https://support.google.com/youtube/answer/16089387

**Automatic chapters**
- Help text: Q: "You can create your own video chapters or use the automatically generated chapters by checking the 'Allow automatic chapters (when available and eligible)' checkbox." Q: "Any video chapters entered will override auto generated video chapters." https://support.google.com/youtube/answer/57407
- Default: Q: "By default, this box will be checked for all new uploads." Q: "Not all videos are eligible for automatic chapters, and not all eligible videos will have automatic chapters." https://support.google.com/youtube/answer/9884579
- Recommended: leave checked; add manual chapters in the description once the channel has Advanced features (inference from the access rule in 2.5).
- Search/recommendations: **Not found** (the page only says chapters make videos "easier to watch").

**Featured places**
- Help text: Q: "Featured places (when available and eligible) uses destinations you have prominently highlighted in your description, video transcript and video frames to highlight key places in the description of your video or in the Shorts Player. To opt out of automatic Featured places, unselect the 'Allow automatic Featured places' checkbox." https://support.google.com/youtube/answer/57407
- Recommended: leave as it is (inference). Search/recommendations: **Not found.**

**Tags**
- Help text: Q: "Add descriptive keywords to help correct search mistakes." Q: "Tags can be useful if the content of your video is commonly misspelled. Otherwise, tags play a minimal role in your video's discovery." https://support.google.com/youtube/answer/57407
- Recommended: a few tags with other spellings of the main words (for example the Roman-Urdu and Urdu-script spellings), nothing more (inference from the quote above).
- Does YouTube say it affects search/recommendations? Q: "How important are Tags? Not important. Tags are primarily used to help correct for common spelling mistakes (for example YouTube vs. U Tube vs. You-tube)." https://support.google.com/youtube/answer/141805 (but see section 8, point 1).

**Language and caption certification**
- Help text: Q: "Choose the original video language and caption certification." https://support.google.com/youtube/answer/57407
- Language: Q: "Under \"Language and captions certification,\" choose the intended language of your video, its title and description." https://support.google.com/youtube/answer/6304325
- Caption certification is only about US television: Q: "Federal Communications Commission regulations require closed captions for certain content that appeared on television in the United States on or after September 30, 2012. If your content does not require captions, you can inform us by selecting a certification." https://support.google.com/youtube/answer/2789511 — the option labels are **not found** in the help text.
- Recommended: set the video language to **Urdu**; leave caption certification unset (content never aired on US TV).
- Does YouTube say it affects search/recommendations? **Yes, for language.** Q: "The video language setting is a feature used to help YouTube and contributors understand the original language of your video. This feature helps when adding subtitles and captions to YouTube videos. It’s also used to help viewers find videos in their language." https://support.google.com/youtube/answer/6304325 — it also drives automatic dubbing: Q: "If your video's default language is set incorrectly, its automatic dubs may be mistranslated." https://support.google.com/youtube/answer/15569972

**Recording date and location**
- Help text: Q: "Enter the date the video was recorded and the location where your video was filmed." https://support.google.com/youtube/answer/57407
- Recommended: leave empty for videos made from stock footage (inference). Search/recommendations: **Not found.**

**License and distribution**
- Help text: Q: "Select if your video can be embedded on a different website. Indicate if you’d like to send notifications to your subscribers for your new video." https://support.google.com/youtube/answer/57407
- License options: Q: "Standard YouTube license" / "Creative Commons Attribution license". Q: "The standard YouTube license is the default setting for all YouTube uploads." Q: "If you add a Creative Commons Attribution license to your video, it means other creators can reuse your work subject to the terms of the CC BY license." https://support.google.com/youtube/answer/2797468
- Notification box: Q: "Under the \"License\" section, uncheck the \"Publish to subscriptions feed and notify subscribers\" box. Subscribers won’t get notifications or see your upload in their Subscription feed." Q: "Viewers get a maximum of 3 upload and live stream notifications from each channel in a 24-hour period." https://support.google.com/youtube/answer/7457584
- Distribution ("Everywhere" or "only on monetized platforms"): Q: "Users who are not monetizing partners cannot change the distribution setting." https://support.google.com/youtube/answer/2453875
- Recommended: Standard YouTube License (stock footage is usually not yours to relicense under CC BY — inference); keep embedding allowed; keep "Publish to subscriptions feed and notify subscribers" ticked; if more than 3 uploads go out in 24 hours, untick it on the less important ones.
- Search/recommendations: the notification box controls the Subscriptions feed and notifications (quote above). Licence and embedding: **Not found.**

**Shorts remixing**
- Help text: Q: "Allow others to create Shorts using the audio of your video." https://support.google.com/youtube/answer/57407
- Q: "Shorts you create are automatically opted-in to remixing on YouTube. You can opt your Shorts out of video remixing." Q: "Scroll to find “Shorts remixing” choose whether to allow remixing." https://support.google.com/youtube/answer/10623810 — exact option labels: **not found** in the help text.
- Recommended: leave remixing allowed unless a stock licence forbids others reusing the material (inference).
- Does YouTube say it helps discovery? Q: "Shorts made with remixed content are attributed back to the original work – a great opportunity for new viewers to discover your content!" https://support.google.com/youtube/answer/10623810

**Category**
- Help text: Q: "Select a category so viewers can find your video more easily." For Education it adds Type, Problems, Academic system, Level, and Exam/course/standard. https://support.google.com/youtube/answer/57407
- The list of categories is **not found** in the help text.
- Recommended: pick the category that honestly fits (for fact explainers, Education is the one the help page describes in detail — inference).
- Does YouTube say it affects discovery? **Yes** (quote above).

**Comments and ratings**
- Help text: Q: "Choose whether viewers can leave comments on the video. Choose whether viewers can find how many likes are on your video." https://support.google.com/youtube/answer/57407
- Comment options: **On / Pause / Off**; with On, moderation is Q: "None: Don’t hold any comments. Basic: Hold potentially inappropriate comments. Strict: Hold a broader range of potentially inappropriate comments. Hold all: Hold all comments." "Who can comment" can be limited to subscribers and members. https://support.google.com/youtube/answer/4409780
- Recommended: comments On with Basic moderation; show likes (inference — a pinned comment and replies need comments on).
- Search/recommendations: for likes, Q: "Somewhat. Likes and dislikes are some of the hundreds of signals we consider for ranking." https://support.google.com/youtube/answer/141805 — for comments: **Not found.**

**Monetization and Ad suitability** — only shown to channels in the Partner Program. https://support.google.com/youtube/answer/57407

### 1.3 Step "Video elements"

Q: "Add cards and end screens to show your audience related videos, websites, and calls to action." https://support.google.com/youtube/answer/57407

**Add subtitles**
- Help text: Q: "Add subtitles and captions to your video and reach a broader audience." https://support.google.com/youtube/answer/57407
- Options: Q: "Upload a file", "Auto-sync", "Type manually", "Auto-translate". Upload a file → Q: "Choose between With timing or Without timing, then select Continue." https://support.google.com/youtube/answer/2734796
- Recommended: upload an Urdu **.srt** file "With timing" (see 2.7). Reason: automatic captions do not cover Urdu. https://support.google.com/youtube/answer/6373554 — Auto-sync also depends on speech recognition: Q: "The transcript must be in a language supported by our speech recognition technology." https://support.google.com/youtube/answer/2734796
- Search/recommendations: see 2.7 and 3.5.

**Add an end screen**
- Help text: Q: "Add visual elements to the end of your video. Your video must be 25 seconds or longer to add an end screen." https://support.google.com/youtube/answer/57407
- Details in section 7.2.
- Recommended: one video element ("best for viewer" or a chosen video), one playlist and the Subscribe element (inference from the element list).

**Add cards**
- Help text: Q: "Add interactive content to your video." https://support.google.com/youtube/answer/57407 — details in section 7.3.

### 1.4 Step "Checks"

- Q: "Use the Checks page to screen your video for copyright issues. Checks help you fix issues before your video is published." https://support.google.com/youtube/answer/57407
- Q: "The Copyright check searches for copyrighted content in your video. If issues are found, you can remove the claimed content from your video or choose to dispute a claim." https://support.google.com/youtube/answer/57407
- Q: "Checks can take some time, but they run in the background, so you can return to the process later. You can also publish your video while checks are running and fix issues later." https://support.google.com/youtube/answer/57407
- Q: "Copyright check results aren’t final. For example, future manual copyright claims, copyright strikes, and edits to your video settings may impact your video." https://support.google.com/youtube/answer/57407
- Q: "Note: During the Checks step, Likeness detection will also run in the background. Likeness detection does a one-time scan of your video for enrolled creators’ faces that may have been altered or AI-generated. These checks will not restrict your video’s visibility, but your video may be removed later if it violates our policies." https://support.google.com/youtube/answer/57407
- Ad-suitability checks are for Partner Program channels. https://support.google.com/youtube/answer/57407
- Recommended: wait for the copyright check to finish before making the video public (inference; stock music and clips are the usual cause of claims, and a claim blocks any Short over one minute — see 2.8).

### 1.5 Step "Visibility"

- Q: "On the Visibility page, choose when you want your video to publish and who you want to find your video." https://support.google.com/youtube/answer/57407
- **Save or publish**: Q: "select Private, Unlisted, or Public as your video’s privacy setting. If you choose to make your video public, you can also set your video as an instant Premiere." Q: "Your video can be published once SD processing is complete." https://support.google.com/youtube/answer/57407
- **Schedule**: Q: "select the date you want your video to be published. Your video will be private until that date. You can also set your video as a Premiere." https://support.google.com/youtube/answer/57407 — Q: "Set the date, time, and time zone that you want your video to be published." https://support.google.com/youtube/answer/1270709
- What each setting does: only **Public** videos "Can show up in search, related videos, and recommendations", are "Posted on your channel" and show in the "Subscriber feed". Private and Unlisted do none of these. https://support.google.com/youtube/answer/157177
- Premiere: Q: "Premieres show up across YouTube just like regular uploads. You’ll find them on search, the homepage, and video recommendations." Q: "Shorts aren't supported for Premieres." Q: "360/vr180 or an output greater than 1080p isn’t supported for Premieres." https://support.google.com/youtube/answer/9080341
- Date shown under the video: Q: "When you make a video public on YouTube, the date on the watch page is based on Pacific Standard Time (PST)." https://support.google.com/youtube/answer/1270709
- Strike rule: Q: "If your account has a Community Guidelines strike, your scheduled video won't be published during the penalty period." https://support.google.com/youtube/answer/57407
- Recommended: Public (or Schedule) once thumbnail, subtitles, end screen and the copyright check are done. Uploading as Private/Unlisted first and switching later is safe: Q: "If I upload a video as unlisted and later flip it public, will that hurt my video performance? No, what matters is how viewers respond after it’s been published." https://support.google.com/youtube/answer/141805
- Does publish time matter? Q: "Publish time is not known to impact a video’s long-term performance." Q: "Publishing videos when your audience is most active can be beneficial for early viewership, but isn’t known to impact a video's long-term viewership." https://support.google.com/youtube/answer/141805
- Last step: Q: "Preview your changes and make sure they follow YouTube policies, then click SAVE." https://support.google.com/youtube/answer/57407

### 1.6 How a Short differs in the same flow

- Same button: Q: "In the top-right corner, click CREATE Upload videos. Select a short-video file: Up to 3 minutes. With a square or vertical aspect ratio." https://support.google.com/youtube/answer/12779649
- Custom Short thumbnail: Studio → Content → Shorts → the Short → Q: "Below “Thumbnail,” click Upload file to create a custom Shorts thumbnail from an image on your device. For uploaded files, the recommended aspect ratio is 9:16." https://support.google.com/youtube/answer/72431
- Related Video field: see 2.8.
- Not available for Shorts: Premieres https://support.google.com/youtube/answer/9080341 ; A/B testing https://support.google.com/youtube/answer/16391400 ; Dynamic thumbnails https://support.google.com/youtube/answer/18997321
- Links typed in a Short's description are not clickable: Q: "To reduce spam and scam attempts, URLs placed in YouTube Shorts comments and Shorts descriptions are non-clickable." https://support.google.com/youtube/answer/13748639

---

## 2. Hard limits and formats, as documented today

### 2.1 Title
- **100 characters.** Q: "Video titles have a character limit of 100 characters and cannot include invalid characters." https://support.google.com/youtube/answer/57407
- Invalid characters are `<` and `>`: Q: "The value has a maximum length of 100 characters and can contain any valid UTF-8 characters except < and >." https://developers.google.com/youtube/data/reference/rest/v3/videos
- Shorts title: Q: "add a title (max 100 characters)". https://support.google.com/youtube/answer/10059070

### 2.2 Description
- **5,000 characters.** Q: "Video descriptions have a character limit of 5,000 characters and cannot include invalid characters." https://support.google.com/youtube/answer/57407
- How much shows before "more": the help page gives **no number** — only Q: "what viewers see before clicking “Show more” on desktop or “more” on mobile and what they see after" and "the first few lines". https://support.google.com/youtube/answer/12948449 — exact character or line count: **Not found.**

### 2.3 Tags
- **500 characters in total** — stated only in the official API reference, not in the Help Center: Q: "The value has a maximum total length of 500 characters, checked before filtering (each single-space separator between tags counts toward the limit, and tags containing spaces count as wrapped in quotation marks, adding 2 characters). Within the 500-character total limit, tags longer than 100 characters, single-character ASCII or Latin-1 tags, and duplicates are silently dropped without returning an error." https://developers.google.com/youtube/data/reference/rest/v3/videos
- The Help Center tags page gives no number. https://support.google.com/youtube/answer/146402

### 2.4 Hashtags
- Where to put them: Q: "You can add hashtags to a title and description when you upload a video". https://support.google.com/youtube/answer/6390658
- Where they show: Q: "Out of all the hashtags you add to the video’s description, up to three hashtags that are considered most engaging will appear by your video title. Your hashtags will still appear in the video description, and your videos can still appear in search results. Hashtags in the title and description will link to a results page featuring other videos sharing the hashtag." https://support.google.com/youtube/answer/6390658 — viewers can select a hashtag Q: "in a video title, below a video title, or in a video description". https://support.google.com/youtube/answer/10806146
- Limit: Q: "If a video or playlist has more than 60 hashtags, we'll ignore each hashtag on that content. Over-tagging may result in the removal of your video from your uploads or from search." https://support.google.com/youtube/answer/6390658
- Format: Q: "No spaces: Hashtags don’t contain any spaces." https://support.google.com/youtube/answer/6390658
- Relevance: Q: "Misleading content: Don't add hashtags that are not directly related to the video or playlist. Misleading or unrelated hashtags may result in the removal of your video or playlist." https://support.google.com/youtube/answer/6390658
- A recommended number of hashtags (3, 5 …): **Not found.** YouTube only says Q: "The more tags you add, the less relevant they become for viewers or listeners who are searching." https://support.google.com/youtube/answer/6390658

### 2.5 Chapters
- Q: "Make sure that the first timestamp you list starts with 00:00." Q: "Your video should have at least three timestamps listed in ascending order." Q: "The minimum length for video chapters is 10 seconds." https://support.google.com/youtube/answer/9884579
- Where: Q: "In the Description, add a list of timestamps and titles." https://support.google.com/youtube/answer/9884579
- **Access:** Q: "Note : If you don’t yet have access to chapters, apply for access to Advanced features." https://support.google.com/youtube/answer/9884579 — "Add chapters" sits in the Advanced row of the feature table. https://support.google.com/youtube/answer/9890437
- Not available Q: "If the channel has any active strikes, or if the content may be inappropriate to some viewers". https://support.google.com/youtube/answer/9884579

### 2.6 Thumbnail
- Who may upload one: Q: "upload your own if your account is verified". https://support.google.com/youtube/answer/72431 — verification means the phone step: Q: "Once you've verified your account, you can: Upload videos longer than 15 minutes. Add custom thumbnails. Live stream. Appeal copyright claims." https://support.google.com/youtube/answer/171664
- Size: Q: "Have a resolution of 3840 x 2160 pixels for videos and 2160 x 3840 for Shorts, with a minimum width of 640 pixels for videos and a minimum height of 640 pixels for Shorts." https://support.google.com/youtube/answer/72431
- Format: Q: "Be uploaded in image formats such as JPG or PNG." https://support.google.com/youtube/answer/72431
- File weight: Q: "Desktop: 50 MB for video, Shorts, and podcast thumbnails." (Q: "Mobile: 50 MB for video thumbnails or 10 MB for podcasts.") https://support.google.com/youtube/answer/72431
- Shape: Q: "For videos, try to upload a thumbnail with an aspect ratio of 16:9." Q: "For Shorts, try to upload a thumbnail with an aspect ratio of 9:16." https://support.google.com/youtube/answer/72431
- Vertical video with a 16:9 thumbnail: Q: "Vertical videos with 16:9 custom thumbnails will be replaced by an auto-generated 4:5 thumbnail on the home, explore, and subscription pages." https://support.google.com/youtube/answer/72431
- For A/B tests: Q: "If the resolution of any thumbnail is lower than 720p (1280 x 720), all experiment thumbnails will be downscaled to 480p (854 x 480)." https://support.google.com/youtube/answer/16391400
- Daily cap: Q: "There's a limit to how many custom thumbnails a channel can upload each day." Number not given. https://support.google.com/youtube/answer/72431
- Delay: Q: "Note : It may take time for your thumbnail changes to appear on YouTube." https://support.google.com/youtube/answer/72431
- Penalty: Q: "Repeat offenses may lead to the removal of your custom thumbnail privileges for 30 days or even account termination." https://support.google.com/youtube/answer/72431

### 2.7 Caption files
- **.srt is accepted.** Q: "SubRip .srt Only basic versions of these files are supported. No style info (markup) is recognized. The file must be in plain UTF-8." Q: "If you’re new to creating caption files, you may want to use SubRip (.srt) or SubViewer (.sbv)." https://support.google.com/youtube/answer/2734698
- How the language is set: Studio → Subtitles → select the video → Q: "Click ADD LANGUAGE and select your language. Under \"Subtitles\", click ADD." then Upload file → "With timing". https://support.google.com/youtube/answer/2734796 — and the video's own language is set under Show more (1.2). https://support.google.com/youtube/answer/6304325
- Can also be done during upload: Q: "Note : You can also add subtitles and captions during the upload process." https://support.google.com/youtube/answer/2734796
- **Automatic captions do not list Urdu.** The supported list is: Q: "Afrikaans, Albanian, Amharic, Arabic, Armenian, Azerbaijani, Basque, Belarusian, Bengali, Bulgarian, Burmese, Cantonese/Hong Kong, Central Khmer, Czech, Danish, Dutch, English, Estonian, Farsi, Filipino, Finnish, French, Galician, Georgian, German, Greek, Gujarati, Hebrew, Hindi, Hungarian, Icelandic, Indonesian, Italian, Japanese, Javanese, Kannada, Korean, Lao, Latvian, Lithuanian, Macedonian, Malay, Malayalam, Marathi, Mongolian, Nepali, Norwegian, Polish, Portuguese, Punjabi, Romanian, Russian, Sinhalese, Slovak, Spanish, Sundanese, Swahili, Swedish, Tamil, Telugu, Thai, Turkish, Ukrainian, Uzbek, Vietnamese, Zulu." https://support.google.com/youtube/answer/6373554
- Whether "Urdu" is offered in the ADD LANGUAGE list: **not stated** on the help pages read.
- Does YouTube say captions help discovery? Only these statements were found:
  - Q: "Subtitles and captions allow you to share your videos with a larger audience, including deaf or hard-of-hearing viewers and viewers who speak another language." https://support.google.com/youtube/answer/2734796
  - Q: "Viewers who speak other languages can also find and watch any of your videos with subtitles." https://support.google.com/youtube/answer/2780526
  - Q: "Videos with captions available will have “CC” underneath the video summary in search results. If you’d like search results to only show videos with captions available, turn on this search filter". https://support.google.com/youtube/answer/3029103
  - A statement that caption text is used to rank a video in search: **Not found.**
- Burned-in captions (text drawn into the picture): **no primary statement found** about them.

### 2.8 Shorts today
- Maximum length **3 minutes**, shape **square or vertical**: Q: "Any videos uploaded on or after this date with a square or vertical aspect ratio up to three minutes in length will be categorized as Shorts on YouTube." (date = October 15, 2024) https://support.google.com/youtube/answer/15424877
- To keep a video out of Shorts: Q: "If you don’t want your content to be classified as Shorts, use a wider aspect ratio such as 16:9 for long-form videos." https://support.google.com/youtube/answer/15424877
- No black bars: Q: "For the best experience, don’t add black bars to the sides of your vertical video." https://support.google.com/youtube/answer/57407
- Resolution: Q: "Note: You can upload Short videos with a maximum resolution of 1080p." (written in the mobile-app creation steps) https://support.google.com/youtube/answer/10059070
- **Copyright claims:** Q: "Any Short that is over one minute in duration with an active copyright claim of any type, including manual claims, will be blocked globally on YouTube. The video will not be playable or recommended on YouTube, and will not be eligible for monetization. There are no penalties to your channel." https://support.google.com/youtube/answer/15424877
- **Related video — how it is set:** Q: "Sign in to YouTube Studio. From the left Menu, select Content. Click the Short you’d like to edit. Select a Related Video from your channel. Click SAVE." Q: "You can add a related video after you upload your Short". Q: "Adding a related video is only available with advanced feature access." Q: "The video you select has to be public or unlisted and must follow our Community Guidelines." Q: "Viewers will see a clickable link below your channel handle." https://support.google.com/youtube/answer/14075157 (the feature table disagrees on the access level — section 8, point 4)
- **Is `#Shorts` needed?** **Not found** on any current help page. The Shorts pages read (https://support.google.com/youtube/answer/12779649 , https://support.google.com/youtube/answer/10059070 , https://support.google.com/youtube/answer/15424877 , https://support.google.com/youtube/answer/12921536 , https://support.google.com/youtube/answer/11914225?co=YOUTUBE._YTVideoType%3Dshorts) never mention it; classification is by shape and length (first bullet).
- Views: Q: "Starting 3/31/2025 … Views will count the number of times a Short starts to play or replay, with no minimum watch time requirement." https://support.google.com/youtube/answer/10059070

### 2.9 Other limits met in the flow
- Playlist title 150 characters, playlist description 5,000. https://support.google.com/youtube/answer/10232933
- End screen: last 5–20 seconds, video at least 25 seconds, up to 4 elements. https://support.google.com/youtube/answer/6388789
- Cards: Q: "You can add up to 5 cards to one video." https://support.google.com/youtube/answer/6140493
- Channel profile links: up to 14. https://support.google.com/youtube/answer/2657964
- A phone number can verify Q: "no more than 2 channels per year". https://support.google.com/youtube/answer/171664

---

## 3. What YouTube says its search and recommendation systems look at

### 3.1 Search: relevance, engagement, quality
- Q: "YouTube’s system prioritizes three key elements for best results. The importance of these elements may vary by search type. The elements are: Relevance, Engagement, Quality". https://support.google.com/youtube/answer/16090438
- Relevance: Q: "To estimate relevance we look into many factors, such as how well the title, tags, description, and video content match your search query." https://support.google.com/youtube/answer/16090438
- Engagement: Q: "We look at overall user engagement, such as the watch time of a particular video for a particular query to determine if the video is considered relevant to the query by other users." https://support.google.com/youtube/answer/16090438
- Quality: Q: "for quality, our system is designed to identify signals that can help determine which channels demonstrate expertise, authoritativeness, and trustworthiness on a given topic." https://support.google.com/youtube/answer/16090438
- Personal: Q: "our system may also consider your search and watch history; if you have it turned on." https://support.google.com/youtube/answer/16090438
- Creator FAQ version: Q: "Videos are ranked based on the following factors: How well the title, description, and video content match the viewer’s search. What videos drive the most engagement for a search. Note: Search results are not a list of the most-viewed videos for a given search." https://support.google.com/youtube/answer/141805

### 3.2 Recommendations (Home, Up Next, Shorts feed)
- Q: "The primary signals our system considers are: Watch history … Search history … Channel subscriptions … Likes … Dislikes … “Not interested” feedback selections … “Don’t recommend channel” feedback selections … Satisfaction surveys". https://support.google.com/youtube/answer/16089387
- Q: "our system uses the video you’re currently watching as the main signal when suggesting a video to play next." Q: "To provide video recommendations on the homepage, our system primarily relies on your watch history." https://support.google.com/youtube/answer/16089387
- Q: "Videos that are made with AI can be recommended as broadly as videos made without AI." https://support.google.com/youtube/answer/16089387
- Q: "A number of signals build on each other to help inform our system about what you find satisfying: clicks, watchtime, survey responses, sharing, likes, and dislikes." https://blog.youtube/inside-youtube/on-youtubes-recommendation-system/
- Q: "Our recommendation system doesn't promote videos to your audience but rather finds videos for your audience when they visit YouTube. Videos are ranked based on their performance and relevance to your audience, and not all videos are eligible to be recommended." https://support.google.com/youtube/answer/141805
- Home: Q: "Performance -- How well your video has interested and satisfied similar viewers, among other factors. Watch and search history -- How often your audience watches a channel or topic and how many times we’ve already shown each video." https://support.google.com/youtube/answer/141805
- How performance is read: Q: "when a video is recommended to a viewer - do they choose to watch it, ignore it, or click “not interested”? Then, we look at whether or not viewers stick around. Our systems use both avg. view duration and avg. % viewed as signals to inform ranking. Lastly, we look at whether or not viewers enjoyed the video using likes and post-watch survey results." https://support.google.com/youtube/answer/11914225
- Format: Q: "Our system has no opinion about what type of video you make, and doesn’t favor any particular format." https://support.google.com/youtube/answer/11914225
- Length: Q: "Broadly speaking, relative watch time is more important for short videos and absolute watch time is more important for longer videos." https://support.google.com/youtube/answer/141805
- Quality/reputation: Q: "just like on Search, we also consider the reputation and the quality of a channel to determine how, when and to whom the content can be surfaced to". https://www.youtube.com/howyoutubeworks/recommendations/
- Shorts: Q: "Our systems use the signals for % of viewers who chose to view, avg. view duration and avg. % viewed to inform ranking." Q: "Search: Content is ranked based on various factors. These factors include how well the metadata matches the viewers’ search and whether or not the viewers click and watch the content." Q: "Shorts performance doesn’t negatively impact long form Video recommendations. Shorts can help with audience discovery but can’t hurt your Video performance." https://support.google.com/youtube/answer/11914225?co=YOUTUBE._YTVideoType%3Dshorts

### 3.3 Tags
- Q: "Tags can be useful if the content of your video is commonly misspelled. Otherwise, tags play a minimal role in your video's discovery." https://support.google.com/youtube/answer/146402
- Q: "How important are Tags? Not important." https://support.google.com/youtube/answer/141805

### 3.4 Hashtags
- Q: "Hashtags allow you to easily connect your content with other videos or playlists which share the same hashtag on YouTube and YouTube Music. Hashtags also allow viewers and listeners to find related content via search." https://support.google.com/youtube/answer/6390658

### 3.5 Captions
- See 2.7. No statement that captions raise ranking was found.

### 3.6 Translated titles and descriptions
- Q: "Translated metadata may increase a video’s reach and discoverability. Translated video titles and descriptions can show up in YouTube search results for viewers who speak those other languages." https://support.google.com/youtube/answer/2780526
- How: Studio → Subtitles → video → ADD LANGUAGE → under "Title and description" click Add → PUBLISH. https://support.google.com/youtube/answer/6289575
- Whether this needs Advanced features: **not stated** on that page ("Multi-language features" is an Advanced row in https://support.google.com/youtube/answer/9890437).

### 3.7 Multi-language audio and automatic dubbing
- Q: "Search and Discovery: Once your videos are translated, your videos can be found when viewers search using a translated video title and description. Our search systems look at these translated titles and descriptions to provide accurate results in the language they speak." https://support.google.com/youtube/answer/13338784
- Q: "Multi-language audio is currently available to creators with access to Advanced features." https://support.google.com/youtube/answer/13338784
- Q: "Creators who uploaded Multi-language audio tracks saw over 25% of their watch time come from views in the video’s non-primary language." https://support.google.com/youtube/answer/13338784
- Automatic dubbing: Q: "This feature is enabled by default for eligible creators." The language table lists **Urdu → English**. Q: "When you upload a new video, dubs will be automatically generated." Switch: Settings → Channel → Advanced settings → "Allow automatic dubbing", with "Manually review dubs before publishing". https://support.google.com/youtube/answer/15569972

### 3.8 Upload time
- Q: "When is the best time to publish videos? Publish time is not known to impact a video’s long-term performance. Our recommendation system aims to deliver the right videos to the right viewers, regardless of when that video was uploaded. However, publish time is important for formats such as Live and Premiere videos." https://support.google.com/youtube/answer/141805

### 3.9 Upload frequency
- Q: "Do I need to upload daily or at least once a week? No, we’ve done analyses over the years and found that growth in views across uploads is not correlated with time between uploads." https://support.google.com/youtube/answer/141805
- Q: "We studied thousands of channels that took a break and found no correlation between break length and changes in views." https://support.google.com/youtube/answer/141805
- Q: "There is no minimum posting cadence required for your videos to perform well." https://support.google.com/youtube/answer/11914225?co=YOUTUBE._YTVideoType%3Dshorts
- But the same FAQ lists Q: "Uploading less frequently than usual." among "the most common reasons for drops in traffic from recommendations". https://support.google.com/youtube/answer/141805 (section 8, point 5)

### 3.10 Other direct answers from the FAQ
- One weak video: Q: "What matters is how viewers reply to each video when it’s recommended to them." https://support.google.com/youtube/answer/141805
- Monetization status: Q: "No, our search and recommendation system doesn’t know which videos are monetizing and which are not." https://support.google.com/youtube/answer/141805
- Channel country: Q: "No, location settings aren’t used to inform how videos are recommended on YouTube." https://support.google.com/youtube/answer/141805
- Titles and thumbnails to avoid: Q: "Deceiving, misleading, clickbaity or sensational: Misrepresents the content of the video … Loud: Uses ALL CAPS or !!!!! to overemphasize titles". https://support.google.com/youtube/answer/141805

---

## 4. The "altered or synthetic content" (GenAI) disclosure

Current page title: "Disclosing use of GenAI content". https://support.google.com/youtube/answer/14328491

### 4.1 When it is required
- Q: "We require creators to disclose AI-generated or altered content that seems realistic." https://support.google.com/youtube/answer/14328491
- Q: "Creators must disclose GenAI content that: Makes a real person appear to say or do something they didn’t do. Alters footage of a real event or place. Generates a realistic scene that didn’t actually occur. Creates music that’s the main focus of the video." https://support.google.com/youtube/answer/14328491
- Q: "Realistic AI content and meaningful changes require disclosure, while non-realistic or minor edits don’t." https://support.google.com/youtube/answer/14328491
- Examples that need it: Q: "AI generated music"; "AI generated extra footage of a real place, like a video of a surfer in Maui for a promotional travel video"; "Making it appear as if someone gave advice that they did not actually give"; "Showing a realistic depiction of a tornado or other weather events moving toward a real city that didn’t actually happen"; "Making it look like a real person has been arrested or imprisoned". https://support.google.com/youtube/answer/14328491
- TeamYouTube staff post (2026): Q: "Disclosure is required only for AI content that is meaningfully altered or generated and appears photorealistic. This includes content that: Makes a real person appear to say or do something they didn’t do. Alters footage of a real event or place. Generates a realistic scene that didn’t actually occur." https://support.google.com/youtube/thread/424874071

### 4.2 When it is not required
- Q: "Creators don’t need to disclose non-realistic content that’s made with AI, or edits to realistic content that are minor. Minor edits are ones that are primarily aesthetic, and don't alter the content in a way that could mislead the viewer about what actually happened." https://support.google.com/youtube/answer/14328491
- The "Minor" list includes: Q: "Production assistance, like using generative AI tools to create or improve a video outline, script, thumbnail, title, or infographic"; "Caption creation"; "Video sharpening, upscaling or repair and voice or audio repair"; "Idea generation"; "Cloning one’s own voice to create voice overs or dubs"; "Using effects to enhance previously recorded audio". https://support.google.com/youtube/answer/14328491
- Staff post: Q: "You are not required to disclose minor aesthetic edits, such as beauty filters, color correction, or production assistance like AI-generated scripts or outlines. Non-realistic content, such as animations or fantastical scenes, also doesn’t require a disclosure." https://support.google.com/youtube/thread/424874071

### 4.3 Does an AI text-to-speech narrator over real photos and stock footage need "Yes"?
- **No sentence naming a stock text-to-speech narrator was found**, either way.
- By the rule as written it is not a must-disclose case: none of the four listed cases (4.1) fits a stock voice that is not a real person's, over unaltered real photos and stock footage, and the staff post says disclosure is "required only for AI content that … appears photorealistic". https://support.google.com/youtube/answer/14328491 and https://support.google.com/youtube/thread/424874071
- The one text that leans the other way is the 2024 launch post, under the heading about a real person's likeness: Q: "Using the likeness of a realistic person: Digitally altering content to replace the face of one individual with another's or synthetically generating a person’s voice to narrate a video." https://blog.youtube/news-and-events/disclosing-ai-generated-content/ — the current help page no longer has this example.
- So for this channel: answer **No**, as long as (a) the voice does not imitate a real, identifiable person and (b) the pictures are real and unaltered. Answer **Yes** for any video that contains a realistic AI-generated or AI-altered picture or clip of a real place, event or person, or AI-generated music as the main focus (inference from the rule in 4.1).
- If "Yes" is chosen for AI audio, the label is small: Q: "Labels may appear in the expanded description for non-music AI-generated audio or AI content that is non-photorealistic or animated." https://support.google.com/youtube/answer/14328491
- Choosing "Yes" has no stated cost: Q: "Note: Disclosing AI content alone won’t limit a video’s audience or impact its eligibility to earn money." https://support.google.com/youtube/answer/14328491 — Q: "Applying these labels alone will not impact a video’s recommendations or its eligibility for monetization." https://support.google.com/youtube/thread/424874071

### 4.4 AI-made thumbnails
- They are listed under what does **not** need disclosure: Q: "Production assistance, like using generative AI tools to create or improve a video outline, script, thumbnail, title, or infographic". https://support.google.com/youtube/answer/14328491
- They fall under the **Thumbnails policy**: do not post Q: "A thumbnail that misleads viewers to think they’re about to view something that’s not in the video". The same policy covers likeness: Q: "It may also include using AI to copy the voice or likeness of an individual, to make it appear as if the channel is owned or authorized by that individual." https://support.google.com/youtube/answer/9229980
- And under the **Spam policy**: Q: "Malicious clickbait: Using maliciously misleading titles, thumbnails, descriptions, or imagery to trick users into clicking on a video that does not deliver what was promised." https://support.google.com/youtube/answer/2801973

### 4.5 Labels, automatic labels, penalties
- Q: "If creators select “Yes” to indicate that their content is realistic and generated by AI or meaningfully altered with AI, we’ll add a label to their video." https://support.google.com/youtube/answer/14328491
- Label position since May 2026: Q: "Shorts: The label will appear as a direct overlay on the video. Long-form Videos: The label will be positioned directly below the video player, above the expanded description." https://support.google.com/youtube/thread/424874071
- Automatic label: Q: "YouTube may automatically apply an AI label on the video player or in the expanded description for: Content made using YouTube's GenAI tools; Content that contains C2PA metadata; Content that our internal systems detect is Al generated or altered". Q: "If our systems make an error, creators will have the ability to change AI disclosure in most cases by selecting No in the AI disclosure survey under “Attributes” in YouTube Studio." https://support.google.com/youtube/answer/14328491
- Leaving the question unanswered: Q: "If you do not specify whether or not you used realistic AI during the upload process, we may use expanded detection systems to apply a label on your behalf". https://support.google.com/youtube/thread/424874071
- Penalty: Q: "Creators who consistently choose not to disclose this information may be subject to manual application of a label, or penalties from YouTube, including removal of content or suspension from the YouTube Partner Program." https://support.google.com/youtube/answer/14328491
- Disclosure is not a shield: Q: "Creators should disclose when content is generated or meaningfully altered with AI, but this disclosure is not a free pass to violate our policies." https://support.google.com/youtube/answer/2801973

---

## 5. Monetisation rules that matter for an AI-narrated channel built from stock footage

Main page: "YouTube channel monetization policies". https://support.google.com/youtube/answer/1311392

### 5.1 The basic test
- Q: "If you’re making money on YouTube, your content should be original and \"authentic.\" This means that we expect your content to: Be your original creation. If you borrow content from someone else, you need to change it significantly to make it your own. Not be mass-produced, generic, repetitive, or manipulative. It should be made for the enjoyment or education of viewers, rather than for the sole purpose of getting views." https://support.google.com/youtube/answer/1311392
- What reviewers look at: Q: "Main theme; Most viewed videos; Newest videos; Biggest proportion of watch time; Video metadata (including titles, thumbnails, and descriptions); Channel’s “About” section". https://support.google.com/youtube/answer/1311392

### 5.2 "Inauthentic content" (the section is headed "Generic or Repetitive Content")
- Rename: Q: "July 15, 2025: We’re making a minor update to our “repetitious content” policy to better clarify this includes content that is repetitive or mass-produced. We are also renaming this policy from “repetitious content” to “inauthentic content.”" https://support.google.com/youtube/answer/1311392
- Definition: Q: "Generic or repetitive content includes content that looks like it’s made with a template, or that may feel repetitive to viewers after watching several videos in a row from the same channel." https://support.google.com/youtube/answer/1311392
- Eligible: Q: "We know many channels create content that follows a similar pattern. What’s important is that the substance of each video should be materially varied and deliver creative, educational, or other value." Examples: Q: "Same intro and outro for your videos, but the bulk of your content is different"; "Similar content … but in which each video has a distinct storyline, focus, or concept". https://support.google.com/youtube/answer/1311392
- Not eligible: Q: "channels where content feels interchangeable from video to video are not allowed to monetize." Examples: Q: "Similar or repetitive content with low educational value, commentary, narratives, or minimal variation across videos"; "Image slideshows, templated storylines, or scrolling text with minimal or no narrative, commentary, or educational value"; "AI-generated content made with generic or unoriginal templates giving the impression of mass production without adding the creator’s original, authentic insights or perspective". https://support.google.com/youtube/answer/1311392
- TeamYouTube staff post (July 2025): Q: "We welcome creators using AI tools to enhance their storytelling, and channels that use AI in their content remain eligible to monetize. All channels must follow our monetization policies and creators are required to disclose when their realistic content is altered or synthetic." Q: "A few examples of \"mass-produced\" content may include: A channel that uploads narrated stories with only superficial differences between them; A channel that uploads slideshows that all have the same narration". Q: "These guidelines apply regardless of how the content was made." https://support.google.com/youtube/blog/356734251

### 5.3 Reused content
- Definition: Q: "Reused content refers to channels that repurpose content that’s already on YouTube or another online source without adding significant original commentary, substantive modifications, or educational or entertainment value." https://support.google.com/youtube/answer/1311392
- Whole channel: Q: "Our reused content policy applies to your channel as a whole. If you have videos that violate our guidelines, or if we cannot clearly tell that you made the content, monetization may be removed from your entire channel." https://support.google.com/youtube/answer/1311392
- A licence does not settle it: Q: "This policy applies even if you have permission from the original creator. Reused content is separate from YouTube’s Copyright enforcement, which means it’s not based on copyright, permission, or fair use." https://support.google.com/youtube/answer/1311392
- Eligible: Q: "we allow reused content if viewers can tell that there’s a meaningful difference between the original video and your video." Examples: Q: "Edited footage from other creators where you add a storyline and commentary"; "Reused content from other online sources where the creator is either visible in the content or explains how the creator added to the content"; "Edited footage with audio and visual effects on top of the video’s reused content that demonstrates substantive editing and shows it’s unique to your channel". https://support.google.com/youtube/answer/1311392
- Not eligible: Q: "Content downloaded or copied from another online source without any substantive modifications"; "Content that exclusively features readings of other materials you did not originally create, like text from websites or news feeds"; "Clips of moments from your favorite show edited together with little or no narrative"; "Content uploaded many times by other creators". https://support.google.com/youtube/answer/1311392

### 5.4 "Unsatisfying or Off-putting Content"
- Q: "Unsatisfying or off-putting content refers to content that relies heavily on emotionally manipulative formulas, mimics existing formats or stories to a degree that the videos feel interchangeable, or appears designed to shock or surprise viewers for the sole purpose of getting views." https://support.google.com/youtube/answer/1311392
- Eligible: Q: "If you use automated tools or templates to help create your content, the final product must still demonstrate your creative vision and provide educational or entertainment value." Example: Q: "Content that utilizes creative tools to assist in delivering a unique, well-researched, or creative narrative, like using AI to edit your video scripts or generate a unique background visual for your content". https://support.google.com/youtube/answer/1311392
- Not eligible: Q: "Content that uses deceptive or misleading imagery or narratives, such as realistic visuals tricking viewers into believing a fake celebrity death or natural disaster has occurred"; "Content that lacks a clear narrative arc or logical progression, such as videos that stitch together unrelated or inconsistent AI clips to surprise or shock viewers". https://support.google.com/youtube/answer/1311392

### 5.5 "AI Personas Related to Sensitive Topics"
- Q: "This policy refers to channels that use AI-generated personas to deliver information on sensitive topics. This includes any content that presents itself as a human expert providing advice to viewers on topics such as health, legal issues, finances, or politics. … channels uploading this content will not be allowed to monetize." https://support.google.com/youtube/answer/1311392

### 5.6 The Community Guidelines side (can remove the channel, not only the money)
- Q: "Automated or synthetic mass-production: Using automated tools or AI to churn out high volumes of similar content with minimal changes. While testing out new creation tools or posting a few variations of a video is ok, we don't allow use of these tools to flood our platform with repetitive content." Q: "Example: Channels that use the exact same background music and repetitive AI generated imagery across many videos, with each video reading out an AI-generated script." https://support.google.com/youtube/answer/2801973
- Q: "Scraped content: Re-posting material from other websites or platforms, or other videos without adding anything of your own; such as original commentary, educational value, or unique editing." https://support.google.com/youtube/answer/2801973
- Consequence: Q: "If your content violates this policy, we may suspend your monetization or terminate your channel or account." https://support.google.com/youtube/answer/2801973

### 5.7 Shorts
- Not counted for payment: Q: "Non-original Shorts, such as unedited clips from others' movies or TV shows, reuploading other creators' content from YouTube or other platform, or compilations with no original content added". https://support.google.com/youtube/answer/12504220

### 5.8 What this means for this channel (inference from the quotes above)
- In favour: an original script for each video, a different subject and storyline each time, real educational value, substantive editing of the stock footage, and a channel description that says how the videos are made.
- Against: the same template, same music and near-identical narration video after video; slideshows with little narrative; reading out text taken from websites; many near-duplicate uploads; a narrator presented as a human expert on health, law, money or politics.

### 5.9 Entry numbers
- Today: Q: "1. Get 1,000 subscribers with 4,000 qualified watch hours in the last 12 months, or 2. Get 1,000 subscribers with 10 million qualified Shorts views in the last 90 days." Shorts-feed watch hours do not count toward the 4,000. https://support.google.com/youtube/answer/72851
- Also required: Q: "Have advanced features access on YouTube." "Make sure 2-Step Verification is turned on for your Google Account." "Have no active Community Guidelines strikes on your channel." "Live in a country/region where the YouTube Partner Program is available." https://support.google.com/youtube/answer/72851 (Pakistan, India, Bangladesh, the UAE and Saudi Arabia are on the list: https://support.google.com/youtube/answer/7101720)
- From 1 February 2027: Q: "YPP entry thresholds for new creators are changing to 8,000 qualified watch hours in the last 365 days, or 20M qualified Shorts views in the last 90 days, in addition to still needing 1k subscribers." https://support.google.com/youtube/answer/12843009
- Lower tier kept for fan funding and Shopping: Q: "500 subscribers and either 3,000 qualified watch hours in the last year or 3M qualified Shorts views in the last 90 days." https://support.google.com/youtube/answer/12843009
- Review: Q: "typically in about 1 month". Inactivity: monetization may be turned off for channels that Q: "haven’t uploaded a video or posted to the Posts tab for 6 months or more". https://support.google.com/youtube/answer/72851

---

## 6. One-time channel settings before the first upload

### 6.1 Feature eligibility
Where: Q: "On a computer, sign in to YouTube Studio. Click Settings. Click Channel. Click Feature eligibility." https://support.google.com/youtube/answer/9890437

The table on that page (read cell by cell): https://support.google.com/youtube/answer/9890437

| Feature | No verification | Phone number | Channel history or ID/video |
|---|---|---|---|
| Upload videos and Shorts | Limited daily limit | – | Higher daily limit |
| Create a playlist | Limited daily limit | – | Higher daily limit for public playlists |
| Posts tab | Limited daily limit | – | Higher daily limit |
| Longer videos (>15 mins) | – | Yes | – |
| Live streaming on a computer | – | Limited daily limit | Higher daily limit |
| Custom thumbnails | – | Limited daily limit | Higher daily limit |
| Create a podcast | – | Yes | – |
| Content ID appeal | – | – | Yes |
| Apply for monetization | – | – | Yes (+ eligibility requirements) |
| Add clickable links to your long-form video description and posts | – | – | Yes |
| Add a Related Video to your YouTube Short | – | Yes | Yes |
| Pin comments on videos and posts | – | – | Yes |
| Add chapters | – | – | Yes |
| A/B testing | – | – | Yes |
| Multi-language features | – | – | Yes |

Note on the table: "–" means the cell is empty on the page. For "Longer videos" and "Create a podcast" the page leaves the last column empty; it does not say the feature is lost at the higher level. Rows about live-stream embedding, RSS upload, channel-detail links and extra channels are left out here.

- **What phone verification unlocks:** Q: "Once you've verified your account, you can: Upload videos longer than 15 minutes. Add custom thumbnails. Live stream. Appeal copyright claims." https://support.google.com/youtube/answer/171664
- How: Settings → Channel → Feature eligibility → Intermediate features → **VERIFY PHONE NUMBER**; a code arrives by text or voice call. https://support.google.com/youtube/answer/9891124
- **Advanced features:** Q: "Creators can get access to advanced features by: Completing phone verification; Building sufficient channel history or verifying identity using a valid ID or video". Q: "Note : ID and video verification isn't available to all creators." Review of ID or video: Q: "This usually takes 24 hours." https://support.google.com/youtube/answer/9891124
- Who can verify: Q: "Only primary channel owners can verify their identity to get access to additional features." https://support.google.com/youtube/answer/9891124
- Losing access: Q: "Posting the same content repeatedly across one or more channels or repeatedly uploading content you don’t own and isn’t EDSA" is listed among actions that delay or restrict feature access. https://support.google.com/youtube/answer/9891124
- After turning on: Q: "Advanced features may take up to 24 hours after they're turned on to show up across your channel." https://support.google.com/youtube/answer/6000964

### 6.2 Channel keywords and country
- Where: Settings → Channel → Basic info. https://support.google.com/youtube/answer/2976814
- Keywords: Q: "You can add keywords related to your channel with this setting." Any effect on discovery: **Not found.** https://support.google.com/youtube/answer/2976814
- Country: Q: "You can choose the country/region for your YouTube channel using the Down arrow. Eligibility for the YouTube Partner Program is based on the country/region setting you choose here." https://support.google.com/youtube/answer/2976814
- Country and reach: Q: "No, location settings aren’t used to inform how videos are recommended on YouTube." https://support.google.com/youtube/answer/141805

### 6.3 Upload defaults
- Where: Settings → Upload defaults → "Basic info" and "Advanced settings" tabs. https://support.google.com/youtube/answer/2660027
- Q: "You can choose defaults for your videos' privacy setting, category, title, tags, language, and more." https://support.google.com/youtube/answer/2660027
- Q: "Default upload settings only affect videos uploaded through your browser on youtube.com/upload. If you upload videos through mobile or video editor, they won’t respect your default settings." https://support.google.com/youtube/answer/2660027
- Default description: Q: "You can even create a default description that fills in basic channel information in all of your videos on upload." https://support.google.com/youtube/answer/12948449
- Automatic chapters default: Settings → Upload defaults → Advanced settings → "Allow automatic chapters (when available and eligible)". https://support.google.com/youtube/answer/9884579
- Default comment setting: Q: "You can apply the same comment setting to all new video uploads." https://support.google.com/youtube/answer/4409780
- Recommended defaults (inference): language Urdu, category, comment setting, and a default description holding only the fixed channel lines — the top of each description must still be unique (1.1).

### 6.4 Channel-level "made for kids"
- Where: Settings → Channel → Advanced Settings → Audience. https://support.google.com/youtube/answer/9527654
- Options: Q: "“Yes, set this channel as made for kids. I mostly upload content that’s made for kids.” “No, set this channel as not made for kids. I almost never upload content that’s made for kids.” “I want to review this setting for every video.”" https://support.google.com/youtube/answer/9527654
- Scope: Q: "This setting will affect existing and future videos." Q: "Settings for individual videos will override the channel setting." https://support.google.com/youtube/answer/9527654
- If the channel is made for kids it also loses Q: "Channel Memberships, Notification bell, Posts, Ask Studio". https://support.google.com/youtube/answer/9527654
- Override: Q: "We trust you to set your audience accurately, but we may override your audience setting choice in cases of error or abuse." https://support.google.com/youtube/answer/9527654

### 6.5 Other channel-level settings on the same pages
- Automatic dubbing (Advanced settings) — see 3.7. https://support.google.com/youtube/answer/15569972
- Third-party AI training — opt-in checkbox under Advanced Settings. https://support.google.com/youtube/answer/2976814
- Channel name/description translations: Q: "You can add translations for your channel name and description to help your videos reach a global audience." https://support.google.com/youtube/answer/2657964
- Name and handle can each change Q: "twice within a 14-day period". https://support.google.com/youtube/answer/2657964

---

## 7. After publishing

### 7.1 Pinned comment
- Access: Q: "To pin comments, you must allow access to advanced features on your channel." https://support.google.com/youtube/answer/6000964
- How: Q: "In the comments below a video, select the comment you want to pin. Click More Pin. If you've already pinned a comment, this will replace it." Q: "You can choose to pin your own comment or a fan comment." https://support.google.com/youtube/answer/6000964
- Where it shows: Q: "On a computer, viewers will see the pinned comment at the top of the watch page with a \"Pinned by\" icon and your channel name. On mobile, they must tap the comment section to expand it." Q: "pinning a comment doesn’t guarantee that it will show up in the comment preview section." https://support.google.com/youtube/answer/6000964
- Suggested uses: Q: "Clarify something from your video. Ask your audience a specific question. Tease a specific moment or easter egg. Thank your viewers for watching." https://support.google.com/youtube/answer/11913117
- Effect on discovery: **Not found.**

### 7.2 End screens
- Q: "End screens can be added to the last 5–20 seconds of a video." Q: "Your video has to be at least 25 seconds long to have an end screen." Q: "You can add up to four elements to your end screen for videos with standard 16:9 aspect ratio. Other aspect ratios may have a lower limit." https://support.google.com/youtube/answer/6388789
- When: during upload (Q: "You can also add and customize end screens while uploading a video") or later via Content → video → Editor → End screen. https://support.google.com/youtube/answer/6388789
- Elements: Q: "Video: Feature your most recent upload, best for viewer, or a specific video. Playlist: Display a public YouTube playlist. Subscribe: Encourage subscriptions to your channel. Channel: Promote another channel with a custom message. Link: If you’re in the YouTube Partner Program, you can link to an external website." https://support.google.com/youtube/answer/6388789
- Editing tip: Q: "Make sure you leave enough space and time at the end of the video for an end screen. Make sure you consider the video's last 20 seconds when editing it." https://support.google.com/youtube/answer/6388789
- Limits: not on made-for-kids videos; not shown on mobile web, YouTube Music, YouTube Kids; Q: "Viewers have the ability to hide end screens while watching your videos." Q: "Your end screen may not always show, or may show differently than designed." https://support.google.com/youtube/answer/6388789
- Effect on discovery: **Not found** (the page only says "promote other videos, encourage viewers to subscribe").

### 7.3 Cards
- Q: "You can add up to 5 cards to one video." Types: Video, Playlist, Channel, Link (Link only in the Partner Program). https://support.google.com/youtube/answer/6140493
- Where: Content → video → Editor → Info cards; set the start time, optional message and teaser text. https://support.google.com/youtube/answer/6140493
- Q: "Cards aren’t available on videos set as made for kids." Q: "Your cards won't show if your video has been claimed by Content ID and the content owner has set up a campaign." https://support.google.com/youtube/answer/6140493
- Effect on discovery: **Not found.**

### 7.4 Playlists
- Create in Studio: CREATE → New playlist → title, description, visibility, order → ADD VIDEOS → CREATE. https://support.google.com/youtube/answer/10232933
- Limits: Q: "Playlist titles have a character limit of 150 characters"; "Playlist descriptions have a limit of 5,000 characters". https://support.google.com/youtube/answer/10232933
- Daily cap on public playlists, raised with Advanced features. https://support.google.com/youtube/answer/10232933
- Use in descriptions: Q: "Link out to playlists of related videos." https://support.google.com/youtube/answer/12948449
- Effect on discovery: **Not found.** (Only related fact: an unlisted video can surface in search if someone adds it to a public playlist. https://support.google.com/youtube/answer/157177)

### 7.5 Posts (the former Community tab)
- Open to a new channel: "Posts tab" is a Standard feature with a "Limited daily limit" and no verification. https://support.google.com/youtube/answer/9890437
- Not available if: Q: "You’re using a supervised account. Your channel is set as “Made for Kids.”" Also Q: "Posts are not currently available in Germany." https://support.google.com/youtube/answer/9409631
- Where posts appear: Q: "Your audience can find your posts on your channel page either on the Posts shelf in the Home tab or in the Posts tab. Posts may also show up on their homepage and Subscriptions feed, and image posts may additionally show on the Shorts feed. If they’re subscribed to your channel, they may get a notification when you post." https://support.google.com/youtube/answer/9409631
- Tip: Q: "Create a regular schedule where posts complement your video uploads." https://support.google.com/youtube/answer/11912631
- Do not spam with them: Q: "Fake engagement: Exploiting community features, such as Polls or Image Posts, to force engagement rather than building genuine enthusiasm from your audience or community." https://support.google.com/youtube/answer/2801973
- Counts as channel activity for the Partner Program (5.9). https://support.google.com/youtube/answer/72851

### 7.6 What YouTube says about all of these together
- Q: "You can optimize your videos to help viewers find your content easily and keep them engaged." … Q: "If these are a lot of things to work with, start with focusing on your titles, descriptions and thumbnails. You can always add or edit in the rest later." https://support.google.com/youtube/answer/11908409
- A statement that pinned comments, end screens, cards or playlists are ranking signals: **Not found.**

### 7.7 Useful after-publish checks named by YouTube
- Q: "For general audiences, look at the click-through rate (CTR) on Home and Suggested in the first 24 hours after publication." https://support.google.com/youtube/answer/12340300
- Q: "In YouTube Analytics, check the ‘How viewers find your’ report … Are some of these words missing from your description?" https://support.google.com/youtube/answer/12948449
- Changing a weak title or thumbnail later is allowed: Q: "Changing your video title and thumbnail can be an effective way to get more views, but don’t change what’s working." https://support.google.com/youtube/answer/141805

---

## 8. Where the primary sources disagree

1. **Tags.** The search page lists tags among relevance factors ("title, tags, description, and video content") https://support.google.com/youtube/answer/16090438 ; the FAQ says "Not important" and its own list of search factors leaves tags out https://support.google.com/youtube/answer/141805 ; the tags page says "minimal role" https://support.google.com/youtube/answer/146402
2. **Name and place of the AI field.** "Altered content" under SHOW MORE https://support.google.com/youtube/answer/57407 versus "AI use" in the "Attributes" section https://support.google.com/youtube/answer/14328491 (the staff post also says "AI use" and "Attributes" https://support.google.com/youtube/thread/424874071).
3. **Synthetic narration.** The 2024 launch post lists "synthetically generating a person’s voice to narrate a video" as needing disclosure https://blog.youtube/news-and-events/disclosing-ai-generated-content/ ; the current help page and the 2026 staff post list no voice case other than making "a real person appear to say or do something they didn’t do" https://support.google.com/youtube/answer/14328491
4. **Shorts Related Video access.** The feature table shows a tick under phone verification https://support.google.com/youtube/answer/9890437 ; the feature's own page says "only available with advanced feature access" https://support.google.com/youtube/answer/14075157
5. **Upload frequency.** "growth in views across uploads is not correlated with time between uploads" versus "Uploading less frequently than usual" as a common reason for a drop — both on https://support.google.com/youtube/answer/141805 ; and the tips pages say "A consistent, sustainable release schedule is critical" https://support.google.com/youtube/answer/13616979 and "consistency is key" https://support.google.com/youtube/answer/12921536
6. **Policy name.** The banner says the policy is now called "inauthentic content"; the section on the same page is headed "Generic or Repetitive Content". https://support.google.com/youtube/answer/1311392
7. **Urdu speech.** Automatic captions do not list Urdu https://support.google.com/youtube/answer/6373554 ; automatic dubbing lists Urdu → English https://support.google.com/youtube/answer/15569972
8. **Link name.** "SHOW MORE" https://support.google.com/youtube/answer/57407 versus "MORE OPTIONS" https://support.google.com/youtube/answer/146402
9. **Paid promotion wording.** "Branded content" https://support.google.com/youtube/answer/57407 ; "Paid Promotion" https://support.google.com/youtube/answer/154235 ; "Paid promotion & brands section" https://support.google.com/youtube/answer/10008196
10. **Lower Partner Program tier.** The overview page lists only the 1,000-subscriber thresholds https://support.google.com/youtube/answer/72851 ; the changes page still describes a 500-subscriber tier for fan funding and Shopping https://support.google.com/youtube/answer/12843009

---

## 9. Points marked "not found"

- The number of description characters or lines shown before "more".
- The tag character limit on a Help Center page (only the API reference gives 500).
- A recommended number of hashtags.
- Any statement that `#Shorts` is needed or helps.
- A sentence that names a stock text-to-speech narrator in the disclosure rules.
- A statement that caption text is used for search ranking; any statement about burned-in captions.
- A discovery effect for: playlists, end screens, cards, pinned comments, comments, recording date and location, licence, embedding, paid-promotion flag, automatic chapters, featured places, channel keywords.
- The option labels for caption certification and Shorts remixing, and the list of categories.
- Whether translated titles/descriptions need Advanced features.
- Whether "Urdu" is in the subtitle language picker.
- Urdu script versus Roman Urdu for titles.
- The daily upload and daily custom-thumbnail numbers.
- The maximum Shorts resolution for desktop uploads (1080p is stated only in the mobile steps).
- The 2024 community announcement https://support.google.com/youtube/thread/264550152 was not read (page not readable by the tools used).

---

## 10. Pages read

| Page | URL |
|---|---|
| Upload YouTube videos – Computer | https://support.google.com/youtube/answer/57407 |
| Edit video settings | https://support.google.com/youtube/answer/57404 |
| Upload videos longer than 15 minutes | https://support.google.com/youtube/answer/71673 |
| Add tags | https://support.google.com/youtube/answer/146402 |
| Hashtags | https://support.google.com/youtube/answer/6390658 |
| Find videos using hashtags | https://support.google.com/youtube/answer/10806146 |
| Video Chapters | https://support.google.com/youtube/answer/9884579 |
| Add custom thumbnails | https://support.google.com/youtube/answer/72431 |
| Thumbnails policy | https://support.google.com/youtube/answer/9229980 |
| A/B test titles & thumbnails | https://support.google.com/youtube/answer/16391400 |
| Use Dynamic Thumbnails | https://support.google.com/youtube/answer/18997321 |
| Thumbnail & title tips | https://support.google.com/youtube/answer/12340300 |
| Tips for video descriptions | https://support.google.com/youtube/answer/12948449 |
| Tips to optimize your video | https://support.google.com/youtube/answer/11908409 |
| Upload schedule tips | https://support.google.com/youtube/answer/13616979 |
| Add subtitles & captions | https://support.google.com/youtube/answer/2734796 |
| Supported subtitle and closed caption files | https://support.google.com/youtube/answer/2734698 |
| Use automatic captioning | https://support.google.com/youtube/answer/6373554 |
| Search for videos with captions | https://support.google.com/youtube/answer/3029103 |
| Change the language of your uploaded video | https://support.google.com/youtube/answer/6304325 |
| Manage your caption certification | https://support.google.com/youtube/answer/2789511 |
| Tools to translate your content | https://support.google.com/youtube/answer/2780526 |
| Translate your own video titles & descriptions | https://support.google.com/youtube/answer/6289575 |
| Multi-language features | https://support.google.com/youtube/answer/13338784 |
| Use automatic dubbing | https://support.google.com/youtube/answer/15569972 |
| Get started creating Shorts | https://support.google.com/youtube/answer/10059070 |
| Upload YouTube Shorts | https://support.google.com/youtube/answer/12779649 |
| Understand three-minute Shorts | https://support.google.com/youtube/answer/15424877 |
| Shorts upload tips | https://support.google.com/youtube/answer/12921536 |
| Add a related video to your Shorts | https://support.google.com/youtube/answer/14075157 |
| Sharing links with your audiences | https://support.google.com/youtube/answer/13748639 |
| Shorts with remixed content | https://support.google.com/youtube/answer/10623810 |
| Shorts monetization policies | https://support.google.com/youtube/answer/12504220 |
| How YouTube search works | https://support.google.com/youtube/answer/16090438 |
| How YouTube recommendations work | https://support.google.com/youtube/answer/16089387 |
| Performance FAQ & Troubleshooting | https://support.google.com/youtube/answer/141805 |
| Search & discovery tips (Video) | https://support.google.com/youtube/answer/11914225 |
| Search & discovery tips (Shorts) | https://support.google.com/youtube/answer/11914225?co=YOUTUBE._YTVideoType%3Dshorts |
| Recommendations (How YouTube Works) | https://www.youtube.com/howyoutubeworks/recommendations/ |
| On YouTube's recommendation system (blog, 2021) | https://blog.youtube/inside-youtube/on-youtubes-recommendation-system/ |
| Disclosing use of GenAI content | https://support.google.com/youtube/answer/14328491 |
| Disclosure launch post (blog, 2024) | https://blog.youtube/news-and-events/disclosing-ai-generated-content/ |
| Updates to AI content disclosure and labels (TeamYouTube post, 2026) | https://support.google.com/youtube/thread/424874071 |
| Channel monetization policies | https://support.google.com/youtube/answer/1311392 |
| Response to creator questions about YPP policies (TeamYouTube post, July 2025) | https://support.google.com/youtube/blog/356734251 |
| Spam Policy | https://support.google.com/youtube/answer/2801973 |
| Partner Program overview & eligibility | https://support.google.com/youtube/answer/72851 |
| Changes to the Partner Program | https://support.google.com/youtube/answer/12843009 |
| Partner Program availability | https://support.google.com/youtube/answer/7101720 |
| Policy updates (changelog) | https://support.google.com/youtube/answer/10008196 |
| Feature access | https://support.google.com/youtube/answer/9890437 |
| Get access to intermediate and advanced features | https://support.google.com/youtube/answer/9891124 |
| Verify your account | https://support.google.com/youtube/answer/171664 |
| Manage channel settings | https://support.google.com/youtube/answer/2976814 |
| Manage your channel's profile | https://support.google.com/youtube/answer/2657964 |
| Set default upload settings | https://support.google.com/youtube/answer/2660027 |
| Set your channel or video's audience | https://support.google.com/youtube/answer/9527654 |
| Determining if your content is "made for kids" | https://support.google.com/youtube/answer/9528076 |
| Age-restrict your own video | https://support.google.com/youtube/answer/2950063 |
| Branded content | https://support.google.com/youtube/answer/154235 |
| License types | https://support.google.com/youtube/answer/2797468 |
| Change video distribution | https://support.google.com/youtube/answer/2453875 |
| Skip sending upload notifications | https://support.google.com/youtube/answer/7457584 |
| Comment settings | https://support.google.com/youtube/answer/4409780 |
| Post & interact with comments (pin) | https://support.google.com/youtube/answer/6000964 |
| Tips to build community with comments | https://support.google.com/youtube/answer/11913117 |
| Change video privacy settings | https://support.google.com/youtube/answer/157177 |
| Schedule video publish time | https://support.google.com/youtube/answer/1270709 |
| Premiere a new video | https://support.google.com/youtube/answer/9080341 |
| Add end screens | https://support.google.com/youtube/answer/6388789 |
| Add info cards | https://support.google.com/youtube/answer/6140493 |
| Create & manage playlists | https://support.google.com/youtube/answer/57792 |
| Manage playlists in Studio | https://support.google.com/youtube/answer/10232933 |
| Learn about posts | https://support.google.com/youtube/answer/9409631 |
| Posts tips | https://support.google.com/youtube/answer/11912631 |
| API reference: videos (tag length only) | https://developers.google.com/youtube/data/reference/rest/v3/videos |
