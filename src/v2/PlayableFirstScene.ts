import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { snapshotRunConfig } from '../engine/run/runConfig';
import { VOICE_MAP, lobbyVoicePool, type InterfaceVoiceId } from '../content/voices';
import { VoiceDirector } from '../audio/voiceDirector';
import { AudioEngine, type ActiveSubtitle } from '../audio/AudioEngine';
import {
  ACT_MAP,
  FORMAL_WEAPON_MAP,
  STAGE_MAP,
  WEAPON_MODULES,
  createDefaultRunConfig,
  type ActId,
  type ExtendedRelicId,
  type OmniTargetedPatchId,
  type RunConfig,
  type StageId,
} from '../content/campaign';
import type { SimEvent } from '../engine/types';
import { TRAINING_DRILL_MAP, type TrainingDrillId } from '../content/tacticalArchive';
import { criticalLevel } from '../engine/combatFeedback';
import type { WeaponId } from '../content/types';
import {
  createEmptyRenderPoolStats,
  type RenderPoolStats,
} from '../engine/battleTelemetry';
import {
  buildDebugReproPayload,
  type DebugDamageCaseId,
  type DebugPhasePresetId,
  type DebugSpawnId,
  type DebugTimeScale,
} from '../debug/scenarios';
import type { M1CoreBuildId, M1SynergyId } from '../engine/m1Director';
import {
  BACKGROUND_RESUME_DT,
  computeSwipeDeltaX,
  M1CoreSimulation,
  PLAYER_Z,
  getBossTacticStateKey,
  getMechUnitCenterX,
  type M1Callout,
  type M1ProtocolId,
  type WeaponCrateChoice,
  type M1Snapshot,
  type M1StartingSquadId,
} from '../engine/m1Prototype';
import { createUniqueRunId, type OmniBehaviorProfile, type PlayerSettings } from '../storage/saveStore';
import {
  createActSkyTexture,
  createStageCorridorRig,
  corridorPressure,
  getStageFloorPalette,
  type ActBiomeCorridorRig,
} from './v2BiomeCorridors';
import { createV2ActEncountersRig, type V2ActEncountersRig } from './v2ActEncountersRig';
import { IndustrialBatch, createEnvironmentKit } from './v2EnvironmentKit';
import { createV2Materials, type V2Materials } from './v2Models';
import { loadHd2dSpritePack, type Hd2dSpritePack } from './v2Hd2d';
import {
  createAfterimagePool,
  createDynamicEngineerSquadRig,
  createDynamicGatePool,
  createTargetBrackets,
  createDynamicPropPools,
  createDynamicSpiderPool,
  createDynamicTurretPool,
  createEngineerMechRig,
  createGroundMistRig,
  createRoute01GantryBossRig,
  createScorchDecalPool,
  createScrollingCorridorRig,
  createSpecialEnemyPool,
  createHomeDioramaRig,
  type HomeDioramaRig,
  type AfterimagePool,
  type DynamicEngineerSquadRig,
  type DynamicGatePool,
  type DynamicPropPools,
  type DynamicSpiderPool,
  type DynamicTurretPool,
  type EngineerMechRig,
  type GroundMistRig,
  type Route01GantryBossRig,
  type ScorchDecalPool,
  type ScrollingCorridorRig,
  type SpecialEnemyPool,
} from './v2PlayableAssets';
import { V2PlayableFxSystem } from './v2PlayableFx';
import {
  CinematicGradeShader,
  createAdaptiveShieldMaterial,
  createBossRailTelegraphMaterial,
  createGroundMistMaterial,
  createHazardBlastRingMaterial,
  createHologramScanGridMaterial,
  createLaserWallMaterial,
  createMatteComicFloorMaterial,
  createServerRackLedMaterial,
  createVolumetricShaftMaterial,
  createWatcherCoreMaterial,
} from './v2Shaders';
import {
  createComicShockwaveTexture,
  createComicStarburstTexture,
  createGroundMistTexture,
  createIndustrialTexture,
  createScorchCraterTexture,
  createSoftGlowTexture,
  createVoronoiCrackTexture,
  createWetFloorNoiseTexture,
} from './v2Textures';
import type { V2DebugOptions, V2RenderMetrics } from './FirstSceneShowcase';

export interface ProjectedCallout {
  id: number;
  xPct: number;
  yPct: number;
  text: string;
  tone: M1Callout['tone'];
  category: NonNullable<M1Callout['category']>;
  inBossFight: boolean;
  tacticKey?: string;
}

export interface RewardChip {
  title: string;
  detail?: string;
  tone: 'gold' | 'cyan';
  durationMs: number;
}

function rewardForEvent(ev: SimEvent): RewardChip | undefined {
  if (ev.type === 'relic_granted') {
    const label = ev.level ? `${ev.name} Lv.${ev.level}` : ev.shortEffect;
    return {
      title: `遗物 · ${label}`, tone: 'gold', durationMs: 1400,
      detail: ev.converted ? '满槽转化 · 补给生效' : ev.shortEffect,
    };
  }
  if (ev.type === 'crate_broken' && ev.weaponId) {
    const weapon = ev.weaponId === 'overload_gatling' ? '过载电弧炮' : FORMAL_WEAPON_MAP[ev.weaponId].label;
    if (ev.weaponChanged === false) {
      return { title: '军火超频 · 20s', detail: `${weapon} 火力过载`, tone: 'gold', durationMs: 1400 };
    }
    return { title: `换装 · ${weapon}`, detail: '重火力上线', tone: 'gold', durationMs: 1400 };
  }
  if (ev.type === 'crate_resolved') {
    const weapon = ev.weaponId === 'overload_gatling' ? '过载电弧炮' : FORMAL_WEAPON_MAP[ev.weaponId].label;
    if (ev.choice === 'equip') {
      if (!ev.weaponChanged) {
        return {
          title: ev.overclockExtended ? '军火超频 · 20s' : '武器已保持满态',
          detail: `${weapon} 火力过载`,
          tone: 'gold',
          durationMs: 1400,
        };
      }
      return { title: `换装 · ${weapon}`, detail: '重火力上线', tone: 'gold', durationMs: 1400 };
    }
    if (ev.choice === 'extract_module') {
      if (ev.moduleOverclocked) {
        const parts = ['独立增伤 12s', '护盾 +1'];
        if (ev.overclockExtended) parts.unshift('超频 12s');
        return { title: '模块过载强化', detail: parts.join(' · '), tone: 'gold', durationMs: 1400 };
      }
      const modDesc = WEAPON_MODULES[ev.moduleId];
      const [modTitle, modEffect] = modDesc.split(' · ');
      return { title: `焊接模块 · ${modTitle}`, detail: modEffect ?? modDesc, tone: 'cyan', durationMs: 1400 };
    }
    const salvageParts = [ev.troopsAdded > 0 ? `队员 +${ev.troopsAdded}` : '满编 99', '护盾 +1'];
    if (ev.overclockExtended) salvageParts.push('超频 10s');
    return { title: '拆解强化生效', detail: salvageParts.join(' · '), tone: 'gold', durationMs: 1400 };
  }
  // 契约自带取舍说明，拒绝契约只加护盾。旧版事件没有兵力增量。
  if (ev.type !== 'gate_entered' || !ev.positive || ev.gateKind === 'bribe' || ev.delta === undefined) return;
  if (ev.overclocked) {
    const title = ev.delta > 0 ? `★ 超载金门 +${ev.delta}` : '★ 超载金门 · 满编';
    const detail = ev.overclockExtended === false ? '炮台 + 4导弹齐射' : '超频 12s · 炮台 + 4导弹';
    return { title, detail, tone: 'gold', durationMs: 1400 };
  }
  const gain = ev.delta > 0 ? `+${ev.delta} 归队` : '已达满编 99';
  if (ev.gateKind === 'mul') {
    return { title: `×${ev.label.replace(/^×/, '')} 兵力倍增`, detail: gain, tone: 'cyan', durationMs: 1150 };
  }
  return { title: gain, tone: 'cyan', durationMs: 750 };
}

export interface SquadSpeechBubble {
  id: number;
  speaker: 'engineers' | 'couriers' | 'electricians';
  speakerLabel: string;
  text: string;
  xPct: number;
  yPct: number;
  tailPct: number;
}

export const PRIMARY_RECOIL: Record<WeaponId, number> = {
  rivet_rifle: 0.38, dual_pulse: 0.24, arc_coil: 0.3, micro_missiles: 0.54,
  breach_shotgun: 0.8, sonic_cannon: 0.88, overload_gatling: 0.32,
};

/** 三段线性阻尼曲线，16ms 达峰，33ms 反向，83ms 回到原位。 */
export function cameraImpulse(age: number) {
  if (age < 0.016) return age / 0.016;
  if (age < 0.033) return 1 - 1.32 * (age - 0.016) / 0.017;
  return -0.32 * Math.max(0, (0.083 - age) / 0.05);
}

export class CombatMotion {
  primary = 0;
  mech = 0;
  age = Infinity;
  strength = 0;
  direction = 0;
  private kind = '';
  private readonly rewards: RewardChip[] = [];
  private rewardUntil = 0;
  private rewardFrozenRemaining = 0;
  private rewardPulseAt = -Infinity;
  rewardTone: 0 | 1 = 0;

  /** 押运车可能一次掉落两件遗物。逐条读完重要收获；暂停或选构筑时冻结剩余展示时长避免丢失。 */
  currentReward(now: number, frozen = false) {
    if (frozen) {
      if (this.rewardUntil > 0) {
        this.rewardFrozenRemaining = Math.max(1, this.rewardUntil - now);
        this.rewardUntil = 0;
      }
      return this.rewards[0] ?? null;
    }
    if (this.rewardFrozenRemaining > 0 && this.rewards[0]) {
      this.rewardUntil = now + this.rewardFrozenRemaining;
      this.rewardFrozenRemaining = 0;
    }
    if (this.rewardUntil && now >= this.rewardUntil) {
      this.rewards.shift();
      this.rewardUntil = 0;
    }
    const reward = this.rewards[0];
    if (reward && !this.rewardUntil) this.rewardUntil = now + reward.durationMs;
    return reward ?? null;
  }

  rewardImpulse(now: number, reduced: boolean) {
    return reduced ? 0 : THREE.MathUtils.clamp(1 - (now - this.rewardPulseAt) / 220, 0, 1);
  }

  private kick(kind: string, strength: number, direction: number) {
    if (this.age < 0.09) {
      if (this.kind === kind) {
        this.strength = Math.max(this.strength, strength);
        return;
      }
      if (strength <= this.strength) return;
    }
    this.age = 0;
    this.kind = kind;
    this.strength = strength;
    this.direction = direction;
  }

  receive(ev: SimEvent, playerX: number) {
    if (
      ev.type === 'gate_entered' ||
      ev.type === 'relic_granted' ||
      ev.type === 'crate_broken' ||
      ev.type === 'crate_resolved'
    ) {
      const reward = rewardForEvent(ev);
      if (!reward) return;
      if (!this.rewards[0]?.detail) {
        this.rewards.length = 0;
        this.rewardUntil = 0;
        this.rewardFrozenRemaining = 0;
      }
      if (reward.detail || !this.rewards.length) this.rewards.push(reward);
      if (reward.detail) {
        this.rewardPulseAt = performance.now();
        this.rewardTone = reward.tone === 'gold' ? 1 : 0;
      }
    } else if (ev.type === 'fire') {
      if (ev.visualKind === 'mech_flak' || ev.visualKind === 'mech_shell') {
        this.mech = 1;
        this.kick('mech', 0.52, 0);
      } else if (ev.visualKind !== 'dash_bolt' && ev.visualKind !== 'crescent_blade' && ev.visualKind !== 'turret_gold') {
        const power = PRIMARY_RECOIL[ev.weaponId];
        this.primary = power;
        if (power >= 0.75) this.kick('heavy', 0.36, 0);
      }
    } else if (ev.type === 'squad_damaged') {
      const power = ev.shielded ? 0.38 : ev.feedback?.kind === 'light_loss' ? 0.56 : 1;
      this.kick('hurt', power, -(ev.feedback?.direction ?? 0));
    } else if (ev.type === 'rail_fire' || ev.type === 'omni_ring_burst') {
      const omegaBoost = ev.type === 'omni_ring_burst' && ev.omega ? 0.86 : ev.type === 'omni_ring_burst' ? 0.68 : 0.7;
      this.kick('rail', omegaBoost, ev.lane ? -1 : 1);
    } else if (ev.type === 'boss_phase') {
      this.kick('blast', ev.phase === 4 ? 1.0 : 0.74, 0);
    } else if (ev.type === 'barrel_exploded' || ev.type === 'pylon_emp' || ev.type === 'boss_part_broken'
      || ev.type === 'boss_shield_broken' || ev.type === 'meta_plaque_shattered') {
      this.kick('blast', 0.78, Math.sign(playerX - ev.x));
    } else if (ev.type === 'hit_enemy' && ev.crit) {
      this.kick('crit', 0.25, Math.sign(ev.x - playerX));
    }
  }

  afterRender(dt: number) {
    this.age += dt;
    this.primary = Math.max(0, this.primary * (1 - Math.min(1, dt * 12)));
    this.mech = Math.max(0, this.mech - dt * 7.5);
  }
}

export interface PlayableCallbacks {
  initialSquadId?: M1StartingSquadId;
  initialStageId?: StageId;
  /** 调试显示关闭时跳过对象池统计和指标推送。 */
  metricsNeeded?: () => boolean;
  onMetrics?: (m: V2RenderMetrics) => void;
  onHudUpdate?: (snap: M1Snapshot) => void;
  onReward?: (chip: RewardChip | null) => void;
  onCallouts?: (items: ProjectedCallout[]) => void;
  onSubtitle?: (sub: ActiveSubtitle | null) => void;
  onSquadBubble?: (bubble: SquadSpeechBubble | null) => void;
  onRunStart?: () => void;
  onRunVictory?: (snap: M1Snapshot) => void;
  onRunDefeat?: (snap: M1Snapshot) => void;
  /** 待机态（ready）点击画布或按空格时，统一经由页面部署入口校验权限与模式，禁止绕过复用旧配置（R2-P0-02） */
  onRequestQuickDeploy?: (e?: Event | { timeStamp?: number }, source?: 'pointer' | 'keyboard') => void;
  onFirstRender?: () => void;
  onAudioUnlocked?: (unlocked: boolean) => void;
}

/**
 * OVERCONTROL M1 实时可玩核心切片（100% 纯代码 3D 渲染 + 45 秒高爽感实战循环 + 6 层 iOS 视觉触感 + 26 条母带音频）：
 * - 单指拖动实时操控 SQ-00 离线工程班滑道移动，无需任何虚拟按键；
 * - 针对 iOS 浏览器无震动的限制，内置 6 层视觉触感：微顿帧、方向性相机冲拳与倾斜滚转微震、FOV 冲击回弹、
 *   后期色散脉冲/红边暗角/过载光晕、实体受击闪白后仰颤抖、3D 湿地冲击波环与投影战况浮字。
 */
/** 区分可信的同步用户手势事件与定时/异步回调，避免自动开局绕过后台与系统中断静音保护。 */
export function isUserGestureEvent(eventOrMs?: number | { timeStamp?: number; type?: string }): boolean {
  if (typeof eventOrMs !== 'object' || eventOrMs === null) return false;
  if (typeof Event !== 'undefined' && eventOrMs instanceof Event) return true;
  return 'type' in eventOrMs && typeof (eventOrMs as { type?: unknown }).type === 'string';
}

