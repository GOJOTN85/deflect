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
- **6 boss fights** (every 10th level) that only take damage from their own reflected fire
- **5 enemy types** — drifter, shooter, charger, spinner, tank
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

## Run it

**Just play it:** [`release/deflect-1.1.html`](release/deflect-1.1.html) is the whole game in a single
file — download and double-click, no server, no folder of assets.

**Or:** open `dist-portable/index.html` (relative-path build, also works offline).

Build those two artefacts with:

```bash
bun scripts/build-portable.mjs   # → dist-portable/
bun scripts/bundle-dist.mjs      # → release/deflect-1.1.html + release/Deflect-1.1-play.zip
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

A signed APK is committed at [`dist-android/Deflect-1.2.apk`](dist-android/Deflect-1.2.apk).

The build needs no Gradle — just a JDK and an Android SDK:

```bash
ANDROID_HOME=/path/to/sdk bash android/build-apk.sh
```

The APK bundles [`dist-portable/`](dist-portable) — a relative-path, ES2017, non-module build
produced by `bun scripts/build-portable.mjs`. The preview server's own build uses absolute
`/p/<projectId>/` URLs, which 404 inside a WebView, so packaging must never use it.

It rasterises the launcher icon for every density, compiles the resources with `aapt2`, dexes the
single activity with `d8`, and signs the result with `apksigner`. Package `ai.shogo.deflect`,
minSdk 24, targetSdk 34. The game itself runs inside a fullscreen WebView served from an
intercepted `https://` origin backed by the APK assets, so ES modules, `localStorage` and the
WebAudio context behave exactly as they do on the web.

CI does the same on every push — see [`.github/workflows/android.yml`](.github/workflows/android.yml).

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
android/               Gradle-free APK build
artwork/icon.svg       launcher icon source
scripts/smoke.mjs      headless CDP smoke test (28 assertions)
```

**Rendering notes:** every sprite is generated at runtime. Glow comes from a cached radial-gradient
canvas drawn with `globalCompositeOperation = 'lighter'` — around 40× cheaper than `shadowBlur` and
it holds 60 fps on a mid-range phone. The loop is capped at 2× device pixel ratio.

## Licence

MIT — see [LICENSE](LICENSE).
