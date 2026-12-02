# Turn Spotlight

A Foundry VTT module (works on The Forge): when a combatant's turn starts, its token switches from a static image to an animated, looping one. When the turn ends, it goes back to the static image.

Compatible with Foundry VTT v13 and v14. Purely client-side: nothing is written to the database when turns change.

## Two ways to set up a token

**Option A: static image + animated image (recommended)**
1. Keep the token's normal image as is (PNG/WebP).
2. Open the token's configuration (or the actor's **Prototype Token**) → **Appearance** tab.
3. Under the image path, fill in **Animated image (on its turn)** with your looping `.webm` file.

**Option B: one video file**
Use a `.webm` / `.mp4` as the token's normal image. Turn Spotlight keeps it frozen on its first frame and plays it only during that token's turn (setting "Pause video tokens outside their turn").

Tips:
- Use **.webm** (with transparency if your token needs it). Foundry does not animate GIFs.
- Export the animated file at the **same pixel size** as the static image so the token doesn't change size.
- Option B: tokens that share the same video file (e.g. five identical goblins) share one video, so they all play together.

Macro alternative to the config field:
```js
game.modules.get("turn-spotlight").api.setAnimatedImage(token, "path/to/animated.webm");
```

## Settings

| Setting | Scope | Default |
|---|---|---|
| Animate tokens on their turn | per player | on |
| Pause video tokens outside their turn | world | on |
| Pan to active token | per player | off |

Hidden combatants are never revealed to players.

## Installing on The Forge

Forge installs custom modules from a **manifest URL**, so the module needs to be hosted somewhere public. GitHub releases are the easiest option:

1. Create a public GitHub repo named `turn-spotlight` and push these files.
2. Replace `YOUR-GITHUB-USER` in `module.json` with your GitHub username (the included workflow also stamps the URLs automatically).
3. Create a GitHub release with a tag like `v2.0.0`. The workflow in `.github/workflows/release.yml` attaches `module.json` and `module.zip` to it.
4. On The Forge, open your game's setup → **Add-on Modules → Install Module**, paste
   `https://github.com/YOUR-GITHUB-USER/turn-spotlight/releases/latest/download/module.json`
   into **Manifest URL**, and install.
5. Launch the world and enable **Turn Spotlight** in **Manage Modules**.

To ship an update, publish a new release (`v2.0.1`, …) and Foundry/Forge will detect it.

## Note on core turn markers

Foundry v13+ also has a built-in combat turn marker (Combat Tracker settings). Turn Spotlight works alongside it; turn the core marker off if you only want the animated image.
