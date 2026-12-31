export const LIT_VERTEX = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
layout(location=2) in mat4 aModel; layout(location=6) in vec4 aData; layout(location=7) in vec4 aGlow;
uniform mat4 uVP;
out vec3 vPos, vNor, vLocal, vLocalNor; flat out vec4 vData, vGlow;
void main() {
  vec4 w = aModel * vec4(aPos, 1.);
  vPos = w.xyz; vNor = mat3(aModel) * aNor; vLocal = aPos; vLocalNor = aNor; vData = aData; vGlow = aGlow;
  gl_Position = uVP * w;
}`;

export const DEPTH_FRAGMENT = `#version 300 es
precision mediump float; void main() {}`;

/** 光る牌の色を写し取る。手前の牌は黒で上書きするので、見えている部分だけが残る */
export const MASK_FRAGMENT = `#version 300 es
precision mediump float; flat in vec4 vGlow; out vec4 frag;
void main() { frag = vec4(vGlow.rgb * vGlow.a, step(.001, vGlow.a)); }`;

/** vData: 図柄の層（-1は無地）、暗さ、不透明度、ドラなら1。uSheenは光の帯の位置。vGlow: 強調の色と強さ */
/** guideは布に引く線の内側と外側の端、edgeは縁の線の位置。どれも卓の中心からの距離 */
export const litFragment = ({ guide: [inner, outer], edge }: { guide: [number, number]; edge: number }) => `#version 300 es
precision highp float; precision highp sampler2DShadow; precision highp sampler2DArray;
in vec3 vPos, vNor, vLocal, vLocalNor; flat in vec4 vData, vGlow;
uniform int uMat; uniform vec3 uEye, uLight, uHalf; uniform mat4 uLightVP;
uniform sampler2DShadow uShadow; uniform sampler2DArray uTiles; uniform sampler2D uPanel; uniform bool uIsEven; uniform float uSheen;
out vec4 frag;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.1) * .3 + noise(p * 4.3) * .15; }

