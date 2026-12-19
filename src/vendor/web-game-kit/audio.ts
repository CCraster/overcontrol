// AUTO-GENERATED from shared web-game-kit (audio.ts) — DO NOT EDIT DIRECTLY.
// Maintained in monorepo packages/web-game-kit/src/audio.ts (sync via: make web-game-kit-sync)
/** 标准 WebAudio 单次渲染量子（128 采样），用于 iOS 同步手势无杂音解锁硬件音频路由。 */
export const AUDIO_QUANTUM_SAMPLES = 128;

/** AAC / M4A 编码器首帧 priming 静音偏移，循环或冷启动跳过该偏移可避免首帧爆音。 */
export const AAC_PRIMING_OFFSET_SEC = 0.048;

/** WebKit 新建音频源的前瞻渐入锚点延迟（15ms），防止 GainNode 默认值 1.0 漏出首帧「嘟」声。 */
export const DEFAULT_ANTI_POP_LOOKAHEAD_SEC = 0.015;

export interface AudioMixGraphOptions {
  /** 总线主增益（默认 0.94）。 */
  masterGain?: number;
  /** 压缩限幅器参数（默认 threshold -10, knee 12, ratio 4, attack 0.004, release 0.14）。 */
  compressor?: {
    threshold?: number;
    knee?: number;
    ratio?: number;
    attack?: number;
    release?: number;
  };
  /** 是否立即连接至 ctx.destination（默认 true）。 */
  connectOutput?: boolean;
  /** 是否将 bgmBus 默认直连至 masterGain（默认 true；需插入自定义 Ducking 链时传 false）。 */
  connectBgmToMaster?: boolean;
}

export interface AudioMixGraph {
  readonly ctx: AudioContext;
  readonly compressor: DynamicsCompressorNode;
  readonly masterGain: GainNode;
  readonly bgmBus: GainNode;
  readonly sfxBus: GainNode;
  readonly voiceBus: GainNode;
  isOutputConnected(): boolean;
  /** 连接压缩器输出至硬件扬声器（幂等）。 */
  connectOutput(): void;
  /**
   * 切后台或系统音频中断时主线程同步断开扬声器输出：
   * 阻断压缩器前瞻残余样本进入冻结的 CoreAudio 缓冲产生「哔」声，同时保留录屏等其他支路。
   */
  disconnectOutput(): void;
  /** 主线程同步将主增益归零（不走斜坡），配合 disconnectOutput 消除退后台爆音。 */
  silenceMasterImmediate(): void;
}

export interface AntiPopFadeOptions {
  /** 前瞻偏移（秒，默认 0.015）。 */
  lookaheadSec?: number;
  /** 线性渐入时长（秒，默认 0.35）。 */
  fadeDurationSec?: number;
}

export interface AntiPopFadeWindow {
  startAt: number;
  endAt: number;
}

export interface SafeLoopWindow {
  safeStart: number;
  loopStart?: number;
  loopEnd?: number;
}

export interface ManagedVoiceEntry {
  src: AudioBufferSourceNode;
  gain: GainNode;
  panner?: StereoPannerNode;
  priority: number;
  startedAt: number;
  /** 声部被正常释放、抢占淡出结束或 stopAll 清理后触发；由声部池托管 src.onended 时使用。 */
  onReleased?: () => void;
}

export interface SfxVoicePool {
  readonly maxVoices: number;
  size(): number;
  /**
   * 为新音效预留声部槽位：
   * 若已达并发上限，按最低优先级与最早起播顺序平滑抢占（先 3ms 指数淡出再 stop），杜绝硬切咔嗒爆音。
   * 返回 false 表示当前声部全为更高优先级且不可抢占。
   */
  reserveSlot(ctx: AudioContext, incomingPriority?: number): boolean;
  track(entry: ManagedVoiceEntry): void;
  release(entry: ManagedVoiceEntry): void;
  stopAll(): void;
}

