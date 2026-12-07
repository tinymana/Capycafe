// Renders CAPY KART's 3D capybara (copied from tinymana/capykart, see ./capy3d) dressed as the
// two café capys, into transparent pictures. Runs in a browser via scripts/render-capys.mjs,
// so the game itself ships plain images instead of three.js.
import * as THREE from 'three';
import { buildCapybara } from './capy3d/capy';
import { DEFAULT_CAPY, type CapyLook } from './capy3d/look';
import { mat } from './capy3d/materials';

const OUTLINE = '#3b1747';

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function sphere(r: number, m: THREE.Material, x: number, y: number, z: number, detail = 0) {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** Café apron with a little cup logo, worn over the outfit (the model's +x is the front). */
function apron(group: THREE.Group, color: string) {
  const cloth = mat(color, { roughness: 0.85 });
  group.add(box(0.05, 0.56, 0.62, cloth, 0.47, 0.34, 0)); // skirt over the belly
  group.add(box(0.05, 0.24, 0.4, cloth, 0.36, 0.7, 0)); // bib
  for (const z of [-0.17, 0.17]) group.add(box(0.36, 0.05, 0.05, cloth, 0.18, 0.84, z)); // straps
  const white = mat('#ffffff');
  group.add(box(0.02, 0.12, 0.1, white, 0.5, 0.42, 0)); // cup
  group.add(box(0.02, 0.02, 0.14, white, 0.5, 0.49, 0)); // lid
  group.add(box(0.02, 0.08, 0.02, white, 0.5, 0.55, 0.03)); // straw
}

/** Capy's black angular sunglasses, wrapped round the sides of his head over the eyes. */
function shades(head: THREE.Group) {
  const black = mat('#111111', { roughness: 0.15, metalness: 0.2 });
  for (const z of [-1, 1]) {
    head.add(box(0.26, 0.14, 0.04, black, 0.3, 0.13, z * 0.335));
    head.add(box(0.12, 0.05, 0.04, black, 0.12, 0.17, z * 0.335)); // arm
  }
  head.add(box(0.05, 0.07, 0.7, black, 0.46, 0.17, 0)); // bridge across the brow
  const shine = mat('#9fe8ff', { roughness: 0.1 });
  for (const z of [-1, 1]) head.add(box(0.06, 0.03, 0.01, shine, 0.36, 0.17, z * 0.357));
}

function goldChain(group: THREE.Group) {
  const gold = mat('#ffd23f', { roughness: 0.3, metalness: 0.4 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 4, 14), gold);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0.05, 0.86, 0);
  ring.scale.set(1, 1.15, 1);
  group.add(ring);
  group.add(sphere(0.07, mat('#ffd23f'), 0.42, 0.74, 0, 1)); // smiley pendant
  group.add(box(0.02, 0.02, 0.02, mat('#2a1a12'), 0.49, 0.76, -0.025));
  group.add(box(0.02, 0.02, 0.02, mat('#2a1a12'), 0.49, 0.76, 0.025));
  group.add(box(0.02, 0.015, 0.06, mat('#2a1a12'), 0.49, 0.72, 0));
}

/** Coral bow and a yellow hibiscus, like Capy's partner in the promo art. */
function bowAndFlower(head: THREE.Group) {
  const coral = mat('#ff6f61', { roughness: 0.6 });
  const bow = new THREE.Group();
  bow.position.set(-0.02, 0.36, -0.2);
  for (const s of [-1, 1]) {
    const loop = box(0.12, 0.2, 0.24, coral, 0, 0.02, s * 0.15);
    loop.rotation.x = s * 0.5;
    bow.add(loop);
  }
  bow.add(sphere(0.07, mat('#e8554a'), 0, 0.02, 0, 0));
  head.add(bow);
  const flower = new THREE.Group();
  flower.position.set(0.0, 0.18, -0.36);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    flower.add(sphere(0.065, mat('#ffd23f'), Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0, 0));
  }
  flower.add(sphere(0.035, mat('#ff9a1f'), 0, 0, -0.03, 0));
  head.add(flower);
}