float shadow(vec3 n) {
  vec3 p = (uLightVP * vec4(vPos + n * .04, 1.)).xyz * .5 + .5;
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) return 1.;
  float sum = 0.;
  for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) sum += texture(uShadow, vec3(p.xy + (vec2(x, y) - 1.5) * .0022, p.z - .0011));
  return sum / 16.;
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
  vec3 base = vec3(.5), glow = vec3(0.); float spec = 1., rough = .25, alpha = 1.;
  if (uMat == 0) {
    float seam = -uHalf.y * .2;
    vec3 ivory = vec3(.885, .860, .785), back = vec3(.56, .235, .036);
    float aa = fwidth(vLocal.y) + .004;
    base = mix(back, ivory, smoothstep(seam - aa, seam + aa, vLocal.y));
    base *= 1. - .25 * (1. - smoothstep(0., .018 + aa, abs(vLocal.y - seam)));
    // 分岐の中で微分を取ると継ぎ目が出るので、先に全画素で読む
    vec4 t = texture(uTiles, vec3(vec2(vLocal.x / uHalf.x, vLocal.z / uHalf.z) * .5 + .5, max(vData.x, 0.)));
    if (vData.x >= 0. && vLocalNor.y > .5) base = pow(max(t.rgb + pow(base, vec3(1. / 2.2)) * (1. - t.a), 0.), vec3(2.2));
    rough = .22; alpha = vData.z;
  } else if (uMat == 1) {
    float fiber = hash(floor(vPos.xz * 55.)) * .5 + noise(vPos.xz * vec2(26., 31.)) * .5;
    base = vec3(.010, .102, .100) * (.76 + .28 * fiber + .30 * fbm(vPos.xz * .42));
    N = normalize(N + vec3(noise(vPos.xz * 34.) - .5, 0., noise(vPos.zx * 34. + 9.) - .5) * .28);
    spec = 0.;
    float ring = max(abs(vPos.x), abs(vPos.z)), across = abs(abs(vPos.x) - abs(vPos.z));
    float guide = (1. - smoothstep(.015, .04, across)) * step(${inner.toFixed(2)}, ring) * step(ring, ${outer.toFixed(2)}) + (1. - smoothstep(.015, .04, abs(ring - ${outer.toFixed(2)})));
    base = mix(base, vec3(.045, .22, .21), min(guide, 1.) * .5);
    base = mix(base, vec3(.42, .31, .12), (1. - smoothstep(.02, .045, abs(ring - ${edge.toFixed(2)}))) * .55);
  } else if (uMat == 2) {
    vec2 g = uHalf.z > uHalf.x ? vPos.xz : vPos.zx;
    float grain = fbm(vec2(g.x * 6. + fbm(g * vec2(.8, .25)) * 3., g.y * .35));
    base = mix(vec3(.060, .020, .009), vec3(.215, .085, .034), grain) * (.82 + .3 * noise(vec2(g.x * 60., g.y * 2.)));
    rough = .3;
  } else if (uMat == 3) {
    base = vec3(.012, .015, .016); rough = .12;
    vec3 p = texture(uPanel, vec2(vLocal.x / uHalf.x, vLocal.z / uHalf.z) * .5 + .5).rgb;
    if (vLocalNor.y > .5) { glow = pow(p, vec3(2.2)) * 1.15; base = vec3(0.); spec = .25; }
  } else if (uMat == 4) {
    base = vec3(.88, .87, .83);
    if (length(vLocal.xz) < .085 && vLocalNor.y > .3) base = vec3(.72, .02, .02);
  } else {
    base = vec3(.030, .021, .017) * (.6 + .8 * fbm(vec2(vPos.x * .5, vPos.z * 3.)));
    spec = 0.;
  }
  float sh = uMat == 5 ? 1. : shadow(N), nl = max(dot(N, L), 0.);
  float pool = uMat == 5 ? .5 : mix(1.08, .50, smoothstep(3., 15.5, length(vPos.xz * vec2(1., .8) - vec2(0., 4.))));
  // スマホの手牌は卓の縁に並ぶので、照明の外れの暗さを掛けない
  if (uIsEven) pool = 1.05;
  vec3 ambient = mix(vec3(.17, .15, .13), vec3(.44, .46, .48), N.y * .5 + .5);
  vec3 c = base * (ambient + vec3(1.02, .96, .86) * nl * sh * 1.02) * pool;
  float F = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
  c += spec * F * env(reflect(-V, N), rough) * mix(.45, 1., sh) * pool + glow;
  if (uMat == 0 && vData.w > 0. && vLocalNor.y > .5) {
    // 斜めの白い光の帯。ふだんは左上に留まり、uSheenが進むと右へ抜けて左から戻る
    float travel = smoothstep(0., 1., uSheen) * 2.3, across = vLocal.x + vLocal.z * .58, aa = fwidth(across);
    float from = across + .52 - (travel > 1.45 ? travel - 2.3 : travel);
    float band = smoothstep(-aa, aa, from) * (1. - smoothstep(.46 - aa, .46 + aa, from));
    // 地はもともと白に近いので、帯の外を沈めて際立たせる。足さずに掛けて、図柄を白く飛ばさない
    c = mix(c * .66, c * 1.9 + .12, band);
  }
  if (uMat == 0) {
    c *= 1. - vData.y;
    // 図柄の面は縁だけ、側面と背は全体を光らせる。図柄には色を掛けない
    float face = smoothstep(.5, .95, vLocalNor.y);
    float edge = 1. - smoothstep(.02, .09, min(uHalf.x - abs(vLocal.x), uHalf.z - abs(vLocal.z)));
    float lit = mix(.5 + .3 * pow(1. - max(dot(N, V), 0.), 2.), edge * .85, face) * vGlow.a;
    vec3 tint = pow(vGlow.rgb, vec3(2.2));
    c = mix(c, tint * (.62 + .5 * dot(c, vec3(.3, .5, .2))), lit);
  }
  c = mix(c, 1. - exp(-(c - .7) / .3) * .3, step(.7, c));
  frag = vec4(pow(c, vec3(1. / 2.2)) * alpha, alpha);
}`;

export const SPRITE_VERTEX = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in mat4 aModel; layout(location=6) in vec4 aData;
uniform mat4 uVP; uniform float uSpread; out vec2 vP; flat out vec4 vData;
void main() { vP = aPos.xz * (vec2(.5, .675) + uSpread); vData = aData; gl_Position = uVP * aModel * vec4(vP.x, 0., vP.y, 1.); }`;

/** 牌の接地影と、光る牌が卓に落とす光 */
export const SPRITE_FRAGMENT = `#version 300 es
precision highp float; in vec2 vP; flat in vec4 vData; uniform bool uIsLight; uniform float uSpread; out vec4 frag;
void main() {
  vec2 q = abs(vP) - vec2(.5, .675) + .08; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .08;
  if (!uIsLight) { frag = vec4(0., 0., 0., .62 * exp(-max(d, 0.) * 7.) * smoothstep(.45, .3, d)); return; }
  // 加算して布目を残す
  frag = vec4(vData.rgb * .42 * exp(-max(d, 0.) * 3.2) * smoothstep(uSpread, uSpread * .4, d) * vData.a, 0.);
}`;

export const SCREEN_VERTEX = `#version 300 es
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }`;

export const BLUR_FRAGMENT = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uSource; uniform vec2 uStep; out vec4 frag;
void main() {
  vec4 sum = vec4(0.); float total = 0.;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 18.);
    sum += texture(uSource, vUv + uStep * float(i)) * w; total += w;
  }
  frag = sum / total;
}`;

/** 見えている輪郭のすぐ外に明るい縁、その外へ広がる光を重ねる。牌の内側には何も描かない */
export const GLOW_FRAGMENT = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uMask, uBlur; out vec4 frag;
void main() {
  vec4 b = texture(uBlur, vUv);
  if (b.a < .004) discard;
  vec3 color = b.rgb / b.a;
  float strength = max(color.r, max(color.g, color.b));
  float a = max(smoothstep(.12, .27, b.a), min(b.a * 1.7, 1.)) * (1. - texture(uMask, vUv).a);
  frag = vec4(color * a, a * strength);
}`;