export interface AudioClockGuardOptions {
  /** 正常游戏期停钟检测窗口（毫秒，默认 500）。 */
  steadyWindowMs?: number;
  /** 刚回前台尚未通过健康校验时的紧凑检测窗口（毫秒，默认 180）。 */
  verifyWindowMs?: number;
  /** 正常期最小音频时钟前进量（秒，默认 0.05）。 */
  steadyMinAdvanceSec?: number;
  /** 校验期最小音频时钟前进量（秒，默认 0.03）。 */
  verifyMinAdvanceSec?: number;
  /** 正常期最大允许墙钟与音频时钟漂移差（秒，默认 0.4）。 */
  steadyMaxDriftSec?: number;
  /** 校验期最大允许漂移差（秒，默认 0.16）。 */
  verifyMaxDriftSec?: number;
}

export interface DecodedCacheTrimOptions {
  /** 总解码内存预算上限（字节，默认 40 MiB）。 */
  maxTotalBytes?: number;
  /** 可选：某类前缀（如 'voice_'）的独立内存上限（字节）。 */
  categoryPrefix?: string;
  maxCategoryBytes?: number;
  /** 判断键是否允许淘汰（返回 false 保留活跃或常驻音频）。 */
  canEvict: (key: string) => boolean;
}

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

/** 获取浏览器 AudioContext 构造器（兼容 Safari webkitAudioContext）。 */
export function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as AudioWindow).webkitAudioContext || null;
}

/** 安全冻结 AudioParam 当前值（优先 cancelAndHoldAtTime，旧 WebKit/Mock 退化为 cancel + 锚点）。 */
export function holdAudioParam(param: AudioParam, now: number, fallbackValue?: number): void {
  const ext = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
  if (typeof ext.cancelAndHoldAtTime === 'function') {
    ext.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(fallbackValue ?? param.value, now);
  }
}

/** 在同步用户手势调用栈内播 128 采样静音缓冲，唤醒 iOS 硬件音频路由且无起振爆音。 */
export function playSilentUnlockBuffer(ctx: AudioContext): void {
  try {
    const silent = ctx.createBufferSource();
    silent.buffer = ctx.createBuffer(1, AUDIO_QUANTUM_SAMPLES, ctx.sampleRate || 44100);
    silent.connect(ctx.destination);
    silent.start(0);
  } catch {
    // 忽略受限环境或已关闭上下文异常
  }
}

/**
 * 构建带硬限幅压缩器与同步扬声器通断控制的标准三总线混音图：
 * bgmBus / sfxBus / voiceBus -> masterGain -> DynamicsCompressor -> destination。
 * 调用方可在 bgmBus 与 masterGain 之间重连自定义 Ducking 节点链。
 */
export function createAudioMixGraph(ctx: AudioContext, options: AudioMixGraphOptions = {}): AudioMixGraph {
  const compOpts = options.compressor ?? {};
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = compOpts.threshold ?? -10;
  compressor.knee.value = compOpts.knee ?? 12;
  compressor.ratio.value = compOpts.ratio ?? 4;
  compressor.attack.value = compOpts.attack ?? 0.004;
  compressor.release.value = compOpts.release ?? 0.14;

  let outputConnected = false;
  const connectOutput = () => {
    if (ctx.state === 'closed' || outputConnected) return;
    try {
      compressor.connect(ctx.destination);
      outputConnected = true;
    } catch {
      // ignore
    }
  };

  const disconnectOutput = () => {
    if (!outputConnected) return;
    outputConnected = false;
    try {
      compressor.disconnect(ctx.destination);
    } catch {
      try {
        compressor.disconnect();
      } catch {
        // ignore
      }
    }
  };

  if (options.connectOutput !== false) {
    connectOutput();
  }

  const masterGain = ctx.createGain();
  masterGain.gain.value = options.masterGain ?? 0.94;
  masterGain.connect(compressor);

  const bgmBus = ctx.createGain();
  if (options.connectBgmToMaster !== false) {
    bgmBus.connect(masterGain);
  }

  const sfxBus = ctx.createGain();
  sfxBus.connect(masterGain);

  const voiceBus = ctx.createGain();
  voiceBus.connect(masterGain);

  const silenceMasterImmediate = () => {
    if (ctx.state === 'closed') return;
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(0, now);
  };

  return {
    ctx,
    compressor,
    masterGain,
    bgmBus,
    sfxBus,
    voiceBus,
    isOutputConnected: () => outputConnected,
    connectOutput,
    disconnectOutput,
    silenceMasterImmediate,
  };
}