interface Staff {
  look: CapyLook;
  dress: (parts: ReturnType<typeof buildCapybara>) => void;
  yaw: number;
}

const STAFF: Record<'capy' | 'partner', Staff> = {
  capy: {
    look: { ...DEFAULT_CAPY, hat: 'none', glasses: 'none', outfit: 'hawaiian', outfitColor: '#e8473c', mouth: 'content', eyes: 'relaxed' },
    dress: (p) => {
      shades(p.head);
      apron(p.group, '#2bb3b1');
      goldChain(p.group);
    },
    yaw: -0.5, // three-quarter view, facing right
  },
  partner: {
    look: { ...DEFAULT_CAPY, fur: '#b8794a', hat: 'none', glasses: 'none', outfit: 'tee', outfitColor: '#fff1dc', mouth: 'content', eyes: 'relaxed', chub: 0.3 },
    dress: (p) => {
      apron(p.group, '#ff6f61');
      bowAndFlower(p.head);
    },
    yaw: -Math.PI + 0.5, // facing left
  },
};

function renderer(size: number) {
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(size, size, false);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  return r;
}

function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#f0b77a', 1.6));
  const key = new THREE.DirectionalLight('#fff1d6', 2.4);
  key.position.set(4, 7, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#9fe8ff', 1.2);
  rim.position.set(-5, 3, -4);
  scene.add(rim);
}

/** A thin dark outline (inverted hull) so the 3D capys sit with the purple-outlined 2D art. */
function outline(group: THREE.Group) {
  const ink = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
  const hulls: THREE.Mesh[] = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.hull) return;
    const hull = new THREE.Mesh(m.geometry, ink);
    hull.userData.hull = true;
    hull.scale.setScalar(1.035);
    m.add(hull);
    hulls.push(hull);
  });
  return hulls;
}

/** Home-screen icon: Capy's head on turquoise. `room` widens the view for maskable icons. */
export function renderIcon(size: number, room = 1): string {
  return renderStaff('capy', 'head', size, { background: '#2bb3b1', room });
}

export function renderStaff(
  who: 'capy' | 'partner',
  framing: 'body' | 'head',
  size: number,
  extra: { background?: string; room?: number } = {},
): string {
  const s = STAFF[who];
  const parts = buildCapybara(s.look, true);
  s.dress(parts);
  outline(parts.group);
  const scene = new THREE.Scene();
  lights(scene);
  const holder = new THREE.Group();
  holder.add(parts.group);
  holder.rotation.y = s.yaw;
  scene.add(holder);

  const view = (framing === 'head' ? 1.3 : 2.1) * (extra.room ?? 1);
  const h = view / 2;
  const cy = framing === 'head' ? (extra.background ? 0.98 : 1.13) : 0.74;
  // Centre head shots on the face, which sits toward the snout side.
  const cx = framing === 'head' ? (who === 'capy' ? (extra.background ? 0.36 : 0.14) : -0.14) : 0;
  const cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 50);
  cam.position.set(cx, cy + 0.9, 7);
  cam.lookAt(cx, cy, 0);
  const r = renderer(size);
  if (extra.background) {
    r.setClearColor(extra.background, 1);
    scene.background = new THREE.Color(extra.background);
  }
  r.render(scene, cam);
  const out = framing === 'body' ? trimmed(r.domElement) : r.domElement;
  const url = extra.background ? out.toDataURL('image/png') : out.toDataURL('image/webp', 0.9);
  r.dispose();
  return url;
}

/** Copy of the picture cropped to its visible pixels (plus a little room for the outline). */
function trimmed(src: HTMLCanvasElement): HTMLCanvasElement {
  const c2 = document.createElement('canvas');
  c2.width = src.width;
  c2.height = src.height;
  const g = c2.getContext('2d')!;
  g.drawImage(src, 0, 0);
  const { data, width, height } = g.getImageData(0, 0, src.width, src.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c2, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

Object.assign(window as object, { renderStaff, renderIcon });
