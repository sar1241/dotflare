(function (root) {
  "use strict";

  const zip = typeof module !== "undefined" && module.exports ? require("./zip.js") : root.DotflareZip;

  function buildPack(options) {
    zip.validateRecipe(options);
    const { png, name, size, frames, fps, loop, effect } = options;
    const lines = [
      '[gd_scene load_steps=' + (frames + 3) + ' format=3]',
      '',
      '[ext_resource type="Texture2D" path="' + name + '.png" id="1_sheet"]',
      '',
    ];
    const sequence = [];
    for (let frame = 0; frame < frames; frame++) {
      const id = "Atlas_" + frame;
      lines.push(
        '[sub_resource type="AtlasTexture" id="' + id + '"]',
        'atlas = ExtResource("1_sheet")',
        'region = Rect2(' + (frame * size) + ', 0, ' + size + ', ' + size + ')',
        ''
      );
      sequence.push('{"duration": 1.0, "texture": SubResource("' + id + '")}');
    }
    lines.push(
      '[sub_resource type="SpriteFrames" id="Frames_fx"]',
      'animations = [{',
      '"frames": [' + sequence.join(',\n') + '],',
      '"loop": ' + loop + ',',
      '"name": &"' + effect + '",',
      '"speed": ' + fps,
      '}]',
      '',
      '[node name="Dotflare" type="AnimatedSprite2D"]',
      'texture_filter = 1',
      'sprite_frames = SubResource("Frames_fx")',
      'animation = &"' + effect + '"',
      'autoplay = "' + effect + '"',
      ''
    );
    if (!loop) lines.push('[connection signal="animation_finished" from="." to="." method="queue_free"]', '');
    return zip.pack([
      { name: name + ".png", data: png },
      { name: name + ".tscn", data: lines.join("\n") },
    ]);
  }

  const api = { buildPack };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DotflareGodot = api;
})(globalThis);
