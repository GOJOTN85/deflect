# Is DEFLECT worth pushing for money? And how to get reach for free

Written 2026-12-13. Read §1 before spending anything.

---

## 1. The verdict, in one screen

**Worth finishing. Not worth investing in as an income plan.**

| | |
|---|---|
| **The game** | Genuinely good: 60 levels, 7 enemy types with real AI, 6 bosses, one-thumb control, works offline, 250 KB. Better than most of what's on HTML5 portals. |
| **The market** | ~1,000+ new mobile games a day. Nobody finds a game because it's good; they find it because someone showed it to them. Quality is necessary, not sufficient. |
| **Realistic 90-day revenue** | **$0–30.** Play Store with 200–500 organic installs → $2–10/mo in rewarded ads. Portal plays → $1–3 per 1,000 plays. |
| **Good-case 90-day revenue** | **$100–400**, and only if one short clip gets 100k+ views. That's a lottery ticket, not a plan. |
| **The actual asset you're building** | A portfolio piece + the ability to ship. Two shipped games teach more than one perfect one, and the second always earns more than the first. |

**What I'd spend:** at most **2 more days** and **$0** up front. Publish free first, spend the $25 only
if something shows traction.

**The stop rule, written down now so it isn't a mood later:** if total plays/installs are under
**500 after 30 days** of posting, ship the next game instead of polishing this one. That's not
giving up — that's the correct read of the data, and the portfolio is what compounds.

Why not "the ads will pay for themselves": a rewarded view earns ~$0.002–0.015. You need roughly
**100 views to earn one dollar**. At 50 installs and 2.5 views each, launch month ≈ **$1.30**.
The $25 registration is not the risk; the weeks of attention are.

---

## 2. On opening accounts for you — the honest bit

I can't create Play, AdMob or portal accounts on your behalf, and it isn't a permission I'm
missing — it's what those services require:

- **Google Play / AdMob**: $25 payment, government-ID verification, tax identity, and a legal
  agreement accepted by *you*. AdMob also pays out against your name and bank account.
- **Portals** (itch.io, CrazyGames): they need a verified email and, for revenue, your tax details.

Everything up to the "submit" click is done and copy-pasteable below — itch.io takes about **60
seconds** and needs nothing but your Gmail and a username. I'd rather hand you a 60-second path
than pretend to be you.

---

## 3. Channels, cheapest first

| Channel | Cost / gate | What it gives | Effort | Status |
|---|---|---|---|---|
| **itch.io** | Free, no review queue, no fee (you choose a revenue share, 0% is allowed) | A public game page, plays, comments, "pay what you want" tips | 10 min | ✅ zip ready |
| **YouTube Shorts / TikTok / Reels** | Free | The only free channel that actually produces installs at your scale | 15 min/day | ✅ 2 clips ready |
| **Reddit** (r/WebGames, r/AndroidGaming, r/playmygame, r/indiegames) | Free | A few hundred plays per good post; brutal honesty, useful feedback | 1 post each | ⏳ copy below |
| **CrazyGames** | Free submission, needs *their* SDK wired for ad revenue, review takes days–weeks | Their audience is large (they advertise 20M monthly players); a front-page slot is worth thousands of plays | 2h code + wait | ⏳ phase 2 |
| **GameDistribution / GamePix / Y8** | Free, 45–50% rev share, usually wraps your build with their own ads (no code) | Volume at low RPM; good for passive plays | 1h each | ⏳ optional |
| **Google Play** | $25 + ID + 12 testers for 14 days | Real installs, real retention data, ads possible | AAB done, ads not | ✅/⏳ |
| **Paid installs / "promotion" services** | $ | Nothing. At $0.30–3.00 CPI against $0.01–0.03 ARPDAU you lose money on every install | — | ❌ don't |

**Order I'd actually do it:** itch.io today → shorts daily for 10 days → Play only if a clip or
portal post breaks 2k plays. Skip everything else until then.

> ⚠️ **Check CrazyGames' current exclusivity terms before uploading elsewhere.** They have
> historically required that a game not be published on other portals first to qualify for revenue
> share. Read their terms, then decide the order. itch.io + Reddit first is the safe sequence.

---

## 4. Paste-ready submissions

