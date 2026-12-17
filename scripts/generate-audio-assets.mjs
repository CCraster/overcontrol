import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * OVERCONTROL v0.4.0 离线母带级音频资产生成器（Node.js Float32 DSP -> FFmpeg AAC .m4a）
 * - 三套可无缝循环的 Industrial Funk 配乐（圆形环绕混响 + 精确循环时长导出至 src/audio/bgmTiming.ts）
 * - 23 条差异化母带打击/武器/机关/结算 SFX，彻底覆盖 5 种武器与全部核心事件
 */

const SR = 44100;
const OUT_DIR = join(process.cwd(), 'public', 'audio');
const TIMING_OUT = join(process.cwd(), 'src', 'audio', 'bgmTiming.ts');
mkdirSync(OUT_DIR, { recursive: true });

function findFfmpeg() {
  for (const cand of [
    process.env.OVERCONTROL_FFMPEG,
    'ffmpeg',
  ].filter(Boolean)) {
    try {
      execFileSync(cand, ['-version'], { stdio: 'ignore' });
      return cand;
    } catch {
      // try next
    }
  }
  throw new Error('ffmpeg not found');
}

const FFMPEG = findFfmpeg();

// 确定性噪声发生器，确保每次重新生成音质一致
let rngState = 0x51a7c0de;
function rand() {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
}

function softClip(x, drive = 1.6) {
  return Math.tanh(x * drive) / Math.tanh(drive);
}

function createStereo(sec) {
  const n = Math.round(sec * SR);
  return { n, sec: n / SR, l: new Float32Array(n), r: new Float32Array(n) };
}

function addSample(buf, idx, val, pan = 0, wrap = false) {
  let pos = idx;
  if (wrap) {
    pos = ((idx % buf.n) + buf.n) % buf.n;
  } else if (pos < 0 || pos >= buf.n) {
    return;
  }
  const lg = Math.cos(((pan + 1) * Math.PI) / 4);
  const rg = Math.sin(((pan + 1) * Math.PI) / 4);
  buf.l[pos] += val * lg;
  buf.r[pos] += val * rg;
}

// 扎实次低频 Punch Kick（含瞬态点击 + 滑落 Sub + 饱和）
function addPunchKick(buf, startSec, amp = 0.9, pitchTop = 158, pitchBot = 45, dur = 0.24, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(dur * SR);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const freq = pitchBot + (pitchTop - pitchBot) * Math.exp(-t * 34);
    phase += (2 * Math.PI * freq) / SR;
    const env = Math.exp(-t * 11.5) * (1 - Math.exp(-t * 950));
    const click = Math.exp(-t * 230) * (0.48 * Math.sin(2 * Math.PI * 1950 * t) + 0.32 * rand());
    const sig = softClip((Math.sin(phase) * 0.92 + click) * env, 2.25) * amp;
    addSample(buf, s0 + i, sig, 0, wrap);
  }
}

// 脆爽 Funk Snare / Rim Clap
function addCrispSnare(buf, startSec, amp = 0.74, pan = 0, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(0.2 * SR);
  let lp = 0;
  let hpPrev = 0;
  let hpOut = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const bodyFreq = 192 + 98 * Math.exp(-t * 42);
    const body = Math.sin(2 * Math.PI * bodyFreq * t) * Math.exp(-t * 22) * 0.68;
    const rawN = rand();
    hpOut = 0.78 * (hpOut + rawN - hpPrev);
    hpPrev = rawN;
    lp = lp * 0.64 + hpOut * 0.36;
    const snap = lp * Math.exp(-t * 18) * 1.18;
    const clap = Math.abs(t - 0.011) < 0.008 ? rawN * 0.45 : 0;
    const sig = softClip((body + snap + clap) * 1.16, 1.9) * amp;
    addSample(buf, s0 + i, sig, pan, wrap);
  }
}

// 亮脆十六分音符 Hi-Hat
function addHiHat(buf, startSec, amp = 0.24, open = false, pan = 0.2, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const dur = open ? 0.2 : 0.055;
  const len = Math.floor(dur * SR);
  let prev = 0;
  let hp = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const metal =
      Math.sin(2 * Math.PI * 5240 * t) * 0.25 +
      Math.sin(2 * Math.PI * 7620 * t) * 0.25 +
      rand() * 0.75;
    hp = 0.85 * (hp + metal - prev);
    prev = metal;
    const env = Math.exp(-t * (open ? 14 : 58));
    addSample(buf, s0 + i, hp * env * amp, pan, wrap);
  }
}

// 弹性 Slap Funk Bass
function addSlapBass(buf, startSec, freq, dur, amp = 0.56, slap = false, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(dur * SR);
  let lp = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const attack = Math.min(1, t / 0.006);
    const release = Math.min(1, (dur - t) / 0.025);
    const env = attack * release * (0.45 + 0.55 * Math.exp(-t * 6.5));
    const saw = ((freq * t) % 1) * 2 - 1;
    const sub = Math.sin(2 * Math.PI * freq * t);
    const overtone = Math.sin(2 * Math.PI * freq * 3 * t) * Math.exp(-t * 18) * (slap ? 0.65 : 0.2);
    const raw = sub * 0.62 + saw * 0.36 + overtone;
    const cut = slap ? 0.35 + 0.45 * Math.exp(-t * 22) : 0.16 + 0.16 * Math.exp(-t * 12);
    lp = lp + cut * (raw - lp);
    addSample(buf, s0 + i, softClip(lp * 1.4, 1.8) * env * amp, -0.06, wrap);
  }
}

// 温暖复古 Rhodes / 切音和弦
function addFunkChord(buf, startSec, freqs, dur, amp = 0.22, pan = 0.18, percussive = true, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(dur * SR);
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const attack = Math.min(1, t / 0.008);
    const env = attack * Math.exp(-t * (percussive ? 9.5 : 2.7)) * Math.min(1, (dur - t) / 0.02);
    let sum = 0;
    for (let k = 0; k < freqs.length; k += 1) {
      const f = freqs[k];
      sum += Math.sin(2 * Math.PI * f * t) * 0.72 + Math.sin(2 * Math.PI * f * 2 * t) * 0.24 * Math.exp(-t * 14);
    }
    const sig = (sum / freqs.length) * env * amp;
    addSample(buf, s0 + i, sig, pan, wrap);
  }
}

// 抓耳铜管/复古合成器主旋律 Lead（赋予 Hi-Fi Rush 式的记忆点 Hook）
function addFunkLead(buf, startSec, freq, dur, amp = 0.22, pan = 0.12, bright = 1.0, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(dur * SR);
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.6 * t) * Math.min(1, t / 0.08);
    const f = freq * vib;
    phase += (2 * Math.PI * f) / SR;
    const saw = (((f * t) % 1) * 2 - 1) * 0.55;
    const sq = Math.sin(phase) >= 0 ? 0.35 : -0.35;
    const tri = Math.sin(phase) * 0.5;
    const raw = saw + sq * 0.5 + tri;
    const cut = Math.min(0.65, (0.14 + 0.34 * Math.exp(-t * 9)) * bright);
    lp = lp + cut * (raw - lp);
    const attack = Math.min(1, t / 0.009);
    const release = Math.min(1, (dur - t) / 0.028);
    const env = attack * release * (0.62 + 0.38 * Math.exp(-t * 4.5));
    addSample(buf, s0 + i, softClip(lp * 1.35, 1.6) * env * amp, pan, wrap);
  }
}

// 工业金属清脆敲击
function addMetalClink(buf, startSec, baseFreq = 1120, amp = 0.28, pan = -0.3, wrap = false) {
  const s0 = Math.floor(startSec * SR);
  const len = Math.floor(0.14 * SR);
  const ratios = [1, 1.47, 2.13, 3.09];
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    let sum = 0;
    for (let k = 0; k < ratios.length; k += 1) {
      sum += Math.sin(2 * Math.PI * baseFreq * ratios[k] * t) * Math.exp(-t * (18 + k * 9));
    }
    addSample(buf, s0 + i, (sum / ratios.length) * amp, pan, wrap);
  }
}

