import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ProceduralPbrMaps {
  map: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
  normalMap?: THREE.CanvasTexture;
}

/**
 * 基于灰度高度画布生成切线空间法线贴图，赋予纯代码几何体真实倒角、浇筑缝与装甲刻线。
 */
export function buildNormalMap(heightCanvas: HTMLCanvasElement, strength = 2.0): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const outCtx = out.getContext('2d')!;
  const dst = outCtx.createImageData(w, h);
  const d = dst.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    const i = (wy * w + wx) * 4;
    return (src[i]! * 0.299 + src[i + 1]! * 0.587 + src[i + 2]! * 0.114) / 255;
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);

  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTexture(canvas: HTMLCanvasElement, srgb = true, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 1. 博物馆级粗野主义清水混凝土建筑 PBR 贴图（克制精致的细浇筑缝 + 微型对拉孔 + 垂直雨水挂痕 + 层次感明暗色差）。
 * 彻底消除粗大波点圆孔与廉价瓷砖重复感。
 */
export function createBrutalistConcreteMaps(repeatX = 1, repeatY = 1, withPbrMaps = false): ProceduralPbrMaps {
  const size = 512;
  const rand = seededRand(10404);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [heightC, hCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];

  aCtx.fillStyle = '#8b97a4';
  aCtx.fillRect(0, 0, size, size);
  if (rCtx) {
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(0, 0, size, size);
  }
  if (hCtx) {
    hCtx.fillStyle = '#848484';
    hCtx.fillRect(0, 0, size, size);
  }

  // 大尺度冷灰清水浇筑模板分块（2×3 巨构比例，强化明暗层次与底部自然暗部 AO）
  const cols = 2;
  const rows = 3;
  const cw = size / cols;
  const rh = size / rows;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const shade = Math.round((rand() - 0.5) * 20);
      const base = 136 + shade - row * 7;
      const gx = col * cw;
      const gy = row * rh;

      const grad = aCtx.createLinearGradient(gx, gy, gx, gy + rh);
      grad.addColorStop(0, `rgb(${base + 4}, ${base + 10}, ${base + 17})`);
      grad.addColorStop(0.7, `rgb(${base - 5}, ${base}, ${base + 7})`);
      grad.addColorStop(1, `rgb(${base - 18}, ${base - 13}, ${base - 6})`);
      aCtx.fillStyle = grad;
      aCtx.fillRect(gx + 1.5, gy + 1.5, cw - 3, rh - 3);

      const roughV = Math.round(176 + (rand() - 0.5) * 34);
      if (rCtx) {
        rCtx.fillStyle = `rgb(${roughV},${roughV},${roughV})`;
        rCtx.fillRect(gx + 1.5, gy + 1.5, cw - 3, rh - 3);
      }

      // 细腻竖向冷凝水迹与风化斑驳
      for (let s = 0; s < 7; s += 1) {
        const sx = gx + 10 + rand() * (cw - 20);
        const sg = aCtx.createLinearGradient(sx, gy, sx, gy + rh);
        sg.addColorStop(0, 'rgba(30,40,52,0.16)');
        sg.addColorStop(0.45, 'rgba(30,40,52,0.04)');
        sg.addColorStop(1, 'rgba(30,40,52,0)');
        aCtx.fillStyle = sg;
        aCtx.fillRect(sx, gy + 2, 1.5 + rand() * 4.5, rh - 4);
      }

      // 精细克制的建筑模板微孔（半径仅 1.8px，贴近真实清水混凝土细节而非醒目黑斑）
      for (const [bx, by] of [
        [gx + 22, gy + 20],
        [gx + cw - 22, gy + 20],
        [gx + 22, gy + rh - 20],
        [gx + cw - 22, gy + rh - 20],
      ] as const) {
        aCtx.fillStyle = 'rgba(38,46,56,0.34)';
        aCtx.beginPath();
        aCtx.arc(bx, by, 1.8, 0, Math.PI * 2);
        aCtx.fill();
        if (hCtx) {
          hCtx.fillStyle = '#484848';
          hCtx.beginPath();
          hCtx.arc(bx, by, 2.0, 0, Math.PI * 2);
          hCtx.fill();
        }
      }
    }
  }

  // 轻量化漫画纸面矿砂颗粒（从 8000 次降到 900 次，保持颗粒质感同时大幅降低首屏 CPU 绘制耗时）
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand() > 0.5 ? 245 : 35;
    aCtx.fillStyle = `rgba(${v},${v},${v},0.055)`;
    aCtx.fillRect(x, y, 2.2, 2.2);
    if (hCtx) {
      hCtx.fillStyle = rand() > 0.5 ? 'rgba(215,215,215,0.1)' : 'rgba(55,55,55,0.1)';
      hCtx.fillRect(x, y, 2.2, 2.2);
    }
  }

  // 锐利漫画粗黑墨线浇筑板缝 + 漫画边角斜向阴影排线 + 顶缘赛璐璐高亮倒角，与角色粗墨线 100% 统一！
  aCtx.strokeStyle = 'rgba(11,15,22,0.88)';
  aCtx.lineWidth = 4;
  if (hCtx) {
    hCtx.strokeStyle = '#141414';
    hCtx.lineWidth = 4;
  }
  if (rCtx) {
    rCtx.strokeStyle = '#ebebeb';
    rCtx.lineWidth = 3;
  }
  for (let r = 0; r <= rows; r += 1) {
    const y = r * rh;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();
    if (hCtx) {
      hCtx.beginPath();
      hCtx.moveTo(0, y);
      hCtx.lineTo(size, y);
      hCtx.stroke();
    }
    if (rCtx) {
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      rCtx.lineTo(size, y);
      rCtx.stroke();
    }

    aCtx.fillStyle = 'rgba(255,244,224,0.34)';
    aCtx.fillRect(0, y + 2.5, size, 2.2);
  }
  for (let c = 0; c <= cols; c += 1) {
    const x = c * cw;
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, size);
    aCtx.stroke();
    if (hCtx) {
      hCtx.beginPath();
      hCtx.moveTo(x, 0);
      hCtx.lineTo(x, size);
      hCtx.stroke();
    }
  }
  // 手绘美漫式建筑面板角落斜线排线细节
  aCtx.strokeStyle = 'rgba(13, 18, 28, 0.36)';
  aCtx.lineWidth = 1.8;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const bx = col * cw + 12;
      const by = (row + 1) * rh - 14;
      for (let h = 0; h < 5; h += 1) {
        aCtx.beginPath();
        aCtx.moveTo(bx + h * 8, by);
        aCtx.lineTo(bx + h * 8 + 9, by - 12);
        aCtx.stroke();
      }
    }
  }

  const map = finalizeTexture(albedoC, true, repeatX, repeatY);
  if (!withPbrMaps || !roughC || !heightC) {
    return { map };
  }
  const roughnessMap = finalizeTexture(roughC, false, repeatX, repeatY);
  const normalMap = buildNormalMap(heightC, 1.9);
  normalMap.repeat.set(repeatX, repeatY);
  return { map, roughnessMap, normalMap };
}

