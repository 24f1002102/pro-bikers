/**
 * Raw WebGL2 renderer for the About ride (no 3D library: the project has none and adding one needs approval).
 * Four programs: lit flat-shaded geometry, procedural road, procedural ground/sea, and textured sprites
 * (sign atlas, clouds, stencilled shadows).
 */
import { FLOATS_PER_VERTEX, MeshBuilder, multiply, perspective, project, viewFromBasis, type M4, type V3 } from "./geometry";
import type { CameraState } from "./camera";
import type { World } from "./world";

/** Vertex budget of the per-frame rider buffer (grows if ever exceeded). */
const RIDER_MAX = 9000;

const NOISE = /* glsl */ `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v=0.0; float a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
`;

const COMMON = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uCam;
uniform vec3 uFog;
uniform vec2 uFogRange;
vec3 light(vec3 n, vec3 base){
  float diff = max(dot(n, uSun), 0.0);
  float hemi = 0.5 + 0.5*n.y;
  vec3 amb = mix(vec3(0.46,0.41,0.37), vec3(0.66,0.73,0.84), hemi);
  return base * (amb*0.78 + vec3(1.0,0.92,0.78)*diff*0.78);
}
float fogF(vec3 p){ return smoothstep(uFogRange.x, uFogRange.y, length(p-uCam)); }
vec3 grade(vec3 c){
  c = pow(c, vec3(0.96));
  c = mix(c, c*vec3(1.04,1.0,0.95), 0.6);
  return c;
}
`;

const LIT_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec3 aNormal; in vec4 aColor;
uniform mat4 uVP;
out vec3 vPos; out vec3 vN; out vec4 vCol;
void main(){ vPos=aPos; vN=aNormal; vCol=aColor; gl_Position=uVP*vec4(aPos,1.0); }`;

const LIT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vN; in vec4 vCol;
out vec4 o;
${COMMON}
${NOISE}
void main(){
  vec3 n = normalize(gl_FrontFacing ? vN : -vN);
  float m = vCol.a;
  vec3 base = vCol.rgb;
  vec3 V = normalize(uCam - vPos);
  vec3 col;
  if (m > 3.5) {
    col = base * 1.2;
  } else if (m > 2.5) {
    float v = hash(floor(vPos.xz*1.7) + floor(vPos.y*2.0));
    col = light(n, base*(0.86 + 0.28*v));
  } else if (m > 1.5) {
    // glass: sky reflection + mullions + floor bands
    float h = abs(n.x) > abs(n.z) ? vPos.z : vPos.x;
    float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    vec3 sky = mix(vec3(0.55,0.68,0.80), vec3(0.93,0.86,0.76), clamp(0.5 - n.y*0.5, 0.0, 1.0));
    col = mix(base*0.75, sky, 0.35 + 0.5*fres);
    float frame = step(fract(vPos.y/3.6), 0.07) + step(fract(h/2.4), 0.05);
    col = mix(col, vec3(0.22,0.25,0.28), clamp(frame, 0.0, 1.0)*step(abs(n.y), 0.5));
    vec3 R = reflect(-uSun, n);
    col += vec3(1.0,0.95,0.85) * pow(max(dot(R, V), 0.0), 40.0) * 0.6;
    col = mix(light(n, col), col, 0.45);
  } else {
    col = light(n, base);
    if (m > 0.5 && abs(n.y) < 0.5) {
      float h = abs(n.x) > abs(n.z) ? vPos.z : vPos.x;
      vec2 cell = vec2(h/3.1, vPos.y/3.3);
      vec2 f = fract(cell);
      vec2 id = floor(cell);
      if (id.y < 0.5) {
        // ground floor: shopfronts and shutters
        float shop = step(0.08, f.x) * step(f.x, 0.92) * step(0.05, f.y) * step(f.y, 0.72);
        float r = hash(id + 7.0);
        vec3 sc = r < 0.5 ? vec3(0.32,0.30,0.28) : mix(vec3(0.85,0.7,0.48), vec3(0.45,0.52,0.56), r);
        col = mix(col, light(n, sc), shop);
      } else {
        float win = step(0.24, f.x) * step(f.x, 0.76) * step(0.3, f.y) * step(f.y, 0.8);
        float r = hash(id + floor(vPos.xz/40.0));
        float fres = pow(1.0 - max(dot(n, V), 0.0), 2.0);
        vec3 wc = mix(vec3(0.16,0.2,0.25), vec3(0.62,0.72,0.82), 0.25 + 0.45*fres);
        if (r > 0.86) wc = mix(wc, vec3(0.95,0.8,0.55), 0.35);
        float sill = step(0.24, f.x) * step(f.x, 0.76) * step(0.24, f.y) * step(f.y, 0.3);
        col = mix(col, wc, win);
        col = mix(col, col*1.12, sill);
      }
    }
  }
  col = grade(col);
  o = vec4(mix(col, uFog, fogF(vPos)), 1.0);
}`;

const ROAD_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec4 aRoad;
uniform mat4 uVP;
out vec3 vPos; out vec4 vRoad;
void main(){ vPos=aPos; vRoad=aRoad; gl_Position=uVP*vec4(aPos,1.0); }`;