// 立体声短混响/延迟：BGM 启用 loopWrap=true 环绕回卷，彻底消除循环边界断层
function applyStudioSpace(buf, wet = 0.18, delaySec = 0.068, loopWrap = false) {
  const d1 = Math.floor(delaySec * SR);
  const d2 = Math.floor(delaySec * 1.43 * SR);
  if (loopWrap) {
    const srcL = Float32Array.from(buf.l);
    const srcR = Float32Array.from(buf.r);
    for (let i = 0; i < buf.n; i += 1) {
      const i1 = (i - d1 + buf.n) % buf.n;
      const i2 = (i - d2 + buf.n) % buf.n;
      buf.l[i] += srcR[i1] * wet * 0.65 + srcL[i2] * wet * 0.35;
      buf.r[i] += srcL[i1] * wet * 0.65 + srcR[i2] * wet * 0.35;
    }
    return;
  }
  for (let i = d2; i < buf.n; i += 1) {
    buf.l[i] += buf.r[i - d1] * wet * 0.65 + buf.l[i - d2] * wet * 0.35;
    buf.r[i] += buf.l[i - d1] * wet * 0.65 + buf.r[i - d2] * wet * 0.35;
  }
}

function encodeM4a(buf, name, bitrate = '128k', loopPadSec = 0) {
  const wavPath = join(OUT_DIR, `.__tmp_${name}.wav`);
  const outPath = join(OUT_DIR, `${name}.m4a`);

  let peak = 0.001;
  for (let i = 0; i < buf.n; i += 1) {
    peak = Math.max(peak, Math.abs(buf.l[i]), Math.abs(buf.r[i]));
  }
  const scale = Math.min(1.0, 0.84 / peak);

  // 对无缝循环 BGM 在尾部追加 120ms 开头回卷样本，确保 AAC 尾部块边界处绝不衰减成静音！
  const padSamples = Math.round(loopPadSec * SR);
  const totalSamples = buf.n + padSamples;
  const dataBytes = totalSamples * 4;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);

  const pcm = Buffer.allocUnsafe(dataBytes);
  for (let i = 0; i < totalSamples; i += 1) {
    const srcIdx = i < buf.n ? i : i % buf.n;
    // -1.8 dBTP 保守上限 + 下游 FFmpeg 真峰值限幅，彻底杜绝 AAC 编码后出现 > -1.0 dBTP 的采样间过冲
    const lv = softClip(buf.l[srcIdx] * scale * 0.96, 1.2) * 0.78;
    const rv = softClip(buf.r[srcIdx] * scale * 0.96, 1.2) * 0.78;
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, lv)) * 32767), i * 4);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, rv)) * 32767), i * 4 + 2);
  }
  writeFileSync(wavPath, Buffer.concat([header, pcm]));

  // 迭代真峰值校验编码：确保每条 BGM 与 SFX 解码后真峰值严格 <= -1.0 dBTP（消除电弧/脉冲类 AAC 采样间过冲）
  const isSfx = name.startsWith('sfx_');
  const ceilings = isSfx ? [0.72, 0.56, 0.44, 0.34, 0.26, 0.20] : [0.78, 0.66, 0.56, 0.48, 0.40];
  for (let attempt = 0; attempt < ceilings.length; attempt += 1) {
    const ceiling = ceilings[attempt];
    const af = isSfx
      ? `lowpass=f=12600,alimiter=limit=${ceiling}:attack=1:release=35:level=false`
      : `alimiter=limit=${ceiling}:attack=2:release=45:level=false`;
    execFileSync(
      FFMPEG,
      ['-y', '-loglevel', 'error', '-i', wavPath, '-af', af, '-c:a', 'aac', '-strict', '-2', '-b:a', bitrate, '-movflags', '+faststart', outPath],
      { stdio: 'inherit' },
    );
    const probe = spawnSync(
      FFMPEG,
      ['-hide_banner', '-i', outPath, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json', '-f', 'null', '-'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const match = (probe.stderr || '').match(/"input_tp"\s*:\s*"([^"]+)"/);
    const tp = match ? Number(match[1]) : Number.NaN;
    if (Number.isFinite(tp) && tp <= -1.05) {
      break;
    }
    if (attempt === ceilings.length - 1 && Number.isFinite(tp) && tp > -1.0) {
      // 兜底：若 AAC 编码仍有微弱过冲，按实测超标量再衰减 1.5 dB 重编码
      const dropDb = -(tp + 1.5).toFixed(2);
      execFileSync(
        FFMPEG,
        ['-y', '-loglevel', 'error', '-i', wavPath, '-af', `${af},volume=${dropDb}dB`, '-c:a', 'aac', '-strict', '-2', '-b:a', bitrate, '-movflags', '+faststart', outPath],
        { stdio: 'inherit' },
      );
    }
  }
  unlinkSync(wavPath);
  return outPath;
}

// =========================================================================
// 1. 三套真正无缝循环的 Industrial Funk 律动配乐（带记忆点主旋律 + A/B 段落变奏）
// =========================================================================
function buildBgmRun() {
  const bpm = 120;
  const beat = 60 / bpm; // 0.5s
  const step = beat / 4; // 0.125s
  const bars = 16; // 32.000s 完整 A/B 双段循环
  const totalSec = bars * 4 * beat;
  const buf = createStereo(totalSec);

  const prog = [
    { root: 82.41, chord: [329.63, 392.0, 493.88, 587.33, 659.25] }, // Em9
    { root: 65.41, chord: [261.63, 329.63, 392.0, 493.88] }, // Cmaj7
    { root: 55.0, chord: [220.0, 261.63, 329.63, 493.88] }, // Am9
    { root: 61.74, chord: [246.94, 311.13, 392.0, 440.0] }, // B7#9
  ];

  // E 小调五声/布鲁斯工业 Funk 主旋律 Hook（A 段轻快切分，B 段高八度爆发）
  const hookA = [
    [0, 659.25, 1.8],
    [3, 783.99, 1.4],
    [6, 880.0, 1.8],
    [10, 783.99, 1.6],
    [13, 659.25, 2.0],
  ];
  const hookB = [
    [0, 987.77, 1.6],
    [2, 880.0, 1.4],
    [4, 783.99, 2.0],
    [8, 987.77, 1.8],
    [11, 1174.66, 2.2],
    [14, 987.77, 1.6],
  ];

  const totalSteps = bars * 16;
  for (let s = 0; s < totalSteps; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isSectionB = bar >= 8;
    const p = prog[bar % prog.length];

    // Funk 切分底鼓
    if (inBar === 0 || inBar === 6 || inBar === 10 || (bar % 2 === 1 && inBar === 14)) {
      addPunchKick(buf, t, isSectionB ? 0.88 : 0.84, 158, 45, 0.24, true);
    }
    // 2、4 拍脆爽军鼓 + 段落过渡花鼓
    if (inBar === 4 || inBar === 12) {
      addCrispSnare(buf, t, 0.74, s % 2 === 0 ? -0.05 : 0.05, true);
    } else if ((bar === 7 || bar === 15) && (inBar === 13 || inBar === 14 || inBar === 15)) {
      addCrispSnare(buf, t, 0.42 + (inBar - 13) * 0.14, (inBar - 14) * 0.25, true);
    } else if (inBar === 15 && bar % 2 === 1) {
      addCrispSnare(buf, t, 0.28, 0.12, true);
    }

    // 十六分音符踩镲
    if (inBar % 2 === 0) {
      addHiHat(buf, t, inBar % 4 === 0 ? 0.21 : 0.13, inBar === 14, 0.22, true);
    } else if (inBar === 7 || inBar === 11 || (isSectionB && inBar === 3)) {
      addHiHat(buf, t, 0.11, false, -0.22, true);
    }

    // 弹性 Slap Bass
    if (inBar === 0) addSlapBass(buf, t, p.root, step * 2.4, 0.62, true, true);
    if (inBar === 3) addSlapBass(buf, t, p.root * 2, step * 1.4, 0.52, true, true);
    if (inBar === 6) addSlapBass(buf, t, p.root * 1.5, step * 1.8, 0.54, false, true);
    if (inBar === 10) addSlapBass(buf, t, p.root, step * 1.9, 0.58, true, true);
    if (inBar === 13) addSlapBass(buf, t, p.root * (isSectionB ? 2 : 1.78), step * 1.5, 0.5, true, true);

    // 切分电钢和弦 + 工业扳手金属敲击
    if (inBar === 2 || inBar === 7 || inBar === 12) {
      addFunkChord(buf, t, p.chord, step * 2.2, 0.22, inBar === 7 ? -0.25 : 0.25, true, true);
    }
    if (inBar === 4 || inBar === 14) {
      addMetalClink(buf, t, inBar === 4 ? 1320 : 1760, 0.16, inBar === 4 ? -0.35 : 0.35, true);
    }

    // A/B 抓耳铜管合成器 Lead
    const activeHook = isSectionB ? hookB : hookA;
    if (bar % 2 === 0 || isSectionB) {
      for (const [hookStep, freq, lenSteps] of activeHook) {
        if (inBar === hookStep) {
          const shift = bar % 4 === 3 ? 0.9438 : 1.0; // 第 4 小节 B7 紧张微转调
          addFunkLead(buf, t, freq * shift, step * lenSteps, isSectionB ? 0.2 : 0.16, isSectionB ? 0.16 : -0.14, isSectionB ? 1.15 : 0.9, true);
        }
      }
    }
  }

  applyStudioSpace(buf, 0.16, beat * 0.375, true);
  encodeM4a(buf, 'bgm_run', '128k', 0.15);
  return buf.sec;
}

function buildBgmMap() {
  const bpm = 94;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 8; // 约 20.43s 晴朗阳光海岛沙盘循环
  const buf = createStereo(bars * 4 * beat);
  const prog = [
    { root: 87.31, chord: [349.23, 440.0, 523.25, 659.25], bell: 659.25 }, // Fmaj7
    { root: 82.41, chord: [329.63, 392.0, 493.88, 587.33], bell: 587.33 }, // Em7
    { root: 73.42, chord: [293.66, 349.23, 440.0, 523.25], bell: 523.25 }, // Dm7
    { root: 65.41, chord: [261.63, 329.63, 392.0, 493.88], bell: 659.25 }, // Cmaj7
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const p = prog[bar % prog.length];
    if (inBar === 0 || inBar === 10) addPunchKick(buf, t, 0.5, 120, 48, 0.2, true);
    if (inBar === 4 || inBar === 12) addCrispSnare(buf, t, 0.32, 0.08, true);
    if (inBar % 2 === 0) addHiHat(buf, t, 0.095, inBar === 14 && bar >= 4, 0.25, true);
    if (inBar === 0 || inBar === 6) addFunkChord(buf, t, p.chord, step * 5.2, 0.24, -0.15, false, true);
    if (inBar === 0 || inBar === 8) addSlapBass(buf, t, p.root, step * 4.0, 0.42, false, true);
    // 晴朗海岛风电钢点缀音型（第 5-8 小节增加高八度应答）
    if (inBar === 2 || inBar === 9 || (bar >= 4 && inBar === 13)) {
      const mul = bar >= 4 && inBar === 13 ? 1.5 : inBar === 9 ? 1.25 : 1.0;
      addFunkLead(buf, t, p.bell * mul, step * 2.2, 0.11, inBar === 9 ? 0.28 : -0.22, 0.72, true);
    }
  }
  applyStudioSpace(buf, 0.24, beat * 0.5, true);
  encodeM4a(buf, 'bgm_map', '112k', 0.15);
  return buf.sec;
}

function buildBgmBoss() {
  const bpm = 136;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 16; // 约 28.24s 完整 16 小节工业 Boss 决战（A 段压迫封锁 -> 中段抽空蓄力 -> B 段反攻主旋律爆发）
  const buf = createStereo(bars * 4 * beat);
  const roots = [
    73.42, 73.42, 87.31, 65.41, 73.42, 73.42, 98.0, 69.3,
    73.42, 65.41, 58.27, 65.41, 73.42, 87.31, 98.0, 69.3,
  ];
  // 贯穿全作的反攻动机变奏（D 小调五声高燃反击句）
  const rebellionHook = [
    [0, 587.33, 1.8],
    [3, 698.46, 1.4],
    [6, 880.0, 2.0],
    [10, 783.99, 1.6],
    [13, 698.46, 1.8],
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isBreak = bar === 8 || bar === 9;
    const isClimax = bar >= 10;
    const dyn = isBreak ? 0.68 : isClimax ? 1.04 : 0.88;
    const root = roots[bar % roots.length];

    if (isBreak) {
      if (inBar === 0 || inBar === 10) addPunchKick(buf, t, 0.72, 155, 42, 0.24, true);
      if (bar === 9 && inBar >= 12) addCrispSnare(buf, t, 0.45 + (inBar - 12) * 0.12, 0, true);
      if (inBar % 4 === 0) addSlapBass(buf, t, root, step * 3.2, 0.48, false, true);
      if (inBar === 0 || inBar === 8) {
        addFunkChord(buf, t, [root * 4, root * 5, root * 6, root * 8], step * 5.6, 0.2, 0, false, true);
      }
      if (inBar === 4 || inBar === 12) addMetalClink(buf, t, 1620, 0.22, inBar === 4 ? -0.35 : 0.35, true);
      continue;
    }

    if (inBar % 4 === 0 || inBar === 14 || (bar % 4 === 3 && inBar === 10)) {
      addPunchKick(buf, t, 0.9 * dyn, 174, 42, 0.21, true);
    }
    if (inBar === 4 || inBar === 12 || ((bar === 7 || bar === 15) && inBar >= 13)) {
      addCrispSnare(buf, t, (inBar >= 13 ? 0.64 : 0.8) * dyn, 0, true);
    }
    if (inBar % 2 === 0 || (isClimax && inBar % 4 === 3)) {
      addHiHat(buf, t, (isClimax ? 0.2 : 0.15) * dyn, inBar === 14, inBar % 4 === 0 ? 0.24 : -0.24, true);
    }
    addSlapBass(buf, t, root * (inBar % 4 === 2 ? 2 : 1), step * 0.88, 0.54 * dyn, inBar % 4 === 0, true);
    if (inBar === 0 || inBar === 6 || inBar === 12) {
      addMetalClink(buf, t, inBar === 6 ? 980 : 1480, 0.24 * dyn, inBar === 6 ? -0.4 : 0.4, true);
      addFunkChord(buf, t, [root * 4, root * 6, root * 7.5], step * 2.0, 0.2 * dyn, 0, true, true);
    }
    if (!isClimax) {
      // A 段：ROUTE-01 机械警报铜管动机
      if (inBar === 0 || inBar === 3 || inBar === 8 || inBar === 11) {
        const ratio = inBar === 3 ? 6 : inBar === 8 ? 5.33 : inBar === 11 ? 7.12 : 4;
        addFunkLead(buf, t, root * ratio, step * 2.1, 0.19, bar % 2 === 0 ? -0.2 : 0.2, 1.25, true);
      }
    } else {
      // B 段：人类反攻主旋律八度叠奏
      for (const [hs, freq, lenSteps] of rebellionHook) {
        if (inBar === hs) {
          const lift = bar >= 14 ? 1.5 : 1.0;
          addFunkLead(buf, t, freq * lift, step * lenSteps, 0.22, bar % 2 === 0 ? 0.18 : -0.18, 1.42, true);
        }
      }
    }
  }
  applyStudioSpace(buf, 0.17, beat * 0.25, true);
  encodeM4a(buf, 'bgm_boss', '128k', 0.15);
  return buf.sec;
}

// =========================================================================
// 2. 23 条拳拳到肉、每把武器/每个事件皆有辨识度的母带 SFX
// =========================================================================
function buildSfxPack() {
  // 1) 工业气压铆钉枪击发
  {
    const buf = createStereo(0.15);
    addPunchKick(buf, 0, 1.0, 345, 64, 0.095);
    addCrispSnare(buf, 0.001, 0.48, 0);
    addMetalClink(buf, 0.003, 2180, 0.65, 0.08);
    for (let i = 0; i < Math.floor(0.05 * SR); i += 1) {
      const t = i / SR;
      addSample(buf, i, softClip(rand() * 1.6, 2.1) * Math.exp(-t * 88) * 0.62, -0.05);
    }
    encodeM4a(buf, 'sfx_shot_rivet', '96k');
  }

  // 2) 重装加特林连射
  {
    const buf = createStereo(0.12);
    addPunchKick(buf, 0, 1.0, 290, 52, 0.085);
    addCrispSnare(buf, 0.001, 0.58, 0);
    addMetalClink(buf, 0.005, 1780, 0.48, -0.1);
    encodeM4a(buf, 'sfx_shot_gatling', '96k');
  }

  // 3) 破盾霰弹枪（沉重爆轰 + 散射气压 + 上膛咔嗒！）
  {
    const buf = createStereo(0.26);
    addPunchKick(buf, 0, 1.0, 250, 36, 0.2);
    addCrispSnare(buf, 0.002, 0.95, 0);
    for (let i = 0; i < Math.floor(0.14 * SR); i += 1) {
      const t = i / SR;
      addSample(buf, i, softClip(rand() * 1.9, 2.4) * Math.exp(-t * 24) * 0.72, Math.sin(t * 45) * 0.35);
    }
    addMetalClink(buf, 0.12, 1460, 0.42, 0.2);
    addMetalClink(buf, 0.16, 1980, 0.48, -0.2);
    encodeM4a(buf, 'sfx_shot_shotgun', '96k');
  }

  // 4) 双联脉冲射钉（清脆电感双连弹射 + 紧致高频尾音）
  {
    const buf = createStereo(0.14);
    addPunchKick(buf, 0, 0.76, 460, 110, 0.06);
    addPunchKick(buf, 0.036, 0.68, 520, 128, 0.055);
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 1480 * Math.exp(-t * 22) + 420;
      addSample(buf, i, Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 26) * 0.58, t < 0.04 ? -0.25 : 0.25);
    }
    encodeM4a(buf, 'sfx_shot_pulse', '96k');
  }

  // 5) 蜂群微导弹发射（气压发射筒闷响 + 尖锐尾焰拉升）
  {
    const buf = createStereo(0.28);
    addPunchKick(buf, 0, 0.92, 220, 48, 0.12);
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 540 + 1650 * (1 - Math.exp(-t * 14));
      const hiss = rand() * Math.exp(-t * 9.5) * 0.55;
      const whistle = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 8.5) * 0.42;
      addSample(buf, i, softClip((hiss + whistle) * 1.25, 1.8), (t / 0.28 - 0.5) * 0.7);
    }
    encodeM4a(buf, 'sfx_shot_missile', '96k');
  }

  // 6) 快运跨道爆发
  {
    const buf = createStereo(0.3);
    addPunchKick(buf, 0, 0.96, 350, 56, 0.15);
    addCrispSnare(buf, 0.012, 0.72, 0);
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 460 + 1850 * Math.exp(-t * 14);
      const sig = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 9.5) * 0.46;
      addSample(buf, i, sig, Math.sin(t * 28) * 0.4);
    }
    encodeM4a(buf, 'sfx_shot_burst', '96k');
  }

  // 7) 命中瓷白 AI 装甲
  {
    const buf = createStereo(0.13);
    addPunchKick(buf, 0, 0.84, 425, 92, 0.068);
    addMetalClink(buf, 0, 1680, 0.88, 0.06);
    addMetalClink(buf, 0.009, 2740, 0.52, -0.12);
    for (let i = 0; i < Math.floor(0.036 * SR); i += 1) {
      addSample(buf, i, softClip(rand() * 1.5, 2.0) * Math.exp((-i / SR) * 125) * 0.74, 0);
    }
    encodeM4a(buf, 'sfx_hit_ceramic', '96k');
  }

  // 8) 暴击重击
  {
    const buf = createStereo(0.22);
    addPunchKick(buf, 0, 1.0, 380, 52, 0.14);
    addCrispSnare(buf, 0.003, 0.65, 0);
    addMetalClink(buf, 0.005, 2420, 0.92, 0.15);
    addFunkChord(buf, 0.01, [880, 1318.5, 1760], 0.15, 0.42, -0.1, true);
    encodeM4a(buf, 'sfx_hit_crit', '96k');
  }

  // 9) 403 红盾硬质弹反
  {
    const buf = createStereo(0.19);
    addPunchKick(buf, 0, 0.62, 520, 180, 0.05);
    addMetalClink(buf, 0, 2780, 0.92, 0.25);
    addMetalClink(buf, 0.018, 3620, 0.68, -0.25);
    encodeM4a(buf, 'sfx_hit_shield', '96k');
  }

  // 10) 集装箱阻挡沉闷钢板撞击（与 403 能量盾清脆弹反明显区分）
  {
    const buf = createStereo(0.16);
    addPunchKick(buf, 0, 0.85, 210, 72, 0.085);
    addMetalClink(buf, 0.002, 540, 0.72, 0.12);
    addMetalClink(buf, 0.014, 780, 0.42, -0.12);
    encodeM4a(buf, 'sfx_prop_block', '96k');
  }

  // 11) 链式电弧高压鞭裂
  {
    const buf = createStereo(0.22);
    let prev = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const n = rand();
      const hp = n - prev * 0.82;
      prev = n;
      const crackle = (0.5 + 0.5 * Math.sin(2 * Math.PI * 68 * t)) * Math.exp(-t * 14);
      const zap = Math.sin(2 * Math.PI * (2600 - 1700 * (t / 0.22)) * t) * Math.exp(-t * 18) * 0.48;
      addSample(buf, i, softClip((hp * 1.15 * crackle + zap) * 1.2, 2.0), Math.sin(t * 70) * 0.6);
    }
    encodeM4a(buf, 'sfx_chain_arc', '96k');
  }

  // 12) AI 敌机碎裂爆破
  {
    const buf = createStereo(0.4);
    addPunchKick(buf, 0, 1.0, 235, 34, 0.3);
    addCrispSnare(buf, 0.008, 0.92, 0);
    addMetalClink(buf, 0.022, 1920, 0.72, -0.45);
    addMetalClink(buf, 0.055, 2580, 0.62, 0.45);
    addMetalClink(buf, 0.095, 1620, 0.48, -0.25);
    addMetalClink(buf, 0.14, 2940, 0.35, 0.3);
    applyStudioSpace(buf, 0.24, 0.058);
    encodeM4a(buf, 'sfx_kill_shatter', '112k');
  }

  // 13) 射击红门充能
  {
    const buf = createStereo(0.11);
    addFunkChord(buf, 0, [523.25, 1046.5, 1567.98], 0.09, 0.65, 0, true);
    addMetalClink(buf, 0, 2100, 0.32, 0);
    encodeM4a(buf, 'sfx_gate_charge', '96k');
  }

  // 14) 翻蓝红门 OVERRIDE
  {
    const buf = createStereo(0.56);
    addPunchKick(buf, 0, 1.0, 260, 42, 0.28);
    addCrispSnare(buf, 0.012, 0.85, 0);
    for (let k = 0; k < 5; k += 1) {
      addMetalClink(buf, 0.02 + k * 0.032, 2200 + k * 420, 0.46, k % 2 === 0 ? -0.45 : 0.45);
    }
    addFunkChord(buf, 0.04, [523.25, 659.25, 783.99, 1046.5], 0.45, 0.52, 0, false);
    applyStudioSpace(buf, 0.24, 0.07);
    encodeM4a(buf, 'sfx_gate_override', '128k');
  }

  // 15) 军火箱/油桶爆裂砸坑
  {
    const buf = createStereo(0.48);
    addPunchKick(buf, 0, 1.0, 190, 34, 0.34);
    addCrispSnare(buf, 0.01, 0.9, 0);
    for (let i = 0; i < Math.floor(0.36 * SR); i += 1) {
      const t = i / SR;
      addSample(buf, i, softClip(rand() * 1.4, 2.2) * Math.exp(-t * 8.5) * 0.52, Math.sin(t * 20) * 0.3);
    }
    addMetalClink(buf, 0.05, 1280, 0.55, 0.3);
    applyStudioSpace(buf, 0.24, 0.065);
    encodeM4a(buf, 'sfx_crate_smash', '112k');
  }

  // 16) 蓝金重装手操机甲空降重砸桥面
  {
    const buf = createStereo(0.68);
    addPunchKick(buf, 0, 1.0, 160, 30, 0.42);
    addCrispSnare(buf, 0.015, 0.85, 0);
    addMetalClink(buf, 0.16, 860, 0.72, -0.2);
    addMetalClink(buf, 0.24, 1340, 0.78, 0.2);
    addFunkChord(buf, 0.22, [261.63, 392.0, 523.25, 783.99], 0.42, 0.46, 0, false);
    applyStudioSpace(buf, 0.26, 0.08);
    encodeM4a(buf, 'sfx_mech_drop', '128k');
  }

  // 17) 护栏炮台机械部署咔嚓锁定
  {
    const buf = createStereo(0.34);
    addPunchKick(buf, 0, 0.75, 290, 74, 0.09);
    addMetalClink(buf, 0.025, 1120, 0.7, -0.25);
    addMetalClink(buf, 0.095, 1640, 0.75, 0.25);
    addFunkLead(buf, 0.14, 880, 0.08, 0.32, 0, 1.2);
    addFunkLead(buf, 0.21, 1318.5, 0.11, 0.35, 0, 1.2);
    encodeM4a(buf, 'sfx_turret_deploy', '96k');
  }

  // 18) BOSS 阶段转换工业警报铜管号角
  {
    const buf = createStereo(0.82);
    addPunchKick(buf, 0, 1.0, 150, 32, 0.45);
    addCrispSnare(buf, 0.02, 0.85, 0);
    addFunkLead(buf, 0.05, 293.66, 0.28, 0.44, -0.2, 1.4);
    addFunkLead(buf, 0.05, 440.0, 0.28, 0.32, 0.2, 1.4);
    addFunkLead(buf, 0.36, 261.63, 0.42, 0.46, 0, 1.4);
    addMetalClink(buf, 0.35, 920, 0.65, 0);
    applyStudioSpace(buf, 0.28, 0.08);
    encodeM4a(buf, 'sfx_boss_phase', '128k');
  }

  // 19) 段落通关明快工业 Funk 号角
  {
    const buf = createStereo(0.76);
    addPunchKick(buf, 0, 0.85, 210, 48, 0.2);
    addCrispSnare(buf, 0.08, 0.6, 0);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      addFunkLead(buf, 0.04 + idx * 0.1, f, idx === 3 ? 0.36 : 0.12, 0.36, (idx - 1.5) * 0.2, 1.15);
    });
    addFunkChord(buf, 0.34, [523.25, 659.25, 783.99, 1046.5], 0.38, 0.34, 0, false);
    applyStudioSpace(buf, 0.24, 0.07);
    encodeM4a(buf, 'sfx_segment_clear', '128k');
  }

  // 20) 战败系统离线磁带降速断电声
  {
    const buf = createStereo(0.75);
    addPunchKick(buf, 0, 0.9, 140, 32, 0.35);
    let phase = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 360 * Math.exp(-t * 3.1) + 46;
      phase += (2 * Math.PI * f) / SR;
      const env = Math.exp(-t * 2.8);
      const buzz = Math.sin(phase) * 0.6 + (Math.sin(phase * 2) >= 0 ? 0.22 : -0.22);
      const staticNoise = rand() * Math.exp(-t * 5.2) * 0.26;
      addSample(buf, i, softClip((buzz + staticNoise) * env, 1.7) * 0.65, 0);
    }
    applyStudioSpace(buf, 0.22, 0.09);
    encodeM4a(buf, 'sfx_defeat', '112k');
  }

  // 21) 实体机械拨动开关咔嗒声
  {
    const buf = createStereo(0.09);
    addMetalClink(buf, 0, 1650, 0.65, 0);
    addPunchKick(buf, 0.008, 0.55, 420, 140, 0.04);
    encodeM4a(buf, 'sfx_ui_switch', '96k');
  }

  // 22) 黄色重型 DEPLOY 启动按键锁定声
  {
    const buf = createStereo(0.24);
    addPunchKick(buf, 0, 0.88, 220, 64, 0.12);
    addMetalClink(buf, 0.035, 1180, 0.68, -0.15);
    addFunkChord(buf, 0.05, [440, 659.25, 880], 0.17, 0.42, 0.15, true);
    encodeM4a(buf, 'sfx_ui_deploy', '96k');
  }

  // 23) 撕开蓝图牛皮纸封条
  {
    const buf = createStereo(0.32);
    let prev = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const flutter = 0.55 + 0.45 * Math.sin(2 * Math.PI * (42 + t * 80) * t);
      const n = rand();
      const hp = n - prev * 0.72;
      prev = n;
      const env = Math.sin(Math.min(1, t / 0.26) * Math.PI) * Math.exp(-t * 3.2);
      addSample(buf, i, hp * flutter * env * 0.95, (t / 0.32) * 1.1 - 0.55);
    }
    addFunkChord(buf, 0.16, [659.25, 987.77, 1318.5], 0.15, 0.3, 0, true);
    encodeM4a(buf, 'sfx_paper_rip', '96k');
  }

  // 24) BOSS 巨型龙门主机压降进场重低音轰鸣
  {
    const buf = createStereo(1.35);
    addPunchKick(buf, 0, 1.0, 145, 28, 0.72);
    addPunchKick(buf, 0.42, 0.92, 115, 24, 0.65);
    addMetalClink(buf, 0.04, 620, 0.85, -0.35);
    addMetalClink(buf, 0.44, 520, 0.9, 0.35);
    addFunkLead(buf, 0.08, 146.83, 0.95, 0.42, -0.25, 1.7);
    addFunkLead(buf, 0.08, 220.0, 0.95, 0.34, 0.25, 1.7);
    applyStudioSpace(buf, 0.38, 0.12);
    encodeM4a(buf, 'sfx_boss_entry', '128k');
  }

  // 25) Boss 轨道激光蓄力高频攀升警报蜂鸣
  {
    const buf = createStereo(1.1);
    let phase = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const p = t / 1.1;
      const f = 260 + p * p * 1280;
      phase += (2 * Math.PI * f) / SR;
      const trem = 0.55 + 0.45 * Math.sin(2 * Math.PI * (8 + p * 24) * t);
      const env = Math.min(1, t / 0.08) * (0.45 + 0.55 * p);
      const sig = (Math.sin(phase) * 0.65 + (Math.sin(phase * 2) > 0 ? 0.22 : -0.22)) * trem * env;
      addSample(buf, i, softClip(sig, 1.6) * 0.58, Math.sin(t * 9) * 0.25);
    }
    applyStudioSpace(buf, 0.22, 0.08);
    encodeM4a(buf, 'sfx_rail_charge', '112k');
  }

  // 26) Boss 轨道激光发射爆裂重击轰鸣
  {
    const buf = createStereo(0.75);
    addPunchKick(buf, 0, 1.0, 220, 30, 0.48);
    addCrispSnare(buf, 0.01, 1.0, 0);
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const env = Math.exp(-t * 4.8);
      const roar = (Math.sin(2 * Math.PI * 82 * t) * 0.55 + rand() * 0.45) * env;
      addSample(buf, i, softClip(roar, 2.2) * 0.78, 0);
    }
    applyStudioSpace(buf, 0.32, 0.1);
    encodeM4a(buf, 'sfx_rail_fire', '128k');
  }

  // 27) 3 秒暖阳解放史诗和弦（大九度暖金铜管与合成弦乐渐强铺开！）
  {
    const buf = createStereo(2.4);
    addPunchKick(buf, 0, 0.9, 180, 42, 0.35);
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    notes.forEach((f, idx) => {
      addFunkLead(buf, 0.08 + idx * 0.09, f, 1.85 - idx * 0.08, 0.28, (idx - 2.5) * 0.22, 1.15);
    });
    addFunkChord(buf, 0.45, [523.25, 659.25, 783.99, 987.77, 1174.66], 1.75, 0.38, 0, false);
    applyStudioSpace(buf, 0.42, 0.14);
    encodeM4a(buf, 'sfx_liberation', '128k');
  }
}

