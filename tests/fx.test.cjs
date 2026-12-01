const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { renderFrame } = require("../fx.js");

const effects = ["impact", "slash", "embers", "portal", "starfall"];
const palette = ["#76284c", "#e95b45", "#ffab55", "#ffefae"];
const base = { size: 48, seed: 7, frames: 16, intensity: 1, palette };

function opaqueCount(frame) {
  let count = 0;
  for (let i = 3; i < frame.length; i += 4) count += Number(frame[i] === 255);
  return count;
}

function alphaDistance(a, b) {
  let count = 0;
  for (let i = 3; i < a.length; i += 4) count += Number(a[i] !== b[i]);
  return count;
}

for (const effect of effects) {
  test(effect + " preserves indexed output by default and selectively lights luminous pixels", () => {
    for (const size of [32, 48, 64]) {
      const config = { ...base, size, effect };
      const indexed = renderFrame(config, 5);
      assert.deepEqual(renderFrame({ ...config, finish: "indexed" }, 5), indexed);
      const lit = renderFrame({ ...config, finish: "luminous" }, 5);
      assert.deepEqual(renderFrame({ ...config, finish: "luminous" }, 5), lit);
      let glow = 0, empty = 0;
      const solidColors = new Set();
      for (let i = 0; i < lit.length; i += 4) {
        if (indexed[i + 3]) {
          assert.equal(lit[i + 3], 255);
          solidColors.add((lit[i] << 16) | (lit[i+1] << 8) | lit[i+2]);
        } else if (lit[i+3]) {
          assert.ok(lit[i+3] < 255);
          glow++;
        } else {
          assert.equal(lit[i] + lit[i+1] + lit[i+2], 0);
          empty++;
        }
      }
      assert.ok(solidColors.size > 4);
      assert.ok(glow > 0 && empty > size * size * 0.16);
    }
  });
  test(effect + " is deterministic, random-access and independent of previous calls", () => {
    const config = { ...base, effect };
    const first = renderFrame(config, 5);
    renderFrame({ ...config, seed: 1234 }, 15);
    assert.deepEqual(renderFrame(config, 5), first);
    assert.notDeepEqual(renderFrame({ ...config, seed: 99 }, 5), first);
    assert.notDeepEqual(renderFrame({ ...config, intensity: 2 }, 5), first);
    first.fill(0);
    assert.ok(opaqueCount(renderFrame(config, 5)) > 0);
  });

  test(effect + " paints transparent black and only opaque palette colors", () => {
    const config = { ...base, effect };
    const used = new Set();
    for (let i = 0; i < config.frames; i++) {
      const frame = renderFrame(config, i);
      assert.ok(frame instanceof Uint8ClampedArray);
      assert.equal(frame.length, config.size * config.size * 4);
      assert.ok(opaqueCount(frame) > 0);
      for (let px = 0; px < frame.length; px += 4) {
        const rgb = (frame[px] << 16) | (frame[px + 1] << 8) | frame[px + 2];
        if (!frame[px + 3]) assert.equal(rgb, 0);
        else {
          assert.equal(frame[px + 3], 255);
          used.add(rgb);
        }
      }
    }
    assert.deepEqual(used, new Set(palette.map(hex => parseInt(hex.slice(1), 16))));
  });

  test(effect + " draws visible, bounded silhouettes at the option limits", () => {
    for (const size of [32, 48, 64]) {
      for (const [frames, intensity, seed] of [[4, 0.5, 0], [32, 2, 0xffffffff]]) {
        const config = { ...base, effect, size, frames, intensity, seed };
        for (const i of [0, Math.floor(frames / 2), frames - 1]) {
          const image = renderFrame(config, i);
          assert.equal(image.length, size * size * 4);
          const count = opaqueCount(image);
          assert.ok(count > 0 && count < size * size * 0.60);
        }
      }
    }
  });
}

test("one-shots build a full silhouette and leave only a small tail", () => {
  for (const effect of ["impact", "slash"]) {
    const count = i => opaqueCount(renderFrame({ ...base, effect }, i));
    assert.ok(count(4) > count(0) * 3);
    assert.ok(count(4) > count(15) * 6);
  }
});

test("Starfall sweeps towards a lower impact and fades to a remnant", () => {
  const frames = Array.from({ length: base.frames }, (_, i) => renderFrame({ ...base, effect: "starfall" }, i));
  function center(frame) {
    let x = 0, y = 0, n = 0;
    for (let i = 0; i < frame.length; i += 4) {
      if (!frame[i+3]) continue;
      const p = i / 4;
      x += p % base.size; y += Math.floor(p / base.size); n++;
    }
    return [x/n, y/n];
  }
  const [startX,startY] = center(frames[0]);
  const [strikeX,strikeY] = center(frames[9]);
  assert.ok(strikeX-startX > 5 && strikeY-startY > 6);
  assert.ok(opaqueCount(frames[8]) > 4*opaqueCount(frames.at(-1)));
});

test("loop seam moves by a comparable amount to adjacent frames", () => {
  for (const effect of ["embers", "portal"]) {
    const frames = Array.from({ length: base.frames }, (_, i) => renderFrame({ ...base, effect }, i));
    const internal = frames.slice(1).map((frame, i) => alphaDistance(frame, frames[i]));
    const seam = alphaDistance(frames.at(-1), frames[0]);
    assert.ok(seam > 0 && seam <= 1.5 * Math.max(...internal));
  }
});

test("portal has open space between its spiral arms and embers have a solid base", () => {
  const alpha = (frame, x, y) => frame[(y * base.size + x) * 4 + 3];
  for (let index = 0; index < base.frames; index++) {
    const portal = renderFrame({ ...base, effect: "portal" }, index);
    let open = 0;
    for (let y = 20; y < 28; y++) {
      for (let x = 20; x < 28; x++) if (!alpha(portal, x, y)) open++;
    }
    assert.ok(open >= 16, "the inner aperture is at least one-quarter transparent");
    for (const row of [22, 24, 26]) {
      assert.ok(Array.from({ length: 18 }, (_, x) => alpha(portal, x, row)).includes(255));
      assert.ok(Array.from({ length: 18 }, (_, x) => alpha(portal, x + 30, row)).includes(255));
    }
    const embers = renderFrame({ ...base, effect: "embers" }, index);
    for (let x = 21; x < 27; x++) assert.equal(alpha(embers, x, 37), 255);
  }
});

test("invalid parameters fail before rendering", () => {
  const config = { ...base, effect: "impact" };
  for (const overrides of [
    { effect: "toString" }, { finish: "other" }, { size: 96 }, { size: "48" },
    { seed: -1 }, { seed: 2 ** 32 }, { seed: 1.1 }, { frames: 3 }, { frames: 33 }, { frames: 4.5 },
    { intensity: 0.499 }, { intensity: 2.01 }, { intensity: NaN },
    { palette: [] }, { palette: Array(4) }, { palette: [...palette.slice(1), "#fef"] }
  ]) assert.throws(() => renderFrame({ ...config, ...overrides }, 0));
  for (const index of [-1, 0.5, base.frames, NaN]) assert.throws(() => renderFrame(config, index));
});

test("plain browser script exposes the same frame generator as CommonJS", () => {
  const sandbox = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve("../fx.js"), "utf8"), sandbox);
  const args = [{ ...base, effect: "slash" }, 4];
  assert.deepEqual(Array.from(sandbox.Dotflare.renderFrame(...args)), Array.from(renderFrame(...args)));
});
