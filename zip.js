/* ZIP storage for the PNG and engine resources exported by the studio. */
(function (root) {
  "use strict";

  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    }
    return value >>> 0;
  });

  function checksum(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function record(length) {
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    return {
      bytes,
      u16: (offset, value) => view.setUint16(offset, value, true),
      u32: (offset, value) => view.setUint32(offset, value, true),
    };
  }

  // Stored entries keep PNGs intact and let the whole exporter run offline.
  function pack(entries) {
    const files = [];
    const directory = [];
    let offset = 0;
    let directoryBytes = 0;

    for (const entry of entries) {
      const name = encoder.encode(entry.name);
      const data = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
      const crc = checksum(data);
      const local = record(30);
      local.u32(0, 0x04034b50);
      local.u16(4, 20);
      local.u16(6, 0x0800); // UTF-8 names
      local.u16(12, 0x0021); // 1980-01-01, the earliest DOS date
      local.u32(14, crc);
      local.u32(18, data.length);
      local.u32(22, data.length);
      local.u16(26, name.length);
      files.push(local.bytes, name, data);

      const central = record(46);
      central.u32(0, 0x02014b50);
      central.u16(4, 20);
      central.u16(6, 20);
      central.u16(8, 0x0800);
      central.u16(14, 0x0021);
      central.u32(16, crc);
      central.u32(20, data.length);
      central.u32(24, data.length);
      central.u16(28, name.length);
      central.u32(42, offset);
      directory.push(central.bytes, name);
      directoryBytes += central.bytes.length + name.length;
      offset += local.bytes.length + name.length + data.length;
    }

    const end = record(22);
    end.u32(0, 0x06054b50);
    end.u16(8, entries.length);
    end.u16(10, entries.length);
    end.u32(12, directoryBytes);
    end.u32(16, offset);
    return new Blob([...files, ...directory, end.bytes], { type: "application/zip" });
  }

  function validateRecipe({ name, effect, size, frames, fps, loop, png }) {
    if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(name)) {
      throw new RangeError("Invalid export filename");
    }
    if (!["impact", "slash", "embers", "portal", "starfall"].includes(effect) ||
        ![32, 48, 64].includes(size) || !Number.isInteger(frames) || frames < 4 || frames > 32 ||
        !Number.isFinite(fps) || fps < 1 || fps > 120 || typeof loop !== "boolean") {
      throw new RangeError("Invalid animation settings");
    }
    if (!(png instanceof Uint8Array) || png.length < 24 || png.length > 1024 * 1024) {
      throw new TypeError("Expected a PNG strip of at most 1 MiB");
    }
    const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
    if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
        header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452 ||
        header.getUint32(16) !== size * frames || header.getUint32(20) !== size) {
      throw new RangeError("PNG dimensions must match the animation strip");
    }
  }

  const api = { pack, validateRecipe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DotflareZip = api;
})(globalThis);