// =========================================================================
// 3. v2.0 第二幕（巨涡能源大坝）与第三幕（OMNI 奇点圣殿）四套无缝循环 BGM
// =========================================================================
function buildBgmDamRun() {
  const bpm = 126;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 16; // 30.48s 暴雨高压涡轮律动
  const buf = createStereo(bars * 4 * beat);

  const prog = [
    { root: 73.42, chord: [293.66, 349.23, 440.0, 523.25] }, // Dm7
    { root: 58.27, chord: [233.08, 293.66, 349.23, 440.0] }, // Bbmaj7
    { root: 65.41, chord: [261.63, 329.63, 392.0, 493.88] }, // Cmaj7
    { root: 55.0, chord: [220.0, 277.18, 329.63, 392.0] }, // A7
  ];

  // 涡轮低频背景雨水与电磁脉动
  let lpRain = 0;
  for (let i = 0; i < buf.n; i += 1) {
    const t = i / SR;
    const raw = rand();
    lpRain = lpRain * 0.86 + raw * 0.14;
    const pulse = 0.025 + 0.015 * Math.sin(2 * Math.PI * (bpm / 60) * t);
    addSample(buf, i, lpRain * pulse, Math.sin(t * 0.7) * 0.45, true);
  }

  const hookA = [
    [0, 587.33, 1.5],
    [2, 659.25, 1.2],
    [4, 698.46, 2.0],
    [8, 880.0, 1.8],
    [11, 698.46, 1.4],
    [14, 659.25, 1.8],
  ];
  const hookB = [
    [0, 880.0, 1.5],
    [3, 1046.5, 1.8],
    [6, 1174.66, 2.0],
    [10, 1046.5, 1.4],
    [12, 880.0, 1.6],
    [14, 783.99, 1.8],
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isB = bar >= 8;
    const p = prog[bar % prog.length];

    if (inBar === 0 || inBar === 4 || inBar === 10 || (isB && inBar === 14)) {
      addPunchKick(buf, t, 0.88, 166, 44, 0.22, true);
    }
    if (inBar === 4 || inBar === 12 || (bar === 15 && inBar >= 13)) {
      addCrispSnare(buf, t, 0.76, (inBar % 3 - 1) * 0.14, true);
    }
    if (inBar % 2 === 0 || (isB && inBar % 4 === 3)) {
      addHiHat(buf, t, inBar % 4 === 2 ? 0.22 : 0.12, inBar === 14, inBar % 4 === 0 ? -0.25 : 0.25, true);
    }
    // 高压涡轮十六分音符驱动贝斯
    if (inBar % 2 === 0) {
      const oct = inBar === 6 || inBar === 14 ? 2 : 1;
      addSlapBass(buf, t, p.root * oct, step * 1.45, inBar % 4 === 0 ? 0.58 : 0.44, inBar % 4 === 0, true);
    }
    if (inBar === 0 || inBar === 6 || inBar === 11) {
      addFunkChord(buf, t, p.chord, step * 2.4, 0.2, inBar === 6 ? -0.3 : 0.28, true, true);
    }
    if (inBar === 2 || inBar === 10) {
      addMetalClink(buf, t, isB ? 1840 : 1420, 0.18, inBar === 2 ? -0.35 : 0.35, true);
    }
    const activeHook = isB ? hookB : hookA;
    for (const [hs, f, l] of activeHook) {
      if (inBar === hs && (bar % 2 === 0 || isB)) {
        addFunkLead(buf, t, f, step * l, isB ? 0.21 : 0.16, isB ? 0.18 : -0.16, 1.25, true);
      }
    }
  }
  applyStudioSpace(buf, 0.2, beat * 0.375, true);
  encodeM4a(buf, 'bgm_dam_run', '128k', 0.15);
  return buf.sec;
}

