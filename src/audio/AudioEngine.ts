import type { ActId } from '../content/campaign';
import { STAGE_VOICES } from '../content/stageVoices';
import { VOICE_MAP, VOICE_VARIANT_POOLS, getVoiceTier, type InterfaceVoiceId, type VoiceTier } from '../content/voices';
import type { VoiceLineDef, WeaponId } from '../content/types';
import type { SimEvent } from '../engine/types';
import type { PlayerSettings } from '../storage/saveStore';
import { BGM_LOOP_SEC } from './bgmTiming';

export type MusicIntensity = 'map' | 'run' | 'overclock' | 'boss2';

export interface ActiveSubtitle {
  id: string;
  speaker: VoiceLineDef['speaker'];
  speakerName: string;
  text: string;
  expiresAt: number;
  tier?: VoiceTier;
}

type SfxKey =
  | 'sfx_shot_rivet'
  | 'sfx_shot_gatling'
  | 'sfx_shot_shotgun'
  | 'sfx_shot_pulse'
  | 'sfx_shot_missile'
  | 'sfx_shot_burst'
  | 'sfx_shot_arc'
  | 'sfx_shot_sonic'
  | 'sfx_hit_ceramic'
  | 'sfx_hit_crit'
  | 'sfx_hit_shield'
  | 'sfx_prop_block'
  | 'sfx_chain_arc'
  | 'sfx_kill_shatter'
  | 'sfx_gate_charge'
  | 'sfx_gate_override'
  | 'sfx_crate_smash'
  | 'sfx_mech_drop'
  | 'sfx_turret_deploy'
  | 'sfx_boss_phase'
  | 'sfx_segment_clear'
  | 'sfx_defeat'
  | 'sfx_ui_switch'
  | 'sfx_ui_deploy'
  | 'sfx_paper_rip'
  | 'sfx_boss_entry'
  | 'sfx_rail_charge'
  | 'sfx_rail_fire'
  | 'sfx_liberation'
  | 'sfx_arc_zap'
  | 'sfx_breaker_cut'
  | 'sfx_pylon_emp'
  | 'sfx_mirage_shatter'
  | 'sfx_plaque_smash'
  | 'sfx_master_switch'
  | 'sfx_ally_relay';

type BgmKey =
  | 'bgm_map'
  | 'bgm_run'
  | 'bgm_boss'
  | 'bgm_dam_run'
  | 'bgm_dam_boss'
  | 'bgm_sanctuary_run'
  | 'bgm_omni_boss';

const HOME_SFX: readonly SfxKey[] = [
  'sfx_ui_switch', 'sfx_ui_deploy', 'sfx_paper_rip', 'sfx_shot_rivet', 'sfx_shot_pulse', 'sfx_shot_arc',
];
const BOSS_SFX: readonly SfxKey[] = [
  'sfx_boss_entry', 'sfx_boss_phase', 'sfx_rail_charge', 'sfx_rail_fire', 'sfx_liberation',
];
const COMBAT_SFX: readonly SfxKey[] = [
  'sfx_shot_gatling',
  'sfx_shot_shotgun',
  'sfx_shot_missile',
  'sfx_shot_burst',
  'sfx_shot_sonic',
  'sfx_hit_ceramic',
  'sfx_hit_crit',
  'sfx_hit_shield',
  'sfx_prop_block',
  'sfx_chain_arc',
  'sfx_kill_shatter',
  'sfx_gate_charge',
  'sfx_gate_override',
  'sfx_crate_smash',
  'sfx_mech_drop',
  'sfx_turret_deploy',
  'sfx_segment_clear',
  'sfx_defeat',
];

const ACT_EXTRA_SFX: Record<ActId, readonly SfxKey[]> = {
  act1: [],
  act2: ['sfx_arc_zap', 'sfx_breaker_cut', 'sfx_pylon_emp'],
  act3: ['sfx_mirage_shatter', 'sfx_plaque_smash', 'sfx_master_switch', 'sfx_ally_relay'],
};

const ACT_BGM_MAP: Record<ActId, { run: BgmKey; boss: BgmKey }> = {
  act1: { run: 'bgm_run', boss: 'bgm_boss' },
  act2: { run: 'bgm_dam_run', boss: 'bgm_dam_boss' },
  act3: { run: 'bgm_sanctuary_run', boss: 'bgm_omni_boss' },
};

const WEAPON_SFX_MAP: Record<WeaponId, { key: SfxKey; gain: number; cooldownMs: number }> = {
  rivet_rifle: { key: 'sfx_shot_rivet', gain: 0.5, cooldownMs: 68 },
  dual_pulse: { key: 'sfx_shot_pulse', gain: 0.52, cooldownMs: 62 },
  overload_gatling: { key: 'sfx_shot_gatling', gain: 0.54, cooldownMs: 56 },
  breach_shotgun: { key: 'sfx_shot_shotgun', gain: 0.78, cooldownMs: 110 },
  micro_missiles: { key: 'sfx_shot_missile', gain: 0.68, cooldownMs: 120 },
  arc_coil: { key: 'sfx_shot_arc', gain: 0.58, cooldownMs: 74 },
  sonic_cannon: { key: 'sfx_shot_sonic', gain: 0.74, cooldownMs: 125 },
};

const GATE_PITCH_RATIOS = [1.0, 1.122, 1.26, 1.498, 1.682, 2.0];

const CRITICAL_EPILOGUE_VOICE_IDS = new Set<string>(
  Object.values(STAGE_VOICES).flatMap(stage => [
    stage.clear, ...Object.values(stage.squadClear ?? {}), ...(stage.followUp ? [stage.followUp] : []),
  ]),
);

function decodedBytes(buffer: AudioBuffer): number {
  return (buffer.length ?? Math.round(buffer.duration * 44100)) * (buffer.numberOfChannels ?? 2) * 4;
}

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

