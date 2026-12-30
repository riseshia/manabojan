// 卓・牌・影を描く WebGL2 レンダラー。牌の向きと状態だけを受け取り、解説の内容は知らない。
const TW = 1, TH = 1.35, TT = 0.74;
const HAND_SCALE = 1.2;
const PATTERN = 0.80; // 図柄SVGは300x400いっぱいに描かれているので、牌の余白を作るために縮める
const FILES = { m: 'Man', p: 'Pin', s: 'Sou', z: ['', 'Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun'] };
const tileUrl = t => `../assets/tiles/${t[1] === 'z' ? FILES.z[t[0]] : t[0] === '0' ? FILES[t[1]] + '5-Dora' : FILES[t[1]] + t[0]}.svg`;

const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const chain = (...m) => m.reduce((a, b) => mul(a, b));
const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const scale = s => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lookAt = (eye, at, up) => {
  const z = norm(eye.map((e, i) => e - at[i])), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
};
const perspective = (tan, aspect, n, f) => new Float32Array([1 / tan / aspect, 0, 0, 0, 0, 1 / tan, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
const ortho = (r, n, f) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]);

let seed = 7;
const jitter = amount => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - .5) * 2 * amount; };

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
layout(location=2) in mat4 aModel; layout(location=6) in vec4 aData;
uniform mat4 uVP;
out vec3 vPos, vNor, vLocal, vLocalNor; flat out vec4 vData;
void main() {
  vec4 w = aModel * vec4(aPos, 1.);
  vPos = w.xyz; vNor = mat3(aModel) * aNor; vLocal = aPos; vLocalNor = aNor; vData = aData;
  gl_Position = uVP * w;
}`;

const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow; precision highp sampler2DArray;
in vec3 vPos, vNor, vLocal, vLocalNor; flat in vec4 vData;
uniform int uMat; uniform vec3 uEye, uLight; uniform mat4 uLightVP; uniform vec3 uHalf;
uniform sampler2DShadow uShadow; uniform sampler2DArray uTiles; uniform sampler2D uPanel;
out vec4 frag;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.1) * .27 + noise(p * 4.3) * .15 + noise(p * 8.7) * .08; }

float shadow(vec3 n) {
  vec4 s = uLightVP * vec4(vPos + n * .035, 1.);
  vec3 p = s.xyz * .5 + .5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) return 1.;
  float sum = 0.;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) sum += texture(uShadow, vec3(p.xy + vec2(x, y) * .0017, p.z - .0009));
  return sum / 25.;
}
// 卓の真上に吊られた四角い照明の映り込み
vec3 env(vec3 d, float rough) {
  vec3 room = mix(vec3(.05, .045, .04), vec3(.20, .19, .18), smoothstep(-.2, 1., d.y));
  if (d.y < .05) return room;
  vec2 q = abs(d.xz / d.y - vec2(-.35, .1));
  float box = (1. - smoothstep(.62 - rough, .62 + rough, q.x)) * (1. - smoothstep(.34 - rough, .34 + rough, q.y));
  return room + vec3(1., .95, .86) * box * 4.;
}

void main() {
  vec3 N = normalize(vNor), V = normalize(uEye - vPos), L = uLight;
  vec3 base = vec3(.5), glow = vec3(0.); float spec = 1., rough = .25;
  if (uMat == 0) {
    float seam = -uHalf.y + uHalf.y * 2. * .40;
    vec3 ivory = vec3(.885, .860, .785), back = vec3(.56, .235, .036);
    float aa = fwidth(vLocal.y) + .004;
    base = mix(back, ivory, smoothstep(seam - aa, seam + aa, vLocal.y));
    base *= 1. - .25 * (1. - smoothstep(0., .018 + aa, abs(vLocal.y - seam)));
    if (vData.x >= 0. && vLocalNor.y > .5) {
      vec2 uv = vec2(vLocal.x / uHalf.x, vLocal.z / uHalf.z) * .5 + .5;
      vec4 t = texture(uTiles, vec3(uv, vData.x));
      base = pow(max(t.rgb + pow(base, vec3(1. / 2.2)) * (1. - t.a), 0.), vec3(2.2));
    }
    rough = .22;
  } else if (uMat == 1) {
    float fiber = hash(floor(vPos.xz * 55.)) * .5 + noise(vPos.xz * vec2(26., 31.)) * .5;
    float cloud = fbm(vPos.xz * .42);
    base = vec3(.010, .102, .100) * (.76 + .28 * fiber + .30 * cloud);
    N = normalize(N + vec3(noise(vPos.xz * 34.) - .5, 0., noise(vPos.zx * 34. + 9.) - .5) * .28);
    spec = 0.;
    float ring = max(abs(vPos.x), abs(vPos.z));
    float across = abs(abs(vPos.x) - abs(vPos.z));
    float guide = (1. - smoothstep(.015, .04, across)) * step(3.1, ring) * step(ring, 7.24) + (1. - smoothstep(.015, .04, abs(ring - 7.24)));
    base = mix(base, vec3(.045, .22, .21), min(guide, 1.) * .5);
    base = mix(base, vec3(.42, .31, .12), (1. - smoothstep(.02, .045, abs(ring - 10.45))) * .55);
  } else if (uMat == 2) {
    vec2 g = uHalf.z > uHalf.x ? vPos.xz : vPos.zx;
    float grain = fbm(vec2(g.x * 6. + fbm(g * vec2(.8, .25)) * 3., g.y * .35));
    base = mix(vec3(.060, .020, .009), vec3(.215, .085, .034), grain) * (.82 + .3 * noise(vec2(g.x * 60., g.y * 2.)));
    rough = .3;
  } else if (uMat == 3) {
    base = vec3(.012, .015, .016); rough = .12;
    if (vLocalNor.y > .5) {
      vec2 uv = vec2(vLocal.x / uHalf.x, vLocal.z / uHalf.z) * .5 + .5;
      glow = pow(texture(uPanel, uv).rgb, vec3(2.2)) * 1.15; base = vec3(0.); spec = .25;
    }
  } else if (uMat == 4) {
    base = vec3(.88, .87, .83);
    if (length(vLocal.xz) < .085 && vLocalNor.y > .3) base = vec3(.72, .02, .02);
  } else {
    base = vec3(.030, .021, .017) * (.6 + .8 * fbm(vec2(vPos.x * .5, vPos.z * 3.)));
    spec = 0.;
  }
  float sh = shadow(N), nl = max(dot(N, L), 0.);
  float pool = uMat == 5 ? .5 : mix(1.08, .50, smoothstep(3., 15.5, length(vPos.xz * vec2(1., .8) - vec2(0., 4.))));
  vec3 ambient = mix(vec3(.17, .15, .13), vec3(.44, .46, .48), N.y * .5 + .5);
  vec3 c = base * (ambient + vec3(1.02, .96, .86) * nl * sh * 1.02) * pool;
  float F = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
  c += spec * F * env(reflect(-V, N), rough) * mix(.45, 1., sh) * pool + glow;
  if (uMat == 0) c *= mix(1., .62, vData.y);
  c = mix(c, 1. - exp(-(c - .7) / .3) * .3, step(.7, c));
  frag = vec4(pow(c, vec3(1. / 2.2)), 1.);
}`;

