// The Moji Factory toy car. Mounts on every [data-toycar] element when it comes near the screen.

const at = (file) => new URL(file, import.meta.url).href;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Enamel color and the paper color of the studio behind it.
const PAINTS = {
  cherry: ['#d6101f', '#58bdf5'],
  sky: ['#1496f0', '#ffc83a'],
  sunshine: ['#ffc60a', '#2f9bf0'],
  tangerine: ['#ff6410', '#9fe0e8'],
  lime: ['#62b80e', '#ffd9a8'],
};

// Where each part floats when the car is apart: forward, left, up. Listed in the order they come off.
const APART = {
  key: [-1.5, 0, 1.3], bumper_rear: [-.95, 0, -.14], bumper_front: [1.05, 0, -.14],
  door_r: [0, -.85, .06], door_l: [0, .85, .06], taillamp_r: [-.5, -.12, .05], taillamp_l: [-.5, .12, .05],
  headlamp_r: [.62, -.14, .1], headlamp_l: [.62, .14, .1], grille: [.62, 0, 0], hood: [1.02, 0, 1.02],
  trunk: [-1.02, 0, .98], roof: [0, 0, 2.08], rear_window: [-.72, 0, 1.46], window_r: [0, -.62, 1.46],
  window_l: [0, .62, 1.46], windshield: [.72, 0, 1.46], seat_r: [.04, -.12, .86], seat_l: [.04, .12, .86],
  dash: [.52, 0, .78], bench: [-.3, 0, .86], suitcase: [.62, 0, .52], clockwork: [-.62, 0, .52],
  runboard_r: [0, -.62, -.45], runboard_l: [0, .62, -.45], wheel_rr: [-.35, -.95, -.5], wheel_fr: [.35, -.95, -.5],
  wheel_rl: [-.35, .95, -.5], wheel_fl: [.35, .95, -.5], axles: [0, 0, -.52], chassis: [0, 0, -.98],
};
const LIFT = 1.05;                                  // the car hovers while it is apart
const SPREAD = 1.6;                                 // how strongly the parts take turns
const VIEW = { yaw: -.60, pitch: .17, fov: 20 };
const FIT = [{ w: 4.5, h: 2.75, y: 1.12, near: 1.6 }, { w: 6.4, h: 5.2, y: 2.62, near: 1.9 }];   // framing together, and apart

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * t * (t * (6 * t - 15) + 10);
const mix = (a, b, t) => a + (b - a) * t;