/**
 * 2. 拉丝暗钛黑曜石装甲贴图（细密拉丝 + 装甲板缝 + 边缘微磨白高光）。
 */
export function createObsidianMetalMaps(repeatX = 1, repeatY = 1, withPbrMaps = false): ProceduralPbrMaps {
  const size = 512;
  const rand = seededRand(20991);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [heightC, hCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];

  aCtx.fillStyle = '#181e27';
  aCtx.fillRect(0, 0, size, size);
  if (rCtx) {
    rCtx.fillStyle = '#626262';
    rCtx.fillRect(0, 0, size, size);
  }
  if (hCtx) {
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, size, size);
  }

  for (let i = 0; i < 650; i += 1) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 24 + rand() * 120;
    const bright = rand() > 0.5;
    aCtx.fillStyle = bright ? 'rgba(185,212,235,0.04)' : 'rgba(4,7,11,0.11)';
    aCtx.fillRect(x, y, len, 1.3);
    if (rCtx) {
      rCtx.fillStyle = bright ? 'rgba(62,62,62,0.18)' : 'rgba(135,135,135,0.18)';
      rCtx.fillRect(x, y, len, 1.4);
    }
  }

  // 装甲斜切机械刻线 + 微亮边沿磨损
  aCtx.strokeStyle = 'rgba(5,8,12,0.88)';
  aCtx.lineWidth = 2.5;
  if (hCtx) {
    hCtx.strokeStyle = '#141414';
    hCtx.lineWidth = 3.5;
  }
  for (const y of [128, 256, 384]) {
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();
    if (hCtx) {
      hCtx.beginPath();
      hCtx.moveTo(0, y);
      hCtx.lineTo(size, y);
      hCtx.stroke();
    }

    aCtx.fillStyle = 'rgba(185,215,240,0.12)';
    aCtx.fillRect(0, y + 2, size, 1.2);
  }
  for (const x of [170, 342]) {
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, size);
    aCtx.stroke();
    if (hCtx) {
      hCtx.beginPath();
      hCtx.moveTo(x, 0);
      hCtx.lineTo(x, size);
      hCtx.stroke();
    }
  }

  const map = finalizeTexture(albedoC, true, repeatX, repeatY);
  if (!withPbrMaps || !roughC || !heightC) {
    return { map };
  }
  const roughnessMap = finalizeTexture(roughC, false, repeatX, repeatY);
  const normalMap = buildNormalMap(heightC, 1.9);
  normalMap.repeat.set(repeatX, repeatY);
  return { map, roughnessMap, normalMap };
}

/**
 * 3. SQ-00 离线工程班防电弧重工帆布/凯夫拉工装贴图（深海蓝织纹 + 缝线 + 磨损层次）。
 */
export function createEngineerFabricMaps(withPbrMaps = false): ProceduralPbrMaps {
  const size = 256;
  const rand = seededRand(77001);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [heightC, hCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];

  aCtx.fillStyle = '#203752';
  aCtx.fillRect(0, 0, size, size);
  if (rCtx) {
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fillRect(0, 0, size, size);
  }
  if (hCtx) {
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, size, size);
  }

  // 细密防撕裂格纹（Ripstop Kevlar weave）
  for (let y = 0; y < size; y += 8) {
    aCtx.fillStyle = 'rgba(255,255,255,0.035)';
    aCtx.fillRect(0, y, size, 1);
    if (hCtx) {
      hCtx.fillStyle = '#929292';
      hCtx.fillRect(0, y, size, 1);
    }
  }
  for (let x = 0; x < size; x += 8) {
    aCtx.fillStyle = 'rgba(0,0,0,0.065)';
    aCtx.fillRect(x, 0, 1, size);
    if (hCtx) {
      hCtx.fillStyle = '#6c6c6c';
      hCtx.fillRect(x, 0, 1, size);
    }
  }
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(130,175,220,0.05)' : 'rgba(8,14,22,0.08)';
    aCtx.fillRect(x, y, 2.2, 2.2);
  }

  // 工装双明线接缝
  aCtx.strokeStyle = 'rgba(10,18,28,0.65)';
  aCtx.lineWidth = 2.5;
  aCtx.strokeRect(12, 12, size - 24, size - 24);
  aCtx.setLineDash([4, 4]);
  aCtx.strokeStyle = 'rgba(240,186,62,0.34)';
  aCtx.lineWidth = 1.2;
  aCtx.strokeRect(16, 16, size - 32, size - 32);
  aCtx.setLineDash([]);

  const map = finalizeTexture(albedoC, true, 1, 1);
  if (!withPbrMaps || !roughC || !heightC) {
    return { map };
  }
  const roughnessMap = finalizeTexture(roughC, false, 1, 1);
  const normalMap = buildNormalMap(heightC, 1.4);
  return { map, roughnessMap, normalMap };
}