/**
 * 防首帧「嘟」声渐入调度：
 * 先将新建 GainNode 初始值归零并在前瞻锚点（默认 15ms）后线性渐入至目标音量。
 */
export function scheduleAntiPopFadeIn(
  gainNode: GainNode,
  now: number,
  targetGain: number = 1.0,
  options: AntiPopFadeOptions = {},
): AntiPopFadeWindow {
  const lookahead = Math.max(0, options.lookaheadSec ?? DEFAULT_ANTI_POP_LOOKAHEAD_SEC);
  const fadeDur = Math.max(0.001, options.fadeDurationSec ?? 0.35);
  const startAt = now + lookahead;
  const endAt = startAt + fadeDur;
  gainNode.gain.value = 0;
  gainNode.gain.setValueAtTime(0, now);
  gainNode.gain.setValueAtTime(0, startAt);
  gainNode.gain.linearRampToValueAtTime(targetGain, endAt);
  return { startAt, endAt };
}

/** 计算循环 BGM 跳过 AAC 首帧 priming 后的安全起播与循环区间。 */
export function computeSafeLoopWindow(
  durationSec: number,
  exactLoopSec: number,
  primingOffsetSec: number = AAC_PRIMING_OFFSET_SEC,
): SafeLoopWindow {
  const safePriming = Math.max(0, primingOffsetSec);
  if (exactLoopSec > 0 && durationSec > exactLoopSec + safePriming + 0.012) {
    return {
      safeStart: safePriming,
      loopStart: safePriming,
      loopEnd: safePriming + exactLoopSec,
    };
  }
  return { safeStart: 0 };
}

function disconnectVoiceEntry(entry: ManagedVoiceEntry): void {
  try {
    entry.src.disconnect();
  } catch {
    // ignore
  }
  try {
    entry.gain.disconnect();
  } catch {
    // ignore
  }
  try {
    entry.panner?.disconnect();
  } catch {
    // ignore
  }
}

/**
 * 创建带平滑抢占退场的 SFX 并发声部池：
 * 超过 maxVoices 时，对最早的低优先级声部执行 3ms 指数淡出并在 12ms 后停止，避免密集枪声/金币声破音或硬切咔嗒声。
 */
