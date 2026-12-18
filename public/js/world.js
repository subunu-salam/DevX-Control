// The 3D harbour. One small low-poly world for the whole app: an ocean, a quay, a lighthouse and one ship per project.
// How far a ship sits from the shore is its real answer time, on the same scale as the board. Pages are places in this
// world, so moving between them flies the camera. Nothing here is needed to use the app: without WebGL it never loads.
import * as T from '/vendor/three.module.min.js';
import { HULLS } from './lib/fleetscale.js';

const COAST = -24, REACH = 62; // metres of water between the quay and the slowest project
const BOXES = ['#ff6f52', '#ffc53d', '#24c1d6', '#f7f3e8', '#1f9e8f', '#e0456b'];
const DAY = { top: '#2fa9dc', low: '#fdf1d8', glow: '#ffc890', shallow: '#58e0cf', deep: '#0583a6', crest: '#f2fffc', sky: '#eefaff', ground: '#d8c3a2', sun: '#fff1d6' };
const NIGHT = { top: '#03122a', low: '#1a6a86', glow: '#8fdcf0', shallow: '#129a9a', deep: '#053049', crest: '#a8f0ee', sky: '#6aa9d8', ground: '#3a4a66', sun: '#bfe0ff' };

/* ---------- waves: the same sum in the shader and here, so ships ride the water they are drawn on ---------- */
const WAVES = [[0.8, 0.6, 0.16, 0.42, 0.9], [-0.5, 0.86, 0.27, 0.24, 1.3], [0.96, -0.28, 0.46, 0.13, 1.9], [0.2, -0.98, 0.83, 0.06, 2.7]];
const calm = (x) => { const k = Math.min(1, Math.max(0, (x - COAST) / 16)); return 0.18 + 0.82 * k * k * (3 - 2 * k); };
export function waveAt(x, z, t) { let y = 0; for (const [dx, dz, k, a, s] of WAVES) y += a * Math.sin((dx * x + dz * z) * k + t * s); return y * calm(x); }