/**
 * 4. 瓷白 AI 精密装甲贴图（多段护甲微缝 + 哑光/高光分区 + 极简编号刻度）。
 */
export function createPorcelainArmorMaps(withPbrMaps = false): ProceduralPbrMaps {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [heightC, hCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];

  const grad = aCtx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#f3f7fb');
  grad.addColorStop(0.55, '#dfe7f0');
  grad.addColorStop(1, '#cad5e1');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  if (rCtx) {
    rCtx.fillStyle = '#363636';
    rCtx.fillRect(0, 0, size, size);
  }
  if (hCtx) {
    hCtx.fillStyle = '#929292';
    hCtx.fillRect(0, 0, size, size);
  }

  // 锐利精密深黑装甲缝与肩部散热格
  aCtx.strokeStyle = 'rgba(14,20,28,0.75)';
  aCtx.lineWidth = 2.4;
  aCtx.strokeRect(16, 16, size - 32, size - 32);
  aCtx.beginPath();
  aCtx.moveTo(16, size * 0.48);
  aCtx.lineTo(size - 16, size * 0.48);
  aCtx.moveTo(size * 0.5, 16);
  aCtx.lineTo(size * 0.5, size * 0.48);
  aCtx.stroke();

  // 细小红黑 AI 辨识条
  aCtx.fillStyle = '#d9283c';
  aCtx.fillRect(28, 28, 28, 5);
  aCtx.fillStyle = '#1b222c';
  aCtx.fillRect(62, 28, 12, 5);

  if (hCtx) {
    hCtx.strokeStyle = '#151515';
    hCtx.lineWidth = 3.5;
    hCtx.strokeRect(16, 16, size - 32, size - 32);
    hCtx.beginPath();
    hCtx.moveTo(16, size * 0.48);
    hCtx.lineTo(size - 16, size * 0.48);
    hCtx.moveTo(size * 0.5, 16);
    hCtx.lineTo(size * 0.5, size * 0.48);
    hCtx.stroke();
  }

  const map = finalizeTexture(albedoC, true);
  if (!withPbrMaps || !roughC || !heightC) {
    return { map };
  }
  const roughnessMap = finalizeTexture(roughC, false);
  const normalMap = buildNormalMap(heightC, 1.8);
  return { map, roughnessMap, normalMap };
}

/**
 * 5. 工业警示黄黑斜纹贴图（专用于 SQ-00 离线工程班电池背包与路旁焊装炮台，带有金属边缘磨损）。
 */
export function createEngineerHazardTexture(): THREE.CanvasTexture {
  const rand = seededRand(55211);
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#12161d';
  ctx.fillRect(0, 0, 256, 256);
  // 80-15-5 克制做旧工业琥珀金（高级重工质感，告别扎眼荧光柠檬黄）
  ctx.fillStyle = '#c88c22';
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-Math.PI / 4);
  for (let x = -320; x < 320; x += 48) {
    ctx.fillRect(x, -320, 22, 640);
  }
  ctx.restore();
  for (let i = 0; i < 220; i += 1) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(14,18,24,0.34)' : 'rgba(245,222,175,0.16)';
    ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 16, 1.3);
  }
  return finalizeTexture(c, true, 1, 1);
}

/**
 * 6. AI 警戒红黑斜纹贴图（用于走廊路障与激光发射座）。
 */
export function createHazardChevronTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#171c23';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#b42b38';
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(-Math.PI / 4);
  for (let x = -320; x < 320; x += 48) {
    ctx.fillRect(x, -320, 20, 640);
  }
  ctx.restore();
  return finalizeTexture(c, true, 1, 1);
}

/**
 * 7. 第 1 章物流枢纽高空龙门架标识牌贴图（SECTOR 01 // BAY 404），增强章节背景故事辨识度。
 */
export function createBaySignTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#131922';
  ctx.fillRect(0, 0, 512, 128);

  // 左侧安全橙色竖条与顶部细边线
  ctx.fillStyle = '#eb9c24';
  ctx.fillRect(10, 14, 12, 100);
  ctx.strokeStyle = 'rgba(180, 210, 232, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = '#e8f3fa';
  ctx.font = '900 42px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText('BAY-404 // HUB 01', 38, 52);

  ctx.fillStyle = '#f0a630';
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('OMNI LOGISTICS LOCKDOWN  >>>', 38, 96);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 8. 瑞士科幻极简高精度闸门底板贴图（顶部状态栏与底部战术说明；核心数字由独立防遮挡标牌层渲染，P1-13）。
 */
export function createGateTypographyTexture(
  _label: string,
  subLabel: string,
  isRed: boolean,
  isGold = false,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 384);
  ctx.clearRect(0, 0, 512, 384);

  ctx.fillStyle = isGold
    ? 'rgba(255, 224, 118, 0.56)'
    : isRed
      ? 'rgba(255, 118, 134, 0.38)'
      : 'rgba(130, 242, 255, 0.38)';
  ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    isGold ? 'OVERCLOCK // MAX' : isRed ? 'FIREWALL // SHOOT' : 'OVERRIDE // READY',
    32,
    40,
  );
  ctx.textAlign = 'right';
  ctx.fillText(isGold ? 'GOLD_404' : isRed ? 'LOCKED' : 'SQ-00_OK', 480, 40);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 28px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#080c14';
  ctx.strokeText(subLabel, 256, 292);
  ctx.fillStyle = isGold ? '#ffe894' : isRed ? '#ffd2d8' : '#d8fcff';
  ctx.fillText(subLabel, 256, 292);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 8b. 独立决策门数字漫画标牌贴图（高渲染优先级 + 决策窗内 depthTest=false，彻底杜绝爆烟/火花/敌尸遮挡关键门值，P1-13）。
 */
