/**
 * Turn Spotlight — when it's a combatant's turn, its token switches from a
 * static image to an animated, looping one. When the turn ends, it goes back.
 *
 * Two ways to use it:
 *  1. Set an "Animated image (on its turn)" in the token's config (Appearance tab).
 *     The token shows its normal image, and swaps to the animated file on its turn.
 *  2. Use a video (.webm / .mp4) as the token's normal image. The module keeps it
 *     paused on its first frame and only plays it during that token's turn.
 *
 * Everything is client-side: no documents are written when turns change.
 */

const MODULE_ID = "turn-spotlight";
const FLAG = "animatedSrc";
const STATE = Symbol("turnSpotlight");

/* -------------------------------------------------------------------------- */
/*  Settings                                                                  */
/* -------------------------------------------------------------------------- */

Hooks.once("init", () => {
  const L = (k) => `TURNSPOTLIGHT.Settings.${k}`;

  game.settings.register(MODULE_ID, "enabled", {
    name: L("Enabled.Name"), hint: L("Enabled.Hint"),
    scope: "client", config: true, type: Boolean, default: true, onChange: scheduleRefresh
  });

  game.settings.register(MODULE_ID, "pauseVideoTokens", {
    name: L("PauseVideo.Name"), hint: L("PauseVideo.Hint"),
    scope: "world", config: true, type: Boolean, default: true, onChange: scheduleRefresh
  });

  const onFrameChange = () => { restoreAll(); scheduleRefresh(); };

  game.settings.register(MODULE_ID, "keepFrame", {
    name: L("KeepFrame.Name"), hint: L("KeepFrame.Hint"),
    scope: "world", config: true, type: Boolean, default: true, onChange: onFrameChange
  });

  game.settings.register(MODULE_ID, "frameInner", {
    name: L("FrameInner.Name"), hint: L("FrameInner.Hint"),
    scope: "world", config: true, type: Number, default: 0.8,
    range: { min: 0.5, max: 1, step: 0.01 }, onChange: onFrameChange
  });

  game.settings.register(MODULE_ID, "videoZoom", {
    name: L("VideoZoom.Name"), hint: L("VideoZoom.Hint"),
    scope: "world", config: true, type: Number, default: 1,
    range: { min: 1, max: 2, step: 0.05 }, onChange: onFrameChange
  });

  game.settings.register(MODULE_ID, "debug", {
    name: L("Debug.Name"), hint: L("Debug.Hint"),
    scope: "client", config: true, type: Boolean, default: false
  });

  game.settings.register(MODULE_ID, "panToToken", {
    name: L("PanToToken.Name"), hint: L("PanToToken.Hint"),
    scope: "client", config: true, type: Boolean, default: false
  });

  // Small API for macros: game.modules.get("turn-spotlight").api.setAnimatedImage(token, "path/to/file.webm")
  game.modules.get(MODULE_ID).api = {
    setAnimatedImage: (tokenOrDoc, src) => {
      const doc = tokenOrDoc?.document ?? tokenOrDoc;
      return src ? doc.setFlag(MODULE_ID, FLAG, src) : doc.unsetFlag(MODULE_ID, FLAG);
    },
    refresh: () => scheduleRefresh(),
    /** Run in the console (F12) during combat to see why a token isn't animating. */
    diagnose: () => {
      const ids = currentTurnTokenIds();
      const report = {
        moduleVersion: game.modules.get(MODULE_ID)?.version,
        enabledForMe: setting("enabled"),
        activeCombats: game.combats.filter((c) => c.started).map((c) => ({
          scene: c.scene?.name ?? "(none)", combatant: c.combatant?.name, tokenId: c.combatant?.tokenId
        })),
        currentScene: canvas.scene?.name,
        animatedThisTurn: [...ids],
        tokens: canvas.tokens.placeables.map((t) => ({
          name: t.name, id: t.id,
          tokenFlag: t.document.getFlag(MODULE_ID, FLAG) ?? null,
          prototypeFlag: foundry.utils.getProperty(t.actor?.prototypeToken ?? {}, `flags.${MODULE_ID}.${FLAG}`) ?? null,
          image: t.document.texture?.src,
          imageIsVideo: !!videoOf(t.mesh?.texture),
          swapped: !!t[STATE]?.swapped
        }))
      };
      console.log(`${MODULE_ID} | diagnose`, report);
      return report;
    }
  };
});

const setting = (key) => game.settings.get(MODULE_ID, key);