export function createSfxVoicePool(maxVoices: number = 16): SfxVoicePool {
  const active = new Set<ManagedVoiceEntry>();
  const retiring = new Set<ManagedVoiceEntry>();

  const reserveSlot = (ctx: AudioContext, incomingPriority: number = 0): boolean => {
    if (active.size < maxVoices) return true;
    let victim: ManagedVoiceEntry | null = null;
    for (const entry of active) {
      if (entry.priority > incomingPriority) continue;
      if (
        !victim ||
        entry.priority < victim.priority ||
        (entry.priority === victim.priority && entry.startedAt < victim.startedAt)
      ) {
        victim = entry;
      }
    }
    if (!victim) return false;
    active.delete(victim);
    retiring.add(victim);
    const stolen = victim;
    const now = ctx.currentTime;
    try {
      // 先冻结并取消未来斜坡（如渐入包络），避免被后续自动化事件重新拉高增益导致硬切爆音
      holdAudioParam(stolen.gain.gain, now);
      stolen.gain.gain.setTargetAtTime(0, now, 0.003);
      stolen.src.onended = () => {
        stolen.src.onended = null;
        retiring.delete(stolen);
        disconnectVoiceEntry(stolen);
        stolen.onReleased?.();
      };
      stolen.src.stop(now + 0.012);
    } catch {
      stolen.src.onended = null;
      retiring.delete(stolen);
      disconnectVoiceEntry(stolen);
      stolen.onReleased?.();
    }
    return true;
  };

  const track = (entry: ManagedVoiceEntry): void => {
    active.add(entry);
  };

  const release = (entry: ManagedVoiceEntry): void => {
    const removed = active.delete(entry) || retiring.delete(entry);
    entry.src.onended = null;
    disconnectVoiceEntry(entry);
    if (removed) {
      entry.onReleased?.();
    }
  };

  const stopAll = (): void => {
    for (const entry of [...active, ...retiring]) {
      entry.src.onended = null;
      try {
        entry.src.stop();
      } catch {
        // already stopped
      }
      disconnectVoiceEntry(entry);
      entry.onReleased?.();
    }
    active.clear();
    retiring.clear();
  };

  return {
    maxVoices,
    size: () => active.size,
    reserveSlot,
    track,
    release,
    stopAll,
  };
}

/**
 * 检测 iOS WebKit 偶发的「ctx.state === running 但 CoreAudio 硬件时钟停走」假活故障。
 * 切后台恢复后收紧检测窗口至 180ms，正常游玩期按 500ms 窗口检查。
 */
export class AudioClockGuard {
  private readonly steadyWindowMs: number;
  private readonly verifyWindowMs: number;
  private readonly steadyMinAdvanceSec: number;
  private readonly verifyMinAdvanceSec: number;
  private readonly steadyMaxDriftSec: number;
  private readonly verifyMaxDriftSec: number;

  private sample: { wall: number; audio: number } | null = null;
  private needsVerification = false;
  private stallDetected = false;
  private stallAudioTime: number | null = null;

  constructor(options: AudioClockGuardOptions = {}) {
    this.steadyWindowMs = options.steadyWindowMs ?? 500;
    this.verifyWindowMs = options.verifyWindowMs ?? 180;
    this.steadyMinAdvanceSec = options.steadyMinAdvanceSec ?? 0.05;
    this.verifyMinAdvanceSec = options.verifyMinAdvanceSec ?? 0.03;
    this.steadyMaxDriftSec = options.steadyMaxDriftSec ?? 0.4;
    this.verifyMaxDriftSec = options.verifyMaxDriftSec ?? 0.16;
  }

  hasSample(): boolean {
    return this.sample !== null;
  }

  isVerificationPending(): boolean {
    return this.needsVerification;
  }

  isStallFlagged(): boolean {
    return this.stallDetected;
  }

  markNeedsVerification(): void {
    this.needsVerification = true;
  }

  recordBaseline(audioTime: number, wallMs: number = performance.now()): void {
    this.sample = { wall: wallMs, audio: audioTime };
  }

  markHealthy(audioTime: number, wallMs: number = performance.now()): void {
    this.needsVerification = false;
    this.stallDetected = false;
    this.stallAudioTime = null;
    this.sample = { wall: wallMs, audio: audioTime };
  }

  flagStall(audioTime: number | null = null): void {
    this.stallDetected = true;
    this.stallAudioTime = audioTime;
  }

  /** 若此前探针误判慢启动设备停钟，但后续硬件时钟真实推进 >= 0.08s，则自愈清除异常免除重建。 */
  tryClearFalsePositive(ctx: AudioContext, wallMs: number = performance.now()): boolean {
    if (
      this.stallDetected &&
      this.stallAudioTime !== null &&
      ctx.state === 'running' &&
      ctx.currentTime - this.stallAudioTime >= 0.08
    ) {
      this.markHealthy(ctx.currentTime, wallMs);
      return true;
    }
    return false;
  }

