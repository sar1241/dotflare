/* Dotflare · seeded pixel effects with indexed or luminous RGBA finishes. */
(function expose(factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else globalThis.Dotflare = factory();
})(function makeDotflare() {
  "use strict";

  const tau = Math.PI * 2;
  const effects = ["impact", "slash", "embers", "portal", "starfall"];
  const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
  const mix = (a, b, weight) => a + (b - a) * weight;
  const polar = (angle, radius) => [Math.cos(angle) * radius, Math.sin(angle) * radius];

  function randomSequence(seed) {
    let state = seed >>> 0;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let word = Math.imul(state ^ (state >>> 15), 1 | state);
      word ^= word + Math.imul(word ^ (word >>> 7), 61 | word);
      return ((word ^ (word >>> 14)) >>> 0) / 4294967296;
    };
  }

  function validate(config, frameIndex) {
    if (!config || !effects.includes(config.effect)) throw new RangeError("Unknown effect");
    if (config.finish !== undefined && config.finish !== "indexed" && config.finish !== "luminous")
      throw new RangeError("finish must be indexed or luminous");
    if (![32, 48, 64].includes(config.size)) throw new RangeError("size must be 32, 48 or 64");
    if (!Number.isInteger(config.frames) || config.frames < 4 || config.frames > 32)
      throw new RangeError("frames must be an integer from 4 to 32");
    if (!Number.isInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff)
      throw new RangeError("seed must be an unsigned 32-bit integer");
    if (!Number.isFinite(config.intensity) || config.intensity < 0.5 || config.intensity > 2)
      throw new RangeError("intensity must be between 0.5 and 2");
    if (!Array.isArray(config.palette) || config.palette.length !== 4 ||
        !Array.from(config.palette).every(color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)))
      throw new TypeError("palette must contain four #rrggbb colors, darkest first");
    if (!Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex >= config.frames)
      throw new RangeError("frameIndex must be an integer within the sequence");
  }

  // Effects draw on a 48-unit design grid. Scan conversion at the requested
  // resolution keeps the silhouette crisp, even for subpixel motion.
  function surface(size) {
    const inkMap = new Uint8Array(size * size);
    // Zero is empty; a fifth drawing ink cuts through previous layers.
    const inks = [1, 2, 3, 4, 0];
    const scale = size / 48;
    const toPixel = value => (value + 24) * scale;

    function polygon(points, ink) {
      const corners = points.map(([x, y]) => [toPixel(x), toPixel(y)]);
      const rows = corners.map(point => point[1]);
      const start = Math.max(0, Math.ceil(Math.min(...rows) - 0.5));
      const end = Math.min(size, Math.ceil(Math.max(...rows) - 0.5));
      for (let row = start; row < end; row++) {
        const y = row + 0.5;
        const cuts = [];
        let last = corners[corners.length - 1];
        for (const current of corners) {
          if ((last[1] > y) !== (current[1] > y))
            cuts.push(last[0] + (y - last[1]) * (current[0] - last[0]) / (current[1] - last[1]));
          last = current;
        }
        cuts.sort((a, b) => a - b);
        for (let pair = 0; pair + 1 < cuts.length; pair += 2) {
          const left = Math.max(0, Math.ceil(cuts[pair] - 0.5));
          const right = Math.min(size, Math.ceil(cuts[pair + 1] - 0.5));
          if (right > left) inkMap.fill(inks[ink], row * size + left, row * size + right);
        }
      }
    }

    function dot(x, y, ink) {
      const col = Math.floor(toPixel(x));
      const row = Math.floor(toPixel(y));
      if (col >= 0 && col < size && row >= 0 && row < size)
        inkMap[row * size + col] = inks[ink];
    }

    return { inkMap, polygon, dot };
  }

  function paletteColors(palette) {
    return palette.map(hex => {
      const word = parseInt(hex.slice(1), 16);
      return [word >>> 16, (word >>> 8) & 255, word & 255, 255];
    });
  }

  function indexedPixels(inkMap, colors) {
    const pixels = new Uint8ClampedArray(inkMap.length * 4);
    for (let i = 0; i < inkMap.length; i++) {
      if (inkMap[i]) pixels.set(colors[inkMap[i] - 1], i * 4);
    }
    return pixels;
  }

  // Convolve only the emissive paint. The original ink map still determines
  // every solid pixel, so an isolated dark accent never acquires a halo.
  function diffuseLight(input, size, radius) {
    const pass = new Float32Array(input.length);
    const result = new Float32Array(input.length);
    const divisor = (radius + 1) ** 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        for (let dx = Math.max(-radius, -x); dx <= Math.min(radius, size - x - 1); dx++) {
          pass[i] += input[i + dx] * (radius + 1 - Math.abs(dx)) / divisor;
        }
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        for (let dy = Math.max(-radius, -y); dy <= Math.min(radius, size - y - 1); dy++) {
          result[i] += pass[i + dy * size] * (radius + 1 - Math.abs(dy)) / divisor;
        }
      }
    }
    return result;
  }

  function luminousPixels(inkMap, size, colors) {
    const pixels = new Uint8ClampedArray(inkMap.length * 4);
    const emission = Float32Array.from(inkMap, tag => [0, 0, 0.045, 0.55, 1.00][tag]);
    const near = diffuseLight(emission, size, Math.max(2, Math.round(size / 18)));
    const far = diffuseLight(emission, size, Math.round(size / 7));
    const sample = (x, y) => x < 0 || y < 0 || x >= size || y >= size ? 0 : inkMap[y * size + x];
    // Values below zero give a deep version of the first anchor; values above
    // three make a small incandescent highlight from the final palette stop.
    function tint(i, stop, alpha) {
      const level = Math.round(clamp(stop, -0.85, 3.9) * 16) / 16;
      const lower = Math.floor(level);
      const weight = level - lower;
      const a = colors[clamp(lower, 0, 3)], b = colors[clamp(lower + 1, 0, 3)];
      for (let ch = 0; ch < 3; ch++) {
        const dark = lower < 0 ? a[ch] * 0.29 : a[ch];
        const light = lower >= 3 ? 255 : b[ch];
        pixels[i * 4 + ch] = mix(dark, light, weight);
      }
      pixels[i * 4 + 3] = alpha;
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x, ink = inkMap[i];
        const heat = near[i], spill = far[i];
        if (!ink) {
          const alpha = Math.round(clamp((heat * 1.16 + spill * 0.60 - 0.011) * 1.5) * 208 / 4) * 4;
          if (alpha > 0) tint(i, 0.82 + clamp(heat * 1.95 + spill) * 1.3, alpha);
          continue;
        }
        const upper = sample(x - 1, y) + sample(x, y - 1);
        const lower = sample(x + 1, y) + sample(x, y + 1);
        const bevel = clamp((lower - upper) * 0.09, -0.34, 0.45);
        const reflection = clamp(heat * 1.35 + spill * 0.30) - 0.46;
        const tone = ink === 4 ? 3.02 + heat * 0.6 + bevel * 0.42 :
          ink - 1 + bevel + reflection * (ink === 1 ? 0.77 : 0.72);
        tint(i, tone, 255);
      }
    }
    return pixels;
  }

  function glint(s, x, y, rx, ry, ink) {
    const arm = Math.min(rx, ry) * 0.29;
    s.polygon([[x, y-ry], [x+arm, y-arm], [x+rx, y], [x+arm, y+arm],
      [x, y+ry], [x-arm, y+arm], [x-rx, y], [x-arm, y-arm]], ink);
    s.dot(x, y, ink);
  }

  // Join two parametric edges into a filled strip. The artists' curves are
  // tessellated before scan conversion so exports have no alpha fringes.
  function strip(s, at, start, end, widthAt, ink, segments = 28) {
    if (end <= start) return;
    const outer = [], inner = [];
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const t = mix(start, end, u);
      const [x, y, nx, ny] = at(t);
      const width = widthAt(u, t) * 0.5;
      outer.push([x + nx * width, y + ny * width]);
      inner.push([x - nx * width, y - ny * width]);
    }
    s.polygon(outer.concat(inner.reverse()), ink);
  }

  function plane(x, y, angle, scaleX = 1, scaleY = scaleX) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return ([a, b]) => [x + a * scaleX * c - b * scaleY * s, y + a * scaleX * s + b * scaleY * c];
  }

  // Unit normal follows a cubic centerline. Width and color can then move
  // independently along each ribbon while its two edges remain continuous.
  function bezierRibbon(a, b, c, d) {
    return t => {
      const q = 1 - t;
      const x = q**3*a[0] + 3*q*q*t*b[0] + 3*q*t*t*c[0] + t**3*d[0];
      const y = q**3*a[1] + 3*q*q*t*b[1] + 3*q*t*t*c[1] + t**3*d[1];
      const dx = q*q*(b[0]-a[0]) + 2*q*t*(c[0]-b[0]) + t*t*(d[0]-c[0]);
      const dy = q*q*(b[1]-a[1]) + 2*q*t*(c[1]-b[1]) + t*t*(d[1]-c[1]);
      const length = Math.hypot(dx,dy) || 1;
      return [x,y,-dy/length,dx/length];
    };
  }

  function impact(s, t, power, random) {
    const lean = (random() - 0.5) * 0.6;
    const strength = 0.84 + power * 0.12;
    const expand = 1 - (1 - t) ** 3;
    const burst = t < 0.22 ? mix(0.22, 1, Math.sin(t / 0.22 * Math.PI / 2)) :
      clamp((0.77 - t) / 0.55) ** 0.78;
    const stamp = plane(-1.5 * (1 - expand), 2 - 2.7 * expand, lean, strength * burst, burst);
    const warp = ([x, y]) => {
      const angle = Math.atan2(y,x);
      const reach = clamp(Math.hypot(x,y)/17);
      const stretch = 1 + reach*(0.16*Math.sin(3*angle+12*t) + 0.13*Math.cos(2*angle-9*t));
      return stamp([x*stretch-y*0.21*reach, y*stretch*(0.85 + 0.27*Math.sin(t*8))]);
    };

    // An eight-sided compression shell fractures into plates on alternating
    // beats. The corners remain visible between the jagged central rays.
    if (t > 0.07 && t < 0.76) {
      const age = (t - 0.07) / 0.69;
      const radius = 4 + 15.8 * (1 - (1-age) ** 2.45);
      const expansion = Math.sin(Math.PI * age) ** 0.58;
      const pose = plane(0, 1.0, lean - 0.12, 1.03, 0.82);
      for (let side = 0; side < 8; side++) {
        const angle = (side + 0.5) * tau / 8;
        const left = polar(angle - 0.38, radius), right = polar(angle + 0.38, radius);
        const spread = age * age * (side % 2 ? 3.4 : 1.25);
        const plate = (u, inset) => pose([
          mix(left[0], right[0], u) + Math.cos(angle) * (spread - inset),
          mix(left[1], right[1], u) + Math.sin(angle) * (spread - inset)
        ]);
        const gap = 0.03 + age * 0.30;
        const depth = expansion * (side % 3 ? 3.0 : 4.3);
        s.polygon([plate(gap,0),plate(1-gap,0),plate(0.83-gap,depth),plate(gap+0.09,depth*0.65)],0);
        s.polygon([plate(gap,0),plate(1-gap,0),plate(0.78-gap,depth*0.62),plate(gap+0.05,depth*0.45)],side%3===1?1:2);
        if (side % 3 === 0) s.polygon([plate(gap,0),plate(0.68,0),plate(gap+0.05,0.9)],3);
      }
    }
    // Two shock crescents flatten as they push out past the flash.
    if (t > 0.09 && t < 0.75) {
      const width = 8 + expand * 15;
      const ring = a => [width * Math.cos(a), 3 + (4.3+4.3*t) * Math.sin(a) + Math.cos(a) * 2.3,
        Math.cos(a) * 0.22, Math.sin(a)];
      const pulse = Math.sin(Math.PI * (t - 0.09) / 0.66);
      const erode = clamp((t - 0.38) / 0.37);
      for (const [start, end] of [[0.13,1.42],[1.52,2.84],[3.15,4.80]]) {
        const from=start+erode*0.33, to=end-erode*0.42;
        strip(s, ring, from, to, u => Math.sin(Math.PI*u) * 3.6*pulse, 0);
        strip(s, ring, from+0.09, to, u => Math.sin(Math.PI*u) * 2.4*pulse, start<3?2:1);
      }
    }
    // Fracture directions and launch times are authored in opposing groups.
    // Their faceted sides flip as they tumble, distinct from radial sparks.
    const pieces = [[-2.57,20,3.5],[-2.23,18,2.1],[-1.18,20,3.2],[-0.72,17,2.2],
      [-0.30,21,3.7],[0.91,16,2.7],[2.32,17,3.1],[2.76,20,2.2]];
    for (let i = 0; i < pieces.length; i++) {
      const [a, reach, weight] = pieces[i];
      const direction = a + lean + (random() - 0.5) * 0.22;
      const spin = (random() - 0.5) * 4;
      const delay = 0.07 + random() * 0.22;
      const life = (t - delay) / (0.72 + random() * 0.26);
      if (life <= 0 || life >= 1 || (i === 7 && power < 0.9)) continue;
      const progress = 1 - (1 - life) ** 2;
      const [x, y] = polar(direction, 5 + progress * (reach - 5));
      const radius = weight * Math.min(life * 6, 1) * (1 - life ** 2.25) * strength;
      const local = plane(x, y + 2.8 * life ** 2, direction + spin * life, radius);
      s.polygon([[-1.55,0], [-0.46,-0.84],[0.78,-0.63],[1.20,-0.14],
        [0.29,0.96],[-0.62,0.70]].map(local), 0);
      s.polygon([[-1.55,0], [-0.46,-0.84],[0.78,-0.63],[0.16,0.27]].map(local), i % 3 ? 2 : 1);
      s.polygon([[0.16,0.27],[0.78,-0.63],[1.20,-0.14],[0.29,0.96]].map(local), i % 3 ? 1 : 2);
      if (life < 0.64) s.dot(...local([-0.24,-0.5]), 3);
    }
    if (burst > 0.02) {
      // Separate planes break the flash into recognisable interlocking facets.
      const outer = [[-20,-8],[-9,-5],[-13,-11],[-5,-8],[-9,-19],[-1,-10],
        [3,-15],[3,-6],[17,-15],[11,-5],[19,-6],[10,0],[22,4],[8,5],
        [12,12],[3,8],[1,16],[-2,8],[-11,13],[-7,5],[-20,7],[-10,1],[-15,0],[-8,-2]];
      s.polygon(outer.map(warp), 0);
      s.polygon([[-18,-8],[-5,-3],[-9,-12],[-3,-8],[-8,-18],[0,-9],[2,-13],[2,-4],
        [15,-13],[8,-3],[16,-5],[8,1],[18,3],[6,4],[9,9],[2,6],[1,13],[-2,6],
        [-9,11],[-5,3],[-17,6],[-6,0]].map(warp), 1);
      s.polygon([[-16,-7],[-2,-2],[-6,-12],[1,-5],[1,-1],[12,-9],[6,-2],[9,-2],
        [4,2],[13,3],[3,4],[3,8],[-1,4],[-8,8],[-4,2],[-12,4],[-2,0]].map(warp), 2);
      s.polygon([[-10,-4],[-1,-1],[-3,-7],[1,-2],[6,-5],[3,0],[8,2],
        [2,2],[0,6],[-1,2],[-6,4],[-3,1]].map(warp), 3);
      if (t < 0.35) {
        s.polygon([[-2,0],[1,-4],[4,-1],[1,2]].map(warp), 3);
        s.polygon([[1,-4],[4,-1],[5,-2],[2,-5]].map(warp), 2);
      }
    }
    if (t > 0.69) {
      const [x,y] = polar(lean - 1.15, 15.5 + t * 4);
      glint(s, x, y, 1 + 3*(1-t), 1 + 6*(1-t), 2);
    }
  }

  function slash(s, t, power, random) {
    const tilt = -0.20 + (random() - 0.5) * 0.42;
    const elbow = 0.94 + random() * 0.12;
    const turn = plane(2, 1, tilt);
    // The long arc turns through 239 degrees. A thick convex lip and an
    // independently peeling inner ribbon leave a deep, hollow crescent.
    function blade(u, depth) {
      const a = mix(1.81, 6.27, u);
      const bend = Math.sin(Math.PI * u);
      const recoil = Math.sin(t * 6.1 + u * 4.0);
      const fold = depth > 3 ? Math.sin(u*6.6-t*6.4) * Math.min(depth*0.22, 2.2) : 0;
      return turn([(19.0 - depth + fold) * Math.cos(a) - bend * (1.6 + recoil * 1.2),
        (17.7 * elbow - depth) * Math.sin(a) + bend * (0.4 + recoil * 0.95)]);
    }
    function ribbon(from, to, near, far, ink) {
      if (from >= to) return;
      const outside = [], inside = [];
      for (let j = 0; j <= 36; j++) {
        const v = j / 36, u = mix(from, to, v);
        outside.push(blade(u, near(v,u)));
        inside.push(blade(u, far(v,u)));
      }
      s.polygon(outside.concat(inside.reverse()), ink);
    }
    const head = 0.10 + 0.90 * (1 - (1 - clamp(t / 0.63)) ** 2.05);
    const tail = 0.965 * clamp((t-0.31)/0.69) ** 1.45;
    const force = (0.9 + power * 0.13) * (1 - 0.5 * t);
    const bulge = v => Math.sin(Math.PI * v) ** 0.67;
    // Values specify inset from the common outer edge.
    ribbon(tail, head, v => -2.0*bulge(v)*force, v => 9.0*bulge(v)*force, 0);
    ribbon(tail, head, v => -1.9*bulge(v)*force, v => 7.3*bulge(v)*force, 1);
    ribbon(tail+0.01, head, v => -1.8*bulge(v)*force, v => 4.0*bulge(v)*force, 2);
    ribbon(tail+0.035, head, v => -1.6*bulge(v)*force, v => 0.20*bulge(v)*force, 3);
    ribbon(tail+0.11, head-0.045, v => 1.2+8.5*bulge(v)*force,
      v => 1.2+12.5*bulge(v)*force, 1);
    ribbon(tail+0.16, head-0.09, v => 2.9+8.0*bulge(v)*force,
      v => 2.9+9.9*bulge(v)*force, 2);
    // Slivers inside and outside the main arc retire at different times.
    // The contracting gaps keep the slash from reading as a solid ring.
    if (head > 0.31) {
      ribbon(tail + 0.07, head - 0.19, v => -2.8 - 1.6*bulge(v),
        v => -2.8 - 3.1*bulge(v), 1);
      ribbon(tail + 0.17, head - 0.23, v => 7.3 + 5.3*bulge(v),
        v => 7.3 + 7.1*bulge(v), 2);
      const facet = clamp(head * 0.68 + Math.sin(t*5.7)*0.05,tail,head);
      const shine = blade(facet,-0.8);
      glint(s, shine[0], shine[1], 1.7, 2.7, 3);
    }
    const [x, y] = blade(head, 0.0);
    const light = 1.1 + 3.2 * Math.sin(Math.PI * clamp(t / 0.81));
    const forward = blade(head+0.01,0);
    const tangent = Math.atan2(forward[1]-y,forward[0]-x);
    const bladeTip = plane(x,y,tangent);
    const edge = Math.sin(Math.PI*clamp(t/0.88));
    if (edge > 0.14) {
      // At the leading edge two chisel-shaped slivers open and the reflected
      // glint travels down the fork, rather than staying fixed to one pixel.
      s.polygon([[-4,0],[0,-2],[5.6*edge,-3.6*edge],[2.5,0],[-1.6,2.3]].map(bladeTip),1);
      s.polygon([[-4,0],[0,-2],[5.6*edge,-3.6*edge],[0,-0.2]].map(bladeTip),2);
      s.polygon([[0,0],[2,1],[4*edge,3.9*edge],[0.6,2.1],[-2,1.5]].map(bladeTip),2);
    }
    glint(s, x, y, light, light*1.15, t < 0.79 ? 3 : 2);
    for (let i = 0; i < 6; i++) {
      const mark = 0.15 + random() * 0.69, offset = random();
      const life = (t - mark * 0.47 - 0.14) / 0.43;
      if (life <= 0 || life >= 1) continue;
      const extent = Math.sin(Math.PI * life) * 0.05;
      const depth = 5 + 7 * offset + 2 * life;
      ribbon(mark, mark+extent, () => depth, v => depth + bulge(v)*(1.2+offset), i%2 + 1);
    }
  }


  function embers(s, t, power, random) {
    const phase = tau*t + random()*tau;
    const stretch = 0.89 + 0.11*power;
    const lift = 0.93 + 0.07*power;
    // Distortion anchors the coals while the two sides of the fire curl at
    // different rates. The negative wedges between forks survive at 32 px.
    function flame([x,y]) {
      const h = clamp((18-y)/37);
      const wave = 3.4*Math.sin(phase-h*4.7) + 2.0*Math.sin(phase*2+h*3.8+x*0.15);
      return [x*stretch + wave*h, 18+(y-18)*lift + 2.8*h*Math.sin(phase*2+x*0.19+h*3)];
    }
    function fill(points, ink) { s.polygon(points.map(flame), ink); }
    // Three rising tongues share one hot bed. Their separate spines braid
    // past each other and expose windows all the way to the background.
    function tongue(controls, width, twist, peak) {
      const path = bezierRibbon(...controls.map(flame));
      const edge = offset => u => {
        const [x,y,nx,ny] = path(u);
        const bend = offset * Math.sin(u*Math.PI) * (0.8+0.2*Math.sin(phase+u*5+twist));
        return [x+nx*bend,y+ny*bend,nx,ny];
      };
      const profile = u => width * (1 - u) ** 0.42 * (0.32 + 0.92 * Math.sin(Math.PI*u)**0.72);
      strip(s,path,0,1,profile,0,34);
      strip(s,edge(-width*0.065),0.02,1,(v,u)=>profile(u)*0.79,1,34);
      strip(s,edge(-width*0.19),0.10,peak,(v,u)=>profile(u)*Math.sin(Math.PI*v)**0.55*0.43,2,30);
    }
    const wind = Math.sin(phase), pulse = Math.sin(2*phase+0.7);
    tongue([[-3,16],[-20,9],[-17,-1],[-10+wind*4,-11+pulse*3]],8.7,1.1,0.9);
    tongue([[5,16],[21,5],[4,-7],[14-wind*4,-15]],9.4,4.1,0.85);
    tongue([[-1,16],[-15,0],[14,-7],[2+wind*5,-21+pulse*2]],11.8,2.4,0.91);
    // A narrow hooked cap twists sideways as material leaves the central flame.
    fill([[0,-9],[3,-12],[4,-15],[3,-18],[0,-21],[4,-19],[7,-16],[6,-13],[3,-10]],1);
    fill([[1,-10],[3,-13],[4,-16],[6,-16],[5,-13],[3,-11]],2);
    fill([[-12,10],[-9,12],[-7,11],[-8,6],[-5,7],[-1,11],[2,11],[5,6],
      [8,3],[6,9],[8,10],[11,7],[10,13],[6,16],[0,18],[-6,17],[-11,14]],1);
    fill([[-10,11],[-7,14],[-4,13],[-6,9],[-5,6],[-2,10],[1,11],[4,8],
      [7,5],[5,11],[8,10],[6,14],[2,16],[-3,17],[-7,15]],2);
    fill([[-5,13],[-2,14],[0,12],[0,9],[2,7],[2,11],[4,11],[6,9],
      [4,14],[1,16],[-3,15]],3);
    // A hot detached curl peels off beside the central tongue; its thinning
    // tip bends in the opposite direction to the plume. An inner ember
    // changes from a folded crescent into a sliver over the loop.
    for (const [side, shift] of [[-1,0.14],[1,0.65]]) {
      const age = (t + shift + (phase - tau*t)/tau) % 1;
      const liftOff = Math.sin(age*Math.PI);
      const at = u => {
        const a = mix(0.78,3.83,u) + Math.sin(phase)*0.18;
        return [side*(9.6 + 2.9*Math.cos(a)) + Math.sin(phase-u*2)*1.3,
          -2.5 - 14*age - 5.7*u + 2.1*Math.sin(a),
          Math.cos(a), Math.sin(a)];
      };
      strip(s,at,0.04,0.98,u=>3.5*liftOff*Math.sin(Math.PI*u)**0.72,1,20);
      strip(s,at,0.13,0.90,u=>1.7*liftOff*Math.sin(Math.PI*u),2,20);
    }
    fill([[-4,9],[-4,5],[-1,2],[1,0],[2,-3],[3,-1],[2,2],[-1,4],[-2,6]],2);
    for (let i=0; i<6; i++) {
      const offset = random(), side = i%2 ? -1 : 1;
      const age = (t+offset)%1;
      if (age < 0.07 || age > 0.92 || (power < 0.8 && i > 3)) continue;
      const x = side*(8 + 4*Math.sin(offset*tau + age*4)) + age*3;
      const y = 0.3 - age*23;
      const zoom = 0.3 + Math.sin(age*Math.PI)*0.8;
      const ember = plane(x,y,0.27*Math.sin(phase+offset),zoom);
      s.polygon([[-1,2],[-1.7,-0.2],[0,-2],[1,-4],[1.4,-1],[0.3,0.8]].map(ember), i%2+1);
      if (age < 0.6) s.dot(...ember([0,0]), 2);
    }
    // A low bed of coals has a broken dark contour and small hot facets.
    fill([[-14,16],[-10,14],[-6,15],[-4,17],[1,16],[5,17],[9,14],[12,14],[10,17],
      [5,19],[1,19],[-1,18],[-7,19],[-11,18]],0);
    fill([[-12,16],[-9,15],[-6,16],[-8,17]],2);
    fill([[-5,17],[-1,16],[2,17],[0,18]],3);
    fill([[4,17],[7,16],[9,15],[8,17],[5,18]],1);
  }

  function portal(s, t, power, random) {
    const phase = t*tau, offset = random()*tau;
    const tilt = -0.47 + (random()-0.5)*0.22;
    const turn = plane(0.3,0,tilt);
    const strength = 0.85 + 0.15*power;
    // Centerline and normal for the oblique, faceted aperture. A displaced
    // rear lip remains visible behind the left edge of the front face.
    function ring(radius, dx=0, dy=0) {
      return a => {
        const waves = Math.sin(3*a-phase+offset)*0.085 + Math.sin(2*a+phase+offset)*0.06;
        const r = radius + waves;
        const [x,y] = turn([r*13.0*Math.cos(a)+dx,r*16.1*Math.sin(a)+dy]);
        const nx = Math.cos(a)/13, ny = Math.sin(a)/16.1;
        const n = Math.hypot(nx,ny);
        return [x,y,(nx*Math.cos(tilt)-ny*Math.sin(tilt))/n,
          (nx*Math.sin(tilt)+ny*Math.cos(tilt))/n];
      };
    }
    const rear = ring(1.00,-3.8,2.25), rim = ring(1);
    // A separate orbital plane is behind the event horizon at its upper edge
    // and in front at its lower edge. Thin trails leave the opening readable.
    const orbit = a => {
      const lean = -0.37 + 0.08*Math.sin(phase+offset);
      const ca = Math.cos(a), sa = Math.sin(a), c = Math.cos(lean), sn = Math.sin(lean);
      const x = 19.0*ca, y = 6.3*sa;
      const nx = ca/19.0, ny = sa/6.3, length = Math.hypot(nx,ny);
      return [x*c-y*sn,y*c+x*sn+1.1,(nx*c-ny*sn)/length,(ny*c+nx*sn)/length];
    };
    strip(s,orbit,3.2,6.18,v=>2.2*Math.sin(Math.PI*v)**0.7,0,32);
    strip(s,orbit,3.4,5.95,v=>1.1*Math.sin(Math.PI*v),1,28);
    strip(s,rear,0,tau,()=>5.1*strength,0,64);
    strip(s,rear,1.47,4.63,u=>2.4*Math.sin(u*Math.PI)**0.55,1,32);
    // Striations wrap from the displaced far rim to the front face.
    for (let k = 0; k < 6; k++) {
      const a = 1.73 + k * 0.47 + 0.11*Math.sin(phase+offset+k);
      const left = rear(a), right = ring(1.04)(a-0.075);
      const top = rear(a+0.15), bottom = ring(1.04)(a+0.045);
      s.polygon([left.slice(0,2),right.slice(0,2),bottom.slice(0,2),top.slice(0,2)],k%3 ? 1 : 2);
    }
    strip(s,rim,0,tau,()=>4.7*strength,0,64);
    // Sweeping inner arms tighten into a hollow, off-center whorl.
    function spiral(start, radius, drift) {
      return u => {
        const a = start + 4.05*u + Math.sin(u*4.7 + phase)*0.14;
        const r = mix(radius,0.13,u**0.82) + 0.055*Math.sin(phase-u*5)*Math.sin(Math.PI*u);
        const [x,y] = turn([r*12.8*Math.cos(a)+drift*u,r*15.6*Math.sin(a)+u*1.8]);
        const normal = a+tilt;
        return [x,y,Math.cos(normal),Math.sin(normal)];
      };
    }
    for (let arm=0; arm<2; arm++) {
      const a = offset + phase + arm*Math.PI;
      const current = spiral(a,0.96,2.1);
      strip(s,current,0,1,u=>(1-u)**0.55*(3.8+Math.sin(u*3.6)),0,40);
      strip(s,current,0,0.89,u=>(1-u)**0.65*(2.15+Math.sin(u*3.2)),1,40);
      strip(s,current,0.07,0.48,u=>Math.sin(u*Math.PI)*1.7,2,26);
      strip(s,current,0.39,0.79,u=>Math.sin(u*Math.PI)*1.35,2,22);
    }
    // Dragon-tail arcs sweep out past the aperture and fold back into the
    // near lip; their wide shoulders are structurally different to a ring.
    for (let i=0; i<3; i++) {
      const lead = phase + offset + i*tau/3;
      const arc = (u, depth) => {
        const angle = lead - 2.25 + 2.25*u;
        const bend = (1-u)**2 * (0.4 + 0.1*Math.sin(lead));
        const radius = 1+bend+depth;
        const [x,y] = ring(radius)(angle);
        return [x,y];
      };
      const blade = (edge, inset, from, until, ink) => {
        const outer=[], inner=[];
        for (let j=0;j<=24;j++) {
          const v = j/24, u=mix(from,until,v);
          const shoulder = Math.sin(Math.PI*v)**0.62 * strength;
          outer.push(arc(u,edge*shoulder));
          inner.push(arc(u,inset*shoulder));
        }
        s.polygon(outer.concat(inner.reverse()),ink);
      };
      blade(0.14,-0.23,0,1,1);
      blade(0.12,-0.12,0.13,1,2);
      blade(0.09,-0.025,0.46,0.98,3);
      const [x,y] = arc(0.76,0.04);
      if (i===0) glint(s,x,y,2.2,3.3,3);
    }
    for (let i=0; i<5; i++) {
      const a = offset+random()*tau, age=(t+random())%1;
      if (age < 0.12 || age > 0.88) continue;
      const [x,y] = ring(1.52-age*0.34)(a+age);
      glint(s,x,y,0.8+0.5*age,1.5+age,age<0.5?1:2);
    }
    // Opposed fragments describe a tilted orbit as they swing into the light.
    for (let i = 0; i < 2; i++) {
      const a = phase + offset + i*Math.PI;
      const [x,y] = ring(1.23)(a);
      const facet = 0.70 + 0.23*Math.sin(a);
      crystal(s,plane(x,y,a+tilt+0.74,facet),3.0,1.65);
    }
    strip(s,orbit,-0.10,1.36,v=>2.35*Math.sin(Math.PI*v)**0.65,1,22);
    strip(s,orbit,1.51,3.16,v=>1.9*Math.sin(Math.PI*v)**0.7,1,22);
    strip(s,orbit,0.20,1.04,v=>1.45*Math.sin(Math.PI*v),2,18);
    const satellite = orbit(phase+offset);
    crystal(s,plane(satellite[0],satellite[1],phase+offset+0.62),2.25,1.24);
  }


  // A lozenge cut into four planes. At native scale the brightest facet is
  // one continuous group of pixels rather than a noisy perimeter.
  function crystal(s, transform, length, radius) {
    const tip = [length, 0], back = [-length * 0.73, 0];
    const high = [-length * 0.13, -radius], low = [length * 0.02, radius];
    const ridge = [length * 0.19, -radius * 0.14];
    s.polygon([back, high, tip, low].map(transform), 0);
    s.polygon([back, high, ridge].map(transform), 2);
    s.polygon([ridge, high, tip].map(transform), 3);
    s.polygon([back, ridge, low].map(transform), 1);
    s.polygon([ridge, tip, low].map(transform), 2);
  }

  function starfall(s, t, power, random) {
    const twist = (random() - 0.5) * 0.36;
    const strength = 0.84 + 0.18 * power;
    const fall = clamp(t / 0.48);
    const eased = 0.24 * fall + 0.76 * fall * fall;
    const targetX = 4.2 + (random() - 0.5) * 2, targetY = 7.1;
    const headX = mix(-9.7, targetX, eased) + Math.sin(fall * Math.PI) * 1.35;
    const headY = mix(-8.7, targetY, eased);
    const angle = 0.67 + fall * 0.12 + twist * 0.57;
    const plume = plane(headX, headY, angle);
    const strike = clamp((t - 0.41) / 0.59);

    // A pair of curled streamers wraps around the incoming prism. Their
    // overlapping centers exchange depth as the projectile descends.
    if (t < 0.76) {
      const recoil = clamp((t - 0.49) / 0.27);
      const runway = Math.min((headX + 22.5)/Math.cos(angle), (headY + 21.7)/Math.sin(angle));
      const tailLength = Math.min(17 + 18 * fall, runway * 0.87);
      const shorten = 1 - recoil ** 1.12;
      const stem = (u, offset) => {
        const drift = Math.sin(u * 5.5 + fall * 4.0 + twist) * (1.6 + u * 2.4);
        return plume([-tailLength * u * shorten, drift * u + offset]);
      };
      function trail(side, width, ink, from = 0, end = 1) {
        const upper = [], lower = [];
        for (let j = 0; j <= 26; j++) {
          const v = j / 26, u = mix(from, end, v);
          const coil = side * Math.sin(Math.PI * u) ** 0.55 *
            (3.7 + u * 4.1 + 2.05 * Math.sin(u * 5.4 - fall * 5.2 + twist));
          const thickness = Math.sin(Math.PI * v) ** 0.69 * width * shorten * strength;
          upper.push(stem(u, coil - thickness));
          lower.push(stem(u, coil + thickness));
        }
        s.polygon(upper.concat(lower.reverse()), ink);
      }
      trail(-1, 3.05, 0, 0.02, 0.98);
      trail(-1.12, 1.74, 1, 0.04, 0.91);
      trail(-1.26, 0.55, 2, 0.30, 0.74);
      trail(0, 1.53, 0, 0.11, 0.99);
      trail(0.01, 0.70, 1, 0.23, 0.84);
      trail(1, 2.47, 0, 0, 0.97);
      trail(1.10, 1.66, 2, 0.03, 0.92);
      trail(1.20, 0.48, 3, 0.19, 0.55);
      if (t < 0.52) {
        const tipLength = 5.9 + fall * 1.6;
        crystal(s, plume, tipLength, (4.0 + 0.8 * fall) * strength);
        const shine = plume([0.65, -1.1]);
        glint(s, shine[0], shine[1], 2.9, 3.8, 3);
        // Parallel mineral splinters travel with the star like broken fins.
        for (const [side, delay] of [[-1,0.15],[1,0.48]]) {
          const place = plume([-5.5 - 5.5 * delay, side * (5 + Math.sin(fall * 5 + delay))]);
          crystal(s, plane(...place, angle + side * 0.19), 4.2, 1.35);
        }
      }
    }

    if (strike > 0) {
      const growth = Math.sin(Math.PI * Math.min(1, strike / 0.22) / 2);
      const flash = growth * clamp((0.83 - strike) / 0.63);
      const radius = 3 + 16.7 * (1 - (1 - strike) ** 2.3);
      // Delayed waves sweep around the contact patch; the forward crescent
      // folds upwards at its tip while the ground ring stays horizontal.
      if (strike > 0.09 && strike < 0.91) {
        const age = (strike - 0.09) / 0.82;
        const ground = a => [targetX + radius * Math.cos(a), targetY + 4 +
          radius * 0.31 * Math.sin(a) + Math.cos(a) * 1.9, Math.cos(a) * 0.38, Math.sin(a)];
        const swell = Math.sin(Math.PI * age) ** 0.64 * strength;
        for (const [from, to] of [[0.17,1.39],[1.49,3.01],[3.28,4.94]]) {
          strip(s, ground, from + age * 0.23, to, v => Math.sin(Math.PI * v) * 4.0 * swell, 0);
          strip(s, ground, from + 0.26, to - age * 0.22, v => Math.sin(Math.PI * v) * 2.1 * swell, 2);
        }
        const air = a => [targetX - 1 + radius * 0.93 * Math.cos(a),
          targetY - 1.5 + radius * 0.57 * Math.sin(a) - Math.cos(a) * 5,
          Math.cos(a) * 0.77, Math.sin(a)];
        const start = 0.30 + age * 0.8, end = Math.min(4.20, 1.1 + age * 7);
        strip(s, air, start, end, v => Math.sin(Math.PI * v) * 3.4 * swell, 1);
        strip(s, air, start+0.13, end, v => Math.sin(Math.PI * v) * 1.45 * swell, 3);
      }
      // Two adjacent facets on each ray give the star an embossed center.
      const star = plane(targetX, targetY, -0.38 + twist, flash * strength);
      if (flash > 0.02) {
        const tips = [[-2,-17],[3,-5],[13,-15],[6,-3],[20,0],[4,2.8],[12,10],[3,4],
          [0,15],[-3,5],[-13,10],[-6,2],[-21,1],[-7,-2],[-16,-14],[-5,-6]];
        s.polygon(tips.map(star), 0);
        const hub = [0,0];
        for (let j = 0; j < tips.length; j += 2) {
          const ray = tips[j], next = tips[(j + 1) % tips.length], prev = tips[(j + tips.length - 1) % tips.length];
          s.polygon([hub,prev,ray].map(star), j % 4 ? 1 : 2);
          s.polygon([hub,ray,next].map(star), j % 4 ? 2 : 1);
        }
        s.polygon([[-0.5,-9],[1.2,-2.5],[4,-5],[1.9,-1.3],[8,0.2],[1.7,1.4],
          [0,6],[-1.2,1.8],[-6,0.4],[-1.5,-0.8],[-5,-4],[-1.3,-2.4]].map(star), 3);
      }
      // Shards are ejected in two fan-shaped groups, with a second smaller
      // crystal following a few of their leading edges.
      for (let i = 0; i < 9; i++) {
        const a = -2.94 + i * 0.39 + (random() - 0.5) * 0.2;
        const delay = 0.06 + random() * 0.19;
        const age = clamp((strike - delay) / 0.79);
        const flight = 11 + random() * 14;
        if (age <= 0 || age >= 1) continue;
        const d = 4 + flight * (1 - (1 - age) ** 2);
        const x = targetX + Math.cos(a) * d, y = targetY + Math.sin(a) * d + age * age * 5;
        const size = Math.min(age * 6, 1) * (1 - age ** 1.9) * strength;
        crystal(s, plane(x, y, a + age * (i % 2 ? 1 : -1), size), i % 3 ? 2.9 : 4.3, 1.75);
        if (i % 3 === 0 && age < 0.65) {
          const tail = plane(x - Math.cos(a)*3.7, y - Math.sin(a)*3.7, a, size);
          s.polygon([[-1.5,0],[0,-0.8],[1.6,0],[0,0.8]].map(tail), 2);
        }
      }
      if (strike > 0.64) {
        glint(s, targetX + 0.7, targetY + 1.0, 1 + 5*(1-strike), 1 + 7*(1-strike), 3);
      }
    }
  }

  const painters = { impact, slash, embers, portal, starfall };

  function renderFrame(config, frameIndex) {
    validate(config, frameIndex);
    const { effect, size, palette, seed, frames, intensity } = config;
    const loop = effect === "portal" || effect === "embers";
    const phase = frameIndex / (loop ? frames : frames - 1);
    const s = surface(size);
    painters[effect](s, phase, intensity, randomSequence(seed));
    const colors = paletteColors(palette);
    return config.finish === "luminous" ? luminousPixels(s.inkMap, size, colors) : indexedPixels(s.inkMap, colors);
  }

  return Object.freeze({ renderFrame });
});