function buildBgmDamBoss() {
  const bpm = 142;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 16; // 约 27.04s 16 小节雷暴 VOLT-02 决战（A 段涡轮推进 -> 9-10 小节低频抽空雷声 -> B 段电弧反攻爆发）
  const buf = createStereo(bars * 4 * beat);
  const roots = [
    65.41, 65.41, 77.78, 73.42, 65.41, 87.31, 77.78, 61.74,
    65.41, 58.27, 65.41, 77.78, 87.31, 77.78, 73.42, 61.74,
  ];
  const damRebellion = [
    [0, 523.25, 1.5],
    [2, 622.25, 1.3],
    [5, 783.99, 2.0],
    [9, 698.46, 1.5],
    [12, 932.33, 2.2],
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isBreak = bar === 8 || bar === 9;
    const isClimax = bar >= 10;
    const dyn = isBreak ? 0.62 : isClimax ? 1.05 : 0.86;
    const root = roots[bar % roots.length];

    if (isBreak) {
      if (inBar === 0 || inBar === 8) addPunchKick(buf, t, 0.72, 165, 38, 0.26, true);
      if (inBar === 0 || inBar === 6 || inBar === 12) addSlapBass(buf, t, root, step * 2.8, 0.5, false, true);
      if (inBar === 0) addFunkChord(buf, t, [root * 4, root * 4.8, root * 6, root * 7.5], step * 7.2, 0.22, 0, false, true);
      if (bar === 9 && inBar >= 11) addCrispSnare(buf, t, 0.42 + (inBar - 11) * 0.1, (inBar - 13) * 0.2, true);
      continue;
    }

    if (inBar % 4 === 0 || inBar === 10 || (isClimax && inBar === 14)) {
      addPunchKick(buf, t, 0.92 * dyn, 184, 41, 0.2, true);
    }
    if (inBar === 4 || inBar === 12 || ((bar === 7 || bar === 15) && inBar >= 13)) {
      addCrispSnare(buf, t, 0.82 * dyn, 0, true);
    }
    addHiHat(buf, t, (inBar % 2 === 0 ? 0.17 : 0.08) * dyn, inBar === 14, inBar % 2 === 0 ? 0.28 : -0.28, true);
    addSlapBass(buf, t, root * (inBar % 4 === 3 ? 2 : 1), step * 0.85, 0.56 * dyn, inBar % 2 === 0, true);
    if (inBar === 0 || inBar === 6 || inBar === 12) {
      addMetalClink(buf, t, 1280 + (inBar % 3) * 420, 0.22 * dyn, inBar % 2 === 0 ? -0.35 : 0.35, true);
    }
    if (!isClimax) {
      if (inBar === 0 || inBar === 3 || inBar === 7 || inBar === 11) {
        const mul = inBar === 3 ? 6 : inBar === 7 ? 7.5 : inBar === 11 ? 8 : 5;
        addFunkLead(buf, t, root * mul, step * 1.9, 0.2, bar % 2 === 0 ? -0.22 : 0.22, 1.38, true);
      }
    } else {
      if (inBar === 0 || inBar === 8) {
        addFunkChord(buf, t, [root * 4, root * 4.8, root * 6], step * 3.2, 0.18, 0, true, true);
      }
      for (const [hs, freq, lenSteps] of damRebellion) {
        if (inBar === hs) {
          addFunkLead(buf, t, freq * (bar >= 14 ? 1.25 : 1.0), step * lenSteps, 0.23, bar % 2 === 0 ? 0.2 : -0.2, 1.5, true);
        }
      }
    }
  }
  applyStudioSpace(buf, 0.19, beat * 0.25, true);
  encodeM4a(buf, 'bgm_dam_boss', '128k', 0.15);
  return buf.sec;
}

