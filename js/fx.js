import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 하늘을 비추는 환경 지도 (차 칠·유리·바다에 하늘과 햇빛이 비침)
export function makeEnvironment(renderer, sunDir) {
  const es = new THREE.Scene();
  const g = new THREE.SphereGeometry(50, 32, 16), col = [];
  const top = new THREE.Color('#3f7fd0'), hor = new THREE.Color('#e4eef6'), gnd = new THREE.Color('#5d5a54');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; const c = y >= 0 ? hor.clone().lerp(top, Math.pow(y, 0.5)) : hor.clone().lerp(gnd, Math.min(1, -y * 4)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  es.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3.5, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 13, 11) }));
  sun.position.copy(sunDir).multiplyScalar(44); es.add(sun);
  // 주변 건물 띠 (반사에 도시 느낌)
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2, h = 3 + Math.random() * 6;
    const b = new THREE.Mesh(new THREE.BoxGeometry(6, h, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.08, 0.25, 0.55 + Math.random() * 0.25) }));
    b.position.set(Math.cos(a) * 40, h / 2 - 1, Math.sin(a) * 40); b.lookAt(0, h / 2, 0); es.add(b);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(es, 0.02).texture;
  pm.dispose();
  return tex;
}

// 화면 효과: 가장자리 방사형 모션 블러 + 색감 + 비네트 (+높음: 빛 번짐)
const SpeedShader = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, center: { value: new THREE.Vector2(0.5, 0.48) }, vign: { value: 0.25 }, sat: { value: 1.08 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; uniform vec2 center; uniform float vign; uniform float sat; varying vec2 vUv;
  void main(){
    vec2 d = vUv - center; float r = length(d);
    float k = amount * smoothstep(0.18, 0.75, r);
    vec4 c = texture2D(tDiffuse, vUv);
    if (k > 0.001) {
      vec4 acc = c; float w = 1.0;
      for (int i = 1; i <= 6; i++) { float f = float(i) / 6.0; acc += texture2D(tDiffuse, vUv - d * k * f * 0.09) * (1.0 - f * 0.5); w += 1.0 - f * 0.5; }
      c = acc / w;
    }
    float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    c.rgb = mix(vec3(l), c.rgb, sat);
    c.rgb *= 1.0 - vign * smoothstep(0.45, 0.95, r * 1.25);
    gl_FragColor = c;
  }`,
};

export function makeComposer(renderer, scene, camera, quality) {
  if (quality < 1) return null;
  const size = renderer.getSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality >= 2 ? 4 : 0 });
  const comp = new EffectComposer(renderer, rt);
  comp.addPass(new RenderPass(scene, camera));
  let bloom = null;
  if (quality >= 2) { bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.32, 0.5, 0.92); comp.addPass(bloom); }
  const speed = new ShaderPass(SpeedShader); comp.addPass(speed);
  comp.addPass(new OutputPass());
  return { comp, speed, bloom, setSize(w, h) { comp.setSize(w, h); } };
}

// 불꽃 + 타이어 연기 (점 입자)
export function makeParticles(scene, quality) {
  const MAX = quality >= 2 ? 900 : quality >= 1 ? 500 : 220;
  const mk = (map, blending, size, sizeAtten = true) => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, depthWrite: false, blending, sizeAttenuation: sizeAtten });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
    return { g, pos, col, list: [], pts };
  };
  const dot = (soft) => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(soft ? 0.4 : 0.25, soft ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); };
  const sparks = mk(dot(false), THREE.AdditiveBlending, 0.16);
  const smoke = mk(dot(true), THREE.NormalBlending, 2.6);
  smoke.pts.material.opacity = 0.55;
  function add(sys, p) { if (sys.list.length >= MAX) sys.list.shift(); sys.list.push(p); }
  return {
    spark(x, y, z, vx, vy, vz) { add(sparks, { x, y, z, vx, vy, vz, t: 0, life: 0.25 + Math.random() * 0.25 }); },
    smoke(x, y, z, vx, vz) { add(smoke, { x, y, z, vx, vy: 0.6 + Math.random() * 0.6, vz, t: 0, life: 1.4 + Math.random() * 0.8 }); },
    update(dt) {
      for (const [sys, kind] of [[sparks, 0], [smoke, 1]]) {
        let n = 0;
        sys.list = sys.list.filter((p) => (p.t += dt) < p.life);
        for (const p of sys.list) {
          if (kind === 0) { p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < p.y0) { p.vy *= -0.3; } }
          else { const k = Math.exp(-dt * 1.6); p.vx *= k; p.vz *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
          const a = 1 - p.t / p.life;
          sys.pos[n * 3] = p.x; sys.pos[n * 3 + 1] = p.y; sys.pos[n * 3 + 2] = p.z;
          if (kind === 0) { sys.col[n * 3] = 1 * a + 0.2; sys.col[n * 3 + 1] = 0.75 * a * a + 0.1; sys.col[n * 3 + 2] = 0.35 * a * a; }
          else { const c = 0.62 + (1 - a) * 0.25; sys.col[n * 3] = c * a; sys.col[n * 3 + 1] = c * a; sys.col[n * 3 + 2] = c * a; }
          n++;
        }
        sys.g.setDrawRange(0, n); sys.g.attributes.position.needsUpdate = true; sys.g.attributes.color.needsUpdate = true;
      }
    },
  };
}