export function createGateDigitBadgeTexture(
  label: string,
  isRed: boolean,
  isGold = false,
  disguised = false,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 224);
  ctx.clearRect(0, 0, 512, 224);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 粗黑漫画外框 + 高反差实色暗底牌（允许门外围爆炸烟火正常爆发，同时锁死核心数字 100% 可读）
  ctx.fillStyle = '#080c14';
  ctx.beginPath();
  ctx.roundRect(22, 16, 474, 196, 28);
  ctx.fill();

  ctx.fillStyle = isGold
    ? 'rgba(42, 28, 6, 0.94)'
    : isRed
      ? 'rgba(44, 10, 18, 0.94)'
      : 'rgba(8, 28, 46, 0.94)';
  ctx.strokeStyle = isGold ? '#ffcf48' : isRed ? '#ff465c' : '#42eeff';
  ctx.lineWidth = 9;
  ctx.beginPath();
  if (disguised) {
    ctx.setLineDash([37, 16]);
    ctx.moveTo(16, 10);
    ctx.lineTo(420, 10);
    ctx.lineTo(490, 74);
    ctx.lineTo(490, 206);
    ctx.lineTo(16, 206);
    ctx.closePath();
  } else ctx.roundRect(16, 10, 474, 196, 26);
  ctx.fill();
  ctx.stroke();

  if (disguised) {
    ctx.setLineDash([]);
    ctx.font = '900 68px monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText('?', 472, 35);
  }
  const mainFontSize = label.length >= 4 ? 92 : label.length === 3 ? 132 : 162;
  ctx.font = `950 ${mainFontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "SF Pro Display", "Segoe UI", sans-serif`;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#080c14';
  ctx.fillText(label, 260, 118);
  ctx.strokeStyle = '#080c14';
  ctx.lineWidth = 22;
  ctx.strokeText(label, 253, 110);
  ctx.fillStyle = isGold ? '#ffe36e' : isRed ? '#ff9aa8' : '#b8faff';
  ctx.fillText(label, 253, 110);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(label, 253, 108);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 253, 108);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 9. 光学柔光斑与锐利星芒贴图。
 */
export function createSoftGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 126);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.3, midHex);
  g.addColorStop(0.68, 'rgba(0,0,0,0.06)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStarFlareTexture(coreHex: string, rayHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  const glow = ctx.createRadialGradient(128, 128, 4, 128, 128, 108);
  glow.addColorStop(0, coreHex);
  glow.addColorStop(0.3, rayHex);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 4; i += 1) {
    ctx.rotate(Math.PI / 4);
    const len = i % 2 === 0 ? 118 : 70;
    const width = i % 2 === 0 ? 10 : 5;
    const lg = ctx.createLinearGradient(-len, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, coreHex);
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(-len, -width * 0.5, len * 2, width);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 9B. 《打啪叽》同款手绘粗黑墨线 8 角漫画冲击星爆贴图（搭配 NormalBlending 呈现极度凌厉的漫画受击爆裂星！）
 */
export function createComicStarburstTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);

  const drawStar = (spikes: number, outerR: number, innerR: number, fill: string, stroke?: string, lw = 0) => {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const jitter = i % 2 === 0 ? (i % 4 === 0 ? 1.0 : 0.82) : 1.0;
      const r = (i % 2 === 0 ? outerR : innerR) * jitter;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke && lw > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'miter';
      ctx.stroke();
    }
  };

  // 外层亮白主爆裂星 + 粗黑漫画墨线轮廓（可被实例顶点色染成电青/金黄/炽红！）
  drawStar(8, 114, 42, '#fff4cf', '#0b0e14', 11);
  // 中层高光星芯
  drawStar(8, 72, 26, '#ffffff');
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 9C. 《打啪叽》同款手绘黑墨线赛璐璐烟雾/尘团贴图（磁浮压弯漂移尘云、击杀爆烟、核爆漫画云团！）
 */