function buildBgmSanctuaryRun() {
  const bpm = 124;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 16; // 30.97s 象牙白圣殿精密玻璃脉冲
  const buf = createStereo(bars * 4 * beat);
  const prog = [
    { root: 110.0, chord: [440.0, 523.25, 659.25, 783.99], arp: [659.25, 783.99, 987.77, 1318.5] }, // Am7
    { root: 87.31, chord: [349.23, 440.0, 523.25, 659.25], arp: [523.25, 659.25, 880.0, 1046.5] }, // Fmaj7
    { root: 98.0, chord: [392.0, 493.88, 587.33, 739.99], arp: [587.33, 783.99, 987.77, 1174.66] }, // G6
    { root: 82.41, chord: [329.63, 415.3, 493.88, 659.25], arp: [659.25, 830.61, 987.77, 1318.5] }, // E7
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isB = bar >= 8;
    const p = prog[bar % prog.length];

    if (inBar === 0 || inBar === 6 || inBar === 10 || (isB && inBar === 12)) {
      addPunchKick(buf, t, 0.78, 152, 46, 0.2, true);
    }
    if (inBar === 4 || inBar === 12) {
      addCrispSnare(buf, t, 0.64, 0, true);
    }
    if (inBar % 2 === 0) {
      addHiHat(buf, t, 0.14, inBar === 14 && isB, inBar % 4 === 0 ? -0.3 : 0.3, true);
    }
    if (inBar === 0 || inBar === 8 || inBar === 12) {
      addSlapBass(buf, t, p.root, step * 2.8, 0.5, false, true);
    }
    if (inBar === 0 || inBar === 8) {
      addFunkChord(buf, t, p.chord, step * 5.0, 0.22, 0, false, true);
    }
    // 玻璃晶体精密十六分琶音（体现圣殿冷冽秩序与微妙失真感）
    const arpFreq = p.arp[inBar % p.arp.length] * (isB && inBar >= 12 ? 1.5 : 1.0);
    if (inBar % 2 === 0 || isB) {
      addFunkLead(buf, t, arpFreq, step * 1.15, isB ? 0.14 : 0.11, ((inBar % 4) - 1.5) * 0.22, 0.85, true);
    }
    if (isB && (inBar === 3 || inBar === 11)) {
      addMetalClink(buf, t, 2240, 0.14, inBar === 3 ? -0.4 : 0.4, true);
    }
  }
  applyStudioSpace(buf, 0.28, beat * 0.5, true);
  encodeM4a(buf, 'bgm_sanctuary_run', '128k', 0.15);
  return buf.sec;
}