const ROAD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos; in vec4 vRoad;
out vec4 o;
${COMMON}
${NOISE}
float band(float x, float a, float b, float w){ return smoothstep(a-w, a+w, x) * (1.0 - smoothstep(b-w, b+w, x)); }
void main(){
  float u = vRoad.x; float v = vRoad.y; float j = vRoad.z; float hw = vRoad.w;
  float au = abs(u);
  float aw = max(fwidth(u), 0.002) * 0.8;
  bool side = hw < 5.0;
  float jw = 6.8;
  bool junction = !side && abs(j) < jw;
  float grain = noise(vPos.xz*3.1)*0.5 + noise(vPos.xz*0.35)*0.5;
  vec3 asphalt = vec3(0.235,0.24,0.25) * (0.86 + 0.24*grain);
  // tyre polish along each lane
  asphalt *= 1.0 - 0.06*band(au, 1.6, 3.0, 0.4);
  vec3 col = asphalt;
  float curbIn = hw;
  float curbOut = hw + 0.28;
  if (!junction) {
    // kerb + paving
    vec3 pave = vec3(0.74,0.71,0.66) * (0.9 + 0.14*noise(vPos.xz*0.8));
    vec2 tile = fract(vec2(v, u)/1.25);
    float seam = 1.0 - 0.13*(1.0 - smoothstep(0.0, 0.05, min(min(tile.x, 1.0-tile.x), min(tile.y, 1.0-tile.y))));
    pave *= seam;
    float kerb = band(au, curbIn, curbOut, aw);
    float walk = smoothstep(curbOut - aw, curbOut + aw, au);
    col = mix(col, vec3(0.84,0.82,0.78), kerb);
    col = mix(col, pave, walk);
    col *= 1.0 - 0.35*band(au, curbIn - 0.12, curbIn, aw); // gutter shadow
  }
  // paint
  float wear = 0.82 + 0.18*noise(vPos.xz*2.3);
  vec3 paint = vec3(0.94,0.93,0.88) * wear;
  float lines = 0.0;
  if (!junction) {
    if (!side) lines += band(au, hw - 0.5, hw - 0.36, aw);
    float dash = step(fract(v / 7.0), 0.5);
    lines += band(au, -0.08, 0.08, aw) * dash;
  }
  if (!side) {
    float aj = abs(j);
    float zebra = step(jw + 0.4, aj) * step(aj, jw + 3.4) * step(fract(u / 1.1), 0.55) * step(au, hw - 0.7);
    float stop = band(aj, jw + 4.0, jw + 4.45, 0.02) * step(au, hw - 0.6) * step(0.0, u * j);
    lines += zebra + stop;
  }
  col = mix(col, paint, clamp(lines, 0.0, 1.0) * step(au, hw));
  col = light(vec3(0.0,1.0,0.0), col);
  col = grade(col);
  o = vec4(mix(col, uFog, fogF(vPos)), 1.0);
}`;

const GROUND_VS = /* glsl */ `#version 300 es
in vec3 aPos;
uniform mat4 uVP;
out vec3 vPos;
void main(){ vPos=aPos; gl_Position=uVP*vec4(aPos,1.0); }`;

const GROUND_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos;
out vec4 o;
uniform sampler2D uMask;
uniform vec4 uBounds;
uniform float uTime;
${COMMON}
${NOISE}
void main(){
  vec2 p = vPos.xz;
  vec4 m = texture(uMask, (p - uBounds.xy) * uBounds.zw);
  float n1 = fbm(p*0.012);
  float n2 = noise(p*0.09);
  vec3 grass = vec3(0.40,0.50,0.27);
  vec3 dry = vec3(0.63,0.57,0.40);
  vec3 earth = vec3(0.60,0.44,0.31);
  vec3 col = mix(grass, dry, smoothstep(0.35, 0.7, n1));
  col = mix(col, earth, smoothstep(0.62, 0.85, n2)*0.35);
  // urban lots: dusty pavement with faint plot lines
  vec3 lot = vec3(0.70,0.66,0.59) * (0.9 + 0.15*noise(p*0.5));
  vec2 plot = fract(p/14.0);
  lot *= 1.0 - 0.06*step(min(plot.x, plot.y), 0.04);
  col = mix(col, lot, smoothstep(0.15, 0.65, m.r));
  // beach
  vec3 sand = vec3(0.90,0.82,0.65) * (0.94 + 0.08*noise(p*0.7 + vec2(0.0, sin(p.x*0.3))));
  col = mix(col, sand, smoothstep(0.35, 0.65, m.b));
  vec3 n = vec3(0.0,1.0,0.0);
  col = light(n, col);
  // sea: depth from the mask, waves, foam at the shoreline, sun glints
  float w = m.g;
  if (w > 0.02) {
    float t = uTime;
    float waves = noise(p*0.08 + vec2(t*0.05, t*0.03)) * 0.6 + noise(p*0.35 - vec2(t*0.11, 0.0)) * 0.4;
    vec3 deep = vec3(0.07,0.30,0.43);
    vec3 shallow = vec3(0.20,0.60,0.64);
    vec3 sea = mix(shallow, deep, smoothstep(0.55, 1.0, w));
    sea *= 0.9 + 0.2*waves;
    vec3 V = normalize(uCam - vPos);
    vec3 wn = normalize(vec3((noise(p*0.6+t*0.2)-0.5)*0.5, 1.0, (noise(p*0.6-t*0.17)-0.5)*0.5));
    vec3 R = reflect(-uSun, wn);
    sea += vec3(1.0,0.93,0.8) * pow(max(dot(R, V), 0.0), 60.0) * 0.9;
    float fres = pow(1.0 - max(V.y, 0.0), 4.0);
    sea = mix(sea, vec3(0.74,0.80,0.86), fres*0.5);
    float foam = smoothstep(0.42, 0.5, w) * (1.0 - smoothstep(0.5, 0.62, w + 0.06*sin(p.x*0.15 + t*1.3)));
    sea = mix(sea, vec3(0.97,0.97,0.95), foam*0.85);
    col = mix(col, sea, smoothstep(0.42, 0.5, w));
  }
  col = grade(col);
  o = vec4(mix(col, uFog, fogF(vPos)), 1.0);
}`;