/**
 * OVERCONTROL 混合音频引擎（全面对齐 iOS Safari / WKWebView / PWA 后台音频恢复工程底线）：
 * 1. 遵循 WebKit CoreAudio 实机铁律：切后台绝不手动调用 ctx.suspend()，而是同步主总线归零、断开扬声器输出、
 *    停掉全部活跃声源（配乐/淡出配乐/人声/SFX/合成振荡器）并记录断点；
 * 2. 完整监听 visibilitychange / pagehide / blur / pageshow(含 BFCache) / focus / ctx.onstatechange（覆盖 WebKit interrupted），
 *    隔离系统中断期间的普通音效重连，配合固定截止时间的挂死恢复检测与时钟健康探针自愈重建上下文；
 * 3. 加载 3 幕 7 首无缝回卷配乐 + 36 条差异化重击 SFX + 全剧情与场景中文配音（播音自动 Ducking BGM）。
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private dramaticGain: GainNode | null = null;
  private dramaticSilence = false;
  private beatGain: GainNode | null = null;
  private bossPreloaded = false;
  private pendingTutorial: { id: string; expiresAt: number } | null = null;
  private damageDuck: GainNode | null = null;
  private lastHeartbeat = -Infinity;
  private lastRewardChord = -Infinity;

  private buffers = new Map<string, AudioBuffer>();
  private rawBgmBytes = new Map<string, ArrayBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();

  private activeBgmKey: BgmKey | null = null;
  private activeBgmSource: AudioBufferSourceNode | null = null;
  private activeBgmGain: GainNode | null = null;
  private activeBgmStartedAt = 0;
  private activeBgmFadeInStartAt = 0;
  private activeBgmFadeInEndAt = 0;
  private pausedBgm: { key: BgmKey; offset: number } | null = null;
  private fadingBgmNodes = new Set<{ src: AudioBufferSourceNode; gain: GainNode; timer: number }>();

  private settings: PlayerSettings;
  private currentActId: ActId = 'act1';
  /** G8 / P1-12 切幕音频域世代号：用于阻断切幕前已发出的旧幕异步 fetch/decode 回写污染新幕缓存 */
  private actScopeVersion = 0;
  private desiredBgm: BgmKey = 'bgm_map';
  private desiredIntensity: MusicIntensity = 'map';
  private inactive = false;
  private disposed = false;
  private pendingResume = false;
  /** 系统音频会话中断态（如 iOS AVAudioSession interrupted）：期间禁止普通 SFX/语音请求自动恢复或创建上下文 */
  private systemInterrupted = false;
  /** 生命周期世代号：每次退后台、系统中断或上下文释放时递增，用于阻断跨生命周期的迟到解码/补播回调 */
  private lifecycleEpoch = 0;
  private outputConnected = false;
  /** 每次挂起周期内仅允许自动无手势尝试恢复一次，防止每帧 SFX 触发高频无效 resume() 冲垮 WebKit 音频状态机 */
  private nonGestureResumeAttempted = false;
  /** 切后台或系统打断返回前台后，须实测硬件音频时钟确实推进才解除校验态 */
  private needsClockVerification = false;
  /** 每个恢复周期仅建立一次时钟采样基准与 350ms 停钟探针，避免未加载完 BGM 时的连续触摸反复刷新检测窗口 */
  private clockCheckArmedForCycle = false;
  private healthCheckTimer = 0;
  /** 手势恢复固定超时截止墙钟（同一恢复周期内连续手势不得推迟该截止时间） */
  private gestureResumeDeadlineWallMs: number | null = null;
  private gestureResumeDeadlineTimer = 0;
  /** 无手势 resume() 永久 pending 时的固定超时探测计时器与当前周期在途尝试集合，兼容 visibilitychange+pageshow 双发及跨周期迟到回调 */
  private nonGesturePendingTimer = 0;
  private resumeAttemptSeq = 0;
  private inFlightNonGestureResumeIds = new Set<number>();
  private clockSample: { wall: number; audio: number } | null = null;
  /** 看门狗或前台健康探针检测到硬件音频时钟滞后/停钟时置位，确保下次手势恢复必定重建上下文（P1-11） */
  private clockStallDetected = false;
  /** 前台探针判定停钟瞬间的 audioTime 快照；若后续真实硬件时钟自行恢复推进，则免除不必要的重建 */
  private clockStallAudioTime: number | null = null;
  private lastWakeKickWallMs = 0;

  private activeSfxCount = 0;
  private activeSfxNodes = new Set<{ src: AudioBufferSourceNode; gain: GainNode; panner?: StereoPannerNode }>();
  private activeOscillators = new Set<{ osc: OscillatorNode; gain: GainNode; channel: 'sfx' | 'voice' }>();
  private pendingSfxReplays = new Map<SfxKey, number>();
  private sfxReplaySeq = 0;
  /** 冷启动异步 resume() 尚未进入 running 期间暂存的可补播短音效（如首页首次试射、撕单、Boss 进场） */
  private deferredReplaySfx = new Map<
    SfxKey,
    {
      opts: { gain?: number; pan?: number; rate?: number; priority?: boolean };
      startWallMs: number;
      startEpoch: number;
      sfxMuteEpoch: number;
    }
  >();
  /** SFX 静音世代号：用户静音 SFX 时递增，彻底作废在途未解码或未恢复的旧补播回调 */
  private sfxMuteEpoch = 0;
  /** 标记当前活跃语音是否仅走纯字幕兜底（无真实音频播放，例如 voiceVolume=0 或解码失败），避免停钟重建误降 BGM Ducking */
  private voiceSubtitleOnly = false;
  /** AudioContext 世代编号：上下文重建后递增，阻断旧上下文迟到的 onended 污染新上下文计数（P1-11） */
  private ctxGeneration = 0;
  private lastShotMs = 0;
  private lastHitMs = -Infinity;
  private lastShieldMs = -Infinity;
  private lastCritMs = -Infinity;
  private lastHeavyHitMs = -Infinity;
  private lastPropBlockMs = 0;
  private lastChainArcMs = 0;
  private lastGateHitMs = 0;
  private gateNoteStep = 0;
  private hitComboStep = 0;
  private lastHitComboMs = -Infinity;
  private lastDebrisClinkMs = -Infinity;
  private lastHitmarkerMs = -Infinity;

  private variantCursor = new Map<string, number>();
  private voiceCooldowns = new Map<string, number>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceGain: GainNode | null = null;
  private activeVoiceLineId: string | null = null;
  private activeVoiceTier: VoiceTier | null = null;
  private activeVoiceStartedAt = 0;
  private activeVoiceStartedWallMs = 0;
  private activeVoiceOffsetSec = 0;
  private activeVoiceDurationSec = 0;
  private watchdogFallbackVoiceLog: Array<{ id: string; playedSec: number; durationSec: number }> = [];
  private voiceState: 'idle' | 'waiting_resume' | 'decoding' | 'playing' | 'paused_bg' = 'idle';
  private pendingVoicePlayback: { lineId: string; tier: VoiceTier; token: number; offsetSec: number } | null = null;
  /** 纯字幕剧情在后台/系统中断期间冻结的剩余展示时长，独立于 pendingVoicePlayback 以免误压 Ducking */
  private pausedSubtitlePlayback: { token: number; remainingMs: number } | null = null;
  private storyVoiceQueue: string[] = [];
  private voicePlayToken = 0;
  private currentSubtitlePriority = -1;
  private currentSubtitleUntil = 0;
  private onSubtitle?: (sub: ActiveSubtitle | null) => void;
  private onAudioUnlocked?: (unlocked: boolean) => void;
  private lastNotifiedUnlocked = false;
  private subtitleClearTimer = 0;
  private playedVoiceLog: string[] = [];
  private completedVoiceLog: Array<{ id: string; durationSec: number }> = [];

  constructor(
    settings: PlayerSettings,
    onSubtitle?: (sub: ActiveSubtitle | null) => void,
    onAudioUnlocked?: (unlocked: boolean) => void,
  ) {
    this.settings = { ...settings };
    this.onSubtitle = onSubtitle;
    this.onAudioUnlocked = onAudioUnlocked;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', this.onPageShow as EventListener);
      window.addEventListener('focus', this.onForeground);
      window.addEventListener('blur', this.onBackground);
      window.addEventListener('pagehide', this.onBackground);
      window.addEventListener('pointerdown', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('pointerup', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('touchstart', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('touchend', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('click', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('keydown', this.onUserGesture, { capture: true, passive: true });
    }
  }

  private isPageHidden(): boolean {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  }

  private expectsBgmPlaying(): boolean {
    return this.settings.bgmVolume > 0.001;
  }

  private clearHealthCheckTimer(): void {
    if (this.healthCheckTimer && typeof window !== 'undefined') {
      window.clearTimeout(this.healthCheckTimer);
    }
    this.healthCheckTimer = 0;
  }

  private clearNonGesturePendingWatch(): void {
    if (this.nonGesturePendingTimer && typeof window !== 'undefined') {
      window.clearTimeout(this.nonGesturePendingTimer);
    }
    this.nonGesturePendingTimer = 0;
    this.inFlightNonGestureResumeIds.clear();
  }

  private clearResumeDeadlineTimers(): void {
    if (typeof window !== 'undefined') {
      if (this.gestureResumeDeadlineTimer) window.clearTimeout(this.gestureResumeDeadlineTimer);
    }
    this.gestureResumeDeadlineTimer = 0;
    this.gestureResumeDeadlineWallMs = null;
    this.clearNonGesturePendingWatch();
  }

  /** 安全保持当前自动化音频参数值（优先 cancelAndHoldAtTime，旧 WebKit/Mock 退化为 cancel + 锚点） */
  private holdAudioParam(param: AudioParam, now: number, fallbackValue?: number): void {
    const ext = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
    if (typeof ext.cancelAndHoldAtTime === 'function') {
      ext.cancelAndHoldAtTime(now);
    } else {
      param.cancelScheduledValues(now);
      param.setValueAtTime(fallbackValue ?? param.value, now);
    }
  }

  /** 为同一次恢复周期设置不可推迟的固定手势恢复截止时间，防止连续触摸反复刷新 350ms 计时器导致永不重建。 */
  private armGestureResumeDeadline(ctx: AudioContext): void {
    if (this.gestureResumeDeadlineWallMs !== null) return;
    const nowWall = performance.now();
    this.gestureResumeDeadlineWallMs = nowWall + 350;
    if (typeof window === 'undefined') return;
    this.gestureResumeDeadlineTimer = window.setTimeout(() => {
      this.gestureResumeDeadlineTimer = 0;
      if (this.disposed || this.inactive || this.isPageHidden() || this.ctx !== ctx || ctx.state === 'closed') return;
      if ((ctx.state as string) !== 'running') {
        this.clockStallDetected = true;
        this.clockStallAudioTime = null;
        this.pendingResume = true;
      }
    }, 350);
  }

  /** 监测无手势自动 resume() 返回永久 pending Promise 的卡死态：同一恢复周期内保留首次 900ms 截止并追踪全部在途请求，任一在途未决期间旧请求拒绝均不得取消探针。 */
  private armNonGesturePendingWatch(ctx: AudioContext, attemptId: number): void {
    if (typeof window === 'undefined') return;
    this.inFlightNonGestureResumeIds.add(attemptId);
    if (this.nonGesturePendingTimer) return;
    this.nonGesturePendingTimer = window.setTimeout(() => {
      this.nonGesturePendingTimer = 0;
      this.inFlightNonGestureResumeIds.clear();
      if (this.disposed || this.inactive || this.isPageHidden() || this.ctx !== ctx || ctx.state === 'closed') return;
      if ((ctx.state as string) !== 'running') {
        this.clockStallDetected = true;
        this.clockStallAudioTime = null;
        this.pendingResume = true;
      }
    }, 900);
  }

  private connectDestinationOutput(): void {
    if (!this.compressor || !this.ctx || this.ctx.state === 'closed' || this.outputConnected) return;
    try {
      this.compressor.connect(this.ctx.destination);
      this.outputConnected = true;
    } catch {
      // ignore
    }
  }

  /** 切后台或系统中断时立刻断开扬声器输出通路（保留录屏流），阻断压缩器前瞻残余样本进入冻结的硬件缓冲导致「哔」声。 */
  private disconnectDestinationOutput(): void {
    if (!this.compressor || !this.ctx || !this.outputConnected) return;
    this.outputConnected = false;
    try {
      this.compressor.disconnect(this.ctx.destination);
    } catch {
      try {
        this.compressor.disconnect();
      } catch {
        // ignore
      }
    }
  }

  private registerOscillator(
    osc: OscillatorNode,
    gain: GainNode,
    channel: 'sfx' | 'voice',
    onEndedExtra?: () => void,
  ): void {
    const entry = { osc, gain, channel };
    this.activeOscillators.add(entry);
    osc.onended = () => {
      if (this.activeOscillators.delete(entry)) {
        try {
          osc.disconnect();
        } catch {
          // ignore
        }
        try {
          gain.disconnect();
        } catch {
          // ignore
        }
      }
      onEndedExtra?.();
    };
  }

  private stopOscillators(channel?: 'sfx' | 'voice'): void {
    for (const entry of Array.from(this.activeOscillators)) {
      if (channel && entry.channel !== channel) continue;
      this.activeOscillators.delete(entry);
      entry.osc.onended = null;
      try {
        entry.osc.stop();
      } catch {
        // already stopped
      }
      try {
        entry.osc.disconnect();
      } catch {
        // ignore
      }
      try {
        entry.gain.disconnect();
      } catch {
        // ignore
      }
    }
  }

  private stopFadingBgm(): void {
    for (const entry of this.fadingBgmNodes) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(entry.timer);
      }
      entry.src.onended = null;
      try {
        entry.src.stop();
      } catch {
        // already stopped
      }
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
    }
    this.fadingBgmNodes.clear();
  }

  /** 同步停止并断开短时音效源与合成振荡器；默认停全部通道（切后台防「哔」声），指定 'sfx' 时仅停 SFX 通道保留语音提示音。 */
  private stopAllTransientAudio(channel?: 'sfx'): void {
    for (const entry of this.activeSfxNodes) {
      entry.src.onended = null;
      try {
        entry.src.stop();
      } catch {
        // already stopped
      }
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
    this.activeSfxNodes.clear();
    this.activeSfxCount = 0;
    this.stopOscillators(channel);
  }

  /** 回前台或手势恢复后延迟探测硬件时钟与上下文状态，及时检出 running 假活（时钟停走）或手势卡死。 */
  private scheduleForegroundHealthCheck(ctx: AudioContext, baselineAudioTime: number, fromGesture: boolean): void {
    this.clearHealthCheckTimer();
    if (typeof window === 'undefined' || this.disposed || this.inactive || this.isPageHidden()) return;
    this.healthCheckTimer = window.setTimeout(() => {
      this.healthCheckTimer = 0;
      if (this.disposed || this.inactive || this.isPageHidden() || this.ctx !== ctx || ctx.state === 'closed') return;
      const state = ctx.state as string;
      if (state !== 'running') {
        this.pendingResume = true;
        if (fromGesture) {
          this.clockStallDetected = true;
          this.clockStallAudioTime = null;
        }
        return;
      }
      const audioElapsed = ctx.currentTime - baselineAudioTime;
      if (audioElapsed >= 0.04) {
        this.needsClockVerification = false;
        this.clockStallDetected = false;
        this.clockStallAudioTime = null;
        this.clockSample = { wall: performance.now(), audio: ctx.currentTime };
      } else {
        this.clockStallDetected = true;
        this.clockStallAudioTime = ctx.currentTime;
        this.pendingResume = true;
      }
    }, 350);
  }

  private getAudioConstructor(): typeof AudioContext | null {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || (window as AudioWindow).webkitAudioContext || null;
  }

  private createGraph(ctx: AudioContext): void {
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;
    this.compressor.connect(ctx.destination);
    this.outputConnected = true;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.94;
    this.masterGain.connect(this.compressor);

    this.duckGain = ctx.createGain();
    // 新建或停钟重建上下文时直接依据保留的语音状态、待续播记录与剧情队列锚定 Duck 初始增益，防止 180ms 提前重建漏出 1.0 满音量
    this.duckGain.gain.value = this.shouldDuckBgm() ? 0.42 : 1;
    this.duckGain.connect(this.masterGain);

    this.bgmBus = ctx.createGain();
    this.bgmBus.gain.value = this.settings.bgmVolume * 0.54;
    // 战损与人声的音量包络互不取消。语音中受伤也能在 180ms 后恢复到播报音量。
    this.damageDuck = ctx.createGain();
    this.damageDuck.connect(this.duckGain);
    // 三种压低配乐的包络独立调度。重建音频上下文时保留当前剧情的静默状态。
    this.dramaticGain = ctx.createGain();
    this.dramaticGain.gain.value = this.dramaticSilence ? 0.025 : 1;
    this.beatGain = ctx.createGain();
    this.bgmBus.connect(this.dramaticGain);
    this.dramaticGain.connect(this.beatGain);
    this.beatGain.connect(this.damageDuck);
    this.lastHeartbeat = -Infinity;
    this.lastRewardChord = -Infinity;

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.settings.sfxVolume * 0.9;
    this.sfxBus.connect(this.masterGain);

    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = this.settings.voiceVolume * 0.88;
    this.voiceBus.connect(this.masterGain);

    ctx.onstatechange = this.onStateChange;
  }

  /**
   * 检测 iOS WebKit 偶发的“状态显示 running 但 CoreAudio 时钟停滞”现象（P1-11）：
   * 正常游戏期间按 500ms 窗口检查；刚从后台切回前台且尚未通过健康探针前，收紧至 180ms 避免首次触屏落入盲区。
   */
  private clockStalled(ctx: AudioContext): boolean {
    const sample = this.clockSample;
    const wall = performance.now();
    const minWallMs = this.needsClockVerification ? 180 : 500;
    if (!sample || ctx.state !== 'running' || wall - sample.wall < minWallMs) return false;
    const audio = ctx.currentTime;
    const wallElapsedSec = (wall - sample.wall) / 1000;
    const audioElapsedSec = audio - sample.audio;
    const stalled = this.needsClockVerification
      ? audioElapsedSec < 0.03 || wallElapsedSec - audioElapsedSec >= 0.16
      : audioElapsedSec < 0.05 || wallElapsedSec - audioElapsedSec >= 0.4;
    if (!stalled) {
      this.clockSample = { wall, audio };
      this.needsClockVerification = false;
      this.clockStallAudioTime = null;
    }
    return stalled;
  }

  private releaseContext(ctx: AudioContext): void {
    ctx.onstatechange = null;
    this.lifecycleEpoch += 1;
    this.clearHealthCheckTimer();
    this.clearResumeDeadlineTimers();
    this.ctxGeneration += 1;
    this.disconnectDestinationOutput();
    this.stopBgmImmediate();
    this.stopActiveVoice();
    this.stopAllTransientAudio();
    this.buffers.clear();
    this.loadingPromises.clear();
    this.compressor = null;
    this.masterGain = null;
    this.duckGain = null;
    this.damageDuck = null;
    this.beatGain = null;
    this.dramaticGain = null;
    this.bossPreloaded = false;
    this.bgmBus = null;
    this.sfxBus = null;
    this.voiceBus = null;
    this.outputConnected = false;
    this.systemInterrupted = false;
    this.nonGestureResumeAttempted = false;
    this.needsClockVerification = false;
    this.clockCheckArmedForCycle = false;
    this.activeBgmFadeInStartAt = 0;
    this.activeBgmFadeInEndAt = 0;
    this.pendingSfxReplays.clear();
    this.deferredReplaySfx.clear();
    this.clockSample = null;
    this.clockStallDetected = false;
    this.clockStallAudioTime = null;
    this.lastWakeKickWallMs = 0;
    if (this.ctx === ctx) this.ctx = null;
    try {
      void ctx.close().catch(() => {});
    } catch {
      // ignore closed context
    }
  }

  private ensureContext(fromGesture = false): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
    const rawState = this.ctx ? (this.ctx.state as string) : null;
    // 非手势调用在后台、页面不可见、系统音频中断态或上下文已进入 interrupted（即使 onstatechange 尚未交付）时严禁创建或恢复上下文
    if (!fromGesture && (this.inactive || this.isPageHidden() || this.systemInterrupted || rawState === 'interrupted')) {
      if (rawState === 'interrupted') {
        this.systemInterrupted = true;
        this.nonGestureResumeAttempted = true;
      }
      return null;
    }

    if (fromGesture) {
      this.systemInterrupted = false;
      // 若同一次恢复周期的手势固定截止时间已到期而上下文仍未进入 running，立刻标定停钟以触发重建
      if (
        this.ctx &&
        this.ctx.state !== 'running' &&
        this.gestureResumeDeadlineWallMs !== null &&
        performance.now() >= this.gestureResumeDeadlineWallMs
      ) {
        this.clockStallDetected = true;
        this.clockStallAudioTime = null;
      }
    }

    // 若前台探针曾误判慢启动设备为停钟，但手势到达时真实硬件时钟已稳定推进，则直接清除异常标记并重建采样基准免除误重建
    if (
      this.ctx &&
      fromGesture &&
      this.clockStallDetected &&
      this.clockStallAudioTime !== null &&
      this.ctx.state === 'running' &&
      this.ctx.currentTime - this.clockStallAudioTime >= 0.08
    ) {
      this.clockStallDetected = false;
      this.clockStallAudioTime = null;
      this.needsClockVerification = false;
      this.clockSample = { wall: performance.now(), audio: this.ctx.currentTime };
    }

    if (
      this.ctx &&
      (this.ctx.state === 'closed' || (fromGesture && (this.clockStallDetected || this.clockStalled(this.ctx))))
    ) {
      this.rememberBgmPosition();
      // 上下文因时钟停滞或关闭重建前，必须先挂起并记录当前剧情语音断点，新上下文就绪后无缝续播（P1-11）
      this.pauseStoryVoiceForSuspension();
      this.releaseContext(this.ctx);
    }

    if (!this.ctx) {
      const AudioCtx = this.getAudioConstructor();
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.needsClockVerification = false;
      this.nonGestureResumeAttempted = false;
      this.systemInterrupted = false;
      this.createGraph(this.ctx);
      this.preloadAssets();
      if (this.desiredIntensity !== 'map') this.preloadCombatAssets();
      if (this.desiredIntensity === 'boss2') this.preloadBossAssets();
    }

    if (fromGesture && !this.inactive && (this.pendingResume || !this.outputConnected || this.ctx.state !== 'running')) {
      this.playSilentUnlockSample(this.ctx);
      this.resumePlayback(true);
    } else if (
      !this.inactive &&
      !this.isPageHidden() &&
      !this.systemInterrupted &&
      this.gestureResumeDeadlineWallMs === null &&
      this.ctx.state !== 'running' &&
      !this.nonGestureResumeAttempted
    ) {
      this.resumePlayback(false);
    }
    return this.ctx;
  }

  /** iOS 要求在同步用户手势调用栈内播放 128 采样静音缓冲（标准 WebAudio 渲染量子）并调用 resume，以唤醒硬件音频路由并避免硬件 DAC 起振杂音。 */
  private playSilentUnlockSample(ctx: AudioContext): void {
    try {
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 128, ctx.sampleRate || 44100);
      silent.connect(ctx.destination);
      silent.start(0);
    } catch {
      // ignore
    }
  }

  private resumePlayback(fromGesture = false): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed || this.inactive || this.isPageHidden() || ctx.state === 'closed') return;
    if (!fromGesture) {
      if (this.systemInterrupted) return;
      if (this.nonGestureResumeAttempted && ctx.state !== 'running') return;
      this.nonGestureResumeAttempted = true;
    } else {
      this.systemInterrupted = false;
    }
    this.pendingResume = true;
    const attemptId = ++this.resumeAttemptSeq;
    const startEpoch = this.lifecycleEpoch;
    let settled = false;
    try {
      const task = ctx.resume();
      this.completeResume(ctx, fromGesture);
      if ((ctx.state as string) !== 'running') {
        if (fromGesture) {
          this.armGestureResumeDeadline(ctx);
        } else {
          this.armNonGesturePendingWatch(ctx, attemptId);
        }
      }
      if (task && typeof task.then === 'function') {
        void task.then(
          () => {
            settled = true;
            if (!fromGesture && this.inFlightNonGestureResumeIds.delete(attemptId) && this.inFlightNonGestureResumeIds.size === 0) {
              this.clearNonGesturePendingWatch();
            }
            if (this.ctx !== ctx || this.disposed || this.lifecycleEpoch !== startEpoch) return;
            this.completeResume(ctx, fromGesture);
          },
          () => {
            settled = true;
            if (!fromGesture && this.inFlightNonGestureResumeIds.delete(attemptId) && this.inFlightNonGestureResumeIds.size === 0) {
              this.clearNonGesturePendingWatch();
            }
            if (
              this.ctx === ctx &&
              !this.disposed &&
              this.lifecycleEpoch === startEpoch &&
              ctx.state !== 'closed' &&
              ctx.state !== 'running'
            ) {
              this.pendingResume = true;
              if (fromGesture) {
                this.clockStallDetected = true;
                this.clockStallAudioTime = null;
              }
            }
          },
        );
      } else {
        settled = true;
      }
    } catch {
      settled = true;
      this.pendingResume = true;
      if (fromGesture) {
        this.clockStallDetected = true;
        this.clockStallAudioTime = null;
      }
    }
    if (settled && !fromGesture && this.inFlightNonGestureResumeIds.delete(attemptId) && this.inFlightNonGestureResumeIds.size === 0) {
      this.clearNonGesturePendingWatch();
    }
  }

  private completeResume(ctx: AudioContext, fromGesture = false): void {
    if (this.ctx !== ctx || this.disposed || this.inactive || this.isPageHidden() || ctx.state !== 'running') return;
    this.systemInterrupted = false;
    this.clearResumeDeadlineTimers();

    const audioNow = ctx.currentTime;
    // 每个新上下文首次进入 running 时必须无条件建立时钟采样基准并通知解锁（不依赖 BGM 是否开启）
    if (this.clockSample === null) {
      this.clockSample = { wall: performance.now(), audio: audioNow };
    }
    if (!this.lastNotifiedUnlocked) {
      this.lastNotifiedUnlocked = true;
      this.onAudioUnlocked?.(true);
    }

    // 幂等保护：同一次恢复周期内同步分支已完成后，后续异步 resume.then / statechange 不再重复调用 restoreGains 覆盖 Ducking（P1-17）
    const wasPending = this.pendingResume;
    const needsOutput = !this.outputConnected;
    const needsBgm = this.expectsBgmPlaying() && !this.activeBgmSource;
    const needsVoice =
      Boolean(this.pendingVoicePlayback) ||
      Boolean(this.pausedSubtitlePlayback) ||
      (this.voiceState === 'idle' && !this.activeVoiceLineId && this.storyVoiceQueue.length > 0);
    const needsDeferredSfx = this.deferredReplaySfx.size > 0;
    if (!wasPending && !needsOutput && !needsBgm && !needsVoice && !needsDeferredSfx) {
      return;
    }

    // 将 BGM 加载重试与上下文恢复完成彻底分离：一个恢复周期仅建立一次时钟采样基准与 350ms 停钟探针，
    // 等待配乐加载期间的连续手势绝不得刷新 clockSample 或推迟停钟检测窗口。
    const isContextRecovery = wasPending || needsOutput;
    if (isContextRecovery) {
      if (!this.clockCheckArmedForCycle) {
        this.clockSample = { wall: performance.now(), audio: audioNow };
      }
      this.pendingResume = false;
      this.restoreGains();
    }
    this.ensureBgmPlaying(isContextRecovery);
    this.resumePendingVoiceIfNeeded();
    this.flushDeferredReplaySfx();
    if (this.needsClockVerification && !this.clockCheckArmedForCycle) {
      this.clockCheckArmedForCycle = true;
      this.scheduleForegroundHealthCheck(ctx, audioNow, fromGesture);
    }
  }

  /** 判断当前是否仍有可发声语音处于播放、解码、待续播、后台暂停或排队态；纯字幕兜底（或人声静音）绝不压低 BGM */
  private shouldDuckBgm(): boolean {
    if (this.settings.voiceVolume <= 0.01) return false;
    if (
      this.voiceSubtitleOnly &&
      this.storyVoiceQueue.length === 0 &&
      !this.pendingVoicePlayback &&
      !this.activeVoiceSource
    ) {
      return false;
    }
    return (
      this.voiceState === 'playing' ||
      this.voiceState === 'decoding' ||
      this.voiceState === 'waiting_resume' ||
      this.voiceState === 'paused_bg' ||
      this.activeVoiceSource !== null ||
      this.pendingVoicePlayback !== null ||
      this.storyVoiceQueue.length > 0
    );
  }

  /** 供上层异步回调（如首页异步切队）检查音频引擎当前是否处于后台、隐藏或系统中断保护态 */
  isSuspendedOrInterrupted(): boolean {
    return (
      this.disposed ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      (this.ctx?.state as string) === 'interrupted'
    );
  }

  /** 单一 Ducking 调度入口（P1-17）：语音播完回 idle 时必然回升至 1.0，连播期间持续保持 0.42 无突升 */
  private setVoiceDuck(ducked: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setTargetAtTime(ducked ? 0.42 : 1.0, now, ducked ? 0.04 : 0.16);
  }

  private restoreGains(): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.bgmBus || !this.sfxBus || !this.voiceBus) return;
    const now = ctx.currentTime;
    const masterTarget = 0.94;
    const bgmTarget = this.settings.bgmVolume * 0.54;
    const sfxTarget = this.settings.sfxVolume * 0.9;
    const voiceTarget = this.settings.voiceVolume * 0.88;

    // 回前台时直接锚定各总线确定目标值再重连扬声器，消除 WebKit 取消渐变后增益卡在 0 的静默故障；
    // BGM 渐入由 ensureBgmPlaying 的独立源增益完成，避免与 bgmBus 叠加衰减。
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(masterTarget, now);

    this.bgmBus.gain.cancelScheduledValues(now);
    this.bgmBus.gain.setValueAtTime(bgmTarget, now);

    this.sfxBus.gain.cancelScheduledValues(now);
    this.sfxBus.gain.setValueAtTime(sfxTarget, now);

    this.voiceBus.gain.cancelScheduledValues(now);
    this.voiceBus.gain.setValueAtTime(voiceTarget, now);

    this.connectDestinationOutput();

    if (this.duckGain) {
      // 恢复总线增益时若剧情/战中语音仍在播放、解码、待续播或排队中，统一保持 0.42 Ducking；仅全部空闲时恢复 1.0（P1-17）
      this.setVoiceDuck(this.shouldDuckBgm());
    }
  }

  private silenceImmediate(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed' || !this.masterGain) return;
    const now = ctx.currentTime;
    const param = this.masterGain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(0, now);
  }

  private rememberBgmPosition(): void {
    if (this.activeBgmKey && this.ctx) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.activeBgmStartedAt);
      this.pausedBgm = { key: this.activeBgmKey, offset: elapsed };
    }
  }

  private stopBgmImmediate(): void {
    this.stopFadingBgm();
    const src = this.activeBgmSource;
    const gain = this.activeBgmGain;
    this.activeBgmSource = null;
    this.activeBgmGain = null;
    this.activeBgmKey = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
    }
  }

  private stopActiveVoice(): void {
    const src = this.activeVoiceSource;
    const gain = this.activeVoiceGain;
    this.activeVoiceSource = null;
    this.activeVoiceGain = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // ignore
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.stopOscillators('voice');
  }

  private pauseStoryVoiceForSuspension(): void {
    if (this.activeVoiceTier === 'story' && this.activeVoiceLineId) {
      // 若当前剧情仅处于纯字幕兜底（例如语音静音或资源加载失败），无音频断点可续播：
      // 必须冻结纯字幕倒计时并独立记录剩余展示时长，避免后台超时耗空剧情队列；
      // 同时不写入 pendingVoicePlayback 避免误压 Ducking，且重复后台/中断事件不得覆盖已保存的剩余时长。
      if (this.voiceSubtitleOnly) {
        if (!this.pausedSubtitlePlayback || this.pausedSubtitlePlayback.token !== this.voicePlayToken) {
          const remainMs = Math.max(120, Math.round(this.currentSubtitleUntil - Date.now()));
          this.pausedSubtitlePlayback = { token: this.voicePlayToken, remainingMs: remainMs };
        }
        this.voiceState = this.inactive || this.isPageHidden() ? 'paused_bg' : 'waiting_resume';
        if (typeof window !== 'undefined') {
          window.clearTimeout(this.subtitleClearTimer);
        }
        this.stopActiveVoice();
        return;
      }
      this.pausedSubtitlePlayback = null;
      let nextOffset = this.activeVoiceOffsetSec;
      if (this.ctx && this.activeVoiceSource && this.voiceState === 'playing') {
        const played = Math.max(0, this.ctx.currentTime - this.activeVoiceStartedAt);
        // 保留至多 30ms 尾音裕量，确保剩余 50–150ms 停钟时仍精确续播剩余台词（P1-11）
        const cap = this.activeVoiceDurationSec > 0.08 ? this.activeVoiceDurationSec - 0.03 : nextOffset + played;
        nextOffset = Math.min(Math.max(0, nextOffset + played), Math.max(0, cap));
      }
      // 递增播放令牌，彻底作废暂停/重建前所有在途异步解码回调，同时保留剧情 ID、队列与断点偏移
      this.voicePlayToken += 1;
      this.pendingVoicePlayback = {
        lineId: this.activeVoiceLineId,
        tier: 'story',
        token: this.voicePlayToken,
        offsetSec: nextOffset,
      };
      this.voiceState = 'paused_bg';
      this.activeVoiceOffsetSec = nextOffset;
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
    } else if (this.activeVoiceLineId) {
      // 非关键闲聊/插播教学语音在切后台或系统中断时静默收口并保留剧情队列待回前台续播，
      // 严禁走 finishActiveVoice 立即拉起下一句剧情或触发 ctx.resume()/振荡器！
      this.voicePlayToken += 1;
      this.pendingVoicePlayback = null;
      this.pausedSubtitlePlayback = null;
      this.activeVoiceLineId = null;
      this.activeVoiceTier = null;
      this.activeVoiceStartedAt = 0;
      this.activeVoiceStartedWallMs = 0;
      this.activeVoiceOffsetSec = 0;
      this.activeVoiceDurationSec = 0;
      this.voiceState = 'idle';
      this.voiceSubtitleOnly = false;
      this.currentSubtitlePriority = -1;
      this.currentSubtitleUntil = 0;
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      this.onSubtitle?.(null);
    }
    this.stopActiveVoice();
  }

  private onStateChange = (): void => {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const state = ctx.state as string;
    if (state === 'running') {
      this.systemInterrupted = false;
      if (!this.inactive && !this.isPageHidden()) {
        this.completeResume(ctx, false);
      }
      return;
    }
    // 覆盖标准 'suspended' 以及 iOS WebKit 专属 'interrupted' 状态：
    // 先置位生命周期与系统中断保护再停源/清理语音，彻底杜绝清理过程中的任何副效应重新调用 resume() 或接通扬声器；
    // interrupted -> suspended 状态过渡时保留正在进行的手势恢复截止计时器。
    this.lifecycleEpoch += 1;
    this.clearHealthCheckTimer();
    this.clearNonGesturePendingWatch();
    this.clockCheckArmedForCycle = false;
    this.pendingSfxReplays.clear();
    this.deferredReplaySfx.clear();
    if (state === 'interrupted') {
      this.systemInterrupted = true;
      this.nonGestureResumeAttempted = true;
    } else if (state === 'suspended') {
      // 若此前已处于系统中断（interrupted -> suspended），延续中断保护与手势截止时间，不开放无手势自动抢恢
      if (!this.systemInterrupted) {
        this.nonGestureResumeAttempted = false;
      }
    } else if (state === 'closed') {
      this.systemInterrupted = false;
      this.clearResumeDeadlineTimers();
      this.buffers.clear();
    }
    this.needsClockVerification = state !== 'closed';
    this.pendingResume = state !== 'closed';
    this.rememberBgmPosition();
    this.silenceImmediate();
    this.disconnectDestinationOutput();
    this.stopBgmImmediate();
    this.pauseStoryVoiceForSuspension();
    this.stopAllTransientAudio();
    if (
      !this.inactive &&
      !this.isPageHidden() &&
      !this.systemInterrupted &&
      this.gestureResumeDeadlineWallMs === null &&
      state === 'suspended'
    ) {
      this.resumePlayback(false);
    }
  };

  /**
   * 后台切换或失焦：绝不手动调用 ctx.suspend()（iOS WebKit 手调 suspend 再 resume 会卡死时钟），
   * 改为同步主总线归零 + 断开扬声器输出 + 停掉全部 BGM/人声/SFX/振荡器并记录偏移，彻底消除退后台「哔」声。
   */
  private onBackground = (): void => {
    if (this.disposed || this.inactive) return;
    this.inactive = true;
    this.pendingResume = true;
    this.lifecycleEpoch += 1;
    this.nonGestureResumeAttempted = false;
    this.needsClockVerification = true;
    this.clockCheckArmedForCycle = false;
    this.pendingSfxReplays.clear();
    this.deferredReplaySfx.clear();
    this.clearHealthCheckTimer();
    this.clearResumeDeadlineTimers();
    this.rememberBgmPosition();
    this.silenceImmediate();
    this.disconnectDestinationOutput();
    this.stopBgmImmediate();
    this.pauseStoryVoiceForSuspension();
    this.stopAllTransientAudio();
  };

  private onPageShow = (ev?: PageTransitionEvent): void => {
    if (ev?.persisted) {
      // 幂等处理 BFCache 恢复：若刚刚已由 visibilitychange 完成前台恢复且输出/BGM 就绪，绝不重跑 restoreGains 惊扰连续剧情 Ducking
      const alreadyHealthyForeground =
        !this.inactive &&
        !this.pendingResume &&
        !this.systemInterrupted &&
        !this.pausedSubtitlePlayback &&
        this.outputConnected &&
        this.ctx?.state === 'running' &&
        (!this.expectsBgmPlaying() || this.activeBgmSource !== null);
      this.needsClockVerification = true;
      if (alreadyHealthyForeground) {
        if (this.ctx && !this.clockCheckArmedForCycle && !this.healthCheckTimer) {
          this.clockCheckArmedForCycle = true;
          this.scheduleForegroundHealthCheck(this.ctx, this.ctx.currentTime, false);
        }
        return;
      }
      this.clockCheckArmedForCycle = false;
      this.pendingResume = true;
      this.systemInterrupted = false;
      this.nonGestureResumeAttempted = false;
    }
    this.onForeground();
  };

  private onForeground = (): void => {
    if (this.disposed || this.isPageHidden()) return;
    const wasInactive = this.inactive;
    const wasInterrupted = this.systemInterrupted;
    this.inactive = false;
    this.systemInterrupted = false;
    this.resumePausedSubtitleIfNeeded();
    if (!this.ctx) return;
    if (wasInactive || wasInterrupted) {
      this.nonGestureResumeAttempted = false;
    }
    if (
      this.pendingResume ||
      !this.outputConnected ||
      this.ctx.state !== 'running' ||
      (this.expectsBgmPlaying() && !this.activeBgmSource)
    ) {
      this.resumePlayback(false);
    }
  };

  private onVisibilityChange = (): void => {
    if (this.isPageHidden()) {
      this.onBackground();
    } else {
      this.onForeground();
    }
  };

  private onUserGesture = (): void => {
    if (this.disposed || this.isPageHidden()) return;
    const wasInactive = this.inactive;
    const wasInterrupted = this.systemInterrupted;
    this.inactive = false;
    this.systemInterrupted = false;
    // 首页冷启动首次交互：若音频尚未初始化且未全静音，立刻借此次手势解锁 AudioContext 并淡入首页 bgm_map
    if (!this.ctx) {
      this.resumePausedSubtitleIfNeeded();
      if (this.settings.bgmVolume > 0.001 || this.settings.sfxVolume > 0.001 || this.settings.voiceVolume > 0.001) {
        this.unlock();
      }
      return;
    }
    if (
      wasInactive ||
      wasInterrupted ||
      this.pendingResume ||
      this.pausedSubtitlePlayback !== null ||
      !this.outputConnected ||
      this.clockStallDetected ||
      this.needsClockVerification ||
      this.ctx.state !== 'running' ||
      (this.expectsBgmPlaying() && !this.activeBgmSource) ||
      this.clockStalled(this.ctx)
    ) {
      this.unlock();
    }
  };

  isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  private preloadAssets(): void {
    void this.loadBuffer('bgm_map');
    for (const key of HOME_SFX) void this.loadBuffer(key);
  }

  private preloadCombatAssets(): void {
    void this.loadBuffer(ACT_BGM_MAP[this.currentActId].run);
    for (const key of COMBAT_SFX) void this.loadBuffer(key);
    for (const key of ACT_EXTRA_SFX[this.currentActId]) void this.loadBuffer(key);
  }

  preloadBossAssets(): void {
    if (!this.ctx || this.bossPreloaded) return;
    this.bossPreloaded = true;
    void this.loadBuffer(ACT_BGM_MAP[this.currentActId].boss);
    for (const key of BOSS_SFX) void this.loadBuffer(key);
  }

  setDramaticSilence(active: boolean): void {
    if (this.dramaticSilence === active) return;
    this.dramaticSilence = active;
    if (!this.ctx || !this.dramaticGain) return;
    const now = this.ctx.currentTime;
    const gain = this.dramaticGain.gain;
    this.holdAudioParam(gain, now);
    gain.linearRampToValueAtTime(active ? 0.025 : 1, now + (active ? 0.18 : 0.24));
  }

  private dropBossBeat(): void {
    if (!this.ctx || !this.beatGain) return;
    const now = this.ctx.currentTime;
    const gain = this.beatGain.gain;
    this.holdAudioParam(gain, now);
    gain.linearRampToValueAtTime(0.16, now + 0.018);
    gain.setValueAtTime(0.16, now + 0.1);
    gain.linearRampToValueAtTime(1, now + 0.22);
  }

  private buildAllowedKeysForAct(actId: ActId): Set<string> {
    const keepKeys = new Set<string>([
      ...HOME_SFX, ...COMBAT_SFX, ...BOSS_SFX,
      ...ACT_EXTRA_SFX[actId],
      'bgm_map',
      ACT_BGM_MAP[actId].run,
      ACT_BGM_MAP[actId].boss,
    ]);
    if (this.activeBgmKey && (this.activeBgmKey === 'bgm_map' || this.activeBgmKey === ACT_BGM_MAP[actId].run || this.activeBgmKey === ACT_BGM_MAP[actId].boss)) {
      keepKeys.add(this.activeBgmKey);
    }
    if (this.activeVoiceLineId) keepKeys.add(`voice_${this.activeVoiceLineId}`);
    if (this.pendingVoicePlayback) keepKeys.add(`voice_${this.pendingVoicePlayback.lineId}`);
    for (const queuedId of this.storyVoiceQueue) {
      keepKeys.add(`voice_${queuedId}`);
    }
    return keepKeys;
  }

  private isKeyAllowedInCurrentScope(key: string): boolean {
    if (key.startsWith('voice_')) {
      const lineId = key.slice('voice_'.length);
      return (
        lineId === this.activeVoiceLineId ||
        lineId === this.pendingVoicePlayback?.lineId ||
        this.storyVoiceQueue.includes(lineId) ||
        CRITICAL_EPILOGUE_VOICE_IDS.has(lineId)
      );
    }
    return this.buildAllowedKeysForAct(this.currentActId).has(key);
  }

  /**
   * G8 / P1-12 按幕音频域切换与常驻缓存淘汰：
   * - 切幕时递增 actScopeVersion，彻底阻断旧幕未决 fetch/decode 异步完成后的延迟回写污染；
   * - 仅常驻当前幕 BGM 与当前幕 SFX；切幕时主动释放其他幕已解码 BGM/语音缓冲，将常驻解码音频严格控制在 40 MiB 以内！
   */
  setActAudioScope(actId: ActId): void {
    if (this.currentActId === actId) return;
    this.bossPreloaded = false;
    this.currentActId = actId;
    this.actScopeVersion += 1;

    const keepKeys = this.buildAllowedKeysForAct(actId);

    for (const key of Array.from(this.buffers.keys())) {
      if (!keepKeys.has(key)) {
        this.buffers.delete(key);
      }
    }
    for (const key of Array.from(this.rawBgmBytes.keys())) {
      if (!keepKeys.has(key)) {
        this.rawBgmBytes.delete(key);
      }
    }
    for (const key of Array.from(this.loadingPromises.keys())) {
      if (!keepKeys.has(key)) {
        this.loadingPromises.delete(key);
      }
    }

    // 同步当前强度到新幕配乐曲目
    this.setIntensity(this.desiredIntensity);
  }

  /** 常驻配乐和音效优先。按最近使用顺序回收语音，保留正在播放或等待恢复的源。 */
  private trimVoiceCache(): void {
    let total = 0;
    let voices = 0;
    for (const [key, buffer] of this.buffers) {
      const bytes = decodedBytes(buffer);
      total += bytes;
      if (key.startsWith('voice_')) voices += bytes;
    }
    const mib = 1024 * 1024;
    for (const [key, buffer] of this.buffers) {
      if (voices <= 8 * mib && total <= 40 * mib) break;
      if (!key.startsWith('voice_') || key === `voice_${this.activeVoiceLineId}` ||
          key === `voice_${this.pendingVoicePlayback?.lineId}`) continue;
      this.buffers.delete(key);
      const bytes = decodedBytes(buffer);
      voices -= bytes;
      total -= bytes;
    }
  }

  private async loadBuffer(key: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(key);
    if (cached) {
      // Map 的插入顺序同时记录语音最近使用顺序。
      if (key.startsWith('voice_')) {
        this.buffers.delete(key);
        this.buffers.set(key, cached);
      }
      return cached;
    }
    const existing = this.loadingPromises.get(key);
    if (existing) return existing;

    const ctx = this.ctx;
    if (!ctx) return null;
    const startScopeVersion = this.actScopeVersion;

    const isStaleScope = (): boolean =>
      this.ctx !== ctx ||
      this.disposed ||
      (ctx.state as string) === 'closed' ||
      (this.actScopeVersion !== startScopeVersion && !this.isKeyAllowedInCurrentScope(key));

    const p: Promise<AudioBuffer | null> = (async () => {
      try {
        let arr: ArrayBuffer;
        const cachedRaw = this.rawBgmBytes.get(key);
        if (cachedRaw) {
          arr = cachedRaw.slice(0);
        } else {
          const rev = typeof __OVERCONTROL_BUILD_HASH__ === 'string' ? __OVERCONTROL_BUILD_HASH__ : 'dev';
          const base = import.meta.env.BASE_URL || '/';
          const prefix = base.endsWith('/') ? base : `${base}/`;
          const res = await fetch(`${prefix}audio/${key}.m4a?v=${encodeURIComponent(rev)}`);
          if (!res.ok) return null;
          arr = await res.arrayBuffer();
          if (isStaleScope()) return null;
          if (key.startsWith('bgm_')) {
            this.rawBgmBytes.set(key, arr.slice(0));
          }
        }
        if (isStaleScope()) return null;
        const decoded = await ctx.decodeAudioData(arr);
        if (isStaleScope()) return null;
        this.buffers.set(key, decoded);
        this.trimVoiceCache();
        return decoded;
      } catch {
        return null;
      }
    })();

    this.loadingPromises.set(key, p);
    void p.finally(() => {
      if (this.loadingPromises.get(key) === p) {
        this.loadingPromises.delete(key);
      }
    });
    return p;
  }

  unlock(fromUserGesture = true): void {
    if (this.disposed || this.isPageHidden()) return;
    // 非可信用户手势（如撕单 380ms 定时器或章节承接自动倒计时）绝不得清除后台/系统中断保护或重新接通扬声器！
    if (!fromUserGesture) {
      if (this.inactive || this.systemInterrupted || (this.ctx?.state as string) === 'interrupted') {
        return;
      }
      const ctx = this.ensureContext(false);
      if (ctx && ctx.state === 'running' && this.outputConnected) {
        this.completeResume(ctx, false);
      }
      return;
    }
    const wasInactive = this.inactive;
    const wasInterrupted = this.systemInterrupted;
    this.inactive = false;
    this.systemInterrupted = false;
    // 上下文已处于稳定运行且无挂起恢复/时钟停滞时直接返回，防止普通触控反复调用 restoreGains 取消语音 Ducking（P1-17）
    if (
      !wasInactive &&
      !wasInterrupted &&
      !this.pendingResume &&
      !this.clockStallDetected &&
      this.outputConnected &&
      this.clockSample !== null &&
      this.lastNotifiedUnlocked &&
      this.ctx &&
      this.ctx.state === 'running' &&
      (!this.expectsBgmPlaying() || this.activeBgmSource !== null) &&
      !this.clockStalled(this.ctx)
    ) {
      if (this.needsClockVerification) {
        const wall = performance.now();
        if (wall - this.lastWakeKickWallMs >= 250) {
          this.lastWakeKickWallMs = wall;
          this.playSilentUnlockSample(this.ctx);
          try {
            const task = this.ctx.resume();
            if (task && typeof task.catch === 'function') void task.catch(() => {});
          } catch {
            // ignore
          }
        }
      }
      if (this.pausedSubtitlePlayback !== null) {
        this.resumePausedSubtitleIfNeeded();
      }
      return;
    }
    const ctx = this.ensureContext(true);
    if (ctx && ctx.state === 'running') {
      this.completeResume(ctx, true);
    } else {
      this.resumePausedSubtitleIfNeeded();
    }
  }

  /** 供单测与 Debug 检查运行时音频与语音生命周期状态 */
  getDebugState(): {
    contextState: string;
    currentActId: ActId;
    activeBgmKey: BgmKey | null;
    desiredBgm: BgmKey;
    pendingResume: boolean;
    inactive: boolean;
    outputConnected: boolean;
    clockStallDetected: boolean;
    voiceState: 'idle' | 'waiting_resume' | 'decoding' | 'playing' | 'paused_bg';
    activeVoiceLineId: string | null;
    pendingVoiceLineId: string | null;
    activeAudioNodes: number;
    activeOscillatorCount: number;
    playedVoiceLogLength: number;
    completedVoiceLogLength: number;
    cachedBufferCount: number;
    estimatedDecodedBytes: number;
  } {
    let estimatedDecodedBytes = 0;
    for (const buf of this.buffers.values()) {
      estimatedDecodedBytes += decodedBytes(buf);
    }
    return {
      contextState: this.ctx?.state ?? 'uninitialized',
      currentActId: this.currentActId,
      activeBgmKey: this.activeBgmKey,
      desiredBgm: this.desiredBgm,
      pendingResume: this.pendingResume,
      inactive: this.inactive,
      outputConnected: this.outputConnected,
      clockStallDetected: this.clockStallDetected,
      voiceState: this.voiceState,
      activeVoiceLineId: this.activeVoiceLineId,
      pendingVoiceLineId: this.pendingVoicePlayback?.lineId ?? null,
      activeAudioNodes: this.activeSfxCount + (this.activeBgmSource ? 1 : 0) + (this.activeVoiceSource ? 1 : 0),
      activeOscillatorCount: this.activeOscillators.size,
      playedVoiceLogLength: this.playedVoiceLog.length,
      completedVoiceLogLength: this.completedVoiceLog.length,
      cachedBufferCount: this.buffers.size,
      estimatedDecodedBytes,
    };
  }

  getCachedBufferKeys(): string[] {
    return Array.from(this.buffers.keys());
  }

  getCachedRawBgmKeys(): string[] {
    return Array.from(this.rawBgmBytes.keys());
  }

  updateSettings(next: PlayerSettings): void {
    const prevSfx = this.settings.sfxVolume;
    const prevVoice = this.settings.voiceVolume;
    this.settings = { ...next };
    if (!this.ctx || this.ctx.state === 'closed') {
      if (next.sfxVolume <= 0.001 && prevSfx > 0.001) {
        this.sfxMuteEpoch += 1;
        this.pendingSfxReplays.clear();
        this.deferredReplaySfx.clear();
      }
      if (next.voiceVolume <= 0.001 && prevVoice > 0.001) {
        this.resetVoices({ forceStopAll: true });
      }
      return;
    }
    const now = this.ctx.currentTime;
    if (this.bgmBus) {
      this.bgmBus.gain.cancelScheduledValues(now);
      if (next.bgmVolume <= 0.001) this.bgmBus.gain.setValueAtTime(0, now);
      else this.bgmBus.gain.setTargetAtTime(next.bgmVolume * 0.54, now, 0.06);
    }
    if (this.sfxBus) {
      this.sfxBus.gain.cancelScheduledValues(now);
      if (next.sfxVolume <= 0.001) this.sfxBus.gain.setValueAtTime(0, now);
      else this.sfxBus.gain.setTargetAtTime(next.sfxVolume * 0.9, now, 0.05);
    }
    if (this.voiceBus) {
      this.voiceBus.gain.cancelScheduledValues(now);
      if (next.voiceVolume <= 0.001) this.voiceBus.gain.setValueAtTime(0, now);
      else this.voiceBus.gain.setTargetAtTime(next.voiceVolume * 0.88, now, 0.05);
    }
    if (next.bgmVolume <= 0.001) {
      this.stopBgmImmediate();
    } else if (!this.inactive && !this.isPageHidden() && !this.systemInterrupted && this.outputConnected && this.ctx.state === 'running') {
      this.ensureBgmPlaying(true);
    }
    if (next.sfxVolume <= 0.001 && prevSfx > 0.001) {
      // 用户主动静音音效时仅停 SFX 通道的短时音效与合成振荡器（保留 voiceBus 提示音），并作废未决 SFX 补播
      this.sfxMuteEpoch += 1;
      this.pendingSfxReplays.clear();
      this.deferredReplaySfx.clear();
      this.stopAllTransientAudio('sfx');
    }
    if (next.voiceVolume <= 0.001 && prevVoice > 0.001) {
      // 用户主动静音人声时强制收口当前语音（含关键结语），与普通导航保播区分（R2-P1-06）
      this.resetVoices({ forceStopAll: true });
    }
  }

  setIntensity(level: MusicIntensity): void {
    this.desiredIntensity = level;
    if (level !== 'boss2') this.setDramaticSilence(false);
    if (level !== 'map' && this.ctx) {
      this.preloadCombatAssets();
      if (level === 'boss2') this.preloadBossAssets();
    }
    const actBgms = ACT_BGM_MAP[this.currentActId];
    const nextBgm: BgmKey = level === 'boss2' ? actBgms.boss : level === 'map' ? 'bgm_map' : actBgms.run;
    if (this.desiredBgm !== nextBgm) {
      this.desiredBgm = nextBgm;
      this.pausedBgm = null;
      this.ensureBgmPlaying();
    }
    const isRunTrack =
      this.activeBgmKey === 'bgm_run' ||
      this.activeBgmKey === 'bgm_dam_run' ||
      this.activeBgmKey === 'bgm_sanctuary_run';
    if (this.activeBgmSource && this.ctx && isRunTrack) {
      const now = this.ctx.currentTime;
      const rate = level === 'overclock' ? 1.045 : 1.0;
      this.activeBgmSource.playbackRate.cancelScheduledValues(now);
      this.activeBgmSource.playbackRate.setTargetAtTime(rate, now, 0.35);
    }
  }

  private ensureBgmPlaying(fadeIn = false): void {
    if (
      !this.ctx ||
      !this.bgmBus ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      !this.outputConnected ||
      this.disposed ||
      this.ctx.state !== 'running' ||
      this.settings.bgmVolume <= 0.001
    ) {
      return;
    }
    if (this.activeBgmKey === this.desiredBgm && this.activeBgmSource) return;

    const targetKey = this.desiredBgm;
    const buf = this.buffers.get(targetKey);
    if (!buf) {
      void this.loadBuffer(targetKey).then((loaded) => {
        if (loaded && this.desiredBgm === targetKey) this.ensureBgmPlaying(fadeIn);
      });
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (this.activeBgmSource && this.activeBgmGain) {
      const oldSrc = this.activeBgmSource;
      const oldGain = this.activeBgmGain;
      oldSrc.onended = null;
      const approxOldGain =
        this.activeBgmFadeInEndAt > now
          ? Math.max(
              0,
              Math.min(
                1,
                (now - this.activeBgmFadeInStartAt) /
                  Math.max(0.001, this.activeBgmFadeInEndAt - this.activeBgmFadeInStartAt),
              ),
            )
          : 1;
      this.holdAudioParam(oldGain.gain, now, approxOldGain);
      oldGain.gain.linearRampToValueAtTime(0, now + 0.45);
      const entry = { src: oldSrc, gain: oldGain, timer: 0 };
      entry.timer = window.setTimeout(() => {
        if (!this.fadingBgmNodes.delete(entry)) return;
        try {
          oldSrc.stop();
        } catch {
          // already stopped
        }
        try {
          oldSrc.disconnect();
        } catch {
          // ignore
        }
        try {
          oldGain.disconnect();
        } catch {
          // ignore
        }
      }, 520);
      this.fadingBgmNodes.add(entry);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const exactLoop = BGM_LOOP_SEC[targetKey];
    let safeStart = 0;
    if (buf.duration > exactLoop + 0.06) {
      safeStart = 0.048;
      src.loopStart = safeStart;
      src.loopEnd = safeStart + exactLoop;
    }
    if (
      (targetKey === 'bgm_run' || targetKey === 'bgm_dam_run' || targetKey === 'bgm_sanctuary_run') &&
      this.desiredIntensity === 'overclock'
    ) {
      src.playbackRate.value = 1.045;
    }

    // 冷启动从 safeStart 起播避开 AAC 首帧 priming 瞬态，切后台恢复则从记录偏移无缝续播
    let startOffset = safeStart;
    if (this.pausedBgm && this.pausedBgm.key === targetKey && exactLoop > 0.5) {
      startOffset = safeStart + (this.pausedBgm.offset % exactLoop);
    }
    this.pausedBgm = null;

    // 先将新建 GainNode 初始值归零并在 15ms 前瞻锚点后起播渐入，杜绝 WebKit 默认 gain=1.0 漏出一帧「嘟」爆音
    const startAt = now + 0.015;
    const fadeDur = fadeIn ? 0.35 : 0.52;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, now);
    g.gain.setValueAtTime(0, startAt);
    g.gain.linearRampToValueAtTime(1.0, startAt + fadeDur);

    src.connect(g);
    g.connect(this.bgmBus);
    src.start(startAt, startOffset);

    this.activeBgmKey = targetKey;
    this.activeBgmSource = src;
    this.activeBgmGain = g;
    this.activeBgmStartedAt = startAt - Math.max(0, startOffset - safeStart);
    this.activeBgmFadeInStartAt = startAt;
    this.activeBgmFadeInEndAt = startAt + fadeDur;

    // 若循环源被系统意外中止，立即清空状态并自愈重启，永不留下“僵尸源”导致静默！
    src.onended = () => {
      if (this.activeBgmSource === src) {
        this.activeBgmSource = null;
        this.activeBgmGain = null;
        this.activeBgmKey = null;
        if (!this.inactive && !this.disposed && this.ctx?.state === 'running') {
          this.ensureBgmPlaying(true);
        }
      }
    };
  }

  private flushDeferredReplaySfx(): void {
    if (
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.outputConnected ||
      this.disposed ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      this.deferredReplaySfx.size === 0
    ) {
      return;
    }
    const nowWall = performance.now();
    const entries = Array.from(this.deferredReplaySfx.entries());
    this.deferredReplaySfx.clear();
    for (const [key, req] of entries) {
      if (
        req.startEpoch === this.lifecycleEpoch &&
        req.sfxMuteEpoch === this.sfxMuteEpoch &&
        nowWall - req.startWallMs < 380 &&
        this.settings.sfxVolume > 0.01
      ) {
        this.playBufferSfx(key, { ...req.opts, replayOnDecode: true, startWallMs: req.startWallMs });
      }
    }
  }

  private playBufferSfx(
    key: SfxKey,
    opts: { gain?: number; pan?: number; rate?: number; priority?: boolean; replayOnDecode?: boolean; startWallMs?: number } = {},
  ): void {
    const ctx = this.ensureContext(false);
    if (
      !ctx ||
      !this.sfxBus ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      this.settings.sfxVolume <= 0.01
    ) {
      return;
    }
    const isReplayable = Boolean(
      opts.replayOnDecode || key === 'sfx_paper_rip' || key === 'sfx_boss_entry' || key === 'sfx_master_switch',
    );
    if (!this.outputConnected || ctx.state !== 'running') {
      // 冷启动异步 resume() 尚未完成时，可补播关键/首发试射音效先挂起等待恢复与并行解码，共享 380ms 有效期
      if (isReplayable && !this.deferredReplaySfx.has(key)) {
        this.deferredReplaySfx.set(key, {
          opts: { gain: opts.gain, pan: opts.pan, rate: opts.rate, priority: opts.priority },
          startWallMs: opts.startWallMs ?? performance.now(),
          startEpoch: this.lifecycleEpoch,
          sfxMuteEpoch: this.sfxMuteEpoch,
        });
        void this.loadBuffer(key);
      }
      return;
    }
    if (this.activeSfxCount >= (opts.priority ? 18 : 14)) {
      return;
    }
    const buf = this.buffers.get(key);
    if (!buf) {
      // 首次点击撕单、冷启动首页试射或直接跳至 Boss 时可能还在解码，仅在同一前台生命周期、未静音且真实耗时 <380ms 内补播一次。
      if (isReplayable) {
        if (this.pendingSfxReplays.has(key)) return;
        const replayToken = ++this.sfxReplaySeq;
        this.pendingSfxReplays.set(key, replayToken);
        const start = ctx.currentTime;
        const startWallMs = opts.startWallMs ?? performance.now();
        const startEpoch = this.lifecycleEpoch;
        const startSfxMuteEpoch = this.sfxMuteEpoch;
        void this.loadBuffer(key).then((loaded) => {
          if (this.pendingSfxReplays.get(key) === replayToken) {
            this.pendingSfxReplays.delete(key);
          }
          if (
            loaded &&
            this.ctx === ctx &&
            this.lifecycleEpoch === startEpoch &&
            this.sfxMuteEpoch === startSfxMuteEpoch &&
            !this.inactive &&
            !this.isPageHidden() &&
            !this.systemInterrupted &&
            this.outputConnected &&
            performance.now() - startWallMs < 380 &&
            ctx.currentTime - start < 0.38 &&
            this.buffers.has(key)
          ) {
            this.playBufferSfx(key, { ...opts, replayOnDecode: false });
          }
        });
      } else void this.loadBuffer(key);
      return;
    }

    const gen = this.ctxGeneration;
    this.activeSfxCount += 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;

    const g = ctx.createGain();
    const underVoice = !opts.priority && (key.startsWith('sfx_shot_') || key === 'sfx_hit_ceramic') &&
      (this.voiceState === 'playing' || this.activeVoiceSource !== null);
    g.gain.value = (opts.gain ?? 0.9) * (underVoice ? 0.55 : 1);

    let panner: StereoPannerNode | undefined;
    if (typeof ctx.createStereoPanner === 'function' && opts.pan !== undefined) {
      panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.8, Math.min(0.8, opts.pan));
      src.connect(g);
      g.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      src.connect(g);
      g.connect(this.sfxBus);
    }

    const entry = { src, gain: g, panner };
    this.activeSfxNodes.add(entry);
    try {
      src.start(ctx.currentTime);
    } catch {
      this.activeSfxNodes.delete(entry);
      try { src.disconnect(); } catch { /* ignore */ }
      try { g.disconnect(); } catch { /* ignore */ }
      try { panner?.disconnect(); } catch { /* ignore */ }
      if (gen === this.ctxGeneration) {
        this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
      }
      return;
    }
    src.onended = () => {
      if (this.activeSfxNodes.delete(entry)) {
        try {
          src.disconnect();
        } catch {
          // ignore
        }
        try {
          g.disconnect();
        } catch {
          // ignore
        }
        try {
          panner?.disconnect();
        } catch {
          // ignore
        }
      }
      if (gen === this.ctxGeneration) {
        this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
      }
    };
  }

  playUiClick(heavy = false): void {
    this.playBufferSfx(heavy ? 'sfx_ui_deploy' : 'sfx_ui_switch', { gain: heavy ? 0.95 : 0.78 });
    this.vibrate(heavy ? 18 : 8);
  }

  playPaperRip(): void {
    this.playBufferSfx('sfx_paper_rip', { gain: 0.96 });
    this.vibrate([12, 16, 18]);
  }

  playBossEntry(): void {
    this.playBufferSfx('sfx_boss_entry', { gain: 1.0 });
    this.setIntensity('boss2');
  }

  playRailCharge(): void {
    this.playBufferSfx('sfx_rail_charge', { gain: 0.88 });
  }

  playRailFire(): void {
    this.playBufferSfx('sfx_rail_fire', { gain: 1.0 });
  }

  playLiberation(): void {
    this.playBufferSfx('sfx_liberation', { gain: 1.0 });
    this.setIntensity('map');
  }

  private vibrate(pattern: number | number[]): void {
    if (this.disposed || this.inactive || this.isPageHidden() || !this.settings.hapticsEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // ignore unsupported platform
      }
    }
  }

  getPlayedVoiceLog(): readonly string[] {
    return this.playedVoiceLog;
  }

  getCompletedVoiceLog(): readonly { id: string; durationSec: number }[] {
    return this.completedVoiceLog;
  }

  /** 独立记录由看门狗兜底收口的语音事件，绝不冒充真实完播写入 completedVoiceLog（P1-11） */
  getWatchdogFallbackVoiceLog(): readonly { id: string; playedSec: number; durationSec: number }[] {
    return this.watchdogFallbackVoiceLog;
  }

  createMediaRecorderAudioStream(): MediaStream | null {
    const ctx = this.ensureContext(true);
    if (!ctx || !this.compressor || typeof ctx.createMediaStreamDestination !== 'function') return null;
    const dest = ctx.createMediaStreamDestination();
    this.compressor.connect(dest);
    return dest.stream;
  }

  /** 用户主动跳过当前人声或整段剧情结语（与普通返回/再部署保播清晰区隔，R2-P1-06） */
  skipActiveVoice(): void {
    this.resetVoices({ forceStopAll: true });
  }

  /**
   * 终局状态跃迁时立即撤销已失去行为意义的过期语音（M-03）：
   * 例如击碎假牌匾后立即打断劝说接受牌匾的旧广播，拉下总闸后立即收口拉闸指引，保留过渡留白与新阶段演出。
   */
  cancelOutdatedVoices(ids: readonly string[]): void {
    if (this.disposed || ids.length === 0) return;
    const outdated = new Set(ids);
    this.storyVoiceQueue = this.storyVoiceQueue.filter((id) => !outdated.has(id));
    if (this.pendingTutorial && outdated.has(this.pendingTutorial.id)) {
      this.pendingTutorial = null;
    }
    if (this.activeVoiceLineId && outdated.has(this.activeVoiceLineId)) {
      this.voicePlayToken += 1;
      this.pendingVoicePlayback = null;
      this.pausedSubtitlePlayback = null;
      this.stopActiveVoice();
      this.activeVoiceLineId = null;
      this.activeVoiceTier = null;
      this.activeVoiceStartedAt = 0;
      this.activeVoiceOffsetSec = 0;
      this.activeVoiceDurationSec = 0;
      this.voiceState = 'idle';
      this.voiceSubtitleOnly = false;
      this.currentSubtitlePriority = -1;
      this.currentSubtitleUntil = 0;
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      const nextStory = this.storyVoiceQueue.shift();
      if (nextStory) {
        this.playVoiceNow(nextStory, 'story');
      } else {
        this.setVoiceDuck(false);
        this.onSubtitle?.(null);
      }
    }
  }

  /**
   * 重置非关键语音通道（R2-P1-06）：
   * - 关键剧情结语默认由 AudioEngine 统一保播至自然 onended（含返回大厅、再部署、重开、进连闯与跨幕）；
   * - 仅当用户主动静音、主动跳过或销毁引擎时传入 forceStopAll: true（或显式 preserveCriticalStory: false）才中断关键结语。
   */
  resetVoices(options?: { preserveCriticalStory?: boolean; forceStopAll?: boolean }): void {
    this.pendingTutorial = null;
    const preserveCritical = options?.forceStopAll ? false : (options?.preserveCriticalStory ?? true);
    const activeIsCritical = Boolean(
      preserveCritical &&
        this.activeVoiceLineId &&
        CRITICAL_EPILOGUE_VOICE_IDS.has(this.activeVoiceLineId) &&
        this.voiceState !== 'idle',
    );
    const pendingIsCritical = Boolean(
      preserveCritical &&
        this.pendingVoicePlayback &&
        CRITICAL_EPILOGUE_VOICE_IDS.has(this.pendingVoicePlayback.lineId),
    );
    const preservedQueue = preserveCritical
      ? this.storyVoiceQueue.filter((id) => CRITICAL_EPILOGUE_VOICE_IDS.has(id))
      : [];

    if (activeIsCritical || pendingIsCritical || preservedQueue.length > 0) {
      this.storyVoiceQueue = preservedQueue;
      this.voiceCooldowns.clear();
      if (!activeIsCritical && !pendingIsCritical && preservedQueue.length > 0) {
        const nextId = this.storyVoiceQueue.shift()!;
        this.playVoiceNow(nextId, 'story');
      }
      return;
    }

    this.voicePlayToken += 1;
    this.storyVoiceQueue = [];
    this.pendingVoicePlayback = null;
    this.pausedSubtitlePlayback = null;
    this.activeVoiceLineId = null;
    this.activeVoiceTier = null;
    this.activeVoiceStartedAt = 0;
    this.activeVoiceStartedWallMs = 0;
    this.activeVoiceOffsetSec = 0;
    this.activeVoiceDurationSec = 0;
    this.voiceState = 'idle';
    this.voiceSubtitleOnly = false;
    this.currentSubtitlePriority = -1;
    this.currentSubtitleUntil = 0;
    this.voiceCooldowns.clear();
    this.playedVoiceLog = [];
    this.completedVoiceLog = [];
    this.watchdogFallbackVoiceLog = [];
    if (typeof window !== 'undefined') {
      window.clearTimeout(this.subtitleClearTimer);
    }
    this.stopActiveVoice();
    this.setVoiceDuck(false);
    this.onSubtitle?.(null);
  }

  isProtectedStoryActive(): boolean {
    return this.activeVoiceTier === 'story' || this.storyVoiceQueue.length > 0;
  }

  /** 玩家主动切句时共用播放令牌，晚到的旧解码由令牌取消。 */
  playLobbyVoice(lineId: string): boolean {
    if (!lineId.startsWith('lobby_') || !VOICE_MAP[lineId] || this.disposed || this.isProtectedStoryActive()) return false;
    this.playVoiceNow(lineId, 'banter');
    return true;
  }

  playInterfaceVoice(lineId: InterfaceVoiceId): boolean {
    if (this.disposed || this.isProtectedStoryActive()) return false;
    const line = VOICE_MAP[lineId]!;
    if (Date.now() - (this.voiceCooldowns.get(lineId) ?? -Infinity) < line.cooldownSec * 1000) return false;
    this.playVoiceNow(lineId, 'banter');
    return true;
  }

  /** 返回本次请求是否已播放或进入剧情队列，供表现层统计本关配额。 */
  triggerVoice(lineId: string, openingTutorial = false): boolean {
    const line = VOICE_MAP[lineId];
    if (!line || this.disposed) return false;
    if (lineId === 'omni99_plaque_broken') {
      this.cancelOutdatedVoices(['omni99_boss_entry', 'omni99_plaque_offer']);
    } else if (lineId === 'omni99_switch_open') {
      this.cancelOutdatedVoices(['omni99_boss_entry', 'omni99_plaque_offer', 'omni99_plaque_broken']);
    } else if (lineId === 'omni99_epilogue') {
      this.cancelOutdatedVoices(['omni99_boss_entry', 'omni99_plaque_offer', 'omni99_plaque_broken', 'omni99_switch_open']);
    }
    const tier = getVoiceTier(lineId);
    const last = this.voiceCooldowns.get(lineId) ?? -Infinity;
    if (Date.now() - last < (tier === 'story' ? 1200 : line.cooldownSec * 1000)) return false;

    if (this.isProtectedStoryActive()) {
      if (openingTutorial && this.activeVoiceTier === 'story') {
        this.pendingTutorial = { id: lineId, expiresAt: Date.now() + 6000 };
        return true;
      }
      if (tier !== 'story' || this.activeVoiceLineId === lineId || this.storyVoiceQueue.includes(lineId)) return false;
      this.storyVoiceQueue.push(lineId);
      return true;
    }
    if (tier === 'tactical' && this.activeVoiceTier === 'tactical' && line.priority <= this.currentSubtitlePriority) return false;
    if (tier === 'banter' && this.activeVoiceTier !== null) return false;
    this.playVoiceNow(lineId, tier);
    return true;
  }

  private scheduleVoiceFinish(token: number, ms: number): void {
    if (typeof window === 'undefined') return;
    window.clearTimeout(this.subtitleClearTimer);
    this.subtitleClearTimer = window.setTimeout(() => {
      this.onVoiceWatchdogTimeout(token);
    }, ms);
  }

  /**
   * 播放看门狗回调（P1-11）：
   * 1. 真实声源活跃期间，只要硬件音频时钟尚未走到真实末尾（哪怕仅余 50–150ms 尾音）或时钟停滞/滞后，
   *    一律保留原剧情断点与队列等待恢复，绝不提前截断台词；
   * 2. completedVoiceLog 严格只由真实声源自然触发 onended 写入，看门狗兜底仅记入独立 watchdogFallbackVoiceLog。
   */
  private onVoiceWatchdogTimeout(token: number): void {
    if (this.disposed || token !== this.voicePlayToken) return;
    if (this.voiceSubtitleOnly && this.isSuspendedOrInterrupted()) {
      if (this.activeVoiceTier === 'story' && this.activeVoiceLineId) {
        this.pauseStoryVoiceForSuspension();
      }
      return;
    }
    if (this.activeVoiceSource && this.ctx) {
      const ctx = this.ctx;
      const audioElapsed = Math.max(0, ctx.currentTime - this.activeVoiceStartedAt);
      const playedSec = this.activeVoiceOffsetSec + audioElapsed;
      const remainingAudioSec = this.activeVoiceDurationSec - playedSec;
      const wallElapsedSec = Math.max(0, (performance.now() - this.activeVoiceStartedWallMs) / 1000);
      const wallAudioLagSec = wallElapsedSec - audioElapsed;
      const stalled = this.clockStalled(ctx) || wallAudioLagSec >= 0.25;

      if (ctx.state !== 'running' || stalled || remainingAudioSec > 0.005) {
        if (stalled) {
          this.clockStallDetected = true;
          this.clockStallAudioTime = null;
        }
        if (stalled || ctx.state !== 'running') {
          if (this.activeVoiceTier === 'story' && this.activeVoiceLineId) {
            this.pauseStoryVoiceForSuspension();
            this.pendingResume = true;
            return;
          }
          this.scheduleVoiceFinish(token, 350);
          return;
        }
        // 时钟正常走动但尚未到母带结尾：继续等待真实 onended，绝不提前截断
        this.scheduleVoiceFinish(token, Math.max(120, Math.round(remainingAudioSec * 1000 + 250)));
        return;
      }

      // 硬件音频时钟已走完母带总时长：再给予 250ms 正常 onended 交付缓冲；仅在确实越过尾声 >=0.25s 仍无 onended 时走独立降级日志
      const expectedRemain = Math.max(0.03, this.activeVoiceDurationSec - this.activeVoiceOffsetSec);
      if (audioElapsed < expectedRemain + 0.25) {
        this.scheduleVoiceFinish(token, 200);
        return;
      }
      if (this.activeVoiceLineId && this.activeVoiceDurationSec > 0) {
        this.watchdogFallbackVoiceLog.push({
          id: this.activeVoiceLineId,
          playedSec: Number(playedSec.toFixed(2)),
          durationSec: Number(this.activeVoiceDurationSec.toFixed(2)),
        });
        if (this.watchdogFallbackVoiceLog.length > 64) this.watchdogFallbackVoiceLog.shift();
      }
    }
    this.finishActiveVoice(token);
  }

  private finishActiveVoice(token: number): void {
    if (this.disposed || token !== this.voicePlayToken) return;
    // 立即递增 token，彻底杜绝超时后延迟解码完成的旧音频晚到错播（P1-11）！
    this.voicePlayToken += 1;
    this.pendingVoicePlayback = null;
    this.pausedSubtitlePlayback = null;
    this.stopActiveVoice();
    this.activeVoiceLineId = null;
    this.activeVoiceTier = null;
    this.activeVoiceStartedAt = 0;
    this.activeVoiceOffsetSec = 0;
    this.activeVoiceDurationSec = 0;
    this.voiceState = 'idle';
    this.voiceSubtitleOnly = false;
    this.currentSubtitlePriority = -1;
    this.currentSubtitleUntil = 0;
    if (typeof window !== 'undefined') {
      window.clearTimeout(this.subtitleClearTimer);
    }
    // 教学只插在自然句界。保留原有剧情队列，切局和主动跳过都会清空待播提示。
    const tutorial = this.pendingTutorial;
    this.pendingTutorial = null;
    if (tutorial && Date.now() <= tutorial.expiresAt) {
      this.playVoiceNow(tutorial.id, 'tactical');
      return;
    }
    const nextStory = this.storyVoiceQueue.shift();
    if (nextStory) {
      // 队列仍有后续剧情语音时保持 Duck 0.42 不突升，无缝进入下一句（P1-17）
      this.playVoiceNow(nextStory, 'story');
    } else {
      // 全部语音播完回归空闲时，显式将 BGM Duck 增益平滑回升至 1.0（P1-17）
      this.setVoiceDuck(false);
      this.onSubtitle?.(null);
    }
  }

  /** 恢复被后台或系统中断冻结的纯字幕剧情计时；不依赖 AudioContext，支持静音/无音频上下文路径 */
  private resumePausedSubtitleIfNeeded(): void {
    if (this.isSuspendedOrInterrupted()) return;
    const paused = this.pausedSubtitlePlayback;
    if (!paused) {
      if (
        this.settings.voiceVolume <= 0.01 &&
        this.voiceState === 'idle' &&
        !this.activeVoiceLineId &&
        this.storyVoiceQueue.length > 0
      ) {
        const nextStory = this.storyVoiceQueue.shift()!;
        this.playVoiceNow(nextStory, 'story');
      }
      return;
    }
    this.pausedSubtitlePlayback = null;
    if (!this.voiceSubtitleOnly || !this.activeVoiceLineId || paused.token !== this.voicePlayToken) {
      return;
    }
    const remainMs = Math.max(120, paused.remainingMs);
    this.voiceState = 'playing';
    this.currentSubtitleUntil = Date.now() + remainMs;
    this.setVoiceDuck(this.shouldDuckBgm());
    this.scheduleVoiceFinish(paused.token, remainMs);
  }

  private resumePendingVoiceIfNeeded(): void {
    this.resumePausedSubtitleIfNeeded();
    if (this.disposed || this.inactive || this.isPageHidden() || this.systemInterrupted || !this.outputConnected) return;
    if (!this.ctx || !this.voiceBus || this.ctx.state !== 'running') return;
    const pending = this.pendingVoicePlayback;
    if (!pending) {
      if (this.voiceState === 'idle' && !this.activeVoiceLineId && this.storyVoiceQueue.length > 0) {
        const nextStory = this.storyVoiceQueue.shift()!;
        this.playVoiceNow(nextStory, 'story');
      }
      return;
    }
    if (pending.token !== this.voicePlayToken) {
      this.pendingVoicePlayback = null;
      return;
    }
    this.pendingVoicePlayback = null;
    this.startVoiceAudioPlayback(pending.lineId, pending.tier, pending.token, pending.offsetSec, false);
  }

  /** 统一纯字幕兜底入口：标记 voiceSubtitleOnly 并立即按 shouldDuckBgm() 重新校准 BGM Ducking；若当前处于后台/中断态则直接冻结剩余时长 */
  private enterSubtitleOnlyFallback(token: number, fallbackMs: number): void {
    this.voiceSubtitleOnly = true;
    this.currentSubtitleUntil = Date.now() + fallbackMs;
    this.setVoiceDuck(this.shouldDuckBgm());
    if (this.isSuspendedOrInterrupted()) {
      this.voiceState = this.inactive || this.isPageHidden() ? 'paused_bg' : 'waiting_resume';
      this.pausedSubtitlePlayback = { token, remainingMs: Math.max(120, Math.round(fallbackMs)) };
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      return;
    }
    this.voiceState = 'playing';
    this.pausedSubtitlePlayback = null;
    this.scheduleVoiceFinish(token, fallbackMs);
  }

  private startVoiceAudioPlayback(
    lineId: string,
    tier: VoiceTier,
    token: number,
    offsetSec: number,
    playBeep: boolean,
  ): void {
    const line = VOICE_MAP[lineId];
    if (!line) return;
    const fallbackMs = Math.max(2400, Math.min(8800, line.text.length * 145));

    if (this.settings.voiceVolume <= 0.01) {
      this.enterSubtitleOnlyFallback(token, fallbackMs);
      return;
    }

    // 后台或系统中断态下（含 onstatechange 尚未交付的 interrupted 状态）触发剧情语音：不创建或抢恢上下文，直接挂起等待回前台/手势恢复
    const rawState = this.ctx ? (this.ctx.state as string) : null;
    if (this.inactive || this.isPageHidden() || this.systemInterrupted || rawState === 'interrupted') {
      if (rawState === 'interrupted') {
        this.systemInterrupted = true;
        this.nonGestureResumeAttempted = true;
      }
      this.voiceState = this.inactive || this.isPageHidden() ? 'paused_bg' : 'waiting_resume';
      this.voiceSubtitleOnly = false;
      this.pendingVoicePlayback = { lineId, tier, token, offsetSec };
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      return;
    }

    const ctx = this.ensureContext(false);
    if (!ctx || !this.voiceBus) {
      this.enterSubtitleOnlyFallback(token, fallbackMs);
      return;
    }

    const voiceKey = `voice_${lineId}`;

    // 若上下文尚未完成异步 resume、扬声器输出未接通或当前处于后台，先挂起等待恢复，同时提前预加载音频缓冲！
    if (this.inactive || this.isPageHidden() || this.systemInterrupted || !this.outputConnected || ctx.state !== 'running') {
      this.voiceState = this.inactive || this.isPageHidden() ? 'paused_bg' : 'waiting_resume';
      this.voiceSubtitleOnly = false;
      this.pendingVoicePlayback = { lineId, tier, token, offsetSec };
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      void this.loadBuffer(voiceKey);
      return;
    }

    const decodeCtx = ctx;
    const decodeEpoch = this.lifecycleEpoch;
    this.voiceState = 'decoding';
    this.voiceSubtitleOnly = false;
    // 正在异步解码时不提前按短兜底砍掉字幕；使用 15s 解码看门狗防网络永久挂死
    const decodeWatchdogMs = 15000;
    this.currentSubtitleUntil = Date.now() + decodeWatchdogMs;
    this.scheduleVoiceFinish(token, decodeWatchdogMs);

    void this.loadBuffer(voiceKey).then((buf) => {
      if (this.disposed || token !== this.voicePlayToken) return;
      // 无论成功或空缓冲，先校验上下文身份与前后台生命周期，防止旧上下文解码返回 null 覆盖新上下文或后台提前跳过剧情
      if (
        !this.ctx ||
        this.ctx !== decodeCtx ||
        !this.voiceBus ||
        this.inactive ||
        this.isPageHidden() ||
        this.systemInterrupted ||
        !this.outputConnected ||
        this.ctx.state !== 'running' ||
        this.lifecycleEpoch !== decodeEpoch
      ) {
        this.voiceState = this.inactive || this.isPageHidden() ? 'paused_bg' : 'waiting_resume';
        this.voiceSubtitleOnly = false;
        this.pendingVoicePlayback = { lineId, tier, token, offsetSec };
        if (typeof window !== 'undefined') {
          window.clearTimeout(this.subtitleClearTimer);
        }
        return;
      }
      if (!buf) {
        this.enterSubtitleOnlyFallback(token, fallbackMs);
        return;
      }

      this.stopActiveVoice();
      const now = this.ctx.currentTime;
      const totalDur = Math.max(0.8, buf.duration);
      const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, totalDur - 0.03)));
      const remainDur = Math.max(0.03, totalDur - safeOffset);
      const remainMs = Math.round(remainDur * 1000 + 260);

      this.voiceState = 'playing';
      this.voiceSubtitleOnly = false;
      this.activeVoiceStartedAt = now;
      this.activeVoiceStartedWallMs = performance.now();
      this.activeVoiceOffsetSec = safeOffset;
      this.activeVoiceDurationSec = totalDur;
      if (!this.needsClockVerification || this.clockSample === null) {
        this.clockSample = { wall: this.activeVoiceStartedWallMs, audio: now };
      }
      this.currentSubtitleUntil = Date.now() + remainMs;
      this.scheduleVoiceFinish(token, remainMs + 80);

      // 起播期间持续压低 BGM 至 0.42；回升至 1.0 由 finishActiveVoice 在队列播空时显式执行，避免被恢复流程覆盖（P1-17）
      this.setVoiceDuck(true);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      // 所有语音统一零增益起音包络（首次 6ms 极短淡入防首帧阶跃杂音，断点续播 15ms 防爆音）
      const attackSec = safeOffset > 0.01 ? 0.015 : 0.006;
      g.gain.value = 0;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(1.22, now + attackSec);
      src.connect(g);
      g.connect(this.voiceBus);
      src.start(now, safeOffset);
      this.activeVoiceSource = src;
      this.activeVoiceGain = g;
      src.onended = () => {
        if (this.activeVoiceSource === src && token === this.voicePlayToken) {
          this.activeVoiceSource = null;
          this.activeVoiceGain = null;
          try {
            src.disconnect();
          } catch {
            // ignore
          }
          try {
            g.disconnect();
          } catch {
            // ignore
          }
          this.completedVoiceLog.push({ id: lineId, durationSec: Number(buf.duration.toFixed(2)) });
          if (this.completedVoiceLog.length > 128) this.completedVoiceLog.shift();
          this.finishActiveVoice(token);
        }
      };

      if (playBeep && !this.inactive && !this.isPageHidden() && !this.systemInterrupted && this.outputConnected) {
        const isAi =
          line.speaker === 'route01' ||
          line.speaker === 'omni' ||
          line.speaker === 'volt02' ||
          line.speaker === 'omni99';
        const freqs = isAi ? [987.77, 739.99] : [587.33, 880.0];
        freqs.forEach((f, idx) => {
          const osc = this.ctx!.createOscillator();
          const bg = this.ctx!.createGain();
          const toneAt = now + idx * 0.045;
          osc.type = isAi ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, toneAt);
          bg.gain.value = 0;
          bg.gain.setValueAtTime(0, now);
          bg.gain.setValueAtTime(0.0001, toneAt);
          bg.gain.linearRampToValueAtTime(0.06, toneAt + 0.005);
          bg.gain.exponentialRampToValueAtTime(0.0001, toneAt + 0.055);
          osc.connect(bg);
          bg.connect(this.voiceBus!);
          this.registerOscillator(osc, bg, 'voice');
          osc.start(toneAt);
          osc.stop(toneAt + 0.065);
        });
      }
    });
  }

  private playVoiceNow(baseId: string, tier: VoiceTier): void {
    // 只有通过冷却和优先级判断的事件才占用下一句。剧情队列始终保存原始 ID。
    const pool = tier !== 'story' && !CRITICAL_EPILOGUE_VOICE_IDS.has(baseId) ? VOICE_VARIANT_POOLS[baseId] : undefined;
    const cursor = this.variantCursor.get(baseId) ?? 0;
    const lineId = pool?.[cursor] ?? baseId;
    if (pool) this.variantCursor.set(baseId, (cursor + 1) % pool.length);
    const line = VOICE_MAP[lineId];
    if (!line) return;
    const nowMs = Date.now();
    const token = ++this.voicePlayToken;
    this.pendingVoicePlayback = null;
    this.pausedSubtitlePlayback = null;
    this.stopActiveVoice();
    if (!baseId.startsWith('lobby_')) this.voiceCooldowns.set(baseId, nowMs);
    this.activeVoiceLineId = lineId;
    this.activeVoiceTier = tier;
    this.activeVoiceStartedAt = 0;
    this.activeVoiceOffsetSec = 0;
    this.activeVoiceDurationSec = 0;
    this.currentSubtitlePriority = line.priority;
    this.playedVoiceLog.push(lineId);
    if (this.playedVoiceLog.length > 128) this.playedVoiceLog.shift();

    const fallbackMs = Math.max(2400, Math.min(8800, line.text.length * 145));
    this.currentSubtitleUntil = nowMs + fallbackMs;

    this.onSubtitle?.({
      id: line.id,
      speaker: line.speaker,
      speakerName: line.speakerName,
      text: line.text,
      expiresAt: this.currentSubtitleUntil,
      tier,
    });

    this.startVoiceAudioPlayback(lineId, tier, token, 0, true);
  }

  /** 战损、收获与 OMNI 数据环脉冲合成音共用音效总线，按音频时钟安排各声部的起音。 */
  private playSynthesizedCue(
    kind:
      | 'shield'
      | 'light'
      | 'heavy'
      | 'mech_down'
      | 'estop'
      | 'heartbeat'
      | 'impact'
      | 'gold'
      | 'mul'
      | 'relic'
      | 'omni_ring'
      | 'omni_omega'
      | 'overcontrol_ready'
      | 'overcontrol_burst',
  ): void {
    if (this.disposed || this.inactive || this.isPageHidden() || this.systemInterrupted || !this.outputConnected || this.settings.sfxVolume <= 0.01) return;
    if (!this.ctx || !this.sfxBus || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bus = this.sfxBus;

    const triggerTone = (
      type: OscillatorType,
      f0: number,
      f1: number,
      dur: number,
      peak: number,
      delay = 0,
      onEnded?: () => void,
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), now + delay + dur);
      g.gain.value = 0;
      g.gain.setValueAtTime(0, now);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(peak, now + delay + Math.min(0.01, dur * 0.12));
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(bus);
      this.registerOscillator(osc, g, 'sfx', onEnded);
      try {
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      } catch {
        for (const entry of this.activeOscillators) {
          if (entry.osc === osc) {
            this.activeOscillators.delete(entry);
            break;
          }
        }
        try { osc.disconnect(); } catch { /* ignore */ }
        try { g.disconnect(); } catch { /* ignore */ }
        onEnded?.();
        return null;
      }
      return osc;
    };

    if (kind === 'gold' || kind === 'mul' || kind === 'relic') {
      // 三个声部共占一个高优先级音效名额，押运车同帧双掉落只播放一次。
      if (this.activeSfxCount >= 18 || now - this.lastRewardChord < 0.09) return;
      this.lastRewardChord = now;
      const gen = this.ctxGeneration;
      this.activeSfxCount++;
      const root = kind === 'gold' ? 784 : kind === 'mul' ? 523.25 : 659.25;
      triggerTone('triangle', root, root, 0.16, 0.19);
      triggerTone('sine', root * 1.25, root * 1.25, 0.19, 0.22, 0.052);
      triggerTone('triangle', root * 1.5, root * 1.5, 0.29, 0.22, 0.104, () => {
        if (gen === this.ctxGeneration) this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
      });
      return;
    }
    if (kind === 'heartbeat') {
      triggerTone('sine', 224, 110, 0.1, 0.13);
      triggerTone('triangle', 310, 160, 0.075, 0.065, 0.13);
      return;
    }
    if (kind === 'heavy' || kind === 'mech_down' || kind === 'impact') {
      triggerTone('triangle', 3400, 1550, 0.015, 0.16);
      triggerTone('square', 760, 330, 0.07, 0.095, 0.03);
      if (kind === 'impact') return;
    }
    if (kind === 'shield') {
      triggerTone('triangle', 740, 1260, 0.14, 0.24);
      triggerTone('sine', 1120, 880, 0.12, 0.16, 0.03);
    } else if (kind === 'light') {
      triggerTone('triangle', 195, 68, 0.13, 0.34);
      triggerTone('sawtooth', 310, 145, 0.08, 0.14);
    } else if (kind === 'heavy') {
      triggerTone('sawtooth', 165, 42, 0.24, 0.42);
      triggerTone('sine', 115, 36, 0.28, 0.38);
      triggerTone('square', 520, 310, 0.11, 0.14, 0.03);
    } else if (kind === 'omni_ring') {
      // OMNI 数据环闭合脉冲：高频晶格谐波收束 + 金属环锁响 + 低频闭合冲击（区别于 ROUTE 工业重轨炮）
      triggerTone('sine', 1320, 420, 0.22, 0.24);
      triggerTone('triangle', 880, 260, 0.28, 0.22, 0.02);
      triggerTone('sine', 160, 48, 0.3, 0.34, 0.01);
    } else if (kind === 'omni_omega') {
      // OMNI Ω 奇点裁决重击：深沉次声压 + 双重撕裂金属共振，一眼区分普通数据环与终局暴走！
      triggerTone('sawtooth', 720, 140, 0.34, 0.32);
      triggerTone('triangle', 320, 62, 0.38, 0.38, 0.015);
      triggerTone('sine', 120, 34, 0.42, 0.44);
    } else if (kind === 'mech_down') {
      // 机械伺服掉电下行长啸 + 重甲剥离闷响
      triggerTone('sawtooth', 440, 68, 0.38, 0.36);
      triggerTone('triangle', 220, 48, 0.34, 0.42, 0.02);
      triggerTone('square', 680, 180, 0.16, 0.15, 0.05);
    } else if (kind === 'overcontrol_ready') {
      // 越权能量满格就绪提示音：干脆上扬双音阶
      triggerTone('triangle', 587, 880, 0.12, 0.22);
      triggerTone('sine', 880, 1175, 0.16, 0.24, 0.065);
    } else if (kind === 'overcontrol_burst') {
      // 越权超载爆发：涡轮升频拉爆 + 次低音落地重击 + 亮金和弦
      triggerTone('sawtooth', 220, 880, 0.22, 0.28);
      triggerTone('sine', 135, 38, 0.36, 0.44);
      triggerTone('triangle', 523, 1046, 0.24, 0.26, 0.035);
    } else {
      // 急停拍下：重击落地 + 紧急解锁上扬音
      triggerTone('triangle', 180, 52, 0.18, 0.4);
      triggerTone('sine', 320, 820, 0.26, 0.26, 0.04);
    }
  }

  /** 由可见战斗帧驱动，暂停、退出和队员回归时无需清理定时器。 */
  updateCriticalLevel(level: 0 | 1 | 2 | 3) {
    if (!level) {
      this.lastHeartbeat = -Infinity;
      return;
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.inactive || this.isPageHidden() || this.systemInterrupted || !this.outputConnected || this.settings.sfxVolume <= 0.01) return;
    if (ctx.currentTime - this.lastHeartbeat < 1.46 - level * 0.27) return;
    this.lastHeartbeat = ctx.currentTime;
    this.playSynthesizedCue('heartbeat');
  }

  private duckHeavyDamage() {
    const gain = this.damageDuck?.gain;
    if (!this.ctx || !gain || this.inactive || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const target = 10 ** (-4 / 20);
    this.holdAudioParam(gain, now);
    gain.linearRampToValueAtTime(target, now + 0.008);
    gain.setValueAtTime(target, now + 0.13);
    gain.linearRampToValueAtTime(1, now + 0.18);
  }

  /**
   * 极短瞬态 Hitmarker 确认脆声 + 破甲/击杀低频胸口重击（Sub-thump）：
   * 频段与角色人声错开，确保在语音播报期也能听出干脆的命中点与击杀爆发力。
   */
  playHitmarker(kind: 'normal' | 'crit' | 'armor_break' | 'kill'): void {
    if (
      this.disposed ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      !this.outputConnected ||
      this.settings.sfxVolume <= 0.01
    ) {
      return;
    }
    if (!this.ctx || !this.sfxBus || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    const minGap = kind === 'normal' ? 50 : 32;
    if (nowMs - this.lastHitmarkerMs < minGap) return;
    this.lastHitmarkerMs = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bus = this.sfxBus;

    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, peak: number, delay = 0) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, f1), now + delay + dur);
      g.gain.value = 0;
      g.gain.setValueAtTime(0, now);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(peak, now + delay + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(bus);
      this.registerOscillator(osc, g, 'sfx');
      try {
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.012);
      } catch {
        // ignore
      }
    };

    if (kind === 'normal') {
      tone('triangle', 3200, 1750, 0.015, 0.085);
    } else if (kind === 'crit') {
      tone('triangle', 3900, 2250, 0.018, 0.13);
      tone('sine', 1950, 1180, 0.026, 0.095, 0.006);
      tone('sine', 138, 48, 0.08, 0.18);
    } else if (kind === 'armor_break') {
      tone('sawtooth', 2650, 740, 0.052, 0.14);
      tone('triangle', 1520, 480, 0.07, 0.12, 0.01);
      tone('sine', 132, 42, 0.12, 0.28);
    } else {
      // kill: 清脆瞬态 + 低频重击收尾
      tone('triangle', 3600, 1600, 0.02, 0.11);
      tone('sine', 152, 46, 0.105, 0.24);
    }
  }

  /** 碎片首次砸地时的清脆金属/瓷甲撞击声（独立限频并受全套后台/静音守卫保护）。 */
  playDebrisClink(_x: number, heavy: boolean): void {
    if (
      this.disposed ||
      this.inactive ||
      this.isPageHidden() ||
      this.systemInterrupted ||
      !this.outputConnected ||
      this.settings.sfxVolume <= 0.01
    ) {
      return;
    }
    if (!this.ctx || !this.sfxBus || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastDebrisClinkMs < (heavy ? 70 : 115)) return;
    this.lastDebrisClinkMs = nowMs;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bus = this.sfxBus;
    const pitchJitter = 0.9 + Math.random() * 0.24;

    // 高频脆片敲击声
    const pingOsc = ctx.createOscillator();
    const pingGain = ctx.createGain();
    pingOsc.type = 'triangle';
    pingOsc.frequency.setValueAtTime((heavy ? 1480 : 2150) * pitchJitter, now);
    pingOsc.frequency.exponentialRampToValueAtTime((heavy ? 520 : 880) * pitchJitter, now + (heavy ? 0.075 : 0.048));
    pingGain.gain.value = 0;
    pingGain.gain.setValueAtTime(0.0001, now);
    pingGain.gain.linearRampToValueAtTime(heavy ? 0.14 : 0.075, now + 0.004);
    pingGain.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.08 : 0.052));
    pingOsc.connect(pingGain);
    pingGain.connect(bus);
    this.registerOscillator(pingOsc, pingGain, 'sfx');
    try {
      pingOsc.start(now);
      pingOsc.stop(now + (heavy ? 0.09 : 0.06));
    } catch {
      return;
    }

    // 重型护甲砸地叠加一声短促低频落地闷响
    if (heavy) {
      const thudOsc = ctx.createOscillator();
      const thudGain = ctx.createGain();
      thudOsc.type = 'sine';
      thudOsc.frequency.setValueAtTime(168 * pitchJitter, now);
      thudOsc.frequency.exponentialRampToValueAtTime(56, now + 0.095);
      thudGain.gain.value = 0;
      thudGain.gain.setValueAtTime(0.0001, now);
      thudGain.gain.linearRampToValueAtTime(0.18, now + 0.006);
      thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
      thudOsc.connect(thudGain);
      thudGain.connect(bus);
      this.registerOscillator(thudOsc, thudGain, 'sfx');
      try {
        thudOsc.start(now);
        thudOsc.stop(now + 0.11);
      } catch {
        // ignore
      }
    }
  }

  /** 首页试射只播放轻量枪声，避免触发战斗震动或奖励反馈；冷启动异步 resume 或解码期间短窗补播首发枪声。 */
  playPracticeShot(weapon: WeaponId, x: number): void {
    const now = performance.now();
    const shot = WEAPON_SFX_MAP[weapon];
    if (now - this.lastShotMs < shot.cooldownMs) return;
    this.lastShotMs = now;
    this.playBufferSfx(shot.key, {
      gain: shot.gain * 0.48,
      pan: x / 4.2,
      replayOnDecode: true,
    });
  }

  consumeEvents(events: SimEvent[]): void {
    const nowMs = performance.now();
    for (const ev of events) {
      if (ev.type === 'fire') {
        if (ev.isBurst) {
          if (ev.visualKind === 'micro_missile') {
            this.playBufferSfx('sfx_shot_missile', { gain: 0.78, pan: ev.x / 4.2, rate: 0.96 + Math.random() * 0.1 });
          } else if (ev.visualKind === 'mech_flak' || ev.visualKind === 'mech_shell') {
            this.playBufferSfx('sfx_shot_shotgun', { gain: 0.88, pan: ev.x / 4.2, rate: 0.76 + Math.random() * 0.08 });
          } else if (ev.visualKind === 'crescent_blade') {
            this.playBufferSfx('sfx_shot_sonic', { gain: 0.72, pan: ev.x / 4.2, rate: 1.28 + Math.random() * 0.08 });
          } else {
            this.playBufferSfx('sfx_shot_burst', { gain: 0.85, pan: ev.x / 4.2, rate: 0.96 + Math.random() * 0.08 });
          }
        } else {
          const cfg = WEAPON_SFX_MAP[ev.weaponId] ?? WEAPON_SFX_MAP.rivet_rifle;
          if (nowMs - this.lastShotMs > cfg.cooldownMs) {
            this.lastShotMs = nowMs;
            this.playBufferSfx(cfg.key, {
              gain: cfg.gain,
              pan: ev.x / 4.2,
              rate: 0.94 + Math.random() * 0.12,
            });
          }
        }
      } else if (ev.type === 'hit_enemy') {
        const pan = ev.x / 4.2;
        if (nowMs - this.lastHitComboMs > 420) this.hitComboStep = 0;
        this.lastHitComboMs = nowMs;
        const comboLift = Math.min(0.24, this.hitComboStep * 0.022);
        const isBossHit = ev.bossInstanceId !== undefined;
        const isWeakCrit = Boolean(ev.crit || ev.weakpointExposed || ev.eliteWindowOpen);
        if (isWeakCrit) {
          if (nowMs - this.lastCritMs > 50) {
            this.lastCritMs = nowMs;
            this.hitComboStep = (this.hitComboStep + 1) % 12;
            this.playBufferSfx('sfx_hit_crit', {
              priority: true,
              gain: 0.82,
              pan,
              rate: 0.96 + comboLift * 0.7 + Math.random() * 0.05,
            });
            this.playHitmarker('crit');
          }
        } else if (ev.shielded) {
          if (nowMs - this.lastShieldMs > 72) {
            this.lastShieldMs = nowMs;
            this.playBufferSfx('sfx_hit_shield', { gain: 0.74, pan, rate: 1.04 + Math.random() * 0.12 });
          }
        } else if (nowMs - this.lastHitMs > 52) {
          this.lastHitMs = nowMs;
          this.hitComboStep = (this.hitComboStep + 1) % 12;
          this.playBufferSfx('sfx_hit_ceramic', {
            priority: isBossHit,
            gain: isBossHit ? 0.74 : 0.68,
            pan,
            rate: (isBossHit ? 0.84 : 0.94) + comboLift + Math.random() * 0.06,
          });
          this.playHitmarker('normal');
        }
        if ((isWeakCrit || ev.visualKind === 'mech_shell' || ev.visualKind === 'mech_flak' ||
          ev.visualKind === 'breach_shotgun' || ev.visualKind === 'sonic_cannon') && nowMs - this.lastHeavyHitMs > 90) {
          this.lastHeavyHitMs = nowMs;
          this.playSynthesizedCue('impact');
        }
      } else if (ev.type === 'prop_blocked') {
        if (nowMs - this.lastPropBlockMs > 85) {
          this.lastPropBlockMs = nowMs;
          this.playBufferSfx('sfx_prop_block', { gain: 0.65, pan: ev.x / 4.2, rate: 0.92 + Math.random() * 0.16 });
        }
      } else if (ev.type === 'chain_arc') {
        if (nowMs - this.lastChainArcMs > 95) {
          this.lastChainArcMs = nowMs;
          this.playBufferSfx('sfx_chain_arc', {
            gain: 0.72,
            pan: (ev.x1 + ev.x2) * 0.12,
            rate: 0.94 + Math.random() * 0.14,
          });
        }
      } else if (ev.type === 'kill_enemy') {
        const heavy = ev.kind === 'heavy_mech' || ev.kind === 'shieldbot' || ev.kind === 'capacitor';
        this.playBufferSfx('sfx_kill_shatter', {
          priority: true,
          gain: heavy ? 0.98 : 0.78,
          pan: ev.x / 4.2,
          rate: heavy ? 0.85 : 1.05 + Math.random() * 0.12,
        });
        this.playHitmarker(heavy ? 'armor_break' : 'kill');
        if (heavy) this.vibrate(22);
      } else if (ev.type === 'gate_hit') {
        if (nowMs - this.lastGateHitMs > 62) {
          this.lastGateHitMs = nowMs;
          const rate = GATE_PITCH_RATIOS[this.gateNoteStep % GATE_PITCH_RATIOS.length]!;
          this.gateNoteStep += 1;
          this.playBufferSfx('sfx_gate_charge', { gain: 0.68, pan: ev.x / 4.2, rate });
        }
      } else if (ev.type === 'gate_flipped') {
        this.gateNoteStep = 0;
        this.playBufferSfx('sfx_gate_override', {
          gain: 1.0,
          pan: ev.x / 4.2,
          rate: ev.overclocked ? 1.15 : 1.0,
        });
        this.vibrate([20, 18, 32]);
      } else if (ev.type === 'relic_granted') {
        this.playSynthesizedCue('relic');
      } else if (ev.type === 'overcontrol_ready') {
        this.playSynthesizedCue('overcontrol_ready');
        this.vibrate(14);
      } else if (ev.type === 'overcontrol_burst') {
        this.playBufferSfx('sfx_gate_override', {
          priority: true,
          gain: 0.96,
          pan: ev.x / 4.2,
          rate: 1.22,
        });
        this.playSynthesizedCue('overcontrol_burst');
        this.vibrate([24, 14, 46]);
      } else if (ev.type === 'gate_entered' && ev.positive && (ev.overclocked || ev.gateKind === 'mul')) {
        this.playSynthesizedCue(ev.overclocked ? 'gold' : 'mul');
      } else if (ev.type === 'gate_entered') {
        this.playBufferSfx(ev.positive ? 'sfx_ui_deploy' : 'sfx_hit_shield', {
          gain: 0.85,
          pan: ev.x / 4.2,
          rate: ev.positive ? 1.08 : 0.62,
        });
      } else if (ev.type === 'crate_broken' || ev.type === 'obstacle_broken' || ev.type === 'barrel_exploded') {
        this.playBufferSfx('sfx_crate_smash', {
          priority: ev.type === 'obstacle_broken' && ev.kind === 'shield_plate',
          gain: ev.type === 'obstacle_broken' ? 0.82 : 1.0,
          pan: ev.x / 4.2,
          rate: ev.type === 'obstacle_broken' ? 0.92 : 1.0,
        });
        this.vibrate([22, 18, 30]);
      } else if (ev.type === 'squad_promoted') {
        this.playBufferSfx('sfx_mech_drop', { gain: 1.0, pan: ev.x / 4.2 });
        this.vibrate([28, 22, 42]);
      } else if (ev.type === 'turret_deployed') {
        this.playBufferSfx('sfx_turret_deploy', { gain: 0.88, pan: ev.x / 4.2 });
        this.vibrate(14);
      } else if (ev.type === 'squad_damaged') {
        const kind = ev.feedback?.kind ?? (ev.shielded ? 'shield_block' : ev.lost >= 3 ? 'heavy_loss' : 'light_loss');
        if (kind === 'precision_dodge') continue;
        if (kind === 'heavy_loss' || kind === 'mech_downgrade') this.duckHeavyDamage();
        if (kind === 'shield_block' || kind === 'parry_block') {
          this.playBufferSfx('sfx_hit_shield', { priority: true, gain: 0.84, pan: ev.x / 4.2, rate: 1.32 });
          this.playSynthesizedCue('shield');
          this.vibrate(18);
        } else if (kind === 'mech_downgrade') {
          this.playBufferSfx('sfx_kill_shatter', { priority: true, gain: 0.94, pan: ev.x / 4.2, rate: 0.72 });
          this.playSynthesizedCue('mech_down');
          this.vibrate([40, 22, 54]);
        } else if (kind === 'heavy_loss') {
          this.playBufferSfx('sfx_hit_ceramic', { priority: true, gain: 0.86, pan: ev.x / 4.2, rate: 0.62 });
          this.playSynthesizedCue('heavy');
          this.vibrate([36, 20, 44]);
        } else if (kind === 'estop_rescue') {
          this.playBufferSfx('sfx_boss_phase', { priority: true, gain: 0.88, rate: 1.15 });
          this.playSynthesizedCue('estop');
          this.vibrate([36, 18, 52]);
        } else {
          this.playBufferSfx('sfx_hit_ceramic', { priority: true, gain: 0.72, pan: ev.x / 4.2, rate: 0.78 });
          this.playSynthesizedCue('light');
          this.vibrate(24);
        }
      } else if (ev.type === 'boss_entry') {
        this.playBossEntry();
        this.vibrate([30, 20, 45]);
      } else if (ev.type === 'boss_phase') {
        this.playBufferSfx('sfx_boss_phase', {
          priority: ev.phase === 4,
          gain: ev.phase === 4 ? 1.0 : 0.96,
          rate: ev.phase === 4 ? 0.84 : ev.phase === 3 ? 1.1 : 1.0,
        });
        if (ev.phase === 4) {
          this.playSynthesizedCue('omni_omega');
        }
        this.setIntensity('boss2');
        this.vibrate(ev.phase === 4 ? [40, 24, 52, 24, 60] : [24, 18, 36]);
      } else if (ev.type === 'rail_charge') {
        this.playRailCharge();
      } else if (ev.type === 'rail_fire') {
        this.playRailFire();
        this.vibrate([26, 14, 34]);
      } else if (ev.type === 'omni_ring_burst') {
        this.playSynthesizedCue(ev.omega ? 'omni_omega' : 'omni_ring');
        this.vibrate(ev.omega ? [32, 16, 44] : [22, 12, 30]);
      } else if (ev.type === 'liberation') {
        this.playLiberation();
        this.vibrate([24, 24, 60]);
      } else if (ev.type === 'boss_part_broken') {
        this.dropBossBeat();
        this.playBufferSfx('sfx_crate_smash', { gain: 0.96, pan: ev.x / 4.2, rate: 0.9 });
        this.vibrate([28, 20, 42]);
      } else if (ev.type === 'boss_stunned') {
        this.playBufferSfx('sfx_hit_crit', { gain: 0.92, pan: ev.x / 4.2, rate: 0.78 });
        this.vibrate([22, 16, 28]);
      } else if (ev.type === 'boss_shield_broken') {
        this.dropBossBeat();
        this.playBufferSfx('sfx_gate_override', { priority: true, gain: 1.0, rate: 0.85 });
        this.playBufferSfx('sfx_crate_smash', { priority: true, gain: 0.95, rate: 0.88 });
        this.vibrate([32, 24, 52]);
      } else if (ev.type === 'arc_conduit_zap') {
        this.playBufferSfx('sfx_arc_zap', { gain: 0.78, pan: ev.lane === 0 ? -0.45 : 0.45 });
      } else if (ev.type === 'breaker_cut') {
        this.playBufferSfx('sfx_breaker_cut', { gain: 0.96, pan: ev.x / 4.2 });
        this.vibrate([18, 12, 24]);
      } else if (ev.type === 'pylon_emp') {
        this.playBufferSfx('sfx_pylon_emp', { gain: 1.0, pan: ev.x / 4.2 });
        this.vibrate([26, 16, 36]);
      } else if (ev.type === 'mirage_revealed') {
        this.playBufferSfx('sfx_mirage_shatter', { gain: 0.9, pan: ev.x / 4.2 });
        this.vibrate(16);
      } else if (ev.type === 'ally_relay') {
        this.playBufferSfx('sfx_ally_relay', { gain: 0.96 });
        this.vibrate([16, 14, 24]);
      } else if (ev.type === 'meta_plaque_shattered') {
        this.cancelOutdatedVoices(['omni99_boss_entry', 'omni99_plaque_offer']);
        this.playBufferSfx('sfx_plaque_smash', { gain: 1.0 });
        this.vibrate([32, 20, 48]);
      } else if (ev.type === 'master_switch_pulled') {
        this.cancelOutdatedVoices(['omni99_boss_entry', 'omni99_plaque_offer', 'omni99_plaque_broken', 'omni99_switch_open']);
        this.playBufferSfx('sfx_master_switch', { priority: true, gain: 1, rate: 0.84 });
        this.vibrate([36, 22, 60]);
      } else if (ev.type === 'patch_pushed') {
        this.playBufferSfx('sfx_boss_phase', { gain: 0.76, rate: 1.18 });
      } else if (ev.type === 'segment_clear') {
        this.playBufferSfx('sfx_segment_clear', { gain: 0.92 });
        this.vibrate([16, 14, 24]);
      } else if (ev.type === 'voice') {
        this.triggerVoice(ev.lineId);
      } else if (ev.type === 'victory') {
        this.playBufferSfx('sfx_segment_clear', { gain: 1.0, rate: 1.08 });
        this.playBufferSfx('sfx_gate_override', { gain: 0.95, rate: 1.12 });
      } else if (ev.type === 'defeat') {
        this.playBufferSfx('sfx_defeat', { gain: 0.96 });
        this.vibrate([45, 30, 60]);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.pausedSubtitlePlayback = null;
    this.clearHealthCheckTimer();
    this.clearResumeDeadlineTimers();
    if (typeof window !== 'undefined') {
      window.clearTimeout(this.subtitleClearTimer);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pageshow', this.onPageShow as EventListener);
      window.removeEventListener('focus', this.onForeground);
      window.removeEventListener('blur', this.onBackground);
      window.removeEventListener('pagehide', this.onBackground);
      window.removeEventListener('pointerdown', this.onUserGesture, true);
      window.removeEventListener('pointerup', this.onUserGesture, true);
      window.removeEventListener('touchstart', this.onUserGesture, true);
      window.removeEventListener('touchend', this.onUserGesture, true);
      window.removeEventListener('click', this.onUserGesture, true);
      window.removeEventListener('keydown', this.onUserGesture, true);
    }
    if (this.ctx) {
      this.releaseContext(this.ctx);
    }
  }
}
