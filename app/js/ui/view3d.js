// The 3D view: the house with its points and conduits, drawn with WebGL (no library: the content policy allows only our own files).
// Drag turns it, Shift + drag or two fingers move it, the wheel or a pinch zooms; the arrow keys and + and − do the same.
import { buildScene } from '../output/scene.js';
import { floorsOf } from '../core/model.js';
import { t } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const VERTEX = 'attribute vec3 p,n,c;uniform mat4 m;varying vec3 v;void main(){gl_Position=m*vec4(p,1.);float s=.62+.38*abs(dot(n,normalize(vec3(.35,.55,.78))));v=c*s;}';
const FRAGMENT = 'precision mediump float;varying vec3 v;uniform float a;void main(){gl_FragColor=vec4(v*a,a);}';
const FOV = 0.7;                                                      // radians, half of it up and half down

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The camera: a point `far` metres from `at`, turned `yaw` around and `pitch` up. y of the plan goes down the sheet, so it is flipped. */
export function matrix({ at, far, yaw, pitch }, aspect) {
  const back = [Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)], right = [Math.cos(yaw), Math.sin(yaw), 0], up = cross(back, right);
  const c = [at[0], -at[1], at[2]], eye = c.map((x, i) => x + back[i] * far), f = 1 / Math.tan(FOV / 2), near = far / 50, end = far * 20, k = (end + near) / (near - end), q = (2 * end * near) / (near - end);
  const row = (v, s) => [v[0] * s, -v[1] * s, v[2] * s, -dot(v, eye) * s], X = row(right, f / aspect), Y = row(up, f), B = row(back, 1);
  const Z = [B[0] * k, B[1] * k, B[2] * k, B[3] * k + q], W = B.map((x) => -x);
  return { m: [0, 1, 2, 3].flatMap((i) => [X[i], Y[i], Z[i], W[i]]), right, up };
}

export class View3D {
  constructor(app) {
    this.app = app;
    this.see = { runs: true, furniture: true, clear: true, floorId: null };
  }

