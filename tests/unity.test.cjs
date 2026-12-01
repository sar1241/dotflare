const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPack } = require("../unity.js");

// A 128 × 32 RGBA sheet with one opaque pixel.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAIAAAAAgCAYAAADaInAlAAAAMklEQVR4nO3OAQkAQAgEsAtm9q+mJYQH2RIsAQAAAAAAAAA4pl/17wMAAAAAAAAAZNcAddkC+YCslwkAAAAASUVORK5CYII=",
  "base64"
);
const base = { png, name: "hit-128", effect: "impact", size: 32, frames: 4, fps: 12, loop: false };
const scriptPath = "Dotflare/Editor/DotflareImporter.cs";

async function readPack(options) {
  const archive = buildPack(options);
  assert.equal(archive.type, "application/zip");
  const bytes = Buffer.from(await archive.arrayBuffer());
  const result = new Map();
  let offset = 0;
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18);
    const nameLength = bytes.readUInt16LE(offset + 26);
    const extraLength = bytes.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const path = bytes.toString("utf8", nameStart, nameStart + nameLength);
    result.set(path, bytes.toString("utf8", dataStart, dataStart + size));
    offset = dataStart + size;
  }
  assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), result.size);
  return result;
}

test("every effect packages its exact PNG alongside a single shared editor importer", async () => {
  let previousImporter;
  for (const effect of ["impact", "slash", "embers", "portal", "starfall"]) {
    const loop = effect === "embers" || effect === "portal";
    const name = effect + "-741";
    const assetPath = "Dotflare/Effects/" + name + ".dotflare";
    const entries = await readPack({ ...base, effect, loop, name });
    assert.deepEqual(Array.from(entries.keys()), [scriptPath, assetPath]);
    const importer = entries.get(scriptPath);
    if (previousImporter) assert.equal(importer, previousImporter);
    previousImporter = importer;
    const { png: embedded, ...recipe } = JSON.parse(entries.get(assetPath));
    assert.deepEqual(recipe, { version: 1, effect, size: 32, frames: 4, fps: 12, loop });
    assert.deepEqual(Buffer.from(embedded, "base64"), png);
  }
});

test("importer creates centered sprites and a SpriteRenderer clip with an explicit end key", async () => {
  const source = (await readPack(base)).get(scriptPath);
  const expected = [
    '[ScriptedImporter(2, "dotflare")]', "TextureFormat.RGBA32, false", "FilterMode.Point", "TextureWrapMode.Clamp",
    "new Rect(i * sheet.size, 0, sheet.size, sheet.size)", "new Vector2(0.5f, 0.5f)", "SpriteMeshType.FullRect",
    "ctx.AddObjectToAsset(frameId, sprite)", "time = i / sheet.fps, value = sprite",
    'EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite")', "sheet.frames / sheet.fps",
    "time = duration, value = sheet.loop ? keys[0].value : null", "settings.stopTime = duration",
    "settings.loopTime = sheet.loop", "ctx.SetMainObject(clip)",
  ];
  for (const contract of expected) assert.ok(source.includes(contract), contract);
});

test("Unity importer bounds file reads and checks PNG dimensions before native decoding", async () => {
  const source = (await readPack(base)).get(scriptPath);
  function inOrder(section, statements) {
    let start = 0;
    for (const statement of statements) {
      const index = section.indexOf(statement, start);
      assert.ok(index >= 0, statement);
      start = index + statement.length;
    }
  }
  inOrder(source, [
    "MaxJsonBytes = 2 * 1024 * 1024", "MaxPngBytes = 1024 * 1024",
    "(MaxPngBytes + 2) / 3 * 4", "new FileInfo(path)", "file.Length > MaxJsonBytes",
    "file.OpenRead()", "length > MaxJsonBytes", "reader.ReadBytes((int)length)",
    "bytes.Length != length || stream.ReadByte() != -1", "new MemoryStream(bytes, false)",
  ]);
  inOrder(source, [
    "encoded.Length > MaxBase64Chars", "Convert.FromBase64String(encoded)",
    "bytes.Length < 33 || bytes.Length > MaxPngBytes",
    "ReadUInt32(bytes, 0) != 0x89504e47u", "ReadUInt32(bytes, 4) != 0x0d0a1a0au",
    "ReadUInt32(bytes, 8) != 13u", "ReadUInt32(bytes, 12) != 0x49484452u",
    "ReadUInt32(bytes, 16) != (uint)width", "ReadUInt32(bytes, 20) != (uint)height",
  ]);
  const entryPoint = source.slice(source.indexOf("public override void OnImportAsset"));
  inOrder(entryPoint, [
    "ReadJson(ctx.assetPath)", "sheet.frames > 32", "sheet.fps >= 1 && sheet.fps <= 120",
    "ReadPng(sheet.png, sheet.size * sheet.frames, sheet.size)",
    "new Texture2D(", "texture.LoadImage(bytes)", "texture.width != sheet.frames * sheet.size",
  ]);
  assert.doesNotMatch(source, /File\.ReadAll(?:Text|Bytes)/);
});

test("typed-array slices preserve exact PNG bytes and invalid exports are rejected", async () => {
  const withPadding = Buffer.concat([Buffer.alloc(17, 65), png, Buffer.alloc(9, 66)]);
  const bytes = withPadding.subarray(17, 17 + png.length);
  const entries = await readPack({ ...base, png: bytes });
  const sheet = JSON.parse(entries.get("Dotflare/Effects/hit-128.dotflare"));
  assert.deepEqual(Buffer.from(sheet.png, "base64"), png);
  for (const patch of [
    { png: new ArrayBuffer(80) }, { png: [] }, { png: new Uint8Array(22) },
    { png: new Uint8Array(30) }, { size: 48 }, { name: "../hit" },
    { effect: "unknown" }, { fps: Infinity }, { loop: 1 },
  ]) {
    assert.throws(() => buildPack({ ...base, ...patch }));
  }
});
