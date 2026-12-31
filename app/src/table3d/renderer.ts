import type { TileFace } from "@contract";
import type { Camera } from "./camera.ts";
import { PANEL_SIZE } from "./centerPanel.ts";
import { type Geometry, QUAD, roundedBox } from "./geometry.ts";
import { seatPoint, SIDES, TILE_DEPTH, TILE_HEIGHT, TILE_WIDTH, TURN } from "./layout.ts";
import { add, interpolateQuat, lookAt, type Mat4, multiply, normalize, orthographic, type Pose, poseMatrix, scaleBy, type Vec3, yaw } from "./math.ts";
import {
  BLUR_FRAGMENT, DEPTH_FRAGMENT, GLOW_FRAGMENT, litFragment, LIT_VERTEX, MASK_FRAGMENT, SCREEN_VERTEX, SPRITE_FRAGMENT, SPRITE_VERTEX,
} from "./shaders.ts";
import { ALL_FACES } from "./tileImages.ts";

/** 色はいちばん明るい成分を1にそろえる。強さは0..1 */
export type Glow = { color: Vec3; strength: number };

export type RenderTile = {
  key: string;
  face: TileFace | null;
  pose: Pose;
  dim: number;
  /** 鳴かれて河から持っていかれた牌。半透明にして、影を落とさない */
  isGhost: boolean;
  /** 卓から浮かせた自分の牌。隣の副露に影がかかるので、影を落とさない */
  isFloating: boolean;
  isDora: boolean;
  glow: Glow | null;
};

export type RiichiSides = Record<(typeof SIDES)[number], boolean>;

export type Renderer = {
  setTiles: (tiles: RenderTile[], options: { shouldAnimate: boolean; delayMs: number }) => void;
  setRiichi: (sides: RiichiSides) => void;
  setPanel: (draw: (c: CanvasRenderingContext2D) => void) => void;
  /** 浮かせた牌だけ別のカメラで写すときは、handに渡す。そのとき浮かせた牌は、いつも卓より手前に見える */
  setCamera: (camera: Camera, hand: Camera, pixelRatio: number, isHandEven: boolean) => void;
  dispose: () => void;
};

type Mesh = { vao: WebGLVertexArrayObject; instances: WebGLBuffer; indexCount: number; half: Vec3; material: number; count: number };
type Program = { program: WebGLProgram; uniform: (name: string) => WebGLUniformLocation | null };
type Motion = { tile: RenderTile; from: Pose; startedAt: number; current: Pose };
type Vec4 = readonly [number, number, number, number];
type Instance = { model: Mat4; data: Vec4; glow: Vec4 };
type GlowTarget = { width: number; height: number; samples: WebGLFramebuffer; mask: Layer; ping: Layer; pong: Layer; dispose: () => void };
type Layer = { texture: WebGLTexture; buffer: WebGLFramebuffer };

const MATERIAL = { tile: 0, felt: 1, wood: 2, console: 3, stick: 4, floor: 5 };
const SHADOW_SIZE = 2048;
/** 何の牌かは読めて、そこにもう無いことが分かる濃さ */
const GHOST_OPACITY = 0.5;
const FACE_WIDTH = 288;
const FACE_HEIGHT = 384;
// 図柄SVGは300x400いっぱいに描かれているので、牌の余白を作るために縮める
const PATTERN_SCALE = 0.8;
const MOVE_MS = 220;
/** 動き始めてから、牌が卓に着いて見えるまで。終わりぎわは減速して、もう浮いていない */
export const LANDING_MS = 170;
// 卓に直に触れている牌だけに接地影を敷く。傾けた自分の手牌と、重ねた牌の上段は含まない
const CONTACT_HEIGHT = 0.8;
/** ドラの牌を光の帯が横切る時間と、次に横切るまでの間隔 */
const SHEEN_MS = 900;
const SHEEN_INTERVAL_MS = 3200;
/** 一度横切る間に描けた回数がこれより少なければ、滑らかに見えないので帯は流さない */
const SHEEN_MIN_FRAMES = 12;
const SLOW_FRAME_MS = 34;
const SLOW_MOVE_SCALE = 0.5;
const PLAIN: Vec4 = [-1, 0, 1, 0];
const NO_GLOW: Vec4 = [0, 0, 0, 0];
const FLOATS_PER_INSTANCE = 24;
const CONTACT_SPREAD = 0.45;
/** 布と中央の盤の半分の幅、リーチ棒の位置、影を写す範囲、布の線の両端。線は河と山の間だけに引く */
type Furniture = { felt: number; console: number; stick: number; shadow: number; guide: [number, number] };
const FRAMED: Furniture = { felt: 11.4, console: 2.42, stick: 2.73, shadow: 15.5, guide: [3.1, 7.44] };
// 枠は画面の外に出し、布を画面いっぱいに見せる
const FRAMELESS: Furniture = { felt: 60, console: 2.9, stick: 3.12, shadow: 19.5, guide: [3.33, 7.74] };
const LIGHT_SPREAD = 1.1;
// 光はぼかすので、強調の下絵は画面より粗くてよい
const GLOW_MAX_HEIGHT = 720;
// 画面の高さに対する、光のにじみの標準偏差
const GLOW_SIGMA = 4.8 / 720;

