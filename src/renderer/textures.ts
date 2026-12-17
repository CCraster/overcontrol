import * as THREE from 'three';
import { THEME_TOKENS } from '../content/themeTokens';

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 1. 手绘晴朗蓝天 + 暖金地平线 + 风格化柔和积云背景画布（顶边严格锚定 skyTopHex）。
 */
export function createSkyGradientTexture(skyTopHex: string, skyBottomHex: string, withClouds = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, skyTopHex);
  grad.addColorStop(0.24, '#77b8dc');
  grad.addColorStop(0.54, '#bce2f2');
  grad.addColorStop(0.78, '#f3ebd8');
  grad.addColorStop(1.0, skyBottomHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const sunGlow = ctx.createRadialGradient(405, 138, 10, 405, 138, 230);
  sunGlow.addColorStop(0, 'rgba(255, 251, 228, 0.78)');
  sunGlow.addColorStop(0.42, 'rgba(255, 236, 188, 0.30)');
  sunGlow.addColorStop(1, 'rgba(255, 236, 188, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, 512, 512);

  if (withClouds) {
    const drawCloud = (cx: number, cy: number, scale: number, alpha: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#c4deeb';
      ctx.beginPath();
      ctx.roundRect(-64, 4, 128, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#fffef9';
      ctx.beginPath();
      ctx.arc(-34, 4, 18, 0, Math.PI * 2);
      ctx.arc(-10, -8, 26, 0, Math.PI * 2);
      ctx.arc(20, -2, 22, 0, Math.PI * 2);
      ctx.arc(42, 6, 15, 0, Math.PI * 2);
      ctx.roundRect(-52, 2, 106, 16, 8);
      ctx.fill();
      ctx.restore();
    };
    drawCloud(102, 132, 0.92, 0.82);
    drawCloud(365, 112, 0.74, 0.72);
    drawCloud(242, 192, 0.62, 0.56);
    drawCloud(448, 215, 0.85, 0.64);
    drawCloud(56, 226, 0.68, 0.54);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 2. 阳光高架水泥桥面纹理（伸缩缝石板、胎痕旧化、细碎骨料颗粒、磨损标线与 LANE 工业喷漆）。
 */
export function createRoadTexture(laneCount: 2 | 3): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(laneCount * 9137);

  const baseGrad = ctx.createLinearGradient(0, 0, 512, 0);
  baseGrad.addColorStop(0, '#78828d');
  baseGrad.addColorStop(0.12, '#8b949e');
  baseGrad.addColorStop(0.5, '#98a1aa');
  baseGrad.addColorStop(0.88, '#8b949e');
  baseGrad.addColorStop(1, '#78828d');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 1024);

  for (let i = 0; i < 3600; i += 1) {
    const x = rand() * 512;
    const y = rand() * 1024;
    const w = 1 + rand() * 2.6;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,238,0.08)' : 'rgba(28,36,46,0.09)';
    ctx.fillRect(x, y, w, w);
  }

  const laneW = 512 / laneCount;
  for (let l = 0; l < laneCount; l += 1) {
    const cx = laneW * (l + 0.5);
    for (const offset of [-laneW * 0.22, laneW * 0.22]) {
      const tireGrad = ctx.createLinearGradient(cx + offset - 22, 0, cx + offset + 22, 0);
      tireGrad.addColorStop(0, 'rgba(40,48,58,0)');
      tireGrad.addColorStop(0.5, 'rgba(40,48,58,0.13)');
      tireGrad.addColorStop(1, 'rgba(40,48,58,0)');
      ctx.fillStyle = tireGrad;
      ctx.fillRect(cx + offset - 22, 0, 44, 1024);
    }
  }

  for (let y = 0; y < 1024; y += 256) {
    ctx.fillStyle = 'rgba(26, 33, 42, 0.34)';
    ctx.fillRect(0, y, 512, 4);
    ctx.fillStyle = 'rgba(244, 240, 228, 0.22)';
    ctx.fillRect(0, y + 4, 512, 2);
  }

  ctx.fillStyle = 'rgba(244, 239, 226, 0.88)';
  ctx.fillRect(20, 0, 12, 1024);
  ctx.fillRect(480, 0, 12, 1024);

  for (let y = 44; y < 1024; y += 128) {
    ctx.fillStyle = '#3c4550';
    ctx.fillRect(36, y, 16, 22);
    ctx.fillRect(460, y, 16, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(38, y + 4, 12, 2);
    ctx.fillRect(38, y + 10, 12, 2);
    ctx.fillRect(462, y + 4, 12, 2);
    ctx.fillRect(462, y + 10, 12, 2);
  }

  ctx.fillStyle = 'rgba(246, 241, 228, 0.9)';
  for (let i = 1; i < laneCount; i += 1) {
    const x = Math.round((512 / laneCount) * i);
    for (let y = 20; y < 1024; y += 112) {
      ctx.fillRect(x - 6, y, 12, 62);
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const rowY of [276, 788]) {
    for (let l = 0; l < laneCount; l += 1) {
      const cx = laneW * (l + 0.5);
      ctx.fillStyle = 'rgba(248, 242, 228, 0.42)';
      ctx.font = '900 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('LANE', cx, rowY - 24);
      ctx.font = '900 50px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`0${l + 1}`, cx, rowY + 18);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 3. 手绘分层红土峡谷岩壁纹理（水平沉积岩带 + 暖赭石高光 + 冷紫棕岩缝阴影）。
 */
let cachedRockTex: THREE.CanvasTexture | null = null;
export function createCanyonRockTexture(): THREE.CanvasTexture {
  if (cachedRockTex) return cachedRockTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(4041);

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#dc8b58');
  grad.addColorStop(0.2, '#ca7043');
  grad.addColorStop(0.34, '#e5a876');
  grad.addColorStop(0.48, '#bf643b');
  grad.addColorStop(0.7, '#a35132');
  grad.addColorStop(0.86, '#8b4330');
  grad.addColorStop(1.0, '#6e3731');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let b = 0; b < 14; b += 1) {
    const y0 = b * 38 + rand() * 14;
    const h = 8 + rand() * 18;
    ctx.fillStyle =
      b % 3 === 0 ? 'rgba(247, 198, 144, 0.28)' : b % 3 === 1 ? 'rgba(92, 38, 28, 0.24)' : 'rgba(210, 114, 64, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 64) {
      ctx.lineTo(x, y0 + Math.sin(x * 0.025 + b) * 7);
    }
    for (let x = 512; x >= 0; x -= 64) {
      ctx.lineTo(x, y0 + h + Math.cos(x * 0.02 + b) * 6);
    }
    ctx.closePath();
    ctx.fill();
  }

  for (let i = 0; i < 36; i += 1) {
    const x = rand() * 512;
    const y = rand() * 440;
    const len = 36 + rand() * 90;
    ctx.strokeStyle = 'rgba(66, 28, 26, 0.34)';
    ctx.lineWidth = 2 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 18, y + len * 0.5);
    ctx.lineTo(x + (rand() - 0.5) * 24, y + len);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 214, 168, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 2, y);
    ctx.lineTo(x + 2 + (rand() - 0.5) * 18, y + len * 0.5);
    ctx.stroke();
  }

  for (let i = 0; i < 2200; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,228,196,0.08)' : 'rgba(54,22,22,0.09)';
    ctx.fillRect(rand() * 512, rand() * 512, 2 + rand() * 3, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedRockTex = tex;
  return tex;
}

/**
 * 4. 手绘阳光草皮纹理。
 */
let cachedGrassTex: THREE.CanvasTexture | null = null;
export function createGrassTurfTexture(): THREE.CanvasTexture {
  if (cachedGrassTex) return cachedGrassTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(8821);

  ctx.fillStyle = '#62a64b';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 90; i += 1) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(154, 212, 98, 0.28)' : 'rgba(42, 108, 56, 0.24)';
    ctx.beginPath();
    ctx.ellipse(rand() * 256, rand() * 256, 12 + rand() * 26, 8 + rand() * 18, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 320; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(192, 236, 122, 0.55)' : 'rgba(34, 88, 46, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 6, y - 5 - rand() * 5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedGrassTex = tex;
  return tex;
}

/**
 * 5. 手绘工业装甲金属板纹理（铆钉、凹槽接缝、暖阳顶光与细微拉丝磨损）。
 */
const armorTexCache = new Map<string, THREE.CanvasTexture>();
export function createArmorPanelTexture(baseHex: string, stripeHex?: string): THREE.CanvasTexture {
  const key = `${baseHex}|${stripeHex ?? ''}`;
  const existing = armorTexCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(key.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const shade = ctx.createLinearGradient(0, 0, 0, 256);
  shade.addColorStop(0, 'rgba(255, 252, 236, 0.18)');
  shade.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
  shade.addColorStop(1, 'rgba(22, 30, 44, 0.22)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(20, 26, 36, 0.28)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, 236, 236);
  ctx.strokeRect(10, 132, 236, 114);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(13, 13, 230, 230);

  for (const [rx, ry] of [
    [24, 24],
    [232, 24],
    [24, 118],
    [232, 118],
    [24, 146],
    [232, 146],
    [24, 232],
    [232, 232],
  ] as const) {
    ctx.fillStyle = 'rgba(20, 26, 36, 0.42)';
    ctx.beginPath();
    ctx.arc(rx, ry, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.arc(rx - 1, ry - 1, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  if (stripeHex) {
    ctx.fillStyle = stripeHex;
    ctx.fillRect(12, 106, 232, 18);
  }

  for (let i = 0; i < 420; i += 1) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(18,24,32,0.05)';
    ctx.fillRect(rand() * 256, rand() * 256, 8 + rand() * 18, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  armorTexCache.set(key, tex);
  return tex;
}

/**
 * 6. 洁癖瓷白 OMNI 瓦楞集装箱高精度贴图。
 */
let cachedContainerTex: THREE.CanvasTexture | null = null;
export function createContainerTexture(): THREE.CanvasTexture {
  if (cachedContainerTex) return cachedContainerTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f2f6fb';
  ctx.fillRect(0, 0, 512, 256);

  for (let x = 24; x < 488; x += 26) {
    ctx.fillStyle = 'rgba(130, 146, 166, 0.36)';
    ctx.fillRect(x, 22, 8, 212);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillRect(x + 8, 22, 6, 212);
  }

  ctx.fillStyle = '#d3dce8';
  ctx.fillRect(0, 0, 512, 24);
  ctx.fillRect(0, 232, 512, 24);
  ctx.strokeStyle = '#333e4c';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 248);

  ctx.fillStyle = '#ff384c';
  ctx.fillRect(14, 52, 484, 24);
  ctx.fillStyle = '#242c38';
  ctx.font = '900 32px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('OMNI // 404', 42, 134);
  ctx.fillStyle = 'rgba(36, 44, 56, 0.45)';
  ctx.font = '800 18px monospace';
  ctx.fillText('AUTO-LOGISTICS UNIT', 42, 166);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedContainerTex = tex;
  return tex;
}

/**
 * 7. 柔和接地接触阴影贴图（消除漂浮贴纸感！）。
 */
let cachedShadowTex: THREE.CanvasTexture | null = null;
export function createContactShadowTexture(): THREE.CanvasTexture {
  if (cachedShadowTex) return cachedShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(18, 26, 40, 0.62)');
  grad.addColorStop(0.52, 'rgba(22, 32, 48, 0.30)');
  grad.addColorStop(1, 'rgba(22, 32, 48, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  cachedShadowTex = tex;
  return tex;
}

/**
 * 8. 绿色高速路牌纹理。
 */
export function createRoadSignTexture(topText: string, bottomText: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f7a4d';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#f6f3ea';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 140);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 44px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(topText, 128, 58);
  ctx.font = '900 58px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(bottomText, 128, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 9. 持久地面物理炸裂弹坑贴花。
 */
export function createCraterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 86);
  grad.addColorStop(0, 'rgba(20, 22, 26, 0.94)');
  grad.addColorStop(0.45, 'rgba(38, 42, 48, 0.78)');
  grad.addColorStop(0.75, 'rgba(66, 70, 76, 0.28)');
  grad.addColorStop(1, 'rgba(66, 70, 76, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1a2029';
  ctx.lineCap = 'round';
  const angles = [0.2, 1.05, 1.85, 2.6, 3.35, 4.1, 4.95, 5.7];
  for (let i = 0; i < angles.length; i += 1) {
    const a = angles[i]!;
    const len = 72 + (i % 3) * 24;
    ctx.lineWidth = i % 2 === 0 ? 5.5 : 3.5;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 14, 128 + Math.sin(a) * 14);
    ctx.lineTo(128 + Math.cos(a + 0.1) * (len * 0.56), 128 + Math.sin(a + 0.1) * (len * 0.56));
    ctx.lineTo(128 + Math.cos(a - 0.08) * len, 128 + Math.sin(a - 0.08) * len);
    ctx.stroke();
  }

  ctx.fillStyle = '#9aa2ab';
  ctx.strokeStyle = '#1a2029';
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i += 1) {
    const a = i * 0.9 + 0.4;
    const r = 48 + (i % 2) * 18;
    const cx = 128 + Math.cos(a) * r;
    const cy = 128 + Math.sin(a) * r;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 5);
    ctx.lineTo(cx + 8, cy - 8);
    ctx.lineTo(cx + 12, cy + 6);
    ctx.lineTo(cx - 6, cy + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 10. 枪口星芒爆焰贴图（触发柔和选择性 Bloom）。
 */
export function createMuzzleFlashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const glow = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  glow.addColorStop(0, 'rgba(255, 250, 210, 0.96)');
  glow.addColorStop(0.45, 'rgba(255, 168, 42, 0.58)');
  glow.addColorStop(1, 'rgba(255, 120, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);

  const drawStar = (outer: number, inner: number, fill: string) => {
    ctx.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / 16) * Math.PI * 2;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  drawStar(56, 18, '#ff9d24');
  drawStar(42, 13, '#fff9d6');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 11. 命中瞬间高速星芒冲击爆闪。
 */
export function createHitStarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const glow = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  glow.addColorStop(0.42, 'rgba(255, 216, 92, 0.65)');
  glow.addColorStop(1, 'rgba(255, 160, 40, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);

  const drawCross = (outer: number, inner: number, fill: string) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / 8) * Math.PI * 2;
      const x = 64 + Math.cos(a) * r;
      const y = 64 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  drawCross(58, 11, '#ffd44d');
  drawCross(42, 7, '#ffffff');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 12. 全息充能闸门玻璃面板贴图。
 */
export function createGateFaceTexture(
  label: string,
  subLabel: string | undefined,
  mode: 'blue' | 'red' | 'gold' | 'protocol',
  chargeRatio: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const palette = {
    blue: { bgTop: 'rgba(54, 218, 255, 0.72)', bgBot: 'rgba(20, 112, 198, 0.86)', border: '#e0fbff', bar: '#fff2a6' },
    red: { bgTop: 'rgba(255, 68, 86, 0.78)', bgBot: 'rgba(178, 26, 44, 0.88)', border: '#ffd0d6', bar: '#ffd452' },
    gold: { bgTop: 'rgba(255, 206, 66, 0.84)', bgBot: 'rgba(208, 124, 18, 0.90)', border: '#fff9dc', bar: '#ffffff' },
    protocol: { bgTop: 'rgba(46, 214, 152, 0.78)', bgBot: 'rgba(18, 134, 98, 0.88)', border: '#ccffec', bar: '#fff2a6' },
  }[mode];

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.lineTo(108, 0);
  ctx.lineTo(44, 256);
  ctx.lineTo(-24, 256);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  for (let y = 10; y < 256; y += 16) {
    ctx.fillRect(0, y, 256, 3);
  }

  if (mode === 'red' && chargeRatio > 0.15) {
    ctx.strokeStyle = 'rgba(255, 248, 218, 0.86)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(74, 62);
    ctx.moveTo(128, 128);
    ctx.lineTo(192, 74);
    ctx.moveTo(128, 128);
    ctx.lineTo(180, 188);
    ctx.stroke();
  }

  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 7;
  ctx.strokeRect(8, 8, 240, 240);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fontSize = label.length > 4 ? 48 : label.length > 3 ? 62 : 90;
  ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#18202c';
  ctx.strokeText(label, 128, subLabel ? 110 : 126);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 128, subLabel ? 110 : 126);

  if (subLabel) {
    ctx.font = '800 26px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#18202c';
    ctx.strokeText(subLabel, 128, 178);
    ctx.fillStyle = '#fff5cc';
    ctx.fillText(subLabel, 128, 178);
  }

  if (mode === 'red' || mode === 'blue' || mode === 'gold') {
    const bw = 188;
    const bx = (256 - bw) / 2;
    ctx.fillStyle = 'rgba(20, 26, 36, 0.72)';
    ctx.fillRect(bx, 214, bw, 18);
    ctx.fillStyle = palette.bar;
    ctx.fillRect(bx + 3, 217, Math.max(8, (bw - 6) * Math.min(1, chargeRatio)), 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 13. 403 六边形全息偏转护盾贴图。
 */
export function createShield403Texture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255, 62, 78, 0.56)');
  grad.addColorStop(0.5, 'rgba(255, 38, 60, 0.80)');
  grad.addColorStop(1, 'rgba(176, 18, 38, 0.70)');
  ctx.fillStyle = grad;
  ctx.fillRect(10, 10, 236, 236);

  ctx.strokeStyle = 'rgba(255, 224, 228, 0.36)';
  ctx.lineWidth = 2;
  for (let y = 24; y < 240; y += 36) {
    for (let x = 24; x < 240; x += 42) {
      ctx.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2;
        const px = x + Math.cos(a) * 16;
        const py = y + Math.sin(a) * 16;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  ctx.strokeStyle = '#ff9aa4';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 80px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#18202c';
  ctx.strokeText('403', 128, 128);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('403', 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 14. 军火箱顶部武器奖牌贴图。
 */
export function createCrateBadgeTexture(weaponLabel: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 76;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 76);

  ctx.fillStyle = '#18202c';
  ctx.beginPath();
  ctx.roundRect(6, 10, 244, 58, 10);
  ctx.fill();
  ctx.fillStyle = THEME_TOKENS.safetyYellow;
  ctx.beginPath();
  ctx.roundRect(10, 13, 236, 50, 8);
  ctx.fill();

  ctx.fillStyle = '#18202c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 30px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(weaponLabel, 128, 39);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 15. 高度图转切线空间法线贴图（移植自同仓库 coin-pusher/src/normal-map.js 实战验证算法）。
 */
const normalCache = new WeakMap<THREE.CanvasTexture, THREE.CanvasTexture>();
export function normalMapFromTexture(source: THREE.CanvasTexture, strength = 1.4): THREE.CanvasTexture {
  const hit = normalCache.get(source);
  if (hit) return hit;

  const img = source.image as HTMLCanvasElement;
  const w = Math.min(256, img.width || 256);
  const h = Math.min(256, img.height || 256);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(img, 0, 0, w, h);
  const src = sctx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d')!;
  const outImg = octx.createImageData(w, h);
  const out = outImg.data;
  const repeat = source.wrapS === THREE.RepeatWrapping;

  const lum = (x: number, y: number) => {
    const cx = repeat ? (x + w) % w : Math.max(0, Math.min(w - 1, x));
    const cy = repeat ? (y + h) % h : Math.max(0, Math.min(h - 1, y));
    const idx = (cy * w + cx) * 4;
    return (src[idx]! * 0.299 + src[idx + 1]! * 0.587 + src[idx + 2]! * 0.114) / 255;
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * w + x) * 4;
      out[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }

  octx.putImageData(outImg, 0, 0);
  const normalTex = new THREE.CanvasTexture(outCanvas);
  normalTex.wrapS = source.wrapS;
  normalTex.wrapT = source.wrapT;
  normalTex.repeat.copy(source.repeat);
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.generateMipmaps = true;
  normalCache.set(source, normalTex);
  return normalTex;
}
