<div align="center">

<img src="docs/icon.png" width="128" alt="DEFLECT icon" />

# DEFLECT
### NEON AEGIS

**A one-thumb neon arena game.** You are a reactor core at the centre of a collapsing arena.
Drag to swing your energy shield. Everything that hits it fires straight back — at whatever you
were pointing at.

[![Android](https://img.shields.io/badge/Android-APK%20included-3ddc84?logo=android&logoColor=white)](#android-build)
[![Web](https://img.shields.io/badge/plays%20in-the%20browser-22d3ee)](#run-it)
[![No dependencies](https://img.shields.io/badge/runtime%20deps-none-a855f7)](#tech)

</div>

---

## The loop

| | |
|---|---|
| **Aim** | Your shield orbits the core and tracks your finger. |
| **Deflect** | A bolt that strikes the shield is reflected outward — *where you aimed*. Put the shield between the shot and the enemy behind it. |
| **Chain** | Every deflect builds charge. Fill the meter to go **OVERCHARGE**: double-speed piercing returns for a few seconds. |
| **Survive** | Drifters crawl in and cannot be shot down directly. They only die to *deflected* fire, so you have to bank someone else's bolt into them. |

Levelling up:

- **60 levels** across **5 biomes** — Nebula, Cryo, Magma, Void, Solar
- **6 boss fights** (every 10th level) with three escalating phases each
- **7 enemy types** — drifter, shooter, charger, spinner, tank, **lancer**, **splitter**
- **5 power-ups** — wide shield, time dilation, twin shield, repair, nova
- **3-star mastery** — clear a level untouched for all three
- Combo multiplier up to **×8**, per-level best times and scores, full progression save

<div align="center">
<img src="docs/title.png" width="240" /> <img src="docs/gameplay.png" width="240" /> <img src="docs/boss.png" width="240" />
</div>

## Controls

- **Touch** — drag anywhere; the shield swings to face your finger
- **Mouse** — move to aim

- **Tap** — shield bash (quick tap, no drag)

No keyboard controls — it is a one-thumb game.

## Shield combat

Three things, and they answer each other:

**1. Returns follow your aim.** A deflected round leaves at 66% your shield's facing and 34% the
physical bounce line, so you steer your own firepower by rotating. This is what makes enemies that
never shoot killable at all — before, a return could only travel back down the exact line it came
in on, which meant drifters and chargers were immune to fire and had to be tanked with hearts.

**2. Parry.** Anything that touches the arc is shoved back out, takes 1 damage (2 while
overcharged) and — if it was a charger mid-dash — has its charge cancelled so it must wind up
again. Chargers can no longer just run you over. 0.75 s per-enemy cooldown so a crowd cannot be
stunlocked.

**3. Bash (tap).** A short outward slam along the arc. It hits everything in front of the shield
for 2 (the boss takes 1), knocks the pack back, swats incoming rounds, and interrupts a charge.
2.8 s cooldown, shown in the HUD, and it feeds the overcharge meter. It is the answer to being
swarmed and to anything already inside the shield ring, where returns cannot reach.

Boss levels also had a bug where they could never be completed — the win check read `this.boss`
after the array filter had already set it to null — so `bossKilled` now records it properly.

## Enemy intelligence

Every enemy used to walk to a fixed radius, drift sideways and fire at the core on a timer. That is
solvable: park the shield on the shooter, farm its own bolts back into it. Enemies now have a small
tactical layer, and it exists to take that answer away.

| Behaviour | What it does |
|---|---|
| **Sector slots** | Each arrival owns a golden-angle sector and slides around the ring to hold it, so the pack *encircles*. One 66° arc can never cover the arena. |
| **Discipline** | A smart shooter that finds its firing line behind your shield **holds fire** up to 2.1 s instead of feeding your parry. Camp a shooter and you lose your ammo supply — you have to look away to bait the shot, then swing back to bat it. |
| **Flank** | Pinned for ~0.85 s, a shooter re-slots to the far side (with a chevron showing which way it is swinging, so it is fair). |
| **Shy drifters** | Drifters creep while you face them and sprint when you don't, with a jink. You cannot stare down one threat and ignore three. |
| **Volleys** | Every few seconds two enemies on opposite sides of the core telegraph together — a ring each — and fire on the same frame. One arc cannot take both, so you sweep between them as the bolts close. |
| **Charger feints** | A charger will not commit into a raised shield; it re-angles first (max 2 feints, so it cannot stall forever). |
| **Splitters** | Dying splits one into two shards. The kill is the easy half. |
| **Lancers** | Far standoff, a dashed sight line for ~0.95 s, then a fast 430+ u/s piercing bolt. Bait reads matter: a returned lance kills two. |
| **Boss phases** | Three stages at 66% / 33% hp. Stage 1 adds a spiral; stage 2 adds **LANCE** — a charged beam that you must *face* rather than dodge, which pays back 3 damage if the shield is on it. |
| **Curving bolts** | Late spinners fire bolts that bend in flight, so an intercept has to be re-read instead of memorised. |

Difficulty also scales: enemies close their standoff, fire faster, spawn gaps tighten to ×0.55 by the
final biome, and post-hit invulnerability drops from 1.15 s to 0.8 s.

Measured against the previous build with the same scripted player: on a passive run (shield parked,
no input) level 30 now costs a heart by 8 s where it previously held; the level-20 boss now lands a
hit on a 200 ms-reaction bot where it previously took none; and level 60 comes down to a last heart.

## Run it

**Just play it:** [`release/deflect-1.3.html`](release/deflect-1.3.html) is the whole game in a single
file — download and double-click, no server, no folder of assets.

**Or:** open `dist-portable/index.html` (relative-path build, also works offline).

Build those two artefacts with:

```bash
bun scripts/build-portable.mjs   # → dist-portable/
bun scripts/bundle-dist.mjs      # → release/deflect-1.3.html + release/Deflect-1.3-play.zip
```

From source:

```bash
bun install
bun run dev             # http://localhost:5173
bun run typecheck       # tsc --noEmit
bun run verify          # headless smoke test, 28 assertions (needs chromium)
bun run test:shield     # shield combat: aim, parry, bash (9 assertions)
bun run build:portable  # self-contained build in dist-portable/
```

Sound starts on your first tap — browsers block audio until then.

<a id="android-build"></a>
## Android build

**v1.1** — fixes a black screen on devices: the packaged build now uses relative paths and a
classic (non-module) bundle, so it no longer depends on the preview server.

A signed APK **and the Play upload bundle** are committed in `dist-android/`:

| Artefact | For |
|---|---|
| [`Deflect-1.3.0.aab`](dist-android/Deflect-1.3.0.aab) | **Google Play upload** (new apps must be AAB, not APK) |
| [`Deflect-1.3.0.apk`](dist-android/Deflect-1.3.0.apk) | sideloading / testing on a device |

Both are `versionCode 10300`, `versionName 1.3.0`, `minSdk 24`, **`targetSdk 36`** (Play's current
minimum), with `INTERNET`, `ACCESS_NETWORK_STATE` and `AD_ID` already declared so an ad SDK can be
dropped in. The bundle is validated with `bundletool` in CI before it is published as an artefact.

**Publishing to itch.io (free, 60 seconds):** [`docs/ITCH.md`](docs/ITCH.md) — every field on
`itch.io/game/new` with the value to paste, the upload zip, embed dimensions, and the description
block. Cover art in [`store/itch-cover-630x500.png`](store/itch-cover-630x500.png).

**Is it worth pushing for money, and how to get reach for free:** [`docs/REACH.md`](docs/REACH.md) —
the honest revenue maths, the free channels (itch.io, shorts, portals) in the order I'd actually try
them, paste-ready listing copy, and the stop rule for calling it.

**Publishing to Google Play + ad monetisation:** see [`docs/PUBLISHING.md`](docs/PUBLISHING.md) for
the requirement checklist, the rewarded-ad architecture (native SDK + JS bridge, never a web
ad in the WebView), the revenue maths, and the listing copy. Store assets are in [`store/`](store).

### Play bundle (Gradle)

```bash
bun scripts/build-portable.mjs
cd android/play
./gradlew bundleRelease     # → app/build/outputs/bundle/release/app-release.aab
./gradlew assembleRelease   # → app/build/outputs/apk/release/app-release.apk
```

Needs JDK 17+ and Android SDK platform 36 + build-tools 36. Signing reads
`android/upload.keystore` + `android/keystore.properties` — **both gitignored on purpose**: an
upload key is the one secret you cannot publish and still keep control of the listing. Back the
keystore up somewhere real; if you lose it you can request a key reset in Play Console, but that
costs you a support cycle. CI signs with the real key when
`ANDROID_UPLOAD_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` /
`ANDROID_KEY_PASSWORD` are set as repo secrets, and with a throwaway key otherwise.

The Gradle module deliberately shares the sources, resources, manifest and `dist-portable/` bundle
with the script below — it generates the manifest variant AGP wants (which strips the `package=`
attribute AGP 8 rejects) instead of keeping a second copy that can drift.

### Gradle-free APK (offline path)

No Gradle, no network — just a JDK and an Android SDK:

```bash
ANDROID_HOME=/path/to/sdk bash android/build-apk.sh
```

The APK bundles [`dist-portable/`](dist-portable) — a relative-path, ES2017, non-module build
produced by `bun scripts/build-portable.mjs`. The preview server's own build uses absolute
`/p/<projectId>/` URLs, which 404 inside a WebView, so packaging must never use it.

It rasterises the launcher icon for every density, compiles the resources with `aapt2`, dexes the
single activity with `d8`, and signs the result with `apksigner`, then **asserts the versionCode it
actually wrote** against `package.json` before declaring success. The game itself runs inside a
fullscreen WebView served from an intercepted `https://` origin backed by the APK assets, so ES
modules, `localStorage` and the WebAudio context behave exactly as they do on the web.

CI does the same on every push, plus the validated bundle — see
[`.github/workflows/android.yml`](.github/workflows/android.yml).

<a id="tech"></a>
## Tech

Vanilla TypeScript + Canvas 2D. **No runtime dependencies** — the whole game is ~47 kB of JS and
~12 kB of CSS.

```
src/
  main.ts              app shell: screens, HUD, input, game loop
  style.css            UI (mobile-first)
  game/
    game.ts            simulation + renderer (entities, shield, bullets, bosses)
    levels.ts          60-level generator, biomes, wave scripting
    background.ts      parallax nebula, starfield, arena rings
    fx.ts              cached glow sprites, particles, shockwaves, screen shake
    audio.ts           procedural WebAudio sound (no asset files)
    save.ts            localStorage progression
    util.ts            math + colour helpers
vite.config.portable.ts  relative-path build for the APK / offline ZIP
scripts/build-portable.mjs, scripts/bundle-dist.mjs  packaging
android/               manifest, activity, WebView shell, icons
android/play/          Gradle module → Play .aab (shares android/'s sources)
artwork/icon.svg       launcher icon source
scripts/smoke.mjs      headless CDP smoke test (28 assertions)
```

**Rendering notes:** every sprite is generated at runtime. Glow comes from a cached radial-gradient
canvas drawn with `globalCompositeOperation = 'lighter'` — around 40× cheaper than `shadowBlur` and
it holds 60 fps on a mid-range phone. The loop is capped at 2× device pixel ratio.

## Licence

MIT — see [LICENSE](LICENSE).