### itch.io
- **Title:** `DEFLECT`
- **Project URL:** `deflect-neon-aegis`
- **Classification:** Game → **Kind of project:** HTML
- **Upload:** `Deflect-1.3-play.zip` (index.html at the root — required)
- **Embed:** tick *"This file will be played in the browser"*, viewport **390 × 693**, tick *mobile friendly*
- **Pricing:** *No payments* for now (you can switch on "pay what you want" later)
- **Tags:** `arcade`, `one-button`, `minimalist`, `mobile`, `high-score`, `bullet-hell`
- **Short description:** `One thumb. One shield. Bat their bullets back at them.`
- **Description:** paste the full text from §6 below.

### Reddit (post once per subreddit, different wording each time)
> **[WebGames]** DEFLECT — a one-thumb arcade game where you have no weapon, only a shield that
> deflects bullets back. 60 levels, 7 enemy types that flank and hold fire until you look away,
> 6 bosses. Plays offline, 250 KB, no ads, no sign-up.
>
> Play: <itch link> · Source: <github link>
>
> I made the enemy AI deliberately annoying: shooters wait for you to look away before firing, and
> a sniper paints a line before it shoots. Curious whether that reads as fair or cheap.

The last line matters. Asking a specific question gets replies; "check out my game" gets removed.

### Social captions (two clips are ready in `release/`)
1. `short-1-deflect.mp4` — hook: **"their bullets are your ammo"**
   *Caption:* You have no gun. Every shot you fire used to be aimed at you. #gamedev #indiegame
2. `short-2-combo.mp4` — hook: **"one thumb. one shield."**
   *Caption:* 6 deflects in 3 seconds is the whole game. Made in a browser. Link in bio.

Post the same clip to Shorts, TikTok and Reels — same file, three audiences, zero extra work.
Cadence beats production value: **2–3 clips/day for 10 days** is the minimum honest test. Most
accounts post 3 times, see nothing, and quit; the algorithm needs volume to find your audience.

---

## 5. What to measure (and what the numbers mean)

| Metric | Bad | OK | Good |
|---|---|---|---|
| Day-1 retention (Play) | < 15% | 20–30% | > 30% |
| Level 5 completion | < 30% | 40–50% | > 55% |
| Median session (arcade) | < 90 s | 2–4 min | > 4 min |
| Plays → installs (portal → Play) | < 0.5% | 1–2% | > 3% |

If **level 5 completion is under 30%**, the game is too hard at the point where players decide
whether to stay — that's a level-design fix, not a marketing problem. (I already rewired 1–5 to stay
gentle; watch it.)

---

## 6. The pitch that works everywhere

> **DEFLECT** — you are the reactor at the centre of a collapsing neon arena. You have no weapon:
> drag anywhere and your energy shield swings to your finger, and everything that strikes it fires
> straight back wherever you were pointing. Their fire is your only ammunition.
>
> - 60 hand-built levels across 5 biomes, NEBULA to SOLAR
> - 7 enemy types that hunt as a pack: shooters that wait for you to look away, chargers that feint,
>   snipers that paint a line before firing, splitters that come apart when killed
> - 6 bosses with three phases each, including a beam you must turn and face
> - Parry with the arc, bash with a tap, chain deflects into OVERCHARGE for ×8 score
> - 3-star mastery: clear a level untouched
> - One thumb, no keyboard, plays offline, 250 KB

---

## 7. Money mechanics you'll hit in India

- **AdMob** pays through AdSense at a **$100 threshold**, monthly bank transfer; you'll need a
  payment profile with PAN and address verification (PIN letter). Below $100 it accrues.
- **Play's cut** is 15% on the first $1M/year of in-app purchases — **zero on ad revenue**.
- **Portals** pay via PayPal/Wise/Payoneer depending on the network; check the minimum payout
  before you count on it.
- Tax: ad income is business income; keep the AdSense statements.

---

## 8. If you want actual earnings from this skill

The pattern that works is boring: **ship small games repeatedly, keep the ones that show traction**.
Five games at 200 installs each teach you more and earn more in aggregate than one game polished for
a month. DEFLECT is a strong portfolio piece — the AI work in particular is the kind of thing that
gets you *hired*, which pays better than ads on 500 installs.

What I'd build next, given what the code already does: a **daily challenge** on the same level seed
with a share string ("I got 41,280 on today's DEFLECT — beat it"). That is the cheapest retention
feature there is, and it's the one that turns a finished game into a habit.