const VERT = `
uniform float uT; varying vec3 vP; varying float vH;
float calm(float x){ float k=clamp((x-(${COAST}.0))/16.,0.,1.); return .18+.82*k*k*(3.-2.*k); }
void main(){ vec3 p=(modelMatrix*vec4(position,1.)).xyz; float y=0.;
${WAVES.map(([dx, dz, k, a, s]) => `y+=${a.toFixed(3)}*sin(dot(p.xz,vec2(${dx.toFixed(3)},${dz.toFixed(3)}))*${k.toFixed(3)}+uT*${s.toFixed(3)});`).join('\n')}
p.y=y*calm(p.x); vH=p.y; vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const FRAG = `
uniform vec3 uShallow,uDeep,uCrest,uLow,uTop,uSun,uSunDir; uniform float uT,uNight; uniform float uLines[4]; varying vec3 vP; varying float vH;
void main(){ vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); if(n.y<0.)n=-n; vec3 v=normalize(cameraPosition-vP);
float out_=clamp((vP.x-(${COAST}.0))/60.,0.,1.); vec3 c=mix(uShallow,uDeep,pow(out_,.62));
c*=.74+.42*max(0.,dot(n,normalize(vec3(-.35,.9,.3)))); float f=pow(1.-max(0.,dot(n,v)),3.2); c=mix(c,mix(uTop,uLow,.45),f*.42);
float s=pow(max(0.,dot(reflect(-uSunDir,n),v)),46.); c+=uSun*s*mix(.85,.6,uNight);
c=mix(c,uCrest,smoothstep(.46,.86,vH)*.5);
float shore=vP.x-(${COAST}.0)+sin(vP.z*.55)*.5; c=mix(c,uCrest,smoothstep(1.5,0.,abs(shore-.9-sin(uT*.7)*.6))*.65);
for(int i=0;i<4;i++){ float d=abs(vP.x+sin(vP.z*.16+1.3)*.9-uLines[i]); float w=fwidth(vP.x)*1.2+.05; float dash=step(.42,fract(vP.z*.28)); c=mix(c,uCrest,smoothstep(w,0.,d)*dash*.75); }
float fog=smoothstep(70.,190.,length(vP-cameraPosition)); c=mix(c,uLow,fog); gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`;

const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Solid between two outlines with the same number of points: hulls, rocks, roofs. */
function loft(top, bottom, y1, y0) {
  const p = []; const n = top.length; const tri = (...v) => v.forEach((q) => p.push(...q)); const a = top.map(([x, z]) => [x, y1, z]); const b = bottom.map(([x, z]) => [x, y0, z]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(a[i], b[j], b[i]); tri(a[i], a[j], b[j]); if (i > 0 && i < n - 1) { tri(a[0], a[j], a[i]); tri(b[0], b[i], b[j]); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}
const ring = (pts, k, sx = 0) => pts.map(([x, z]) => [x * k + sx, z * k]);

export function createWorld(canvas, { onPick, onHover } = {}) {
  const r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(32, 2, 0.5, 600);
  const mats = new Map(); const geos = new Map();
  const mat = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new T.MeshLambertMaterial({ color: c, flatShading: true, side: o.two ? T.DoubleSide : T.FrontSide, ...(o.glow ? { emissive: o.glow, emissiveIntensity: 0 } : {}) })); return mats.get(k); };
  const geo = (k, make) => { if (!geos.has(k)) geos.set(k, make()); return geos.get(k); };
  const box = (w, h, d) => geo(`b${w},${h},${d}`, () => new T.BoxGeometry(w, h, d));
  const cyl = (a, b, h, n = 10) => geo(`c${a},${b},${h},${n}`, () => new T.CylinderGeometry(a, b, h, n));
  const put = (parent, g, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };

  /* ---------- sky, sun, light ---------- */
  const u = { uT: { value: 0 }, uNight: { value: 0 }, uSunDir: { value: new T.Vector3(0.55, 0.32, -0.77).normalize() }, uLines: { value: [0, 0, 0, 0] } };
  for (const k of ['Shallow', 'Deep', 'Crest', 'Low', 'Sun', 'Top', 'Glow']) u[`u${k}`] = { value: new T.Color() };
  const sky = put(scene, new T.SphereGeometry(400, 24, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 uTop,uLow,uGlow,uSun,uSunDir; uniform float uNight; varying vec3 vD;
      float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
      void main(){ vec3 d=normalize(vD); float y=max(0.,d.y); vec3 c=mix(uLow,uTop,pow(clamp(y*2.6,0.,1.),.62)); float s=max(0.,dot(d,uSunDir));
      c=mix(c,uGlow,pow(s,10.)*.55); c+=uSun*smoothstep(.9972,.9985,s)*mix(1.,.8,uNight);
      vec2 g=vec2(atan(d.x,d.z)*60.,d.y*90.); vec2 i=floor(g); float st=step(.988,h(i))*smoothstep(.34,.0,length(fract(g)-.5)); c+=st*uNight*smoothstep(.02,.2,y)*.9;
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
      }` })); sky.renderOrder = -1;
  const hemi = new T.HemisphereLight('#fff', '#fff', 1.5); const sun = new T.DirectionalLight('#fff', 2.4); sun.position.set(-18, 34, 26); scene.add(hemi, sun);

  /* ---------- ocean ---------- */
  const sea = new T.PlaneGeometry(250, 190, 150, 110); sea.rotateX(-Math.PI / 2);
  put(scene, sea, new T.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG }), 62, 0, -30).frustumCulled = false;
  const far = put(scene, new T.PlaneGeometry(900, 900), new T.ShaderMaterial({ uniforms: u, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `uniform vec3 uLow; void main(){ gl_FragColor=vec4(uLow,1.);\n#include <colorspace_fragment>\n}` }), 0, -2.2, 0); far.rotation.x = -Math.PI / 2;

  /* ---------- land ---------- */
  const land = new T.Group(); scene.add(land);
  const hills = new T.PlaneGeometry(90, 130, 30, 40); hills.rotateX(-Math.PI / 2); const hp = hills.attributes.position; const cols = []; const c1 = new T.Color();
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), z = hp.getZ(i); const inland = Math.max(0, (32 - x) / 40);
    const y = inland * (6 + 5 * Math.sin(x * 0.12 + 2) * Math.cos(z * 0.09) + 3.2 * Math.sin(z * 0.21 + x * 0.3)) * Math.min(1, inland * 1.7) + (x > 34 ? -3 : 0.2);
    hp.setY(i, y);
  }
  const flat = hills.toNonIndexed(); const fp = flat.attributes.position;
  for (let i = 0; i < fp.count; i += 3) { const y = (fp.getY(i) + fp.getY(i + 1) + fp.getY(i + 2)) / 3; c1.set(y < 0.9 ? '#f6d9a0' : y < 3.4 ? '#7cc47a' : y < 7 ? '#4fa36d' : '#2f7f68'); c1.offsetHSL(0, 0, (Math.sin(i * 12.9) * 0.5) * 0.04); for (let k = 0; k < 3; k++) cols.push(c1.r, c1.g, c1.b); }
  flat.setAttribute('color', new T.Float32BufferAttribute(cols, 3)); flat.computeVertexNormals();
  put(land, flat, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }), -68, 0, -8);
  put(land, box(11, 2.4, 62), mat('#e9dcc3'), -29.5, 0.2, 0); put(land, box(0.5, 0.5, 62), mat('#ffc53d'), -24.1, 1.5, 0);
  for (let i = 0; i < 9; i++) put(land, cyl(0.28, 0.34, 1), mat('#16424c'), -24.4, 1.8, -26 + i * 6.5);
  const tree = (x, z, s) => { const g = new T.Group(); put(g, cyl(0.16, 0.2, 1, 5), mat('#8a5a44'), 0, 0.5, 0); put(g, cyl(0, 1.1, 1.9, 6), mat('#2f8f6b'), 0, 1.7, 0); put(g, cyl(0, 0.8, 1.5, 6), mat('#43a87c'), 0, 2.6, 0); g.position.set(x, 1.3, z); g.scale.setScalar(s); land.add(g); };
  [[-35.5, -24, 1], [-36, -19, 1.3], [-35, 9, 1], [-36.5, 13, 1.4], [-35.4, 27, 1.1], [-36.4, 2.5, 1.2], [-35.2, -5.5, .9]].forEach((a) => tree(...a));
  /* town: windows light up at night */
  const lit = mat('#16424c', { glow: '#ffd27a' });
  const house = (x, z, w, h, d, wall, roof) => { const g = new T.Group(); put(g, box(w, h, d), mat(wall), 0, h / 2, 0); put(g, loft([[-w / 2 - .2, 0], [w / 2 + .2, 0], [w / 2 + .2, 0], [-w / 2 - .2, 0]], [[-w / 2 - .2, d / 2 + .2], [w / 2 + .2, d / 2 + .2], [w / 2 + .2, -d / 2 - .2], [-w / 2 - .2, -d / 2 - .2]], h + 1.1, h), mat(roof, { two: 1 })); for (let i = 0; i < Math.floor(h / 1.3); i++) for (let j = 0; j < Math.floor(d / 1.1); j++) put(g, box(0.08, 0.6, 0.45), lit, w / 2 + 0.02, 0.9 + i * 1.25, -d / 2 + 0.8 + j * 1.05); g.position.set(x, 1.4, z); land.add(g); };
  house(-32, -2.5, 2.6, 2.8, 3.4, '#f7f3e8', '#ff6f52'); house(-31.6, 2, 2.4, 4.1, 3, '#ffd9a8', '#1f9e8f'); house(-32.2, 6.2, 2.8, 2.7, 3.6, '#bfe8e2', '#e0456b'); house(-35.2, 5, 2.4, 5.2, 2.6, '#f7f3e8', '#2f6fb5'); house(-35.4, -1.4, 2.2, 4, 2.6, '#ffc9b5', '#ffc53d');
  /* container yard */
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) for (let k = 0; k <= hash(`${i}${j}`) % 4; k++) put(land, box(2.5, 1, 1.05), mat(BOXES[hash(`y${i}${j}${k}`) % BOXES.length]), -33 + i * 2.7 - (i > 2 ? 0.1 : 0), 1.9 + k * 1.02, 13.5 + j * 1.9);
  /* crane over the shipyard, with a hull being built under it */
  const crane = new T.Group(); for (const [x, z] of [[-2, -2.4], [-2, 2.4], [2, -2.4], [2, 2.4]]) put(crane, box(0.45, 8, 0.45), mat('#ffc53d'), x, 4, z);
  put(crane, box(4.5, 0.5, 5.3), mat('#ffc53d'), 0, 8, 0); const boom = new T.Group(); put(boom, box(15, 0.5, 0.9), mat('#ff6f52'), 3.4, 0, 0); put(boom, box(0.4, 2.6, 0.4), mat('#ff6f52'), 0, 1.4, 0); put(boom, box(1.6, 1.2, 1.4), mat('#f7f3e8'), -2.6, 0.7, 0); boom.position.y = 8.6; crane.add(boom);
  const trolley = new T.Group(); put(trolley, box(0.9, 0.4, 1.1), mat('#16424c'), 0, -0.4, 0); const rope = put(trolley, cyl(0.04, 0.04, 1, 4), mat('#16424c'), 0, -2, 0); const load = put(trolley, box(2.3, 0.95, 1), mat('#24c1d6'), 0, -4, 0); boom.add(trolley);
  crane.position.set(-28.5, 1.4, -14); land.add(crane);
  /* breakwater and lighthouse */
  for (let i = 0; i < 12; i++) { const m = put(land, geo('rock', () => new T.IcosahedronGeometry(1.5, 0)), mat(i % 2 ? '#8fa9a8' : '#a9bfbb'), -23 + i * 1.15, -0.2, -27 + Math.sin(i * 2) * 0.5); m.rotation.set(i, i * 2, i * 3); m.scale.setScalar(0.85 + (hash(`r${i}`) % 5) / 12); }
  const light = new T.Group(); put(light, cyl(3, 3.8, 2.2, 8), mat('#8fa9a8'), 0, 0.2, 0);
  for (let i = 0; i < 5; i++) put(light, cyl(1.32 - i * 0.13, 1.45 - i * 0.13, 1.6, 12), mat(i % 2 ? '#ff6f52' : '#fffaf0'), 0, 2.1 + i * 1.6, 0);
  put(light, cyl(1.15, 1.15, 0.25, 12), mat('#16424c'), 0, 9.4, 0); const lamp = put(light, cyl(0.6, 0.6, 1.1, 10), mat('#ffe9a8', { glow: '#ffd27a' }), 0, 10, 0); put(light, cyl(0, 1, 1, 12), mat('#e0456b'), 0, 11.1, 0);
  const beamMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: u, vertexShader: 'varying float vX; varying vec3 vN,vV; void main(){ vX=uv.y; vec4 p=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-p.xyz); gl_Position=projectionMatrix*p; }', fragmentShader: `uniform float uNight; uniform vec3 uGlow; varying float vX; varying vec3 vN,vV; void main(){ float e=pow(abs(dot(vN,vV)),1.4); gl_FragColor=vec4(vec3(1.,.9,.66),pow(vX,1.6)*e*(.05+.3*uNight)); }` });
  const beams = new T.Group(); for (const s of [1, -1]) { const g = new T.CylinderGeometry(0.4, 5, 58, 18, 1, true); g.rotateZ(Math.PI / 2 * s); g.translate(29 * s, 0, 0); put(beams, g, beamMat); } beams.position.y = 10; light.add(beams); light.position.set(-9, 0, -27); land.add(light);

  /* ---------- gulls, clouds, smoke ---------- */
  const wing = geo('wing', () => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, .22, 0, 0, -.22, 1.1, 0, -.1], 3)); g.computeVertexNormals(); return g; });
  const gulls = Array.from({ length: 7 }, (_, i) => { const g = new T.Group(); const a = put(g, wing, mat('#ffffff', { two: 1 })); const b = put(g, wing, mat('#ffffff', { two: 1 })); b.scale.x = -1; scene.add(g); return { g, a, b, k: i * 0.9, rad: 9 + i * 2.1, h: 8 + (i % 3) * 1.7 }; });
  const puff = geo('puff', () => new T.IcosahedronGeometry(1, 1));
  const cloudMat = new T.MeshLambertMaterial({ color: '#ffffff', flatShading: true, emissive: '#ffffff', emissiveIntensity: 0.25 });
  const clouds = Array.from({ length: 6 }, (_, i) => { const g = new T.Group(); for (let j = 0; j < 4; j++) { const m = put(g, puff, cloudMat, (j - 1.5) * 2.8, Math.sin(j * 2) * 0.6, (j % 2) * 1.2); m.scale.set(2.5 + (j % 2), 1.3 + (j % 3) * 0.35, 1.9); } g.position.set(-60 + i * 34, 21 + (i % 3) * 5, -86 - (i % 2) * 18); scene.add(g); return g; });
  const SMOKE = 72; const smokeMat = new T.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, flatShading: true }); const smoke = new T.InstancedMesh(puff, smokeMat, SMOKE); smoke.frustumCulled = false; scene.add(smoke);
  const puffs = Array.from({ length: SMOKE }, () => ({ life: 1, p: new T.Vector3(), s: 1 })); let nextPuff = 0; const dummy = new T.Object3D(); const grey = new T.Color('#4a4f55'); const white = new T.Color('#ffffff');
  for (let i = 0; i < SMOKE; i++) { dummy.scale.setScalar(0); dummy.updateMatrix(); smoke.setMatrixAt(i, dummy.matrix); smoke.setColorAt(i, white); }

  /* ---------- ships ---------- */
  const wakeTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); for (let i = 0; i < 128; i++) { const a = i / 128; const w = 5 + (1 - a) * 26; g.fillStyle = `rgba(255,255,255,${(a ** 1.5) * 0.75})`; g.fillRect(i, 32 - w, 1, 4 + (1 - a) * 5); g.fillRect(i, 32 + w - 5, 1, 4 + (1 - a) * 5); g.fillStyle = `rgba(255,255,255,${(a ** 2) * 0.3})`; g.fillRect(i, 32 - w, 1, w * 2); } return new T.CanvasTexture(c); })();
  const wakeMat = new T.MeshBasicMaterial({ map: wakeTex, transparent: true, depthWrite: false });
  const PLAN = [[-2.5, -0.75], [-2.65, 0], [-2.5, 0.75], [1.25, 0.82], [2.3, 0.45], [2.95, 0], [2.3, -0.45], [1.25, -0.82]];
  const hullG = loft(ring(PLAN, 1), ring(PLAN, 0.78, -0.1), 0.95, -0.55); const bandG = loft(ring(PLAN, 1.035), ring(PLAN, 1.03), 1.12, 0.88); const keelG = loft(ring(PLAN, 0.9, -0.05), ring(PLAN, 0.76, -0.1), 0.14, -0.6);
  const ships = new Map(); const hitG = new T.BoxGeometry(6.4, 4.4, 3); const hitM = new T.MeshBasicMaterial({ visible: false }); const beaconMat = new T.MeshBasicMaterial({ color: '#ff2d46' });
  const flagG = new T.PlaneGeometry(1.1, 0.6, 6, 1); flagG.translate(0.55, 0, 0);

  function makeShip(a, i) {
    const g = new T.Group(); const body = new T.Group(); g.add(body); const h = hash(a.id); const color = a.hull || HULLS[i % HULLS.length];
    put(body, hullG, mat(color)); put(body, bandG, mat('#fffaf0')); put(body, keelG, mat('#7d2438')).scale.set(1.02, 1, 1.05);
    for (let x = 0; x < 3; x++) for (let z = 0; z < 2; z++) for (let y = 0; y < 1 + ((h >> (x + z)) & 1); y++) { const c = BOXES[(h + x * 5 + z * 3 + y * 7) % BOXES.length]; put(body, box(0.92, 0.46, 0.58), mat(c === color ? '#f7f3e8' : c), -0.55 + x * 0.97, 1.36 + y * 0.47, -0.31 + z * 0.62); }
    put(body, box(0.95, 1.5, 1.2), mat('#fffaf0'), -1.85, 1.85, 0); put(body, box(1.1, 0.35, 1.45), mat('#16424c', { glow: '#ffd27a' }), -1.8, 2.35, 0); put(body, box(1.1, 0.12, 1.5), mat('#fffaf0'), -1.8, 2.62, 0);
    put(body, cyl(0.2, 0.24, 0.75, 8), mat(color), -2.05, 3, 0); put(body, cyl(0.21, 0.21, 0.16, 8), mat('#16424c'), -2.05, 3.35, 0);
    put(body, cyl(0.035, 0.035, 1.8, 5), mat('#16424c'), 2.1, 1.9, 0); const flag = put(body, flagG.clone(), new T.MeshLambertMaterial({ color: '#ffc53d', side: T.DoubleSide }), 2.1, 2.5, 0); flag.rotation.y = Math.PI;
    const beacon = put(body, geo('beacon', () => new T.SphereGeometry(0.28, 10, 8)), beaconMat, -1.8, 3.1, 0.3); const wake = put(g, geo('wake', () => new T.PlaneGeometry(7, 3.4)), wakeMat, -5, 0.14, 0); wake.rotation.x = -Math.PI / 2;
    const hit = put(g, hitG, hitM, 0, 1.4, 0); hit.userData.id = a.id; scene.add(g);
    return { g, body, flag, beacon, wake, hit, k: (h % 100) / 16, x: COAST + REACH + 40, z: 0, tx: 0, tz: 0, sunk: 0, bad: false, off: false, lift: 0, gone: false, puff: (h % 10) / 6 };
  }

  let scaleOf = () => 50;
  function setFleet(apps, position) {
    scaleOf = position; u.uLines.value = [200, 500, 1000, 2000].map((ms) => COAST + 4 + (position(ms) / 100) * REACH);
    const lanes = [0, 5, 2, 7, 4, 9, 1, 6, 3, 8]; const keep = new Set();
    apps.forEach((a, i) => {
      keep.add(a.id); const fresh = !ships.has(a.id); const s = ships.get(a.id) || makeShip(a, i); ships.set(a.id, s);
      s.bad = ['down', 'crashing'].includes(a.status); s.off = s.bad || ['stopped', 'unknown'].includes(a.status) || a.ms == null; s.gone = false;
      s.tx = COAST + 4 + (s.bad ? 0.93 : a.ms == null ? 0.5 : position(a.ms) / 100) * REACH; s.tz = 15 - lanes[i % 10] * 3.55 - Math.floor(i / 10) * 1.7; if (fresh) { s.x = s.tx + 46 + i * 3; s.z = s.tz; }
    });
    for (const [id, s] of ships) if (!keep.has(id)) { s.gone = true; s.tx = COAST + REACH + 90; }
  }

  /* ---------- camera: places, and flights between them ---------- */
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const PLACES = {
    box: { at: V(9, 0.5, -3), from: V(0.04, 0.6, 1), tall: 34, wide: 88, lift: 0.1, side: 0 },
    home: { at: V(7, 1.2, -1), from: V(0.04, 0.27, 1), tall: 19, wide: 70, lift: 0.36, side: 0 }, login: { at: V(-5, 4.4, -14), from: V(0.16, 0.2, 1), tall: 20, wide: 24, turn: 0.1, lift: 0.1, side: 0.6 },
    projects: { at: V(-18, 2.6, 4), from: V(0.75, 0.24, 1), tall: 13, wide: 22, lift: -0.2 }, build: { at: V(-26, 5.2, -13), from: V(1, 0.12, 0.62), tall: 17, wide: 20, lift: -0.2 },
    data: { at: V(-29, 3, 17), from: V(1, 0.34, 0.5), tall: 13, wide: 17, lift: -0.2 }, operate: { at: V(-7, 6.4, -25), from: V(0.5, 0.06, 1), tall: 17, wide: 20, lift: -0.2 }, settings: { at: V(-32, 3.7, 2), from: V(1, 0.22, 0.42), tall: 13, wide: 17, lift: -0.2 },
  };
  let place = 'home', shipId = null; const now = { at: V(0, 2, 0), eye: V(10, 14, 60) }; let start = null, t0 = 0, span = 1900; const want = { at: V(0, 0, 0), eye: V(0, 0, 0) }; const tmp = V(0, 0, 0);
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  function aim(t) {
    const s = place === 'ship' && ships.get(shipId); const p = s ? { at: tmp.set(s.x, 1.7, s.z), from: V(0.62 + Math.sin(t * 0.12) * 0.35, 0.3, 1), tall: 10.5, wide: 12, lift: -0.2, side: 0.1 } : PLACES[place] || PLACES.home;
    const half = Math.tan((cam.fov * Math.PI) / 360); const d = Math.max(p.tall / (2 * half), (p.wide / (2 * half * cam.aspect)));
    const dir = V(p.from.x, p.from.y, p.from.z); if (p.turn) dir.applyAxisAngle(V(0, 1, 0), Math.sin(t * 0.1) * p.turn); dir.normalize();
    const phone = place === 'login' && cam.aspect < 1; want.at.copy(p.at); want.at.y += (phone ? -0.5 : p.lift ?? -0.3) * d * half; const aside = (phone ? 0 : p.side ?? 0.4) * d * half * cam.aspect; want.at.x -= dir.z * aside; want.at.z += dir.x * aside; want.eye.copy(p.at).addScaledVector(dir, d); want.eye.x -= dir.z * aside; want.eye.z += dir.x * aside;
  }
  const go = (name, id = null, instant = false) => { if (name === place && id === shipId && !instant) return; place = name; shipId = id; start = instant ? null : { at: now.at.clone(), eye: now.eye.clone() }; t0 = time; if (instant) { aim(time); now.at.copy(want.at); now.eye.copy(want.eye); } };

  /* ---------- day and night ---------- */
  let night = 0, nightTo = 0; const cA = new T.Color(), cB = new T.Color(); const mix = (k, out) => out.copy(cA.set(DAY[k])).lerp(cB.set(NIGHT[k]), night);
  function tint() {
    mix('shallow', u.uShallow.value); mix('deep', u.uDeep.value); mix('crest', u.uCrest.value); mix('low', u.uLow.value); mix('sun', u.uSun.value); mix('top', u.uTop.value); mix('glow', u.uGlow.value); mix('sky', hemi.color); mix('ground', hemi.groundColor); mix('sun', sun.color);
    u.uNight.value = night; hemi.intensity = lerp(1.9, 1.25, night); sun.intensity = lerp(2.5, 1.15, night); for (const m of mats.values()) if (m.emissive?.getHex()) m.emissiveIntensity = night * 1.5; cloudMat.emissiveIntensity = lerp(0.3, 0.02, night); cloudMat.color.set('#fff').lerp(cB.set('#2a5a70'), night); smokeMat.opacity = lerp(0.65, 0.35, night);
  }

  /* ---------- frame ---------- */
  let time = 0, w = 0, hgt = 0, hover = null, dpr = Math.min(devicePixelRatio || 1, 1.75), slow = 0, frames = 0;
  const labels = new Map(); const pv = V(0, 0, 0);
  function size() { const b = canvas.parentElement; const W = b.clientWidth, H = b.clientHeight; if (!W || !H || (W === w && H === hgt)) return; w = W; hgt = H; r.setPixelRatio(dpr); r.setSize(w, hgt, false); cam.aspect = w / hgt; const widest = Math.tan((39 * Math.PI) / 180) / cam.aspect; cam.fov = Math.min(34, (Math.atan(widest) * 360) / Math.PI); cam.updateProjectionMatrix(); }
  function step(dt) {
    time += dt; u.uT.value = time;
    if (Math.abs(night - nightTo) > 0.002) { night = lerp(night, nightTo, 1 - Math.exp(-dt * 2.6)); tint(); } else if (night !== nightTo) { night = nightTo; tint(); }
    beams.rotation.y = time * 0.5; boom.rotation.y = Math.sin(time * 0.22) * 0.55; const reach = 5 + Math.sin(time * 0.4) * 4; const drop = 3.4 + Math.sin(time * 0.55 + 1) * 1.7; trolley.position.x = reach; rope.scale.y = drop; rope.position.y = -0.5 - drop / 2; load.position.y = -0.9 - drop;
    gulls.forEach((b) => { const a = time * 0.32 + b.k; b.g.position.set(-8 + Math.cos(a) * b.rad * 1.6, b.h + Math.sin(a * 2.3) * 0.7, -10 + Math.sin(a) * b.rad); b.g.rotation.y = -a - Math.PI; const f = Math.sin(time * 6 + b.k * 5) * 0.5 * (0.4 + 0.6 * Math.max(0, Math.sin(time * 0.7 + b.k))); b.a.rotation.z = f; b.b.rotation.z = -f; });
    clouds.forEach((c, i) => { c.position.x += dt * (0.35 + i * 0.05); if (c.position.x > 130) c.position.x = -120; });
    for (const [id, s] of ships) {
      const k = 1 - Math.exp(-dt * 1.15); const vx = (s.tx - s.x) * k; s.x += vx; s.z = lerp(s.z, s.tz, k); if (s.gone && s.x > COAST + REACH + 60) { scene.remove(s.g); ships.delete(id); continue; }
      s.sunk = lerp(s.sunk, s.bad ? 1 : 0, 1 - Math.exp(-dt * 1.2)); s.lift = lerp(s.lift, hover === id ? 1 : 0, 1 - Math.exp(-dt * 9));
      const sway = Math.sin(time * 0.35 + s.k) * 0.5; const y = waveAt(s.x, s.z, time); const fore = waveAt(s.x + 2.2, s.z, time) - waveAt(s.x - 2.2, s.z, time); const side = waveAt(s.x, s.z + 0.9, time) - waveAt(s.x, s.z - 0.9, time);
      s.g.position.set(s.x, 0, s.z + sway * 0.4); s.g.rotation.y = (vx < -0.02 ? Math.PI * Math.min(1, -vx * 3) : 0) + Math.sin(time * 0.3 + s.k) * 0.09; s.g.scale.setScalar(1 + s.lift * 0.16);
      s.body.position.y = y + 0.25 - s.sunk * 0.75 + s.lift * 0.35; s.body.rotation.z = Math.atan2(fore, 4.4) * 0.9 - s.sunk * 0.3; s.body.rotation.x = -Math.atan2(side, 1.8) * 0.55 + s.sunk * 0.34;
      s.wake.visible = !s.off; s.wake.position.y = y + 0.12; s.wake.scale.x = 0.92 + Math.sin(time * 3 + s.k) * 0.06; s.beacon.visible = s.bad; s.beacon.scale.setScalar(1 + Math.max(0, Math.sin(time * 5)) * 0.9);
      const fpz = s.flag.geometry.attributes.position; for (let i = 0; i < fpz.count; i++) fpz.setZ(i, Math.sin(fpz.getX(i) * 5 - time * 7 + s.k) * 0.1 * fpz.getX(i)); fpz.needsUpdate = true;
      s.puff -= dt; if (s.puff < 0 && (!s.off || s.bad) && s.x < COAST + REACH + 20) { s.puff = s.bad ? 0.32 : 0.75; const p = puffs[nextPuff]; smoke.setColorAt(nextPuff, s.bad ? grey : white); smoke.instanceColor.needsUpdate = true; nextPuff = (nextPuff + 1) % SMOKE; p.life = 0; p.s = s.bad ? 0.62 : 0.34; p.p.set(-2.05, 3.5, 0).applyMatrix4(s.body.matrixWorld); }
    }
    puffs.forEach((p, i) => { if (p.life >= 1) return; p.life = Math.min(1, p.life + dt / 2.8); p.p.y += dt * 0.95; p.p.x -= dt * 0.75; dummy.position.copy(p.p); dummy.scale.setScalar(p.s * Math.sin(Math.min(1, p.life * 1.25 + 0.12) * Math.PI) + 0.0001); dummy.rotation.set(p.life * 2, i, 0); dummy.updateMatrix(); smoke.setMatrixAt(i, dummy.matrix); }); smoke.instanceMatrix.needsUpdate = true;
    aim(time);
    if (start) { const q = Math.min(1, ((time - t0) * 1000) / span); const e = ease(q); now.at.lerpVectors(start.at, want.at, e); now.eye.lerpVectors(start.eye, want.eye, e); now.eye.y += Math.sin(q * Math.PI) * Math.min(7, start.eye.distanceTo(want.eye) * 0.13); if (q >= 1) start = null; } else { const k = 1 - Math.exp(-dt * 5); now.at.lerp(want.at, k); now.eye.lerp(want.eye, k); }
    pointer.sx = lerp(pointer.sx, pointer.x, 1 - Math.exp(-dt * 3)); pointer.sy = lerp(pointer.sy, pointer.y, 1 - Math.exp(-dt * 3)); const dist = now.eye.distanceTo(now.at);
    cam.position.copy(now.eye); cam.position.x += pointer.sx * dist * 0.075; cam.position.y = Math.max(1.6, cam.position.y - pointer.sy * dist * 0.045); cam.lookAt(now.at);
  }
  function draw(still = false) {
    size(); r.render(scene, cam);
    for (const [id, el] of labels) { const s = ships.get(id); if (!s) { el.style.opacity = '0'; continue; } pv.set(s.x - 0.2, s.body.position.y + 4.3, s.g.position.z).project(cam); s.sx = (pv.x * 0.5 + 0.5) * w; s.sy = (-pv.y * 0.5 + 0.5) * hgt; s.on = pv.z < 1 && s.sx > 24 && s.sx < w - 24 && s.sy > 20 && s.sy < hgt; }
    const list = [...labels].map(([id, el]) => ({ el, s: ships.get(id) })).filter((o) => o.s && 'sx' in o.s).sort((a, b) => b.s.sy - a.s.sy); const used = [];
    for (const { el, s } of list) { const lw = el.offsetWidth || 110; let y = s.sy; for (let n = 0; n < 12; n++) { const o = used.find((q) => Math.abs(q.x - s.sx) < (q.w + lw) / 2 + 5 && Math.abs(q.y - y) < 25); if (!o) break; y = o.y - 26; } used.push({ x: s.sx, y, w: lw }); const lx = Math.min(w - lw / 2 - 8, Math.max(lw / 2 + 8, s.sx)); s.ly = s.ly == null || still ? y : lerp(s.ly, y, 0.25); el.style.transform = `translate(${lx.toFixed(1)}px, ${s.ly.toFixed(1)}px) translate(-50%, -100%)`; el.style.opacity = s.on ? '1' : '0'; el.style.visibility = s.on ? 'visible' : 'hidden'; }
  }
  /** Drops the resolution, not the frame rate, on slow devices. Returns false when even that is not enough. */
  function pace(ms) { if (++frames < 20) return true; slow = slow * 0.94 + ms * 0.06; if (slow > 30 && dpr > 0.75) { dpr = dpr > 1.1 ? 1 : 0.7; w = 0; frames = 0; slow = 0; } else if (slow > 75 && frames > 70) return false; return true; }

  const ray = new T.Raycaster(); const m2 = new T.Vector2();
  const hitAt = (e) => { const b = canvas.getBoundingClientRect(); m2.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(m2, cam); return ray.intersectObjects([...ships.values()].map((s) => s.hit), false)[0]?.object.userData.id || null; };
  canvas.addEventListener('pointermove', (e) => { const id = hitAt(e); canvas.style.cursor = id ? 'pointer' : ''; if (id !== hover) onHover?.(id); });
  canvas.addEventListener('pointerleave', () => hover && onHover?.(null));
  canvas.addEventListener('click', (e) => { const id = hitAt(e); if (id) onPick?.(id); });
  tint(); aim(0);
  return {
    setFleet, go, step, draw, pace, labels, setHover: (id) => { hover = id; }, setNight: (v, instant) => { nightTo = v ? 1 : 0; if (instant) { night = nightTo; tint(); } }, point: (x, y) => { pointer.x = x; pointer.y = y; },
    settle() { for (const s of ships.values()) { s.x = s.tx; s.z = s.tz; s.sunk = s.bad ? 1 : 0; } }, count: () => ships.size, info: () => r.info.render,
    dispose() { r.dispose(); },
  };
}
