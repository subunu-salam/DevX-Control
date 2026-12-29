// The live port. An aerial view of a container terminal at golden hour, built entirely in code: water, quay, gantry
// cranes, a container yard, the city behind it and one container ship per project. A ship's distance from the berth is
// its real answer time (same scale as the lists); a project that is down lies at anchor outside with a red beacon.
// Same interface as the old world, so the stage and every page keep working. Without WebGL it never loads.
import * as T from '/vendor/three.module.min.js';

const COAST = -24, REACH = 64; // the quay edge, and metres of water between the berth and the slowest project
// night in DevX colours: a black sky that turns emerald at the horizon, a pale moon low over the sea, harbour lights on
const DUSK = { skyTop: '#030706', skyLow: '#127a58', cool: '#0d2a21', haze: '#0b221a', sun: '#d9fff0', deep: '#020504', shallow: '#06140f', light: '#c6f7e1', hemiTop: '#46866f', hemiLow: '#0a1410', sunI: 1.25, hemiI: 1.15, lamps: 1, stars: 1 };
// day in DevX colours: a clear sky paling to mint at the horizon, a teal-green sea, white sunlight
const DAY = { skyTop: '#6fa9d6', skyLow: '#e4f4ec', cool: '#bcd9d3', haze: '#d6e8e2', sun: '#fff7e6', deep: '#0d5a52', shallow: '#23887a', light: '#ffffff', hemiTop: '#c4dce8', hemiLow: '#4c5a4f', sunI: 2.8, hemiI: 1.1, lamps: 0, stars: 0 };
// Real container paints, toned down: no brand colours.
const BOX = ['#9c3b2a', '#1e3d63', '#2c6b6a', '#7c838b', '#c06a2b', '#cfcac0', '#3d6a3a', '#b8932f', '#6b2f2a', '#2f4f7a', '#8a8f94', '#a54d2c'];
const HULL = ['#1c2733', '#5a1f1f', '#1f3550', '#23302a', '#2a2a2e', '#3b2a1e', '#16324a', '#4a1c26', '#2d3a44', '#1e2b25'];

