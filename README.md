<p align="center">
  <img src="branding/icon_512.png" width="128" alt="Time Line icon">
</p>

<h1 align="center">Time Line</h1>

<p align="center">
  <b>A minimalist puzzle game: paint every line with light.</b><br>
  Swipe your light across the board and fill every line with its glow — but glass breaks after one stroke,<br>
  arrows point one way, portals bend the board, ice won't let you stop, embers ignite and shadows move when you move.
</p>

<p align="center">
  <img src="docs/screenshots/title.png" width="200" alt="Title screen">
  <img src="docs/screenshots/worlds.png" width="200" alt="World select">
  <img src="docs/screenshots/levels.png" width="200" alt="Level select">
  <img src="docs/screenshots/complete.png" width="200" alt="Level complete">
</p>
<p align="center">
  <img src="docs/screenshots/dawn.png" width="200" alt="Dawn – glass lines">
  <img src="docs/screenshots/prism.png" width="200" alt="Prism – double and one-way lines">
  <img src="docs/screenshots/warp.png" width="200" alt="Warp – portals and switches">
  <img src="docs/screenshots/shadow.png" width="200" alt="Shadow – patrolling shadows">
</p>
<p align="center">
  <img src="docs/screenshots/frost.png" width="200" alt="Frost – ice points">
  <img src="docs/screenshots/ember.png" width="200" alt="Ember – igniting points">
  <img src="docs/screenshots/shop.png" width="200" alt="Shop">
  <img src="docs/screenshots/themed.png" width="200" alt="A level with a shop theme, colour and light">
</p>

---

## About

Time Line is inspired by quiet, thoughtful puzzlers like *Linelight*, *Hook* and *The Chronos Principle*.
It is fully turn-based: nothing on the board changes unless **you** move. Every line your light crosses lights up,
and the level is cleared the moment the whole board glows. Each world adds new kinds of lines that turn a simple
"draw everything" task into a real route-planning puzzle.

## How to play

| | |
|---|---|
| ◆ **Your light** | Swipe or tap to send it. It **flows** along the line until it reaches a junction or something special. Each line crossed is one tick. |
| ━ **Lines** | Crossing a line paints it. Paint every line to clear the board. |
| ┅ **Glass** | Can be crossed only once — find a single stroke through them. |
| ═ **Double lines** | Need two passes to be fully painted. |
| ›› **One-way lines** | Can only be crossed in the direction of the arrows. |
| ◎ **Portals** | Step into one and you come out of its twin. |
| ✳ **Ice** | Your light can't stop on ice — it slides straight on through. |
| ● **Embers** | Entering one ignites every line it touches (painted at once), then it burns out for good. |
| ◇ **Switches** | Flip every gate of their colour — open gates close, closed ones open. |
| ● **Shadows** | Walk a fixed route, one step per tick. Their next step is marked. Paint their lines while they are away. |
| ○ **Rings** | In shadow levels, let you wait a tick. |

Every level has three ◆: **paint every line**, do it **within par time**, and do it **without rewinding or using a hint**.
**Rewind** undoes a move (unlimited), **Hint** shows the next move of the fastest solution, **Restart** starts over.

## Shop

Every new ◆ earns **10 ✦ crystals** and every first clear earns **5 ✦**. Spend them in the shop on looks:

| Category | Items |
|---|---|
| **Light** | Diamond, Orb, Halo, Star, Prism, Crystal |
| **Colour** | Cyan, Gold, Rose, Lime, Violet, Moonlight, Rainbow — the painted lines take the colour too |
| **Trail** | Soft, Sparks, Ribbon, Stardust |
| **Theme** | Night, Deep Sea, Dusk, Forest, Mono |

Each card shows a live preview. Tap once to see the price, again to buy; owned items are equipped with a tap.
Crystals are worked out from your ◆, so progress from before the shop counts too.

## Worlds

| # | World | New idea | Levels |
|---|-------|----------|--------|
| 01 | **Dawn** | Painting, flowing light and glass lines | 10 |
| 02 | **Prism** | Double lines and one-way arrows | 10 |
| 03 | **Warp** | Portals and colour switches | 10 |
| 04 | **Shadow** | Patrolling shadows | 10 |
| 05 | **Frost** | Ice points that keep your light sliding | 10 |
| 06 | **Ember** | Embers that paint every line they touch — once | 10 |
| 07 | **Eclipse** | Shadows, portals and ice together | 10 |
| 08 | **Infinity** | Everything at once | 10 |