function buildBgmOmniBoss() {
  const bpm = 138;
  const beat = 60 / bpm;
  const step = beat / 4;
  const bars = 20; // 约 34.78s OMNI 终局完整三段曲式（庄严秩序 -> 2小节静谧悬浮 -> 人类摇滚反叛全面爆发）
  const buf = createStereo(bars * 4 * beat);
  const prog = [
    { root: 82.41, chord: [329.63, 392.0, 493.88, 659.25] }, // Em
    { root: 65.41, chord: [261.63, 329.63, 392.0, 523.25] }, // C
    { root: 73.42, chord: [293.66, 369.99, 440.0, 587.33] }, // D
    { root: 61.74, chord: [246.94, 311.13, 369.99, 493.88] }, // B
  ];
  const anthemHook = [
    [0, 659.25, 1.8],
    [3, 783.99, 1.5],
    [6, 987.77, 2.2],
    [10, 880.0, 1.6],
    [13, 1174.66, 2.2],
  ];

  for (let s = 0; s < bars * 16; s += 1) {
    const t = s * step;
    const bar = Math.floor(s / 16);
    const inBar = s % 16;
    const isSuspend = bar === 8 || bar === 9;
    const isRebellion = bar >= 10;
    const dyn = isSuspend ? 0.56 : isRebellion ? 1.04 : 0.84;
    const p = prog[bar % prog.length];

    if (isSuspend) {
      if (inBar === 0 || inBar === 8) addFunkChord(buf, t, p.chord, step * 7.5, 0.24, 0, false, true);
      if (inBar % 4 === 0) addFunkLead(buf, t, p.chord[inBar / 4] * 2, step * 2.5, 0.12, (inBar / 4 - 1.5) * 0.25, 0.85, true);
      if (bar === 9 && inBar >= 12) addCrispSnare(buf, t, 0.42 + (inBar - 12) * 0.13, 0, true);
      continue;
    }

    if (inBar % 4 === 0 || (isRebellion && (inBar === 6 || inBar === 14))) {
      addPunchKick(buf, t, 0.9 * dyn, 178, 40, 0.22, true);
    }
    if (inBar === 4 || inBar === 12 || ((bar === 7 || bar === 19) && inBar >= 12)) {
      addCrispSnare(buf, t, 0.82 * dyn, 0, true);
    }
    if (inBar % 2 === 0) {
      addHiHat(buf, t, (isRebellion ? 0.19 : 0.13) * dyn, inBar === 14, 0.22, true);
    }
    addSlapBass(buf, t, p.root * (isRebellion && inBar % 4 === 2 ? 2 : 1), step * 0.92, 0.54 * dyn, isRebellion, true);
    if (inBar === 0 || inBar === 8) {
      addFunkChord(buf, t, p.chord, step * 6.0, 0.24 * dyn, 0, false, true);
    }
    if (!isRebellion) {
      if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10 || inBar === 13) {
        const idx = (inBar === 0 ? 0 : inBar === 3 ? 1 : inBar === 6 ? 2 : inBar === 10 ? 3 : 2) % p.chord.length;
        addFunkLead(buf, t, p.chord[idx], step * 2.2, 0.16, bar % 2 === 0 ? -0.2 : 0.2, 1.1, true);
      }
    } else {
      for (const [hs, freq, lenSteps] of anthemHook) {
        if (inBar === hs) {
          const lift = bar >= 16 ? 1.0 : 0.5;
          addFunkLead(buf, t, freq * lift, step * lenSteps, 0.22, bar % 2 === 0 ? 0.2 : -0.2, 1.45, true);
        }
      }
    }
  }
  applyStudioSpace(buf, 0.25, beat * 0.375, true);
  encodeM4a(buf, 'bgm_omni_boss', '128k', 0.15);
  return buf.sec;
}

