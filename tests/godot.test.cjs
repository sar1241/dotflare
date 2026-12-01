const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildPack } = require("../godot.js");

// Four transparent 32x32 frames in a single, valid RGBA PNG.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAJ0lEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAIB3A0AgAAEfd/QVAAAAAElFTkSuQmCC", "base64");
const recipe = { png, name: "effect-42", size: 32, frames: 4, fps: 18.5, effect: "portal", loop: true };

// Read the two stored entries and check the directory points at their end.
async function unpack(blob) {
  const zip = Buffer.from(await blob.arrayBuffer());
  const entries = new Map();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(at + 8), 0);
    const length = zip.readUInt32LE(at + 18);
    const nameEnd = at + 30 + zip.readUInt16LE(at + 26);
    const dataStart = nameEnd + zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 30, nameEnd);
    entries.set(name, zip.subarray(dataStart, dataStart + length));
    at = dataStart + length;
  }
  assert.equal(zip.readUInt32LE(at), 0x02014b50);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt32LE(end + 16), at);
  assert.equal(zip.readUInt16LE(end + 10), entries.size);
  return entries;
}

for (const [effect, loop] of [["portal", true], ["impact", false], ["starfall", false]]) {
  test("Godot pack preserves PNG, frame regions and playback for " + effect, async () => {
    const entries = await unpack(buildPack({ ...recipe, effect, loop }));
    assert.deepEqual([...entries.keys()].sort(), ["effect-42.png", "effect-42.tscn"]);
    assert.deepEqual(entries.get("effect-42.png"), png);
    const scene = entries.get("effect-42.tscn").toString("utf8");
    assert.match(scene, /path="effect-42\.png"/);
    const regions = [...scene.matchAll(/^region = Rect2\((.*)\)$/gm)].map(match => match[1]);
    assert.deepEqual(regions, [0, 32, 64, 96].map(x => x + ", 0, 32, 32"));
    assert.match(scene, /type="AnimatedSprite2D"/);
    assert.match(scene, /texture_filter = 1/);
    assert.ok(scene.includes('autoplay = "' + effect + '"'));
    assert.ok(scene.includes('"loop": ' + loop));
    assert.match(scene, /"speed": 18\.5/);
    assert.equal(scene.includes('method="queue_free"'), !loop);
  });
}

test("rejects path traversal, injected resource names, malformed strips and invalid timing", () => {
  for (const change of [
    { name: "../escape" }, { name: "dir\\effect" }, { name: 'bad"name' },
    { effect: 'bad"effect' }, { frames: 5 }, { size: 48 }, { png: Buffer.alloc(24) },
    { fps: 0 }, { fps: Infinity }, { loop: "true" },
  ]) assert.throws(() => buildPack({ ...recipe, ...change }));
});
