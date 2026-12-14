# Turn Spotlight

A Foundry VTT module (works on The Forge): when a combatant's turn starts, its token switches from a static image to an animated, looping one. When the turn ends, it goes back to the static image.

Compatible with Foundry VTT v13 and v14. Purely client-side: nothing is written to the database when turns change.

![A token switching to its animated portrait when its turn starts](docs/images/turn-change.gif)

## Two ways to set up a token

**Option A: static image + animated image (recommended)**
1. Keep the token's normal image as is (PNG/WebP).
2. Open the token's configuration (or the actor's **Prototype Token**) → **Appearance** tab.
3. Under the image path, fill in **Animated image (on its turn)** with your looping `.webm` file.

**Option B: one video file**
Use a `.webm` / `.mp4` as the token's normal image. Turn Spotlight keeps it frozen on its first frame and plays it only during that token's turn (setting "Pause video tokens outside their turn").

**Tokenizer frames:** with "Keep the token frame (Tokenizer)" on (default), the animation is cropped to a circle and shown *inside* the static token's own frame ring, so Tokenizer tokens keep their frame. Adjust "Portrait size inside the frame" (default 0.8) and "Animation zoom" in the module settings, or per token in its Appearance tab.

Tips:
- Use **.webm** (with transparency if your token needs it). Foundry does not animate GIFs.
- Export the animated file at the **same pixel size** as the static image so the token doesn't change size.
- Option B: tokens that share the same video file (e.g. five identical goblins) share one video, so they all play together.

![The "Animated image (on its turn)" field in the token's Appearance tab](docs/images/token-config.png)

Macro alternative to the config field:
```js
game.modules.get("turn-spotlight").api.setAnimatedImage(token, "path/to/animated.webm");
```

## Settings

| Setting | Scope | Default |
|---|---|---|
| Animate tokens on their turn | per player | on |
| Pause video tokens outside their turn | world | on |
| Keep the token frame (Tokenizer) | world | on |
| Portrait size inside the frame | world | 0.8 |
| Animation zoom | world | 1 |
| Pan to active token | per player | off |

![Turn Spotlight module settings](docs/images/settings.png)

Hidden combatants are never revealed to players.

## Troubleshooting

- **The token doesn't change on its turn:** if you set the animated image on the actor's Prototype Token, tokens already on the map still pick it up (since v2.0.1). Make sure the file is a `.webm`, not a `.webp` or `.gif`.
- **Still nothing:** during that token's turn, open the console (F12) and run
  `game.modules.get("turn-spotlight").api.diagnose()`, or turn on the "Debug logging" setting.

