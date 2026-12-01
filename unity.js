/* The exporter embeds the Unity Editor importer so file:// exports work offline. */
(function (root) {
  "use strict";

  const zip = typeof module !== "undefined" && module.exports ? require("./zip.js") : root.DotflareZip;
  const importerPath = "Dotflare/Editor/DotflareImporter.cs";
  const importer = `using System;
using System.IO;
using UnityEditor;
using UnityEditor.AssetImporters;
using UnityEngine;

namespace Dotflare.Editor
{
    [ScriptedImporter(2, "dotflare")]
    public sealed class DotflareImporter : ScriptedImporter
    {
        [SerializeField, Min(1f)] private float pixelsPerUnit = 32f;

        [Serializable]
        private sealed class Sheet
        {
            public int version, size, frames;
            public float fps;
            public bool loop;
            public string png;
        }

        private const int MaxJsonBytes = 2 * 1024 * 1024;
        private const int MaxPngBytes = 1024 * 1024;
        private const int MaxBase64Chars = (MaxPngBytes + 2) / 3 * 4;

        private static string ReadJson(string path)
        {
            var file = new FileInfo(path);
            if (file.Length < 1 || file.Length > MaxJsonBytes)
                throw new InvalidDataException("Dotflare files must be 1 byte to 2 MiB.");

            using (var stream = file.OpenRead())
            using (var reader = new BinaryReader(stream))
            {
                var length = stream.Length;
                if (length < 1 || length > MaxJsonBytes)
                    throw new InvalidDataException("Dotflare file size changed before reading.");
                var bytes = reader.ReadBytes((int)length);
                if (bytes.Length != length || stream.ReadByte() != -1)
                    throw new InvalidDataException("Dotflare file size changed while reading.");
                using (var text = new StreamReader(new MemoryStream(bytes, false)))
                    return text.ReadToEnd();
            }
        }

        private static uint ReadUInt32(byte[] bytes, int offset)
        {
            return ((uint)bytes[offset] << 24) | ((uint)bytes[offset + 1] << 16)
                | ((uint)bytes[offset + 2] << 8) | bytes[offset + 3];
        }

        private static byte[] ReadPng(string encoded, int width, int height)
        {
            if (string.IsNullOrEmpty(encoded) || encoded.Length > MaxBase64Chars)
                throw new InvalidDataException("The embedded PNG must fit within 1 MiB.");
            var bytes = Convert.FromBase64String(encoded);
            // The first 33 bytes contain the PNG signature and the complete IHDR chunk.
            if (bytes.Length < 33 || bytes.Length > MaxPngBytes
                || ReadUInt32(bytes, 0) != 0x89504e47u || ReadUInt32(bytes, 4) != 0x0d0a1a0au
                || ReadUInt32(bytes, 8) != 13u || ReadUInt32(bytes, 12) != 0x49484452u
                || ReadUInt32(bytes, 16) != (uint)width || ReadUInt32(bytes, 20) != (uint)height)
                throw new InvalidDataException("Invalid PNG header or atlas dimensions.");
            return bytes;
        }

        public override void OnImportAsset(AssetImportContext ctx)
        {
            var sheet = JsonUtility.FromJson<Sheet>(ReadJson(ctx.assetPath));
            if (sheet == null || sheet.version != 1 || (sheet.size != 32 && sheet.size != 48 && sheet.size != 64)
                || sheet.frames < 4 || sheet.frames > 32 || !(sheet.fps >= 1 && sheet.fps <= 120))
                throw new InvalidDataException("Invalid Dotflare animation settings.");

            var bytes = ReadPng(sheet.png, sheet.size * sheet.frames, sheet.size);
            var assetName = Path.GetFileNameWithoutExtension(ctx.assetPath);
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            if (!texture.LoadImage(bytes) || texture.width != sheet.frames * sheet.size || texture.height != sheet.size)
            {
                UnityEngine.Object.DestroyImmediate(texture);
                throw new InvalidDataException("The PNG dimensions must match the Dotflare frame strip.");
            }

            texture.name = assetName + "_atlas";
            texture.filterMode = FilterMode.Point;
            texture.wrapMode = TextureWrapMode.Clamp;
            ctx.AddObjectToAsset("atlas", texture);

            var keys = new ObjectReferenceKeyframe[sheet.frames + 1];
            for (int i = 0; i < sheet.frames; i++)
            {
                var rect = new Rect(i * sheet.size, 0, sheet.size, sheet.size);
                var sprite = Sprite.Create(texture, rect, new Vector2(0.5f, 0.5f),
                    Mathf.Max(1f, pixelsPerUnit), 0, SpriteMeshType.FullRect);
                var frameId = "frame_" + i.ToString("D2");
                sprite.name = assetName + "_" + frameId;
                ctx.AddObjectToAsset(frameId, sprite);
                keys[i] = new ObjectReferenceKeyframe { time = i / sheet.fps, value = sprite };
            }

            // Keep the final sprite on screen for a full frame. One-shots clear at the end.
            var duration = sheet.frames / sheet.fps;
            keys[sheet.frames] = new ObjectReferenceKeyframe {
                time = duration, value = sheet.loop ? keys[0].value : null
            };
            var clip = new AnimationClip { name = assetName, frameRate = sheet.fps };
            var binding = EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite");
            AnimationUtility.SetObjectReferenceCurve(clip, binding, keys);
            var settings = AnimationUtility.GetAnimationClipSettings(clip);
            settings.startTime = 0;
            settings.stopTime = duration;
            settings.loopTime = sheet.loop;
            AnimationUtility.SetAnimationClipSettings(clip, settings);
            ctx.AddObjectToAsset("animation", clip);
            ctx.SetMainObject(clip);
        }
    }
}
`;

  function encodePng(bytes) {
    // Limit each spread to fit the argument stack for full-size sprite sheets.
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(binary);
  }

  function buildPack(options) {
    zip.validateRecipe(options);
    const { name, effect, size, frames, fps, loop, png } = options;
    const sheet = { version: 1, effect, size, frames, fps, loop, png: encodePng(png) };
    return zip.pack([
      { name: importerPath, data: importer },
      { name: "Dotflare/Effects/" + name + ".dotflare", data: JSON.stringify(sheet) },
    ]);
  }

  const api = { buildPack };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DotflareUnity = api;
})(globalThis);