// =========================================================================
// 4. v2.0 新增 9 条机制/武器/演出专属 SFX（电弧枪/声波炮/断路器/电容柱/幻觉门/牌匾/总闸/伙伴接力）
// =========================================================================
function buildV2SfxPack() {
  // 28) 高压线圈电弧枪（arc_coil）
  {
    const buf = createStereo(0.18);
    addPunchKick(buf, 0, 0.72, 520, 120, 0.055);
    let prev = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const n = rand();
      const hp = n - prev * 0.84;
      prev = n;
      const zap = Math.sin(2 * Math.PI * (2200 - 1350 * (t / 0.18)) * t) * Math.exp(-t * 20) * 0.58;
      const spark = hp * (0.5 + 0.5 * Math.sin(2 * Math.PI * 92 * t)) * Math.exp(-t * 16) * 0.9;
      addSample(buf, i, softClip(zap + spark, 1.9), Math.sin(t * 60) * 0.35);
    }
    encodeM4a(buf, 'sfx_shot_arc', '96k');
  }

  // 29) 失真声波震荡炮（sonic_cannon）
  {
    const buf = createStereo(0.32);
    addPunchKick(buf, 0, 1.0, 210, 38, 0.22);
    addFunkChord(buf, 0.004, [164.81, 246.94, 329.63, 493.88], 0.28, 0.65, 0, true);
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const sweep = Math.sin(2 * Math.PI * (420 * Math.exp(-t * 6) + 95) * t);
      addSample(buf, i, softClip(sweep * 1.8, 2.5) * Math.exp(-t * 7.5) * 0.52, Math.sin(t * 25) * 0.45);
    }
    encodeM4a(buf, 'sfx_shot_sonic', '96k');
  }

  // 30) 高压电弧带放电轰鸣（arc_conduit_zap）
  {
    const buf = createStereo(0.36);
    let prev = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const n = rand();
      const hp = n - prev * 0.8;
      prev = n;
      const hum = Math.sin(2 * Math.PI * 120 * t) * 0.5 + Math.sin(2 * Math.PI * 240 * t) * 0.25;
      const env = Math.min(1, t / 0.02) * Math.exp(-t * 6.5);
      addSample(buf, i, softClip((hum + hp * 1.15) * env, 2.1) * 0.72, Math.sin(t * 48) * 0.5);
    }
    encodeM4a(buf, 'sfx_arc_zap', '96k');
  }

  // 31) 断路器陶瓷熔断 + 全线跳闸断电（breaker_cut）
  {
    const buf = createStereo(0.45);
    addPunchKick(buf, 0, 0.95, 240, 38, 0.25);
    addMetalClink(buf, 0.005, 2600, 0.85, -0.2);
    addMetalClink(buf, 0.035, 1650, 0.72, 0.25);
    let phase = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 540 * Math.exp(-t * 6.8) + 42;
      phase += (2 * Math.PI * f) / SR;
      addSample(buf, i, Math.sin(phase) * Math.exp(-t * 5.2) * 0.55, 0);
    }
    encodeM4a(buf, 'sfx_breaker_cut', '112k');
  }

  // 32) 过载电容柱 10m 链式 EMP 爆发（pylon_emp）
  {
    const buf = createStereo(0.72);
    addPunchKick(buf, 0, 1.0, 260, 32, 0.42);
    addCrispSnare(buf, 0.015, 0.85, 0);
    let phase = 0;
    for (let i = 0; i < buf.n; i += 1) {
      const t = i / SR;
      const f = 1480 * Math.exp(-t * 4.5) + 64;
      phase += (2 * Math.PI * f) / SR;
      const ring = Math.sin(phase) * Math.exp(-t * 4.2) * 0.65;
      const crackle = rand() * Math.exp(-t * 9.0) * 0.35;
      addSample(buf, i, softClip(ring + crackle, 1.9) * 0.8, Math.sin(t * 32) * 0.6);
    }
    applyStudioSpace(buf, 0.32, 0.08);
    encodeM4a(buf, 'sfx_pylon_emp', '128k');
  }

  // 33) AI 幻觉假门识破碎裂（mirage_revealed）
  {
    const buf = createStereo(0.38);
    for (let k = 0; k < 5; k += 1) {
      addMetalClink(buf, k * 0.025, 2900 - k * 340, 0.65, (k % 2 === 0 ? -0.4 : 0.4));
    }
    addFunkChord(buf, 0.05, [659.25, 987.77, 1318.5], 0.28, 0.42, 0, true);
    encodeM4a(buf, 'sfx_mirage_shatter', '96k');
  }

  // 34) 轰碎 Meta 假 S 级保送牌匾（meta_plaque_shattered）
  {
    const buf = createStereo(0.85);
    addPunchKick(buf, 0, 1.0, 220, 28, 0.48);
    addCrispSnare(buf, 0.01, 1.0, 0);
    for (let k = 0; k < 7; k += 1) {
      addMetalClink(buf, 0.015 + k * 0.036, 3200 - k * 280, 0.72, ((k % 3) - 1) * 0.45);
    }
    addFunkChord(buf, 0.14, [329.63, 493.88, 659.25, 987.77], 0.62, 0.48, 0, false);
    applyStudioSpace(buf, 0.35, 0.09);
    encodeM4a(buf, 'sfx_plaque_smash', '128k');
  }

  // 35) 亲手撞下人类文明实体红总闸（master_switch_pulled）
  {
    const buf = createStereo(1.25);
    // 重型铁闸猛撞到底 + 机械棘轮锁死 + 温暖电源复位和弦
    addPunchKick(buf, 0, 1.0, 170, 26, 0.55);
    addMetalClink(buf, 0.0, 620, 0.95, 0);
    addMetalClink(buf, 0.08, 980, 0.88, -0.2);
    addMetalClink(buf, 0.15, 1480, 0.78, 0.2);
    addFunkChord(buf, 0.22, [261.63, 329.63, 392.0, 523.25, 659.25], 0.96, 0.48, 0, false);
    applyStudioSpace(buf, 0.36, 0.11);
    encodeM4a(buf, 'sfx_master_switch', '128k');
  }

  // 36) 伙伴场外接力热血信号音（ally_relay）
  {
    const buf = createStereo(0.55);
    addPunchKick(buf, 0, 0.82, 260, 62, 0.14);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      addFunkLead(buf, idx * 0.075, f, idx === 3 ? 0.28 : 0.1, 0.38, (idx - 1.5) * 0.25, 1.3);
    });
    applyStudioSpace(buf, 0.22, 0.06);
    encodeM4a(buf, 'sfx_ally_relay', '112k');
  }
}