export class PlayableFirstScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private skyTex: THREE.Texture;
  private mats: V2Materials;
  private hd2d!: Hd2dSpritePack;

  private sim: M1CoreSimulation;
  private startingSquadId: M1StartingSquadId = 'engineers';
  /** 首页 / 调度中枢预览当前所选关卡（用于 returnToHub 时彻底解除旧战斗配置绑定，R2-P0-02） */
  private lobbyStageId: StageId = '1-1';
  private activeRunConfig: RunConfig | null = null;
  private currentRunId: string = createUniqueRunId();
  private currentRunDebugTainted = false;
  private activeActId: ActId = 'act1';
  private activeLightingStageId: StageId = '1-1';
  private actBiomeRig: ActBiomeCorridorRig | null = null;
  private v2EncountersRig: V2ActEncountersRig | null = null;
  private victoryReportedForRun = false;
  private defeatReportedForRun = false;
  private audio: AudioEngine;
  private callbacks: PlayableCallbacks;

  private comicFloor: THREE.Mesh;
  private floorUniforms: {
    uDeck: { value: number };
    uTime: { value: number };
    uScrollZ: { value: number };
    uFogColor: { value: THREE.Color };
    uFogNear: { value: number };
    uFogFar: { value: number };
    uLiberationWarmth: { value: number };
    uShadowTint: { value: THREE.Color };
    uSunlitTint: { value: THREE.Color };
    uCenterLineCol: { value: THREE.Color };
    uSideRailCol: { value: THREE.Color };
  };
  private fallbackFloor: THREE.Mesh;
  private animatedUniforms: Array<{ value: number }> = [];

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private watcherPointLight!: THREE.PointLight;
  private readonly fogCoolColor = new THREE.Color('#d2c8ba');
  private readonly fogWarmColor = new THREE.Color('#d4ad76');
  private readonly keyCoolColor = new THREE.Color('#fff2dc');
  private readonly keyWarmColor = new THREE.Color('#ffd07d');
  private readonly hemiCoolColor = new THREE.Color('#9ab8d8');
  private readonly hemiWarmColor = new THREE.Color('#ffe2b0');

  private targetBrackets?: ReturnType<typeof createTargetBrackets>;
  private corridorProgress = 0;
  private readonly warningLight = new THREE.Color('#ffad70');
  private corridorRig!: ScrollingCorridorRig;
  private watcherGroup = new THREE.Group();
  private watcherRings: THREE.Mesh[] = [];
  private homeDiorama!: HomeDioramaRig;
  private readonly combatGroup = new THREE.Group();
  private squadRig!: DynamicEngineerSquadRig;
  private mechRig: EngineerMechRig | null = null;
  private bossRig: Route01GantryBossRig | null = null;
  private specialEnemies: SpecialEnemyPool | null = null;
  private afterimages: AfterimagePool | null = null;
  private turretPool: DynamicTurretPool | null = null;
  private gatePool: DynamicGatePool | null = null;
  private propPools: DynamicPropPools | null = null;
  private spiderPool: DynamicSpiderPool | null = null;
  private scorchPool: ScorchDecalPool | null = null;
  private mistRig!: GroundMistRig;
  private fx: V2PlayableFxSystem | null = null;
  private combatPoolsReady = false;
  private combatWarmupTimer = 0;
  private lastSyncedNonPlayingStatus: string | null = null;
  private homeX = 0;
  private homeTarget = 0;
  private homeVelocity = 0;
  private homeSlideBoost = 0;
  private homeEntryAt = -Infinity;
  private homeBottom = 0.72;
  private nextHomeShotMs?: number;
  private lastRadioMs = -Infinity;
  private lobbyPokeIdx = new Map<string, number>();
  private playedAllClear = false;
  private voiceDirector = new VoiceDirector();
  private readonly modeIntros = new Set<InterfaceVoiceId>();
  private muzzleBounceLight!: THREE.PointLight;
  private isMobileGpu: boolean;
  private lastScrollDist = 0;

  private extraDisposables: Array<{ dispose: () => void }> = [];

  private pointerDown = false;
  private activePointerId: number | null = null;
  private lastClientX = 0;
  private swipeAnchorX = 0;
  private swipeAnchorY = 0;
  private swipeAnchorMs = 0;
  private swipeAnchorValid = false;
  private swipeBurstFiredOnPointer = false;
  private rafId = 0;
  private activeRafCount = 0;
  private renderingPaused = false;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastViewportDpr = 0;
  private firstRenderDone = false;
  private firstRenderPerfMs = 0;
  private registeredListeners: Array<{
    target: EventTarget;
    type: string;
    listener: EventListenerOrEventListenerObject;
    options?: AddEventListenerOptions | boolean;
  }> = [];
  private lastAudioSettings: PlayerSettings = {
    bgmVolume: 0.75,
    sfxVolume: 0.75,
    voiceVolume: 0.75,
    hapticsEnabled: true,
    ecoMode: false,
  };

  // 6 层视觉触感与战中人物气泡互动动态状态
  private impactPunch = 0;
  private fovKick = 0;
  private motion = new CombatMotion();
  private readonly reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  private readonly squadPoint = new THREE.Vector3();
  private damageAnchorUntil = 0;
  private displayedReward: RewardChip | null = null;
  private muted = false;
  private bubbleSeq = 1;
  private activeBubble: {
    id: number;
    speaker: 'engineers' | 'couriers' | 'electricians';
    speakerLabel: string;
    text: string;
    untilMs: number;
  } | null = null;
  private lastBubbleAtMs = 0;

  private debugOpts: V2DebugOptions = {
    reflectorEnabled: true,
    bloomEnabled: true,
    shadowsEnabled: true,
    animPlaying: true,
    swipeSensitivity: '48',
  };
  private simTime = 0;
  private lastRafMs = -1;
  private lastCombatSettledMs = -1;
  private lastBossTacticKey = 'none';
  private lastSwitchPullProgress = 0;
  private fpsFrames = 0;
  private fpsAccumMs = 0;
  private frameMsSmooth = 16.6;
  private hudSyncAccum = 0;

  constructor(container: HTMLElement, callbacks: PlayableCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.startingSquadId = callbacks.initialSquadId ?? 'engineers';
    this.lobbyStageId = callbacks.initialStageId ?? '1-1';
    const initialStageId = callbacks.initialStageId ?? '1-1';
    this.activeActId = STAGE_MAP[initialStageId].actId;
    this.activeRunConfig = createDefaultRunConfig(initialStageId, this.startingSquadId);
    this.sim = new M1CoreSimulation(this.activeRunConfig);
    this.audio = new AudioEngine(
      { ...this.lastAudioSettings },
      (sub) => this.callbacks.onSubtitle?.(sub),
      (unlocked) => this.callbacks.onAudioUnlocked?.(unlocked),
    );
    this.audio.setActAudioScope(this.activeActId);

    const width = Math.max(1, Math.round(container.clientWidth || window.innerWidth || 390));
    const height = Math.max(1, Math.round(container.clientHeight || window.innerHeight || 844));
    this.isMobileGpu =
      typeof navigator !== 'undefined' &&
      (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && width < 900));
    const dpr = Math.min(window.devicePixelRatio || 1, this.isMobileGpu ? 1.5 : 2);

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.activeLightingStageId = initialStageId;
    this.skyTex = createActSkyTexture(this.activeActId, STAGE_MAP[initialStageId].lightingPreset, initialStageId);
    this.scene.background = this.skyTex;
    this.applyActBiomePalette(this.activeActId, initialStageId);
    this.scene.fog = new THREE.Fog(this.fogCoolColor.getHex(), 34, 78);

    const aspect = width / height;
    const isPortrait = aspect < 0.78;
    this.camera = new THREE.PerspectiveCamera(this.computeResponsiveFov(aspect), aspect, 0.2, 160);
    this.camera.layers.enable(1);
    this.camera.position.set(0, isPortrait ? 6.55 : 6.15, isPortrait ? 15.2 : 15.0);
    this.camera.lookAt(0, isPortrait ? 1.42 : 1.75, isPortrait ? -10.5 : -15.5);
    this.lastViewportW = width;
    this.lastViewportH = height;
    this.lastViewportDpr = dpr;

    this.mats = createV2Materials();
    this.setupLights();

    const floorNoiseTex = createWetFloorNoiseTexture();
    this.extraDisposables.push(floorNoiseTex);
    // 《打啪叽》纯哑光赛璐璐漫画工业街面（零糊脏镜面倒影 + 宽幅斜射硬阴影 + 远端渐隐融雾零梯形截断边 + DrawCalls 减半稳锁 60 FPS！）
    const tread = createIndustrialTexture('tread');
    const scale = createIndustrialTexture('scale');
    this.extraDisposables.push(tread, scale);
    const comicFloorMat = createMatteComicFloorMaterial(floorNoiseTex, tread, scale);
    this.floorUniforms = {
      uDeck: comicFloorMat.uniforms.uDeck,
      uTime: comicFloorMat.uniforms.uTime!,
      uScrollZ: comicFloorMat.uniforms.uScrollZ!,
      uFogColor: comicFloorMat.uniforms.uFogColor!,
      uFogNear: comicFloorMat.uniforms.uFogNear,
      uFogFar: comicFloorMat.uniforms.uFogFar,
      uLiberationWarmth: comicFloorMat.uniforms.uLiberationWarmth!,
      uShadowTint: comicFloorMat.uniforms.uShadowTint!,
      uSunlitTint: comicFloorMat.uniforms.uSunlitTint!,
      uCenterLineCol: comicFloorMat.uniforms.uCenterLineCol!,
      uSideRailCol: comicFloorMat.uniforms.uSideRailCol!,
    };
    this.applyStageFloorPalette(initialStageId);
    this.animatedUniforms.push(comicFloorMat.uniforms.uTime!);
    const floorGeo = new THREE.PlaneGeometry(8.8, 210);
    this.comicFloor = new THREE.Mesh(floorGeo, comicFloorMat);
    this.comicFloor.renderOrder = -5;
    this.comicFloor.rotation.x = -Math.PI / 2;
    this.comicFloor.position.set(0, 0, -82);
    this.scene.add(this.comicFloor);
    this.extraDisposables.push(floorGeo, comicFloorMat);

    this.fallbackFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(8.8, 140),
      new THREE.MeshBasicMaterial({ color: '#1a2538' }),
    );
    this.fallbackFloor.rotation.x = -Math.PI / 2;
    this.fallbackFloor.position.set(0, -0.01, -54);
    this.fallbackFloor.visible = false;
    this.scene.add(this.fallbackFloor);
    this.extraDisposables.push(this.fallbackFloor.geometry, this.fallbackFloor.material as THREE.Material);

    this.buildLobbyWorld();

    // iOS 移动端关闭昂贵的离屏 4x MSAA（规避 Metal Tile 内存冲刷悬崖，将 iPhone 17 稳锁 60 FPS！）
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: this.isMobileGpu ? 0 : 4,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.24, 0.34, 1.04);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.gradePass.uniforms.uResolution!.value.set(width * dpr, height * dpr);
    this.composer.addPass(this.gradePass);

    this.bindEvents();
    const initialSnap = this.sim.getSnapshot();
    this.lastSyncedNonPlayingStatus = initialSnap.status;
    this.callbacks.onHudUpdate?.(initialSnap);
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__OVERCONTROL_DEV__ = this;
    }
    this.animate = this.animate.bind(this);
    this.animate();
    // 首屏画完后再于空闲延迟预热重型战斗 3D 对象池，大幅缩短刷新首屏耗时，同时开打瞬间 0 卡顿
    this.combatWarmupTimer = window.setTimeout(() => {
      if (!this.disposed) this.ensureCombatPoolsReady();
    }, 180);
  }

  getDiagnostics() {
    const snap = this.sim.getSnapshot();
    const audioDbg = this.audio.getDebugState();
    return {
      status: snap.status,
      stageId: snap.stageId,
      actId: snap.actId,
      encounterId: snap.boss?.encounterId ?? null,
      elapsed: Number(snap.elapsed.toFixed(2)),
      scrollDistance: Number(snap.scrollDistance.toFixed(1)),
      playerX: Number(snap.playerX.toFixed(3)),
      troopCount: snap.troopCount,
      startingSquadId: snap.startingSquadId,
      coreBuild: snap.coreBuild,
      duoSynergyId: snap.duoSynergy?.id ?? null,
      bossPhase: snap.boss?.phase ?? null,
      bossHp: snap.boss?.hp ?? 0,
      hd2dLoadedTextures: this.hd2d?.getLoadedTextureCount() ?? 0,
      firstRenderDone: this.firstRenderDone,
      firstRenderPerfMs: this.firstRenderPerfMs,
      runId: this.currentRunId,
      debugTainted: this.currentRunDebugTainted || snap.debugTainted,
      playedVoiceLog: this.audio.getPlayedVoiceLog(),
      completedVoiceLog: this.audio.getCompletedVoiceLog(),
      audio: audioDbg,
      activeListeners: this.registeredListeners.length,
      activeRafCount: this.activeRafCount,
      memory: { ...this.renderer.info.memory },
      render: { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles },
      entities: {
        enemies: snap.enemies.length,
        gates: snap.gates.length,
        props: snap.props.length,
        projectiles: snap.projectiles.length,
        turrets: snap.turrets.length,
        afterimages: snap.afterimages.length,
        callouts: snap.callouts.length,
      },
    };
  }

  private applyActBiomePalette(actId: ActId, stageId?: StageId): void {
    const b = ACT_MAP[actId].biome;
    const preset = stageId ? STAGE_MAP[stageId].lightingPreset : null;
    this.fogCoolColor.set(preset?.fogCool ?? b.fogCool);
    this.fogWarmColor.set(b.fogWarm);
    this.keyCoolColor.set(preset?.keyCool ?? b.keyCool);
    this.keyWarmColor.set(b.keyWarm);
    this.hemiCoolColor.set(preset?.hemiCool ?? b.hemiCool);
    this.hemiWarmColor.set(b.hemiWarm);
    if (this.watcherPointLight && preset) {
      this.watcherPointLight.color.set(stageId === '1-2' ? '#ff8b2b' : stageId === '1-1' ? '#ff4458' : '#ff1832');
    }
  }

  private applyStageFloorPalette(stageId: StageId): void {
    const pal = getStageFloorPalette(stageId);
    this.floorUniforms.uDeck.value = Number(stageId.replace('-', ''));
    this.floorUniforms.uShadowTint.value.set(pal.shadowTint);
    this.floorUniforms.uSunlitTint.value.set(pal.sunlitTint);
    this.floorUniforms.uCenterLineCol.value.set(pal.centerLineCol);
    this.floorUniforms.uSideRailCol.value.set(pal.sideRailCol);
  }

  /**
   * 挂载当前具体关卡专属 3D 走廊建筑（全 9 关各自独立：1-3 保留旗舰服务器机房 + 监视巨眼，其余 8 关按关卡实时切换并完整释放旧几何/贴图）。
   */
  private mountStageCorridor(stageId: StageId): void {
    if (stageId === '1-3') {
      if (this.actBiomeRig) {
        this.scene.remove(this.actBiomeRig.group);
        this.actBiomeRig.dispose();
        this.actBiomeRig = null;
      }
      this.corridorRig.group.visible = true;
      this.watcherGroup.visible = true;
      return;
    }
    if (this.actBiomeRig?.stageId === stageId) {
      this.corridorRig.group.visible = false;
      this.watcherGroup.visible = false;
      return;
    }
    if (this.actBiomeRig) {
      this.scene.remove(this.actBiomeRig.group);
      this.actBiomeRig.dispose();
      this.actBiomeRig = null;
    }
    this.corridorRig.group.visible = false;
    this.watcherGroup.visible = false;
    this.actBiomeRig = createStageCorridorRig(stageId);
    this.scene.add(this.actBiomeRig.group);
  }

  /**
   * 方案 A & M4 按具体关卡热切 3D 建筑群、跑道配色、光影与天空氛围（全 9 关一一对应）：
   * 同幕切关即时替换走廊建筑、雾色、主光、半球光、跑道着色与天空贴图并释放旧资源，零泄漏。
   */
  applyStageLighting(stageId: StageId, updateLobby = true): void {
    if (updateLobby && stageId !== this.lobbyStageId) this.endHomeDrive();
    if (updateLobby) this.lobbyStageId = stageId;
    const stage = STAGE_MAP[stageId];
    if (stage.actId !== this.activeActId) {
      this.switchActBiome(stage.actId, stageId, updateLobby);
      return;
    }
    if (this.activeLightingStageId === stageId && (stageId === '1-3' ? !this.actBiomeRig : this.actBiomeRig?.stageId === stageId)) {
      return;
    }
    this.activeLightingStageId = stageId;
    this.applyActBiomePalette(stage.actId, stageId);
    this.applyStageFloorPalette(stageId);
    this.mountStageCorridor(stageId);
    this.skyTex.dispose();
    this.skyTex = createActSkyTexture(stage.actId, stage.lightingPreset, stageId);
    this.scene.background = this.skyTex;
  }

  /**
   * Tier 2 按幕生态、精灵包与音频域热切换（严格满足 G8 切幕零泄漏）：
   * - 释放上一幕 3D 滚动生态、天空贴图、HD-2D 专属纹理与 AudioEngine 解码缓存；
   * - 绝不重复绑定任何全局事件或 RAF 循环。
   */
  switchActBiome(actId: ActId, stageId?: StageId, updateLobby = false): void {
    const targetStageId = stageId ?? ACT_MAP[actId].stages[0]!;
    if (this.activeActId === actId) {
      if (this.sim.getSnapshot().status === 'ready') this.hd2d.ensurePatrolLoaded();
      if (stageId && (this.activeLightingStageId !== stageId || (stageId !== '1-3' && this.actBiomeRig?.stageId !== stageId))) {
        this.applyStageLighting(stageId, updateLobby);
      }
      return;
    }
    this.activeActId = actId;
    this.activeLightingStageId = targetStageId;

    this.homeDiorama.clearActMaps();
    this.bossRig?.sync(null, this.simTime, 0);
    this.v2EncountersRig?.syncEncounter(null, this.simTime);
    this.spiderPool?.sync([], this.simTime);
    this.hd2d.setActiveAct(actId);
    if (this.sim.getSnapshot().status === 'ready') this.hd2d.ensurePatrolLoaded();
    this.specialEnemies?.sync([], this.simTime);
    this.audio.setActAudioScope(actId);
    this.applyActBiomePalette(actId, targetStageId);
    this.applyStageFloorPalette(targetStageId);

    this.skyTex.dispose();
    this.skyTex = createActSkyTexture(actId, STAGE_MAP[targetStageId].lightingPreset, targetStageId);
    this.scene.background = this.skyTex;

    this.mountStageCorridor(targetStageId);
  }

  getCurrentRunId(): string {
    return this.currentRunId;
  }

  isCurrentRunDebugTainted(): boolean {
    return this.currentRunDebugTainted || this.sim.getSnapshot().debugTainted;
  }

  /** Tier 3 正式关卡/模式加载入口（支持 1-1..3-3、Overcontrol Run、Daily Breach、Patch Lv.0-5） */
  loadStage(
    config: RunConfig,
    autoStart = true,
    eventOrMs?: number | { timeStamp?: number },
    options?: { debugTainted?: boolean; preserveCriticalVoice?: boolean; runId?: string; asyncDeploy?: boolean },
  ): void {
    this.endHomeDrive();
    config = snapshotRunConfig(config);
    const stageDef = STAGE_MAP[config.stageId];
    const optTainted = options && Object.hasOwn(options, 'debugTainted') ? Boolean(options.debugTainted) : false;
    const rawOptRunId = options && Object.hasOwn(options, 'runId') ? options.runId : undefined;
    const optRunId = typeof rawOptRunId === 'string' ? rawOptRunId : undefined;
    const resolvedTainted = Boolean(optTainted || config.debugTainted);
    const resolvedRunId = optRunId ?? config.runId ?? createUniqueRunId();
    const effectiveConfig: RunConfig = Object.assign(Object.create(null), config, {
      runId: resolvedRunId,
      debugTainted: resolvedTainted,
    });
    this.currentRunDebugTainted = resolvedTainted;
    this.currentRunId = resolvedRunId;
    this.activeRunConfig = effectiveConfig;
    this.startingSquadId = effectiveConfig.squadId;
    this.switchActBiome(stageDef.actId, stageDef.id);
    this.hd2d?.ensureSquadTexture(effectiveConfig.squadId);
    if (autoStart) {
      this.hd2d?.ensureCombatBaseLoaded();
      this.hd2d?.ensureEncounterLoaded(stageDef.encounterId);
    }

    const fromGesture = !options?.asyncDeploy && isUserGestureEvent(eventOrMs);
    this.ensureCombatPoolsReady?.();
    this.audio.unlock(fromGesture);
    this.audio.resetVoices({ preserveCriticalStory: options?.preserveCriticalVoice ?? true });
    this.motion = new CombatMotion();
    this.fx?.reset();
    this.pointerDown = false;
    this.activePointerId = null;
    this.activeBubble = null;
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    this.lastScrollDist = 0;

    this.sim.reset('ready', effectiveConfig);
    if (autoStart) {
      this.startGame(eventOrMs, { fromGesture });
    } else {
      this.hd2d?.ensurePatrolLoaded();
      this.audio.setIntensity('map');
      const readySnap = this.sim.getSnapshot();
      this.lastSyncedNonPlayingStatus = readySnap.status;
      this.callbacks.onHudUpdate?.(readySnap);
    }
  }

  /**
   * 返回首页或调度中枢（R2-P0-02 / R2-P1-06）：
   * - 彻底解除旧战斗 activeRunConfig 与 Debug 污染态绑定，防止在大厅切队后按空格复用旧每日/连闯配置；
   * - 关键剧情结语默认交由 AudioEngine 保播至自然 onended。
   */
  returnToHub(options?: { preserveCriticalVoice?: boolean }): void {
    this.endHomeDrive();
    this.pointerDown = false;
    this.activePointerId = null;
    this.activeBubble = null;
    this.activeRunConfig = null;
    this.currentRunDebugTainted = false;
    this.currentRunId = '';
    this.audio.resetVoices({ preserveCriticalStory: options?.preserveCriticalVoice ?? true });
    this.audio.setIntensity('map');
    this.motion = new CombatMotion();
    this.fx?.reset();
    const lobbyStage = this.lobbyStageId ?? '1-1';
    this.sim.reset('ready', createDefaultRunConfig(lobbyStage, this.startingSquadId));
    // 返回大厅/首页时完整恢复存档关卡对应的三幕场景、光照与音频域（防止从跨幕演练返回后残留错幕画面，P2-05）
    this.applyStageLighting?.(lobbyStage, true);
    this.audio.setActAudioScope?.(STAGE_MAP[lobbyStage].actId);
    this.hd2d?.ensurePatrolLoaded();
    const readySnap = this.sim.getSnapshot();
    this.lastSyncedNonPlayingStatus = readySnap.status;
    this.callbacks.onHudUpdate?.(readySnap);
  }

  /** 用户主动跳过当前语音（显式区分于正常导航保播，R2-P1-06） */
  skipActiveVoice(): void {
    this.audio.skipActiveVoice();
  }

  /** 将首页试驾区下沿换算为画布高度占比，给滑板和按钮间留出 8px（收紧底部按钮后允许人物更自然下沉到视野中下段）。 */
  setHomeStageBottom(bottom: number) {
    const { top, height } = this.renderer.domElement.getBoundingClientRect();
    if (height > 0) this.homeBottom = Math.min(0.76, (bottom - top - 8) / height);
  }

  /** dx 是本次指针采样与上一次的差。首次越过阈值时包含按下后的整段位移。 */
  driveHomeSquad(dx: number) {
    if (this.sim.getSnapshot().status !== 'ready') return;
    const delta = computeSwipeDeltaX(dx, this.container.clientWidth, this.debugOpts.swipeSensitivity ?? '48');
    this.homeTarget = THREE.MathUtils.clamp(this.homeTarget + delta, -1.65, 1.65);
    if (this.nextHomeShotMs === undefined) {
      this.audio.unlock();
      const now = performance.now();
      this.nextHomeShotMs = now;
      this.advanceHomeFire(now);
    }
  }

  endHomeDrive() {
    this.nextHomeShotMs = undefined;
  }

  /** 按实际位移识别快速起滑和反向切道，持续拖动只在越过阈值时触发一次冲量。 */
  private advanceHomeSlide(dt: number, reduced: boolean): number {
    const previousX = this.homeX;
    this.homeX = THREE.MathUtils.damp(previousX, this.homeTarget, 12, dt);
    const velocity = dt > 0 ? (this.homeX - previousX) / dt : 0;
    const fastStart = Math.abs(velocity) > 4 && Math.abs(this.homeVelocity) <= 4;
    const reversed = velocity * this.homeVelocity < -1;
    this.homeVelocity = velocity;
    this.homeSlideBoost = reduced ? 0 : fastStart || reversed ? 1 : Math.max(0, this.homeSlideBoost - dt * 5);
    if (reduced) return 0;
    const tilt = (this.homeX - this.homeTarget) * 0.29 - Math.sign(velocity) * this.homeSlideBoost * 0.12;
    return THREE.MathUtils.clamp(tilt, -0.38, 0.38);
  }

  private advanceHomeFire(now: number) {
    const due = this.nextHomeShotMs;
    if (due === undefined || now < due) return;
    const squad = this.startingSquadId;
    const interval = squad === 'couriers' ? 145 : squad === 'electricians' ? 150 : 165;
    // 保留正常 RAF 的小幅取整误差，长帧恢复后从当前时刻重新计时。
    this.nextHomeShotMs = (now - due > 32 ? now : due) + interval;
    this.homeDiorama.fire(now / 1000, squad, this.homeX, PLAYER_Z + this.squadRig.group.position.z);
    this.audio.playPracticeShot(squad === 'couriers' ? 'dual_pulse' : squad === 'electricians' ? 'arc_coil' : 'rivet_rifle', this.homeX);
    this.motion.primary = squad === 'engineers' ? 0.42 : 0.24;
  }

  unlockAudioOnly() {
    this.audio.unlock();
  }

  overrideHomeNotice() {
    this.audio.unlock();
    this.audio.playPaperRip();
  }

  playInterfaceVoice(id: InterfaceVoiceId) {
    if (this.modeIntros.has(id) || this.audio.isProtectedStoryActive()) return;
    if (this.sim.getSnapshot().status === 'playing') return;
    if (this.audio.playInterfaceVoice(id) && id !== 'workshop_upgrade_eng') this.modeIntros.add(id);
  }

  pokeHomeLobby(act = STAGE_MAP[this.lobbyStageId].actId, allClear = false, switchedTo?: M1StartingSquadId) {
    // 异步切队回调（switchedTo 非空）来自存档写入后的 React Effect，不得充当可信手势解除后台/中断静音保护
    this.audio.unlock(!switchedTo);
    if (switchedTo && this.audio.isSuspendedOrInterrupted()) return null;
    const now = performance.now();
    if (this.sim.getSnapshot().status !== 'ready' || this.audio.isProtectedStoryActive() ||
        (!switchedTo && now - this.lastRadioMs < 400)) return null;
    const squad = switchedTo ?? this.startingSquadId;
    const key = squad + act;
    const pool = lobbyVoicePool(squad, act);
    const cursor = this.lobbyPokeIdx.get(key) ?? 0;
    const celebrate = allClear && !switchedTo && !this.playedAllClear;
    const voiceId = celebrate ? 'lobby_all_clear_eng' : pool[cursor]!;
    if (!this.audio.playLobbyVoice(voiceId)) return null;
    if (celebrate) this.playedAllClear = true;
    else this.lobbyPokeIdx.set(key, (cursor + 1) % pool.length);
    this.lastRadioMs = now;
    this.homeDiorama.reactToRadio(now / 1000, squad);
    const line = VOICE_MAP[voiceId]!;
    return { speaker: celebrate ? 'engineers' as const : squad, label: line.speakerName, text: line.text, voiceId };
  }

  isAudioUnlocked(): boolean {
    return this.audio.isUnlocked();
  }

  acceptFakePlaqueOffer(): string {
    this.audio.playUiClick(false);
    const reply = this.sim.acceptFakePlaqueOffer();
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    return reply;
  }

  /** 显式驱动 3-3 实体红色总电闸下拉进度；统一经由逻辑时钟队列排序，保证低帧率与高刷完全一致（H-01 / P1-01）。 */
  setMasterSwitchPull(
    progress: number,
    commit = false,
    eventOrMs?: number | { timeStamp?: number },
  ): void {
    if (this.sim.getSnapshot().status !== 'playing') return;
    const scaledIntra = this.sim.getScaledIntraFrameSec(this.getIntraFrameSec(this.resolveEventTimeMs(eventOrMs)));
    this.sim.scheduleMasterSwitchPull(progress, commit, this.sim.getExactInputClockSec() + scaledIntra);
  }

  /** 按逻辑时钟排入键盘/聚焦拉杆的增量步进拉闸，杜绝单帧多次按键基于旧 React props 丢失步进（P1-R2-01）。 */
  stepMasterSwitchPull(
    stepDelta: number,
    eventOrMs?: number | { timeStamp?: number },
  ): void {
    if (this.sim.getSnapshot().status !== 'playing') return;
    const scaledIntra = this.sim.getScaledIntraFrameSec(this.getIntraFrameSec(this.resolveEventTimeMs(eventOrMs)));
    this.sim.scheduleMasterSwitchStep(stepDelta, this.sim.getExactInputClockSec() + scaledIntra);
  }

  /**
   * 松开或取消未拉满的实体总电闸（P1-02 / P1-R3-01）：
   * - 无事件参数（失焦、切后台、Escape 撤销）或非 playing 态时同步立即清空拉闸队列并复位，避免未消费键盘步进在下一帧残留推进；
   * - 常规松手带时间戳时按逻辑时钟撤销后续拉闸并触发机械弹簧回弹。
   */
  releaseMasterSwitchPull(eventOrMs?: number | { timeStamp?: number }): void {
    const snap = this.sim.getSnapshot();
    if (eventOrMs === undefined || snap.status !== 'playing') {
      this.sim.releaseMasterSwitchPull();
      this.lastSwitchPullProgress = 0;
      if (snap.boss?.masterSwitch?.active) {
        this.hudSyncAccum = 0;
        this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
      }
      return;
    }
    const scaledIntra = this.sim.getScaledIntraFrameSec(this.getIntraFrameSec(this.resolveEventTimeMs(eventOrMs)));
    this.sim.scheduleMasterSwitchRelease(this.sim.getExactInputClockSec() + scaledIntra);
  }

  /** 主动越权爆发触发入口（上滑手势、键盘 W/↑/空格或点击 HUD 就绪条共用，按逻辑时钟排入确定性队列）。 */
  triggerOvercontrolBurst(eventOrMs?: number | { timeStamp?: number }): void {
    const snap = this.sim.getSnapshot();
    if (snap.status !== 'playing' || !snap.overcontrolReady) return;
    if (snap.boss?.masterSwitch?.active || snap.boss?.metaPlaque?.active) return;
    const scaledIntra = this.sim.getScaledIntraFrameSec(this.getIntraFrameSec(this.resolveEventTimeMs(eventOrMs)));
    this.sim.scheduleOvercontrolBurst(this.sim.getExactInputClockSec() + scaledIntra);
  }

  getBehaviorProfile(): OmniBehaviorProfile {
    return this.sim.getBehaviorProfile();
  }

  devSetTargetX(x: number): void {
    this.sim.setTargetX(x);
  }

  devStepSeconds(seconds: number): void {
    this.ensureCombatPoolsReady?.();
    const steps = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < steps; i += 1) {
      const res = this.sim.step(1 / 60);
      this.consumeCombatEvents(res.events, res.snapshot);
      if (res.snapshot.status === 'victory' && !this.victoryReportedForRun) {
        this.victoryReportedForRun = true;
        this.callbacks.onRunVictory?.(res.snapshot);
      }
      if (res.snapshot.status !== 'playing') break;
    }
    const nextSnap = this.sim.getSnapshot();
    this.lastSyncedNonPlayingStatus = nextSnap.status === 'playing' ? null : nextSnap.status;
    this.callbacks.onHudUpdate?.(nextSnap);
  }

  devGetSim(): M1CoreSimulation {
    return this.sim;
  }

  devCreateAudioCaptureStream(): MediaStream | null {
    return this.audio.createMediaRecorderAudioStream();
  }

  devGetCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private setupLights(): void {
    this.hemiLight = new THREE.HemisphereLight('#a8c2d8', '#070b12', 0.48);
    this.scene.add(this.hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff2dc', 2.45);
    keyLight.position.set(-9, 25, 13);
    keyLight.castShadow = true;
    const shadowRes = this.isMobileGpu ? 512 : 1024;
    keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.camera.left = -8.5;
    keyLight.shadow.camera.right = 8.5;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0006;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const watcherPointLight = new THREE.PointLight('#ff1832', 22, 34, 1.5);
    watcherPointLight.position.set(0, 9.2, -38);
    this.watcherPointLight = watcherPointLight;

    const squadRimLight = new THREE.PointLight('#ffe0b8', 2.6, 12, 1.7);
    squadRimLight.position.set(-2.5, 3.8, 5.4);

    this.muzzleBounceLight = new THREE.PointLight('#38e2ff', 3.2, 9.5, 1.8);
    this.muzzleBounceLight.position.set(0, 1.7, 2.2);

    this.scene.add(watcherPointLight, squadRimLight, this.muzzleBounceLight);
  }

  /**
   * 阶段一轻量大厅构建：仅创建 3D 走廊、远端监视巨球、待命小队与地面雾气，
   * 让首页首帧在 <150ms 内秒出画面；全部重型战斗对象池推迟至首帧后或开打前懒建。
   */
  private buildLobbyWorld(): void {
    const serverLedMat = createServerRackLedMaterial();
    const scanGridMat = createHologramScanGridMaterial();
    const shaftMat = createVolumetricShaftMaterial();
    const watcherMat = createWatcherCoreMaterial();
    const mistTex = createGroundMistTexture();
    const mistMat = createGroundMistMaterial(mistTex);

    this.animatedUniforms.push(
      serverLedMat.uniforms.uTime,
      scanGridMat.uniforms.uTime,
      shaftMat.uniforms.uTime,
      watcherMat.uniforms.uTime,
      mistMat.uniforms.uTime,
    );
    this.extraDisposables.push(serverLedMat, scanGridMat, shaftMat, watcherMat, mistTex, mistMat);

    // 1) 无缝循环工业枢纽走廊
    this.corridorRig = createScrollingCorridorRig(this.mats, serverLedMat, scanGridMat, shaftMat);
    this.scene.add(this.corridorRig.group);
    this.extraDisposables.push(this.corridorRig);

    // 2) 远端血曜石猩红 AI 监视巨球（ROUTE-01）
    this.watcherGroup.position.set(0, 8.75, -46);
    const sphereGeo = new THREE.SphereGeometry(3.45, 42, 30);
    this.watcherGroup.add(new THREE.Mesh(sphereGeo, watcherMat));
    this.extraDisposables.push(sphereGeo);

    // 巨眼支架与吊装桁架整体合批，只有万向环单独转动。
    const mountKit = createEnvironmentKit();
    this.extraDisposables.push(mountKit);
    const mount = new IndustrialBatch(mountKit);
    for (const y of [4.32, 5.62]) mount.box('#788ba1', [0, y, -0.2], [13.6, 0.43, 0.9]);
    for (let i = -5; i <= 5; i++)
      mount.box('#34465d', [i * 1.24, 4.97, -0.2], [0.26, 1.72, 0.56], [0, 0, i % 2 ? 0.72 : -0.72]);
    for (const r of [3.65, 4.01])
      mount.part(r < 4 ? '#788ba1' : '#202e42', new THREE.TorusGeometry(r, 0.21, 8, 36), [0, 0, 0]);
    for (const side of [-1, 1]) {
      mount.box('#34465d', [side * 4.35, 2.55, -0.15], [5.2, 0.56, 0.54], [0, 0, side * 0.44]);
      mount.box('#788ba1', [side * 4.45, -1.75, -0.15], [5.2, 0.56, 0.54], [0, 0, -side * 0.36]);
      mount.cylinder('#a5bdce', [side * 4.07, 0.1, 0], [1.34, 1.3, 1.34], [Math.PI / 2, 0, 0]);
      mount.cylinder('#d83442', [side * 4.07, 0.1, 0.72], [0.63, 0.15, 0.63], [Math.PI / 2, 0, 0]);
      mount.cylinder('#475970', [side * 1.48, 3.35, -0.2], [0.67, 2.4, 0.67]);
    }
    this.watcherGroup.add(mount.finish(0.06));

    const gimbalGeo = new THREE.TorusGeometry(4.25, 0.08, 10, 56);
    const gimbal = new THREE.Mesh(gimbalGeo, this.mats.obsidian);
    gimbal.rotation.set(1.08, 0.26, 0);
    gimbal.layers.set(1);
    this.watcherGroup.add(gimbal);
    this.watcherRings.push(gimbal);
    this.extraDisposables.push(gimbalGeo);

    const ringGeo = new THREE.TorusGeometry(4.85, 0.025, 8, 56);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 0.14, 0.2),
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.set(-0.82, 0.58, 0);
    ring.layers.set(1);
    this.watcherGroup.add(ring);
    this.watcherRings.push(ring);
    this.extraDisposables.push(ringGeo, ringMat);

    const redGlowTex = createSoftGlowTexture('rgba(220, 24, 42, 0.5)', 'rgba(150, 10, 22, 0.14)');
    const haloMat = new THREE.SpriteMaterial({
      map: redGlowTex,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(13.0, 13.0, 1);
    haloSprite.position.z = -0.8;
    haloSprite.layers.set(1);
    this.watcherGroup.add(haloSprite);
    this.extraDisposables.push(redGlowTex, haloMat);
    this.scene.add(this.watcherGroup);

    // 3) 首屏共享主角、巡逻合图与地面雾气。
    this.hd2d = loadHd2dSpritePack(this.renderer.capabilities.getMaxAnisotropy(), this.activeActId);
    this.hd2d.ensurePatrolLoaded();
    this.squadRig = createDynamicEngineerSquadRig(this.mats, this.hd2d);
    this.mistRig = createGroundMistRig(mistMat);

    this.mountStageCorridor(this.activeLightingStageId);

    this.homeDiorama = createHomeDioramaRig(this.mats, this.hd2d, this.squadRig.getMuzzlePosition);
    this.combatGroup.visible = false;
    this.scene.add(this.squadRig.group, this.mistRig.group, this.homeDiorama.group, this.combatGroup);
  }

  /**
   * 阶段二按需/空闲构建战斗对象池（Boss、精英、特种怪、炮台、大门、路障与粒子系统）：
   * 严格幂等，确保开打瞬间零卡顿且不阻塞首屏渲染。
   */
  private ensureCombatPoolsReady(): void {
    if (this.combatPoolsReady || this.disposed) return;
    this.combatPoolsReady = true;
    if (this.combatWarmupTimer) {
      window.clearTimeout(this.combatWarmupTimer);
      this.combatWarmupTimer = 0;
    }

    const blastRingMat = createHazardBlastRingMaterial();
    const laserWallMat = createLaserWallMaterial();
    const shieldMat = createAdaptiveShieldMaterial();
    const railTelegraphMat = createBossRailTelegraphMaterial();
    const comicStarTex = createComicStarburstTexture();
    const comicShockwaveTex = createComicShockwaveTexture();
    const crackTex = createVoronoiCrackTexture();
    const scorchTex = createScorchCraterTexture();

    this.animatedUniforms.push(
      blastRingMat.uniforms.uTime,
      laserWallMat.uniforms.uTime,
      shieldMat.uniforms.uTime,
      railTelegraphMat.uniforms.uTime,
    );
    this.extraDisposables.push(
      blastRingMat,
      laserWallMat,
      shieldMat,
      railTelegraphMat,
      comicStarTex,
      comicShockwaveTex,
      crackTex,
      scorchTex,
    );

    this.mechRig = createEngineerMechRig(this.mats, this.hd2d);
    this.bossRig = createRoute01GantryBossRig(this.mats, shieldMat, railTelegraphMat, this.hd2d);
    this.v2EncountersRig = createV2ActEncountersRig(this.mats, shieldMat, this.hd2d);
    this.specialEnemies = createSpecialEnemyPool(this.mats, this.hd2d);
    this.afterimages = createAfterimagePool(this.hd2d);
    this.turretPool = createDynamicTurretPool(this.mats);
    this.targetBrackets = createTargetBrackets(this.combatGroup);
    this.gatePool = createDynamicGatePool(this.mats, crackTex, 6);
    this.propPools = createDynamicPropPools(this.mats, blastRingMat, laserWallMat);
    this.spiderPool = createDynamicSpiderPool(this.mats, shieldMat, this.hd2d, 24);
    this.scorchPool = createScorchDecalPool(scorchTex, 6);
    this.fx = new V2PlayableFxSystem(this.mats, comicStarTex, this.squadRig.comicPuffTexture, comicShockwaveTex);

    this.combatGroup.add(
      this.mechRig.group,
      this.bossRig.group,
      this.v2EncountersRig.group,
      this.specialEnemies.group,
      this.afterimages.group,
      this.turretPool.group,
      this.gatePool.group,
      this.propPools.group,
      this.spiderPool.group,
      this.scorchPool.group,
      this.fx.group,
    );
  }

  setStartingSquad(squadId: M1StartingSquadId): void {
    this.endHomeDrive();
    if (this.startingSquadId !== squadId && this.sim.getSnapshot().status === 'ready') {
      this.homeEntryAt = this.simTime;
      this.homeTarget = 0;
      this.homeX = squadId === 'couriers' ? -1.65 : 1.32;
    }
    this.startingSquadId = squadId;
    // R2-P0-02：每日异常与全城越权锁定模式专属小队，大厅切队绝不可改写其配置
    if (
      this.activeRunConfig &&
      this.activeRunConfig.mode !== 'daily_breach' &&
      this.activeRunConfig.mode !== 'overcontrol_run'
    ) {
      this.activeRunConfig = { ...this.activeRunConfig, squadId };
    }
    this.hd2d?.ensureSquadTexture(squadId);
    if (
      !this.activeRunConfig ||
      (this.activeRunConfig.mode !== 'daily_breach' && this.activeRunConfig.mode !== 'overcontrol_run')
    ) {
      this.sim.setStartingSquad(squadId);
    }
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  /**
   * 优先消费浏览器事件原始 DOMHighResTimeStamp（与 RAF / performance.now 同时间原点），
   * 确保主线程繁忙导致延迟派发或合并派发的指针/按钮/键盘事件仍按真实发生时刻处理（P1-07）；
   * 对缺失、0、NaN 或旧版 epoch 异常时间戳安全回退到 performance.now()。
   */
  private resolveEventTimeMs(e?: number | { timeStamp?: number }): number {
    const nowMs = performance.now();
    const ts = typeof e === 'number' ? e : e?.timeStamp;
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
      return nowMs;
    }
    const driftMs = nowMs - ts;
    if (driftMs >= -5 && driftMs <= 5000) {
      return ts;
    }
    return nowMs;
  }

  /** 统一对齐开局、重开、检查站恢复与暂停恢复的战斗计时锚点，保持单调时钟不回退（P1-07） */
  private anchorCombatClock(nowMs = performance.now(), resetMonotonic = false): void {
    const anchoredMs =
      resetMonotonic || this.lastCombatSettledMs < 0
        ? nowMs
        : Math.max(this.lastCombatSettledMs, nowMs);
    this.lastRafMs = anchoredMs;
    this.lastCombatSettledMs = anchoredMs;
    this.sim.resetStepAccumulator();
    this.lastBossTacticKey = getBossTacticStateKey(this.sim.getSnapshot().boss);
  }

  /** 计算距上一帧锚点的帧内偏移秒数，与引擎连续补步上限 BACKGROUND_RESUME_DT(0.35s) 严格一致（P1-07） */
  private getIntraFrameSec(nowMs = performance.now()): number {
    if (this.lastRafMs < 0) return 0;
    return Math.max(0, Math.min(BACKGROUND_RESUME_DT, (nowMs - this.lastRafMs) / 1000));
  }

  /** RAF、暂停前补步与 Debug 共用同一批事件，战损只在这里触发人物和机甲表现。 */
  private consumeCombatEvents(events: SimEvent[], snap: M1Snapshot) {
    this.fx?.setSceneAct?.(this.activeActId);
    this.fx?.setProtocolAct(snap.coreBuild || snap.synergyBuild ? this.activeActId : 'act1');
    this.voiceDirector.consume(events, snap, (id, tutorial) => this.audio.triggerVoice(id, tutorial));
    if (!events.length) return;
    this.audio.consumeEvents(events.filter(ev => ev.type !== 'voice'));
    const fx = this.fx?.consumeEvents(events,
      (x, z, scale) => this.scorchPool?.stamp(x, z, scale), this.muted || this.lastAudioSettings.sfxVolume <= 0.01,
      snap.playerX);
    if (fx) this.impactPunch = Math.max(this.impactPunch, fx.impactPunch);
    let damaged = false;
    for (const ev of events) {
      this.motion.receive(ev, snap.playerX);
      if (ev.type === 'squad_damaged') {
        damaged = true;
        this.damageAnchorUntil = performance.now() + 1100;
        const fb = ev.feedback;
        if (fb && fb.ejectedVisualCount > 0) this.squadRig.triggerHurt(fb.ejectedVisualCount, fb.x, fb.kind, fb);
        if (fb?.kind === 'mech_downgrade') {
          this.mechRig?.triggerDowngrade(getMechUnitCenterX(snap.playerX, fb.mechsBefore - 1, fb.mechsBefore));
        }
      } else if (ev.type === 'squad_promoted') {
        this.mechRig?.triggerDrop(ev.mechs);
        if (!snap.boss?.active) this.audio.setIntensity('overclock');
      } else if (ev.type === 'crate_broken' && !snap.boss?.active) {
        this.audio.setIntensity('overclock');
      } else if (ev.type === 'overcontrol_ready') {
        this.hudSyncAccum = 0;
        this.callbacks.onHudUpdate?.(snap);
      } else if (ev.type === 'overcontrol_burst') {
        this.impactPunch = Math.max(this.impactPunch, 0.92);
        this.fovKick = Math.max(this.fovKick, 2.8);
        if (!snap.boss?.active) this.audio?.setIntensity?.('overclock');
        this.hudSyncAccum = 0;
        this.callbacks.onHudUpdate?.(snap);
      } else if (ev.type === 'master_switch_pulled') {
        this.impactPunch = 1.0;
        this.fovKick = 3.2;
        this.audio.playUiClick(true);
        this.lastSwitchPullProgress = 1;
        this.hudSyncAccum = 0;
        this.callbacks.onHudUpdate?.(snap);
      } else if (ev.type === 'pylon_emp' || ev.type === 'breaker_cut') {
        this.propPools?.onDischarge(ev, this.simTime, snap.scrollDistance);
        if (ev.type === 'pylon_emp') this.v2EncountersRig?.triggerEmp(ev, this.simTime);
      }
    }
    if (damaged) {
      this.hudSyncAccum = 0;
      this.callbacks.onHudUpdate?.(snap);
    }
  }

  /** 统一消费零步产生的所有事件与浮字，避免 `sim.step(0)` 吞掉炮台部署或终局浮字（P1-09 / P2-R3-04）。 */
  private flushStepFeedback(
    stepRes: { snapshot: M1Snapshot; events: SimEvent[] },
    bossTacticKey = getBossTacticStateKey(stepRes.snapshot.boss),
  ): M1Snapshot {
    const snap = stepRes.snapshot;
    this.consumeCombatEvents(stepRes.events, snap);
    PlayableFirstScene.projectSnapshotCallouts(this, snap, bossTacticKey);
    return snap;
  }

  /** 独立纯浮字投影入口，供零步与常规步进复用且绝不重复触发 VoiceDirector.consume（P2-R3-04）。 */
  private static projectSnapshotCallouts(
    scene: PlayableFirstScene,
    snap: M1Snapshot,
    bossTacticKey = getBossTacticStateKey(snap.boss),
  ): void {
    if (snap.callouts.length === 0) return;
    const hasVisibleDecisionGate = snap.gates.some((g) => !g.consumed && g.z > -32 && g.z < 0.5);
    const hasActiveBoss = Boolean(snap.boss?.active);
    scene.projectCallouts(snap.callouts, hasVisibleDecisionGate, hasActiveBoss, bossTacticKey);
  }

  /**
   * 唯一战斗推进与事件消费通道（P1-20）：
   * 正常 RAF 与暂停前补步共用本方法，保证：
   * 1. 未经 0.35s 截断的真实 rawSec 透传给引擎，完整保留长停顿恢复保护（>0.35s 限单步）；
   * 2. 所有剧情语音、打击特效、检查站/胜利回调与 Boss 战术态变化事件均按原序精准消费一次，绝不丢失。
   */
  private advanceSimulationStep(rawSec: number): M1Snapshot {
    const wasPlaying = this.sim.getSnapshot().status === 'playing';
    const stepRes = this.sim.step(rawSec);
    const snap = stepRes.snapshot;
    if (wasPlaying && this.lastRafMs >= 0) {
      this.lastCombatSettledMs = Math.max(this.lastCombatSettledMs, this.lastRafMs);
    }

    const nextBossTacticKey = getBossTacticStateKey(snap.boss);
    this.consumeCombatEvents(stepRes.events, snap);

    const swPull = snap.boss?.masterSwitch?.active ? snap.boss.masterSwitch.pullProgress : 0;
    if ((this.lastSwitchPullProgress < 0.35 && swPull >= 0.35) || (this.lastSwitchPullProgress < 0.7 && swPull >= 0.7)) {
      this.audio.playUiClick(false);
    }
    this.lastSwitchPullProgress = swPull;

    if (snap.status === 'choosing') {
      this.pointerDown = false;
      this.activePointerId = null;
    }
    if (snap.status === 'victory' && !this.victoryReportedForRun) {
      this.victoryReportedForRun = true;
      this.callbacks.onRunVictory?.(snap);
    }
    if (snap.status === 'defeat' && !this.defeatReportedForRun) {
      this.defeatReportedForRun = true;
      this.callbacks.onRunDefeat?.(snap);
    }

    if (nextBossTacticKey !== this.lastBossTacticKey) {
      this.lastBossTacticKey = nextBossTacticKey;
      // 护盾换边/横移、电容击毁或阶段切换瞬间跳过 15Hz 节流立刻推送 HUD，同步失效旧战术浮字（P1-16）
      this.hudSyncAccum = 0;
      this.callbacks.onHudUpdate?.(snap);
    }

    // 仅复用纯浮字投影入口，确保每帧严格只执行一次事件与语音消费（P2-R3-04）
    PlayableFirstScene.projectSnapshotCallouts(this, snap, nextBossTacticKey);
    return snap;
  }

  startGame(eventOrMs?: number | { timeStamp?: number }, options?: { fromGesture?: boolean }): void {
    const prevStatus = this.sim.getSnapshot().status;
    if (prevStatus === 'playing') return;
    this.endHomeDrive();
    if (prevStatus !== 'paused') {
      this.voiceDirector = this.voiceDirector.nextRun();
      this.callbacks.onRunStart?.();
    }
    this.ensureCombatPoolsReady?.();
    const anchorMs = this.resolveEventTimeMs(eventOrMs);
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureCombatBaseLoaded();
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    const fromGesture = options?.fromGesture ?? isUserGestureEvent(eventOrMs);
    this.audio.unlock(fromGesture);
    this.audio.playUiClick(true);
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    this.sim.startRun();
    if (this.currentRunDebugTainted) {
      this.sim.markDebugTainted();
    }
    this.anchorCombatClock(anchorMs, prevStatus !== 'paused');
    this.lastBossTacticKey = getBossTacticStateKey(this.sim.getSnapshot().boss);
    this.audio.setIntensity('run');
    const isLing = this.startingSquadId === 'electricians';
    const isAchi = this.startingSquadId === 'couriers';
    this.triggerSquadBubble(
      isLing ? 'electricians' : isAchi ? 'couriers' : 'engineers',
      isLing ? '凌工' : isAchi ? '阿驰' : '老周',
      isLing
        ? '高压线圈预热完毕，给它馈一波逆向高压！'
        : isAchi
          ? '切道芯片预热完毕，看我撕开封锁线！'
          : '磁浮点火，把权限亲手拧回来！',
      1450,
      true,
    );
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  private triggerSquadBubble(
    speaker: 'engineers' | 'couriers' | 'electricians',
    speakerLabel: string,
    text: string,
    durationMs = 1500,
    force = false,
  ): void {
    const now = performance.now();
    if (!force && now - this.lastBubbleAtMs < 1350) return;
    this.lastBubbleAtMs = now;
    this.activeBubble = {
      id: this.bubbleSeq++,
      speaker,
      speakerLabel,
      text,
      untilMs: now + durationMs,
    };
  }

  restartGame(sameSeed = false, eventOrMs?: number | { timeStamp?: number }): void {
    this.endHomeDrive();
    this.callbacks.onRunStart?.();
    this.voiceDirector = this.voiceDirector.nextRun();
    this.ensureCombatPoolsReady?.();
    const anchorMs = this.resolveEventTimeMs(eventOrMs);
    const previous = this.sim.getSnapshot();
    const preserveDebugTaint = this.currentRunDebugTainted || previous.debugTainted;
    this.currentRunDebugTainted = preserveDebugTaint;
    const isOvercontrolRun = this.activeRunConfig?.mode === 'overcontrol_run';
    // P0-03：全城越权节点重开必须保留节点契约 runId 与 seed，保证 completeRunNode 严格通过校验；其他模式每次重开生成新 runId
    this.currentRunId = isOvercontrolRun && this.activeRunConfig?.runId ? this.activeRunConfig.runId : createUniqueRunId();
    this.audio.unlock(isUserGestureEvent(eventOrMs));
    this.audio.resetVoices();
    this.audio.playUiClick(true);
    this.motion = new CombatMotion();
    this.fx?.reset?.();
    this.pointerDown = false;
    this.activePointerId = null;
    this.activeBubble = null;
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    const prevSeed = sameSeed ? previous.runSeed : undefined;
    if (this.activeRunConfig) {
      // 败局保留原编队和种子。九关终局胜利后，新种子再战以独立局出击。
      const isInheritedCampaign = Boolean(this.activeRunConfig.campaignProgression);
      const replayFinal = isInheritedCampaign && !sameSeed && previous.status === 'victory' &&
        !STAGE_MAP[previous.stageId].nextStageId;
      const lockSeed = sameSeed || this.activeRunConfig.mode === 'daily_breach' || isOvercontrolRun ||
        (isInheritedCampaign && !replayFinal);
      let nextSeed = this.activeRunConfig.seed;
      if (!lockSeed) {
        nextSeed = Math.floor(Math.random() * 899999) + 100000;
        if (nextSeed === previous.runSeed) nextSeed = nextSeed === 999998 ? 100000 : nextSeed + 1;
      }
      const nextCfg: RunConfig = {
        ...this.activeRunConfig,
        seed: nextSeed,
        runId: this.currentRunId,
        debugTainted: preserveDebugTaint,
        squadId:
          this.activeRunConfig.mode === 'daily_breach' || isOvercontrolRun || isInheritedCampaign
            ? this.activeRunConfig.squadId
            : this.startingSquadId,
      };
      if (replayFinal) delete nextCfg.campaignProgression;
      this.activeRunConfig = nextCfg;
      this.hd2d?.ensureCombatBaseLoaded();
      this.hd2d?.ensureEncounterLoaded(STAGE_MAP[nextCfg.stageId].encounterId);
      this.sim.reset('ready', nextCfg);
    } else {
      this.sim.reset('ready', prevSeed, this.startingSquadId);
      if (preserveDebugTaint) {
        this.sim.markDebugTainted();
      }
    }
    this.sim.startRun();
    this.anchorCombatClock(anchorMs, true);
    this.lastScrollDist = 0;
    this.audio.setIntensity('run');
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  selectProtocol(choice: M1ProtocolId | WeaponCrateChoice, eventOrMs?: number | { timeStamp?: number }): void {
    const snap = this.sim.getSnapshot();
    const crate = choice === 'equip' || choice === 'extract_module' || choice === 'salvage';
    if (snap.status !== 'choosing' || crate !== Boolean(snap.pendingCrateChoice)) return;
    const anchorMs = this.resolveEventTimeMs(eventOrMs);
    this.audio.unlock();
    this.audio.playUiClick(true);
    this.pointerDown = false;
    this.activePointerId = null;
    if (crate) this.sim.selectWeaponCrateOption(choice);
    else this.sim.selectProtocol(choice);
    const resolvedSnap = this.flushStepFeedback(this.sim.step(0));
    this.anchorCombatClock(anchorMs, false);
    if (choice === 'heavy_mech_flak') {
      this.mechRig?.triggerDrop(1);
    }
    this.impactPunch = 0.85;
    this.fovKick = 2.6;
    this.audio.setIntensity('overclock');
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(resolvedSnap);
  }

  jumpToMechClimax(): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    this.audio.unlock();
    this.victoryReportedForRun = false;
    this.sim.jumpToMechClimax();
    this.sim.markDebugTainted();
    this.anchorCombatClock(performance.now(), true);
    this.lastScrollDist = this.sim.getSnapshot().scrollDistance;
    this.mechRig?.triggerDrop(1);
    this.impactPunch = 0.95;
    this.fovKick = 2.8;
    this.audio.playBossEntry();
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  jumpToBossPhase2(): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    this.audio.unlock();
    this.victoryReportedForRun = false;
    this.sim.jumpToBossPhase2();
    this.sim.markDebugTainted();
    const snap = this.sim.getSnapshot();
    this.anchorCombatClock(performance.now(), true);
    this.lastScrollDist = snap.scrollDistance;
    this.impactPunch = 1.0;
    this.fovKick = 3.0;
    this.audio.playBossEntry();
    const voiceId =
      snap.boss?.bossKind === 'volt02'
        ? 'volt02_boss_phase2'
        : snap.boss?.bossKind === 'omni99'
          ? 'omni99_plaque_offer'
          : 'route01_boss_phase2';
    this.audio.consumeEvents([{ type: 'voice', lineId: voiceId }]);
    this.callbacks.onHudUpdate?.(snap);
  }

  jumpToBossPhase3(): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    this.audio.unlock();
    this.victoryReportedForRun = false;
    this.sim.jumpToBossPhase3();
    this.sim.markDebugTainted();
    const snap = this.sim.getSnapshot();
    this.anchorCombatClock(performance.now(), true);
    this.lastScrollDist = snap.scrollDistance;
    this.impactPunch = 1.0;
    this.fovKick = 3.2;
    this.audio.playBossEntry();
    const voiceId =
      snap.boss?.bossKind === 'volt02'
        ? 'volt02_boss_phase3'
        : snap.boss?.bossKind === 'omni99'
          ? 'omni99_switch_open'
          : 'route01_boss_phase3';
    this.audio.consumeEvents([{ type: 'voice', lineId: voiceId }]);
    this.callbacks.onHudUpdate?.(snap);
  }

  openCheckpointPreview(tier: 1 | 2 = 1): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    this.audio.unlock();
    this.audio.playUiClick(true);
    this.sim.openCheckpointPreview(undefined, tier);
    this.sim.markDebugTainted();
    this.lastScrollDist = this.sim.getSnapshot().scrollDistance;
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  /** 启动全机制演练场课程（复用真实三幕场景与战斗仿真，隔离正式战绩与存档） */
  startTrainingDrill(
    drillId: TrainingDrillId,
    eventOrMs?: number | { timeStamp?: number },
    focusEntryId?: string,
  ): void {
    this.endHomeDrive();
    const def = TRAINING_DRILL_MAP[drillId];
    const stageDef = STAGE_MAP[def.stageId];
    const resolvedRunId = createUniqueRunId();
    const cfg = createDefaultRunConfig(def.stageId, def.squadId, 404000 + def.order);
    const effectiveConfig: RunConfig = Object.assign(Object.create(null), cfg, {
      runId: resolvedRunId,
      debugTainted: true,
    });
    this.currentRunDebugTainted = true;
    this.currentRunId = resolvedRunId;
    this.activeRunConfig = effectiveConfig;
    this.startingSquadId = def.squadId;
    this.voiceDirector = this.voiceDirector.nextRun();
    this.callbacks.onRunStart?.();
    this.switchActBiome(stageDef.actId, stageDef.id, false);
    this.hd2d?.ensureSquadTexture(def.squadId);
    this.hd2d?.ensureCombatBaseLoaded();
    this.hd2d?.ensureEncounterLoaded(stageDef.encounterId);

    const fromGesture = isUserGestureEvent(eventOrMs);
    const anchorMs = this.resolveEventTimeMs(eventOrMs);
    this.ensureCombatPoolsReady?.();
    this.audio.unlock(fromGesture);
    this.audio.resetVoices({ preserveCriticalStory: false });
    this.motion = new CombatMotion();
    this.fx?.reset();
    this.pointerDown = false;
    this.activePointerId = null;
    this.activeBubble = null;
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    this.lastScrollDist = 0;

    this.sim.startTrainingDrill(drillId, focusEntryId);
    const snap = this.sim.getSnapshot();
    this.anchorCombatClock(anchorMs, true);
    this.lastBossTacticKey = getBossTacticStateKey(snap.boss);
    this.lastSyncedNonPlayingStatus = null;
    this.audio.setIntensity(snap.boss ? 'boss2' : 'run');
    this.audio.playUiClick(true);
    this.callbacks.onHudUpdate?.(snap);
  }

  /** Debug 统一合法阶段直达（覆盖全部三幕九关检查站、精英 P1/P2 与 Boss 全阶段） */
  jumpToDebugPhase(presetId: DebugPhasePresetId, seed?: number): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    this.audio.unlock();
    this.motion = new CombatMotion();
    this.fx?.reset?.();
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    this.sim.jumpToDebugPhase(presetId, seed);
    this.sim.markDebugTainted();
    const snap = this.sim.getSnapshot();
    this.anchorCombatClock(performance.now(), true);
    this.lastScrollDist = snap.scrollDistance;
    this.lastSyncedNonPlayingStatus = null;
    if (presetId !== 'checkpoint_1' && presetId !== 'checkpoint_2') {
      if (snap.formation.mechs > 0) this.mechRig?.triggerDrop(snap.formation.mechs);
      this.impactPunch = 0.95;
      this.fovKick = 2.8;
      this.audio.playBossEntry();
    } else {
      this.audio.playUiClick(true);
    }
    this.callbacks.onHudUpdate?.(snap);
  }

  /** Debug 波次跳转（0-based） */
  jumpToDebugBeat(beatIndex: number): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stageId = this.activeRunConfig?.stageId ?? this.sim.getSnapshot().stageId;
    this.hd2d?.ensureEncounterLoaded(STAGE_MAP[stageId].encounterId);
    this.audio.unlock();
    this.motion = new CombatMotion();
    this.fx?.reset?.();
    this.victoryReportedForRun = false;
    this.defeatReportedForRun = false;
    this.sim.jumpToDebugBeat(beatIndex);
    this.sim.markDebugTainted();
    const snap = this.sim.getSnapshot();
    this.anchorCombatClock(performance.now(), true);
    this.lastScrollDist = snap.scrollDistance;
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(snap);
  }

  /** Debug 安全时间缩放 */
  setDebugTimeScale(scale: DebugTimeScale): void {
    this.currentRunDebugTainted = true;
    this.sim.setDebugTimeScale(scale);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  /** 无敌模式开关（支持正常写档与关卡解锁推进） */
  setDebugGodMode(enabled: boolean): void {
    this.sim.setDebugGodMode(enabled);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  /** 1.5 倍伤害开关（支持正常写档与关卡解锁推进） */
  setDebugDamageBoost(enabled: boolean): void {
    this.sim.setDebugDamageBoost(enabled);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  /** Debug 严格推进单帧 1/60s 逻辑并立即同步特效与 HUD */
  stepSingleDebugTick(): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    const stepRes = this.sim.stepSingleDebugTick();
    const snap = stepRes.snapshot;
    this.simTime += 1 / 60;
    this.consumeCombatEvents(stepRes.events, snap);
    this.fx?.update(1 / 60, snap.projectiles, this.camera.position);
    if (snap.callouts.length > 0) {
      const hasVisibleDecisionGate = snap.gates.some((g) => !g.consumed && g.z > -32 && g.z < 0.5);
      const hasActiveBoss = Boolean(snap.boss?.active);
      this.projectCallouts(snap.callouts, hasVisibleDecisionGate, hasActiveBoss, getBossTacticStateKey(snap.boss));
    }
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(snap);
    this.renderPausedPreviewFrame();
  }

  debugSetWeapon(weaponId: WeaponId): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.sim.debugSetWeapon(weaponId);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  debugSetBuild(core: M1CoreBuildId | null, synergy: M1SynergyId | null): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.sim.debugSetBuild(core, synergy);
    const snap = this.sim.getSnapshot();
    if (core === 'heavy_mech_flak' && snap.formation.mechs > 0) {
      this.mechRig?.triggerDrop(snap.formation.mechs);
    }
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(snap);
    this.renderPausedPreviewFrame();
  }

  debugSetTroops(targetTroops: number): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.sim.debugSetTroops(targetTroops);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  debugSetAegis(charges: number): void {
    this.currentRunDebugTainted = true;
    this.sim.debugSetAegis(charges);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  debugSetOvercontrolCharge(value: number): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.sim.debugSetOvercontrolCharge(value);
    const snap = this.flushStepFeedback(this.sim.step(0));
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(snap);
    this.renderPausedPreviewFrame();
  }

  debugTriggerOvercontrolBurst(): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    if (this.sim.debugTriggerOvercontrolBurst()) {
      const snap = this.flushStepFeedback(this.sim.step(0));
      this.lastSyncedNonPlayingStatus = null;
      this.callbacks.onHudUpdate?.(snap);
      this.renderPausedPreviewFrame();
    }
  }

  debugGrantRelic(relicId: ExtendedRelicId): void {
    this.currentRunDebugTainted = true;
    this.sim.debugGrantRelic(relicId);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  debugToggleTargetedPatch(patchId: OmniTargetedPatchId): void {
    this.currentRunDebugTainted = true;
    this.sim.debugToggleTargetedPatch(patchId);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  debugTriggerDamageCase(caseId: DebugDamageCaseId): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    this.audio.unlock();
    this.sim.debugTriggerDamageCase(caseId);
    // 立即拉取本帧事件并消费音效/特效/浮字
    const stepRes = this.sim.step(0);
    const snap = stepRes.snapshot;
    this.consumeCombatEvents(stepRes.events, snap);
    if (snap.callouts.length > 0) {
      const hasVisibleDecisionGate = snap.gates.some((g) => !g.consumed && g.z > -32 && g.z < 0.5);
      const hasActiveBoss = Boolean(snap.boss?.active);
      this.projectCallouts(snap.callouts, hasVisibleDecisionGate, hasActiveBoss, getBossTacticStateKey(snap.boss));
    }
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(snap);
    this.renderPausedPreviewFrame();
  }

  /**
   * Debug 专用隔离重开：无论当前是否已退回中枢，始终沿用当前关卡与小队并锁定 debugTainted=true，
   * 绝不因 activeRunConfig 为空而退回正式 1-3 或触发正式战役结算。
   */
  debugRestartRun(sameSeed = true, eventOrMs?: number | { timeStamp?: number }): void {
    const snap = this.sim.getSnapshot();
    const base = this.activeRunConfig;
    const stageId = base?.stageId ?? snap.stageId;
    const squadId = base?.squadId ?? this.startingSquadId;
    const seed = sameSeed
      ? (base?.seed ?? snap.runSeed)
      : Math.floor(Math.random() * 899999) + 100000;
    const cfg: RunConfig = base
      ? {
          ...base,
          seed,
          debugTainted: true,
        }
      : {
          ...createDefaultRunConfig(stageId, squadId, seed),
          ascensionLevel: snap.ascensionLevel,
          debugTainted: true,
        };
    this.loadStage(cfg, true, eventOrMs, { debugTainted: true });
  }

  debugSpawnEntity(spawnId: DebugSpawnId): void {
    this.ensureCombatPoolsReady?.();
    this.currentRunDebugTainted = true;
    this.hd2d?.ensureCombatBaseLoaded();
    if (spawnId === 'volt_leech' || spawnId === 'capacitor_warden') {
      this.hd2d?.ensureDebugActEnemiesLoaded('act2');
    } else if (spawnId === 'prism_weaver' || spawnId === 'audit_turret_drone') {
      this.hd2d?.ensureDebugActEnemiesLoaded('act3');
    }
    this.sim.debugSpawnEntity(spawnId);
    this.lastSyncedNonPlayingStatus = null;
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
    this.renderPausedPreviewFrame();
  }

  collectRenderPoolStats(): RenderPoolStats {
    const sp = this.spiderPool?.getPoolStats() ?? { logical: 0, rendered: 0, dropped: 0 };
    const se = this.specialEnemies?.getPoolStats() ?? {
      logical: 0,
      rendered: 0,
      dropped: 0,
      logicalAct: 0,
      renderedAct: 0,
      droppedAct: 0,
    };
    const fx = this.fx?.getPoolStats() ?? {
      logicalProjectiles: 0,
      renderedProjectiles: 0,
      droppedProjectiles: 0,
      activeDrawPools: 0,
      totalDrawPools: 6,
    };
    return {
      ...createEmptyRenderPoolStats(),
      logicalEnemies: sp.logical + se.logical,
      renderedEnemies: sp.rendered + se.rendered,
      droppedEnemies: sp.dropped + se.dropped,
      logicalActEnemies: se.logicalAct,
      renderedActEnemies: se.renderedAct,
      droppedActEnemies: se.droppedAct,
      logicalProjectiles: fx.logicalProjectiles,
      renderedProjectiles: fx.renderedProjectiles,
      droppedProjectiles: fx.droppedProjectiles,
      activeDrawPools: fx.activeDrawPools,
      totalDrawPools: fx.totalDrawPools,
    };
  }

  getDebugReproJson(): string {
    const snap = this.sim.getSnapshot();
    const payload = buildDebugReproPayload(snap, {
      timeScale: snap.debugTimeScale,
      godMode: snap.debugGodMode,
      damageBoost: snap.debugDamageBoost,
      renderPools: this.collectRenderPoolStats(),
    });
    return JSON.stringify(payload, null, 2);
  }

  togglePause(eventOrMs?: number | { timeStamp?: number }): void {
    const eventMs = this.resolveEventTimeMs(eventOrMs);
    this.pointerDown = false;
    this.activePointerId = null;
    // 暂停前通过唯一战斗推进通道结算真实未截断耗时（保持单调不回退、完整保留 >0.35s 长停顿保护与事件消费，P1-07 & P1-20）
    if (this.sim.getSnapshot().status === 'playing') {
      const baseMs = Math.max(this.lastRafMs, this.lastCombatSettledMs);
      const monotonicMs = baseMs >= 0 ? Math.max(baseMs, eventMs) : eventMs;
      const rawSec = baseMs >= 0 ? Math.max(0, (monotonicMs - baseMs) / 1000) : 0;
      this.lastRafMs = monotonicMs;
      this.lastCombatSettledMs = monotonicMs;
      if (rawSec > 0) {
        this.advanceSimulationStep(rawSec);
      }
    }
    this.sim.togglePause();
    if (this.sim.getSnapshot().status === 'playing') {
      this.anchorCombatClock(eventMs, false);
    }
    this.audio.playUiClick(false);
    this.callbacks.onHudUpdate?.(this.sim.getSnapshot());
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute) {
      this.audio.updateSettings({
        ...this.lastAudioSettings,
        bgmVolume: 0,
        sfxVolume: 0,
        voiceVolume: 0,
      });
    } else {
      const restored =
        this.lastAudioSettings.bgmVolume <= 0 &&
        this.lastAudioSettings.sfxVolume <= 0 &&
        this.lastAudioSettings.voiceVolume <= 0
          ? { ...this.lastAudioSettings, bgmVolume: 0.75, sfxVolume: 0.75, voiceVolume: 0.75 }
          : { ...this.lastAudioSettings };
      this.lastAudioSettings = { ...restored };
      this.audio.updateSettings(restored);
      this.audio.unlock(true);
    }
  }

  /** 将系统设置面板中的三通道音量与省电档位实时生效到音频引擎与后处理管线 */
  applySettings(settings: PlayerSettings, options?: { preserveQuickMute?: boolean; preserveVolumeOverride?: boolean }): void {
    const allZero = settings.bgmVolume <= 0 && settings.sfxVolume <= 0 && settings.voiceVolume <= 0;
    const keepUnmutedOverride = Boolean(
      options?.preserveVolumeOverride &&
        !this.muted &&
        allZero &&
        (this.lastAudioSettings.bgmVolume > 0 ||
          this.lastAudioSettings.sfxVolume > 0 ||
          this.lastAudioSettings.voiceVolume > 0),
    );
    const effectiveAudio: PlayerSettings = keepUnmutedOverride
      ? {
          ...settings,
          bgmVolume: this.lastAudioSettings.bgmVolume,
          sfxVolume: this.lastAudioSettings.sfxVolume,
          voiceVolume: this.lastAudioSettings.voiceVolume,
        }
      : { ...settings };
    this.lastAudioSettings = effectiveAudio;
    const effectiveAllZero =
      effectiveAudio.bgmVolume <= 0 && effectiveAudio.sfxVolume <= 0 && effectiveAudio.voiceVolume <= 0;
    const keepMuted = Boolean(options?.preserveQuickMute && this.muted && !effectiveAllZero);
    this.muted = effectiveAllZero || keepMuted;
    this.audio.updateSettings(
      keepMuted ? { ...effectiveAudio, bgmVolume: 0, sfxVolume: 0, voiceVolume: 0 } : effectiveAudio,
    );
    this.bloomPass.enabled = !settings.ecoMode && this.debugOpts.bloomEnabled;
  }

  /** 开场背景故事分镜交互时顺势解锁音频并播放反馈（仅限 Act 1 轻量资产，严守 G8 懒加载约束） */
  playStoryBeatAudio(beatIndex: number): void {
    this.audio.unlock();
    this.audio.playUiClick(beatIndex === 3);
    if (beatIndex === 1) {
      this.audio.consumeEvents([{ type: 'voice', lineId: 'eng_start' }]);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setDebugOptions(next: Partial<V2DebugOptions>): void {
    this.debugOpts = { ...this.debugOpts, ...next };
    this.comicFloor.visible = this.debugOpts.reflectorEnabled;
    this.fallbackFloor.visible = !this.debugOpts.reflectorEnabled;
    this.bloomPass.enabled = this.debugOpts.bloomEnabled;
    this.renderer.shadowMap.enabled = this.debugOpts.shadowsEnabled;
    this.renderPausedPreviewFrame();
  }

  private computeResponsiveFov(aspect: number): number {
    if (aspect < 0.78) {
      const tanHalfH = Math.tan(THREE.MathUtils.degToRad(12.5));
      const vFov = THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfH / Math.max(0.35, aspect)));
      return THREE.MathUtils.clamp(vFov, 44, 54);
    }
    const wideT = THREE.MathUtils.clamp((aspect - 0.78) / 1.0, 0, 1);
    return THREE.MathUtils.lerp(44, 42.5, Math.min(1, wideT / 0.82));
  }

  private syncViewportSize(force = false): void {
    // 修改画布尺寸会清空静帧，遮罩关闭后的首帧再按最新视口调整。
    if (this.disposed || this.renderingPaused) return;
    const width = Math.max(1, Math.round(this.container.clientWidth || window.innerWidth || 390));
    const height = Math.max(1, Math.round(this.container.clientHeight || window.innerHeight || 844));
    const dpr = Math.min(window.devicePixelRatio || 1, this.isMobileGpu ? 1.5 : 2);
    if (!force && width === this.lastViewportW && height === this.lastViewportH && dpr === this.lastViewportDpr) {
      return;
    }
    this.lastViewportW = width;
    this.lastViewportH = height;
    this.lastViewportDpr = dpr;

    const aspect = width / height;
    this.camera.fov = this.computeResponsiveFov(aspect) + this.fovKick;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    this.gradePass.uniforms.uResolution!.value.set(width * dpr, height * dpr);
  }

  private handlePointerDown(
    e: Pick<PointerEvent, 'pointerId' | 'clientX' | 'timeStamp'> & { clientY?: number },
  ): void {
    if (this.pointerDown && this.activePointerId !== null && this.activePointerId !== e.pointerId) return;
    this.audio.unlock();
    this.pointerDown = true;
    this.activePointerId = e.pointerId;
    this.lastClientX = e.clientX;
    this.swipeBurstFiredOnPointer = false;
    if (typeof e.clientY === 'number' && Number.isFinite(e.clientY)) {
      this.swipeAnchorX = e.clientX;
      this.swipeAnchorY = e.clientY;
      this.swipeAnchorMs = this.resolveEventTimeMs(e);
      this.swipeAnchorValid = true;
    } else {
      this.swipeAnchorValid = false;
    }
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // 兼容合成事件或不支持 pointer capture 的环境
    }
    // 在待机态经由统一页面部署入口校验权限与模式，绝不绕过直接启动旧配置（R2-P0-02）
    if (this.sim.getSnapshot().status === 'ready') {
      if (this.callbacks.onRequestQuickDeploy) {
        this.callbacks.onRequestQuickDeploy(e, 'pointer');
      } else if (
        !this.activeRunConfig ||
        (this.activeRunConfig.mode !== 'daily_breach' && this.activeRunConfig.mode !== 'overcontrol_run')
      ) {
        this.startGame(e);
      }
    }
  }

  private handlePointerMove(
    e: Pick<PointerEvent, 'pointerId' | 'clientX' | 'timeStamp'> & {
      clientY?: number;
      getCoalescedEvents?: () => Array<Pick<PointerEvent, 'clientX' | 'timeStamp'> & { clientY?: number }>;
    },
  ): void {
    if (!this.pointerDown) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    if (this.sim.getSnapshot().status !== 'playing') {
      this.lastClientX = e.clientX;
      this.swipeAnchorValid = false;
      return;
    }
    const width = Math.max(320, this.container.clientWidth || 390);
    const sensitivity = this.debugOpts.swipeSensitivity ?? '48';
    // 兼容浏览器高刷合并事件（getCoalescedEvents）与主线程延迟派发：逐采样消费事件真实 timeStamp（P1-07）
    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const samples = coalesced.length > 0 ? coalesced : [e];
    for (const sample of samples) {
      const sampleTimeMs = this.resolveEventTimeMs(sample);
      const intraFrameSec = this.getIntraFrameSec(sampleTimeMs);
      const dx = sample.clientX - this.lastClientX;
      this.lastClientX = sample.clientX;
      if (dx !== 0) {
        this.sim.applyViewportSwipeDelta(dx, width, sensitivity, intraFrameSec);
      }
      // 在不中断连续横向跟手的前提下，用 380ms 滚动锚点窗口识别干脆的上滑爆发手势（支持长按滑行中途直接上挑）
      if (typeof sample.clientY === 'number' && Number.isFinite(sample.clientY) && !this.swipeBurstFiredOnPointer) {
        if (
          !this.swipeAnchorValid ||
          sampleTimeMs - this.swipeAnchorMs > 380 ||
          sample.clientY > this.swipeAnchorY + 8
        ) {
          this.swipeAnchorX = sample.clientX;
          this.swipeAnchorY = sample.clientY;
          this.swipeAnchorMs = sampleTimeMs;
          this.swipeAnchorValid = true;
        } else {
          const upDy = this.swipeAnchorY - sample.clientY;
          const absDx = Math.abs(sample.clientX - this.swipeAnchorX);
          if (upDy >= 44 && (upDy >= absDx * 0.8 || upDy >= 60)) {
            const curSnap = this.sim.getSnapshot();
            if (curSnap.overcontrolReady && !curSnap.boss?.masterSwitch?.active && !curSnap.boss?.metaPlaque?.active) {
              const scaledIntra = this.sim.getScaledIntraFrameSec(intraFrameSec);
              this.sim.scheduleOvercontrolBurst(this.sim.getExactInputClockSec() + scaledIntra);
              this.swipeBurstFiredOnPointer = true;
            }
            this.swipeAnchorX = sample.clientX;
            this.swipeAnchorY = sample.clientY;
            this.swipeAnchorMs = sampleTimeMs;
          }
        }
      }
    }
  }

  private handleKeyDown(
    e: Pick<KeyboardEvent, 'key' | 'timeStamp'> & {
      defaultPrevented?: boolean;
      ctrlKey?: boolean;
      metaKey?: boolean;
      altKey?: boolean;
      target?: EventTarget | null;
    },
  ): void {
    // 过滤已被控件消费的事件、组合键、弹窗暂停态及聚焦在交互控件上的按键，防止键盘穿透（P1-03）
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || this.renderingPaused) return;
    const targetEl = e.target as { closest?: (selector: string) => unknown } | null | undefined;
    if (targetEl?.closest?.('button, a, input, select, textarea, [role="button"], [role="slider"], [contenteditable="true"]')) {
      return;
    }
    const status = this.sim.getSnapshot().status;
    if (e.key === ' ' && status === 'ready') {
      if (this.callbacks.onRequestQuickDeploy) {
        this.callbacks.onRequestQuickDeploy(e, 'keyboard');
      } else if (
        !this.activeRunConfig ||
        (this.activeRunConfig.mode !== 'daily_breach' && this.activeRunConfig.mode !== 'overcontrol_run')
      ) {
        this.startGame(e);
      }
      return;
    }
    if (status !== 'playing') return;
    const scaledIntra = this.sim.getScaledIntraFrameSec(this.getIntraFrameSec(this.resolveEventTimeMs(e)));
    const atSec = this.sim.getExactInputClockSec() + scaledIntra;
    const sw = this.sim.getSnapshot().boss?.masterSwitch;
    if (sw?.active) {
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S' || e.key === ' ' || e.key === 'Enter') {
        this.sim.scheduleMasterSwitchStep(0.36, atSec);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'Escape') {
        this.releaseMasterSwitchPull();
        return;
      }
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      this.sim.nudgeTargetX(-0.9, atSec);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      this.sim.nudgeTargetX(0.9, atSec);
    } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
      const curSnap = this.sim.getSnapshot();
      if (curSnap.overcontrolReady && !curSnap.boss?.metaPlaque?.active) {
        this.sim.scheduleOvercontrolBurst(atSec);
      }
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.handlePointerDown(e);
  };

  private onPointerMove = (e: PointerEvent) => {
    this.handlePointerMove(e);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    this.pointerDown = false;
    this.activePointerId = null;
    this.swipeAnchorValid = false;
    this.swipeBurstFiredOnPointer = false;
    try {
      if (this.renderer.domElement.hasPointerCapture(e.pointerId)) {
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  private onPointerCancel = (e: PointerEvent) => {
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    this.pointerDown = false;
    this.activePointerId = null;
    this.swipeAnchorValid = false;
    this.swipeBurstFiredOnPointer = false;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.handleKeyDown(e);
  };

  private onResize = () => {
    this.syncViewportSize();
  };

  private addTrackedListener(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void {
    target.addEventListener(type, listener, options);
    this.registeredListeners.push({ target, type, listener, options });
  }

  private removeAllTrackedListeners(): void {
    for (const entry of this.registeredListeners) {
      entry.target.removeEventListener(entry.type, entry.listener, entry.options);
    }
    this.registeredListeners.length = 0;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    this.addTrackedListener(dom, 'pointerdown', this.onPointerDown as EventListener);
    this.addTrackedListener(window, 'pointermove', this.onPointerMove as EventListener);
    this.addTrackedListener(window, 'pointerup', this.onPointerUp as EventListener);
    this.addTrackedListener(window, 'pointercancel', this.onPointerCancel as EventListener);
    this.addTrackedListener(window, 'keydown', this.onKeyDown as EventListener);
    const stopDrive = () => {
      this.endHomeDrive();
      this.releaseMasterSwitchPull();
    };
    const onVisibility = () => {
      this.endHomeDrive();
      if (document.hidden) this.releaseMasterSwitchPull();
    };
    this.addTrackedListener(window, 'blur', stopDrive);
    this.addTrackedListener(window, 'pagehide', stopDrive);
    this.addTrackedListener(document, 'visibilitychange', onVisibility);
    this.addTrackedListener(window, 'resize', this.onResize as EventListener);
    this.addTrackedListener(window, 'orientationchange', this.onResize as EventListener);
    if (window.visualViewport) {
      this.addTrackedListener(window.visualViewport, 'resize', this.onResize as EventListener);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncViewportSize());
      this.resizeObserver.observe(this.container);
    }
  }

  private projectCallouts(
    callouts: readonly M1Callout[],
    hasVisibleDecisionGate: boolean,
    hasActiveBoss: boolean,
    bossTacticKey: string,
  ): void {
    if (callouts.length === 0 || !this.callbacks.onCallouts) return;
    const rankOf = (cat?: M1Callout['category']): number =>
      cat === 'boss_major' ? 3 : cat === 'boss_tactic' ? 2 : 1;

    // 投影前按生成时刻绑定的 tacticKey 过滤已失效的 boss_tactic，绝不用最终快照状态键覆写旧指令（P1-16）
    const validInput = callouts.filter(
      (c) => c.category !== 'squad' &&
        (c.category !== 'boss_tactic' || (c.tacticKey !== undefined && c.tacticKey === bossTacticKey)),
    );
    if (validInput.length === 0) return;

    // 合并同帧相同文案并按战术优先级排序（boss_major > boss_tactic > combat，P1-19）
    const dedupMap = new Map<string, M1Callout>();
    for (const c of validInput) {
      const prev = dedupMap.get(c.text);
      if (!prev || rankOf(c.category) >= rankOf(prev.category)) {
        dedupMap.set(c.text, c);
      }
    }
    const sorted = Array.from(dedupMap.values()).sort((a, b) => rankOf(b.category) - rankOf(a.category));

    const out: ProjectedCallout[] = [];
    const v = new THREE.Vector3();
    if (hasActiveBoss) {
      // Boss 战动态弱点保护区（P1-19）：单条最高优先级浮字固定落入龙门上方天窗走廊（top=32.5%，上飘区间 28.5%–32.5%），
      // 严禁遮挡顶部 Boss 血条/字幕（0–26%）、龙门核心/双散热电容/护盾（35–58%）与轨道炮预警车道（58–90%）
      const top = sorted[0]!;
      out.push({
        id: top.id,
        xPct: 50,
        yPct: 32.5,
        text: top.text,
        tone: top.tone,
        category: top.category ?? 'combat',
        inBossFight: true,
        tacticKey: top.category === 'boss_tactic' ? top.tacticKey : undefined,
      });
      this.callbacks.onCallouts(out);
      return;
    }

    // 跑图阶段全局限流 2 条；场上存在可决策闸门时统一抬升至闸门上方空域（yPct <= 34%，P1-13）
    const limit = Math.min(2, sorted.length);
    for (let idx = 0; idx < limit; idx += 1) {
      const c = sorted[idx]!;
      v.set(c.x, c.y, c.z).project(this.camera);
      const xPct = Math.max(24, Math.min(76, (v.x * 0.5 + 0.5) * 100));
      const nearSquadLift = c.z > -1.2 ? 9.5 : 0;
      const rawYPct = (-v.y * 0.5 + 0.5) * 100 - nearSquadLift - idx * 5.8;
      const maxY = hasVisibleDecisionGate ? 34 : 58;
      const yPct = Math.max(19, Math.min(maxY, rawYPct));
      out.push({
        id: c.id,
        xPct,
        yPct,
        text: c.text,
        tone: c.tone,
        category: c.category ?? 'combat',
        inBossFight: false,
      });
    }
    this.callbacks.onCallouts(out);
  }

  /** 每一帧用同一份战斗快照同步实体、机关和粒子。 */
  private syncCombatWorld(snap: M1Snapshot, t: number, visualDt: number, scrollDelta: number): void {
    this.mechRig?.update(t, visualDt, snap.playerX, snap.playerTilt, snap.formation.mechs, this.motion.mech);
    const isRoute01 = Boolean(snap.boss?.active && snap.boss.encounterId === 'boss_route01');
    const warningScale = snap.warningScale ?? (snap.relicSummaries.some(item => item.id === 'analog_watch') ? 1.14 : 1);
    this.bossRig?.sync(isRoute01 ? snap.boss : null, t, visualDt, warningScale);
    this.v2EncountersRig?.syncEncounter(isRoute01 ? null : snap.boss, t, warningScale);
    this.v2EncountersRig?.syncMechanics(snap, t);
    const roadSpeed = snap.boss || !snap.elapsed ? 12.6 : snap.scrollDistance / snap.elapsed;
    this.specialEnemies?.sync(snap.enemies, t, this.fx?.enemyHits, roadSpeed);
    this.afterimages?.sync(snap.afterimages, t, snap.startingSquadId);
    this.turretPool?.sync(snap.turrets, t, snap.coreBuild ? this.activeActId : 'act1');
    this.gatePool?.sync(snap.gates, t);
    this.propPools?.sync(snap.props, t, snap.scrollDistance);
    this.spiderPool?.sync(snap.enemies, snap.elapsed, this.fx?.enemyHits, snap.playerX,
      snap.arcConduits.some(c => c.state === 'active'));
    this.scorchPool?.update(visualDt, scrollDelta);
    this.targetBrackets?.sync(snap);
    const boss = snap.boss;
    if (boss?.bossKind === 'omni99' && boss.masterSwitch?.active) {
      this.fx?.clearOmniRingBurstFx();
    }
    const bossCombatActive = Boolean(boss?.active && typeof boss.phase === 'number');
    const warning = Boolean(bossCombatActive && (boss!.railTelegraphLane != null ||
      boss!.ringAttack?.phase === 'charging' ||
      snap.arcConduits.some(c => c.state === 'warning') || snap.stormZones.some(z => !z.struck) ||
      snap.ballLightnings.length || boss!.eliteState?.telegraphProgress != null));
    this.fx?.setSceneAct?.(this.activeActId);
    const armorDetached = this.fx?.syncDamageSnapshots?.(snap.enemies, snap.boss) ?? 0;
    if (armorDetached > 0) {
      this.impactPunch = Math.max(this.impactPunch, 0.44);
      this.audio?.playHitmarker?.('armor_break');
    }
    this.fx?.update(visualDt, snap.projectiles, this.camera.position, warning, scrollDelta);
    const landedDebris = this.fx?.drainDebrisLandings?.();
    if (landedDebris && landedDebris.length > 0) {
      for (const hit of landedDebris) {
        this.audio?.playDebrisClink?.(hit.x, hit.heavy);
      }
    }
  }

  /** 战损与收获牌均优先落在靠屏幕中轴内侧空位，避免竖屏右道压住队长标记，双牌并存时自动纵向错开。 */
  private projectSquadChips(playerX: number, hasDamage = false, hasNearGate = false) {
    const p = this.squadPoint.set(playerX, 2.05, PLAYER_Z).project(this.camera);
    const width = this.lastViewportW;
    const height = this.lastViewportH;
    const px = (p.x + 1) * width * 0.5;
    const inward = p.x > 0 ? -1 : 1;
    const offset = Math.min(138, width * 0.34) * inward;
    const damageX = THREE.MathUtils.clamp(px + offset, 84, width - 84);
    // 收获牌单独出现时也落向内侧空道；与战损同帧时若外侧有余量则分列，否则稳妥上移避让。
    const rewardX = hasDamage
      ? THREE.MathUtils.clamp(px - offset * 0.65, 111, width - 111)
      : THREE.MathUtils.clamp(px + offset, 111, width - 111);
    const rawY = Math.round((1 - p.y) * height * 0.5);
    const y = hasNearGate ? Math.max(Math.round(height * 0.56), rawY) : rawY;
    const style = this.container.style;
    style.setProperty('--damage-x', Math.round(damageX) + 'px');
    style.setProperty('--damage-y', y + 'px');
    style.setProperty('--reward-x', Math.round(rewardX) + 'px');
    style.setProperty('--reward-lift', hasDamage && Math.abs(rewardX - damageX) < 192 ? '106px' : '24px');
  }

  /** 遮罩暂停渲染循环期间，调试单步/开关操作仍可即时刷新单帧静帧预览而不重启 60fps 空转。 */
  private renderPausedPreviewFrame(): void {
    if (!this.renderingPaused || this.disposed) return;
    this.renderFrame(performance.now(), 0);
  }

  /** 遮罩只控制渲染循环，战斗暂停、选择协议和结算仍由模拟器管理。 */
  setRenderingPaused(paused: boolean): void {
    if (this.disposed || this.renderingPaused === paused) return;
    this.renderingPaused = paused;
    if (paused) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.activeRafCount = 0;
      return;
    }
    this.lastRafMs = -1;
    this.animate();
  }

  private animate(): void {
    if (this.disposed || this.renderingPaused) return;
    this.activeRafCount = 1;
    this.rafId = requestAnimationFrame(this.animate);
    this.syncViewportSize();

    const frameStart = performance.now();
    const rawMs = this.lastRafMs >= 0 ? Math.max(0, frameStart - this.lastRafMs) : 16.67;
    this.lastRafMs = frameStart;
    this.renderFrame(frameStart, rawMs);
  }

  private renderFrame(frameStart: number, rawMs: number): void {
    // 透传真实 rawSec 给固定步长引擎，由 M1CoreSimulation.step 区分低帧率补步（<=0.35s）与切后台恢复（>0.35s）
    const stepDt = rawMs / 1000;
    const dt = Math.min(0.05, rawMs / 1000);

    let snap = this.sim.getSnapshot();
    const visualScale = snap.status === 'playing' ? snap.debugTimeScale : 1;
    const visualDt = Math.min(0.08, dt * visualScale);
    if (this.debugOpts.animPlaying) {
      this.simTime += visualDt;
      snap = this.advanceSimulationStep(stepDt);
      this.impactPunch = Math.max(0, this.impactPunch - visualDt * 5.2);
      this.fovKick = Math.max(0, this.fovKick - visualDt * 13.0);
    }

    const t = this.simTime;
    for (const u of this.animatedUniforms) {
      u.value = t;
    }
    this.floorUniforms.uScrollZ.value = snap.scrollDistance;

    // 同步全部 3D 动态世界实体
    const scrollDelta = Math.max(0, snap.scrollDistance - this.lastScrollDist);
    this.lastScrollDist = snap.scrollDistance;
    this.corridorProgress = snap.status === 'ready' || snap.elapsed === 0 ? 0 :
      THREE.MathUtils.damp(this.corridorProgress, THREE.MathUtils.clamp(snap.progress, 0, 1), 4, visualDt);
    const pressure = corridorPressure(this.corridorProgress);
    if (this.actBiomeRig) {
      this.actBiomeRig.update(snap.scrollDistance, t, snap.liberationBlend, this.corridorProgress);
    } else {
      this.corridorRig.update(snap.scrollDistance, pressure);
    }
    const atHome = snap.status === 'ready';
    const reduced = this.reducedMotion?.matches || this.lastAudioSettings.ecoMode;
    const critical = snap.status === 'playing' ? criticalLevel(snap.troopCount) : 0;
    const pulse = reduced ? 0.6 : 0.5 + Math.sin(t * (3.6 + critical * 1.6)) * 0.5;
    if (!atHome && snap.progress >= 0.7) this.audio.preloadBossAssets();
    const boss = snap.boss;
    this.audio.setDramaticSilence(snap.stageId === '3-3' && Boolean(
      (boss?.metaPlaque?.active && !boss.metaPlaque.shattered) ||
      (boss?.masterSwitch?.active && !boss.masterSwitch.pulled)
    ));
    this.audio.updateCriticalLevel(critical);
    const aspect = this.camera.aspect;
    const isPortrait = aspect < 0.78;
    const baseY = isPortrait ? 6.55 : 6.15;
    const baseZ = isPortrait ? 15.2 : 15.0;
    const baseLookZ = isPortrait ? -10.5 : -15.5;
    const homeLookY = isPortrait ? 0 : -1.55;
    const baseFov = this.computeResponsiveFov(aspect);
    let lean = snap.playerTilt;
    let boost = snap.dashFlash;
    this.squadRig.group.position.z = 0;
    if (atHome) {
      // 将按钮区上沿反投影到路面，给最后排滑板留出空间。实战恢复引擎坐标。
      const pitch = Math.atan2(baseY - homeLookY, baseZ - baseLookZ);
      const fov = THREE.MathUtils.degToRad(baseFov);
      const ray = pitch + Math.atan((2 * this.homeBottom - 1) * Math.tan(fov / 2));
      const rearZ = baseZ - baseY / Math.tan(Math.max(0.26, ray));
      this.squadRig.group.position.z = Math.min(0, rearZ - 3.25);
      lean = this.advanceHomeSlide(dt, reduced);
      this.advanceHomeFire(frameStart);
      const entry = Math.max(0, 1 - (t - this.homeEntryAt) / 0.54);
      boost = reduced ? 0 : Math.max(this.homeSlideBoost, Math.min(1, Math.abs(lean) * 2 + entry));
      if (!reduced && frameStart - this.lastRadioMs < 640) {
        const response = Math.sin((frameStart - this.lastRadioMs) / 640 * Math.PI);
        if (this.startingSquadId === 'couriers') lean += 0.18 * response;
        else if (this.startingSquadId === 'engineers') boost = Math.max(boost, 0.48 * response);
      }
    } else {
      this.endHomeDrive();
      this.homeVelocity = this.homeSlideBoost = 0;
    }
    const activeX = atHome ? this.homeX : snap.playerX;
    this.squadRig.sync(
      t,
      activeX,
      lean,
      snap.formation.soldiers,
      snap.formation.mechs > 0,
      this.motion.primary,
      snap.status === 'playing',
      snap.protectionRatio,
      snap.startingSquadId,
      boost,
      snap.damageFlash,
      visualDt,
      snap.protectionKind,
      critical,
      pulse,
      snap.aegisCharges,
      Boolean(reduced),
    );
    this.homeDiorama.group.visible = atHome;
    this.combatGroup.visible = !atHome;
    if (atHome) {
      this.homeDiorama.update(frameStart / 1000, this.activeActId, this.homeX,
        PLAYER_Z + this.squadRig.group.position.z, boost);
    } else {
      this.syncCombatWorld(snap, t, visualDt, scrollDelta);
    }

    // 远端血曜石监视巨球仅在 1-3 主脑核心枢纽显示并在 ROUTE-01 降轨后隐藏
    const bossDocked = Boolean(snap.boss?.active && snap.boss.entryProgress > 0.45) || snap.liberationBlend > 0.4;
    this.watcherGroup.visible = this.actBiomeRig === null && !bossDocked;
    const bossSpinBoost = snap.bossAlarm > 0 ? 2.6 : 1 + pressure * 1.42;
    this.watcherGroup.scale.setScalar(1 + .18 * pressure);
    this.watcherGroup.position.set(0, 8.75, -46 + pressure * 12);
    this.watcherRings.forEach((ring, idx) => {
      ring.rotation.z += dt * bossSpinBoost * (idx % 2 === 0 ? 0.36 : -0.28);
      ring.rotation.x += dt * bossSpinBoost * (idx === 1 ? 0.16 : -0.1);
    });

    // 动态环境光照：Boss 战猩红警报频闪 + OMNI Ω 第四阶段绯金奇点裂变天幕 + 解放终结 3.0 秒金色斜射暖阳！
    const lib = snap.liberationBlend;
    const omegaAwakened =
      snap.boss?.active &&
      snap.boss.bossKind === 'omni99' &&
      (snap.boss.phase === 'to_phase4' || snap.boss.phase === 4);
    const omegaBlend = omegaAwakened
      ? (snap.boss!.phase === 'to_phase4' ? snap.boss!.phaseProgress : snap.boss!.omniOmega?.enraged ? 1.0 : 0.82) * (1 - lib)
      : 0;
    const phaseFlashGlow = (snap.boss?.phaseTransitionFlash ?? 0) * (1 - lib);
    this.keyLight.color
      .copy(this.keyCoolColor)
      .lerp(this.warningLight, Math.min(1, 0.26 * pressure + omegaBlend * 0.56 + phaseFlashGlow * 0.35))
      .lerp(this.keyWarmColor, lib);
    this.keyLight.intensity = THREE.MathUtils.lerp(2.4 + omegaBlend * 0.55 + phaseFlashGlow * 0.7, 3.65, lib);
    this.hemiLight.color.copy(this.hemiCoolColor).lerp(this.warningLight, omegaBlend * 0.38).lerp(this.hemiWarmColor, lib);
    this.hemiLight.groundColor.set(omegaBlend > 0.25 ? '#4c2638' : this.actBiomeRig ? '#829bb6' : '#070b12');
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.actBiomeRig ? 1.25 : 0.48, 0.94, lib);
    if (this.scene.fog instanceof THREE.Fog) {
      const heat = Math.min(1, pressure * (1 - lib) + omegaBlend * 0.35);
      this.scene.fog.near = 34 - heat * 6;
      this.scene.fog.far = 78 - heat * 12;
      this.floorUniforms.uFogNear.value = 36 - heat * 6;
      this.floorUniforms.uFogFar.value = 74 - heat * 12;
      this.scene.fog.color
        .copy(this.fogCoolColor)
        .lerp(this.warningLight, Math.min(0.65, 0.12 * heat + omegaBlend * 0.36))
        .lerp(this.fogWarmColor, lib);
      this.floorUniforms.uFogColor.value.copy(this.scene.fog.color);
      this.floorUniforms.uLiberationWarmth.value = lib;
      this.squadRig.setEnvironment(lib, this.scene.fog.color, t);
      this.mechRig?.setEnvironment(lib, this.scene.fog.color, t);
      this.specialEnemies?.setEnvironment(lib, this.scene.fog.color, t);
      this.spiderPool?.setEnvironment(lib, this.scene.fog.color, t);
      this.bossRig?.setEnvironment(lib, this.scene.fog.color, t);
      this.v2EncountersRig?.setEnvironment(lib, this.scene.fog.color, t);
    }
    const alarmPulse = snap.bossAlarm > 0 ? 0.55 + 0.45 * Math.sin(t * 5.8) : 0;
    this.watcherPointLight.intensity = this.actBiomeRig ? 0 : lib > 0.1 ? 22 * (1 - lib) : 22 + alarmPulse * 14;

    this.muzzleBounceLight.position.x = activeX;
    this.muzzleBounceLight.intensity = 2.4 + Math.max(this.motion.primary, this.motion.mech) * 4.4;

    // 视觉触感第 1 层 + ROUTE-01 三阶段与解放终结实时电影运镜（零黑屏！）
    const kick = reduced ? 0 : this.motion.strength * cameraImpulse(this.motion.age);
    const shakeX = kick * this.motion.direction * 0.24;
    const shakeY = kick * 0.11;
    const shakeRoll = kick * this.motion.direction * 0.012;

    const cinePhase =
      snap.boss?.active &&
      (snap.boss.phase === 'entering' ||
        snap.boss.phase === 'to_phase2' ||
        snap.boss.phase === 'to_phase3' ||
        snap.boss.phase === 'to_phase4' ||
        snap.boss.phase === 'liberating');
    const cineZoom = cinePhase
      ? Math.sin(snap.boss!.phaseProgress * Math.PI) *
        (snap.boss!.phase === 'liberating' ? 0.72 : snap.boss!.phase === 'to_phase4' ? 0.95 : 0.88)
      : 0;

    const rewardImpulse = snap.status === 'playing' ? this.motion.rewardImpulse(frameStart, reduced) : 0;
    const targetFov = baseFov + (reduced ? 0 : this.fovKick + kick * 1.35 - rewardImpulse * 1.15) - cineZoom * 5.0;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const followX = atHome && reduced ? 0 : activeX;
    const camX = THREE.MathUtils.lerp(followX * (atHome ? 0.12 : 0.14), 0, cineZoom) + shakeX;
    const camY = baseY - cineZoom * 0.95 + shakeY;
    const camZ = baseZ - cineZoom * 3.2 + kick * 0.25;
    this.camera.position.set(camX, camY, camZ);

    const lookX = THREE.MathUtils.lerp(followX * (atHome ? 0.06 : 0.08), 0, cineZoom) + shakeX * 0.35;
    const lookY = THREE.MathUtils.lerp(atHome ? homeLookY : isPortrait ? 1.42 : 1.75, 2.65, cineZoom);
    const lookZ = THREE.MathUtils.lerp(baseLookZ, snap.boss?.z ?? -12.6, cineZoom);
    this.camera.lookAt(lookX, lookY, lookZ);
    this.camera.rotation.z += shakeRoll + lean * (atHome ? 0.014 : 0.016);

    // 视觉触感第 3 层：色散脉冲 + 受伤红边 + Boss 警报压迫 + 3 秒暖阳解放调色！
    this.gradePass.uniforms.uImpactPunch!.value = reduced ? 0 : Math.max(this.impactPunch * 0.52, snap.dashFlash * 0.32, cineZoom * 0.48);
    const fb = snap.latestDamageFeedback;
    this.gradePass.uniforms.uDamageImpulse!.value = snap.damageFlash * (fb?.kind === 'light_loss' ? 0.55 : 1);
    this.gradePass.uniforms.uDamageDirection!.value = fb?.direction ?? 0;
    this.gradePass.uniforms.uRewardImpulse!.value = rewardImpulse;
    this.gradePass.uniforms.uRewardTone!.value = this.motion.rewardTone;
    this.gradePass.uniforms.uCriticalLevel!.value = critical;
    this.gradePass.uniforms.uCriticalPulse!.value = pulse;
    this.gradePass.uniforms.uProtection!.value = snap.protectionRatio;
    this.gradePass.uniforms.uBossAlarm!.value = alarmPulse;
    this.gradePass.uniforms.uLiberationWarmth!.value = lib;
    this.gradePass.uniforms.uTempleDawn.value = this.activeLightingStageId === '3-3' ? lib : 0;
    const ocGlow = snap.overclockTimer > 0 ? 0.65 + Math.sin(t * 10) * 0.2 : 0;
    const burstGlow = snap.overcontrolBurstTimer > 0 ? 0.9 + Math.sin(t * 14) * 0.16 : 0;
    this.gradePass.uniforms.uOverclockGlow!.value = Math.max(ocGlow, burstGlow, snap.dashFlash * 0.9);

    this.renderer.info.reset();
    this.composer.render();
    const rain = this.actBiomeRig?.rain;
    if (rain?.visible) {
      const clear = this.renderer.autoClear;
      const layers = this.camera.layers.mask;
      try {
        this.renderer.autoClear = false;
        this.camera.layers.mask = rain.layers.mask;
        this.renderer.render(rain, this.camera);
      } finally {
        this.camera.layers.mask = layers;
        this.renderer.autoClear = clear;
      }
    }
    if (this.debugOpts.animPlaying) {
      this.motion.afterRender(visualDt);
      if (!atHome) this.fx?.afterRender(visualDt);
    }
    const reward = this.motion.currentReward(frameStart, snap.status !== 'playing');
    if (reward !== this.displayedReward) {
      this.displayedReward = reward;
      this.callbacks.onReward?.(reward);
    }
    const damageActive = Boolean(fb && frameStart <= this.damageAnchorUntil);
    if (snap.status === 'playing' && (reward || damageActive)) {
      const gateNear = snap.gates.some((g) => !g.consumed && g.z > -14 && g.z < 2.2);
      this.projectSquadChips(snap.playerX, damageActive, gateNear);
    }
    if (!this.firstRenderDone) {
      this.firstRenderDone = true;
      this.firstRenderPerfMs = Number(performance.now().toFixed(1));
      this.callbacks.onFirstRender?.();
    }

    // 实战态以 ~15Hz 节流同步 HUD（3-3 物理总闸拉动期保持每帧同步以获得跟手反馈）
    this.hudSyncAccum += dt;
    const shouldPushHud =
      snap.status === 'playing'
        ? this.hudSyncAccum >= 0.065 || Boolean(snap.boss?.masterSwitch?.active)
        : this.lastSyncedNonPlayingStatus !== snap.status;
    if (shouldPushHud) {
      this.hudSyncAccum = 0;
      this.lastSyncedNonPlayingStatus = snap.status === 'playing' ? null : snap.status;
      this.callbacks.onHudUpdate?.(snap);
      if (this.callbacks.onSquadBubble) {
        const now = performance.now();
        const gateNear = snap.gates.some((g) => !g.consumed && g.z > -22 && g.z < 4);
        if (this.activeBubble && this.activeBubble.untilMs > now && snap.status === 'playing' && !gateNear && !snap.boss?.active) {
          const formationCenterX = Math.max(-1.68, Math.min(1.68, snap.playerX));
          const pv = new THREE.Vector3(formationCenterX, 2.62, 1.35).project(this.camera);
          const rawXPct = (pv.x * 0.5 + 0.5) * 100;
          // 气泡严格锁在屏幕安全区 [37%, 63%] 永不裁切出屏，同时小尖角精确指向老周头顶！
          const xPct = Math.max(37, Math.min(63, rawXPct));
          const tailPct = Math.max(16, Math.min(84, 50 + (rawXPct - xPct) * 1.55));
          const yPct = Math.max(30, Math.min(66, (-pv.y * 0.5 + 0.5) * 100));
          this.callbacks.onSquadBubble({
            id: this.activeBubble.id,
            speaker: this.activeBubble.speaker,
            speakerLabel: this.activeBubble.speakerLabel,
            text: this.activeBubble.text,
            xPct,
            yPct,
            tailPct,
          });
        } else {
          if (this.activeBubble) this.activeBubble = null;
          this.callbacks.onSquadBubble(null);
        }
      }
    }

    this.frameMsSmooth += (rawMs - this.frameMsSmooth) * 0.2;
    this.fpsFrames += 1;
    this.fpsAccumMs += rawMs;
    if (this.fpsAccumMs >= 400) {
      const fps = (this.fpsFrames * 1000) / Math.max(1, this.fpsAccumMs);
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;
      if (this.callbacks.metricsNeeded?.() === false) return;
      this.callbacks.onMetrics?.({
        fps,
        frameMs: this.frameMsSmooth,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        width: this.lastViewportW,
        height: this.lastViewportH,
        dpr: this.lastViewportDpr,
        renderPools: this.collectRenderPoolStats(),
      });
    }
  }

  dispose(): void {
    this.endHomeDrive();
    this.disposed = true;
    this.activeRafCount = 0;
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      const w = window as unknown as Record<string, unknown>;
      if (w.__OVERCONTROL_DEV__ === this) delete w.__OVERCONTROL_DEV__;
    }
    if (this.combatWarmupTimer) {
      window.clearTimeout(this.combatWarmupTimer);
      this.combatWarmupTimer = 0;
    }
    cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    this.removeAllTrackedListeners();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.audio.dispose();
    this.disposeWorld();
    this.keyLight.shadow.dispose();
    this.composer.passes.forEach(pass => pass.dispose());
    this.composer.dispose();
    this.renderer.dispose();
    if (dom.parentNode) dom.parentNode.removeChild(dom);
  }

  private disposeWorld(): void {
    this.homeDiorama.dispose();
    this.squadRig.dispose();
    this.mechRig?.dispose();
    this.bossRig?.dispose();
    this.v2EncountersRig?.dispose();
    if (this.actBiomeRig) {
      this.scene.remove(this.actBiomeRig.group);
      this.actBiomeRig.dispose();
      this.actBiomeRig = null;
    }
    this.specialEnemies?.dispose();
    this.afterimages?.dispose();
    this.turretPool?.dispose();
    this.gatePool?.dispose();
    this.targetBrackets?.dispose();
    this.propPools?.dispose();
    this.spiderPool?.dispose();
    this.scorchPool?.dispose();
    this.mistRig.dispose();
    this.fx?.dispose();
    this.hd2d.dispose();
    this.mats.dispose();
    this.skyTex.dispose();
    this.extraDisposables.forEach((d) => d.dispose());
  }
}