/* -------------------------------------------------------------------------- */
/*  Hooks                                                                     */
/* -------------------------------------------------------------------------- */

Hooks.on("canvasReady", scheduleRefresh);

for (const hook of [
  "combatStart", "createCombat", "deleteCombat",
  "createCombatant", "updateCombatant", "deleteCombatant",
  "drawToken", "updateToken", "updateActor"
]) Hooks.on(hook, scheduleRefresh);

Hooks.on("updateCombat", (combat, changes) => {
  scheduleRefresh();
  const turnChanged = ("turn" in changes) || ("round" in changes);
  if (turnChanged && setting("panToToken")) panTo(combat);
});

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 30);
}

/* -------------------------------------------------------------------------- */
/*  Whose turn is it?                                                         */
/* -------------------------------------------------------------------------- */

function currentTurnTokenIds() {
  const ids = new Set();
  if (!canvas?.ready || !setting("enabled")) return ids;

  for (const combat of game.combats) {
    if (!combat.started) continue;
    if (combat.scene && combat.scene.id !== canvas.scene?.id) continue;
    const combatant = combat.combatant;
    if (!combatant) continue;
    if (combatant.hidden && !game.user.isGM) continue;
    const id = combatant.token?.id ?? combatant.tokenId;
    if (id) ids.add(id);
  }
  return ids;
}

function refresh() {
  if (!canvas?.ready) return;
  const activeIds = currentTurnTokenIds();
  for (const token of canvas.tokens.placeables) {
    applyToken(token, activeIds.has(token.id)).catch((err) =>
      console.warn(`${MODULE_ID} | Could not update token ${token.name}`, err));
  }
}

/* -------------------------------------------------------------------------- */
/*  Swapping / playing                                                        */
/* -------------------------------------------------------------------------- */

const loadTex = (src) => (foundry.canvas?.loadTexture ?? globalThis.loadTexture)(src);

function debug(...args) {
  if (game.settings.get(MODULE_ID, "debug")) console.log(`${MODULE_ID} |`, ...args);
}

/**
 * The animated image set on this token, or — if the token itself has none —
 * the one set on its actor's Prototype Token (tokens already on the map don't
 * pick up later prototype changes).
 */
function animatedSrcFor(token) {
  return token.document.getFlag(MODULE_ID, FLAG)
    || foundry.utils.getProperty(token.actor?.prototypeToken ?? {}, `flags.${MODULE_ID}.${FLAG}`)
    || null;
}

function videoOf(texture) {
  const source = texture?.baseTexture?.resource?.source ?? texture?.source?.resource;
  return source instanceof HTMLVideoElement ? source : null;
}

function play(video) {
  if (!video) return;
  video.loop = true;
  video.muted = true;
  if (video.paused) video.play().catch(() => {});
}

function pause(video) {
  if (!video) return;
  video.pause();
  video.currentTime = 0;
}

/** Replace the mesh texture but keep the token's on-screen size. */
function setMeshTexture(mesh, texture) {
  const w = mesh.width, h = mesh.height;
  mesh.texture = texture;
  mesh.width = w;
  mesh.height = h;
}

/** Put the static image back and free the composite, if any. */
function restore(token, state) {
  pause(videoOf(state.anim ?? state.texture));
  const mesh = state.mesh;
  if (mesh && !mesh.destroyed) setMeshTexture(mesh, state.original ?? token.texture);
  destroyComposite(state.composite);
  state.composite = null;
  state.swapped = false;
}

/** Restore every swapped token (used when frame settings change). */
function restoreAll() {
  for (const token of canvas?.tokens?.placeables ?? []) {
    const state = token[STATE];
    if (state?.swapped) { restore(token, state); token[STATE] = null; }
  }
}

/* -------------------------------------------------------------------------- */
/*  Frame compositing (Tokenizer)                                             */
/*  The animation is cropped to a circle and the static token's own frame     */
/*  ring is drawn on top, all rendered into a texture the same size as the    */
/*  static image — so size, lighting and occlusion behave like the original.  */
/* -------------------------------------------------------------------------- */

const composites = new Set();
let compositeTicker = null;

function usesFrame(staticTexture) {
  return setting("keepFrame") && staticTexture && !videoOf(staticTexture);
}