console.log('Generating OVERCONTROL v2.0.0 seamless BGM (7 tracks) & 36 punchy SFX (.m4a)...');
const runSec = buildBgmRun();
const mapSec = buildBgmMap();
const bossSec = buildBgmBoss();
buildSfxPack();
const damRunSec = buildBgmDamRun();
const damBossSec = buildBgmDamBoss();
const sanctuaryRunSec = buildBgmSanctuaryRun();
const omniBossSec = buildBgmOmniBoss();
buildV2SfxPack();

const timingFile = `// 自动由 scripts/generate-audio-assets.mjs 生成：精确 BGM 音乐循环周期（秒）
// 搭配 AudioEngine 的 AAC 23.22ms 编码引导偏移（loopStart/loopEnd），彻底消除 WebAudio 循环接缝停顿。
export const AAC_PRIMING_SEC = 1024 / 44100;

export const BGM_LOOP_SEC = {
  bgm_map: ${mapSec.toFixed(6)},
  bgm_run: ${runSec.toFixed(6)},
  bgm_boss: ${bossSec.toFixed(6)},
  bgm_dam_run: ${damRunSec.toFixed(6)},
  bgm_dam_boss: ${damBossSec.toFixed(6)},
  bgm_sanctuary_run: ${sanctuaryRunSec.toFixed(6)},
  bgm_omni_boss: ${omniBossSec.toFixed(6)},
} as const;
`;
writeFileSync(TIMING_OUT, timingFile, 'utf8');
console.log('Done! Generated 43 audio assets in', OUT_DIR, 'and loop timings in', TIMING_OUT);
