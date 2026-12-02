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
    refresh: () => scheduleRefresh()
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
  "drawToken", "updateToken"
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

async function applyToken(token, isActive) {
  const mesh = token.mesh;
  if (!mesh || mesh.destroyed || token.destroyed) return;

  // A redraw creates a new mesh; forget any state tied to the old one.
  let state = token[STATE];
  if (state && state.mesh !== mesh) state = token[STATE] = null;

  const animatedSrc = token.document.getFlag(MODULE_ID, FLAG);

  // --- Mode 1: separate animated image -------------------------------------
  if (animatedSrc) {
    if (isActive) {
      if (state?.swapped && state.src === animatedSrc && mesh.texture === state.texture) return;
      const generation = (state?.generation ?? 0) + 1;
      state = token[STATE] = { ...state, mesh, generation, pending: true };

      const texture = await loadTex(animatedSrc);
      // Bail out if things changed while the file was loading.
      if (token[STATE] !== state || state.generation !== generation || token.destroyed || mesh.destroyed) return;
      if (!texture) return;

      if (!state.swapped) state.original = mesh.texture;
      setMeshTexture(mesh, texture);
      play(videoOf(texture));
      Object.assign(state, { swapped: true, src: animatedSrc, texture, pending: false });
    } else if (state?.swapped) {
      pause(videoOf(state.texture));
      setMeshTexture(mesh, state.original ?? token.texture);
      token[STATE] = { mesh, generation: state.generation + 1 };
    } else if (state) {
      state.generation += 1; // cancel any pending load
    }
    return;
  }

  // Flag was removed while swapped: restore.
  if (state?.swapped) {
    pause(videoOf(state.texture));
    setMeshTexture(mesh, state.original ?? token.texture);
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

  const anchor = root.querySelector('[name="texture.src"]')?.closest(".form-group");
  if (anchor) anchor.after(group);
  else (root.querySelector('[data-tab="appearance"].tab') ?? root.querySelector("form") ?? root).append(group);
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
