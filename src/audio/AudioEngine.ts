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
 * OVERCONTROL v0.8.1 母带级混合音频引擎（全面对齐 iOS Safari / PWA 后台音频恢复工程底线）：
 * 1. 遵循 WebKit CoreAudio 实机铁律：切后台绝不手动调用 ctx.suspend()，而是极短斜坡静音、记录配乐偏移并停掉旧源；
 * 2. 完整监听 visibilitychange / pagehide / blur / pageshow / focus / ctx.onstatechange（覆盖 WebKit interrupted 状态），
 *    同时在全局 pointerdown / touchend / keydown 手势内做 1 采样硬件解锁、时钟卡死（clockStalled）检测重建与配乐续播淡入；
 * 3. 加载 3 首无缝回卷 Industrial Funk 配乐 + 27 条差异化重击 SFX + 19 条高表现力中文配音（播音自动 Ducking BGM）。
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
  private pausedBgm: { key: BgmKey; offset: number } | null = null;

  private settings: PlayerSettings;
  private currentActId: ActId = 'act1';
  /** G8 / P1-12 切幕音频域世代号：用于阻断切幕前已发出的旧幕异步 fetch/decode 回写污染新幕缓存 */
  private actScopeVersion = 0;
  private desiredBgm: BgmKey = 'bgm_map';
  private desiredIntensity: MusicIntensity = 'map';
  private inactive = false;
  private disposed = false;
  private pendingResume = false;
  private clockSample: { wall: number; audio: number } | null = null;
  /** 看门狗检测到硬件音频时钟滞后/停钟时置位，确保下次手势恢复必定重建上下文（P1-11） */
  private clockStallDetected = false;

  private activeSfxCount = 0;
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

  private variantCursor = new Map<string, number>();
  private voiceCooldowns = new Map<string, number>();
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceLineId: string | null = null;
  private activeVoiceTier: VoiceTier | null = null;
  private activeVoiceStartedAt = 0;
  private activeVoiceStartedWallMs = 0;
  private activeVoiceOffsetSec = 0;
  private activeVoiceDurationSec = 0;
  private watchdogFallbackVoiceLog: Array<{ id: string; playedSec: number; durationSec: number }> = [];
  private voiceState: 'idle' | 'waiting_resume' | 'decoding' | 'playing' | 'paused_bg' = 'idle';
  private pendingVoicePlayback: { lineId: string; tier: VoiceTier; token: number; offsetSec: number } | null = null;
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
      window.addEventListener('pageshow', this.onForeground);
      window.addEventListener('focus', this.onForeground);
      window.addEventListener('blur', this.onBackground);
      window.addEventListener('pagehide', this.onBackground);
      window.addEventListener('pointerdown', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('touchend', this.onUserGesture, { capture: true, passive: true });
      window.addEventListener('keydown', this.onUserGesture, { capture: true, passive: true });
    }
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

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.94;
    this.masterGain.connect(this.compressor);

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1;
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
   * 同时比对绝对增量与墙钟-音频钟漂移（>=0.5s），即使播放至 6.60s/7.01s 后突然停钟也能立刻检出。
   */
  private clockStalled(ctx: AudioContext): boolean {
    const sample = this.clockSample;
    const wall = performance.now();
    if (!sample || ctx.state !== 'running' || wall - sample.wall < 500) return false;
    const audio = ctx.currentTime;
    const wallElapsedSec = (wall - sample.wall) / 1000;
    const audioElapsedSec = audio - sample.audio;
    const stalled = audioElapsedSec < 0.05 || wallElapsedSec - audioElapsedSec >= 0.4;
    if (!stalled) {
      this.clockSample = { wall, audio };
    }
    return stalled;
  }

  private releaseContext(ctx: AudioContext): void {
    ctx.onstatechange = null;
    this.ctxGeneration += 1;
    this.activeSfxCount = 0;
    this.stopBgmImmediate();
    this.stopActiveVoice();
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
    this.clockSample = null;
    this.clockStallDetected = false;
    if (this.ctx === ctx) this.ctx = null;
    try {
      void ctx.close().catch(() => {});
    } catch {
      // ignore closed context
    }
  }

  private ensureContext(fromGesture = false): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;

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
      this.createGraph(this.ctx);
      this.preloadAssets();
      if (this.desiredIntensity !== 'map') this.preloadCombatAssets();
      if (this.desiredIntensity === 'boss2') this.preloadBossAssets();
    }

    if (fromGesture && !this.inactive && (this.pendingResume || this.ctx.state !== 'running')) {
      this.playSilentUnlockSample(this.ctx);
      this.resumePlayback();
    } else if (!this.inactive && this.ctx.state !== 'running') {
      this.resumePlayback();
    }
    return this.ctx;
  }

  /** iOS 要求在同步用户手势调用栈内播放 1 帧静音采样并调用 resume，以唤醒硬件音频路由。 */
  private playSilentUnlockSample(ctx: AudioContext): void {
    try {
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
      silent.connect(ctx.destination);
      silent.start(0);
    } catch {
      // ignore
    }
  }

  private resumePlayback(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed || this.inactive || ctx.state === 'closed') return;
    this.pendingResume = true;
    try {
      const task = ctx.resume();
      this.completeResume(ctx);
      if (task && typeof task.then === 'function') {
        void task.then(
          () => this.completeResume(ctx),
          () => {
            if (this.ctx === ctx && !this.disposed && ctx.state !== 'closed' && ctx.state !== 'running') {
              this.pendingResume = true;
            }
          },
        );
      }
    } catch {
      this.pendingResume = true;
    }
  }

  private completeResume(ctx: AudioContext): void {
    if (this.ctx !== ctx || this.disposed || this.inactive || ctx.state !== 'running') return;
    // 幂等保护：同一次恢复周期内同步分支已完成后，后续异步 resume.then / statechange 不再重复调用 restoreGains 覆盖 Ducking（P1-17）
    const wasPending = this.pendingResume;
    if (!wasPending && this.activeBgmSource && !this.pendingVoicePlayback) {
      return;
    }
    this.clockSample = { wall: performance.now(), audio: ctx.currentTime };
    this.pendingResume = false;
    if (!this.lastNotifiedUnlocked) {
      this.lastNotifiedUnlocked = true;
      this.onAudioUnlocked?.(true);
    }
    this.restoreGains(wasPending);
    this.ensureBgmPlaying(wasPending);
    this.resumePendingVoiceIfNeeded();
  }

  /** 单一 Ducking 调度入口（P1-17）：语音播完回 idle 时必然回升至 1.0，连播期间持续保持 0.42 无突升 */
  private setVoiceDuck(ducked: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setTargetAtTime(ducked ? 0.42 : 1.0, now, ducked ? 0.04 : 0.16);
  }

  private restoreGains(fadeIn: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.bgmBus || !this.sfxBus || !this.voiceBus) return;
    const now = ctx.currentTime;
    const masterTarget = 0.94;
    const bgmTarget = this.settings.bgmVolume * 0.54;
    const sfxTarget = this.settings.sfxVolume * 0.9;
    const voiceTarget = this.settings.voiceVolume * 0.88;

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(masterTarget, now);

    this.bgmBus.gain.cancelScheduledValues(now);
    if (fadeIn) {
      this.bgmBus.gain.setValueAtTime(0.0001, now);
      this.bgmBus.gain.linearRampToValueAtTime(bgmTarget, now + 0.35);
    } else {
      this.bgmBus.gain.setTargetAtTime(bgmTarget, now, 0.05);
    }

    this.sfxBus.gain.cancelScheduledValues(now);
    this.sfxBus.gain.setTargetAtTime(sfxTarget, now, 0.03);

    this.voiceBus.gain.cancelScheduledValues(now);
    this.voiceBus.gain.setTargetAtTime(voiceTarget, now, 0.03);

    if (this.duckGain) {
      // 恢复总线增益时若剧情/战中语音仍在播放或待续播，保持 0.42 Ducking；若已空闲则恢复 1.0（P1-17）
      const shouldDuck =
        this.voiceState === 'playing' || this.activeVoiceSource !== null || this.pendingVoicePlayback !== null;
      this.setVoiceDuck(shouldDuck);
    }
  }

  private silenceImmediate(duration = 0.015): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    for (const node of [this.masterGain, this.bgmBus, this.sfxBus, this.voiceBus]) {
      if (!node) continue;
      const param = node.gain;
      const current = Number.isFinite(param.value) ? param.value : 0;
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(current, now);
      }
      param.linearRampToValueAtTime(0, now + duration);
    }
  }

  private rememberBgmPosition(): void {
    if (this.activeBgmKey && this.ctx) {
      const elapsed = Math.max(0, this.ctx.currentTime - this.activeBgmStartedAt);
      this.pausedBgm = { key: this.activeBgmKey, offset: elapsed };
    }
  }

  private stopBgmImmediate(): void {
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
    this.activeVoiceSource = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
  }

  private pauseStoryVoiceForSuspension(): void {
    if (this.activeVoiceTier === 'story' && this.activeVoiceLineId) {
      let nextOffset = this.activeVoiceOffsetSec;
      if (this.ctx && this.activeVoiceSource && this.voiceState === 'playing') {
        const played = Math.max(0, this.ctx.currentTime - this.activeVoiceStartedAt);
        // 保留至多 30ms 尾音裕量，确保剩余 50–150ms 停钟时仍精确续播剩余台词（P1-11）
        const cap = this.activeVoiceDurationSec > 0.08 ? this.activeVoiceDurationSec - 0.03 : nextOffset + played;
        nextOffset = Math.min(Math.max(0, nextOffset + played), Math.max(0, cap));
      }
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
      // 非关键闲聊语音在切后台时直接收口，不占用恢复通道
      this.finishActiveVoice(this.voicePlayToken);
    }
    this.stopActiveVoice();
  }

  private onStateChange = (): void => {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const state = ctx.state as string;
    if (state === 'running') {
      this.completeResume(ctx);
      return;
    }
    // 覆盖标准 'suspended' 以及 iOS WebKit 专属 'interrupted' 状态！
    this.rememberBgmPosition();
    this.stopBgmImmediate();
    this.pauseStoryVoiceForSuspension();
    this.pendingResume = state !== 'closed';
    if (state === 'closed') {
      this.buffers.clear();
    } else if (!this.inactive) {
      this.resumePlayback();
    }
  };

  /**
   * 后台切换或失焦：绝不手动调用 ctx.suspend()（iOS WebKit 手调 suspend 再 resume 会卡死时钟），
   * 改为 15ms 极速静音斜坡 + 记录配乐与关键剧情语音偏移 + 立刻停掉声源，回前台时全新起播无缝接续！
   */
  private onBackground = (): void => {
    if (this.disposed || this.inactive) return;
    this.inactive = true;
    this.pendingResume = true;
    this.rememberBgmPosition();
    this.silenceImmediate(0.015);
    this.stopBgmImmediate();
    this.pauseStoryVoiceForSuspension();
  };

  private onForeground = (): void => {
    if (this.disposed || (typeof document !== 'undefined' && document.hidden)) return;
    this.inactive = false;
    if (!this.ctx) return;
    if (this.pendingResume || this.ctx.state !== 'running' || !this.activeBgmSource) {
      this.resumePlayback();
    }
  };

  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.onBackground();
    } else {
      this.onForeground();
    }
  };

  private onUserGesture = (): void => {
    if (this.disposed || (typeof document !== 'undefined' && document.hidden)) return;
    this.inactive = false;
    // 首页冷启动首次交互：若音频尚未初始化且未全静音，立刻借此次手势解锁 AudioContext 并淡入首页 bgm_map
    if (!this.ctx) {
      if (this.settings.bgmVolume > 0.001 || this.settings.sfxVolume > 0.001 || this.settings.voiceVolume > 0.001) {
        this.unlock();
      }
      return;
    }
    if (this.pendingResume || this.ctx.state !== 'running' || !this.activeBgmSource || this.clockStalled(this.ctx)) {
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
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(active ? 0.025 : 1, now + (active ? 0.18 : 0.24));
  }

  private dropBossBeat(): void {
    if (!this.ctx || !this.beatGain) return;
    const now = this.ctx.currentTime;
    const gain = this.beatGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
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

  unlock(): void {
    if (this.disposed || (typeof document !== 'undefined' && document.hidden)) return;
    const wasInactive = this.inactive;
    this.inactive = false;
    // 上下文已处于稳定运行且无挂起恢复/时钟停滞时直接返回，防止普通触控反复调用 restoreGains 取消语音 Ducking（P1-17）
    if (
      !wasInactive &&
      !this.pendingResume &&
      !this.clockStallDetected &&
      this.ctx &&
      this.ctx.state === 'running' &&
      !this.clockStalled(this.ctx)
    ) {
      return;
    }
    const ctx = this.ensureContext(true);
    if (ctx && ctx.state === 'running') {
      this.completeResume(ctx);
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
    voiceState: 'idle' | 'waiting_resume' | 'decoding' | 'playing' | 'paused_bg';
    activeVoiceLineId: string | null;
    pendingVoiceLineId: string | null;
    activeAudioNodes: number;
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
      voiceState: this.voiceState,
      activeVoiceLineId: this.activeVoiceLineId,
      pendingVoiceLineId: this.pendingVoicePlayback?.lineId ?? null,
      activeAudioNodes: this.activeSfxCount + (this.activeBgmSource ? 1 : 0) + (this.activeVoiceSource ? 1 : 0),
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
    const prevVoice = this.settings.voiceVolume;
    this.settings = { ...next };
    if (!this.ctx) {
      if (next.voiceVolume <= 0.001 && prevVoice > 0.001) {
        this.resetVoices({ forceStopAll: true });
      }
      return;
    }
    const now = this.ctx.currentTime;
    this.bgmBus?.gain.setTargetAtTime(next.bgmVolume * 0.54, now, 0.06);
    this.sfxBus?.gain.setTargetAtTime(next.sfxVolume * 0.9, now, 0.05);
    this.voiceBus?.gain.setTargetAtTime(next.voiceVolume * 0.88, now, 0.05);
    if (next.bgmVolume <= 0.001) {
      this.stopBgmImmediate();
    } else if (!this.inactive && this.ctx.state === 'running') {
      this.ensureBgmPlaying();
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
      const rate = level === 'overclock' ? 1.045 : 1.0;
      this.activeBgmSource.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.35);
    }
  }

  private ensureBgmPlaying(fadeIn = false): void {
    if (
      !this.ctx ||
      !this.bgmBus ||
      this.inactive ||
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
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
      oldGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      window.setTimeout(() => {
        try {
          oldSrc.stop();
        } catch {
          // already stopped
        }
      }, 620);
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

    // 从切后台前记录的偏移无缝续播！
    let startOffset = 0;
    if (this.pausedBgm && this.pausedBgm.key === targetKey && exactLoop > 0.5) {
      startOffset = safeStart + (this.pausedBgm.offset % exactLoop);
    }
    this.pausedBgm = null;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(1.0, now + (fadeIn ? 0.35 : 0.52));

    src.connect(g);
    g.connect(this.bgmBus);
    src.start(now, startOffset);

    this.activeBgmKey = targetKey;
    this.activeBgmSource = src;
    this.activeBgmGain = g;
    this.activeBgmStartedAt = now - Math.max(0, startOffset - safeStart);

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

  private playBufferSfx(key: SfxKey, opts: { gain?: number; pan?: number; rate?: number; priority?: boolean } = {}): void {
    const ctx = this.ensureContext(false);
    if (!ctx || !this.sfxBus || this.inactive || ctx.state !== 'running' || this.settings.sfxVolume <= 0.01 || this.activeSfxCount >= (opts.priority ? 18 : 14)) {
      return;
    }
    const buf = this.buffers.get(key);
    if (!buf) {
      // 首次点击撕单或直接跳至 Boss 时可能还在解码，关键音效在本次操作内补播一次。
      if (key === 'sfx_paper_rip' || key === 'sfx_boss_entry' || key === 'sfx_master_switch') {
        const start = ctx.currentTime;
        void this.loadBuffer(key).then(buf => {
          if (buf && this.ctx === ctx && ctx.currentTime - start < 0.38 && this.buffers.has(key)) {
            this.playBufferSfx(key, opts);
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

    if (typeof ctx.createStereoPanner === 'function' && opts.pan !== undefined) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.8, Math.min(0.8, opts.pan));
      src.connect(g);
      g.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      src.connect(g);
      g.connect(this.sfxBus);
    }

    src.start(ctx.currentTime);
    src.onended = () => {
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
    if (!this.settings.hapticsEnabled) return;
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
      this.stopActiveVoice();
      this.activeVoiceLineId = null;
      this.activeVoiceTier = null;
      this.activeVoiceStartedAt = 0;
      this.activeVoiceOffsetSec = 0;
      this.activeVoiceDurationSec = 0;
      this.voiceState = 'idle';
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
    this.activeVoiceLineId = null;
    this.activeVoiceTier = null;
    this.activeVoiceStartedAt = 0;
    this.activeVoiceStartedWallMs = 0;
    this.activeVoiceOffsetSec = 0;
    this.activeVoiceDurationSec = 0;
    this.voiceState = 'idle';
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
    if (this.activeVoiceSource && this.ctx) {
      const ctx = this.ctx;
      const audioElapsed = Math.max(0, ctx.currentTime - this.activeVoiceStartedAt);
      const playedSec = this.activeVoiceOffsetSec + audioElapsed;
      const remainingAudioSec = this.activeVoiceDurationSec - playedSec;
      const wallElapsedSec = Math.max(0, (performance.now() - this.activeVoiceStartedWallMs) / 1000);
      const wallAudioLagSec = wallElapsedSec - audioElapsed;
      const stalled = this.clockStalled(ctx) || wallAudioLagSec >= 0.25;

      if (ctx.state !== 'running' || stalled || remainingAudioSec > 0.005) {
        if (stalled) this.clockStallDetected = true;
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
    this.stopActiveVoice();
    this.activeVoiceLineId = null;
    this.activeVoiceTier = null;
    this.activeVoiceStartedAt = 0;
    this.activeVoiceOffsetSec = 0;
    this.activeVoiceDurationSec = 0;
    this.voiceState = 'idle';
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

  private resumePendingVoiceIfNeeded(): void {
    const pending = this.pendingVoicePlayback;
    if (!pending || this.disposed || this.inactive) return;
    if (pending.token !== this.voicePlayToken) {
      this.pendingVoicePlayback = null;
      return;
    }
    if (!this.ctx || !this.voiceBus || this.ctx.state !== 'running') return;
    this.pendingVoicePlayback = null;
    this.startVoiceAudioPlayback(pending.lineId, pending.tier, pending.token, pending.offsetSec, false);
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
      this.voiceState = 'playing';
      this.currentSubtitleUntil = Date.now() + fallbackMs;
      this.scheduleVoiceFinish(token, fallbackMs);
      return;
    }

    const ctx = this.ensureContext(false);
    if (!ctx || !this.voiceBus) {
      this.voiceState = 'playing';
      this.currentSubtitleUntil = Date.now() + fallbackMs;
      this.scheduleVoiceFinish(token, fallbackMs);
      return;
    }

    const voiceKey = `voice_${lineId}`;

    // 若上下文尚未完成异步 resume 或当前处于后台，先挂起等待恢复，同时提前预加载音频缓冲！
    if (this.inactive || ctx.state !== 'running') {
      this.voiceState = this.inactive ? 'paused_bg' : 'waiting_resume';
      this.pendingVoicePlayback = { lineId, tier, token, offsetSec };
      if (typeof window !== 'undefined') {
        window.clearTimeout(this.subtitleClearTimer);
      }
      void this.loadBuffer(voiceKey);
      return;
    }

    this.voiceState = 'decoding';
    // 正在异步解码时不提前按短兜底砍掉字幕；使用 15s 解码看门狗防网络永久挂死
    const decodeWatchdogMs = 15000;
    this.currentSubtitleUntil = Date.now() + decodeWatchdogMs;
    this.scheduleVoiceFinish(token, decodeWatchdogMs);

    void this.loadBuffer(voiceKey).then((buf) => {
      if (this.disposed || token !== this.voicePlayToken) return;
      if (!buf) {
        this.voiceState = 'playing';
        this.currentSubtitleUntil = Date.now() + fallbackMs;
        this.scheduleVoiceFinish(token, fallbackMs);
        return;
      }
      if (!this.ctx || !this.voiceBus || this.inactive || this.ctx.state !== 'running') {
        this.voiceState = this.inactive ? 'paused_bg' : 'waiting_resume';
        this.pendingVoicePlayback = { lineId, tier, token, offsetSec };
        if (typeof window !== 'undefined') {
          window.clearTimeout(this.subtitleClearTimer);
        }
        return;
      }

      this.stopActiveVoice();
      const now = this.ctx.currentTime;
      const totalDur = Math.max(0.8, buf.duration);
      const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, totalDur - 0.03)));
      const remainDur = Math.max(0.03, totalDur - safeOffset);
      const remainMs = Math.round(remainDur * 1000 + 260);

      this.voiceState = 'playing';
      this.activeVoiceStartedAt = now;
      this.activeVoiceStartedWallMs = performance.now();
      this.activeVoiceOffsetSec = safeOffset;
      this.activeVoiceDurationSec = totalDur;
      this.clockSample = { wall: this.activeVoiceStartedWallMs, audio: now };
      this.currentSubtitleUntil = Date.now() + remainMs;
      this.scheduleVoiceFinish(token, remainMs + 80);

      // 起播期间持续压低 BGM 至 0.42；回升至 1.0 由 finishActiveVoice 在队列播空时显式执行，避免被恢复流程覆盖（P1-17）
      this.setVoiceDuck(true);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = 1.22;
      src.connect(g);
      g.connect(this.voiceBus);
      src.start(now, safeOffset);
      this.activeVoiceSource = src;
      src.onended = () => {
        if (this.activeVoiceSource === src && token === this.voicePlayToken) {
          this.activeVoiceSource = null;
          this.completedVoiceLog.push({ id: lineId, durationSec: Number(buf.duration.toFixed(2)) });
          if (this.completedVoiceLog.length > 128) this.completedVoiceLog.shift();
          this.finishActiveVoice(token);
        }
      };

      if (playBeep) {
        const isAi =
          line.speaker === 'route01' ||
          line.speaker === 'omni' ||
          line.speaker === 'volt02' ||
          line.speaker === 'omni99';
        const freqs = isAi ? [987.77, 739.99] : [587.33, 880.0];
        freqs.forEach((f, idx) => {
          const osc = this.ctx!.createOscillator();
          const bg = this.ctx!.createGain();
          osc.type = isAi ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, now + idx * 0.045);
          bg.gain.setValueAtTime(0.06, now + idx * 0.045);
          bg.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.045 + 0.055);
          osc.connect(bg);
          bg.connect(this.voiceBus!);
          osc.start(now + idx * 0.045);
          osc.stop(now + idx * 0.045 + 0.065);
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

  /** 战损与收获合成音共用音效总线，按音频时钟安排各声部的起音。 */
  private playSynthesizedCue(
    kind: 'shield' | 'light' | 'heavy' | 'mech_down' | 'estop' | 'heartbeat' | 'impact' | 'gold' | 'mul' | 'relic',
  ): void {
    if (this.disposed || this.inactive || this.settings.sfxVolume <= 0.01) return;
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
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), now + delay + dur);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(peak, now + delay + Math.min(0.01, dur * 0.12));
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(bus);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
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
      const top = triggerTone('triangle', root * 1.5, root * 1.5, 0.29, 0.22, 0.104);
      top.onended = () => {
        if (gen === this.ctxGeneration) this.activeSfxCount--;
      };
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
    } else if (kind === 'mech_down') {
      // 机械伺服掉电下行长啸 + 重甲剥离闷响
      triggerTone('sawtooth', 440, 68, 0.38, 0.36);
      triggerTone('triangle', 220, 48, 0.34, 0.42, 0.02);
      triggerTone('square', 680, 180, 0.16, 0.15, 0.05);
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
    if (!ctx || ctx.state !== 'running' || this.inactive || this.settings.sfxVolume <= 0.01) return;
    if (ctx.currentTime - this.lastHeartbeat < 1.46 - level * 0.27) return;
    this.lastHeartbeat = ctx.currentTime;
    this.playSynthesizedCue('heartbeat');
  }

  private duckHeavyDamage() {
    const gain = this.damageDuck?.gain;
    if (!this.ctx || !gain || this.inactive || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const target = 10 ** (-4 / 20);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(target, now + 0.008);
    gain.setValueAtTime(target, now + 0.13);
    gain.linearRampToValueAtTime(1, now + 0.18);
  }

  /** 首页试射只播放轻量枪声，避免触发战斗震动或奖励反馈。 */
  playPracticeShot(weapon: WeaponId, x: number): void {
    const now = performance.now();
    const shot = WEAPON_SFX_MAP[weapon];
    if (now - this.lastShotMs < shot.cooldownMs) return;
    this.lastShotMs = now;
    this.playBufferSfx(shot.key, { gain: shot.gain * 0.48, pan: x / 4.2 });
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
        if (ev.crit) {
          if (nowMs - this.lastCritMs > 55) {
            this.lastCritMs = nowMs;
            this.playBufferSfx('sfx_hit_crit', { priority: true, gain: 0.76, pan, rate: 0.97 + Math.random() * 0.08 });
          }
        } else if (ev.shielded) {
          if (nowMs - this.lastShieldMs > 75) {
            this.lastShieldMs = nowMs;
            this.playBufferSfx('sfx_hit_shield', { gain: 0.72, pan, rate: 0.96 + Math.random() * 0.1 });
          }
        } else if (nowMs - this.lastHitMs > 58) {
          this.lastHitMs = nowMs;
          this.playBufferSfx('sfx_hit_ceramic', { gain: 0.64, pan, rate: 0.92 + Math.random() * 0.18 });
        }
        if ((ev.crit || ev.visualKind === 'mech_shell' || ev.visualKind === 'mech_flak' ||
          ev.visualKind === 'breach_shotgun' || ev.visualKind === 'sonic_cannon') && nowMs - this.lastHeavyHitMs > 95) {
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
          gain: heavy ? 0.98 : 0.74,
          pan: ev.x / 4.2,
          rate: heavy ? 0.85 : 1.05 + Math.random() * 0.12,
        });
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
        this.playBufferSfx('sfx_boss_phase', { gain: 0.96, rate: ev.phase === 3 ? 1.1 : 1.0 });
        this.setIntensity('boss2');
        this.vibrate([24, 18, 36]);
      } else if (ev.type === 'rail_charge') {
        this.playRailCharge();
      } else if (ev.type === 'rail_fire') {
        this.playRailFire();
        this.vibrate([26, 14, 34]);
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
    window.clearTimeout(this.subtitleClearTimer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pageshow', this.onForeground);
      window.removeEventListener('focus', this.onForeground);
      window.removeEventListener('blur', this.onBackground);
      window.removeEventListener('pagehide', this.onBackground);
      window.removeEventListener('pointerdown', this.onUserGesture, true);
      window.removeEventListener('touchend', this.onUserGesture, true);
      window.removeEventListener('keydown', this.onUserGesture, true);
    }
    if (this.ctx) {
      this.releaseContext(this.ctx);
    }
  }
}