export function createComicPuffTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  const puffs: Array<[number, number, number]> = [
    [128, 118, 62],
    [82, 134, 44],
    [176, 136, 42],
    [104, 86, 40],
    [154, 88, 38],
    [128, 152, 46],
  ];

  // 先画粗黑外轮廓，再填两阶赛璐璐明暗色块，确保云团合并成完整漫画剪影！
  ctx.fillStyle = '#0b0e14';
  for (const [x, y, r] of puffs) {
    ctx.beginPath();
    ctx.arc(x, y, r + 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#a4b4c6';
  for (const [x, y, r] of puffs) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f2f6fa';
  for (const [x, y, r] of puffs) {
    ctx.beginPath();
    ctx.arc(x - 5, y - 9, r * 0.84, 0, Math.PI * 2);
    ctx.fill();
  }

  // 漫画云团内部几笔锐利收口小墨弧
  ctx.strokeStyle = '#0b0e14';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(124, 134, 24, 0.2, 1.85);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 9D. 《打啪叽》同款手绘粗黑墨线尖刺冲击波环贴图（NormalBlending 渲染，彻底告别廉价半透明发光青圈！）
 */
export function createComicShockwaveTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);

  const spikes = 16;
  const drawSpikyRing = (outerR: number, midR: number, innerR: number, fill: string, stroke?: string, lw = 0) => {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? outerR : midR;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    for (let i = spikes * 2; i >= 0; i -= 1) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? innerR + 6 : innerR;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === spikes * 2) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill('evenodd');
    if (stroke && lw > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'miter';
      ctx.stroke();
    }
  };

  drawSpikyRing(120, 96, 78, '#ffffff', '#090c12', 7);

  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 + 0.14;
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = '#090c12';
    ctx.beginPath();
    ctx.moveTo(104, -4.5);
    ctx.lineTo(125, 0);
    ctx.lineTo(104, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(106, -2.1);
    ctx.lineTo(120, 0);
    ctx.lineTo(106, 2.1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 10. 高对比电影感演播室 HDR 环境贴图（强冷白窄条顶光 + 深炭暗影环境 + 暖金/电青两侧轮廓光）。
 * 拉开金属/铜缆/瓷白护甲与暗黑曜石的电影级高光反差，告别发灰塑料感。
 */
export function createSciFiStudioEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#070b11');

  // 窄条高反差冷白建筑天窗主光（拉出顶级硬表面倒角锐利高光线）
  const topStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 44),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 5.1, 5.6), side: THREE.DoubleSide }),
  );
  topStrip.position.set(0, 15, 0);
  topStrip.rotation.x = Math.PI / 2;
  envScene.add(topStrip);

  // 两侧偏暗钢蓝折光墙（保留暗部立体层次）
  for (const sx of [-16, 16]) {
    const sideWall = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.68, 0.82), side: THREE.DoubleSide }),
    );
    sideWall.position.set(sx, 4, 0);
    sideWall.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    envScene.add(sideWall);
  }

  // 远端猩红监视球反射光斑
  const redCore = new THREE.Mesh(
    new THREE.CircleGeometry(6, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.8, 0.25, 0.35), side: THREE.DoubleSide }),
  );
  redCore.position.set(0, 6, -22);
  envScene.add(redCore);

  // 前下暖琥珀 + 电蓝轮廓补光（突出工程班头盔、铜缆与炮台倒角）
  const cyanStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 3.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.5, 3.4), side: THREE.DoubleSide }),
  );
  cyanStrip.position.set(-7, 2.5, 16);
  cyanStrip.lookAt(0, 2, 0);
  envScene.add(cyanStrip);

  const amberStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 3.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 1.85, 0.32), side: THREE.DoubleSide }),
  );
  amberStrip.position.set(7, 2.8, 15);
  amberStrip.lookAt(0, 2, 0);
  envScene.add(amberStrip);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();
  return rt.texture;
}

/**
 * 11. 漫改高反差天窗光感背景渐变贴图：
 * 顶边与底边均自然收敛到深邃黑曜石 #111822（与 iOS Safari 单色安全锚点 100% 融合零色块！），
 * 中上段透出明朗暖阳琥珀与钢蓝交织的赛璐璐天窗大气层，彻底告别沉闷平灰感！
 */
export function createCorridorSkyTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#111822');
  g.addColorStop(0.06, '#1c2a3c');
  g.addColorStop(0.16, '#507294');
  g.addColorStop(0.25, '#c4bfb6');
  g.addColorStop(0.32, '#d2c8ba');
  g.addColorStop(0.48, '#d2c8ba');
  g.addColorStop(0.68, '#3d4c60');
  g.addColorStop(1.0, '#111822');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // 精确对齐透视地平线（y ≈ 0.292）的暖阳大气柔光，与哑光赛璐璐地板 uFogColor #d2c8ba 100% 融为一体！
  const sun = ctx.createRadialGradient(256, 165, 16, 256, 165, 220);
  sun.addColorStop(0, 'rgba(255, 236, 198, 0.34)');
  sun.addColorStop(0.55, 'rgba(216, 206, 190, 0.14)');
  sun.addColorStop(1, 'rgba(170, 190, 206, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 512, 512);

  // 远景工业巨构低对比空气透视剪影（巨型跨廊钢桁架、远端吊桥与塔楼轮廓，彻底打破“大片空白纯色雾墙”！）
  ctx.save();
  ctx.fillStyle = 'rgba(132, 128, 126, 0.3)';
  ctx.fillRect(156, 118, 34, 155);
  ctx.fillRect(322, 114, 34, 160);
  ctx.fillRect(198, 146, 24, 128);
  ctx.fillRect(290, 144, 24, 130);
  ctx.fillRect(130, 142, 252, 12);
  ctx.fillRect(145, 192, 222, 9);
  ctx.fillRect(160, 230, 192, 7);
  ctx.strokeStyle = 'rgba(110, 112, 120, 0.28)';
  ctx.lineWidth = 3;
  for (let x = 152; x <= 336; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 144);
    ctx.lineTo(x + 26, 192);
    ctx.moveTo(x + 26, 144);
    ctx.lineTo(x, 192);
    ctx.stroke();
  }
  const haze = ctx.createLinearGradient(0, 185, 0, 285);
  haze.addColorStop(0, 'rgba(210, 200, 186, 0.08)');
  haze.addColorStop(0.65, 'rgba(210, 200, 186, 0.45)');
  haze.addColorStop(1, 'rgba(210, 200, 186, 0.85)');
  ctx.fillStyle = haze;
  ctx.fillRect(120, 185, 272, 100);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 12. 预烘焙潮湿黑曜石水洼与微颗粒四通道贴图（256×256，启动一次性生成）：
 * 取代片元着色器内每像素 12 层实时 FBM 数学噪声循环，在 iPhone 17 iOS Safari 上片段填充提速 ~6 倍！
 * R: 平滑无缝水洼湿度；G/B: 微颗粒法线扰动 XY；A: 局部微磨砂纹理。
 */
