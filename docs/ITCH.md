# Putting DEFLECT on itch.io — the fill sheet

You can't hand me a form to submit: `https://itch.io/game/new` requires *your* logged-in account,
and the page is the account holder's legal publisher record. So here is everything on that form,
in order, with the exact value to paste. It should take **about 3 minutes**.

Everything referenced below is already built:

| Thing | Where |
|---|---|
| Upload this ZIP | `release/Deflect-1.3-play.zip` (26 KB, `index.html` at the root) |
| Cover image | `store/itch-cover-630x500.png` (2× version: `store/itch-cover-1260x1000.png`) |
| Screenshots (upload 4) | `store/screenshot-1-title.png` … `screenshot-4-overcharge.png` |

---

## 0. Account (60 seconds, free)

1. <https://itch.io/register> → username, email, password. No card, no ID, no review.
2. Verify the email.
3. Go to <https://itch.io/game/new>.

Verified against itch's own docs today: covers want a **315:250 aspect** (630×500 recommended — ours
is exactly that), screenshots **3–5** preferred (we have 4), the ZIP **must** contain `index.html`
at its root and use **relative paths** (ours has zero external URLs — checked), and HTML5 projects
can only take **donations**, not prices.

---

## 1. Basic information

| Field | Value |
|---|---|
| **Title** | `DEFLECT` |
| **Project URL** | `deflect-neon-aegis` → becomes `https://<yourname>.itch.io/deflect-neon-aegis` |
| **Short description / tagline** | `One thumb. One shield. Bat their bullets back.` |
| **Classification** | **Games** |
| **Kind of project** | **HTML** |
| **Release status** | **Released** |
| **Pricing** | **No payments** (you can add "donations welcome" later; HTML5 games can't be sold) |
| **Cover image** | `store/itch-cover-630x500.png` |
| **Screenshots** | all four from `store/` — first one (`screenshot-1-title.png`) becomes the listing thumbnail |

**Genre:** `Action`
(itch's list has no "Arcade"; Action is the honest fit. Tags do the rest of the work.)

---

## 2. Upload

| Step | Value |
|---|---|
| File | `release/Deflect-1.3-play.zip` |
| Checkbox | ✅ **"This file will be played in the browser"** |

The zip is 4 files: `index.html`, `assets/game.js`, `assets/style.css`, `favicon.svg`. Well inside
itch's limits (1,000 files / 500 MB / 240-char paths).

**Embed options** (these appear once the file is marked playable):

| Option | Value | Why |
|---|---|---|
| Layout | **Embed in page** | keeps the game on your page instead of a blank launch screen |
| Viewport size | **480 × 800** | the game is portrait (designed at ~390×693); a landscape box squashes it |
| **Fullscreen button** | ✅ on | one-thumb games want the whole screen |
| **Mobile friendly** | ✅ on | on phones itch then launches fullscreen automatically, which is what you want |
| Click to Play | ✅ on (default) | guarantees the first tap unlocks audio |
| Scrollbars | ❌ off | nothing should scroll |

---

## 3. Description

Paste this as plain text, then select each heading line and apply **¶ → Header 2** (that's what
creates the section blocks itch formats). Bold the two lead lines with **B**.

```
You have no weapon. Everything you shoot used to be aimed at you.

DEFLECT is a one-thumb arcade game about the best ammunition there is: the enemy's.
Drag anywhere and your energy shield swings to your finger. Whatever strikes the
arc fires straight back — wherever you were pointing when it hit.

Features

- 60 hand-built levels across 5 biomes, from NEBULA to SOLAR
- 7 enemy types that hunt as a pack, not a queue: shooters that hold fire until you
  look away, chargers that feint, snipers that paint a line before they fire, and
  splitters that come apart into two shards when killed
- 6 bosses with three phases each — including a lance you must turn and face rather
  than dodge
- Parry with the arc, bash with a tap, chain deflects into OVERCHARGE for a ×8 score
- 3-star mastery: clear a level without taking damage
- Plays offline. One thumb. No keyboard, no account, no ads.

Controls

Drag anywhere on the arena. That's it. Tap to bash. On desktop, hold and move the
mouse — there are no keys.

How it was made

Hand-written TypeScript on a canvas, no engine. The enemy AI is the interesting part:
each arrival claims an angular sector so the pack surrounds you, disciplined shooters
wait for your shield to look away, and anyone you pin for long enough swings round
behind you. Source: github.com/GOJOTN85/deflect

Feedback welcome — especially whether the snipers feel fair or cheap.
```

That last line is deliberate: a specific question gets comments, and comments are how itch's
"Popular" sorting notices you.

---

## 4. Metadata

| Field | Value |
|---|---|
| **Tags** (max 10) | `arcade`, `one-button`, `minimalist`, `mobile`, `high-score`, `bullet-hell`, `shooter`, `singleplayer`, `short`, `defense` |
| **App store links → Google Play** | leave empty until the Play listing exists; then paste it (itch shows "Also available on") |
| **Comments** | ✅ enabled |
| **Discussion board** | ✅ enabled |
| **Visibility** | **Draft** while you check the page, then **Public** |
| **Maturity / content warnings** | none apply |

---

## 5. After you hit "Save & view page"

1. Play it in the embed, on the page, right now. Confirm:
   - the title screen appears (not a black box),
   - dragging rotates the shield,
   - audio starts on the first tap,
   - the fullscreen button expands it.
2. If the embed is a black box: the zip root doesn't contain `index.html` — re-zip **the contents**
   of `dist-portable/`, not the folder itself.
3. Set **Visibility → Public**, then post the URL in r/WebGames.

## Later, when you ship 1.4

Edit the project → Uploads → upload the new zip, tick "played in the browser", then **delete the
old file**. itch serves whichever playable zip is attached, so leaving both is a common way to ship
a stale build.