All 80 levels are checked by a shortest-time solver (`tool/verify_levels.js`): every level can be fully painted,
its par is the true fastest time, and the optimal line replays through the real game rules. CI runs this on every push.
Levels were generated and then scored by simulated random players — the ones picked are those that random play
usually fails, where the special pieces really change the best route, and where the light flows a lot.
Difficulty rises inside every world, from a gentle first level to a tough tenth.

## Features

- 80 puzzles across 8 worlds (about 13–14 lines each), each with three goals: paint everything, par time, no rewind
- A shop with 23 cosmetic items: light shapes, colours, trails and themes
- Flowing movement: one swipe can carry your light along a whole line
- Satisfying feedback: lines fill with light as you pass, notes climb as the board fills, the whole board pulses when it is lit
- Dark neon look: light trails, shattering glass sounds, portal warps and a clock that ticks with every move
- Unlimited rewind and an optimal-move hint system powered by the same solver
- Tap, swipe or keyboard controls (arrows / WASD, Z to rewind, H for a hint); fast inputs are buffered
- Generated sound effects (Web Audio — no audio files, no licensing issues)
- Haptic feedback, progress saved on device, Android back button support
- Wrong-turn warning: the game tells you right away when a move makes the board impossible to finish, so you know to rewind
- **Test mode** switch in Settings: every level open and 5000 ✦ to try the shop (off by default)

## Tech

The game is a hybrid: a dependency-free **HTML5 Canvas** engine running inside a **Flutter** shell.

```
assets/game/
  engine.js     rules + shortest-time solver (pure, deterministic, shared by game, hints and tests)
  levels.js     the 80 levels
  game.js       rendering, animation, input, menus, sound
  index.html    / style.css
lib/main.dart   Flutter shell: WebView, save bridge (shared_preferences), haptics, back button
tool/
  verify_levels.js   checks every level (runs in CI)
  gen_levels.js      level generator + puzzle scoring used during design
  build_levels.js    builds levels.js from the handmade first level + picked candidates
  setup_android.sh   creates the Android project, sets the app name and icon
```

The JavaScript talks to Flutter through a `TimeLineHost` channel (`save`, `haptic`, `exit` messages);
Flutter injects saved progress back with `TL.loadSave(...)` once the page has loaded.

## Build

Requirements: Flutter (stable), Java 17, Node.js (only for the level check).

```bash
git clone https://github.com/muba14/time-line.git
cd time-line
bash tool/setup_android.sh      # creates android/ with the Time Line name + icon
flutter pub get
flutter run                     # or: flutter build apk --release
```

To try the game in a browser without Flutter, open `assets/game/index.html` directly.

GitHub Actions (`.github/workflows/build.yml`) verifies the levels, analyzes, tests and builds a release APK.
Download it from the run's **Artifacts** section (`time-line-apk`).

## Türkçe

**Time Line**, ışıkla çizgi boyama üzerine minimal bir bulmaca oyunu. Işığını kaydırarak gönderiyorsun; bir kavşağa
varana kadar çizgi boyunca akıyor ve geçtiği her çizgiyi boyuyor. Tahtadaki bütün çizgiler parladığında bölüm bitiyor.
Cam çizgiler tek geçişte kırılıyor, çift çizgiler iki geçiş istiyor, oklu çizgiler tek yönlü, portallar ışınlıyor,
anahtarlar kapıları çeviriyor, buzda ışık duramıyor, korlar dokunduğu bütün çizgileri bir anda boyuyor, gölgeler ise
sen hareket ettikçe yürüyor. Her bölümde üç ◆ var: hepsini boya, par sürede bitir, geri sarmadan bitir.
8 dünya, 80 bölüm (her biri ortalama 13–14 çizgi); hepsi çözücüyle doğrulanmış. Kazandığın ✦ kristallerle
mağazadan ışık şekli, renk, iz ve tema alabilirsin. APK'yı GitHub Actions'taki son
çalıştırmanın **Artifacts** bölümünden indirebilirsin.

## License

MIT © 2026 muba14