const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const rnd = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/* ---------- small textures drawn on canvases ---------- */
function canvasTex(w, h, paint, repeat = null) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const ribs = () => canvasTex(64, 32, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 4) { g.fillStyle = x % 8 ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.0)'; g.fillRect(x, 0, 2, h); } g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, w, 2); g.fillRect(0, h - 2, w, 2); });
const windows = (seed) => canvasTex(64, 128, (g, w, h) => { const R = rnd(seed); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); for (let y = 6; y < h - 4; y += 10) for (let x = 3; x < w - 6; x += 6) if (R() < 0.22) { g.fillStyle = R() < 0.7 ? '#ffcf8a' : '#fff0d0'; g.fillRect(x, y, 5, 3); } });
const facade = (seed) => canvasTex(64, 128, (g, w, h) => { const R = rnd(seed); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let y = 6; y < h - 4; y += 10) { g.fillStyle = `rgba(30,38,48,${0.18 + R() * 0.14})`; g.fillRect(3, y, w - 6, 3); } });
const truss = () => canvasTex(256, 32, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 2); g.lineTo(w, 2); g.moveTo(0, h - 2); g.lineTo(w, h - 2); for (let x = 0; x <= w; x += 32) { g.moveTo(x, 2); g.lineTo(x + 16, h - 2); g.lineTo(x + 32, 2); } g.stroke(); });
const glow = (rgb) => canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(0.25, `rgba(${rgb},.55)`); r.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const wakeTex = () => canvasTex(128, 256, (g, w, h) => {
  // a V of white water that starts at the stern (top) and spreads and fades behind it
  for (let y = 0; y < h; y++) {
    const k = y / h; const spread = 0.12 + k * 0.42; const fade = (1 - k) ** 1.6;
    for (let x = 0; x < w; x++) {
      const u = Math.abs(x / w - 0.5); const edge = Math.exp(-(((u - spread * 0.5) / 0.035) ** 2)); const core = Math.exp(-((u / (0.05 + k * 0.12)) ** 2)) * (1 - k) * 0.8;
      const n = 0.6 + 0.4 * Math.sin(x * 0.9 + y * 0.31) * Math.sin(x * 0.37 - y * 0.53);
      const a = Math.min(1, (edge * 0.85 + core) * fade * n); if (a > 0.01) { g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`; g.fillRect(x, y, 1, 1); }
    }
  }
});

/* ---------- water and sky shaders ---------- */
const NOISE = `
float hsh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*(3.-2.*f); return mix(mix(hsh(i),hsh(i+vec2(1,0)),u.x),mix(hsh(i+vec2(0,1)),hsh(i+vec2(1,1)),u.x),u.y); }`;
const WATER_V = `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const WATER_F = `
uniform float uT; uniform vec3 uDeep,uShallow,uSkyTop,uSkyLow,uCool,uHaze,uSun,uSunDir; uniform float uFogNear,uFogFar; varying vec3 vP;
${NOISE}
float wave(vec2 p){ float h=0.,a=.5; vec2 d=vec2(uT*.55,uT*.31); mat2 m=mat2(1.62,1.18,-1.18,1.62); for(int i=0;i<5;i++){ h+=a*vnoise(p+d); p=m*p; a*=.5; d*=1.27; } return h; }
void main(){
  vec3 v=normalize(cameraPosition-vP); float dist=length(cameraPosition-vP);
  vec2 p=vP.xz*.16; float e=.05; float h0=wave(p); vec2 q=vP.xz*.9+vec2(uT*.4,-uT*.25); float r0=vnoise(q); float fine=1.-smoothstep(25.,90.,dist);
  vec3 n=normalize(vec3((h0-wave(p+vec2(e,0.)))*.55+(r0-vnoise(q+vec2(.08,0.)))*.10*fine,e*2.2,(h0-wave(p+vec2(0.,e)))*.55+(r0-vnoise(q+vec2(0.,.08)))*.10*fine));
  n=normalize(mix(n,vec3(0.,1.,0.),smoothstep(35.,170.,dist))); // calm far away: no rings or shimmer at the horizon
  float fr=.02+.98*pow(1.-max(dot(n,v),0.),5.);
  vec3 r=reflect(-v,n); float up=clamp(r.y,0.,1.);
  float side=pow(max(dot(normalize(r.xz+1e-4),normalize(uSunDir.xz)),0.),12.); vec3 hor=mix(uCool,uSkyLow,side*.7);
  vec3 sky=mix(hor,uSkyTop,pow(up,.5)); sky+=uSun*pow(max(dot(r,uSunDir),0.),10.)*.3;
  float shore=clamp((vP.x-(${COAST}.0))/70.,0.,1.); vec3 body=mix(uShallow,uDeep,shore)*(.72+.28*mix(h0,.5,smoothstep(30.,140.,dist)));
  vec3 c=mix(body,sky,fr*.5);
  float s=max(dot(r,uSunDir),0.); c+=uSun*(pow(s,1400.)*9.+pow(s,120.)*.5+pow(s,14.)*.06); // glints, the sun path, then a soft sheen
  float lip=vP.x-(${COAST}.0); float alongQuay=step(abs(vP.z),130.)*step(0.,lip); c=mix(c,vec3(.9,.92,.9),smoothstep(1.2,0.,lip)*alongQuay*.22*(.6+.4*sin(vP.z*1.7+uT*2.))); // foam only against the quay wall
  float fog=smoothstep(uFogNear,uFogFar,dist); c=mix(c,uHaze,fog);
  c+=(hsh(gl_FragCoord.xy+fract(uT))-.5)*(3./255.); // dither: no banding rings in the smooth dark water
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SKY_V = `varying vec3 vD; void main(){ vD=normalize(position); vec4 p=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); gl_Position=p.xyww; }`;
const SKY_F = `
uniform vec3 uSkyTop,uSkyLow,uCool,uHaze,uSun,uSunDir; uniform float uStars; varying vec3 vD;
${NOISE}
void main(){ vec3 d=normalize(vD); float y=d.y;
  float side=pow(max(dot(normalize(d.xz),normalize(uSunDir.xz)),0.),2.2); vec3 hor=mix(uCool,uSkyLow,side);
  vec3 c=mix(uHaze,hor,smoothstep(-.02,.05,y)); c=mix(c,uSkyTop,smoothstep(.03,.5+side*.12,y));
  vec2 g=floor(d.xz/(y+.35)*260.); float st=step(.9965,hsh(g))*smoothstep(.12,.5,y)*uStars; c+=vec3(.85,.9,1.)*st*(.5+.5*hsh(g+3.));
  float s=max(dot(d,uSunDir),0.); c+=uSun*(pow(s,18.)*.34+pow(s,90.)*.6); c=mix(c,mix(uSun*.88,mix(uSun,vec3(1.),.5),smoothstep(.9992,.9999,s)),smoothstep(.9975,.9985,s)); // a large low disc in the sky's own light: the sun by day, a pale moon at night
  float cl=vnoise(d.xz/(y+.12)*3.)*vnoise(d.xz/(y+.12)*7.+3.); c=mix(c,mix(uSkyLow,vec3(1.,.9,.8),.5),smoothstep(.35,.7,cl)*smoothstep(.02,.2,y)*.35);
  c+=(hsh(gl_FragCoord.xy)-.5)*(3./255.);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A hull: lofted between the deck outline and a narrower keel. The bow points to -x. */
function hullGeo(L, B, top, bottom, bowSharp = 0.26) {
  const half = L / 2; const pts = (b, shrink) => {
    const o = []; const bowLen = L * bowSharp; const n = 9;
    o.push([half - shrink * 0.4, -b / 2], [half - shrink * 0.4, b / 2]); // flat stern (transom)
    for (let i = 0; i <= n; i++) { const k = i / n; const x = -half + bowLen + shrink * 0.5 - (bowLen - shrink * 0.2) * k; const z = (b / 2) * Math.cos((k * Math.PI) / 2) ** 0.8; o.push([x, z]); }
    for (let i = n - 1; i >= 0; i--) { const k = i / n; const x = -half + bowLen + shrink * 0.5 - (bowLen - shrink * 0.2) * k; const z = -(b / 2) * Math.cos((k * Math.PI) / 2) ** 0.8; o.push([x, z]); }
    return o;
  };
  const a = pts(B, 0).map(([x, z]) => [x, top, z]); const b = pts(B * 0.78, L * 0.05).map(([x, z]) => [x, bottom, z]);
  const p = []; const n = a.length; const tri = (...v) => v.forEach((q) => p.push(...q));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(a[i], b[j], b[i]); tri(a[i], a[j], b[j]); if (i > 0 && i < n - 1) { tri(a[0], a[i], a[j]); tri(b[0], b[j], b[i]); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
}

export function createWorld(canvas, { onPick, onHover } = {}) {
  const r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.12; r.outputColorSpace = T.SRGBColorSpace;
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(); const cam = new T.PerspectiveCamera(30, 2, 0.5, 2400);
  const box = new T.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0); // bottom at y=0
  const std = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.05, ...o });
  const solid = (g, m, cast = true, recv = true) => { const x = new T.Mesh(g, m); x.castShadow = cast; x.receiveShadow = recv; return x; };
  const put = (parent, m, [x, y, z], [sx, sy, sz]) => { const b = solid(box, m); b.position.set(x, y, z); b.scale.set(sx, sy, sz); parent.add(b); return b; };

  /* ---------- light ---------- */
  const sunDir = new T.Vector3(-0.606, 0.055, -0.795).normalize(); // a low sun just right of centre in the harbour view, behind the skyline, its path lying across the water
  const hemi = new T.HemisphereLight('#b8cbe6', '#5a4a38', 1); scene.add(hemi);
  const keyDir = new T.Vector3(0.25, 0.42, 0.87).normalize(); // light falls on the faces the camera sees; the sky glow stays behind the city
  const sun = new T.DirectionalLight('#ffd9a8', 3); sun.position.copy(keyDir).multiplyScalar(220); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 20, far: 520 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const U = { uT: { value: 0 }, uDeep: { value: new T.Color() }, uShallow: { value: new T.Color() }, uSkyTop: { value: new T.Color() }, uSkyLow: { value: new T.Color() }, uCool: { value: new T.Color() }, uStars: { value: 0 }, uHaze: { value: new T.Color() }, uSun: { value: new T.Color() }, uSunDir: { value: sunDir }, uFogNear: { value: 160 }, uFogFar: { value: 900 } };
  scene.fog = new T.Fog('#d9b593', 160, 900);

  /* ---------- sky and water ---------- */
  const sky = new T.Mesh(new T.SphereGeometry(1800, 32, 16), new T.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, uniforms: U, side: T.BackSide, depthWrite: false, fog: false }));
  sky.renderOrder = -1; scene.add(sky);
  const water = new T.Mesh(new T.PlaneGeometry(3000, 3000), new T.ShaderMaterial({ vertexShader: WATER_V, fragmentShader: WATER_F, uniforms: U, fog: false }));
  water.rotation.x = -Math.PI / 2; water.receiveShadow = true; scene.add(water);

  /* ---------- the terminal: quay, cranes, yard, sheds ---------- */
  const R = rnd(42);
  const concrete = std('#8e8a82', { roughness: 0.95 }); const asphalt = std('#4b4c4e', { roughness: 0.97 }); const quayFace = std('#5d5a55');
  put(scene, quayFace, [COAST - 60, -3, 0], [120, 4.4, 260]); // the land mass up to the quay edge
  put(scene, concrete, [COAST - 9, 1.4, 0], [18, 0.2, 250]); // apron under the cranes
  put(scene, asphalt, [COAST - 55, 1.4, 0], [74, 0.18, 250]); // yard
  // fenders along the quay edge
  const fenders = new T.InstancedMesh(box, std('#1d1d1f'), 60); const d = new T.Object3D();
  for (let i = 0; i < 60; i++) { d.position.set(COAST + 0.15, 0.2, -118 + i * 4); d.scale.set(0.35, 1, 1.2); d.updateMatrix(); fenders.setMatrixAt(i, d.matrix); } scene.add(fenders);

  // ship-to-shore gantry cranes along the quay, booms out over the water
  const craneRed = std('#a8392b', { roughness: 0.6, metalness: 0.3 }); const craneWhite = std('#e7e3da', { roughness: 0.6, metalness: 0.3 }); const dark = std('#2b2d30', { roughness: 0.7 });
  const lamps = [];
  const cranes = []; const trussTex = truss(); trussTex.wrapS = T.RepeatWrapping; trussTex.repeat.set(12, 1);
  const trussOf = (m) => new T.MeshStandardMaterial({ color: m.color, map: trussTex, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.6, metalness: 0.3 });
  const trussRed = trussOf(craneRed), trussWhite = trussOf(craneWhite);
  for (let i = 0; i < 6; i++) {
    const g = new T.Group(); g.position.set(COAST - 7, 1.5, -46 + i * 17); scene.add(g); const m = i % 2 ? craneWhite : craneRed;
    for (const [x, z] of [[-5, -2.2], [-5, 2.2], [4, -2.2], [4, 2.2]]) put(g, m, [x, 0, z], [0.6, 15, 0.6]);
    put(g, m, [-0.5, 7, -2.2], [9.6, 0.5, 0.5]); put(g, m, [-0.5, 7, 2.2], [9.6, 0.5, 0.5]);
    const tm = i % 2 ? trussWhite : trussRed; put(g, tm, [3, 14.6, 0], [32, 1.3, 1.4]); put(g, m, [3, 15.9, 0], [32, 0.12, 1.4]); // boom: an open lattice girder over the berth
    put(g, tm, [-10, 14.6, 0], [12, 1.3, 1.4]); put(g, m, [-10, 15.9, 0], [12, 0.12, 1.4]); // back reach
    put(g, dark, [-3.6, 15.9, 0], [3.8, 2.4, 3.2]); // machinery house
    put(g, m, [-1.5, 19, -1.6], [0.4, 8, 0.4]).rotation.z = -0.32; put(g, m, [-1.5, 19, 1.6], [0.4, 8, 0.4]).rotation.z = -0.32; // A-frame
    const trolley = put(g, dark, [10, 14.2, 0], [1.6, 0.9, 1.8]); const spreader = put(g, dark, [10, 6, 0], [0.4, 0.3, 2.6]);
    cranes.push({ trolley, spreader, k: R() * 6 });
    const lamp = new T.Sprite(new T.SpriteMaterial({ map: glow('255,214,150'), transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); lamp.position.set(18, 15.6, 0); lamp.scale.setScalar(3.2); g.add(lamp); lamps.push(lamp);
  }

  // the container yard: blocks of stacks with lanes between, one instanced mesh for every box
  const ribTex = ribs(); const boxMat = std('#ffffff', { map: ribTex, roughness: 0.7, metalness: 0.15 });
  const yardSlots = []; for (let bx = 0; bx < 7; bx++) for (let bz = 0; bz < 9; bz++) for (let rx = 0; rx < 6; rx++) for (let rz = 0; rz < 3; rz++) {
    const h = Math.floor(R() * 4.6); for (let t = 0; t < h; t++) yardSlots.push([COAST - 22 - bx * 9 - rx * 1.25, 1.55 + t * 1.05, -110 + bz * 25 + rz * 6.3]);
  }
  const yard = new T.InstancedMesh(box, boxMat, yardSlots.length); yard.castShadow = true; yard.receiveShadow = true; const col = new T.Color();
  yardSlots.forEach(([x, y, z], i) => { d.position.set(x, y, z); d.rotation.set(0, 0, 0); d.scale.set(1.12, 1.0, 6.0); d.updateMatrix(); yard.setMatrixAt(i, d.matrix); yard.setColorAt(i, col.set(BOX[Math.floor(R() * BOX.length)]).offsetHSL(0, 0, (R() - 0.5) * 0.06)); });
  scene.add(yard);
  // rubber-tyred gantries over the yard blocks
  for (let i = 0; i < 5; i++) { const g = new T.Group(); g.position.set(COAST - 30 - i * 11, 1.5, -60 + i * 26); scene.add(g); for (const [x, z] of [[-4, -3], [-4, 3], [4, -3], [4, 3]]) put(g, craneWhite, [x, 0, z], [0.45, 6.4, 0.45]); put(g, craneWhite, [0, 6.2, -3], [8.6, 0.6, 0.6]); put(g, craneWhite, [0, 6.2, 3], [8.6, 0.6, 0.6]); }
  // sheds and offices behind the yard
  const roof = std('#b9b6ae', { roughness: 0.6, metalness: 0.4 }); const shed = std('#8c8f92');
  for (let i = 0; i < 6; i++) { const z = -100 + i * 38; put(scene, shed, [COAST - 98, 1.5, z], [16, 7, 28]); put(scene, roof, [COAST - 98, 8.5, z], [16.8, 0.4, 28.6]); }

  // the city: blocks of buildings with lit windows at dusk
  const cityMats = []; const city = new T.Group(); scene.add(city);
  for (let v = 0; v < 4; v++) { const m = std(['#c9c2b6', '#9fa6ad', '#b7a58e', '#7d8790'][v], { map: facade(v + 3), emissive: '#ffffff', emissiveMap: windows(v + 11), emissiveIntensity: 0, roughness: 0.85 }); m.map.repeat.set(1, 2); m.map.wrapS = m.map.wrapT = T.RepeatWrapping; m.emissiveMap.wrapS = m.emissiveMap.wrapT = T.RepeatWrapping; m.emissiveMap.repeat.set(1, 2); cityMats.push(m); }
  for (let i = 0; i < 180; i++) {
    const x = COAST - 125 - R() * 190; const z = -170 + R() * 340; const far = (COAST - 125 - x) / 190; const hgt = 6 + R() ** 2.2 * (26 + far * 30); const w = 6 + R() * 9;
    const b = solid(box, cityMats[i % 4], far < 0.5, true); b.position.set(x, 1.5, z); b.scale.set(w, hgt, 6 + R() * 9); city.add(b);
  }
  const towers = city.children.slice().sort((p, q) => q.scale.y - p.scale.y).slice(0, 12); const aviation = [];
  for (const t of towers) { const sp = new T.Sprite(new T.SpriteMaterial({ map: glow('255,40,40'), transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); sp.position.set(t.position.x, t.position.y + t.scale.y + 0.6, t.position.z); sp.scale.setScalar(3.2); scene.add(sp); aviation.push(sp); }
  // a ridge of hills on the horizon, softened by the haze
  const ridge = (x0, len, base, top, seed) => {
    const Rr = rnd(seed); const n = 90; const p = []; let h1 = top * 0.5;
    for (let i = 0; i <= n; i++) { const z = -len / 2 + (len * i) / n; const f = (z + len / 2) / len; const h2 = top * (0.42 + 0.22 * Math.sin(f * 9 + seed) + 0.14 * Math.sin(f * 23 + seed * 2) + 0.06 * Math.sin(f * 61) + (Rr() - 0.5) * 0.04); if (i) { const zp = -len / 2 + (len * (i - 1)) / n; p.push(x0, base, zp, x0, base, z, x0, h1, zp, x0, h1, zp, x0, base, z, x0, h2, z); } h1 = h2; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g;
  };
  scene.add(new T.Mesh(ridge(COAST - 520, 1700, 0, 48, 7), std('#76717a', { roughness: 1, side: T.DoubleSide })), new T.Mesh(ridge(COAST - 760, 2200, 0, 85, 9), std('#8a8290', { roughness: 1, side: T.DoubleSide })));
  // the far shore across the bay
  const far = std('#6f705f', { roughness: 1 }); put(scene, far, [200, -2, -620], [1400, 3.5, 300]);

  // a breakwater across the far side of the harbour, with a light at its end
  const rock = std('#6d6a66', { roughness: 1, flatShading: true });
  put(scene, rock, [COAST + 30, -1, -88], [118, 2.6, 7]); put(scene, concrete, [COAST + 30, 1.6, -88], [118, 0.3, 3]);
  const lh = new T.Group(); lh.position.set(COAST + 88, 1.8, -88); scene.add(lh);
  const tower = solid(new T.CylinderGeometry(0.9, 1.3, 8, 12), std('#f0ece4')); tower.position.y = 4; lh.add(tower);
  const band = solid(new T.CylinderGeometry(1.0, 1.05, 1.4, 12), std('#a8392b')); band.position.y = 5.6; lh.add(band);
  const lhLamp = new T.Sprite(new T.SpriteMaterial({ map: glow('255,230,180'), transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); lhLamp.position.y = 8.6; lhLamp.scale.setScalar(6); lh.add(lhLamp); lamps.push(lhLamp);

  /* ---------- ships: shaped hulls, painted waterline, stepped bridge, navigation lights ---------- */
  const ships = new Map(); const wakeMap = wakeTex(); const beaconMap = glow('255,60,50');
  const glass = std('#1d2a33', { roughness: 0.25, metalness: 0.6 }); const white = std('#e9e6df', { roughness: 0.55 }); const deck = std('#3c463f', { roughness: 0.9 }); const pilot = std('#ff6b2c', { roughness: 0.5 }); const black = std('#16181b', { roughness: 0.6 });
  const litMats = []; const navLights = [];
  const windowMat = new T.MeshStandardMaterial({ color: '#1a2630', roughness: 0.2, metalness: 0.5, emissive: '#ffc887', emissiveIntensity: 1 }); litMats.push(windowMat);
  const lightSprite = (rgb, size) => { const m = new T.SpriteMaterial({ map: glow(rgb), transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }); const sp = new T.Sprite(m); sp.scale.setScalar(size); navLights.push(sp); return sp; };
  /** A ship's hull from cross-sections: V-shaped at the bow, round-bilged amidships, a flat transom. Painted by height:
   *  red antifouling at the waterline, a black boot-top band, then the hull colour. Bow at -x. */
  function hullMesh(L, B, top, bottom, paint) {
    const N = 30; const us = [0, 0.1, 0.2, 0.3, 0.4, 0.49, 0.5, 0.55, 0.56, 0.62, 0.7, 0.8, 0.9, 1]; const M = us.length;
    const pos = []; const colr = []; const cTop = new T.Color(paint), cBoot = new T.Color('#141619'), cRed = new T.Color('#86281f'), cDeck = new T.Color('#3c463f');
    const sm = (e0, e1, x) => { const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
    const grid = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N; const x = -L / 2 + t * L;
      const hb = (B / 2) * (t < 0.24 ? Math.sin((t / 0.24) * Math.PI / 2) ** 0.75 : t > 0.9 ? 1 - (t - 0.9) * 0.6 : 1);
      const sheer = top + 0.28 * (1 - Math.min(1, t / 0.2)) ** 3; const vee = 1 - sm(0, 0.26, t) + sm(0.86, 1, t) * 0.45;
      const row = [];
      for (let side of [-1, 1]) for (let k = 0; k < M; k++) {
        const u = side < 0 ? us[k] : us[M - 1 - k]; const y = sheer - (sheer - bottom) * u;
        const fMid = u < 0.68 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 0.68) / 0.32) ** 2)); const fV = (1 - u) ** 0.9;
        const z = side * hb * (fMid * (1 - Math.min(1, vee)) + fV * Math.min(1, vee));
        row.push([x, y, z]);
      }
      grid.push(row);
    }
    const colAt = (y) => (y < 0.045 ? cRed : y < 0.19 ? cBoot : cTop);
    const push = (p) => { pos.push(...p); const c = colAt(p[1]); colr.push(c.r, c.g, c.b); };
    const W = grid[0].length;
    for (let i = 0; i < N; i++) for (let j = 0; j < W - 1; j++) { const a0 = grid[i][j], a1 = grid[i][j + 1], b0 = grid[i + 1][j], b1 = grid[i + 1][j + 1]; push(a0); push(b0); push(a1); push(a1); push(b0); push(b1); }
    // transom
    const tr = grid[N]; for (let j = 1; j < W - 1; j++) { push(tr[0]); push(tr[j]); push(tr[j + 1]); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(colr, 3)); g.computeVertexNormals();
    // deck: between the two deck edges at every station
    const dp = []; for (let i = 0; i < N; i++) { const a0 = grid[i][0], a1 = grid[i][W - 1], b0 = grid[i + 1][0], b1 = grid[i + 1][W - 1]; dp.push(...a0, ...a1, ...b0, ...b0, ...a1, ...b1); }
    const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(dp, 3)); dg.computeVertexNormals();
    const hull = solid(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, side: T.DoubleSide }));
    const dk = solid(dg, new T.MeshStandardMaterial({ color: cDeck, roughness: 0.9, side: T.DoubleSide }), false, true); dk.position.y = -0.02;
    return [hull, dk];
  }
  const cTmp = new T.Color();
  function makeShip(a, i) {
    const h = hash(a.id); const Rs = rnd(h); const L = 14 + (h % 5) * 0.8; const B = 2.15 + (h % 3) * 0.15;
    const g = new T.Group(); scene.add(g); const body = new T.Group(); g.add(body);
    const hullCol = HULL[i % HULL.length]; const top = 1.3;
    body.add(...hullMesh(L, B, top, -1.0, hullCol));
    // accommodation block near the stern: four stepped decks, a full-width bridge with wings, lit windows
    const ax = L / 2 - 2.3; const aw = B * 0.86;
    for (let k = 0; k < 4; k++) { const len = 2.2 - k * 0.12; put(body, white, [ax + k * 0.04, top + k * 0.46, 0], [len, 0.46, aw]); put(body, windowMat, [ax + k * 0.04 - len / 2 - 0.005, top + k * 0.46 + 0.2, 0], [0.02, 0.11, aw * 0.84]); }
    put(body, white, [ax - 0.1, top + 1.84, 0], [1.6, 0.44, B * 1.12]); put(body, windowMat, [ax - 0.91, top + 2.0, 0], [0.02, 0.16, B * 1.04]);
    put(body, black, [ax - 0.1, top + 2.28, 0], [1.7, 0.05, B * 1.16]);
    const mast = put(body, white, [ax + 0.2, top + 2.3, 0], [0.06, 1.3, 0.06]); put(body, black, [ax + 0.2, top + 3.1, 0], [0.05, 0.05, 0.9]);
    // funnel, its company band and a black top
    const fx = ax + 1.45; put(body, std(hullCol, { roughness: 0.5 }), [fx, top, 0], [0.9, 2.5, 0.8]); put(body, std(['#c9a23a', '#e7e3da', '#a8392b', '#2f6fb5'][h % 4]), [fx, top + 1.7, 0], [0.92, 0.42, 0.82]); put(body, black, [fx, top + 2.5, 0], [0.92, 0.18, 0.82]);
    // lifeboats in pilot orange on each side
    for (const zs of [-1, 1]) { const lb = solid(new T.CapsuleGeometry(0.13, 0.55, 3, 8), pilot); lb.rotation.z = Math.PI / 2; lb.position.set(ax + 0.5, top + 1.12, zs * (aw / 2 + 0.16)); body.add(lb); }
    // forecastle, bow mast with its masthead light
    put(body, deck, [-L / 2 + 1.5, top + 0.02, 0], [1.6, 0.22, B * 0.6]); put(body, white, [-L / 2 + 1.4, top, 0], [0.05, 1.5, 0.05]);
    // containers: 40 ft boxes in bays, nine rows across, stepped tiers so the bridge can see over the bow
    const slots = []; const rows = Math.floor((B * 0.9) / 0.25); const bayStart = -L / 2 + 2.6, bayEnd = ax - 1.4; const bays = Math.floor((bayEnd - bayStart) / 1.3);
    for (let bb = 0; bb < bays; bb++) {
      const fore = bb / Math.max(1, bays - 1); const tiersMax = 3 + Math.round(fore * 3); const tiers = Math.max(2, tiersMax - Math.floor(Rs() * 2));
      for (let rr = 0; rr < rows; rr++) { const edge = rr === 0 || rr === rows - 1; const tt = tiers - (edge ? 1 : 0) - (Rs() < 0.12 ? 1 : 0); for (let t = 0; t < tt; t++) slots.push([bayStart + bb * 1.3 + 0.62, top + 0.01 + t * 0.262, -((rows - 1) * 0.25) / 2 + rr * 0.25]); }
    }
    const boxes = new T.InstancedMesh(box, boxMat, slots.length); boxes.castShadow = true; boxes.receiveShadow = true;
    slots.forEach(([x, y, z], k) => { d.position.set(x, y, z); d.rotation.set(0, 0, 0); d.scale.set(1.22, 0.258, 0.243); d.updateMatrix(); boxes.setMatrixAt(k, d.matrix); boxes.setColorAt(k, cTmp.set(BOX[Math.floor(Rs() * BOX.length)]).offsetHSL(0, (Rs() - 0.5) * 0.05, (Rs() - 0.5) * 0.08)); });
    body.add(boxes);
    // navigation lights: red to port, green to starboard, white masthead and stern; two reds stacked when not under command
    const port = lightSprite('255,70,60', 0.9); port.position.set(ax - 0.9, top + 2.05, -B * 0.58); body.add(port);
    const stbd = lightSprite('70,255,140', 0.9); stbd.position.set(ax - 0.9, top + 2.05, B * 0.58); body.add(stbd);
    const head = lightSprite('255,245,225', 1.1); head.position.set(-L / 2 + 1.4, top + 1.55, 0); body.add(head);
    const stern = lightSprite('255,245,225', 0.8); stern.position.set(L / 2, top + 0.3, 0); body.add(stern);
    const beacon = new T.Group(); for (const dy of [0, 0.5]) { const sp = new T.Sprite(new T.SpriteMaterial({ map: beaconMap, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); sp.position.y = dy; sp.scale.setScalar(1.6); beacon.add(sp); } beacon.position.set(ax + 0.2, top + 3.4, 0); body.add(beacon);
    // distress: a red glow on the water around a ship that is down
    const halo = new T.Sprite(new T.SpriteMaterial({ map: beaconMap, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, opacity: 0 })); halo.position.set(0, 0.6, 0); halo.scale.set(L * 1.25, L * 0.55, 1); halo.visible = false;
    beacon.material = beacon.children[0].material; // so the frame loop can pulse it
    const wake = new T.Mesh(new T.PlaneGeometry(B * 3.2, L * 2), new T.MeshBasicMaterial({ map: wakeMap, transparent: true, depthWrite: false, opacity: 0.85 }));
    wake.rotation.x = -Math.PI / 2; wake.rotation.z = Math.PI / 2; wake.position.set(L / 2 + L, 0.03, 0); g.add(wake);
    const bow = new T.Mesh(new T.PlaneGeometry(B * 2.4, 3.6), new T.MeshBasicMaterial({ map: wakeMap, transparent: true, depthWrite: false, opacity: 0.6 }));
    bow.rotation.x = -Math.PI / 2; bow.rotation.z = Math.PI / 2; bow.position.set(-L / 2 + 1.1, 0.04, 0); g.add(bow);
    const hit = new T.Mesh(new T.BoxGeometry(L, 4, B * 1.6), new T.MeshBasicMaterial({ visible: false })); hit.position.y = 1.5; hit.userData.id = a.id; g.add(hit);
    void mast;
    g.add(halo);
    return { g, body, beacon, halo, wake, bow, hit, L, k: (h % 100) / 16, x: COAST + REACH + 60, z: 0, tx: 0, tz: 0, sunk: 0, heading: 0, bad: false, off: false, lift: 0, gone: false, v: 0 };
  }

  let position = () => 50;
  function setFleet(apps, pos) {
    position = pos; const lanes = [0, 5, 2, 7, 4, 9, 1, 6, 3, 8]; const keep = new Set();
    apps.forEach((a, i) => {
      keep.add(a.id); const fresh = !ships.has(a.id); const s = ships.get(a.id) || makeShip(a, i); ships.set(a.id, s);
      s.bad = ['down', 'crashing'].includes(a.status); s.off = s.bad || ['stopped', 'unknown'].includes(a.status) || a.ms == null; s.gone = false;
      const k = s.bad ? 0.4 : a.ms == null ? 0.5 : position(a.ms) / 100;
      s.tx = COAST + 3 + s.L / 2 + k * REACH; s.tz = s.bad ? 2 - (i % 3) * 8 : 40 - lanes[i % 10] * 8.6 - Math.floor(i / 10) * 3.2; // a ship in trouble drifts to the front, where everyone sees it s.heading = s.bad ? 0.5 + (hash(a.id) % 7) * 0.05 : 0;
      if (fresh) { s.x = s.tx + 60 + i * 4; s.z = s.tz; }
    });
    for (const [id, s] of ships) if (!keep.has(id)) { s.gone = true; s.tx = COAST + REACH + 140; }
  }

  /* ---------- tugs keep the harbour alive ---------- */
  const tugs = []; for (let i = 0; i < 3; i++) {
    const g = new T.Group(); scene.add(g); g.add(solid(hullGeo(3.2, 1.3, 0.55, -0.4, 0.3), std(['#a8392b', '#1f3550', '#2b2d30'][i], { roughness: 0.5 })));
    put(g, white, [0.2, 0.55, 0], [1.2, 0.9, 0.9]); put(g, glass, [-0.42, 1.0, 0], [0.04, 0.25, 0.8]);
    const wk = new T.Mesh(new T.PlaneGeometry(2.6, 7), new T.MeshBasicMaterial({ map: wakeMap, transparent: true, depthWrite: false, opacity: 0.8 })); wk.rotation.x = -Math.PI / 2; wk.rotation.z = Math.PI / 2; wk.position.set(5, 0.03, 0); g.add(wk);
    tugs.push({ g, r: 18 + i * 9, cx: COAST + 22 + i * 10, cz: -20 + i * 22, k: i * 2.1, sp: 0.05 + i * 0.012 });
  }

  /* ---------- camera ---------- */
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const PLACES = {
    box: { at: V(8, 0, -10), from: V(1, 0.42, 0.84), tall: 60, wide: 124 },
    home: { at: V(6, 6, -22), from: V(1, 0.25, 0.86), tall: 74, wide: 160 },
    wall: { at: V(4, 0, -2), from: V(1, 0.58, 0.95), tall: 62, wide: 118 },
    login: { at: V(-4, 3, -6), from: V(1, 0.2, 0.62), tall: 34, wide: 96, turn: 0.06 },
    projects: { at: V(10, 0, 0), from: V(0.9, 0.5, 1), tall: 50, wide: 90 }, build: { at: V(-30, 4, -20), from: V(1, 0.45, 0.4), tall: 40, wide: 70 },
    data: { at: V(-40, 4, 20), from: V(1, 0.5, 0.6), tall: 42, wide: 70 }, operate: { at: V(-6, 10, -30), from: V(0.7, 0.4, 1), tall: 44, wide: 72 }, settings: { at: V(-36, 3, 0), from: V(1, 0.4, 0.3), tall: 36, wide: 60 },
  };
  let place = 'home', shipId = null; const now = { at: V(0, 0, 0), eye: V(120, 80, 110) }; let start = null, t0 = 0; const span = 2200; const want = { at: V(0, 0, 0), eye: V(0, 0, 0) }; const tmp = V(0, 0, 0);
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  function aim(t) {
    const s = place === 'ship' && ships.get(shipId); const p = s ? { at: tmp.set(s.x, 2, s.z), from: V(0.75 + Math.sin(t * 0.08) * 0.25, 0.42, 1), tall: 22, wide: 34 } : PLACES[place] || PLACES.home;
    const half = Math.tan((cam.fov * Math.PI) / 360); const dist = Math.max(p.tall / (2 * half), p.wide / (2 * half * cam.aspect));
    const dir = V(p.from.x, p.from.y, p.from.z); if (p.turn) dir.applyAxisAngle(V(0, 1, 0), Math.sin(t * 0.07) * p.turn); dir.normalize();
    want.at.copy(p.at); want.eye.copy(p.at).addScaledVector(dir, dist);
  }
  const go = (name, id = null, instant = false) => { if (name === place && id === shipId && !instant) return; place = name; shipId = id; start = instant ? null : { at: now.at.clone(), eye: now.eye.clone() }; t0 = time; if (instant) { aim(time); now.at.copy(want.at); now.eye.copy(want.eye); } };

  /* ---------- dusk and day ---------- */
  let dusk = 1, duskTo = 1; const cA = new T.Color(), cB = new T.Color();
  const mix = (k) => cA.set(DAY[k]).lerp(cB.set(DUSK[k]), dusk);
  function tint() {
    U.uSkyTop.value.copy(mix('skyTop')); U.uSkyLow.value.copy(mix('skyLow')); U.uCool.value.copy(mix('cool')); U.uStars.value = lerp(DAY.stars, DUSK.stars, dusk); U.uHaze.value.copy(mix('haze')); U.uSun.value.copy(mix('sun')); U.uDeep.value.copy(mix('deep')); U.uShallow.value.copy(mix('shallow'));
    scene.fog.color.copy(mix('haze')); sun.color.copy(mix('light')); hemi.color.copy(mix('hemiTop')); hemi.groundColor.copy(mix('hemiLow'));
    sun.intensity = lerp(DAY.sunI, DUSK.sunI, dusk); hemi.intensity = lerp(DAY.hemiI, DUSK.hemiI, dusk);
    for (const m of cityMats) m.emissiveIntensity = dusk * 1.1; for (const l of lamps) l.material.opacity = 0.1 + dusk * 0.9; for (const m of litMats) m.emissiveIntensity = 0.15 + dusk * 1.6; for (const l of navLights) l.material.opacity = 0.25 + dusk * 0.75;
  }

  /* ---------- frame ---------- */
  let time = 0, w = 0, hgt = 0, hover = null, dpr = Math.min(devicePixelRatio || 1, 1.75), slow = 0, frames = 0;
  const labels = new Map(); const pv = V(0, 0, 0);
  function size() { const b = canvas.parentElement; const W = b.clientWidth, H = b.clientHeight; if (!W || !H || (W === w && H === hgt)) return; w = W; hgt = H; r.setPixelRatio(dpr); r.setSize(w, hgt, false); cam.aspect = w / hgt; cam.fov = cam.aspect < 1 ? 42 : 30; cam.updateProjectionMatrix(); }
  function step(dt) {
    time += dt; U.uT.value = time;
    if (Math.abs(dusk - duskTo) > 0.002) { dusk = lerp(dusk, duskTo, 1 - Math.exp(-dt * 2.4)); tint(); } else if (dusk !== duskTo) { dusk = duskTo; tint(); }
    for (const c of cranes) { const reach = 8 + Math.sin(time * 0.3 + c.k) * 7; c.trolley.position.x = reach; c.spreader.position.x = reach; c.spreader.position.y = 9 + Math.sin(time * 0.45 + c.k * 2) * 3.5; }
    aviation.forEach((sp, k) => { sp.material.opacity = dusk * (Math.sin(time * 2.1 + k * 1.3) > 0.6 ? 1 : 0.08); });
    lhLamp.material.opacity = (0.2 + dusk * 0.8) * (0.55 + 0.45 * Math.max(0, Math.sin(time * 1.7)));
    for (const t of tugs) { const a = time * t.sp + t.k; t.g.position.set(t.cx + Math.cos(a) * t.r, 0.1 + Math.sin(time * 1.3 + t.k) * 0.04, t.cz + Math.sin(a) * t.r * 0.6); t.g.rotation.y = -Math.atan2(Math.cos(a) * t.r * 0.6, -Math.sin(a) * t.r) + Math.PI; }
    for (const [id, s] of ships) {
      const k = 1 - Math.exp(-dt * 0.55); const vx = (s.tx - s.x) * k; s.x += vx; s.z = lerp(s.z, s.tz, k); s.v = lerp(s.v, Math.min(1, Math.abs(vx) / dt / 6), 1 - Math.exp(-dt * 3));
      if (s.gone && s.x > COAST + REACH + 120) { scene.remove(s.g); ships.delete(id); continue; }
      s.sunk = lerp(s.sunk, s.bad ? 1 : 0, 1 - Math.exp(-dt * 0.8)); s.lift = lerp(s.lift, hover === id ? 1 : 0, 1 - Math.exp(-dt * 9));
      s.g.position.set(s.x, 0, s.z); s.g.rotation.y = s.heading * s.sunk + Math.sin(time * 0.12 + s.k) * 0.02;
      s.body.position.y = Math.sin(time * 0.8 + s.k) * 0.06 - s.sunk * 1.15 + s.lift * 0.25; s.body.rotation.x = Math.sin(time * 0.6 + s.k) * 0.012 + s.sunk * 0.15; s.body.rotation.z = Math.sin(time * 0.5 + s.k * 2) * 0.008 + s.sunk * (0.1 + Math.sin(time * 0.7 + s.k) * 0.015);
      const moving = s.off ? 0 : 0.18 + s.v * 0.82; s.wake.material.opacity = 0.85 * moving; s.wake.visible = moving > 0.02; s.bow.material.opacity = 0.6 * moving; s.bow.visible = s.wake.visible;
      s.beacon.visible = s.bad; const pulse = 0.45 + 0.55 * Math.max(0, Math.sin(time * 3.2)); for (const sp of s.beacon.children) { sp.material.opacity = pulse; sp.scale.setScalar(1.4 + pulse * 1.6 + s.lift); }
      s.halo.visible = s.sunk > 0.02; s.halo.material.opacity = s.sunk * (0.55 + 0.45 * pulse); s.halo.scale.set(s.L * (1.4 + 0.2 * pulse), s.L * (0.62 + 0.08 * pulse), 1);
    }
    aim(time);
    if (start) { const q = Math.min(1, ((time - t0) * 1000) / span); const e = ease(q); now.at.lerpVectors(start.at, want.at, e); now.eye.lerpVectors(start.eye, want.eye, e); now.eye.y += Math.sin(q * Math.PI) * Math.min(14, start.eye.distanceTo(want.eye) * 0.12); if (q >= 1) start = null; } else { now.at.lerp(want.at, 1 - Math.exp(-dt * 2)); now.eye.lerp(want.eye, 1 - Math.exp(-dt * 2)); }
    pointer.sx = lerp(pointer.sx, pointer.x, 1 - Math.exp(-dt * 2.5)); pointer.sy = lerp(pointer.sy, pointer.y, 1 - Math.exp(-dt * 2.5)); const dist = now.eye.distanceTo(now.at);
    cam.position.copy(now.eye); cam.position.x += pointer.sx * dist * 0.03; cam.position.y = Math.max(4, cam.position.y - pointer.sy * dist * 0.02); cam.lookAt(now.at);
    sun.target.position.copy(now.at); sun.position.copy(now.at).addScaledVector(keyDir, 220);
  }
  function draw(still = false) {
    size(); r.render(scene, cam);
    for (const [id, el] of labels) { const s = ships.get(id); if (!s) { el.style.opacity = '0'; continue; } pv.set(s.x + s.L * 0.28, s.body.position.y + 5.4 + s.sunk * 3.2, s.z).project(cam); s.sx = (pv.x * 0.5 + 0.5) * w; s.sy = (-pv.y * 0.5 + 0.5) * hgt; s.on = pv.z < 1 && s.sx > 24 && s.sx < w - 24 && s.sy > 20 && s.sy < hgt; }
    const list = [...labels].map(([id, el]) => ({ el, s: ships.get(id) })).filter((o) => o.s && 'sx' in o.s).sort((a, b) => b.s.sy - a.s.sy); const used = [];
    for (const { el, s } of list) { const lw = el.offsetWidth || 110; let y = s.sy; for (let n = 0; n < 12; n++) { const o = used.find((q) => Math.abs(q.x - s.sx) < (q.w + lw) / 2 + 5 && Math.abs(q.y - y) < 25); if (!o) break; y = o.y - 26; } used.push({ x: s.sx, y, w: lw }); const lx = Math.min(w - lw / 2 - 8, Math.max(lw / 2 + 8, s.sx)); s.ly = s.ly == null || still ? y : lerp(s.ly, y, 0.25); el.style.transform = `translate(${lx.toFixed(1)}px, ${s.ly.toFixed(1)}px) translate(-50%, -100%)`; el.style.opacity = s.on ? '1' : '0'; el.style.visibility = s.on ? 'visible' : 'hidden'; }
  }
  /** Drops the resolution (then the shadows), not the frame rate, on slow devices. Returns false when even that is not enough. */
  function pace(ms) {
    if (++frames < 20) return true; slow = slow * 0.94 + ms * 0.06;
    if (slow > 30 && dpr > 0.75) { dpr = dpr > 1.1 ? 1 : 0.7; w = 0; frames = 0; slow = 0; } else if (slow > 30 && r.shadowMap.enabled) { r.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); frames = 0; slow = 0; } else if (slow > 75 && frames > 70) return false;
    return true;
  }

  const ray = new T.Raycaster(); const m2 = new T.Vector2();
  const hitAt = (e) => { const b = canvas.getBoundingClientRect(); m2.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(m2, cam); return ray.intersectObjects([...ships.values()].map((s) => s.hit), false)[0]?.object.userData.id || null; };
  canvas.addEventListener('pointermove', (e) => { const id = hitAt(e); canvas.style.cursor = id ? 'pointer' : ''; if (id !== hover) onHover?.(id); });
  canvas.addEventListener('pointerleave', () => hover && onHover?.(null));
  canvas.addEventListener('click', (e) => { const id = hitAt(e); if (id) onPick?.(id); });
  tint(); aim(0);
  return {
    setFleet, go, step, draw, pace, labels, setHover: (id) => { hover = id; }, setNight: (v, instant) => { duskTo = v ? 1 : 0; if (instant) { dusk = duskTo; tint(); } }, point: (x, y) => { pointer.x = x; pointer.y = y; },
    settle() { for (const s of ships.values()) { s.x = s.tx; s.z = s.tz; s.sunk = s.bad ? 1 : 0; s.v = 0; } }, count: () => ships.size, info: () => r.info.render,
    dispose() { r.dispose(); },
  };
}