const LIGHT = normalize([-0.42, 1, 0.3]);

const at = (position: Vec3, angle = 0): Mat4 => poseMatrix({ position, rotation: yaw(angle), scale: 1 });
const glowOf = ({ glow }: RenderTile): Vec4 => (glow ? [...glow.color, glow.strength] : NO_GLOW);
const easeOut = (t: number) => 1 - (1 - t) ** 3;

function poseAt({ tile, from }: Motion, t: number): Pose {
  const to = tile.pose;
  const travel = Math.hypot(...add(to.position, scaleBy(from.position, -1)));
  const lift = Math.sin(Math.PI * t) * Math.min(1.4, travel * 0.12);
  return {
    position: add(add(scaleBy(from.position, 1 - t), scaleBy(to.position, t)), [0, lift, 0]),
    rotation: interpolateQuat(from.rotation, to.rotation, t),
    scale: from.scale * (1 - t) + to.scale * t,
  };
}

const isSamePose = (a: Pose, b: Pose) =>
  a.scale === b.scale && a.position.every((v, i) => v === b.position[i]) && a.rotation.every((v, i) => v === b.rotation[i]);

/** hasFrameは、卓の縁の木の枠を見せるか */
export function createRenderer(gl: WebGL2RenderingContext, images: HTMLImageElement[], hasFrame: boolean): Renderer {
  const { felt, console, stick, shadow, guide } = hasFrame ? FRAMED : FRAMELESS;
  const lightViewProjection = multiply(orthographic(shadow, 5, 60), lookAt(scaleBy(LIGHT, 32), [0, 0, 0], [0, 0, -1]));
  const canvas = gl.canvas as HTMLCanvasElement;

  function createProgram(vertex: string, fragment: string): Program {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      uniform: (name) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
        return locations.get(name)!;
      },
    };
  }

  function createMesh(geometry: Geometry, material: number): Mesh {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    [geometry.positions, geometry.normals].forEach((values, location) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geometry.indices), gl.STATIC_DRAW);
    const instances = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (let i = 0; i < FLOATS_PER_INSTANCE / 4; i++) {
      gl.enableVertexAttribArray(2 + i);
      gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, FLOATS_PER_INSTANCE * 4, i * 16);
      gl.vertexAttribDivisor(2 + i, 1);
    }
    return { vao, instances, indexCount: geometry.indices.length, half: geometry.half, material, count: 0 };
  }

  function setInstances(mesh: Mesh, items: Instance[]) {
    const values = new Float32Array(items.length * FLOATS_PER_INSTANCE);
    items.forEach(({ model, data, glow }, i) => {
      values.set(model, i * FLOATS_PER_INSTANCE);
      values.set(data, i * FLOATS_PER_INSTANCE + 16);
      values.set(glow, i * FLOATS_PER_INSTANCE + 20);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instances);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
    mesh.count = items.length;
  }

  function draw(mesh: Mesh) {
    if (mesh.count === 0) return;
    gl.bindVertexArray(mesh.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_SHORT, 0, mesh.count);
  }

  function createSolid(half: Vec3, radius: number, material: number, models: Mat4[]): Mesh {
    const mesh = createMesh(roundedBox(half, radius), material);
    setInstances(mesh, models.map((model) => ({ model, data: PLAIN, glow: NO_GLOW })));
    return mesh;
  }

  const lit = createProgram(LIT_VERTEX, litFragment({ guide, edge: felt - 0.35 }));
  const depth = createProgram(LIT_VERTEX, DEPTH_FRAGMENT);
  const sprite = createProgram(SPRITE_VERTEX, SPRITE_FRAGMENT);
  const glowMask = createProgram(LIT_VERTEX, MASK_FRAGMENT);
  const blur = createProgram(SCREEN_VERTEX, BLUR_FRAGMENT);
  const glowOutput = createProgram(SCREEN_VERTEX, GLOW_FRAGMENT);
  const screenVao = gl.createVertexArray();

  const tileGeometry = roundedBox([TILE_WIDTH / 2, TILE_DEPTH / 2, TILE_HEIGHT / 2], 0.085);
  const tileMesh = createMesh(tileGeometry, MATERIAL.tile);
  const floatingMesh = createMesh(tileGeometry, MATERIAL.tile);
  const ghostMesh = createMesh(tileGeometry, MATERIAL.tile);
  const contactMesh = createMesh(QUAD, MATERIAL.tile);
  const lightMesh = createMesh(QUAD, MATERIAL.tile);
  const stickMesh = createSolid([1.45, 0.07, 0.13], 0.05, MATERIAL.stick, []);
  const floorMesh = createSolid([130, 0.1, 60], 0.05, MATERIAL.floor, [at([0, -7, 0])]);
  const furniture = [
    createSolid([felt, 0.5, felt], 0.05, MATERIAL.felt, [at([0, -0.5, 0])]),
    ...(hasFrame ? [
      createSolid([0.72, 0.85, 12.6], 0.3, MATERIAL.wood, [at([-11.9, -0.12, 0]), at([11.9, -0.12, 0])]),
      createSolid([11.3, 0.85, 0.72], 0.3, MATERIAL.wood, [at([0, -0.12, -11.9]), at([0, -0.12, 11.9])]),
      // 卓を奥へ寄せて写すので、手前の縁を伸ばさないと手牌の下に床が見える
      createSolid([12.6, 0.85, 2.3], 0.3, MATERIAL.wood, [at([0, -0.12, 14.8])]),
    ] : []),
    createSolid([console, 0.3, console], 0.12, MATERIAL.console, [at([0, 0.16, 0])]),
    stickMesh,
  ];

  const anisotropic = gl.getExtension("EXT_texture_filter_anisotropic");
  function finishTexture(target: GLenum) {
    gl.generateMipmap(target);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (anisotropic) gl.texParameterf(target, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, FACE_WIDTH, FACE_HEIGHT, images.length);
  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = FACE_WIDTH;
  faceCanvas.height = FACE_HEIGHT;
  const faceContext = faceCanvas.getContext("2d")!;
  images.forEach((image, layer) => {
    faceContext.clearRect(0, 0, FACE_WIDTH, FACE_HEIGHT);
    // 手前の丸みの分だけ面が下に見えるので、図柄は中央より少し上に置く
    faceContext.drawImage(
      image,
      (FACE_WIDTH * (1 - PATTERN_SCALE)) / 2,
      (FACE_HEIGHT * (0.97 - PATTERN_SCALE)) / 2,
      FACE_WIDTH * PATTERN_SCALE,
      FACE_HEIGHT * PATTERN_SCALE,
    );
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, FACE_WIDTH, FACE_HEIGHT, 1, gl.RGBA, gl.UNSIGNED_BYTE, faceCanvas);
  });
  finishTexture(gl.TEXTURE_2D_ARRAY);

  const panelCanvas = document.createElement("canvas");
  panelCanvas.width = PANEL_SIZE;
  panelCanvas.height = PANEL_SIZE;
  const panelContext = panelCanvas.getContext("2d")!;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());

  const shadowTexture = gl.createTexture();
  const shadowBuffer = gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTexture, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);

  let motions = new Map<string, Motion>();
  let camera: Camera | null = null;
  let handCamera: Camera | null = null;
  let glowTarget: GlowTarget | null = null;
  let pixelRatio = 1;
  let isHandLitEvenly = false;
  let request = 0;
  let isShadowStale = true;
  let lastFrameAt = 0;
  let slowFrames = 0;
  let sheen = 0;
  let sheenFrames = 0;
  let sheenTimer = 0;
  let canSheen = true;

  function invalidate() {
    if (request === 0) request = requestAnimationFrame(frame);
  }

  function resizeCanvas({ width, height }: Camera, ratio: number) {
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  function frame(now: number) {
    request = 0;
    if (!camera) return;
    let isMoving = false;
    for (const motion of motions.values()) {
      const t = Math.min(1, Math.max(0, (now - motion.startedAt) / MOVE_MS));
      if (motion.current === motion.tile.pose) continue;
      motion.current = t === 1 ? motion.tile.pose : poseAt(motion, easeOut(t));
      isShadowStale = true;
      if (t < 1) isMoving = true;
    }
    // 遅い環境では動いている間だけ解像度を落とし、止まった最後の一枚は必ず元の解像度で描く
    if (isMoving && lastFrameAt > 0) slowFrames = Math.max(0, slowFrames + (now - lastFrameAt > SLOW_FRAME_MS ? 1 : -1));
    lastFrameAt = isMoving ? now : 0;
    resizeCanvas(camera, isMoving && slowFrames >= 3 ? pixelRatio * SLOW_MOVE_SCALE : pixelRatio);
    const phase = now % SHEEN_INTERVAL_MS;
    sheen = canSheen && phase < SHEEN_MS ? phase / SHEEN_MS : 0;
    render(camera);
    if (isMoving) invalidate();
    keepSheen(phase, isMoving);
  }

  /** 光の帯が横切る間だけ描き続け、あとは次の番まで止めて電池を使わない */
  function keepSheen(phase: number, isMoving: boolean) {
    clearTimeout(sheenTimer);
    if (!canSheen || ![...motions.values()].some(({ tile }) => tile.isDora)) return;
    if (phase < SHEEN_MS) {
      // 途中から描き始めた回は、少なくて当たり前なので数えない
      const isPartial = isMoving || (sheenFrames === 0 && phase > SHEEN_MS / 5);
      sheenFrames = isPartial ? SHEEN_MIN_FRAMES : sheenFrames + 1;
      invalidate();
      return;
    }
    if (sheenFrames > 0 && sheenFrames < SHEEN_MIN_FRAMES) canSheen = false;
    sheenFrames = 0;
    sheenTimer = window.setTimeout(invalidate, SHEEN_INTERVAL_MS - phase);
  }

  /** 接地影は牌の真下に敷く。立っている牌では奥行きが牌の厚みになる */
  function contactModel(pose: Pose, height: number): Mat4 {
    const m = poseMatrix(pose);
    const isStanding = Math.abs(m[5]!) < pose.scale * 0.5;
    const k = isStanding ? TILE_DEPTH / TILE_HEIGHT : 1;
    return new Float32Array([m[0]!, 0, m[2]!, 0, 0, 1, 0, 0, -m[2]! * k, 0, m[0]! * k, 0, m[12]!, height, m[14]!, 1]);
  }

  function renderShadow() {
    gl.activeTexture(gl.TEXTURE0);
    // 書き込み先の影テクスチャを同時に読む状態にしない
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depth.program);
    gl.uniformMatrix4fv(depth.uniform("uVP"), false, lightViewProjection);
    [tileMesh, ...furniture].forEach(draw);
    gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    isShadowStale = false;
  }

  function drawLit({ viewProjection, eye }: Camera, meshes: Mesh[], isEven = false) {
    gl.useProgram(lit.program);
    gl.uniform1i(lit.uniform("uIsEven"), Number(isEven));
    gl.uniform1f(lit.uniform("uSheen"), sheen);
    gl.uniformMatrix4fv(lit.uniform("uVP"), false, viewProjection);
    gl.uniformMatrix4fv(lit.uniform("uLightVP"), false, lightViewProjection);
    gl.uniform3f(lit.uniform("uEye"), ...eye);
    gl.uniform3f(lit.uniform("uLight"), ...LIGHT);
    gl.uniform1i(lit.uniform("uShadow"), 0);
    gl.uniform1i(lit.uniform("uTiles"), 1);
    gl.uniform1i(lit.uniform("uPanel"), 2);
    for (const mesh of meshes) {
      gl.uniform1i(lit.uniform("uMat"), mesh.material);
      gl.uniform3f(lit.uniform("uHalf"), ...mesh.half);
      draw(mesh);
    }
  }

  function drawSprites({ viewProjection }: Camera, mesh: Mesh, isLight: boolean) {
    gl.useProgram(sprite.program);
    gl.uniformMatrix4fv(sprite.uniform("uVP"), false, viewProjection);
    gl.uniform1i(sprite.uniform("uIsLight"), isLight ? 1 : 0);
    gl.uniform1f(sprite.uniform("uSpread"), isLight ? LIGHT_SPREAD : CONTACT_SPREAD);
    gl.depthMask(false);
    draw(mesh);
    gl.depthMask(true);
  }

  function createLayer(width: number, height: number): Layer {
    const texture = gl.createTexture();
    const buffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer };
  }

  function createGlowTarget(width: number, height: number): GlowTarget {
    gl.activeTexture(gl.TEXTURE3);
    const layers = [createLayer(width, height), createLayer(width, height), createLayer(width, height)] as const;
    const samples = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, samples);
    const renderbuffers = [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([format, attachment]) => {
      const renderbuffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format!, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment!, gl.RENDERBUFFER, renderbuffer);
      return renderbuffer;
    });
    const [mask, ping, pong] = layers;
    return {
      width,
      height,
      samples,
      mask,
      ping,
      pong,
      dispose: () => {
        for (const { texture, buffer } of layers) {
          gl.deleteTexture(texture);
          gl.deleteFramebuffer(buffer);
        }
        renderbuffers.forEach((renderbuffer) => gl.deleteRenderbuffer(renderbuffer));
        gl.deleteFramebuffer(samples);
      },
    };
  }

  function glowTargetFor({ width, height }: Camera): GlowTarget {
    const scale = Math.min(1, GLOW_MAX_HEIGHT / height);
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (glowTarget?.width === w && glowTarget.height === h) return glowTarget;
    glowTarget?.dispose();
    glowTarget = createGlowTarget(w, h);
    return glowTarget;
  }

  function drawScreen({ program, uniform }: Program, textures: [string, WebGLTexture][], step?: [number, number]) {
    gl.useProgram(program);
    textures.forEach(([name, texture], i) => {
      gl.activeTexture(gl.TEXTURE3 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uniform(name), 3 + i);
    });
    if (step) gl.uniform2f(uniform("uStep"), ...step);
    gl.bindVertexArray(screenVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** カメラが別だと奥行きを比べられないので、あとから描いた牌を手前とする */
  function startFloating() {
    if (handCamera !== camera) gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  /** 牌の立体の輪郭は見る向きで変わるので、画面に写った形を取ってから外へにじませる */
  function prepareGlow(view: Camera): GlowTarget {
    const target = glowTargetFor(view);
    const { width, height, samples, mask, ping, pong } = target;
    // 前の回に読んだテクスチャへ書き込むので、束ねたままにしない
    for (const unit of [gl.TEXTURE3, gl.TEXTURE4]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.viewport(0, 0, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, samples);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(glowMask.program);
    gl.uniformMatrix4fv(glowMask.uniform("uVP"), false, view.viewProjection);
    [...furniture, tileMesh, ghostMesh].forEach(draw);
    startFloating();
    gl.uniformMatrix4fv(glowMask.uniform("uVP"), false, handCamera!.viewProjection);
    draw(floatingMesh);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, mask.buffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    const step = (GLOW_SIGMA * height) / 3;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ping.buffer);
    drawScreen(blur, [["uSource", mask.texture]], [step / width, 0]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pong.buffer);
    drawScreen(blur, [["uSource", ping.texture]], [0, step / height]);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return target;
  }

  function render(view: Camera) {
    const all = [...motions.values()].map((motion) => ({ ...motion, model: poseMatrix(motion.current) }));
    const toInstance = ({ tile, model }: (typeof all)[number]): Instance => ({
      model,
      data: [tile.face === null ? -1 : ALL_FACES.indexOf(tile.face), tile.dim, tile.isGhost ? GHOST_OPACITY : 1, tile.isDora ? 1 : 0],
      glow: glowOf(tile),
    });
    setInstances(tileMesh, all.filter(({ tile }) => !tile.isFloating && !tile.isGhost).map(toInstance));
    setInstances(ghostMesh, all.filter(({ tile }) => tile.isGhost).map(toInstance));
    setInstances(floatingMesh, all.filter(({ tile }) => tile.isFloating).map(toInstance));
    const isOnTable = ({ tile }: (typeof all)[number]) => handCamera === camera || !tile.isFloating;
    const onTable = all.filter((each) => each.current.position[1] < CONTACT_HEIGHT && !each.tile.isGhost && isOnTable(each));
    setInstances(contactMesh, onTable.map(({ current }) => ({ model: contactModel(current, 0.012), data: PLAIN, glow: NO_GLOW })));
    const glowing = all.filter(({ tile }) => tile.glow);
    setInstances(
      lightMesh,
      glowing.filter(isOnTable).map(({ tile, current }) => ({ model: contactModel(current, 0.016), data: glowOf(tile), glow: NO_GLOW })),
    );

    gl.disable(gl.BLEND);
    if (isShadowStale) renderShadow();
    const glow = glowing.length > 0 ? prepareGlow(view) : null;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawLit(view, [floorMesh, ...furniture]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawSprites(view, contactMesh, false);
    drawSprites(view, lightMesh, true);
    // 後ろの牌が透けるよう、不透明な牌のあとに描く
    drawLit(view, [tileMesh, ghostMesh]);
    startFloating();
    drawLit(handCamera!, [floatingMesh], isHandLitEvenly);
    if (!glow) return;
    gl.disable(gl.DEPTH_TEST);
    drawScreen(glowOutput, [["uMask", glow.mask.texture], ["uBlur", glow.pong.texture]]);
    gl.enable(gl.DEPTH_TEST);
  }

  return {
    setTiles(tiles, { shouldAnimate, delayMs }) {
      if (!shouldAnimate) canSheen = false;
      const startedAt = performance.now() + delayMs;
      const previous = motions;
      if (previous.size !== tiles.length) isShadowStale = true;
      motions = new Map(
        tiles.map((tile): [string, Motion] => {
          const old = previous.get(tile.key);
          if (old && (old.tile.isFloating !== tile.isFloating || old.tile.isGhost !== tile.isGhost)) isShadowStale = true;
          if (old && isSamePose(old.tile.pose, tile.pose)) {
            return [tile.key, { ...old, tile, current: old.current === old.tile.pose ? tile.pose : old.current }];
          }
          isShadowStale = true;
          if (!shouldAnimate || previous.size === 0) return [tile.key, { tile, from: tile.pose, startedAt, current: tile.pose }];
          const from = old?.current ?? { ...tile.pose, position: add(tile.pose.position, [0, 0.9, 0]) };
          return [tile.key, { tile, from, startedAt, current: from }];
        }),
      );
      invalidate();
    },
    setRiichi(sides) {
      setInstances(
        stickMesh,
        SIDES.filter((side) => sides[side]).map((side) => ({ model: at(seatPoint(side, 0, 0.08, stick), TURN[side]), data: PLAIN, glow: NO_GLOW })),
      );
      isShadowStale = true;
      invalidate();
    },
    setPanel(drawPanel) {
      drawPanel(panelContext);
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, panelCanvas);
      finishTexture(gl.TEXTURE_2D);
      invalidate();
    },
    setCamera(next, hand, ratio, isHandEven) {
      isHandLitEvenly = isHandEven;
      camera = next;
      handCamera = hand;
      pixelRatio = ratio;
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(request);
      clearTimeout(sheenTimer);
      camera = null;
    },
  };
}
