(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const effects = [
    { id: "starfall", short: "Starfall", title: "Starfall", loop: false, sample: 0.53, palette: "astral", seed: 904 },
    { id: "impact", short: "Impact", title: "Impact burst", loop: false, sample: 0.26, palette: "solar", seed: 128 },
    { id: "slash", short: "Slash", title: "Arc slash", loop: false, sample: 0.42, palette: "glacier", seed: 513 },
    { id: "embers", short: "Embers", title: "Rising embers", loop: true, sample: 0.35, palette: "foxfire", seed: 741 },
    { id: "portal", short: "Portal", title: "Rift portal", loop: true, sample: 0.25, palette: "orchid", seed: 314 }
  ];
  const palettes = [
    { id: "astral", title: "Astral", colors: ["#3d2869", "#9564e7", "#6de5e1", "#fff2c4"] },
    { id: "solar", title: "Solar", colors: ["#ae3546", "#ff633e", "#ffb64a", "#fff4bf"] },
    { id: "glacier", title: "Glacier", colors: ["#2648a8", "#327edf", "#52d5f5", "#deffff"] },
    { id: "orchid", title: "Orchid", colors: ["#592b92", "#a44ddd", "#ee89fa", "#fff0ff"] },
    { id: "foxfire", title: "Foxfire", colors: ["#173a48", "#16867f", "#77dfae", "#fff0c5"] },
    { id: "acid", title: "Acid", colors: ["#28704c", "#54ac46", "#b2e750", "#f1ffc5"] }
  ];
  const rates = [6, 8, 12, 16, 24, 30];
  const library = new Map(effects.map((effect) => [effect.id, {
    effect: effect.id, seed: effect.seed, palette: palettes.find((p) => p.id === effect.palette).colors,
    size: 64, frames: effect.id === "starfall" ? 20 : 16, fps: effect.id === "starfall" ? 16 : 12, intensity: 1, finish: "luminous"
  }]));
  const { fps: initialRate, ...state } = library.get("starfall");
  let fps = initialRate;
  let frame = Math.round((state.frames - 1) * effects[0].sample);
  let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let lastTick = 0;
  let introUntil = 0;
  let cachedFrames = [];
  let renderRequest = 0;
  let noticeTimer = 0;
  const preview = $("preview");
  const stage = $("stage");
  let zoomMode = "Scene scale";
  const filmstrip = $("filmstrip");
  const dialog = $("recipe-dialog");
  const menu = $("pack-menu");
  if (window.DotflareStage) stage.style.setProperty("--fallback-scene", 'url("' + window.DotflareStage.backgroundURL() + '")');
  const selectedEffect = () => effects.find((effect) => effect.id === state.effect);
  const paletteKey = (colors) => colors.join("").toLowerCase();
  const selectedPalette = () => palettes.find((item) => paletteKey(item.colors) === paletteKey(state.palette));
  const twoDigits = (number) => String(number).padStart(2, "0");

  function notify(message) {
    clearTimeout(noticeTimer);
    $("notice").textContent = message;
    noticeTimer = setTimeout(() => { $("notice").textContent = ""; }, 3600);
  }

  function makeButton(className, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", label);
    return button;
  }

  function makeCanvas(size) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas.setAttribute("aria-hidden", "true");
    return canvas;
  }

  function rememberEffect() {
    library.set(state.effect, { ...state, fps });
  }

  function paint(canvas, config, index) {
    const { size } = config;
    canvas.width = canvas.height = size;
    const pixels = window.Dotflare.renderFrame(config, index);
    canvas.getContext("2d").putImageData(new ImageData(pixels, size, size), 0, 0);
  }

  function setupEffects() {
    for (const effect of effects) {
      const button = makeButton("effect-card", effect.title);
      button.dataset.effect = effect.id;
      const text = document.createElement("span");
      const title = document.createElement("span");
      const mode = document.createElement("span");
      title.className = "card-title";
      mode.className = "card-mode";
      title.textContent = effect.short;
      mode.textContent = effect.loop ? "Loop" : "One-shot";
      text.append(title, mode);
      button.append(makeCanvas(state.size), text);
      button.addEventListener("click", () => {
        rememberEffect();
        const { fps: rate, ...config } = library.get(effect.id);
        Object.assign(state, config);
        fps = rate;
        frame = Math.round((state.frames - 1) * effect.sample);
        scheduleRender();
      });
      $("effect-list").append(button);
    }
  }

  function drawPalettes() {
    const active = selectedPalette();
    $("palette-name").textContent = active?.title || "Custom";
    const colorStrip = $("active-palette");
    state.palette.forEach((color, index) => {
      let swatch = colorStrip.children[index];
      if (!swatch) {
        swatch = document.createElement("input");
        swatch.type = "color";
        swatch.addEventListener("input", () => {
          state.palette = state.palette.map((anchor, i) => i === index ? swatch.value : anchor);
          scheduleRender();
        });
        colorStrip.append(swatch);
      }
      if (swatch.value !== color.toLowerCase()) swatch.value = color;
      swatch.title = "Edit color " + (index + 1) + " · " + color.toUpperCase();
      swatch.setAttribute("aria-label", swatch.title);
    });
    const options = active ? palettes : [...palettes, { id: "custom", title: "Custom", colors: state.palette }];
    const existing = $("palette-list").children;
    if (existing.length === options.length) {
      options.forEach((option, i) => {
        existing[i].setAttribute("aria-pressed", String(paletteKey(option.colors) === paletteKey(state.palette)));
        Array.from(existing[i].lastElementChild.children).forEach((swatch, j) => { swatch.style.backgroundColor = option.colors[j]; });
      });
      return;
    }
    $("palette-list").replaceChildren();
    for (const option of options) {
      const button = makeButton("palette-option", option.title + " palette");
      button.setAttribute("aria-pressed", String(paletteKey(option.colors) === paletteKey(state.palette)));
      const name = document.createElement("span");
      name.textContent = option.title;
      const colors = document.createElement("span");
      colors.className = "palette-colors";
      colors.setAttribute("aria-hidden", "true");
      for (const color of option.colors) {
        const swatch = document.createElement("span");
        swatch.style.backgroundColor = color;
        colors.append(swatch);
      }
      button.append(name, colors);
      button.addEventListener("click", () => {
        if (option.id !== "custom") state.palette = option.colors;
        scheduleRender();
      });
      $("palette-list").append(button);
    }
  }

  function resizePreview(advance = false) {
    const room = Math.min(stage.clientWidth - 34, stage.clientHeight - 64);
    const fit = Math.max(1, Math.floor(room / state.size));
    const scene = Math.min(fit, Math.max(2, Math.round(fit * 0.62)));
    const modes = [{ name: "Scene scale", scale: scene }];
    if (fit > scene) modes.push({ name: "Detail", scale: fit });
    if (scene > 1) modes.push({ name: "Native size", scale: 1 });
    const current = Math.max(0, modes.findIndex((mode) => mode.name === zoomMode));
    const index = advance ? (current + 1) % modes.length : current;
    const { name, scale } = modes[index];
    zoomMode = name;
    preview.style.width = preview.style.height = (state.size * scale) + "px";
    // Match the contact point of grounded effects to the terrace in the backdrop.
    const contact = { starfall: 0.65, embers: 0.9, portal: 0.97 }[state.effect];
    let offset = 0;
    if (name === "Scene scale" && contact !== undefined) {
      const height = stage.clientHeight;
      const sceneHeight = Math.max(height, stage.clientWidth * 360 / 640);
      const floor = (height - sceneHeight) * 0.58 + sceneHeight * 0.77;
      offset = Math.round(floor - height / 2 - (contact - 0.5) * state.size * scale);
    }
    stage.style.setProperty("--scene-offset", offset + "px");
    const button = $("zoom-label");
    const next = modes[(index + 1) % modes.length];
    button.textContent = name + " · " + scale + "×";
    button.disabled = modes.length === 1;
    button.title = button.disabled ? "Preview at native resolution" : "Change zoom to " + next.name.toLowerCase() + " (" + next.scale + "×)";
    button.setAttribute("aria-label", button.textContent + ". " + button.title);
  }

  function showFrame(index) {
    if (!cachedFrames.length) return;
    const previous = filmstrip.children[frame];
    if (previous) previous.setAttribute("aria-pressed", "false");
    frame = (index + cachedFrames.length) % cachedFrames.length;
    const ctx = preview.getContext("2d");
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.drawImage(cachedFrames[frame], 0, 0);
    filmstrip.children[frame].setAttribute("aria-pressed", "true");
    $("scrubber").value = String(frame + 1);
    $("scrubber").setAttribute("aria-valuetext", "Frame " + (frame + 1) + " of " + state.frames);
    $("current-frame").textContent = twoDigits(frame + 1) + " / " + twoDigits(state.frames);
  }

  function syncPlayback() {
    introUntil = 0;
    $("play").classList.toggle("playing", playing);
    $("play").setAttribute("aria-label", playing ? "Pause animation" : "Play animation");
    lastTick = 0;
  }

  function scrub(index) {
    flushRender();
    playing = false;
    syncPlayback();
    showFrame(index);
  }

  function render() {
    renderRequest = 0;
    rememberEffect();
    const effect = selectedEffect();
    $("effect-heading").textContent = effect.title;
    $("effect-mode").textContent = effect.loop ? "Loop" : "One-shot";
    $("hero-spec").textContent = state.frames + " frames";
    document.querySelectorAll("[data-finish]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.finish === state.finish)));
    preview.setAttribute("aria-label", effect.title + " pixel effect preview");
    preview.width = preview.height = state.size;
    frame = Math.min(frame, state.frames - 1);
    $("seed").value = String(state.seed);
    $("frames").value = String(state.frames);
    $("size").value = String(state.size);
    $("fps").value = String(fps);
    $("intensity").value = String(state.intensity);
    $("intensity-label").textContent = state.intensity.toFixed(2) + "×";
    $("sheet-size").textContent = (state.frames * state.size) + " × " + state.size + " px";
    $("scrubber").max = String(state.frames);
    drawPalettes();
    for (const [i, button] of Array.from($("effect-list").children).entries()) {
      const item = effects[i];
      button.setAttribute("aria-pressed", String(item.id === state.effect));
      const config = library.get(item.id);
      button.style.setProperty("--card-color", config.palette[1]);
      const key = JSON.stringify(config);
      if (button.dataset.previewKey !== key) {
        paint(button.firstElementChild, config, Math.round((config.frames - 1) * item.sample));
        button.dataset.previewKey = key;
      }
    }
    const focusIndex = Array.from(filmstrip.children).indexOf(document.activeElement);
    const chips = document.createDocumentFragment();
    cachedFrames = Array.from({ length: state.frames }, (_, i) => {
      const canvas = makeCanvas(state.size);
      paint(canvas, state, i);
      const button = makeButton("frame-chip", "Show frame " + (i + 1));
      button.setAttribute("aria-pressed", "false");
      button.append(canvas, document.createTextNode(twoDigits(i + 1)));
      button.addEventListener("click", () => scrub(i));
      chips.append(button);
      return canvas;
    });
    filmstrip.replaceChildren(chips);
    if (focusIndex >= 0) filmstrip.children[Math.min(focusIndex, state.frames - 1)].focus({ preventScroll: true });
    resizePreview();
    showFrame(frame);
    syncPlayback();
  }

  function scheduleRender() {
    if (!renderRequest) renderRequest = requestAnimationFrame(render);
  }

  function flushRender() {
    if (!renderRequest) return;
    cancelAnimationFrame(renderRequest);
    render();
  }

  function tick(now) {
    if (playing && !document.hidden && !dialog.open && now >= introUntil) {
      if (!lastTick) lastTick = now;
      const step = 1000 / fps;
      const elapsed = now - lastTick;
      if (elapsed >= step) {
        showFrame(frame + Math.floor(elapsed / step));
        lastTick = now - (elapsed % step);
      }
    }
    requestAnimationFrame(tick);
  }

  function acceptNumber(input, min, max, key) {
    const value = Number(input.value);
    if (!/^\d+$/.test(input.value) || !Number.isInteger(value) || value < min || value > max) {
      input.value = String(state[key]);
      notify("Use a whole number from " + min + " to " + max + ".");
      return;
    }
    state[key] = value;
    scheduleRender();
  }

  function recipe() { return { version: 1, ...state, palette: [...state.palette], fps }; }

  function readRecipe(source) {
    // Leave room for the complete 32-frame JSON atlas the studio can export.
    if (typeof source !== "string" || source.length > 32768) throw Error("Recipe is too long");
    let raw;
    const input = source.trim();
    if (input.startsWith("{")) {
      const parsed = JSON.parse(input);
      raw = parsed.recipe || parsed;
    } else {
      const hash = input.startsWith("#") ? input.slice(1) : new URL(input).hash.slice(1);
      if (hash.length > 2048) throw Error("Share link is too long");
      const params = new URLSearchParams(hash);
      if (!["v", "fx", "seed", "p", "size", "n", "i", "fps"].every((key) => Boolean(params.get(key)))) throw Error("Incomplete recipe");
      const palette = palettes.find((p) => p.id === params.get("p"))?.colors ||
        params.get("p").split(".").map((color) => "#" + color);
      raw = { version: Number(params.get("v")), effect: params.get("fx"), seed: Number(params.get("seed")),
        palette, size: Number(params.get("size")), frames: Number(params.get("n")), intensity: Number(params.get("i")), fps: Number(params.get("fps")),
        finish: params.has("finish") ? params.get("finish") : "indexed" };
    }
    if (!raw || raw.version !== 1 || !effects.some((e) => e.id === raw.effect) ||
      !Number.isInteger(raw.seed) || raw.seed < 0 || raw.seed > 4294967295 ||
      ![32, 48, 64].includes(raw.size) || !Number.isInteger(raw.frames) || raw.frames < 4 || raw.frames > 32 ||
      !Number.isFinite(raw.intensity) || raw.intensity < 0.5 || raw.intensity > 2 ||
      (raw.finish !== undefined && !["indexed", "luminous"].includes(raw.finish)) ||
      !rates.includes(raw.fps) || !Array.isArray(raw.palette) || raw.palette.length !== 4 ||
      !raw.palette.every((color) => typeof color === "string" && /^#[\da-f]{6}$/i.test(color))) throw Error("Invalid settings");
    return { effect: raw.effect, seed: raw.seed, palette: [...raw.palette], size: raw.size, frames: raw.frames, intensity: raw.intensity, fps: raw.fps, finish: raw.finish ?? "indexed" };
  }

  function applyRecipe(source) {
    const { fps: rate, ...config } = readRecipe(source);
    rememberEffect();
    Object.assign(state, config);
    fps = rate;
    frame = Math.round((state.frames - 1) * selectedEffect().sample);
  }

  function shareValue() {
    if (!["https:", "http:"].includes(location.protocol)) return JSON.stringify(recipe(), null, 2);
    const palette = selectedPalette()?.id || state.palette.map((color) => color.slice(1)).join(".");
    const params = new URLSearchParams({ v: 1, fx: state.effect, seed: state.seed, p: palette, size: state.size, n: state.frames, i: state.intensity, fps, finish: state.finish });
    const url = new URL(location.origin);
    url.pathname = location.pathname;
    url.hash = params.toString();
    return url.href;
  }

  function openRecipe() {
    flushRender();
    $("recipe-text").value = shareValue();
    $("recipe-help").className = "";
    $("recipe-help").textContent = "Paste a Dotflare link or recipe to restore its settings.";
    $("copy-recipe").textContent = "Copy";
    dialog.showModal();
    $("recipe-text").focus();
    $("recipe-text").select();
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function sheetBlob(config) {
    const sheet = document.createElement("canvas");
    sheet.width = config.size * config.frames;
    sheet.height = config.size;
    const ctx = sheet.getContext("2d");
    cachedFrames.forEach((canvas, i) => ctx.drawImage(canvas, i * config.size, 0));
    return new Promise((resolve, reject) => sheet.toBlob((blob) => blob ? resolve(blob) : reject(Error("PNG encoding failed")), "image/png"));
  }

  async function exportAsset(format) {
    flushRender();
    menu.open = false;
    const config = recipe();
    // Keep palette, timing and resolution variants distinct when a pack is imported.
    let variant = 2166136261;
    for (const character of [config.size, config.frames, config.fps, config.intensity, config.finish, ...config.palette].join("|")) {
      variant = Math.imul(variant ^ character.charCodeAt(0), 16777619);
    }
    const name = "dotflare-" + config.effect + "-" + config.seed + "-" + (variant >>> 0).toString(16).padStart(8, "0");
    const loop = selectedEffect().loop;
    try {
      if (format === "json") {
        const { size, frames, fps: rate, effect } = config;
        const atlas = {
          frames: Array.from({ length: frames }, (_, i) => ({
            filename: String(i),
            frame: { x: i * size, y: 0, w: size, h: size }, rotated: false, trimmed: false,
            spriteSourceSize: { x: 0, y: 0, w: size, h: size }, sourceSize: { w: size, h: size },
            duration: Math.round((i + 1) * 1000 / rate) - Math.round(i * 1000 / rate)
          })),
          meta: { app: "Dotflare", version: "1", image: name + ".png", format: "RGBA8888",
            size: { w: frames * size, h: size }, scale: "1",
            frameTags: [{ name: effect, from: 0, to: frames - 1, direction: "forward" }] },
          fps: rate, loop, recipe: config
        };
        download(new Blob([JSON.stringify(atlas, null, 2) + "\n"], { type: "application/json" }), name + ".json");
      } else {
        const png = await sheetBlob(config);
        if (format === "png") download(png, name + ".png");
        else {
          const engine = format === "unity" ? window.DotflareUnity : window.DotflareGodot;
          const pack = await engine.buildPack({ ...config, png: new Uint8Array(await png.arrayBuffer()), name, loop });
          download(pack, name + "-" + format + ".zip");
        }
      }
      const result = { png: "Exported PNG sheet.", json: "Exported atlas JSON.",
        unity: "Extract inside Assets and use the animation clip on a SpriteRenderer.",
        godot: "Extract into your project and drag the scene into a level." };
      notify(result[format]);
    } catch (error) {
      console.error(error);
      notify("Export failed. Please try again.");
    }
  }

  $("play").addEventListener("click", () => { playing = !playing; syncPlayback(); });
  $("zoom-label").addEventListener("click", () => resizePreview(true));
  $("previous").addEventListener("click", () => scrub(frame - 1));
  $("next").addEventListener("click", () => scrub(frame + 1));
  $("scrubber").addEventListener("input", (event) => scrub(Number(event.target.value) - 1));
  $("intensity").addEventListener("input", (event) => { state.intensity = Number(event.target.value); scheduleRender(); });
  $("size").addEventListener("change", (event) => { state.size = Number(event.target.value); scheduleRender(); });
  $("fps").addEventListener("change", (event) => { fps = Number(event.target.value); lastTick = 0; });
  $("frames").addEventListener("change", (event) => acceptNumber(event.target, 4, 32, "frames"));
  $("seed").addEventListener("change", (event) => acceptNumber(event.target, 0, 4294967295, "seed"));
  $("randomize").addEventListener("click", () => { state.seed = crypto.getRandomValues(new Uint32Array(1))[0]; scheduleRender(); });
  for (const button of document.querySelectorAll("[data-finish]")) {
    button.addEventListener("click", () => { state.finish = button.dataset.finish; scheduleRender(); });
  }
  for (const button of document.querySelectorAll("[data-bg]")) {
    button.addEventListener("click", () => {
      stage.dataset.background = button.dataset.bg;
      document.querySelectorAll("[data-bg]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    });
  }
  $("recipe-button").addEventListener("click", openRecipe);
  $("close-recipe").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { lastTick = 0; });
  $("copy-recipe").addEventListener("click", async () => {
    const text = $("recipe-text");
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text.value);
      else {
        text.select();
        if (!document.execCommand("copy")) throw Error("Clipboard unavailable");
      }
      $("copy-recipe").textContent = "Copied";
    } catch {
      text.focus();
      text.select();
      $("recipe-help").textContent = "Press Ctrl+C or ⌘C to copy the selected recipe.";
    }
  });
  $("load-recipe").addEventListener("click", () => {
    try {
      applyRecipe($("recipe-text").value);
      dialog.close();
      scheduleRender();
      notify("Recipe loaded.");
    } catch {
      $("recipe-help").className = "error";
      $("recipe-help").textContent = "This recipe could not be read. Paste a full Dotflare recipe or share link.";
    }
  });
  for (const format of ["png", "json", "godot", "unity"]) {
    $(format + "-button").addEventListener("click", () => exportAsset(format));
  }
  document.addEventListener("pointerdown", (event) => { if (!menu.contains(event.target)) menu.open = false; });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary").focus(); return; }
    if (dialog.open || event.target.closest("button, input, select, textarea, summary") || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") scrub(frame - 1);
    else if (event.key === "ArrowRight") scrub(frame + 1);
    else if (event.code === "Space") { playing = !playing; syncPlayback(); }
    else return;
    event.preventDefault();
  });
  document.addEventListener("visibilitychange", () => { lastTick = 0; });
  const importHash = () => {
    if (!location.hash) return;
    try { applyRecipe(location.hash); } catch { notify("This share link contains an invalid recipe."); }
  };
  window.addEventListener("hashchange", () => { importHash(); scheduleRender(); });
  importHash();
  setupEffects();
  render();
  introUntil = performance.now() + 850;
  new ResizeObserver(() => resizePreview()).observe(stage);
  requestAnimationFrame(tick);
})();
