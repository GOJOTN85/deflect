# Shipping DEFLECT on Google Play (and where ad money actually comes from)

Written 2026-12-13. Every Play requirement below was checked against Google's own pages
today — these rules move, so re-check the two links at the bottom before you submit.

---

## 1. The honest version first

| | |
|---|---|
| **Cash needed** | **$25** one-time, Google Play developer registration. Nothing else is mandatory. |
| **Calendar** | **3–5 weeks**, and ~2 of those are a hard wall you cannot shorten (see §2). |
| **Work left** | ~1 day of engineering (ad SDK + consent + AAB), ~half a day of forms. |
| **Ad revenue at 100 installs** | **≈ $0–2/month.** Rewarded video pays per view, not per install. |
| **Ad revenue at 1,000 DAU** | **≈ $150–400/month** if the traffic is tier-1; **$40–100** if it's mostly India/Pakistan/Bangladesh. |
| **What actually decides this** | Not the ads. **Installs.** A store listing with no traffic earns nothing regardless of eCPM. |

If the goal is "some pocket money from a game I made", the realistic sequence is: publish →
get to a few hundred organic installs → *then* ads are worth wiring. Wiring ads first is
fine (it's a day of work) but don't expect it to pay the $25 back quickly.

---

## 2. The wall nobody mentions: 12 testers for 14 days

A **new personal** Play developer account (not an organisation) cannot publish to production
directly. Google requires: a **closed test with ≥ 12 testers opted in continuously for 14 days**,
then you apply for production access and wait for review.

- 12 people must *accept the invite and stay installed* for 14 consecutive days. Friends and
  family are fine; they need real Google accounts.
- Recruiting less than 12 resets the clock.
- This is why the realistic calendar is 3–5 weeks even though the code is a day's work.

**Plan for it:** create the account today, upload the closed-test build on day 1, and spend
those 14 days on polish and on the listing (the delay is the free part of the schedule).

---

## 3. Technical blockers — status

Our build was an APK signed in a Gradle-less pipeline. Play wants an **AAB** and a modern
`targetSdk`. Fixed today, verified from the built artefact:

| Requirement | Before | Now |
|---|---|---|
| `targetSdk` (Play needs **36** for new apps since 2026-08-31) | 34 ❌ | **36** ✅ |
| `INTERNET` permission (an ad SDK cannot load without it) | absent ❌ | added ✅ |
| `ACCESS_NETWORK_STATE`, `AD_ID` | absent ❌ | added ✅ |
| `versionCode` monotonic — the APK was silently reporting **3** while the script said 4 | broken ❌ | **10300**, derived from `package.json`, **asserted after signing** ✅ |
| Soft-safe-area handling for Android 15+ edge-to-edge | n/a | already correct (`viewport-fit=cover` + `env(safe-area-inset-*)`) ✅ |

Reproduce: `ANDROID_HOME=/opt/android-sdk bash android/build-apk.sh` → prints
`version 1.3.0 (10300) · minSdk 24 · targetSdk 36`.

### Done: a validated AAB

`android/play/` is a Gradle module (`com.android.application` 8.13.2, Gradle 8.14.3) that shares
`android/`'s sources, resources, manifest and the `dist-portable/` bundle — no duplicated files.
It produces:

| Command | Output |
|---|---|
| `./gradlew bundleRelease` | `android/play/app/build/outputs/bundle/release/app-release.aab` |
| `./gradlew assembleRelease` | `android/play/app/build/outputs/apk/release/app-release.apk` |

Both are committed in `dist-android/` as `Deflect-1.3.0.aab` / `Deflect-1.3.0.apk`, signed with a
4096-bit upload key (gitignored), `versionCode 10300`, `targetSdk 36`. Verified by
`bundletool validate` **and** by extracting the bundle's universal APK and reading its manifest
(`aapt2 dump badging` → `versionCode='10300' targetSdkVersion:'36'`), plus 28/28 smoke checks
running against the bundle's own web payload.

### Still to do (engineering)

1. **Ad SDK** (~half a day). `implementation 'com.google.android.gms:play-services-ads:23.x'` plus
   the UMP consent SDK, the `AdsBridge` from §4, and the two rewarded placements.
2. **Device test** of the targetSdk-36 build (edge-to-edge, back button, audio unlock, then a
   rewarded ad with test unit IDs). I could not run an emulator here, so this one is on you —
   five minutes on your phone.
3. **Optional CI secrets** so the pipeline signs with the real key instead of a throwaway:
   `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
   `ANDROID_KEY_PASSWORD`.

---

## 4. Ads: the only design that doesn't wreck this game

### What is allowed
AdMob policy explicitly permits ads "next to a WebView **as long as the Google Mobile Ads SDK
is in use**". So the correct architecture is:

> **Native SDK shows the ad. The WebView game only asks for it.**

Do **not** paste AdSense/ad-tag HTML into the page — a web ad inside a WebView is the classic
rejection ("ads not implemented through the SDK", plus invalid-traffic risk).

```
WebView (game)  --JS bridge-->  MainActivity  -->  Google Mobile Ads SDK  -->  AdMob
   "revive?"    DeflectAds.showRewarded()   RewardedAd.load/show
      ^                                            |
      +---------- window.__deflectReward(ok) ------+
```

### Placement (rewarded only)
- **No interstitials.** This is a 60-second-attention arcade game; a full-screen ad between
  levels kills the "one more run" loop that makes it worth playing.
- **No banners.** There is no screen edge that isn't gameplay.
- **Two rewarded slots, both player-initiated:**
  1. **REVIVE** — on the game-over screen, once per level: "+1 heart, continue this level".
     This is the one that converts, because it is offered exactly when the player is invested.
  2. **HEAD START** — on a boss level, before the fight starts: start with the overcharge bar
     full. Caps at once per level so it can't trivialise the fight.

### Rules to code in
- **Frequency cap**: max 3 rewarded views per session, 6 per hour (hard-coded, not just in AdMob).
- **No-fill = silent**: if `load` fails, hide the button. Never show a "watch ad" button that
  then errors.
- **Never gate the base game.** Levels, story, stars must be reachable with zero ads.
- **Never reward a *click*** — only completing the video. `onUserEarnedReward` only.
- **Consent (EEA/UK)**: UMP SDK `requestConsentInfoUpdate` before the first ad request, or you
  are serving personalised ads illegally. Non-consented users → `setRequestConfiguration` with
  non-personalised ads only.
- **Test with Google's test unit IDs** (`ca-app-pub-3940256099942544/5224354917`) until the app
  is live. Clicking your own live ads is account-ending; use "test devices" in AdMob settings.

### Bridge sketch
```java
// MainActivity: expose a tiny surface, nothing more
public class AdsBridge {
    @JavascriptInterface public boolean rewardedReady() { return ready; }
    @JavascriptInterface public void showRewarded() { runOnUiThread(() -> { /* show, then */ }); }
}
web.addJavascriptInterface(new AdsBridge(), "DeflectAds");
// on completion:
web.evaluateJavascript("window.__deflectReward && window.__deflectReward(true)", null);
```
```ts
// game side — degrade to nothing on the web build
const ads = (window as any).DeflectAds;
export const rewardedReady = () => Boolean(ads?.rewardedReady?.());
export const showRewarded = () => new Promise<boolean>((res) => {
  if (!ads) return res(false);
  (window as any).__deflectReward = (ok: boolean) => { delete (window as any).__deflectReward; res(ok); };
  ads.showRewarded();
});
```

---

## 5. What the money actually looks like

Rewarded-video eCPM is **per 1,000 completed views**, varies ~10× by country:

| Traffic | Realistic rewarded eCPM | 1,000 views earns |
|---|---|---|
| US / CA / UK / AU | $8–18 | $8–18 |
| Western Europe | $5–11 | $5–11 |
| India / Pakistan / Bangladesh | $0.4–1.5 | $0.40–1.50 |
| Mixed global | ~$2–4 | $2–4 |

Formula: `monthly ≈ DAU × views_per_user_per_day × 30 × eCPM / 1000`

- 500 DAU × 2.5 views × 30 × $3/1000 ≈ **$112/month**
- 100 DAU × 2.5 views × 30 × $2/1000 ≈ **$15/month**
- 5,000 DAU × 3 views × 30 × $2.5/1000 ≈ **$1,125/month**

Two things that surprise people:
- **AdMob pays out at $100**, monthly, by bank transfer. Below that it accrues.
- **Play takes 0% of ad revenue** (its 15/30% cut is on in-app purchases only). Your only
  deduction is AdMob's revenue share, already inside the eCPM.

**Paid user acquisition does not work at this scale.** A casual install costs $0.30–1.50
(India) to $1.50–3.00 (US). Reward-video ARPDAU for a game like this is ~$0.01–0.03. You
cannot buy installs and earn them back from ads. Treat it as an organic-only game: store
listing, short clips, Reddit/Discord communities, friends.

**If you want income rather than pocket change**, the higher-yield combo is:
- rewarded ads (as above), **plus**
- one one-time IAP at **$1.99–2.99**: "Remove ads + 3,000 bonus score / 3 revives kept".
  A 0.5–1.5% conversion at $2.99 beats ads until roughly 2,000 DAU.

---

## 6. Play Console submission checklist

Assets are generated in `store/` (all four screenshots are 1170×2079, 9:16):

| Field | Limit | Value |
|---|---|---|
| App name | 30 | `DEFLECT — Neon Aegis` |
| Short description | 80 | `One thumb. One shield. Bat their bullets back at them.` |
| Full description | 4000 | see below |
| App icon | 512×512 PNG | `store/icon-512.png` ✅ |
| Feature graphic | 1024×500, no alpha | `store/feature-1024x500.jpg` ✅ |
| Phone screenshots | 2–8, ≥320px | `store/screenshot-1..4.png` ✅ |
| Category | — | Games → Arcade |
| Tags | — | arcade, one-handed, reflex, minimalist |
| Content rating | IARC questionnaire | expect **Everyone 10+ / PEGI 7** (mild fantasy violence) |
| Ads declaration | mandatory | **"Contains ads"** — must match reality |
| Data safety | mandatory | AdMob collects **device/advertising ID + approximate location (coarse) + app interactions**; declare "collected, shared with third parties, for advertising". No account, no personal data of ours. |
| Target audience | mandatory | **13+**, *not* "designed for families" (Families apps have much tighter ad rules and would force non-personalised ads only) |
| Privacy policy | public URL | required the moment ads exist — see §7 |
| App access | — | no login, all features available: "no special access required" |

### Listing copy (drop-in)

> **Short:** One thumb. One shield. Bat their bullets back at them.
>
> **Full:**
> You are the reactor at the centre of a collapsing neon arena. Drag anywhere and your energy
> shield swings to face your finger. Everything that strikes it fires straight back — wherever
> you were pointing.
>
> Their fire is your only ammunition. Rotate to steer it.
>
> • 60 hand-built levels across 5 biomes, from NEBULA to SOLAR
> • 7 enemy types that hunt as a pack: shooters that wait for you to look away, chargers that
>   feint, snipers that paint a line before they fire, splitters that come apart when killed
> • 6 bosses with three phases each — including a beam you must turn and face
> • Parry with the arc, bash with a tap, chain deflects into OVERCHARGE
> • 3-star mastery: clear a level untouched
> • One thumb, no keyboard, plays offline

### Two rejection risks to pre-empt
1. **"Minimum functionality" / webview-wrapper** — Google rejects apps that are just a site in
   a WebView. Ours is defensible *because it fully works offline, loads from app assets and
   never points at a URL*, but say so in the review notes ("fully offline arcade game, no web
   content") and make sure the first-run experience is instant.
2. **Ads implementation** — ads must be declared, must come from the native SDK, must not
   appear at launch, and must never be forced. §4 is written to clear all four.

---

## 7. Privacy policy (starter — host it at a public URL)

> **DEFLECT — Privacy Policy**
> Last updated: 2026-12-13
>
> DEFLECT does not require an account and does not ask for your name, email or contacts.
> Progress is stored on your device only.
>
> **Advertising.** The Android version shows optional rewarded video ads served by Google AdMob.
> AdMob may collect your device's advertising ID, coarse location and app interaction data to
> select and measure ads. You can watch these ads or skip them; no part of the game requires
> watching one. You can reset or limit your advertising ID in Android Settings → Privacy → Ads.
> To opt out of personalised advertising in the EEA/UK, use the consent prompt shown on first
> launch.
>
> **Children.** The app is not directed at children under 13.
>
> **Contact.** <your email>
>
> Google's own practices: https://policies.google.com/technologies/partner-sites

---

## 8. Order of operations (what I'd actually do)

1. **Today** — register the Play developer account ($25, ID verification can take 1–2 days).
2. **This week** — Gradle module → `.aab`; AdMob account → two rewarded units; wire the bridge;
   UMP consent; test with test IDs on a real phone.
3. **Day ~3** — closed test track with 12 testers. *Clock starts.*
4. **Days 3–17** — listing copy, screenshots (done), feature graphic (done), content rating,
   data safety, privacy policy URL. Collect tester feedback; fix what they hit.
5. **Day 17** — apply for production. Review usually 1–7 days.
6. **After launch** — the only thing that moves revenue is retention. The highest-leverage
   additions: a **daily challenge** (one level, one shared seed, streaks) and **per-level
   leaderboards**. Both are cheap to build and both are what make players open it on day 3.

---

## 9. Sources to re-check before submitting

- Target API requirement: https://developer.android.com/google/play/requirements/target-sdk
- New-account testing rule: https://support.google.com/googleplay/android-developer/answer/14151465
- AdMob + WebView policy: https://support.google.com/admob/answer/48182
- Ads policy (interstitials, incentivised): https://support.google.com/googleplay/android-developer/answer/9857753