  /**
   * 校验当前 running 上下文时钟是否停滞；
   * 若实测时钟正常推进，会调用 markHealthy() 刷新基准并同时清除 needsVerification 与 stallDetected 状态。
   */
  checkStalled(ctx: AudioContext, wallMs: number = performance.now()): boolean {
    const sample = this.sample;
    const minWallMs = this.needsVerification ? this.verifyWindowMs : this.steadyWindowMs;
    if (!sample || ctx.state !== 'running' || wallMs - sample.wall < minWallMs) return false;
    const audio = ctx.currentTime;
    const wallElapsedSec = (wallMs - sample.wall) / 1000;
    const audioElapsedSec = audio - sample.audio;
    const stalled = this.needsVerification
      ? audioElapsedSec < this.verifyMinAdvanceSec || wallElapsedSec - audioElapsedSec >= this.verifyMaxDriftSec
      : audioElapsedSec < this.steadyMinAdvanceSec || wallElapsedSec - audioElapsedSec >= this.steadyMaxDriftSec;
    if (!stalled) {
      this.markHealthy(audio, wallMs);
    }
    return stalled;
  }

  reset(): void {
    this.sample = null;
    this.needsVerification = false;
    this.stallDetected = false;
    this.stallAudioTime = null;
  }
}

/** 按 Float32 PCM 精确估算已解码 AudioBuffer 内存占用（声道 × 采样点 × 4 字节，兼容仅含 duration 的轻量对象）。 */
export function estimateAudioBufferBytes(
  buffer: Partial<Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'duration'>>,
): number {
  const channels = Math.max(
    1,
    typeof buffer.numberOfChannels === 'number' && Number.isFinite(buffer.numberOfChannels)
      ? buffer.numberOfChannels
      : 2,
  );
  const length =
    typeof buffer.length === 'number' && Number.isFinite(buffer.length)
      ? Math.max(0, buffer.length)
      : typeof buffer.duration === 'number' && Number.isFinite(buffer.duration)
        ? Math.max(0, Math.round(buffer.duration * 44100))
        : 0;
  return channels * length * 4;
}

/** 按 Map 插入顺序（LRU）裁剪已解码音频缓存，保护活跃/常驻键，防止 iOS WebKit 内存超限被杀页。 */
export function trimDecodedBufferCache(
  cache: Map<string, AudioBuffer>,
  options: DecodedCacheTrimOptions,
): number {
  const maxTotalBytes = options.maxTotalBytes ?? 40 * 1024 * 1024;
  const categoryPrefix = options.categoryPrefix;
  const hasCategoryCap = Boolean(categoryPrefix) && options.maxCategoryBytes !== undefined;
  const maxCategoryBytes = options.maxCategoryBytes ?? Infinity;

  let totalBytes = 0;
  let categoryBytes = 0;
  for (const [key, buffer] of cache) {
    const bytes = estimateAudioBufferBytes(buffer);
    totalBytes += bytes;
    if (hasCategoryCap && key.startsWith(categoryPrefix!)) {
      categoryBytes += bytes;
    }
  }

  let evictedCount = 0;
  for (const [key, buffer] of cache) {
    const overTotal = totalBytes > maxTotalBytes;
    const overCategory = hasCategoryCap && categoryBytes > maxCategoryBytes;
    if (!overTotal && !overCategory) break;
    const inCategory = hasCategoryCap && key.startsWith(categoryPrefix!);
    // 仅超出分类预算时只淘汰该分类内条目，避免误删其他常驻/音效缓存
    if (!overTotal && !inCategory) continue;
    if (!options.canEvict(key)) continue;
    cache.delete(key);
    const bytes = estimateAudioBufferBytes(buffer);
    totalBytes -= bytes;
    if (inCategory) {
      categoryBytes -= bytes;
    }
    evictedCount += 1;
  }
  return evictedCount;
}