async function start(root) {
  const stage = root.querySelector('.toycar-stage');
  const canvas = stage.querySelector('canvas');
  const controls = root.querySelector('.toycar-controls');
  const button = root.querySelector('.toycar-apart');
  const text = stage.querySelector('.toy-text');
  const T = await import('./vendor/three-0.188.0.min.js');

  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = .86;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(VIEW.fov, 1, 1, 80);

  // ---- light: the same softboxes as the film, painted onto an environment that follows the camera
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new T.Scene();
  const dome = new T.Mesh(new T.SphereGeometry(30, 48, 32),
    new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true }));
  dome.geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(dome.geometry.attributes.position.count * 3), 3));
  room.add(dome);
  // toward the camera, to its left, up; width, height; brightness
  for (const [f, l, u, w, h, power, tint] of [
    [-.6, 0, 6.2, 5, 3, 11, '#fffaf2'], [4.2, 5, 4.2, 2.4, 3.4, 16, '#fff7eb'],
    [3.5, -6, 2.6, 1.6, 4.5, 7.5, '#ebf5ff'], [-5, -3.6, 4, 4, 1.2, 20, '#ffffff'],
  ]) {
    const box = new T.Mesh(new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(tint).multiplyScalar(power), side: T.DoubleSide }));
    box.position.set(-l, u, f);
    box.lookAt(0, .9, 0);
    room.add(box);
  }
  let envTarget;
  function light(paper) {
    const c = new T.Color(paper), hi = new T.Color('#f4fbff').multiplyScalar(.46), top = new T.Color('#16294d').multiplyScalar(.4);
    const grey = c.r * .2126 + c.g * .7152 + c.b * .0722;
    c.lerp(new T.Color(grey, grey, grey), .45);                                       // keeps brass gold on blue paper
    const p = dome.geometry.attributes.position, k = dome.geometry.attributes.color, o = new T.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 30, z = p.getZ(i) / 30;
      o.copy(hi).lerp(top, clamp((y - .22) / .58));                                   // open studio in front
      o.lerp(c, smooth(clamp(.5 - z * 1.4)) * (1 - clamp((y - .55) / .3)) * .95);     // paper behind
      if (y < .01) o.lerp(c, smooth(clamp((.01 - y) / .05)));                         // paper floor
      if (y < 0) o.multiplyScalar(mix(1.35, .5, clamp(-y * 1.2)));                  // darker under the car
      k.setXYZ(i, o.r, o.g, o.b);
    }
    k.needsUpdate = true;
    const next = pmrem.fromScene(room, 0, .1, 60, { size: 512 });
    scene.environment = next.texture;
    envTarget?.dispose();
    envTarget = next;
  }

  // ---- the car
  const [gltf, shadowMap, shadowApart] = await Promise.all([
    new T.GLTFLoader().loadAsync(at('toycar.glb')),
    new T.TextureLoader().loadAsync(at('shadow.png')),
    new T.TextureLoader().loadAsync(at('shadow-apart.png')),
  ]);
  const table = new T.Group();
  const car = gltf.scene.getObjectByName('toycar');
  table.add(gltf.scene);
  scene.add(table);

  const apartness = { value: 0 };
  const materials = {};
  // Baked occlusion: one value for the car together, one for each part on its own.
  const shade = (m, extra) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.apartness = apartness;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 _ao; varying vec2 vShade; varying vec3 vLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = _ao; vLocal = mat3(modelMatrix) * position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vShade; varying vec3 vLocal; uniform float apartness;')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          if (metalness > .5) material.roughness = min(max(roughness, .02) + geometryRoughness, 1.);   // let polished metal mirror the softboxes
          #ifdef USE_CLEARCOAT
            material.clearcoatRoughness = min(clearcoatRoughness + geometryRoughness, 1.);
          #endif`)
        .replace('#include <aomap_fragment>', `
          float open = mix(vShade.x, vShade.y, apartness);
          reflectedLight.indirectDiffuse *= open;
          float gloss = clamp(pow(max(open, 0.), 1.4) * 1.12, 0., 1.);
          reflectedLight.indirectSpecular *= gloss;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= gloss;
          #endif`);
      if (extra) extra(s);
    };
    m.customProgramCacheKey = () => m.name === 'glass' || m.name === 'lens' ? m.name : 'solid';
  };
  car.traverse((o) => {
    if (!o.isMesh || materials[o.material.name]) return;
    const m = materials[o.material.name] = new T.MeshPhysicalMaterial();
    const src = o.material;
    m.name = src.name;
    m.color.copy(src.color); m.roughness = src.roughness; m.metalness = src.metalness;
    m.clearcoat = src.clearcoat ?? 0; m.clearcoatRoughness = src.clearcoatRoughness ?? 0;
    if (/redlens|amber/.test(m.name)) m.side = T.DoubleSide;
    const glass = m.name === 'glass' || m.name === 'lens';
    if (glass) {
      m.color.set('#000'); m.roughness = .02; m.ior = m.name === 'lens' ? 1.8 : 1.45;
      m.transparent = true; m.depthWrite = false;
      m.blending = T.CustomBlending; m.blendSrc = T.OneFactor; m.blendDst = T.OneMinusSrcAlphaFactor;
    }
    shade(m, glass && ((s) => {
      // Only the reflection is drawn, so the cabin stays clear behind it.
      s.fragmentShader = s.fragmentShader.replace('#include <premultiplied_alpha_fragment>', `
        float glint = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
        gl_FragColor.rgb *= glint;                                   // blending happens after gamma, so ease faint reflections
        gl_FragColor.a = clamp(glint * glint * .9 + ${m.name === 'lens' ? '.05' : '.03'}, 0., 1.);`);
      if (m.name === 'lens') {
        s.vertexShader = s.vertexShader.replace('vLocal = mat3(modelMatrix) * position;', 'vLocal = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `
          normal = normalize(normal + vec3(cos(vLocal.y * 34.) * .12, 0., 0.));`);
      }
    }));
  });
  car.traverse((o) => { if (o.isMesh) o.material = materials[o.material.name]; });
  materials.brass.color.set('#ffa63c');
  materials.bulb.emissive.set('#ffd98a'); materials.bulb.emissiveIntensity = 1.6;

  const parts = Object.entries(APART).map(([name, [x, y, z]], i, all) => {
    const node = car.getObjectByName(name);
    return { name, node, home: node.position.clone(), off: new T.Vector3(x, y, z), turn: i / (all.length - 1) };
  });
  const keyAxis = new T.Vector3(-.6, 0, .8), axle = new T.Vector3(0, 1, 0);

  const shadows = [shadowMap, shadowApart].map((map) => {
    const m = new T.Mesh(new T.PlaneGeometry(8.8, 7.6),
      new T.MeshBasicMaterial({ alphaMap: map, transparent: true, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = .002;
    m.renderOrder = -1;
    table.add(m);
    return m.material;
  });

  // ---- state
  let yaw = VIEW.yaw, pitch = VIEW.pitch, spin = 0, tilt = 0;
  let apart = 0, goal = 0, wind = 0, lamp = 0, intro = calm.matches ? 0 : 1;
  let seen = false, raf = 0, last = 0, aspect = 1;
  const open = { x: 1, y: 1 };                      // share of the stage that the text and the controls leave free

  // On arrival the car turns a little and comes back, to show that it can be turned.
  const sway = () => Math.sin(Math.PI * smooth(1 - intro)) * -.6;

  function pose() {
    const whole = smooth(clamp(apart));
    apartness.value = whole;
    for (const p of parts) {
      const k = smooth(clamp(apart * SPREAD - p.turn * (SPREAD - 1)));
      p.node.position.copy(p.home).addScaledVector(p.off, k);
      if (p.name.startsWith('wheel')) p.node.quaternion.setFromAxisAngle(axle, k * (p.name[6] === 'f' ? 2.4 : -2.4));
      if (p.name === 'key') p.node.quaternion.setFromAxisAngle(keyAxis, -k * Math.PI - smooth(clamp(wind)) * Math.PI * 2);
    }
    gltf.scene.position.y = whole * LIFT;
    shadows[0].opacity = .85 * (1 - whole);
    shadows[1].opacity = .7 * whole;
    materials.bulb.emissiveIntensity = 1.6 + lamp * 9;

    const a = FIT[0], b = FIT[1];
    const w = mix(a.w, b.w, whole), h = mix(a.h, b.h, whole), y = mix(a.y, b.y, whole);
    const half = Math.tan((VIEW.fov * Math.PI) / 360);
    const dist = Math.max(h / 2 / half / open.y, w / 2 / half / aspect / open.x / .94) + mix(a.near, b.near, whole);
    camera.position.set(0, y + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    camera.lookAt(0, y, 0);
    table.rotation.y = yaw + sway() - Math.PI / 2;
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min((now - last) / 1000 || .016, .05);
    last = now;
    let busy = false;
    if (intro > 0) { intro = Math.max(0, intro - dt / 3); busy = true; }
    if (apart !== goal) {
      const d = dt / 2.1;
      apart = goal > apart ? Math.min(goal, apart + d) : Math.max(goal, apart - d);
      if (apart === 0) wind = 1e-4;
      busy = true;
    }
    if (wind > 0) {                                  // put back together: the key turns and the lamps light
      wind += dt / 1.3;
      lamp = clamp((wind - .5) * 6) * clamp((2.1 - wind) * 1.6);
      if (wind > 2.2) { wind = 0; lamp = 0; }
      busy = true;
    }
    if (Math.abs(spin) > .002 || Math.abs(tilt) > .002) {
      yaw += spin * dt; pitch = clamp(pitch + tilt * dt, .02, .75);
      const f = Math.exp(-dt * 3.2);
      spin *= f; tilt *= f; busy = true;
    }
    pose();
    renderer.render(scene, camera);
    if (busy) wake();
  }
  function wake() {
    if (seen && !raf && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const draw = () => { if (!raf) last = performance.now(); wake(); };

  // ---- controls
  let grab = null;
  const touched = () => {
    yaw += sway();
    intro = 0;
    root.classList.add('is-touched');
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || grab) return;
    touched();
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    spin = tilt = 0;
    canvas.setPointerCapture(e.pointerId);
    stage.classList.add('is-held');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (grab?.id !== e.pointerId) return;
    const dx = e.clientX - grab.x, dy = e.clientY - grab.y, dt = Math.max(e.timeStamp - grab.t, 1) / 1000;
    const k = 4.6 / Math.max(320, Math.min(canvas.clientWidth, 900));
    yaw += dx * k;
    if (e.pointerType === 'mouse') pitch = clamp(pitch + dy * k * .6, .02, .75);
    spin = mix(spin, clamp((dx * k) / dt, -7, 7), .5);
    grab.x = e.clientX; grab.y = e.clientY; grab.t = e.timeStamp;
    draw();
  });
  const drop = (e) => {
    if (grab?.id !== e.pointerId) return;
    if (calm.matches || e.timeStamp - grab.t > 90) spin = 0;
    grab = null;
    stage.classList.remove('is-held');
    draw();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!move || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    touched();
    if (calm.matches) { yaw += move[0] * .2; pitch = clamp(pitch + move[1] * .08, .02, .75); }
    else { spin = clamp(spin + move[0] * 1.1, -4, 4); tilt = move[1] * .5; }
    draw();
  });
  button.addEventListener('click', () => {
    goal = goal ? 0 : 1;
    touched();
    if (calm.matches) apart = goal;
    wind = lamp = 0;
    [button.textContent, button.dataset.undo] = [button.dataset.undo, button.textContent];
    draw();
  });
  function paint(name) {
    const [enamel, paper] = PAINTS[name];
    materials.paint.color.set(enamel);
    light(paper);
    const ink = new T.Color(paper).multiplyScalar(.10);
    shadows.forEach((s) => s.color.copy(ink));
    stage.dataset.paint = name;
    draw();
  }
  root.addEventListener('change', (e) => { if (e.target.matches('.toycar-paints input')) paint(e.target.value); });

  new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    aspect = w / h;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    // Center the car in the free space: beside the text on wide screens, under it on narrow ones.
    const bar = h - controls.offsetTop;
    const wide = w > 1000;
    const top = wide || !text ? 0 : text.offsetTop + text.offsetHeight;
    open.x = wide && text ? .74 : 1;
    open.y = (h - bar - top) / h * .96;
    camera.setViewOffset(w, h, -w * (1 - open.x) / 2, (bar - top) / 2, w, h);
    pose();
    renderer.render(scene, camera);
  }).observe(stage);
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (seen) draw();
    else { cancelAnimationFrame(raf); raf = 0; }
  }).observe(stage);
  document.addEventListener('visibilitychange', draw);
  canvas.addEventListener('webglcontextlost', () => root.classList.remove('is-ready'));
  canvas.addEventListener('webglcontextrestored', () => { paint(stage.dataset.paint); root.classList.add('is-ready'); });

  paint(root.querySelector('.toycar-paints input:checked')?.value ?? 'cherry');
  await renderer.compileAsync(scene, camera);
  pose();
  renderer.render(scene, camera);
  root.classList.add('is-ready');
  controls.disabled = false;
  canvas.tabIndex = 0;
}

const near = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    near.unobserve(e.target);
    start(e.target).catch((err) => {                 // no WebGL, or a file is missing: the still image stays
      console.warn('Toy car viewer: showing the still image.', err);
      e.target.classList.add('is-still');
    });
  }
}, { rootMargin: '300px' });
document.querySelectorAll('[data-toycar]').forEach((el) => near.observe(el));
