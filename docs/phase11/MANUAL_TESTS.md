# Phase 11 — Manual Physical Device & Human Test Guide (`docs/phase11/MANUAL_TESTS.md`)

This guide is written so anyone (no coding required) can test **Our Museum** on real smartphones and record honest `PASS` / `FAIL` results.

**App URL:** `https://aliiis-museum-web.static.hf.space/`  
**Record device info before starting:**
- **Android phone model & Android / Chrome version:** ___________________________
- **iPhone model & iOS / Safari version:** ___________________________
- **Network used (Wi-Fi / 4G / 5G):** ___________________________

---

## Test 1 — Create & Share a Museum on an Android Phone

1. Open `https://aliiis-museum-web.static.hf.space/` in **Chrome** on Android.
   - **Expected:** Warm paper page loads smoothly (under ~6 seconds on 4G), no glitchy text or overlapping buttons.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
2. Switch language to **العربية** (top-right button), check layout mirrors right-to-left cleanly, then switch back to **English** (or test in Arabic).
   - **Expected:** Arabic letters connect properly, buttons stay aligned, nothing spills off-screen horizontally.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
3. Tap **Create a museum**, type a short story (e.g. *"Summer trip photos for our anniversary"*), and tap **Get ideas** (if shown) or **Continue**.
   - **Expected:** Suggestion cards appear within ~8 seconds (or quiet offline suggestions). Tapping a card applies it cleanly.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
4. In **Size**, type `6` photos (or any number you like), enable videos if you want to test a short MP4 video, and continue.
   - **Expected:** Typing any number works freely (no fixed buckets).
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
5. In **Look**, browse several of the 16 rooms (including **Turkish Palace / القصر التركي** and **Egyptian Temple**), tap **Preview in 3D** on one, and select your favorite.
   - **Expected:** Preview cards are clear and distinct; 3D preview opens smoothly without freezing.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
6. In **Photos**, pick 3–6 photos (and optionally 1 short MP4 video) from your phone gallery.
   - **Expected:** Progress bar fills calmly, thumbnails appear, no crash or raw error code.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
7. In **Arrange**, tap a photo and tap a wall slot to move or swap it, then tap **Undo**.
   - **Expected:** Photo moves immediately; Undo puts it back and shows a quiet confirmation line.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
8. In **Words**, type a welcome message in English and/or Arabic, try 3+ styles (e.g. Golden Engraved, Neon Glow, Calligraphy, Carved Stone), and continue.
   - **Expected:** Each style looks like a distinct physical plaque; Arabic letters stay connected.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
9. In **Share**, optionally turn on a 4-digit passcode, tap **Publish**, watch the archival envelope seal close, then tap **Share the invitation** or **Copy link**.
   - **Expected:** Link contains `#visit/...`, copies cleanly, or opens the Android Share Sheet.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________

---

## Test 2 — iPhone (iOS Safari) Full Walkthrough & Audio Unlock

1. Open the shared `#visit/...` link on an **iPhone in Safari** (portrait first, then rotate to landscape).
   - **Expected:** Archival invitation card appears; passcode screen works if set; nothing hides under the notch or home bar.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
2. Tap **Enter the museum**, pick a character (try customizing hair/outfit/hijab), and tap **Continue**.
   - **Expected:** Quiet gallery loading card shows real progress (`Placing objects...`), then opens smoothly into the 3D gallery.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
3. Drag with one thumb to look around 360°, use the bottom-left joystick to walk into every room, and open **Menu -> Change view (1st / 3rd person)**.
   - **Expected:** Smooth movement, feet stay on floor, no objects disappear when turning 360°, cannot walk through walls.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
4. Tap a photo on the wall (**Look closer**), tap a video (if added) and tap **Unmute**, and tap the **Guestbook** wall to leave a note.
   - **Expected:** Photo opens crisp with caption; video plays inline (`playsinline`) and unmutes on tap; guestbook note saves and stays after refresh.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________
5. Lock the iPhone screen or switch to another app for 30 seconds, then return to Safari.
   - **Expected:** Either the 3D gallery resumes right where you stood, OR a calm *"The 3D view paused"* card appears and restores your place without crashing.
   - Result: `[ ] PASS`  `[ ] FAIL`  Notes: ___________________________

---

## Test 3 — Two Phones on Different Networks (30-Minute Visit, Voice, Heat & Battery)

**Setup:** Phone A (Creator, e.g. Wi-Fi) opens the published museum and taps **Walk together**. Phone B (Guest, on **4G/5G mobile data — Wi-Fi turned OFF**) opens the `#visit/...` link and enters.

1. Confirm both characters see each other walking smoothly in the same room (no teleporting or frozen legs).
   - Result: `[ ] PASS`  `[ ] FAIL`
2. Open **Voice** on both phones, grant microphone permission on tap, speak back and forth, test **Mute** and **Hold to talk**.
   - **Expected:** Clear two-way audio; microphone never activates before you tap Voice.
   - Result: `[ ] PASS`  `[ ] FAIL`
3. Send an English message and an Arabic message in **Chat**, try **Reactions** (Wave, Heart, Dance, Sit), try **Follow me**, and stand close (< 1.5 m) to test **Hold hands** (accept, walk together, walk apart to auto-release).
   - Result: `[ ] PASS`  `[ ] FAIL`
4. Have Phone B turn on Airplane Mode for 10 seconds, then turn it off.
   - **Expected:** Calm *"Reconnecting…"* status appears; Phone B rejoins cleanly without a duplicate ghost character.
   - Result: `[ ] PASS`  `[ ] FAIL`
5. **30-Minute Comfort, Heat & Battery Check:** Keep walking, talking, and exploring rooms for 30 minutes.
   - Start battery: Phone A _____% | Phone B _____%
   - End battery (after 30 min): Phone A _____% | Phone B _____%
   - Phone temperature at 30 min: `[ ] Cool` `[ ] Warm (normal)` `[ ] Too hot`
   - Any freezes, crashes, or severe lag? `[ ] No` `[ ] Yes (describe):` ___________________________
   - Result: `[ ] PASS`  `[ ] FAIL`
6. On Phone A, exit to Share and tap **Stop sharing** -> confirm Phone B is immediately disconnected with a calm notice. Then tap **Delete everything** -> confirm the old link shows *"This invitation is no longer open"*.
   - Result: `[ ] PASS`  `[ ] FAIL`

---

## Test 4 — Screen Reader Check (VoiceOver on iPhone / TalkBack on Android / NVDA on Windows)

1. Turn on **VoiceOver** (iOS), **TalkBack** (Android), or **NVDA** (Windows) and open Landing (`/`).
   - **Expected:** Headings, `Create a museum` button, and language switcher are announced clearly with zero unlabeled buttons.
   - Result: `[ ] PASS`  `[ ] FAIL`
2. Step through Creator Story -> Size -> Look -> Share using swipe/Tab navigation.
   - **Expected:** Every input has a spoken label, dialogs trap focus cleanly, and status updates (Undo / Copy link / Loading stage) are announced politely.
   - Result: `[ ] PASS`  `[ ] FAIL`
