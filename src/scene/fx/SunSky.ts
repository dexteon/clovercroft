import * as THREE from 'three';
import type { Sky } from '../../engine/types';

export interface SunSky {
  group: THREE.Group;
  lightPosition: THREE.Vector3;
  lightColor: THREE.Color;
  lightIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  update(dt: number, t: number): void;
  dispose(): void;
}

export interface SkyLook {
  light: [number, number, number];
  lightColor: number;
  intensity: number;
  hemiSky: number;
  hemiGround: number;
  discColor: number;
  /** +1 east, -1 west, 0 none */
  discSide: number;
}

const HONEY = '#E6A145';

/** Pure per-sky lighting numbers. Low suns keep elevation above about 25 degrees. */
export function skyLook(sky: Sky): SkyLook {
  switch (sky) {
    case 'sunrise':
      return { light: [11, 7, 3], lightColor: 0xffe6a8, intensity: 2.1, hemiSky: 0xfff0d0, hemiGround: 0x8fb554, discColor: 0xffd27a, discSide: 1 };
    case 'sunset':
      return { light: [-11, 7, 3], lightColor: 0xffc49a, intensity: 2.0, hemiSky: 0xe4e6f2, hemiGround: 0x86a84a, discColor: 0xff8a5c, discSide: -1 };
    default:
      return { light: [-6, 12, 8], lightColor: 0xffd9a0, intensity: 2.2, hemiSky: 0xcfe8ff, hemiGround: 0x7cb342, discColor: 0xffffff, discSide: 0 };
  }
}

function fontStack(): string {
  return '"Fredoka", "Nunito", sans-serif';
}

function drawLabel(letter: string, glyph: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    // wood-sign disc
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.fillStyle = glyph ? '#8a5a2b' : '#6b4a2a';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = glyph ? HONEY : '#d9b98a';
    g.stroke();
    g.fillStyle = glyph ? '#fff3c4' : '#fbf1dc';
    g.font = `700 64px ${fontStack()}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, 64, 68);
    if (glyph) {
      // small sun glyph at top right
      g.save();
      g.translate(100, 26);
      g.fillStyle = HONEY;
      g.strokeStyle = HONEY;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, 8, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.beginPath();
        g.moveTo(Math.cos(a) * 11, Math.sin(a) * 11);
        g.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
        g.stroke();
      }
      g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawGlow(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSunSky(size: number, sky: Sky): SunSky {
  const look = skyLook(sky);
  const group = new THREE.Group();
  group.name = 'SunSky';
  const textures: THREE.Texture[] = [];
  const materials: THREE.SpriteMaterial[] = [];

  const labelDist = size / 2 + 1.15;
  const labels: [string, number, number, boolean][] = [
    ['N', 0, -labelDist, false],
    ['S', 0, labelDist, false],
    ['E', labelDist, 0, look.discSide === 1],
    ['W', -labelDist, 0, look.discSide === -1],
  ];
  for (const [letter, x, z, hot] of labels) {
    const tex = drawLabel(letter, hot);
    textures.push(tex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    materials.push(mat);
    const s = new THREE.Sprite(mat);
    const w = hot ? 0.95 : 0.75;
    s.scale.set(w, w, 1);
    s.position.set(x, 0.45, z);
    s.name = `compass-${letter}`;
    group.add(s);
  }

  let disc: THREE.Sprite | null = null;
  let halo: THREE.Sprite | null = null;
  const discBase = new THREE.Vector3();
  if (look.discSide !== 0) {
    const glow = drawGlow();
    textures.push(glow);
    const mk = (opacity: number, color: number, blending: THREE.Blending) => {
      const m = new THREE.SpriteMaterial({
        map: glow,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending,
        fog: false,
      });
      materials.push(m);
      return new THREE.Sprite(m);
    };
    halo = mk(0.4, look.discColor, THREE.AdditiveBlending);
    disc = mk(0.95, look.discColor, THREE.NormalBlending);
    discBase.set(look.discSide * (size / 2 + 13), 2.5, -2);
    halo.position.copy(discBase);
    disc.position.copy(discBase);
    halo.scale.setScalar(13);
    disc.scale.setScalar(6);
    halo.renderOrder = 1;
    disc.renderOrder = 2;
    group.add(halo, disc);
  }

  return {
    group,
    lightPosition: new THREE.Vector3(...look.light),
    lightColor: new THREE.Color(look.lightColor),
    lightIntensity: look.intensity,
    hemiSky: new THREE.Color(look.hemiSky),
    hemiGround: new THREE.Color(look.hemiGround),
    update(_dt: number, t: number): void {
      if (!disc || !halo) return;
      const k = 1 + Math.sin(t * 0.9) * 0.03 + Math.sin(t * 2.3) * 0.015;
      disc.scale.setScalar(6 * k);
      halo.scale.setScalar(13 * (1 + Math.sin(t * 0.6 + 1) * 0.06));
      (halo.material as THREE.SpriteMaterial).opacity = 0.4 + Math.sin(t * 1.1) * 0.08;
      disc.position.y = halo.position.y = discBase.y + Math.sin(t * 0.4) * 0.05;
    },
    dispose(): void {
      for (const m of materials) m.dispose();
      for (const tx of textures) tx.dispose();
      group.removeFromParent();
      group.clear();
    },
  };
}