export function createWetFloorNoiseTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(88404);
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // 生成可无缝平铺的低频格点值表
  const gridN = 8;
  const g1 = new Float32Array(gridN * gridN);
  const g2 = new Float32Array(16 * 16);
  for (let i = 0; i < g1.length; i += 1) g1[i] = rand();
  for (let i = 0; i < g2.length; i += 1) g2[i] = rand();

  const sampleTile = (arr: Float32Array, n: number, u: number, v: number): number => {
    const fx = u * n;
    const fy = v * n;
    const x0 = Math.floor(fx) % n;
    const y0 = Math.floor(fy) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = arr[y0 * n + x0]!;
    const b = arr[y0 * n + x1]!;
    const c0 = arr[y1 * n + x0]!;
    const d0 = arr[y1 * n + x1]!;
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c0 * (1 - sx) + d0 * sx) * sy;
  };

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const puddle = sampleTile(g1, gridN, u, v) * 0.65 + sampleTile(g2, 16, u, v) * 0.35;
      const grainX = rand() * 0.55 + sampleTile(g2, 16, (u + 0.37) % 1, (v + 0.19) % 1) * 0.45;
      const grainY = rand() * 0.55 + sampleTile(g2, 16, (u + 0.71) % 1, (v + 0.63) % 1) * 0.45;
      const wear = Math.abs(Math.sin(u * Math.PI * 6 + puddle * 2.5)) * 0.5 + 0.5;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round(Math.min(1, Math.max(0, puddle)) * 255);
      d[idx + 1] = Math.round(Math.min(1, Math.max(0, grainX)) * 255);
      d[idx + 2] = Math.round(Math.min(1, Math.max(0, grainY)) * 255);
      d[idx + 3] = Math.round(Math.min(1, Math.max(0, wear)) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * 13. 预烘焙全息玻璃蛛网裂纹与弹着点冲裂贴图（512×384，启动一次性绘制）：
 * 取代片元着色器内每像素 18 次 Voronoi 嵌套循环，画质更锐利精细且移动端性能暴涨 ~7 倍！
 * R: 锐利裂纹强度；G: 弹着中心电蓝辐射晕；B: 碎裂块微弱折射反差。
 */
export function createVoronoiCrackTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 384;
  const rand = seededRand(66404);
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);

  const hubs: Array<[number, number, number]> = [
    [w * 0.22, h * 0.26, 1.0],
    [w * 0.78, h * 0.72, 0.92],
  ];

  // G 通道：弹着点核心热能辉晕
  ctx.globalCompositeOperation = 'lighter';
  for (const [hx, hy, power] of hubs) {
    const g = ctx.createRadialGradient(hx, hy, 4, hx, hy, 150);
    g.addColorStop(0.0, `rgba(0, ${Math.round(255 * power)}, 90, 1)`);
    g.addColorStop(0.32, `rgba(0, ${Math.round(140 * power)}, 40, 1)`);
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // R 通道：高锐度放射状主裂纹 + 蜘蛛网同心折裂环
  for (const [hx, hy] of hubs) {
    const rayCount = 13;
    const angles: number[] = [];
    for (let i = 0; i < rayCount; i += 1) {
      angles.push((i / rayCount) * Math.PI * 2 + (rand() - 0.5) * 0.28);
    }

    for (const ang of angles) {
      const len = 75 + rand() * 145;
      let px = hx;
      let py = hy;
      ctx.strokeStyle = 'rgba(255, 55, 35, 0.95)';
      ctx.lineWidth = 1.6 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(px, py);
      const segs = 5;
      for (let s = 1; s <= segs; s += 1) {
        const t = s / segs;
        const j = (rand() - 0.5) * 18 * t;
        const nx = hx + Math.cos(ang) * len * t - Math.sin(ang) * j;
        const ny = hy + Math.sin(ang) * len * t + Math.cos(ang) * j;
        ctx.lineTo(nx, ny);
        px = nx;
        py = ny;
      }
      ctx.stroke();
    }

    // 蜘蛛网横切折裂环
    for (const r of [28, 56, 92, 132]) {
      ctx.strokeStyle = r < 70 ? 'rgba(245, 70, 20, 0.85)' : 'rgba(170, 20, 10, 0.58)';
      ctx.lineWidth = r < 70 ? 1.5 : 1.0;
      ctx.beginPath();
      for (let i = 0; i <= angles.length; i += 1) {
        const a = angles[i % angles.length]!;
        const rr = r * (0.84 + rand() * 0.32);
        const x = hx + Math.cos(a) * rr;
        const y = hy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * 14. 《打啪叽》同款手绘粗墨线立体碎砖弹坑贴图（256×256）：
 * 明亮崩裂碎砖边沿 + 粗黑折线裂纹蛛网 + 立体深坑阴影 + 炽黄余烬缝，彻底告别扁平泥巴色脏污贴图！
 */
export function createScorchCraterTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(44901);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const drawPoly = (cx: number, cy: number, rBase: number, pts: number, fill: string, stroke?: string, lw = 0) => {
    ctx.beginPath();
    for (let i = 0; i < pts; i += 1) {
      const a = (i / pts) * Math.PI * 2;
      const r = rBase * (0.76 + rand() * 0.36);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke && lw > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'miter';
      ctx.stroke();
    }
  };

  // 1) 粗黑折线放射状漫画碎砖裂纹（先画在底层向外延伸）
  for (let i = 0; i < 11; i += 1) {
    const a = (i / 11) * Math.PI * 2 + (rand() - 0.5) * 0.24;
    const len = 72 + rand() * 48;
    const mx = 128 + Math.cos(a + 0.12) * len * 0.54;
    const my = 128 + Math.sin(a + 0.12) * len * 0.54;
    const ex = 128 + Math.cos(a - 0.08) * len;
    const ey = 128 + Math.sin(a - 0.08) * len;

    ctx.strokeStyle = '#090c14';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(mx, my);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  // 2) 外圈翘起的浅灰白崩裂混凝土碎块（强反差立体感！）
  drawPoly(128, 128, 64, 10, '#a8b2be', '#090c14', 6);
  // 3) 内部立体深靛黑塌陷坑洞 + 亮橙余烬芯
  drawPoly(128, 132, 46, 9, '#141c2c', '#090c14', 5);
  drawPoly(128, 130, 22, 7, '#ff9f2e', '#090c14', 3.5);
  drawPoly(128, 129, 10, 6, '#fff2b0');

  // 4) 周围崩飞出来的 8 块粗黑描边小碎石块（《打啪叽》裂砖灵魂细节！）
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + rand() * 0.45;
    const dist = 76 + rand() * 34;
    const sx = 128 + Math.cos(a) * dist;
    const sy = 128 + Math.sin(a) * dist;
    drawPoly(sx, sy, 6 + rand() * 7, 5, i % 2 === 0 ? '#cad2dc' : '#7b8796', '#090c14', 3.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 15. 走廊低空流动冷雾柔云贴图（营造 INSIDE / Control 级空气纵深感）。
 */
export function createGroundMistTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(33108);
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 14; i += 1) {
    const x = 44 + rand() * 168;
    const y = 44 + rand() * 168;
    const r = 46 + rand() * 68;
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, 'rgba(172, 198, 218, 0.24)');
    g.addColorStop(0.55, 'rgba(145, 174, 196, 0.09)');
    g.addColorStop(1, 'rgba(145, 174, 196, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 16. 专属高精程序化 AI 瓷白装甲刻线贴图套装（512×512 Albedo + Roughness + Normal + Emissive）：
 * 为「404 履带清算机」先锋 Boss 与机械蜘蛛提供装甲板缝、六角铆钉、深钛散热百叶、暗部旧化 AO 与微发光猩红散热缝，
 * 零额外 DrawCall 即可让纯代码硬表面模型跳升至高精雕刻质感！
 */
export interface BossArmorPbrMaps extends ProceduralPbrMaps {
  emissiveMap: THREE.CanvasTexture;
}

export function createBossArmorMaps(withPbrMaps = false): BossArmorPbrMaps {
  const size = 512;
  const rand = seededRand(404991);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [heightC, hCtx] = withPbrMaps ? makeCanvas(size, size) : [null, null];
  const [emissiveC, eCtx] = makeCanvas(size, size);

  // 哑光冷瓷白基底 + 底部机械缝隙微暗 AO 渐变
  const baseGrad = aCtx.createLinearGradient(0, 0, 0, size);
  baseGrad.addColorStop(0, '#e8eef4');
  baseGrad.addColorStop(0.55, '#d5dee8');
  baseGrad.addColorStop(1, '#98a6b5');
  aCtx.fillStyle = baseGrad;
  aCtx.fillRect(0, 0, size, size);

  if (rCtx) {
    rCtx.fillStyle = '#525252';
    rCtx.fillRect(0, 0, size, size);
  }
  if (hCtx) {
    hCtx.fillStyle = '#848484';
    hCtx.fillRect(0, 0, size, size);
  }
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // 微妙陶瓷涂层微噪点与机械油渍划痕
  for (let i = 0; i < 480; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 4 + rand() * 34;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(20,30,42,0.055)';
    aCtx.fillRect(x, y, w, 1.5);
  }

  // 分块装甲压缝（几何斜切 + 双层高光/暗槽立体刻线）
  const drawSeam = (x1: number, y1: number, x2: number, y2: number, width = 3) => {
    aCtx.strokeStyle = 'rgba(22, 30, 42, 0.85)';
    aCtx.lineWidth = width;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x2, y2);
    aCtx.stroke();

    aCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    aCtx.lineWidth = 1.2;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1 + width * 0.65);
    aCtx.lineTo(x2, y2 + width * 0.65);
    aCtx.stroke();

    if (hCtx) {
      hCtx.strokeStyle = '#181818';
      hCtx.lineWidth = width + 1.5;
      hCtx.beginPath();
      hCtx.moveTo(x1, y1);
      hCtx.lineTo(x2, y2);
      hCtx.stroke();
    }

    if (rCtx) {
      rCtx.strokeStyle = '#d4d4d4';
      rCtx.lineWidth = width + 2;
      rCtx.beginPath();
      rCtx.moveTo(x1, y1);
      rCtx.lineTo(x2, y2);
      rCtx.stroke();
    }
  };

  drawSeam(0, 128, size, 128, 3.5);
  drawSeam(0, 344, size, 344, 3.5);
  drawSeam(168, 0, 168, size, 3);
  drawSeam(344, 0, 344, size, 3);
  drawSeam(0, 64, 96, 128, 2.5);
  drawSeam(size, 64, size - 96, 128, 2.5);
  drawSeam(168, 240, 344, 240, 2.5);

  // 深暗钛色装甲嵌板与百叶散热栅格
  const drawVent = (vx: number, vy: number, vw: number, vh: number, glow = false) => {
    aCtx.fillStyle = '#1e2733';
    aCtx.fillRect(vx, vy, vw, vh);
    if (hCtx) {
      hCtx.fillStyle = '#242424';
      hCtx.fillRect(vx, vy, vw, vh);
    }
    if (rCtx) {
      rCtx.fillStyle = '#b0b0b0';
      rCtx.fillRect(vx, vy, vw, vh);
    }
    for (let sy = vy + 6; sy < vy + vh - 4; sy += 9) {
      aCtx.fillStyle = glow ? '#ff3a52' : '#0b1017';
      aCtx.fillRect(vx + 5, sy, vw - 10, 3.5);
      if (hCtx) {
        hCtx.fillStyle = '#080808';
        hCtx.fillRect(vx + 5, sy, vw - 10, 4);
      }
      if (glow) {
        eCtx.fillStyle = '#ff2640';
        eCtx.fillRect(vx + 6, sy, vw - 12, 3);
      }
    }
  };
  drawVent(26, 154, 114, 72, true);
  drawVent(372, 154, 114, 72, true);
  drawVent(194, 368, 124, 58, false);

  // 工业微铆钉与警示红条纹饰件
  aCtx.fillStyle = '#536273';
  if (hCtx) hCtx.fillStyle = '#d6d6d6';
  for (const [rx, ry] of [
    [18, 18], [150, 18], [186, 18], [326, 18], [362, 18], [494, 18],
    [18, 112], [150, 112], [186, 112], [326, 112], [362, 112], [494, 112],
    [18, 328], [150, 328], [362, 328], [494, 328],
    [18, 492], [150, 492], [362, 492], [494, 492],
  ] as const) {
    aCtx.beginPath();
    aCtx.arc(rx, ry, 4.2, 0, Math.PI * 2);
    aCtx.fill();
    if (hCtx) {
      hCtx.beginPath();
      hCtx.arc(rx, ry, 4.2, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  // 锐利 OMNI-404 工业喷涂编码与猩红饰条
  aCtx.fillStyle = '#d82038';
  aCtx.fillRect(190, 152, 132, 12);
  eCtx.fillStyle = '#881224';
  eCtx.fillRect(190, 154, 132, 8);
  aCtx.fillStyle = 'rgba(22, 32, 44, 0.78)';
  aCtx.font = '900 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  aCtx.textAlign = 'center';
  aCtx.fillText('OMNI-404', 256, 206);
  aCtx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  aCtx.fillStyle = 'rgba(200, 32, 52, 0.85)';
  aCtx.fillText('CLASS-IV ENFORCER', 256, 228);

  const map = finalizeTexture(albedoC, true, 1, 1);
  const emissiveMap = finalizeTexture(emissiveC, true, 1, 1);
  if (!withPbrMaps || !roughC || !heightC) {
    return { map, emissiveMap };
  }
  const roughnessMap = finalizeTexture(roughC, false, 1, 1);
  const normalMap = buildNormalMap(heightC, 2.6);
  return { map, roughnessMap, normalMap, emissiveMap };
}

export type IndustrialSurface = 'concrete' | 'steel' | 'armor' | 'louver' | 'tread' | 'scale' | 'stripe';

/** 灰度细节与底漆相乘。使用原始像素，离线测试与 WebGL 走相同的生成路径。 */
export function createIndustrialTexture(surface: IndustrialSurface): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const random = seededRand(404);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = Math.min(x, size - 1 - x);
      const v = Math.min(y, size - 1 - y);
      const edge = Math.min(u, v);
      const rivet = Math.hypot(u - 9, v - 9);
      let shade = 236;
      switch (surface) {
        case 'concrete': {
          const hole = Math.hypot(u - 22, v - 26);
          shade = hole < 2.4 ? 115 : hole < 4 ? 205 : edge < 1 ? 172 : 238 + random() * 16;
          break;
        }
        case 'armor': {
          const seam = Math.min(edge, Math.abs(u + v - 22), v < 13 ? Math.abs(u - 37) : size);
          shade = seam < 1 ? 144 : seam < 2 ? 210 : seam < 4 ? 255 : 247;
          break;
        }
        case 'steel':
          shade = edge < 2 ? 123 : edge === 2 ? 255 : rivet < 2.6 ? 252 : rivet < 4 ? 105 : 230 + random() * 12;
          break;
        case 'louver': {
          const slat = y % 16;
          shade = u < 6 ? 181 : slat < 4 ? 72 : slat < 7 ? 255 : 218 - (slat - 7) * 9;
          break;
        }
        case 'tread':
        case 'scale': {
          const dx = x % 16 - 8;
          const dy = y % 16 - 8;
          const ridge = Math.abs(dx + (((x >> 4) + (y >> 4)) % 2 ? dy : -dy));
          const tread = ridge < 2 && Math.abs(dx) < 5 ? 255 : 221;
          shade = surface === 'tread' ? tread : edge < 2 || rivet < 3 ? 82 : edge < 5 ? 243 : tread - 32;
          break;
        }
        case 'stripe':
          shade = ((x + (y >> 1)) % 32) < 16 ? 35 : 255;
          break;
      }
      pixels.set([shade, shade, shade, 255], (y * size + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(pixels, size, size);
  tex.name = surface;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** 窄铭牌用固定字形，避免依赖系统字体和浏览器 Canvas。 */
export function createIndustrialSign(label: 'GATE-404' | 'MANUAL') {
  const glyphs: Record<string, string> = {
    G: 'f88b9f', A: '699f99', T: 'f66666', E: 'f8e88f', '-': '000f00', '4': '99f111',
    '0': '699996', M: '9ff999', N: '9ddbb9', U: '999996', L: '88888f',
  };
  const w = label.length * 5 + 3;
  const data = new Uint8Array(w * 10 * 4);
  const light = label === 'MANUAL';
  for (let y = 0; y < 10; ++y) {
    for (let x = 0; x < w; ++x) {
      const glyph = glyphs[label[Math.floor((x - 2) / 5)]];
      const bit = (x - 2) % 5;
      const ink = glyph && bit < 4 && (parseInt(glyph[7 - y], 16) & (8 >> bit));
      const paper = light ? [246, 215, 152] : [229, 245, 255];
      data.set([...(Boolean(ink) === light ? [32, 46, 63] : paper), 255], (w * y + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, w, 10);
  tex.name = label;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