function tokenOption(token, key, fallback) {
  const own = token.document.getFlag(MODULE_ID, key);
  const proto = foundry.utils.getProperty(token.actor?.prototypeToken ?? {}, `flags.${MODULE_ID}.${key}`);
  const v = Number(own ?? proto);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function fillCircle(g, x, y, r) {
  if (typeof g.beginFill === "function") { g.beginFill(0xffffff); g.drawCircle(x, y, r); g.endFill(); }
  else g.circle(x, y, r).fill(0xffffff);
}

function fillRectWithHole(g, w, h, x, y, r) {
  if (typeof g.beginHole === "function") {
    g.beginFill(0xffffff); g.drawRect(0, 0, w, h);
    g.beginHole(); g.drawCircle(x, y, r); g.endHole();
    g.endFill();
  } else g.rect(0, 0, w, h).fill(0xffffff).circle(x, y, r).cut();
}

function buildComposite(state, anim, token) {
  const base = state.original;
  const W = Math.max(1, Math.round(base.width));
  const H = Math.max(1, Math.round(base.height));
  const cx = W / 2, cy = H / 2;
  const inner = tokenOption(token, "frameInner", setting("frameInner")) * Math.min(W, H) / 2;

  const comp = new PIXI.Container();

  const portrait = new PIXI.Sprite(anim);
  portrait.anchor.set(0.5);
  portrait.position.set(cx, cy);
  const portraitMask = new PIXI.Graphics();
  fillCircle(portraitMask, cx, cy, inner);
  portrait.mask = portraitMask;

  const frame = new PIXI.Sprite(base);
  const frameMask = new PIXI.Graphics();
  fillRectWithHole(frameMask, W, H, cx, cy, inner);
  frame.mask = frameMask;

  comp.addChild(portrait, portraitMask, frame, frameMask);

  const rt = PIXI.RenderTexture.create({ width: W, height: H });
  const c = { comp, portrait, rt, inner, zoom: tokenOption(token, "videoZoom", setting("videoZoom")) };
  composites.add(c);
  renderComposite(c);
  startCompositeTicker();
  state.composite = c;
  debug(`Framed "${token.name}": ${W}x${H}, portrait radius ${inner.toFixed(0)}px`);
  return rt;
}

function renderComposite(c) {
  const tex = c.portrait.texture;
  const side = Math.min(tex.width, tex.height) || 1;
  c.portrait.scale.set((2 * c.inner / side) * c.zoom); // "cover" the circle
  const renderer = canvas.app.renderer;
  try { renderer.render(c.comp, { renderTexture: c.rt, clear: true }); }
  catch { renderer.render({ container: c.comp, target: c.rt, clear: true }); }
}

function destroyComposite(c) {
  if (!c) return;
  composites.delete(c);
  c.comp.destroy({ children: true });
  c.rt.destroy(true);
  if (!composites.size && compositeTicker) {
    canvas.app?.ticker?.remove(compositeTicker);
    compositeTicker = null;
  }
}

function startCompositeTicker() {
  if (compositeTicker || !canvas?.app?.ticker) return;
  compositeTicker = () => { for (const c of composites) renderComposite(c); };
  canvas.app.ticker.add(compositeTicker);
}

Hooks.on("canvasTearDown", () => {
  for (const c of [...composites]) destroyComposite(c);
});

async function applyToken(token, isActive) {
  const mesh = token.mesh;
  if (!mesh || mesh.destroyed || token.destroyed) return;

  // A redraw creates a new mesh; forget any state tied to the old one.
  let state = token[STATE];
  if (state && state.mesh !== mesh) state = token[STATE] = null;

  const animatedSrc = animatedSrcFor(token);
  if (isActive) debug(`Turn of "${token.name}" — animated image:`, animatedSrc || "(none)",
    "| current texture is video:", !!videoOf(mesh.texture));

  // --- Mode 1: separate animated image -------------------------------------
  if (animatedSrc) {
    if (isActive) {
      if (state?.swapped && state.src === animatedSrc && mesh.texture === state.texture) return;
      const generation = (state?.generation ?? 0) + 1;
      state = token[STATE] = { ...state, mesh, generation, pending: true };

      const texture = await loadTex(animatedSrc);
      // Bail out if things changed while the file was loading.
      if (token[STATE] !== state || state.generation !== generation || token.destroyed || mesh.destroyed) return;
      if (!texture) {
        console.warn(`${MODULE_ID} | Could not load animated image for "${token.name}":`, animatedSrc);
        return;
      }
      debug(`Swapped "${token.name}" to`, animatedSrc, "| is video:", !!videoOf(texture));

      if (state.swapped) restore(token, state);
      state.original = mesh.texture;
      // Tokenizer-style tokens: put the animation inside the token's own frame.
      const display = usesFrame(state.original) ? buildComposite(state, texture, token) : texture;
      setMeshTexture(mesh, display);
      play(videoOf(texture));
      Object.assign(state, { swapped: true, src: animatedSrc, texture: display, anim: texture, pending: false });
    } else if (state?.swapped) {
      restore(token, state);
      token[STATE] = { mesh, generation: state.generation + 1 };
    } else if (state) {
      state.generation += 1; // cancel any pending load
    }
    return;
  }

  // Flag was removed while swapped: restore.
  if (state?.swapped) {
    restore(token, state);
    token[STATE] = null;
  }

  // --- Mode 2: the token's own image is a video ----------------------------
  const video = videoOf(mesh.texture);
  if (!video) return;
  if (!setting("pauseVideoTokens") || isActive) play(video);
  else pause(video);
}

/* -------------------------------------------------------------------------- */
/*  Token config: "Animated image (on its turn)" field                        */
/* -------------------------------------------------------------------------- */

function injectConfigField(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  const name = `flags.${MODULE_ID}.${FLAG}`;
  if (root.querySelector(`[name="${name}"]`)) return;

  const doc = app.token ?? app.document ?? app.object;
  const value = foundry.utils.getProperty(doc ?? {}, name) ?? "";
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

  const group = document.createElement("div");
  group.className = "form-group";
  group.innerHTML = `
    <label>${game.i18n.localize("TURNSPOTLIGHT.Config.Label")}</label>
    <div class="form-fields">
      <file-picker name="${name}" type="imagevideo" value="${esc(value)}"></file-picker>
    </div>
    <p class="hint">${game.i18n.localize("TURNSPOTLIGHT.Config.Hint")}</p>`;

  // Optional per-token frame tweaks (blank = use the world setting).
  const num = (key, min, max, step, placeholder) => {
    const v = foundry.utils.getProperty(doc ?? {}, `flags.${MODULE_ID}.${key}`);
    return `<input type="number" name="flags.${MODULE_ID}.${key}" min="${min}" max="${max}" step="${step}"
      placeholder="${placeholder}" value="${v ?? ""}">`;
  };
  const frameGroup = document.createElement("div");
  frameGroup.className = "form-group";
  frameGroup.innerHTML = `
    <label>${game.i18n.localize("TURNSPOTLIGHT.Config.FrameLabel")}</label>
    <div class="form-fields">
      <label>${game.i18n.localize("TURNSPOTLIGHT.Config.Inner")}</label>
      ${num("frameInner", 0.5, 1, 0.01, setting("frameInner"))}
      <label>${game.i18n.localize("TURNSPOTLIGHT.Config.Zoom")}</label>
      ${num("videoZoom", 1, 2, 0.05, setting("videoZoom"))}
    </div>
    <p class="hint">${game.i18n.localize("TURNSPOTLIGHT.Config.FrameHint")}</p>`;

  const anchor = root.querySelector('[name="texture.src"]')?.closest(".form-group");
  if (anchor) anchor.after(group, frameGroup);
  else (root.querySelector('[data-tab="appearance"].tab') ?? root.querySelector("form") ?? root).append(group, frameGroup);
}

Hooks.on("renderTokenConfig", injectConfigField);
Hooks.on("renderPrototypeTokenConfig", injectConfigField);

/* -------------------------------------------------------------------------- */
/*  Optional: pan the camera to whoever's turn it is                          */
/* -------------------------------------------------------------------------- */

function panTo(combat) {
  if (combat.scene && combat.scene.id !== canvas.scene?.id) return;
  const c = combat.combatant;
  if (!c || (c.hidden && !game.user.isGM)) return;
  const token = c.token?.object;
  if (!token || !token.visible) return;
  canvas.animatePan({ x: token.center.x, y: token.center.y, duration: 400 });
}

/* Rebuild a token's animation when its Turn Spotlight options change. */
Hooks.on("updateToken", (doc, changes) => {
  if (!foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) return;
  const token = doc.object;
  if (token?.[STATE]?.swapped) { restore(token, token[STATE]); token[STATE] = null; }
});
Hooks.on("updateActor", (actor, changes) => {
  if (foundry.utils.hasProperty(changes, `prototypeToken.flags.${MODULE_ID}`)) restoreAll();
});