  open() {
    const { store } = this.app, floors = [...floorsOf(store.project)], many = store.project.buildings.length > 1;
    const d = this.dialog = document.createElement('dialog');
    d.className = 'view3d';
    d.setAttribute('aria-label', t('3D view'));
    const box = (k, label) => `<label><input type="checkbox" data-see="${k}"${this.see[k] ? ' checked' : ''}> ${esc(label)}</label>`;
    d.innerHTML = `<div class="row"><h2>${esc(t('3D view'))}</h2><label>${esc(t('Floor'))} <select><option value="">${esc(t('The whole house'))}</option>${floors.map(({ building: b, floor: f }) => `<option value="${esc(f.id)}">${esc([many && t(b.name), t(f.name)].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`
      + `${box('runs', t('Conduits'))}${box('furniture', t('Furniture'))}${box('clear', t('See-through walls'))}<button class="btn" data-close>${esc(t('Close'))}</button></div>`
      + `<canvas tabindex="0" role="img" aria-label="${esc(t('The house in 3D. Arrow keys turn it, + and − zoom.'))}"></canvas><p class="muted">${esc(matchMedia('(pointer: coarse)').matches ? t('Drag to turn, two fingers to move, pinch to zoom. Heights of conduits and furniture are indicative.') : t('Drag to turn, Shift + drag to move, wheel to zoom. Heights of conduits and furniture are an indication.'))}</p>`;
    document.body.append(d);
    this.canvas = d.querySelector('canvas');
    if (!floors.some(({ floor }) => floor.id === this.see.floorId)) this.see.floorId = null;
    d.querySelector('select').value = this.see.floorId ?? '';
    d.addEventListener('close', () => { this.sight?.disconnect(); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.gl = null; d.remove(); });
    d.querySelector('[data-close]').onclick = () => d.close();
    d.addEventListener('change', (e) => { if (e.target.dataset.see) this.see[e.target.dataset.see] = e.target.checked; else this.see.floorId = e.target.value || null; this.load(!e.target.dataset.see); });
    d.showModal();
    if (!this.start()) { this.canvas.replaceWith(Object.assign(document.createElement('p'), { textContent: t('This browser cannot show 3D (WebGL is off).') })); return; }
    this.moves();
    this.load(true);
    this.sight = new ResizeObserver(() => this.draw());
    this.sight.observe(this.canvas);
    this.canvas.focus();
  }

  start() {
    const gl = this.gl = this.canvas.getContext('webgl', { antialias: true });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(program, s); }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    this.at = { m: gl.getUniformLocation(program, 'm'), a: gl.getUniformLocation(program, 'a'), attr: ['p', 'n', 'c'].map((k) => gl.getAttribLocation(program, k)) };
    this.buffers = { solid: gl.createBuffer(), walls: gl.createBuffer() };
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  /** Build the triangles again; fit: and look at the whole of it. */
  load(fit) {
    const { gl } = this, s = buildScene(this.app.store.project, this.app.analysis, this.see);
    this.count = {};
    for (const k of ['solid', 'walls']) { gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[k]); gl.bufferData(gl.ARRAY_BUFFER, s[k], gl.STATIC_DRAW); this.count[k] = s[k].length / 9; }
    if (fit) this.camera = { at: s.centre, far: s.size * Math.max(1.25, (1.35 * this.canvas.clientHeight) / (this.canvas.clientWidth || 1)), yaw: this.camera?.yaw ?? -0.5, pitch: this.camera?.pitch ?? 0.85 };
    this.draw();
  }

  draw() {
    const { gl, canvas } = this;
    if (!gl || !this.camera) return;
    const r = canvas.getBoundingClientRect(), k = window.devicePixelRatio || 1, w = Math.max(1, Math.round(r.width * k)), h = Math.max(1, Math.round(r.height * k));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    this.view = matrix(this.camera, w / h);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.at.m, false, this.view.m);
    const part = (name, alpha) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[name]);
      this.at.attr.forEach((a, i) => { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 36, i * 12); });
      gl.uniform1f(this.at.a, alpha);
      gl.drawArrays(gl.TRIANGLES, 0, this.count[name]);
    };
    part('solid', 1);
    if (this.see.clear) { gl.enable(gl.BLEND); gl.depthMask(false); part('walls', 0.22); gl.depthMask(true); gl.disable(gl.BLEND); } else part('walls', 1);
  }

  turn(dx, dy) { const c = this.camera; c.yaw -= dx; c.pitch = Math.max(-0.2, Math.min(1.56, c.pitch + dy)); this.draw(); }
  zoom(k) { this.camera.far = Math.max(0.5, Math.min(400, this.camera.far * k)); this.draw(); }
  /** Move the place that is looked at by so many pixels. */
  move(dx, dy) {
    const c = this.camera, k = (2 * c.far * Math.tan(FOV / 2)) / this.canvas.clientHeight, { right, up } = this.view, by = [0, 1, 2].map((i) => (-right[i] * dx + up[i] * dy) * k);
    c.at = [c.at[0] + by[0], c.at[1] - by[1], c.at[2] + by[2]];
    this.draw();
  }

  moves() {
    const el = this.canvas, fingers = new Map();
    const mid = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    el.addEventListener('pointermove', (e) => {
      const p = fingers.get(e.pointerId);
      if (!p) return;
      const two = fingers.size === 2 ? mid() : null, dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (two) { const n = mid(); this.move(n.x - two.x, n.y - two.y); this.zoom(two.d / n.d); } else if (e.shiftKey || e.buttons & 6) this.move(dx, dy); else this.turn(dx * 0.008, dy * 0.008);
    });
    for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, (e) => fingers.delete(e.pointerId));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002)); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      const go = { ArrowLeft: () => this.turn(-0.1, 0), ArrowRight: () => this.turn(0.1, 0), ArrowUp: () => this.turn(0, 0.1), ArrowDown: () => this.turn(0, -0.1), '+': () => this.zoom(0.85), '=': () => this.zoom(0.85), '-': () => this.zoom(1.18) }[e.key];
      if (go) { e.preventDefault(); e.stopPropagation(); go(); }
    });
  }
}
