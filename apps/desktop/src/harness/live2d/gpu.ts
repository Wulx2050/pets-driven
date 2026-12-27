import type { Batch } from "./vertices";

// Positions are in Cubism units. Leave space for the free arm and hem.
// All three roles share a single small context rather than a screen-sized
// canvas or one GPU context per visible desktop companion.
export const halfWidth = 0.77;
export const halfHeight = 1.12;
const vertex = `#version 300 es
layout(location=0) in vec2 p;
layout(location=1) in vec2 t;
layout(location=2) in float alpha;
out vec2 uv; out float a;
void main(){
  gl_Position=vec4(p.x/${halfWidth},p.y/${halfHeight},0.,1.);
  uv=t; a=alpha;
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec2 uv; in float a;
out vec4 color;
void main(){color=texture(atlas,uv,-0.38)*a;}`;
type GpuData = { texture: WebGLTexture | null; vbo: WebGLBuffer | null; ibo: WebGLBuffer | null };
export type Surface = { canvas: HTMLCanvasElement; w: number; h: number; top: number };
export function renderer() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
  });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [kind, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? "Vertex shader unavailable");
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("Cannot link model shader");
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL shader program binding.
  gl.useProgram(program);
  gl.enable(gl.BLEND);
  gl.enable(gl.SCISSOR_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const assets = new WeakMap<Batch, GpuData>();
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
  return (b: Batch, pixels: number): Surface | undefined => {
    if (gl.isContextLost()) return;
    const w = Math.ceil(pixels * halfWidth),
      h = Math.ceil(pixels * halfHeight);
    if (w > canvas.width || h > canvas.height) {
      canvas.width = Math.ceil(w / 128) * 128;
      canvas.height = Math.ceil(h / 128) * 128;
    }
    let state = assets.get(b);
    if (!state) {
      state = { texture: gl.createTexture(), vbo: gl.createBuffer(), ibo: gl.createBuffer() };
      gl.bindTexture(gl.TEXTURE_2D, state.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b.image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, state.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.indices, gl.STATIC_DRAW);
      assets.set(b, state);
    }
    gl.bindTexture(gl.TEXTURE_2D, state.texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, b.points, gl.STREAM_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, state.ibo);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, i === 2 ? 1 : 2, gl.FLOAT, false, 20, i * 8);
    }
    gl.viewport(0, 0, w, h);
    gl.scissor(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, b.indices.length, gl.UNSIGNED_SHORT, 0);
    return { canvas, w, h, top: canvas.height - h };
  };
}
