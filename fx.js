/* Dotflare · seeded, indexed-color pixel effects. No DOM or canvas required. */
(function expose(factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else globalThis.Dotflare = factory();
})(function makeDotflare() {
  "use strict";

  const tau = Math.PI * 2;
  const effects = ["impact", "slash", "embers", "portal"];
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
  function surface(size, palette) {
    const pixels = new Uint8ClampedArray(size * size * 4);
    const colors = palette.map(hex => {
      const word = parseInt(hex.slice(1), 16);
      return [word >>> 16, (word >>> 8) & 255, word & 255, 255];
    });
    colors.push([0, 0, 0, 0]); // A cutout through previously drawn layers.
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
          for (let x = left; x < right; x++) pixels.set(colors[ink], (row * size + x) * 4);
        }
      }
    }

    function dot(x, y, ink) {
      const col = Math.floor(toPixel(x));
      const row = Math.floor(toPixel(y));
      if (col >= 0 && col < size && row >= 0 && row < size)
        pixels.set(colors[ink], (row * size + col) * 4);
    }

    return { pixels, polygon, dot };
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

  function impact(s, t, power, random) {
    const lean = (random() - 0.5) * 0.6;
    const strength = 0.84 + power * 0.12;
    const expand = 1 - (1 - t) ** 3;
    const burst = t < 0.22 ? mix(0.22, 1, Math.sin(t / 0.22 * Math.PI / 2)) :
      clamp((0.77 - t) / 0.55) ** 0.78;
    const warp = plane(0, 1, lean, strength * burst, burst);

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
      const a = mix(1.87, 6.04, u);
      const bend = Math.sin(Math.PI * u);
      return turn([(19.0 - depth) * Math.cos(a) - bend * 0.6,
        (18.5 * elbow - depth) * Math.sin(a) + bend * 0.4]);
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
    const [x, y] = blade(head, 0.0);
    const light = 1.1 + 4.2 * Math.sin(Math.PI * clamp(t / 0.81));
    glint(s, x, y, light, light*1.48, t < 0.79 ? 3 : 2);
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
    const hull = [[-12,13],[-14,8],[-14,2],[-16,-3],[-11,0],[-9,4],[-8,0],
      [-8,-5],[-4,-9],[-5,-15],[-1,-19],[4,-21],[2,-17],[2,-13],[7,-10],
      [8,-5],[6,-1],[11,-5],[12,-10],[15,-13],[14,-7],[16,-3],[15,2],
      [12,6],[12,9],[13,7],[13,12],[9,16],[4,18],[-4,18],[-9,16]];
    fill(hull, 0);
    fill([[-11,14],[-13,9],[-12,4],[-14,-1],[-10,2],[-8,7],[-6,4],[-6,-2],
      [-4,-6],[-1,-9],[-3,-14],[1,-18],[4,-21],[0,-15],[2,-11],[6,-8],
      [7,-4],[4,2],[7,1],[12,-3],[13,-8],[14,-10],[13,-5],[15,-2],[14,2],
      [10,7],[10,11],[8,15],[3,17],[-3,17]], 1);
    fill([[-8,13],[-10,9],[-9,6],[-8,10],[-6,11],[-4,7],[-4,3],[-2,0],[2,-3],
      [3,-6],[1,-9],[5,-7],[6,-4],[4,0],[1,3],[0,6],[2,8],[6,6],[9,2],
      [10,1],[9,5],[7,10],[8,11],[6,14],[2,16],[-3,16]], 2);
    fill([[-6,13],[-6,10],[-4,12],[-2,12],[-1,10],[-2,7],[0,4],[2,3],[0,6],
      [2,9],[2,11],[5,10],[6,8],[6,11],[4,14],[1,16],[-3,15]], 3);
    // One deep window through the curled flame and two detached tongues.
    fill([[-8,4],[-7,6],[-8,9],[-10,8],[-10,6],[-9,8]], 4);
    fill([[8,0],[10,-3],[11,-6],[11,-3],[10,0],[8,2]], 4);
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
    const tilt = -0.32 + (random()-0.5)*0.28;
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
    const rear = ring(1.00,-3.0,1.5), rim = ring(1);
    strip(s,rear,0,tau,()=>5.1*strength,0,64);
    strip(s,rear,1.47,4.63,u=>2.4*Math.sin(u*Math.PI)**0.55,1,32);
    strip(s,rim,0,tau,()=>4.7*strength,0,64);
    // Sweeping inner arms tighten into a hollow, off-center whorl.
    function spiral(start, radius, drift) {
      return u => {
        const a = start + 3.7*u;
        const r = mix(radius,0.13,u**0.82);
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
  }


  const painters = { impact, slash, embers, portal };

  function renderFrame(config, frameIndex) {
    validate(config, frameIndex);
    const { effect, size, palette, seed, frames, intensity } = config;
    const loop = effect === "portal" || effect === "embers";
    const phase = frameIndex / (loop ? frames : frames - 1);
    const s = surface(size, palette);
    painters[effect](s, phase, intensity, randomSequence(seed));
    return s.pixels;
  }

  return Object.freeze({ renderFrame });
});