const SPRITE_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in mat4 aModel; layout(location=6) in vec4 aData;
uniform mat4 uVP; out vec2 vP; flat out vec4 vData;
void main() { vP = aPos.xz * vec2(.95, 1.125); vData = aData; gl_Position = uVP * aModel * vec4(vP.x, 0., vP.y, 1.); }`;
const SPRITE_FS = `#version 300 es
precision highp float; in vec2 vP; flat in vec4 vData; uniform int uMode; out vec4 frag;
void main() {
  vec2 q = abs(vP) - vec2(.5, .675) + .08; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .08;
  if (uMode == 0) { frag = vec4(0., 0., 0., .62 * exp(-max(d, 0.) * 7.) * smoothstep(.45, .3, d)); return; }
  float a = smoothstep(-.045, -.015, d) * (d < .075 ? 1. : .62 * exp(-(d - .075) * 9.)) * smoothstep(.42, .2, d);
  frag = vec4(vData.rgb, 1.) * a * vData.a;
}`;

function roundedBox(hx, hy, hz, radius, seg) {
  const pos = [], nor = [], idx = [], h = [hx, hy, hz];
  // 頂点は角の丸みに集め、平面部は一枚で済ませる
  const line = half => {
    const a = [];
    for (let i = 0; i <= seg; i++) a.push([-(half - radius), -Math.tan((1 - i / seg) * Math.PI / 4)]);
    for (let i = 0; i <= seg; i++) a.push([half - radius, Math.tan(i / seg * Math.PI / 4)]);
    return a;
  };
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3, start = pos.length / 3;
    const us = line(h[u]), vs = line(h[v]), n = us.length;
    for (const [cv, dv] of vs) for (const [cu, du] of us) {
      const d = [0, 0, 0], c = [0, 0, 0];
      d[axis] = sign; d[u] = du; d[v] = dv;
      c[axis] = sign * (h[axis] - radius); c[u] = cu; c[v] = cv;
      const e = norm(d);
      pos.push(...c.map((x, i) => x + e[i] * radius)); nor.push(...e);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = start + j * n + i;
      idx.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }
  return { pos, nor, idx, half: h };
}

async function createScene(canvas, { rivers, hand, dora, drawPanel }) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const cache = {};
    return { p, u: k => cache[k] ??= gl.getUniformLocation(p, k) };
  };
  const main = program(VS, FS), sprite = program(SPRITE_VS, SPRITE_FS);
  const depth = program(VS, `#version 300 es\nprecision mediump float; void main() {}`);

  const mesh = (geo, material) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const attribute = (data, loc) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    };
    attribute(geo.pos, 0); if (geo.nor) attribute(geo.nor, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geo.idx), gl.STATIC_DRAW);
    const inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 80, i * 16); gl.vertexAttribDivisor(2 + i, 1); }
    return { vao, inst, count: geo.idx.length, n: 0, half: geo.half, material };
  };
  const fill = (m, items) => {
    const a = new Float32Array(items.length * 20);
    items.forEach((it, i) => { a.set(it.model, i * 20); a.set(it.data || [-1, 0, 0, 0], i * 20 + 16); });
    gl.bindBuffer(gl.ARRAY_BUFFER, m.inst); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW); m.n = items.length;
  };
  const draw = m => { if (m.n) { gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0, m.n); } };

  // 席の向き。どの牌も上辺が卓の中央を向く
  const TURN = { M: 0, W: Math.PI / 2, N: Math.PI, E: -Math.PI / 2 };
  const faces = [...new Set([...Object.values(rivers).flat().map(t => t.slice(0, 2)), ...hand, dora])];
  const tiles = [];
  const add = (model, face, id) => {
    const t = { model, layer: face ? faces.indexOf(face) : -1, id, hl: 0, pick: 0, dim: 0, lift: 0 };
    tiles.push(t);
    return t;
  };
  const R0 = 3.02, STEP = 1.03, ROW = 1.40;
  for (const [seat, list] of Object.entries(rivers)) {
    let x = 0;
    list.forEach((t, i) => {
      if (i % 6 === 0) x = -3 * STEP;
      const side = t.endsWith('*'), w = side ? TH + .03 : STEP;
      const z = R0 + Math.floor(i / 6) * ROW + (side ? TH - TW / 2 : TH / 2);
      add(chain(rotY(TURN[seat]), move(x + w / 2 + jitter(.008), TT / 2, z + jitter(.02)), rotY((side ? Math.PI / 2 : 0) + jitter(.014))), t.slice(0, 2), `${seat}${i}`);
      x += w;
    });
  }
  for (const seat of ['W', 'N', 'E']) for (let i = 0; i < 13; i++)
    add(chain(rotY(TURN[seat]), move((i - 6) * 1.015 + jitter(.006), TH / 2, 9.45 + jitter(.012)), rotX(Math.PI / 2)), null, null);
  // 残りの山25列（ツモ山36枚＋王牌14枚）。枚数は河から数えたもの、開門位置は仮置き
  for (let i = 0; i < 13; i++) for (const y of [0, 1])
    add(chain(move(-7.95 + jitter(.012), TT * (y + .5), -6.65 + i * 1.012), rotY(Math.PI / 2), rotX(Math.PI)), null, null);
  for (let i = 0; i < 12; i++) for (const y of [0, 1]) {
    const open = i === 9 && y === 1;
    add(chain(move(-8.1 + i * 1.012 + (i > 4 ? .28 : 0), TT * (y + .5), -7.95 + jitter(.012)), rotX(open ? 0 : Math.PI)), open ? dora : null, open ? 'DORA' : null);
  }
  const LEAN = .72, S = HAND_SCALE;
  const handY = S * (TH / 2 * Math.cos(LEAN) + TT / 2 * Math.sin(LEAN));
  const handTiles = hand.map((t, i) => {
    const tile = add(null, t, `H${i}`);
    tile.base = tile.model = chain(move((i - 6.5) * 1.02 * S, handY, 9.5), rotX(Math.PI / 2 - LEAN), scale(S));
    return tile;
  });

  const tileMesh = mesh(roundedBox(TW / 2, TT / 2, TH / 2, .085, 4), 0);
  const quad = { pos: [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
  const aoMesh = mesh(quad), haloMesh = mesh(quad);
  const solid = (hx, hy, hz, r, material, models) => { const m = mesh(roundedBox(hx, hy, hz, r, 5), material); fill(m, models.map(model => ({ model }))); return m; };
  const statics = [
    solid(60, .1, 60, .05, 5, [move(0, -7, 0)]),
    solid(11.2, .5, 11.2, .05, 1, [move(0, -.5, 0)]),
    solid(.72, .85, 12.4, .3, 2, [move(-11.7, -.12, 0), move(11.7, -.12, 0)]),
    solid(11.1, .85, .72, .3, 2, [move(0, -.12, -11.7), move(0, -.12, 11.7)]),
    solid(2.42, .3, 2.42, .12, 3, [move(0, .16, 0)]),
    solid(1.45, .07, .13, .05, 4, [chain(rotY(Math.PI / 2), move(0, .08, 2.73))]),
  ];

  const image = src => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = src; });
  const images = await Promise.all(faces.map(t => image(tileUrl(t))));
  const FW = 384, FH = 512, aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const smooth = target => {
    gl.generateMipmap(target);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(target, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, FW, FH, faces.length);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const pad = document.createElement('canvas'); pad.width = FW; pad.height = FH;
  const ctx = pad.getContext('2d');
  images.forEach((img, i) => {
    ctx.clearRect(0, 0, FW, FH);
    ctx.drawImage(img, FW * (1 - PATTERN) / 2, FH * (.97 - PATTERN) / 2, FW * PATTERN, FH * PATTERN);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, FW, FH, 1, gl.RGBA, gl.UNSIGNED_BYTE, pad);
  });
  smooth(gl.TEXTURE_2D_ARRAY);

  const panel = document.createElement('canvas'); panel.width = panel.height = 1024;
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  const updatePanel = () => {
    drawPanel(panel.getContext('2d'));
    gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, panel); smooth(gl.TEXTURE_2D);
    request();
  };

  const SM = 4096, fbo = gl.createFramebuffer(), depthMap = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, depthMap);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SM, SM);
  for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthMap, 0);

  const light = norm([-.42, 1, .30]);
  const lightVP = mul(ortho(17, 5, 60), lookAt(light.map(x => x * 32), [0, 0, 0], [0, 0, -1]));
  const PITCH = 57 * Math.PI / 180, DIST = 36.6, AT = [0, 0, .66];
  const eye = [0, Math.sin(PITCH) * DIST, AT[2] + Math.cos(PITCH) * DIST];
  let VP;

  const state = { marks: [], pick: null, hover: null, dim: false };
  let queued = false;
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };

  function frame() {
    queued = false;
    let moving = false;
    const ease = (o, k, to) => { const d = to - o[k]; if (Math.abs(d) < .004) o[k] = to; else { o[k] += d * .28; moving = true; } };
    for (const t of tiles) {
      const marked = state.marks.includes(t.id);
      ease(t, 'hl', marked ? 1 : 0);
      ease(t, 'dim', state.dim && !marked && /^[MWNE]/.test(t.id) ? 1 : 0);
    }
    handTiles.forEach((t, i) => {
      ease(t, 'lift', state.pick === i ? .34 : state.hover === i ? .14 : 0);
      ease(t, 'pick', state.pick === i ? 1 : 0);
      t.model = mul(t.base, move(0, 0, -t.lift));
    });
    render();
    if (moving) request();
  }

  // 接地影は、立っている牌では奥行きを牌の厚みに合わせる
  const contact = ({ model: m }) => {
    const standing = Math.abs(m[5]) < .5, k = standing ? TT / TH : 1;
    return { model: new Float32Array([m[0], 0, m[2], 0, 0, 1, 0, 0, -m[2] * k, 0, m[0] * k, 0, m[12], .012, m[14], 1]) };
  };

  function render() {
    fill(tileMesh, tiles.map(t => ({ model: t.model, data: [t.layer, t.dim, 0, 0] })));
    fill(aoMesh, tiles.filter(t => !handTiles.includes(t)).map(contact));
    fill(haloMesh, tiles.filter(t => t.pick > .01 || t.hl > .01).map(t => ({
      model: mul(t.model, move(0, TT / 2 + .015, 0)),
      data: t.pick > .01 ? [.55, .92, 1, t.pick] : [1, .76, .20, t.hl],
    })));

    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SM, SM); gl.clear(gl.DEPTH_BUFFER_BIT);
    // 描画先の影テクスチャを同時に読まないよう外しておく
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.useProgram(depth.p); gl.uniformMatrix4fv(depth.u('uVP'), false, lightVP);
    [tileMesh, ...statics.slice(1)].forEach(draw);

    gl.bindTexture(gl.TEXTURE_2D, depthMap);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const lit = meshes => {
      gl.useProgram(main.p);
      gl.uniformMatrix4fv(main.u('uVP'), false, VP); gl.uniformMatrix4fv(main.u('uLightVP'), false, lightVP);
      gl.uniform3fv(main.u('uEye'), eye); gl.uniform3fv(main.u('uLight'), light);
      gl.uniform1i(main.u('uShadow'), 0); gl.uniform1i(main.u('uTiles'), 1); gl.uniform1i(main.u('uPanel'), 2);
      for (const m of meshes) { gl.uniform1i(main.u('uMat'), m.material); gl.uniform3fv(main.u('uHalf'), m.half); draw(m); }
    };
    const sprites = (m, mode) => {
      gl.useProgram(sprite.p); gl.uniformMatrix4fv(sprite.u('uVP'), false, VP); gl.uniform1i(sprite.u('uMode'), mode);
      gl.enable(gl.BLEND); gl.blendFunc(mode ? gl.ONE : gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      draw(m); gl.disable(gl.BLEND); gl.depthMask(true);
    };
    lit(statics); sprites(aoMesh, 0); lit([tileMesh]); sprites(haloMesh, 1);
  }

  const project = ([x, y, z]) => {
    const v = [0, 1, 3].map(r => VP[r] * x + VP[4 + r] * y + VP[8 + r] * z + VP[12 + r]);
    return [(v[0] / v[2] * .5 + .5) * canvas.clientWidth, (.5 - v[1] / v[2] * .5) * canvas.clientHeight];
  };
  const boxOf = m => {
    const pts = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
      const p = [a * TW / 2, b * TT / 2, c * TH / 2];
      pts.push(project([0, 1, 2].map(r => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r])));
    }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  };

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, Math.max(1.5, devicePixelRatio));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const tan = Math.tan(14.6 * Math.PI / 180) * Math.max(1, 16 / 9 / (w / h));
    VP = mul(perspective(tan, w / h, 10, 90), lookAt(eye, AT, [0, 1, 0]));
    request();
  };
  resize(); updatePanel();
  return {
    resize, updatePanel, project,
    handBoxes: () => handTiles.map(t => boxOf(t.base)),
    tileBox: id => boxOf(tiles.find(t => t.id === id).model),
    set(next) { Object.assign(state, next); request(); },
  };
}
