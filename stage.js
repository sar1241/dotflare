/* A low-contrast pixel-art courtyard for auditioning VFX against a game world. */
(function (root) {
  "use strict";

  const width = 256;
  const height = 144;
  const palette = [
    0x12152b, 0x191e38, 0x242b45, 0x303653, 0x3e4260, 0x5e5e75, 0x8b8191,
    0x191f34, 0x242c42, 0x364252, 0x495764, 0x687079,
    0x172b33, 0x284449, 0x3b5b59, 0x5a746a, 0xb8977b, 0xd2b99b,
  ];

  function render() {
    const pixels = new Uint8Array(width * height);
    let state = 103711;
    function random(lo, hi) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return lo + Math.floor((state / 4294967296) * (hi - lo + 1));
    }
    function rect(x, y, w, h, color) {
      const left = Math.max(0, x);
      const right = Math.min(width, x + w);
      if (right <= left) return;
      for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
        pixels.fill(color, row * width + left, row * width + right);
      }
    }
    function polygon(points, color) {
      const rows = points.map(point => point[1]);
      for (let y = Math.max(0, Math.min(...rows)); y < Math.min(height, Math.max(...rows)); y++) {
        const at = y + 0.5;
        const crossings = [];
        for (let i = 0; i < points.length; i++) {
          const [a, b] = points[i];
          const [c, d] = points[(i + 1) % points.length];
          if ((b <= at && at < d) || (d <= at && at < b)) {
            crossings.push(a + (at - b) * (c - a) / (d - b));
          }
        }
        crossings.sort((a, b) => a - b);
        for (let i = 0; i + 1 < crossings.length; i += 2) {
          const x = Math.ceil(crossings[i] - 0.5);
          rect(x, y, Math.ceil(crossings[i + 1] - 0.5) - x, 1, color);
        }
      }
    }
    function pine(x, top, scale, color) {
      const outline = [[0,0],[-1,4],[-3,7],[-1,7],[-5,11],[-2,11],[-6,15],
        [-1,14],[-1,18],[1,18],[1,14],[6,15],[3,11],[5,11],[2,7],[3,7]];
      polygon(outline.map(([a,b]) => [Math.round(x + a * scale), Math.round(top + b * scale)]), color);
    }
    function stones(x, y, length, shade) {
      for (let at = x; at < x + length;) {
        const run = random(3, 13);
        rect(at, y, Math.min(run, x + length - at), 1, shade);
        at += run + random(1, 6);
      }
    }
    // Night sky and cloud banks. Broad flat areas leave space for bright particles.
    for (const [y, color] of [[0,1],[14,2],[32,3],[57,4]]) rect(0, y, width, height - y, color);
    for (let i = 0; i < 52; i++) rect(random(0,255), random(2,50), 1, 1, random(4,6));
    polygon([[178,18],[184,17],[190,20],[193,25],[193,30],[190,35],[184,38],[177,36],
      [173,32],[171,27],[173,21]], 6);
    polygon([[172,16],[183,16],[185,19],[181,21],[179,25],[179,29],[181,33],
      [187,36],[181,38],[173,34],[169,27]], 2);
    for (let i = 0; i < 16; i++) {
      const x = random(-20,240), y = random(25,64), w = random(11,48);
      rect(x, y, w, 1, y < 38 ? 3 : 4);
      rect(x + 4, y - 1, Math.max(4, w - 12), 1, y < 38 ? 3 : 4);
    }
    polygon([[-2,78],[17,63],[32,58],[47,43],[56,49],[64,47],[76,56],[92,66],
      [112,52],[125,34],[131,39],[136,36],[149,51],[160,60],[172,54],[187,66],
      [214,45],[220,49],[229,38],[245,50],[258,56],[258,106],[-2,106]], 3);
    polygon([[91,67],[112,52],[125,34],[120,48],[115,51],[112,57],[107,57],[102,63]], 4);
    polygon([[24,65],[47,43],[43,52],[38,54],[34,59]], 4);
    polygon([[-3,66],[8,61],[15,65],[24,63],[40,71],[55,70],[71,82],[87,76],[97,80],
      [119,71],[140,79],[158,69],[174,66],[193,72],[214,64],[239,74],[258,67],
      [258,108],[-3,108]], 8);
    for (let i = -5; i < 261; i += random(3,7)) {
      const top = Math.round(77 + 7 * Math.sin(i * 0.046)) + random(-4,4);
      pine(i, top, random(7,14) / 10, 7);
    }
    rect(0,94,width,17,7);

    // A ruined aqueduct recedes behind the foreground terrace.
    rect(39,85,171,2,9);
    rect(40,87,169,4,8);
    for (let x = 42; x < 207; x += 16) {
      rect(x, 90, 4, 15, 8);
      rect(x + 4, 90, 2, 4, 8);
      rect(x + 6, 90, 2, 2, 8);
      rect(x + 14, 90, 2, 4, 8);
    }

    function pier(x, top, w, base) {
      polygon([[x,top+5],[x+4,top+4],[x+5,top],[x+10,top+1],[x+13,top-3],
        [x+w-1,top],[x+w-2,base],[x,base]], 8);
      polygon([[x+2,top+6],[x+7,top+4],[x+8,top+1],[x+10,top+2],[x+12,top],
        [x+13,base],[x+2,base]], 9);
      rect(x+3,top+9,2,base-top-13,10);
      rect(x+w-5,top+5,2,base-top-10,7);
      for (let y = top+12; y < base-4; y += 10) {
        rect(x+1,y,w-3,1,7);
        stones(x+2,y+1,w-7,9);
      }
      rect(x-2,base-6,w+3,3,9); rect(x-3,base-3,w+6,3,8);
      stones(x-3,base-3,w+5,10);
      for (let j = 0; j < 10; j++) {
        const vx = x + random(0,w), vy = top + random(0,6);
        rect(vx,vy,random(1,3),random(2,10),13);
        rect(vx,vy,random(1,3),1,14);
      }
    }
    pier(-6,17,25,109); pier(32,59,16,107);
    pier(204,53,15,107); pier(238,20,24,110);
    polygon([[0,22],[13,19],[24,12],[32,7],[36,7],[36,12],[27,17],[25,20],
      [17,22],[10,31],[0,33]], 8);
    polygon([[233,21],[240,14],[250,12],[257,12],[257,20],[248,20],[240,26],
      [234,31]], 8);
    for (const [x,y] of [[28,15],[31,12],[231,27],[235,25]]) {
      rect(x,y,1,random(6,17),13); rect(x-1,y+4,2,2,14);
    }

    // Lit bevels, broken masonry and moss mark a stable ground plane.
    rect(0,108,width,36,8);
    rect(0,108,width,2,10);
    rect(0,110,width,2,9);
    for (let x = -3; x < width;) {
      const w = random(11,27);
      rect(x,108, w,1, random(9,11));
      rect(x+w,108,1,4,8);
      x += w + 1;
    }
    for (let y = 115; y < 144; y += 8) {
      rect(0,y,width,1,7);
      for (let x = random(-24,0); x < width;) {
        const w = random(18,39);
        rect(x,y+1,Math.max(2,w-4),1,9);
        rect(x+w,y+1,1,7,7);
        if (random(0,3) === 0) stones(x+3,y+5,w-4,9);
        x += w + 1;
      }
    }
    for (const [x,y] of [[7,108],[21,108],[46,108],[67,108],[197,108],[213,108],[241,108],[251,108]]) {
      for (let j = 0; j < 8; j++) {
        const bx = x + random(-4,4), rise = random(2,9);
        polygon([[bx,y],[bx-1,y-3],[bx+random(-4,4),y-rise],[bx+2,y]],random(12,14));
      }
    }
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < pixels.length; i++) {
      const rgb = palette[pixels[i]];
      rgba.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4);
    }
    return rgba;
  }

  let cached;
  function backgroundURL() {
    if (!cached) {
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      canvas.getContext("2d").putImageData(new ImageData(render(), width, height), 0, 0);
      cached = canvas.toDataURL();
    }
    return cached;
  }
  const api = { render, width, height, backgroundURL };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DotflareStage = api;
})(globalThis);