const SPRITE_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec2 aUV; in float aAlpha;
uniform mat4 uVP;
out vec3 vPos; out vec2 vUV; out float vA;
void main(){ vPos=aPos; vUV=aUV; vA=aAlpha; gl_Position=uVP*vec4(aPos,1.0); }`;

const SPRITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vPos; in vec2 vUV; in float vA;
out vec4 o;
uniform int uMode;
uniform sampler2D uTex;
uniform vec4 uColor;
uniform float uOpacity;
${COMMON}
void main(){
  float f = fogF(vPos);
  if (uMode == 0) {
    vec4 c = texture(uTex, vUV); // premultiplied
    vec3 lit = c.rgb * 0.98;
    o = vec4(mix(lit, uFog * c.a, f), c.a);
  } else if (uMode == 1) {
    vec4 c = texture(uTex, vUV);
    float d = length(vPos - uCam);
    float k = vA * uOpacity * smoothstep(8.0, 90.0, d);
    o = vec4(c.rgb * k, c.a * k);
  } else if (uMode == 2) {
    float a = uColor.a * (1.0 - f);
    o = vec4(uColor.rgb * a, a);
  } else {
    float r = length(vUV - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.35, 1.0, r)) * uColor.a * (1.0 - f);
    o = vec4(uColor.rgb * a, a);
  }
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const mk = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(sh) || "shader compile failed");
    return sh;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "link failed");
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    u(name: string) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(p, name));
      return uniforms.get(name)!;
    },
    a(name: string) {
      return gl.getAttribLocation(p, name);
    },
  };
}
type Program = ReturnType<typeof compile>;

interface Mesh {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
  count: number;
}

export interface FrameInput {
  cam: CameraState;
  rider: MeshBuilder;
  /** Rider ground position (blob shadow). */
  riderPos: V3;
  riderHeading: number;
  /** Seconds, for water. */
  time: number;
  /** Cloud layer opacity (0 once the camera is below them). */
  cloudOpacity: number;
}

export class RideRenderer {
  private gl: WebGL2RenderingContext;
  private lit: Program;
  private road: Program;
  private ground: Program;
  private sprite: Program;
  private meshes: Record<string, Mesh> = {};
  private textures: Record<string, WebGLTexture> = {};
  private bounds: World["bounds"];
  private center: { x: number; z: number };
  vp: M4 = new Float32Array(16);
  width = 1;
  height = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    world: World,
    atlas: HTMLCanvasElement,
    cloud: HTMLCanvasElement,
    mask: HTMLCanvasElement,
  ) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, stencil: true, powerPreference: "high-performance" });
    if (!gl || gl.isContextLost()) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.lit = compile(gl, LIT_VS, LIT_FS);
    this.road = compile(gl, ROAD_VS, ROAD_FS);
    this.ground = compile(gl, GROUND_VS, GROUND_FS);
    this.sprite = compile(gl, SPRITE_VS, SPRITE_FS);
    this.bounds = world.bounds;
    this.center = { x: (world.bounds.minX + world.bounds.maxX) / 2, z: (world.bounds.minZ + world.bounds.maxZ) / 2 };

    this.meshes.lit = this.litMesh(world.lit.data.subarray(0, world.lit.count), gl.STATIC_DRAW);
    this.meshes.rider = this.litMesh(new Float32Array(RIDER_MAX * FLOATS_PER_VERTEX), gl.DYNAMIC_DRAW);
    this.meshes.rider.count = 0;
    this.meshes.road = this.mesh(this.road, world.roads, [
      ["aPos", 3],
      ["aRoad", 4],
    ]);
    const G = 6000;
    const { x: gx, z: gz } = this.center;
    this.meshes.ground = this.mesh(
      this.ground,
      new Float32Array([gx - G, 0, gz - G, gx + G, 0, gz - G, gx + G, 0, gz + G, gx - G, 0, gz - G, gx + G, 0, gz + G, gx - G, 0, gz + G]),
      [["aPos", 3]],
    );
    const withAlpha = (src: Float32Array, stride: number) => {
      // pos3 + uv2 → pos3 + uv2 + alpha
      const n = src.length / stride;
      const out = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        out.set(src.subarray(i * stride, i * stride + 5), i * 6);
        out[i * 6 + 5] = 1;
      }
      return out;
    };
    const spriteLayout: [string, number][] = [
      ["aPos", 3],
      ["aUV", 2],
      ["aAlpha", 1],
    ];
    this.meshes.decals = this.mesh(this.sprite, withAlpha(world.decals, 5), spriteLayout);
    this.meshes.clouds = this.mesh(this.sprite, world.clouds, spriteLayout);
    const sh = world.shadows;
    const shadowData = new Float32Array((sh.length / 3) * 6);
    for (let i = 0; i < sh.length / 3; i++) shadowData.set([sh[i * 3], sh[i * 3 + 1], sh[i * 3 + 2], 0, 0, 1], i * 6);
    this.meshes.shadows = this.mesh(this.sprite, shadowData, spriteLayout);
    this.meshes.blob = this.mesh(this.sprite, new Float32Array(36), spriteLayout, gl.DYNAMIC_DRAW);

    this.textures.atlas = this.texture(atlas, true);
    this.textures.cloud = this.texture(cloud, true);
    this.textures.mask = this.texture(mask, false);
  }

  private litMesh(data: Float32Array, usage: number): Mesh {
    return this.mesh(
      this.lit,
      data,
      [
        ["aPos", 3],
        ["aNormal", 3],
        ["aColor", 4],
      ],
      usage,
    );
  }

  private mesh(prog: Program, data: Float32Array, layout: [string, number][], usage?: number): Mesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage ?? gl.STATIC_DRAW);
    const stride = layout.reduce((a, [, n]) => a + n, 0);
    let off = 0;
    for (const [name, n] of layout) {
      const loc = prog.a(name);
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4);
      }
      off += n;
    }
    gl.bindVertexArray(null);
    return { vao, buf, count: data.length / stride };
  }

  private texture(src: HTMLCanvasElement, mips: boolean) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const ext = gl.getExtension("EXT_texture_filter_anisotropic");
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    return t;
  }

  resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = cssW;
    this.height = cssH;
  }

  /** Screen position (CSS px) of a world point, or null when behind the camera. */
  toScreen(p: V3): { x: number; y: number } | null {
    const q = project(this.vp, p);
    if (q.w <= 0) return null;
    return { x: ((q.x + 1) / 2) * this.width, y: ((1 - q.y) / 2) * this.height };
  }

  render(f: FrameInput) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const { cam } = f;
    const aspect = this.canvas.width / this.canvas.height;
    const proj = perspective(cam.fov, aspect, cam.near, cam.far, -cam.frameX, -cam.frameY);
    const view = viewFromBasis(cam.eye, cam.target, cam.right);
    this.vp = multiply(proj, view);

    // rider geometry for this frame
    const r = this.meshes.rider;
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buf);
    const riderData = f.rider.data.subarray(0, f.rider.count);
    if (riderData.byteLength > RIDER_MAX * FLOATS_PER_VERTEX * 4) gl.bufferData(gl.ARRAY_BUFFER, riderData, gl.DYNAMIC_DRAW);
    else gl.bufferSubData(gl.ARRAY_BUFFER, 0, riderData);
    r.count = f.rider.vertices;
    // blob shadow quad under the bike
    {
      const [x, , z] = f.riderPos;
      const c = Math.cos(f.riderHeading);
      const s = Math.sin(f.riderHeading);
      const P = (u: number, v: number) => [x + u * c - v * s + 0.25, 0.1, z + u * s + v * c + 0.15];
      const L = 1.15;
      const W = 0.5;
      const q = [P(-L, -W), P(L, -W), P(L, W), P(-L, W)];
      const uvs = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const data: number[] = [];
      for (const k of [0, 1, 2, 0, 2, 3]) data.push(...q[k], ...uvs[k], 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.meshes.blob.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(data));
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.STENCIL_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    const sun = normalizeV([-0.55, 0.78, -0.35]);
    const fog: V3 = cam.fogColor;
    const common = (p: Program) => {
      gl.useProgram(p.p);
      gl.uniformMatrix4fv(p.u("uVP"), false, this.vp);
      gl.uniform3fv(p.u("uSun"), sun);
      gl.uniform3fv(p.u("uCam"), cam.eye);
      gl.uniform3fv(p.u("uFog"), fog);
      gl.uniform2f(p.u("uFogRange"), cam.fogNear, cam.fogFar);
    };
    const draw = (m: Mesh, count = m.count) => {
      if (!count) return;
      gl.bindVertexArray(m.vao);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };

    // ground
    common(this.ground);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures.mask);
    gl.uniform1i(this.ground.u("uMask"), 0);
    const b = this.bounds;
    gl.uniform4f(this.ground.u("uBounds"), b.minX, b.minZ, 1 / (b.maxX - b.minX), 1 / (b.maxZ - b.minZ));
    gl.uniform1f(this.ground.u("uTime"), f.time);
    draw(this.meshes.ground);

    // roads (pulled towards the camera so they never fight the ground)
    common(this.road);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -4);
    draw(this.meshes.road);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // buildings, props, rider
    common(this.lit);
    draw(this.meshes.lit);
    draw(r);

    // sprites: premultiplied alpha
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    common(this.sprite);
    gl.uniform1i(this.sprite.u("uTex"), 0);

    // painted years + signs
    gl.bindTexture(gl.TEXTURE_2D, this.textures.atlas);
    gl.uniform1i(this.sprite.u("uMode"), 0);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-3, -6);
    draw(this.meshes.decals);

    // shadows: stencilled so overlaps never double-darken
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.uniform1i(this.sprite.u("uMode"), 2);
    gl.uniform4f(this.sprite.u("uColor"), 0.06, 0.08, 0.16, 0.36);
    draw(this.meshes.shadows);
    gl.uniform1i(this.sprite.u("uMode"), 3);
    gl.uniform4f(this.sprite.u("uColor"), 0.03, 0.04, 0.08, 0.5);
    draw(this.meshes.blob);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // clouds
    if (f.cloudOpacity > 0.001) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures.cloud);
      gl.uniform1i(this.sprite.u("uMode"), 1);
      gl.uniform1f(this.sprite.u("uOpacity"), f.cloudOpacity);
      draw(this.meshes.clouds);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    for (const m of Object.values(this.meshes)) {
      gl.deleteBuffer(m.buf);
      gl.deleteVertexArray(m.vao);
    }
    for (const t of Object.values(this.textures)) gl.deleteTexture(t);
    for (const p of [this.lit, this.road, this.ground, this.sprite]) gl.deleteProgram(p.p);
    // the context is left alive: a remount (fast refresh, route back) reuses the same canvas
  }
}

function normalizeV(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
