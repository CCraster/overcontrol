import { restoreOvercontrolRun } from '../engine/run/overcontrolRun';
import {
  ACTS,
  ALL_RELIC_MAP,
  FORMAL_WEAPON_MAP,
  WORKSHOP_UPGRADE_CONFIGS,
  WORKSHOP_UPGRADE_MAP,
  type ActId,
  type ActCarryOverSupply,
  type CombatIntensity,
  type WorkshopUpgradeId,
  type RunMode,
  PLAYABLE_SQUAD_CONFIGS,
  STAGES,
  STAGE_MAP,
  type ExtendedRelicId,
  type ExtendedWeaponId,
  type WeaponModuleId,
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type StageId,
  type StageRank,
  type UltimateModId,
} from '../content/campaign';
import { createDailyBreachDefinition, formatUtcDateKey } from '../campaign/dailyChallenge';
import {
  advanceCampaignProgressionAfterVictory,
  createFreshCampaignProgression,
  reconcileCampaignWorkshop,
  type CampaignProgressionSaveV1,
} from '../campaign/progression';
import { sanitizeCampaignProgressionSave } from '../campaign/checkpoint';
import type { M1Snapshot } from '../engine/m1Prototype';
import { SQUADS } from '../content/squads';
import type { DomainId, SquadId } from '../content/types';

export interface PlayerSettings {
  bgmVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  hapticsEnabled: boolean;
  ecoMode: boolean;
}

export interface SaveDataV1 {
  version: 1;
  liberatedDomains: DomainId[];
  unlockedSquads: SquadId[];
  selectedSquadId: SquadId;
  bestKills: number;
  totalRuns: number;
  settings: PlayerSettings;
}

export interface StageRecordV2 {
  cleared: boolean;
  /** 历史 V1 迁移记录缺少独立评级时保持 null，绝不伪造 S/A/B */
  bestRank: StageRank | null;
  bestScore: number;
  bestTimeSec: number | null;
  highestAscensionCleared: 0 | 1 | 2 | 3 | 4 | 5;
  legacyMigrated?: boolean;
}

export interface DailyRecordV2 {
  challengeId: string;
  dateUtc: string;
  stageId: StageId;
  bestScore: number;
  bestRank: StageRank;
  bestTimeSec: number;
}

export interface CampaignFlagsV2 {
  workshopUnlocked?: boolean;
  act1TrialUnlocked?: boolean;
  act1TrialBestNodes?: number;
  act1TrialClears?: number;
  patchSystemUnlocked: boolean;
  endgameModesUnlocked: boolean;
  overcontrolRunBestNodes: number;
  overcontrolRunClears: number;
  highestAscensionUnlocked: 0 | 1 | 2 | 3 | 4 | 5;
  storyIntroSeen?: boolean;
  migratedFromV1?: boolean;
}

type RunAuth = { runId: string; generation: number; authToken: string };

function parseRunAuth(raw: unknown): RunAuth | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('连闯授权结构无效');
  const auth = raw as Partial<RunAuth>;
  if (
    typeof auth.runId !== 'string' ||
    !auth.runId.trim() ||
    typeof auth.generation !== 'number' ||
    !Number.isSafeInteger(auth.generation) ||
    auth.generation < 0 ||
    typeof auth.authToken !== 'string' ||
    !auth.authToken.trim()
  )
    throw new Error('连闯授权信息无效');
  return { runId: auth.runId, generation: auth.generation, authToken: auth.authToken };
}

function sameRunAuth(a: RunAuth | null | undefined, b: RunAuth | null | undefined) {
  return a?.runId === b?.runId && a?.generation === b?.generation && a?.authToken === b?.authToken;
}

export interface CampaignSaveV2 {
  activeRunAuth?: RunAuth | null;
  saveRevision?: number;
  /** 创建、放弃连闯时递增，独立于主档修订号和单轮节点修订号。 */
  runGeneration: number;
  abandonedRunIds?: string[];
  version: 2;
  offlineScrap: number;
  workshopLevels: Partial<Record<WorkshopUpgradeId, number>>;
  workshopDisabledIds: WorkshopUpgradeId[];
  actCarryOver: Partial<Record<ActId, ActCarryOverSupply>>;
  /** M3 方案 B 九关战役连续继承进度（独立于全城越权、每日异常、Patch 进阶与裸装重打） */
  campaignProgress?: CampaignProgressionSaveV1 | null;
  completedStages: StageId[];
  unlockedStages: StageId[];
  stageRecords: Partial<Record<StageId, StageRecordV2>>;
  /** Patch Lv.1–5 进阶模式独立战绩，绝不污染标准战役最佳分/评级 */
  ascensionRecords?: Partial<Record<StageId, StageRecordV2>>;
  unlockedSquads: PlayableSquadId[];
  selectedSquadId: PlayableSquadId;
  selectedStageId: StageId;
  selectedAscensionLevel: 0 | 1 | 2 | 3 | 4 | 5;
  /** 首页与调度中枢共享的作战强度档位（standard / overclock），默认标准反攻 */
  selectedCombatIntensity?: CombatIntensity;
  campaignFlags: CampaignFlagsV2;
  dailyRecords: DailyRecordV2[];
  achievements: string[];
  settledRunIds: string[];
  settings: PlayerSettings;
  totalRuns: number;
  bestKills: number;
}

/** 全城越权跨幕连闯（Overcontrol Run）独立断点续玩存档（严禁与标准战役和 Debug 混写） */
export interface OvercontrolRunNodeChoice {
  nodeIndex: number;
  actId: 'act1' | 'act2' | 'act3';
  stageId: StageId;
  label: string;
  riskTag: string;
  rewardTag: string;
  isBossNode: boolean;
}

export interface OmniBehaviorProfile {
  leftLaneRatio: number;
  turretKillsRatio: number;
  dashCount: number;
  gatesFlipped: number;
  friendlyFireKills: number;
  damageTaken: number;
}

export interface OvercontrolRunSave {
  version: 1;
  /** 每次节点或幕间操作递增，旧断点从 0 开始。 */
  revision?: number;
  /** 旧断点和引擎刚生成的路线尚未分配世代。 */
  runGeneration?: number;
  /** 仅用于本页未成功创建的连闯，补写前必须仍处于建局时的世代。 */
  baseRunGeneration?: number;
  runId: string;
  seed: number;
  rulesetVersion: string;
  contentVersion: string;
  squadId: PlayableSquadId;
  ascensionLevel: 0 | 1 | 2 | 3 | 4 | 5;
  trialActOnly?: 'act1';
  totalNodes?: 2 | 6;
  /** 从零开始，每幕先选精英路线，再进入幕底主脑。 */
  currentNodeIndex: number;
  phase: 'route_select' | 'in_battle' | 'intermission' | 'victory' | 'defeat';
  selectedRouteStageId: StageId;
  routeChoices: OvercontrolRunNodeChoice[];
  troops: number;
  aegisCharges: number;
  weaponId: ExtendedWeaponId;
  weaponModules?: WeaponModuleId[];
  coreBuild: 'missile_turrets' | 'courier_afterimage' | 'heavy_mech_flak' | null;
  synergyBuild: 'chain_overload' | 'twin_barrages' | 'aegis_overdrive' | null;
  ultimateMods: UltimateModId[];
  relicLevels: Partial<Record<ExtendedRelicId, number>>;
  activeTargetedPatches: OmniTargetedPatchId[];
  /** 最新一次 OMNI 市民异常行为分析报告 */
  latestAnalysisReport: {
    summaryLines: string[];
    deployedPatchId: OmniTargetedPatchId;
    canMitigate: boolean;
  } | null;
  behaviorAccum: OmniBehaviorProfile;
  totalScore: number;
  totalKills: number;
  totalElapsedSec: number;
  completedNodes: StageId[];
  updatedAtIso: string;
}

export const STORAGE_KEY = 'overcontrol.save.v1';
export const STORAGE_KEY_V2 = 'overcontrol.save.v2';
export const RUN_STORAGE_KEY_V2 = 'overcontrol.run.v2';
/** Debug 沙盒独立隔离键，绝不触碰正式战役或正式连闯存档（P0-01） */
export const DEBUG_MODE_STORAGE_KEY = 'overcontrol.dev.debug.v1';
export const DEBUG_RUN_STORAGE_KEY = 'overcontrol.debug.run.v1';
/** 旧版开发预览专用存档键，与正式 V2 存档彻底物理隔离（P1-15） */
export const LEGACY_DEV_STORAGE_KEY = 'overcontrol.legacy.dev.save.v1';

let runIdCounter = 0;
/** 每次正式出击生成全局唯一局次 ID，刷新页面绝不撞号，同局重复结算保持复用（P0-02） */
export function createUniqueRunId(prefix = 'sortie'): string {
  runIdCounter += 1;
  const gCrypto =
    typeof globalThis !== 'undefined'
      ? (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
      : undefined;
  if (gCrypto && typeof gCrypto.randomUUID === 'function') {
    return `${prefix}-${gCrypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${runIdCounter}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

const VALID_SQUAD_IDS = new Set<string>(SQUADS.map((s) => s.id));
const PLAYABLE_SQUAD_SET = new Set<PlayableSquadId>(PLAYABLE_SQUAD_CONFIGS.map((s) => s.id));
const VALID_STAGE_SET = new Set<StageId>(STAGES.map((s) => s.id));
const RANK_ORDER: Record<StageRank, number> = { B: 1, A: 2, S: 3 };

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function parseCounter(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function clampAscension(value: unknown): 0 | 1 | 2 | 3 | 4 | 5 {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(5, Math.floor(value))) as 0 | 1 | 2 | 3 | 4 | 5;
}

export function isValidSquadId(value: unknown): value is SquadId {
  return typeof value === 'string' && VALID_SQUAD_IDS.has(value);
}

export function isPlayableSquadId(value: unknown): value is PlayableSquadId {
  return typeof value === 'string' && PLAYABLE_SQUAD_SET.has(value as PlayableSquadId);
}

export function isValidStageId(value: unknown): value is StageId {
  return typeof value === 'string' && VALID_STAGE_SET.has(value as StageId);
}

export function createDefaultSave(): SaveDataV1 {
  return {
    version: 1,
    liberatedDomains: [],
    unlockedSquads: ['engineers'],
    selectedSquadId: 'engineers',
    bestKills: 0,
    totalRuns: 0,
    settings: {
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    },
  };
}

export function parseSaveData(raw: unknown): SaveDataV1 {
  const fallback = createDefaultSave();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<SaveDataV1>;

  const liberatedDomains = Array.isArray(obj.liberatedDomains)
    ? Array.from(new Set(obj.liberatedDomains.filter((v): v is DomainId => typeof v === 'string' && v.startsWith('domain-'))))
    : [];

  const unlockedSet = new Set<SquadId>(['engineers']);
  if (Array.isArray(obj.unlockedSquads)) {
    for (const s of obj.unlockedSquads) {
      if (isValidSquadId(s)) unlockedSet.add(s);
    }
  }
  const unlockedSquads = Array.from(unlockedSet);
  const selectedSquadId: SquadId =
    isValidSquadId(obj.selectedSquadId) && unlockedSet.has(obj.selectedSquadId)
      ? obj.selectedSquadId
      : 'engineers';

  const s = (obj.settings ?? {}) as Partial<PlayerSettings>;
  return {
    version: 1,
    liberatedDomains,
    unlockedSquads,
    selectedSquadId,
    bestKills: typeof obj.bestKills === 'number' && Number.isFinite(obj.bestKills) ? Math.max(0, Math.floor(obj.bestKills)) : 0,
    totalRuns: typeof obj.totalRuns === 'number' && Number.isFinite(obj.totalRuns) ? Math.max(0, Math.floor(obj.totalRuns)) : 0,
    settings: {
      bgmVolume: clamp01(s.bgmVolume, fallback.settings.bgmVolume),
      sfxVolume: clamp01(s.sfxVolume, fallback.settings.sfxVolume),
      voiceVolume: clamp01(s.voiceVolume, fallback.settings.voiceVolume),
      hapticsEnabled: typeof s.hapticsEnabled === 'boolean' ? s.hapticsEnabled : fallback.settings.hapticsEnabled,
      ecoMode: typeof s.ecoMode === 'boolean' ? s.ecoMode : fallback.settings.ecoMode,
    },
  };
}

export function loadSaveData(storageKey: string = STORAGE_KEY): SaveDataV1 {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createDefaultSave();
    return parseSaveData(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

export function persistSaveData(data: SaveDataV1, storageKey: string = STORAGE_KEY): boolean {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// CampaignSaveV2：三幕九关战役、V1 无损幂等迁移、三小队与 runId 结算幂等（G4 / G10）
// ============================================================================

export function createDefaultCampaignSaveV2(): CampaignSaveV2 {
  const defV1 = createDefaultSave();
  return {
    version: 2,
    saveRevision: 0,
    runGeneration: 0,
    activeRunAuth: null,
    abandonedRunIds: [],
    offlineScrap: 0,
    workshopLevels: {},
    workshopDisabledIds: [],
    actCarryOver: {},
    campaignProgress: null,
    completedStages: [],
    unlockedStages: ['1-1'],
    stageRecords: {},
    ascensionRecords: {},
    unlockedSquads: ['engineers'],
    selectedSquadId: 'engineers',
    selectedStageId: '1-1',
    selectedAscensionLevel: 0,
    selectedCombatIntensity: 'standard',
    campaignFlags: {
      workshopUnlocked: false,
      act1TrialUnlocked: false,
      patchSystemUnlocked: false,
      endgameModesUnlocked: false,
      act1TrialBestNodes: 0,
      act1TrialClears: 0,
      overcontrolRunBestNodes: 0,
      overcontrolRunClears: 0,
      highestAscensionUnlocked: 0,
      storyIntroSeen: false,
    },
    dailyRecords: [],
    achievements: [],
    settledRunIds: [],
    settings: { ...defV1.settings },
    totalRuns: 0,
    bestKills: 0,
  };
}

/** 计算当前合法最远可推进关卡 */
export function resolveFurthestUnlockedStage(unlockedStages: readonly StageId[]): StageId {
  let latest: StageId = '1-1';
  for (const st of STAGES) {
    if (unlockedStages.includes(st.id)) latest = st.id;
  }
  return latest;
}

/**
 * 清洗已完成关卡列表为从 1-1 起步的严格合法连通前缀（P0-01）：
 * 禁止跳过前置关卡直接记录 3-3 并凭空开放终局。
 */
export function sanitizeLegalCompletedStages(rawCompleted: readonly StageId[]): StageId[] {
  const rawSet = new Set<StageId>(rawCompleted);
  const legal: StageId[] = [];
  for (const st of STAGES) {
    if (!rawSet.has(st.id)) break;
    legal.push(st.id);
  }
  return legal;
}

/** 根据已完成关卡重建合法的已解锁关卡集合（绝不允许非法跨关解锁） */
export function computeLegalUnlockedStages(completedStages: readonly StageId[]): StageId[] {
  const legalCompleted = sanitizeLegalCompletedStages(completedStages);
  const unlocked = new Set<StageId>(['1-1']);
  for (const id of legalCompleted) {
    unlocked.add(id);
    const nextId = STAGE_MAP[id].nextStageId;
    if (nextId) unlocked.add(nextId);
  }
  return STAGES.map((s) => s.id).filter((id) => unlocked.has(id));
}

/**
 * V1 -> V2 无损幂等迁移（严格遵循 Codex 8.3 硬规则）：
 * - 已正常通关 V1 1-3（liberatedDomains 含 domain-01-logistics 或合法拥有 couriers）-> 认可第一幕完成，开放 2-1 及阿驰；
 * - 历史完成关绝不伪造 S/A/B 评级（bestRank: null, legacyMigrated: true）；
 * - 绝不依据不存在的旧版第二幕数据赠送凌工或终局解锁！
 */
export function migrateV1ToV2(v1Raw: SaveDataV1): CampaignSaveV2 {
  const v1 = parseSaveData(v1Raw);
  const base = createDefaultCampaignSaveV2();
  const clearedAct1 = v1.liberatedDomains.includes('domain-01-logistics');
  const unlockedSquads: PlayableSquadId[] = ['engineers'];
  if (clearedAct1 || v1.unlockedSquads.includes('couriers')) {
    unlockedSquads.push('couriers');
  }
  const completedStages: StageId[] = clearedAct1 ? ['1-1', '1-2', '1-3'] : [];
  const unlockedStages = computeLegalUnlockedStages(completedStages);
  const stageRecords: Partial<Record<StageId, StageRecordV2>> = {};
  if (clearedAct1) {
    for (const id of ['1-1', '1-2', '1-3'] as const) {
      stageRecords[id] = {
        cleared: true,
        bestRank: null,
        bestScore: 0,
        bestTimeSec: null,
        highestAscensionCleared: 0,
        legacyMigrated: true,
      };
    }
  }
  const selectedSquadId: PlayableSquadId =
    v1.selectedSquadId === 'couriers' && unlockedSquads.includes('couriers') ? 'couriers' : 'engineers';

  return {
    ...base,
    completedStages,
    unlockedStages,
    stageRecords,
    ascensionRecords: {},
    unlockedSquads,
    selectedSquadId,
    selectedStageId: resolveFurthestUnlockedStage(unlockedStages),
    campaignFlags: {
      ...base.campaignFlags,
      migratedFromV1: true,
      workshopUnlocked: clearedAct1,
      act1TrialUnlocked: clearedAct1,
    },
    settings: { ...v1.settings },
    totalRuns: v1.totalRuns,
    bestKills: v1.bestKills,
  };
}

/** 补给只能来自本幕已通关的非主脑关。按种类重建，避免跨类型字段混入开局。 */
function parseSupply(raw: unknown, actId: ActId, completedStages: readonly StageId[]): ActCarryOverSupply | null {
  if (!raw || typeof raw !== 'object') return null;
  const {
    fromStageId,
    actId: sourceAct,
    kind,
    title,
    badgeText,
    desc,
    bonusTroops,
    bonusAegis,
    relicId,
    weaponId,
  } = raw as Partial<ActCarryOverSupply>;
  if (
    sourceAct !== actId ||
    !isValidStageId(fromStageId) ||
    !completedStages.includes(fromStageId) ||
    STAGE_MAP[fromStageId].actId !== actId ||
    STAGE_MAP[fromStageId].isActBoss ||
    typeof title !== 'string' ||
    typeof badgeText !== 'string' ||
    typeof desc !== 'string'
  )
    return null;
  const base = { fromStageId, actId, title, badgeText, desc };
  if (kind === 'veterans' && bonusTroops === 3 && (bonusAegis === undefined || bonusAegis === 0 || bonusAegis === 1))
    return { ...base, kind, bonusTroops, bonusAegis };
  if (kind === 'relic' && typeof relicId === 'string' && Object.hasOwn(ALL_RELIC_MAP, relicId))
    return { ...base, kind, relicId };
  if (
    kind === 'weapon' &&
    typeof weaponId === 'string' &&
    (weaponId === 'overload_gatling' || Object.hasOwn(FORMAL_WEAPON_MAP, weaponId))
  )
    return { ...base, kind, weaponId };
  return null;
}

export function parseCampaignSaveV2(raw: unknown): CampaignSaveV2 {
  const fallback = createDefaultCampaignSaveV2();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<CampaignSaveV2>;
  if ((obj as { version?: number }).version === 1) {
    return migrateV1ToV2(parseSaveData(raw));
  }

  const rawCompleted = Array.isArray(obj.completedStages)
    ? Array.from(new Set(obj.completedStages.filter(isValidStageId)))
    : [];
  const completedStages = sanitizeLegalCompletedStages(rawCompleted);
  const unlockedStages = computeLegalUnlockedStages(completedStages);

  const offlineScrap =
    typeof obj.offlineScrap === 'number' && Number.isSafeInteger(obj.offlineScrap) ? Math.max(0, obj.offlineScrap) : 0;
  const workshopLevels: CampaignSaveV2['workshopLevels'] = {};
  const workshopDisabledIds: WorkshopUpgradeId[] = [];
  for (const { id, maxLevel, unlockedAfterStage } of WORKSHOP_UPGRADE_CONFIGS) {
    const level = obj.workshopLevels?.[id];
    if (
      !completedStages.includes(unlockedAfterStage) ||
      typeof level !== 'number' ||
      !Number.isInteger(level) ||
      level < 1
    )
      continue;
    workshopLevels[id] = Math.min(level, maxLevel);
    if (Array.isArray(obj.workshopDisabledIds) && obj.workshopDisabledIds.includes(id)) workshopDisabledIds.push(id);
  }
  const actCarryOver: CampaignSaveV2['actCarryOver'] = {};
  for (const { id } of ACTS) {
    const supply = parseSupply(obj.actCarryOver?.[id], id, completedStages);
    if (supply) actCarryOver[id] = supply;
  }

  const unlockedSet = new Set<PlayableSquadId>(['engineers']);
  // 严守合法解锁链：只有真正完成 1-3 / 2-3 或合法 V1 迁移记录才允许拥有阿驰 / 凌工
  const migratedV1 = Boolean(obj.campaignFlags?.migratedFromV1);
  if (
    completedStages.includes('1-3') ||
    (migratedV1 && Array.isArray(obj.unlockedSquads) && obj.unlockedSquads.includes('couriers'))
  ) {
    unlockedSet.add('couriers');
  }
  if (completedStages.includes('2-3')) unlockedSet.add('electricians');
  const unlockedSquads = PLAYABLE_SQUAD_CONFIGS.map((s) => s.id).filter((id) => unlockedSet.has(id));

  const selectedSquadId: PlayableSquadId =
    isPlayableSquadId(obj.selectedSquadId) && unlockedSet.has(obj.selectedSquadId)
      ? obj.selectedSquadId
      : 'engineers';

  const selectedStageId: StageId =
    isValidStageId(obj.selectedStageId) && unlockedStages.includes(obj.selectedStageId)
      ? obj.selectedStageId
      : resolveFurthestUnlockedStage(unlockedStages);

  const parseRecordMap = (
    source: Partial<Record<StageId, StageRecordV2>> | undefined,
    syncCompleted: boolean,
  ): Partial<Record<StageId, StageRecordV2>> => {
    const out: Partial<Record<StageId, StageRecordV2>> = {};
    if (!source || typeof source !== 'object') return out;
    for (const st of STAGES) {
      const rec = source[st.id];
      if (!rec || typeof rec !== 'object') continue;
      if (syncCompleted && !completedStages.includes(st.id)) continue;
      const validRank: StageRank | null =
        rec.bestRank === 'S' || rec.bestRank === 'A' || rec.bestRank === 'B' ? rec.bestRank : null;
      out[st.id] = {
        cleared: Boolean(rec.cleared || (syncCompleted && completedStages.includes(st.id))),
        bestRank: validRank,
        bestScore:
          typeof rec.bestScore === 'number' && Number.isFinite(rec.bestScore) ? Math.max(0, Math.floor(rec.bestScore)) : 0,
        bestTimeSec:
          typeof rec.bestTimeSec === 'number' && Number.isFinite(rec.bestTimeSec) && rec.bestTimeSec > 0
            ? Number(rec.bestTimeSec.toFixed(2))
            : null,
        highestAscensionCleared: clampAscension(rec.highestAscensionCleared),
        legacyMigrated: Boolean(rec.legacyMigrated),
      };
    }
    return out;
  };

  const stageRecords = parseRecordMap(obj.stageRecords, true);
  const ascensionRecords = parseRecordMap(obj.ascensionRecords, false);

  const rawFlags = (obj.campaignFlags ?? {}) as Partial<CampaignFlagsV2>;
  // 严格按合法完成关卡重算补丁与终局权限，绝不轻信被篡改或跨关写入的 flags（P0-01）
  const patchSystemUnlocked = Boolean(completedStages.includes('2-3') || completedStages.includes('3-3'));
  const endgameModesUnlocked = Boolean(completedStages.includes('3-3'));
  const maxAscUnlocked = patchSystemUnlocked ? Math.max(1, clampAscension(rawFlags.highestAscensionUnlocked)) : 0;

  const dailyRecords: DailyRecordV2[] = Array.isArray(obj.dailyRecords)
    ? obj.dailyRecords
        .filter(
          (r): r is DailyRecordV2 =>
            Boolean(r) &&
            typeof r.challengeId === 'string' &&
            typeof r.dateUtc === 'string' &&
            isValidStageId(r.stageId) &&
            (r.bestRank === 'S' || r.bestRank === 'A' || r.bestRank === 'B') &&
            typeof r.bestScore === 'number' &&
            Number.isFinite(r.bestScore),
        )
        .slice(-30)
    : [];

  const achievements = Array.isArray(obj.achievements)
    ? Array.from(new Set(obj.achievements.filter((a): a is string => typeof a === 'string'))).slice(0, 64)
    : [];
  const settledRunIds = Array.isArray(obj.settledRunIds)
    ? Array.from(new Set(obj.settledRunIds.filter((id): id is string => typeof id === 'string' && !!id.trim())))
    : [];

  const s = (obj.settings ?? {}) as Partial<PlayerSettings>;
  const selectedAscensionLevel = Math.min(clampAscension(obj.selectedAscensionLevel), maxAscUnlocked) as
    | 0
    | 1
    | 2
    | 3
    | 4
    | 5;
  const selectedCombatIntensity: CombatIntensity =
    obj.selectedCombatIntensity === 'overclock' ? 'overclock' : 'standard';
  const campaignProgress = sanitizeCampaignProgressionSave(obj.campaignProgress, unlockedStages, unlockedSquads);

  return {
    version: 2,
    saveRevision: parseCounter(obj.saveRevision),
    runGeneration: parseCounter(obj.runGeneration),
    activeRunAuth: parseRunAuth(obj.activeRunAuth),
    abandonedRunIds: normalizeAbandonedIds(obj.abandonedRunIds),
    offlineScrap,
    workshopLevels,
    workshopDisabledIds,
    actCarryOver,
    campaignProgress,
    completedStages,
    unlockedStages,
    stageRecords,
    ascensionRecords,
    unlockedSquads,
    selectedSquadId,
    selectedStageId,
    selectedAscensionLevel,
    selectedCombatIntensity,
    campaignFlags: {
      workshopUnlocked: completedStages.includes('1-1'),
      act1TrialUnlocked: completedStages.includes('1-3'),
      patchSystemUnlocked,
      endgameModesUnlocked,
      act1TrialBestNodes: parseCounter(rawFlags.act1TrialBestNodes),
      act1TrialClears: parseCounter(rawFlags.act1TrialClears),
      overcontrolRunBestNodes: parseCounter(rawFlags.overcontrolRunBestNodes),
      overcontrolRunClears: parseCounter(rawFlags.overcontrolRunClears),
      highestAscensionUnlocked: maxAscUnlocked as 0 | 1 | 2 | 3 | 4 | 5,
      storyIntroSeen: Boolean(rawFlags.storyIntroSeen),
      migratedFromV1: Boolean(rawFlags.migratedFromV1),
    },
    dailyRecords,
    achievements,
    settledRunIds,
    settings: {
      bgmVolume: clamp01(s.bgmVolume, fallback.settings.bgmVolume),
      sfxVolume: clamp01(s.sfxVolume, fallback.settings.sfxVolume),
      voiceVolume: clamp01(s.voiceVolume, fallback.settings.voiceVolume),
      hapticsEnabled: typeof s.hapticsEnabled === 'boolean' ? s.hapticsEnabled : fallback.settings.hapticsEnabled,
      ecoMode: typeof s.ecoMode === 'boolean' ? s.ecoMode : fallback.settings.ecoMode,
    },
    totalRuns: typeof obj.totalRuns === 'number' && Number.isFinite(obj.totalRuns) ? Math.max(0, Math.floor(obj.totalRuns)) : 0,
    bestKills: typeof obj.bestKills === 'number' && Number.isFinite(obj.bestKills) ? Math.max(0, Math.floor(obj.bestKills)) : 0,
  };
}

function normalizeAbandonedIds(ids?: string[]): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((id) => typeof id === 'string' && id.trim()).reverse())].slice(0, 64).reverse();
}

export type StorageReadResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'missing' }
  | { status: 'unavailable'; error: unknown }
  | { status: 'invalid'; error: unknown };

type ReadStorage = Pick<Storage, 'getItem'>;

function readStored<T>(key: string, parse: (data: unknown) => T, storage?: ReadStorage): StorageReadResult<T> {
  let raw: string | null;
  try {
    raw = (storage ?? window.localStorage).getItem(key);
  } catch (error) {
    return { status: 'unavailable', error };
  }
  if (raw === null) return { status: 'missing' };
  try {
    return { status: 'ok', value: parse(JSON.parse(raw)) };
  } catch (error) {
    return { status: 'invalid', error };
  }
}

export function readCampaignSaveV2Status(storageKey = STORAGE_KEY_V2, storage?: ReadStorage): StorageReadResult<CampaignSaveV2> {
  return readStored(storageKey, (raw) => {
    const data = raw as Partial<CampaignSaveV2> | null;
    // 先验证档案结构，避免宽容的旧档字段迁移把损坏主档变成可写空档。
    if (!data || data.version !== 2 || !Array.isArray(data.completedStages) ||
        !data.completedStages.every(isValidStageId) ||
        !data.campaignFlags || typeof data.campaignFlags !== 'object' || Array.isArray(data.campaignFlags) ||
        !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings) ||
        [data.saveRevision, data.runGeneration, data.offlineScrap].some(v => v !== undefined && (!Number.isSafeInteger(v) || v < 0)) ||
        [data.abandonedRunIds, data.settledRunIds, data.achievements, data.unlockedStages, data.unlockedSquads, data.workshopDisabledIds].some(
          ids => ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) ||
        [data.stageRecords, data.ascensionRecords, data.workshopLevels, data.actCarryOver].some(
          field => field !== undefined && (!field || typeof field !== 'object' || Array.isArray(field))) ||
        (data.campaignProgress !== undefined &&
          data.campaignProgress !== null &&
          (typeof data.campaignProgress !== 'object' || Array.isArray(data.campaignProgress))) ||
        (data.dailyRecords !== undefined && !Array.isArray(data.dailyRecords))) throw new Error('主档结构或版本无效');
    return parseCampaignSaveV2(data);
  }, storage);
}

export function readActiveOvercontrolRunStatus(storageKey = RUN_STORAGE_KEY_V2): StorageReadResult<OvercontrolRunSave> {
  return readStored(storageKey, raw => {
    if (!raw || typeof raw !== 'object') throw new Error('活动断点结构无效');
    const run = restoreOvercontrolRun(raw as OvercontrolRunSave);
    if (run.runGeneration !== undefined && (!Number.isSafeInteger(run.runGeneration) || run.runGeneration < 0))
      throw new Error('活动断点世代无效');
    run.runGeneration ??= 0;
    delete run.baseRunGeneration;
    if (!run.runId.trim()) throw new Error('活动断点缺少连闯标识');
    return run;
  });
}

/** 兼容只读展示。所有写入前置检查都使用带状态的读取接口。 */
export function readCampaignSaveV2Raw(storageKey = STORAGE_KEY_V2): CampaignSaveV2 | null {
  const result = readCampaignSaveV2Status(storageKey);
  return result.status === 'ok' ? result.value : null;
}

export function loadActiveOvercontrolRun(storageKey = RUN_STORAGE_KEY_V2): OvercontrolRunSave | null {
  const result = readActiveOvercontrolRunStatus(storageKey);
  return result.status === 'ok' ? result.value : null;
}

const readWarning = '主档暂时无法读取或格式无效，已暂停写入以保护原档案。';

type CampaignBase =
  | { status: 'ok'; save: CampaignSaveV2; source: 'v2' | 'v1' | 'new' }
  | { status: 'blocked'; reason: 'v2_read_error' | 'v1_read_error' };

/** 首屏和每次写入使用相同的读取顺序。只有两个键均确认为空，才允许初始化新档。 */
export function readAuthoritativeCampaignBase(
  storage?: ReadStorage | StorageIO,
  v2Key = STORAGE_KEY_V2,
  v1Key = STORAGE_KEY,
): CampaignBase {
  const raw = storage && 'getItem' in storage ? storage : undefined;
  const io = storage && !('getItem' in storage) ? storage : undefined;
  const current = readAdapter(io?.readBackSave, () => readCampaignSaveV2Status(v2Key, raw));
  if (current.status === 'ok') {
    const save = current.value;
    return {
      status: 'ok',
      source: 'v2',
      save: save.runGeneration === undefined ? { ...save, runGeneration: 0 } : save,
    };
  }
  if (current.status !== 'missing') return { status: 'blocked', reason: 'v2_read_error' };
  const legacy = readAdapter(io?.readLegacySave, () =>
    readStored(
      v1Key,
      (data) => {
        const v1 = data as Partial<SaveDataV1> | null;
        if (
          v1?.version !== 1 ||
          !Array.isArray(v1.liberatedDomains) ||
          !Array.isArray(v1.unlockedSquads) ||
          !v1.liberatedDomains.every((id) => typeof id === 'string' && id.startsWith('domain-')) ||
          !v1.unlockedSquads.every(isValidSquadId) ||
          [v1.bestKills, v1.totalRuns].some((n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0))
        )
          throw new Error('旧档结构或版本无效');
        return parseSaveData(v1);
      },
      raw,
    ),
  );
  if (legacy.status === 'ok') return { status: 'ok', source: 'v1', save: migrateV1ToV2(legacy.value) };
  if (legacy.status !== 'missing') return { status: 'blocked', reason: 'v1_read_error' };
  return { status: 'ok', source: 'new', save: createDefaultCampaignSaveV2() };
}

export function loadCampaignSaveV2(
  storageKeyV2 = STORAGE_KEY_V2,
  storageKeyV1 = STORAGE_KEY,
): {
  save: CampaignSaveV2;
  warning: string | null;
} {
  const base = readAuthoritativeCampaignBase(undefined, storageKeyV2, storageKeyV1);
  return base.status === 'ok'
    ? { save: base.save, warning: null }
    : { save: createDefaultCampaignSaveV2(), warning: readWarning };
}

export function isWorkshopUpgradeUnlocked(save: CampaignSaveV2, upgradeId: WorkshopUpgradeId): boolean {
  return save.completedStages.includes(WORKSHOP_UPGRADE_MAP[upgradeId].unlockedAfterStage);
}

export function getActiveWorkshopLevels(save: CampaignSaveV2): Partial<Record<WorkshopUpgradeId, number>> {
  const active: CampaignSaveV2['workshopLevels'] = {};
  for (const { id } of WORKSHOP_UPGRADE_CONFIGS) {
    const level = save.workshopLevels[id];
    if (level && isWorkshopUpgradeUnlocked(save, id) && !save.workshopDisabledIds.includes(id)) active[id] = level;
  }
  return active;
}

export function purchaseWorkshopUpgrade(
  save: CampaignSaveV2,
  upgradeId: WorkshopUpgradeId,
): { next: CampaignSaveV2; ok: boolean; error?: string } {
  const def = WORKSHOP_UPGRADE_MAP[upgradeId];
  if (!isWorkshopUpgradeUnlocked(save, upgradeId))
    return { next: save, ok: false, error: '通关 ' + def.unlockedAfterStage + ' 后解锁' };
  const level = save.workshopLevels[upgradeId] ?? 0;
  if (level >= def.maxLevel) return { next: save, ok: false, error: '改装已满级' };
  const cost = def.costs[level]!;
  if (save.offlineScrap < cost) return { next: save, ok: false, error: '离线零件不足' };
  return {
    ok: true,
    next: {
      ...save,
      offlineScrap: save.offlineScrap - cost,
      workshopLevels: { ...save.workshopLevels, [upgradeId]: level + 1 },
    },
  };
}

export function toggleWorkshopUpgrade(save: CampaignSaveV2, upgradeId: WorkshopUpgradeId): CampaignSaveV2 {
  if (!save.workshopLevels[upgradeId] || !isWorkshopUpgradeUnlocked(save, upgradeId)) return save;
  const disabled = save.workshopDisabledIds;
  return {
    ...save,
    workshopDisabledIds: disabled.includes(upgradeId)
      ? disabled.filter((id) => id !== upgradeId)
      : [...disabled, upgradeId],
  };
}

export function setActCarryOver(save: CampaignSaveV2, actId: ActId, supply: ActCarryOverSupply | null): CampaignSaveV2 {
  const actCarryOver = { ...save.actCarryOver };
  if (supply === null) delete actCarryOver[actId];
  else {
    const parsed = parseSupply(supply, actId, save.completedStages);
    if (!parsed) return save;
    actCarryOver[actId] = parsed;
  }
  return { ...save, actCarryOver };
}

/** 各模式共用奖励表。通关按评级给基础零件，战败按 0..1 的进度计入保底。 */
export function computeRunScrapReward(params: {
  victory: boolean;
  rank?: StageRank | null;
  progress: number;
  kills: number;
  mode: RunMode;
  combatIntensity?: CombatIntensity;
  debugTainted?: boolean;
}): number {
  if (params.debugTainted) return 0;
  const kills = Number.isFinite(params.kills) ? Math.max(0, params.kills) : 0;
  const intensityMult = params.combatIntensity === 'overclock' && params.mode !== 'daily_breach' ? 1.3 : 1.0;
  if (params.victory) {
    const base = params.rank === 'S' ? 75 : params.rank === 'A' ? 60 : 45;
    return Math.round((base + Math.min(20, Math.floor(kills / 5))) * intensityMult);
  }
  return Math.round((12 + Math.floor(clamp01(params.progress, 0) * 14) + Math.min(6, Math.floor(kills / 10))) * intensityMult);
}

/** 胜败共用结算记录，保留完整 runId 历史，旧对局在新对局之后重放仍然幂等。 */
function settleRun(save: CampaignSaveV2, runId: string, kills: number, earnedScrap: number) {
  return {
    offlineScrap: save.offlineScrap + earnedScrap,
    settledRunIds: [...save.settledRunIds, runId],
    totalRuns: save.totalRuns + 1,
    bestKills: Math.max(save.bestKills, Math.floor(kills)),
  };
}

export function applyDefeatScrapPersistence(
  save: CampaignSaveV2,
  params: { runId: string; progress: number; kills: number; mode: RunMode; combatIntensity?: CombatIntensity; debugTainted?: boolean },
  writer: (data: CampaignSaveV2) => boolean,
): {
  next: CampaignSaveV2;
  earnedScrap: number;
  persisted: boolean;
  persistenceState: PersistenceState;
  warning: string | null;
} {
  // 连闯战败只能通过整轮事务结算，节点 ID 不能单独发奖。
  if (
    params.mode === 'overcontrol_run' ||
    params.debugTainted ||
    !params.runId.trim() ||
    save.settledRunIds.includes(params.runId)
  )
    return { next: save, earnedScrap: 0, persisted: false, persistenceState: 'skipped', warning: null };
  const earnedScrap = computeRunScrapReward({ ...params, victory: false });
  const next = { ...save, ...settleRun(save, params.runId, params.kills, earnedScrap) };
  const persisted = writer(next);
  return {
    next,
    earnedScrap,
    persisted,
    persistenceState: persisted ? 'persisted' : 'session_only',
    warning: persisted ? null : '离线零件仅保留在当前会话，刷新后可能丢失。',
  };
}

export interface StageClearPayload {
  runId: string;
  stageId: StageId;
  /** 明确结算模式分支：标准战役 / Patch 进阶 / 每日异常（严禁连闯或 Debug 落入标准战役，P0-01/P0-02/P0-03） */
  mode?: RunMode;
  squadId?: PlayableSquadId;
  rank: StageRank;
  score: number;
  elapsedSec: number;
  kills: number;
  ascensionLevel: 0 | 1 | 2 | 3 | 4 | 5;
  combatIntensity?: CombatIntensity;
  debugTainted: boolean;
  dailyChallenge?: {
    challengeId: string;
    dateUtc: string;
    seed: number;
    initialTargetedPatches: readonly OmniTargetedPatchId[];
    rulesetVersion: string;
    contentVersion: string;
  } | null;
  earnedAchievements?: readonly string[];
  /** 是否为九关战役继承推进局（裸装挑战/旧关重打为 false，绝不覆写进行中的战役进度） */
  campaignProgressionRun?: boolean;
  /** 胜利快照包含出击时锁定的 campaignId 和 campaignRevision，重试时沿用。 */
  victorySnapshot?: M1Snapshot | null;
}

function deriveNextCampaignStageSeed(prevSeed: number, clearedStageId: StageId, settlementId: string): number {
  let h = (prevSeed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < clearedStageId.length; i++) {
    h = Math.imul(h ^ clearedStageId.charCodeAt(i), 0x45d9f3b) >>> 0;
  }
  for (let i = 0; i < settlementId.length; i++) {
    h = Math.imul(h ^ settlementId.charCodeAt(i), 0x27d4eb2d) >>> 0;
  }
  return 100000 + (h % 899999);
}

function recordDailyBreachResult(current: CampaignSaveV2, payload: StageClearPayload): DailyRecordV2[] | null {
    const dc = payload.dailyChallenge;
    // 以开局 UTC 日期重建题目，跨午夜仍核对原题。部署时缺失的身份字段不能用预期值补齐。
    if (
      current.campaignFlags.endgameModesUnlocked !== true ||
      !dc ||
      typeof dc.dateUtc !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dc.dateUtc) ||
      formatUtcDateKey(new Date(dc.dateUtc)) !== dc.dateUtc
    )
      return null;
    const expected = createDailyBreachDefinition(dc.dateUtc);
    if (
      dc.dateUtc !== expected.dateUtc ||
      dc.challengeId !== expected.challengeId ||
      payload.stageId !== expected.stageId ||
      payload.squadId !== expected.squadId ||
      payload.ascensionLevel !== expected.ascensionLevel ||
      dc.seed !== expected.seed ||
      !Array.isArray(dc.initialTargetedPatches) ||
      dc.initialTargetedPatches.length !== 1 ||
      dc.initialTargetedPatches[0] !== expected.targetedPatchId ||
      dc.rulesetVersion !== expected.runConfig.rulesetVersion ||
      dc.contentVersion !== expected.runConfig.contentVersion
    )
      return null;
    let dailyRecords = [...current.dailyRecords];
    const idx = dailyRecords.findIndex((d) => d.challengeId === dc.challengeId);
    if (idx >= 0) {
      const ex = dailyRecords[idx]!;
      dailyRecords[idx] = {
        ...ex,
        bestScore: Math.max(ex.bestScore, Math.floor(payload.score)),
        bestRank: RANK_ORDER[payload.rank] > RANK_ORDER[ex.bestRank] ? payload.rank : ex.bestRank,
        bestTimeSec: Math.min(ex.bestTimeSec, Number(payload.elapsedSec.toFixed(2))),
      };
    } else {
      dailyRecords.push({
        challengeId: dc.challengeId,
        dateUtc: dc.dateUtc,
        stageId: payload.stageId,
        bestScore: Math.floor(payload.score),
        bestRank: payload.rank,
        bestTimeSec: Number(payload.elapsedSec.toFixed(2)),
      });
      dailyRecords = dailyRecords.slice(-30);
    }

  return dailyRecords;
}

export type PersistenceState = 'persisted' | 'session_only' | 'skipped';

export interface StageClearOutcome {
  earnedScrap: number;
  newlyUnlockedWorkshop: boolean;
  newlyUnlockedAct1Trial: boolean;
  next: CampaignSaveV2;
  persisted: boolean;
  persistenceState: PersistenceState;
  skippedDebug: boolean;
  rejectedInvalid?: boolean;
  duplicateRunIgnored: boolean;
  newlyUnlockedStage: StageId | null;
  newlyUnlockedSquad: PlayableSquadId | null;
  newlyUnlockedEndgame: boolean;
  newlyUnlockedAscension?: number | null;
  newlyUnlockedAchievements: string[];
  campaignProgressAdvanced?: boolean;
  staleCampaign?: boolean;
  warning: string | null;
}

/**
 * 正式战役 / 进阶 / 每日异常分模式隔离落盘（P0-01 / P0-02 / P0-03 / P1-07）：
 * - Debug 污染局或非法未解锁关卡/小队/权限绝对拒绝，零污染；
 * - 标准战役、Patch 进阶、每日异常严格分流写入各自记录表，互不覆盖最佳分与解锁阶梯；
 * - 同一 runId 重复结算幂等拦截，绝不翻倍统计或重复解锁；
 * - 更低评级绝不覆盖历史最高评级（S > A > B）。
 */
export function applyStageClearPersistence(
  current: CampaignSaveV2,
  payload: StageClearPayload,
  writer: (data: CampaignSaveV2) => boolean,
): StageClearOutcome {
  const skippedOutcome = (opts: {
    skippedDebug?: boolean;
    rejectedInvalid?: boolean;
    duplicateRunIgnored?: boolean;
    warning?: string | null;
  }): StageClearOutcome => ({
    next: current,
    persisted: false,
    persistenceState: 'skipped',
    earnedScrap: 0,
    newlyUnlockedWorkshop: false,
    newlyUnlockedAct1Trial: false,
    skippedDebug: Boolean(opts.skippedDebug),
    rejectedInvalid: Boolean(opts.rejectedInvalid),
    duplicateRunIgnored: Boolean(opts.duplicateRunIgnored),
    newlyUnlockedStage: null,
    newlyUnlockedSquad: null,
    newlyUnlockedEndgame: false,
    newlyUnlockedAscension: null,
    newlyUnlockedAchievements: [],
    warning: opts.warning ?? null,
  });

  if (payload.debugTainted) {
    return skippedOutcome({ skippedDebug: true });
  }
  if (!payload.runId.trim()) return skippedOutcome({ rejectedInvalid: true, warning: '缺少对局标识，无法结算。' });
  if (current.settledRunIds.includes(payload.runId)) {
    return skippedOutcome({ duplicateRunIgnored: true });
  }

  const resolvedMode =
    payload.mode ??
    (payload.dailyChallenge ? 'daily_breach' : payload.ascensionLevel > 0 ? 'advanced_patch' : 'campaign');

  if (resolvedMode === 'overcontrol_run') {
    return skippedOutcome({
      rejectedInvalid: true,
      warning: '连闯节点未关联有效连闯会话，已拒绝写入标准战役存档。',
    });
  }

  if (resolvedMode === 'campaign') {
    if (!current.unlockedStages.includes(payload.stageId)) {
      return skippedOutcome({
        rejectedInvalid: true,
        warning: `关卡 ${payload.stageId} 尚未按合法顺序解锁，已拒绝结算。`,
      });
    }
    if (payload.squadId && !current.unlockedSquads.includes(payload.squadId)) {
      return skippedOutcome({ rejectedInvalid: true, warning: '未解锁小队无法写入正式战役记录。' });
    }
  } else if (resolvedMode === 'advanced_patch') {
    if (
      !current.campaignFlags.patchSystemUnlocked ||
      !current.unlockedStages.includes(payload.stageId) ||
      payload.ascensionLevel < 1 ||
      payload.ascensionLevel > current.campaignFlags.highestAscensionUnlocked
    ) {
      return skippedOutcome({ rejectedInvalid: true, warning: '当前进阶档位或关卡尚未解锁，已拒绝结算。' });
    }
  }

  const earnedScrap = computeRunScrapReward({
    victory: true,
    rank: payload.rank,
    kills: payload.kills,
    progress: 1,
    mode: resolvedMode,
    combatIntensity: payload.combatIntensity,
  });
  const settlement = settleRun(current, payload.runId, payload.kills, earnedScrap);
  const achSet = new Set<string>(current.achievements);
  for (const a of payload.earnedAchievements ?? []) achSet.add(a);

  if (resolvedMode === 'daily_breach') {
    const dailyRecords = recordDailyBreachResult(current, payload);
    if (!dailyRecords) return skippedOutcome({ rejectedInvalid: true, warning: '每日异常未解锁或本局配置与当日指定挑战不一致。' });
    const next: CampaignSaveV2 = {
      ...current,
      dailyRecords,
      achievements: Array.from(achSet),
      ...settlement,
    };
    const persisted = writer(next);
    return {
      next,
      persisted,
      persistenceState: persisted ? 'persisted' : 'session_only',
      earnedScrap,
      newlyUnlockedWorkshop: false,
      newlyUnlockedAct1Trial: false,
      skippedDebug: false,
      duplicateRunIgnored: false,
      newlyUnlockedStage: null,
      newlyUnlockedSquad: null,
      newlyUnlockedEndgame: false,
      newlyUnlockedAscension: null,
      newlyUnlockedAchievements: (payload.earnedAchievements ?? []).filter((a) => !current.achievements.includes(a)),
      warning: persisted ? null : '本地存储写入失败：本次每日异常成绩仅保留于当前会话，刷新后可能丢失。',
    };
  }

  if (resolvedMode === 'advanced_patch') {
    const prevAsc = current.ascensionRecords?.[payload.stageId];
    const bestRank: StageRank =
      prevAsc?.bestRank && RANK_ORDER[prevAsc.bestRank] > RANK_ORDER[payload.rank] ? prevAsc.bestRank : payload.rank;
    const bestScore = Math.max(prevAsc?.bestScore ?? 0, Math.floor(payload.score));
    const bestTimeSec =
      prevAsc?.bestTimeSec != null
        ? Math.min(prevAsc.bestTimeSec, Number(payload.elapsedSec.toFixed(2)))
        : Number(payload.elapsedSec.toFixed(2));
    const highestAscensionCleared = Math.max(
      prevAsc?.highestAscensionCleared ?? 0,
      payload.ascensionLevel,
    ) as 0 | 1 | 2 | 3 | 4 | 5;

    const nextAscensionRecords: Partial<Record<StageId, StageRecordV2>> = {
      ...(current.ascensionRecords ?? {}),
      [payload.stageId]: {
        cleared: true,
        bestRank,
        bestScore,
        bestTimeSec,
        highestAscensionCleared,
        legacyMigrated: false,
      },
    };

    const prevMaxAsc = current.campaignFlags.highestAscensionUnlocked;
    const nextMaxAsc = (
      payload.ascensionLevel >= prevMaxAsc && prevMaxAsc < 5 ? prevMaxAsc + 1 : prevMaxAsc
    ) as 0 | 1 | 2 | 3 | 4 | 5;

    const next: CampaignSaveV2 = {
      ...current,
      ascensionRecords: nextAscensionRecords,
      campaignFlags: {
        ...current.campaignFlags,
        highestAscensionUnlocked: nextMaxAsc,
      },
      achievements: Array.from(achSet),
      ...settlement,
    };
    const persisted = writer(next);
    return {
      next,
      persisted,
      persistenceState: persisted ? 'persisted' : 'session_only',
      earnedScrap,
      newlyUnlockedWorkshop: false,
      newlyUnlockedAct1Trial: false,
      skippedDebug: false,
      duplicateRunIgnored: false,
      newlyUnlockedStage: null,
      newlyUnlockedSquad: null,
      newlyUnlockedEndgame: false,
      newlyUnlockedAscension: nextMaxAsc > prevMaxAsc ? nextMaxAsc : null,
      newlyUnlockedAchievements: (payload.earnedAchievements ?? []).filter((a) => !current.achievements.includes(a)),
      warning: persisted ? null : '本地存储写入失败：本次进阶进度仅保留于当前会话，刷新后可能丢失。',
    };
  }

  const stageDef = STAGE_MAP[payload.stageId];
  const completedSet = new Set<StageId>(current.completedStages);
  completedSet.add(payload.stageId);
  const completedStages = sanitizeLegalCompletedStages(STAGES.map((s) => s.id).filter((id) => completedSet.has(id)));
  const unlockedStages = computeLegalUnlockedStages(completedStages);
  const newlyUnlockedStage =
    stageDef.nextStageId && !current.unlockedStages.includes(stageDef.nextStageId) && unlockedStages.includes(stageDef.nextStageId)
      ? stageDef.nextStageId
      : null;

  const unlockedSquads = [...current.unlockedSquads];
  let newlyUnlockedSquad: PlayableSquadId | null = null;
  if (stageDef.unlocksSquadId && !unlockedSquads.includes(stageDef.unlocksSquadId)) {
    unlockedSquads.push(stageDef.unlocksSquadId);
    newlyUnlockedSquad = stageDef.unlocksSquadId;
  }

  const prevRec = current.stageRecords[payload.stageId];
  const bestRank: StageRank =
    prevRec?.bestRank && RANK_ORDER[prevRec.bestRank] > RANK_ORDER[payload.rank] ? prevRec.bestRank : payload.rank;
  const bestScore = Math.max(prevRec?.bestScore ?? 0, Math.floor(payload.score));
  const bestTimeSec =
    prevRec?.bestTimeSec != null
      ? Math.min(prevRec.bestTimeSec, Number(payload.elapsedSec.toFixed(2)))
      : Number(payload.elapsedSec.toFixed(2));
  const highestAscensionCleared = (prevRec?.highestAscensionCleared ?? 0) as 0 | 1 | 2 | 3 | 4 | 5;

  const nextStageRecords: Partial<Record<StageId, StageRecordV2>> = {
    ...current.stageRecords,
    [payload.stageId]: {
      cleared: true,
      bestRank,
      bestScore,
      bestTimeSec,
      highestAscensionCleared,
      legacyMigrated: false,
    },
  };

  const patchSystemUnlocked = Boolean(current.campaignFlags.patchSystemUnlocked || stageDef.unlocksPatchSystem || stageDef.unlocksEndgameModes);
  const endgameModesUnlocked = Boolean(current.campaignFlags.endgameModesUnlocked || stageDef.unlocksEndgameModes);
  const newlyUnlockedEndgame = !current.campaignFlags.endgameModesUnlocked && endgameModesUnlocked;
  const workshopUnlocked = completedStages.includes('1-1');
  const act1TrialUnlocked = completedStages.includes('1-3');

  const nextMaxAsc = (patchSystemUnlocked && current.campaignFlags.highestAscensionUnlocked < 1
    ? 1
    : current.campaignFlags.highestAscensionUnlocked) as 0 | 1 | 2 | 3 | 4 | 5;

  let nextCampaignProgress = current.campaignProgress ?? null;
  let campaignProgressAdvanced = false;
  if (payload.campaignProgressionRun) {
    // 首关也必须匹配已创建的战役，避免旧页在另一页重置后重新创建进度。
    const snap = payload.victorySnapshot;
    const canAdvance =
      nextCampaignProgress &&
      snap?.campaignInherited &&
      nextCampaignProgress.campaignId === snap.campaignId &&
      nextCampaignProgress.revision === snap.campaignRevision &&
      nextCampaignProgress.nextStageId === payload.stageId &&
      snap.stageId === payload.stageId &&
      nextCampaignProgress.sourceSettlementId !== payload.runId;
    if (!canAdvance) {
      return {
        ...skippedOutcome({ warning: '战役进度已变化，本场战果已过期。' }),
        staleCampaign: true,
        campaignProgressAdvanced: false,
      };
    }
    nextCampaignProgress = advanceCampaignProgressionAfterVictory({
      prev: nextCampaignProgress,
      victorySnap: snap,
      workshopLevels: getActiveWorkshopLevels(current),
      settlementId: payload.runId,
      nextSeed: deriveNextCampaignStageSeed(snap.runSeed, payload.stageId, payload.runId),
    });
    campaignProgressAdvanced = true;
  }

  const next: CampaignSaveV2 = {
    ...current,
    campaignProgress: nextCampaignProgress,
    completedStages,
    unlockedStages,
    stageRecords: nextStageRecords,
    unlockedSquads,
    selectedStageId: newlyUnlockedStage ?? nextCampaignProgress?.nextStageId ?? current.selectedStageId,
    campaignFlags: {
      ...current.campaignFlags,
      workshopUnlocked,
      act1TrialUnlocked,
      patchSystemUnlocked,
      endgameModesUnlocked,
      highestAscensionUnlocked: nextMaxAsc,
    },
    achievements: Array.from(achSet),
    ...settlement,
  };

  const persisted = writer(next);
  if (persisted && completedStages.includes('1-3')) {
    try {
      const legacy = loadSaveData();
      persistSaveData({
        ...legacy,
        liberatedDomains: Array.from(new Set([...legacy.liberatedDomains, 'domain-01-logistics'])),
        unlockedSquads: Array.from(new Set([...legacy.unlockedSquads, ...unlockedSquads])),
        selectedSquadId: next.selectedSquadId,
        bestKills: Math.max(legacy.bestKills, next.bestKills),
        totalRuns: Math.max(legacy.totalRuns, next.totalRuns),
      });
    } catch {
      // ignore legacy mirror failure
    }
  }

  return {
    next,
    persisted,
    persistenceState: persisted ? 'persisted' : 'session_only',
    skippedDebug: false,
    duplicateRunIgnored: false,
    newlyUnlockedStage,
    newlyUnlockedSquad,
    newlyUnlockedEndgame,
    earnedScrap,
    newlyUnlockedWorkshop: workshopUnlocked && !current.completedStages.includes('1-1'),
    newlyUnlockedAct1Trial: act1TrialUnlocked && !current.completedStages.includes('1-3'),
    newlyUnlockedAscension: null,
    newlyUnlockedAchievements: (payload.earnedAchievements ?? []).filter((a) => !current.achievements.includes(a)),
    campaignProgressAdvanced,
    warning: persisted ? null : '本地存储写入失败：本次进度仅保留于当前会话，刷新后可能丢失。',
  };
}

// ============================================================================
// Overcontrol Run 断点续玩独立存储（G11 硬约束）
// ============================================================================

export function getOvercontrolRunSettlementId(runId: string): string {
  return 'overcontrol-final:' + runId;
}

export function canStartOvercontrolRun(
  save: CampaignSaveV2,
  options?: { trialActOnly?: 'act1' },
): { allowed: boolean; reason?: string } {
  const trial = options?.trialActOnly === 'act1';
  const allowed = trial
    ? save.campaignFlags.act1TrialUnlocked || save.completedStages.includes('1-3')
    : save.campaignFlags.endgameModesUnlocked || save.completedStages.includes('3-3');
  return allowed
    ? { allowed: true }
    : { allowed: false, reason: trial ? '通关 1-3 后解锁第 1 幕越权试炼。' : '通关 3-3 后解锁全城越权。' };
}

export function canRestoreOvercontrolRun(
  save: CampaignSaveV2,
  run: OvercontrolRunSave,
): { allowed: boolean; alreadySettled: boolean; reason?: string } {
  if (save.abandonedRunIds?.includes(run.runId)) {
    return { allowed: false, alreadySettled: false, reason: '该连闯已放弃，无法继续。' };
  }
  if (save.settledRunIds.includes(getOvercontrolRunSettlementId(run.runId))) {
    return { allowed: false, alreadySettled: true, reason: '该连闯已完成最终结算，已安全清理残留断点。' };
  }
  if (run.totalNodes !== undefined && run.totalNodes !== (run.trialActOnly === 'act1' ? 2 : 6)) {
    return { allowed: false, alreadySettled: false, reason: '断点节点数与连闯模式不一致。' };
  }
  return { ...canStartOvercontrolRun(save, run), alreadySettled: false };
}

/** 最远进度只计已完成的节点，战败时当前节点仍未完成。 */
export function recordOvercontrolRunBestNodes(current: CampaignSaveV2, run: OvercontrolRunSave): CampaignSaveV2 {
  const key = run.trialActOnly === 'act1' ? 'act1TrialBestNodes' : 'overcontrolRunBestNodes';
  const count = run.completedNodes.length;
  if (count <= (current.campaignFlags[key] ?? 0)) return current;
  return { ...current, campaignFlags: { ...current.campaignFlags, [key]: count } };
}

function union<T>(left: readonly T[], right: readonly T[]): T[] {
  return Array.from(new Set([...left, ...right]));
}

function betterRank(a: StageRank, b: StageRank): StageRank {
  return RANK_ORDER[a] >= RANK_ORDER[b] ? a : b;
}

function mergeStageRecords(a: CampaignSaveV2['stageRecords'], b: CampaignSaveV2['stageRecords']) {
  const records = { ...a, ...b };
  for (const { id } of STAGES) {
    const x = a[id],
      y = b[id];
    if (!x || !y) continue;
    const bestRank = x.bestRank && y.bestRank ? betterRank(x.bestRank, y.bestRank) : (x.bestRank ?? y.bestRank);
    records[id] = {
      cleared: x.cleared || y.cleared,
      bestRank,
      bestScore: Math.max(x.bestScore, y.bestScore),
      bestTimeSec:
        x.bestTimeSec === null || y.bestTimeSec === null
          ? (x.bestTimeSec ?? y.bestTimeSec)
          : Math.min(x.bestTimeSec, y.bestTimeSec),
      highestAscensionCleared: clampAscension(Math.max(x.highestAscensionCleared, y.highestAscensionCleared)),
      legacyMigrated: !bestRank && Boolean(x.legacyMigrated || y.legacyMigrated),
    };
  }
  return records;
}

/** 仅合并不可逆进度。余额、改装、传承和偏好以磁盘为准，正式写入基于事务内最新主档。 */
export function mergeCampaignSaveMonotonic(base: CampaignSaveV2, disk: CampaignSaveV2 | null): CampaignSaveV2 {
  if (!disk || base === disk) return base;
  const a = base.campaignFlags,
    b = disk.campaignFlags;
  const daily = new Map<string, DailyRecordV2>();
  for (const record of [...base.dailyRecords, ...disk.dailyRecords]) {
    const prev = daily.get(record.challengeId);
    daily.set(
      record.challengeId,
      prev
        ? {
            ...record,
            bestRank: betterRank(prev.bestRank, record.bestRank),
            bestTimeSec: Math.min(prev.bestTimeSec, record.bestTimeSec),
            bestScore: Math.max(prev.bestScore, record.bestScore),
          }
        : record,
    );
  }
  return {
    ...disk,
    completedStages: union(base.completedStages, disk.completedStages),
    unlockedStages: union(base.unlockedStages, disk.unlockedStages),
    unlockedSquads: union(base.unlockedSquads, disk.unlockedSquads),
    achievements: union(base.achievements, disk.achievements),
    settledRunIds: union(base.settledRunIds, disk.settledRunIds),
    stageRecords: mergeStageRecords(base.stageRecords, disk.stageRecords),
    ascensionRecords: mergeStageRecords(base.ascensionRecords ?? {}, disk.ascensionRecords ?? {}),
    dailyRecords: Array.from(daily.values()).sort((x, y) => x.dateUtc.localeCompare(y.dateUtc)),
    campaignFlags: {
      workshopUnlocked: a.workshopUnlocked || b.workshopUnlocked,
      act1TrialUnlocked: a.act1TrialUnlocked || b.act1TrialUnlocked,
      patchSystemUnlocked: a.patchSystemUnlocked || b.patchSystemUnlocked,
      endgameModesUnlocked: a.endgameModesUnlocked || b.endgameModesUnlocked,
      storyIntroSeen: a.storyIntroSeen || b.storyIntroSeen,
      migratedFromV1: a.migratedFromV1 || b.migratedFromV1,
      act1TrialBestNodes: Math.max(a.act1TrialBestNodes ?? 0, b.act1TrialBestNodes ?? 0),
      act1TrialClears: Math.max(a.act1TrialClears ?? 0, b.act1TrialClears ?? 0),
      overcontrolRunBestNodes: Math.max(a.overcontrolRunBestNodes, b.overcontrolRunBestNodes),
      overcontrolRunClears: Math.max(a.overcontrolRunClears, b.overcontrolRunClears),
      highestAscensionUnlocked: clampAscension(Math.max(a.highestAscensionUnlocked, b.highestAscensionUnlocked)),
    },
    bestKills: Math.max(base.bestKills, disk.bestKills),
    totalRuns: Math.max(base.totalRuns, disk.totalRuns),
    abandonedRunIds: normalizeAbandonedIds([...(base.abandonedRunIds ?? []), ...(disk.abandonedRunIds ?? [])]),
  };
}

type RunRevision = Pick<OvercontrolRunSave, 'runId' | 'currentNodeIndex' | 'phase' | 'revision' | 'runGeneration'>;

export function isMatchingOvercontrolRunRevision(stored: OvercontrolRunSave | null, expected: RunRevision): boolean {
  return (
    stored !== null &&
    stored.runId === expected.runId &&
    (stored.runGeneration ?? 0) === (expected.runGeneration ?? 0) &&
    stored.currentNodeIndex === expected.currentNodeIndex &&
    stored.phase === expected.phase &&
    (stored.revision ?? 0) === (expected.revision ?? 0)
  );
}

export interface StorageLockProvider {
  request<T>(task: () => T | Promise<T>): Promise<T>;
}

export function createMemoryStorageLockProvider(): StorageLockProvider {
  let tail = Promise.resolve();
  return {
    request<T>(task: () => T | Promise<T>) {
      const result = tail.then(task);
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
  };
}

const storageLockName = 'overcontrol.storage.tx.v2';
let injectedLock: StorageLockProvider | null = null;

/** 仅用于测试或宿主提供的跨上下文独占锁。内存队列无法协调不同标签页。 */
export function setStorageLockProvider(provider: StorageLockProvider | StorageLockProvider['request'] | null) {
  injectedLock = typeof provider === 'function' ? { request: provider } : provider;
}

/** 同一对象仓的读写事务互斥。必须在请求成功事件中同步完成临界区，等待事务提交再通知页面。 */
function withIndexedDbLock<T>(factory: IDBFactory, task: () => T, verify: () => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = factory.open('overcontrol.tx.lock.v1', 1);
    let cancelled = false;
    const fail = (error: unknown) => {
      cancelled = true;
      reject(error);
    };
    open.onerror = () => fail(open.error);
    open.onblocked = () => fail(new Error('锁数据库被占用'));
    open.onupgradeneeded = () => {
      try {
        if (!open.result.objectStoreNames.contains('locks')) open.result.createObjectStore('locks');
      } catch (error) {
        fail(error);
        open.transaction?.abort();
      }
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      if (cancelled) return db.close();
      try {
        const tx = db.transaction('locks', 'readwrite');
        let result: T;
        let executed = false;
        const abort = () => {
          if (cancelled) return;
          // IndexedDB 中止不会撤回 localStorage 的写入。此时只读核实刚才的提交，绝不重放写操作。
          try {
            if (executed && verify()) {
              cancelled = true;
              resolve(result);
            } else fail(tx.error);
          } catch (error) {
            fail(error);
          }
        };
        tx.onabort = tx.onerror = abort;
        tx.oncomplete = () => (executed ? resolve(result) : fail(new Error('存档临界区未执行')));
        const store = tx.objectStore('locks');
        const request = store.get(storageLockName);
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          if (cancelled) return;
          try {
            result = task();
            executed = true;
            if (typeof store.put === 'function') store.put(Date.now(), storageLockName);
          } catch (error) {
            if (!executed) fail(error);
            try {
              tx.abort();
            } catch {
              // 若标记写入时事务已经结束，仍需核实先前完成的主档操作。
              abort();
            }
          }
        };
      } catch (error) {
        fail(error);
      } finally {
        // close 只阻止新事务，已创建的事务继续执行。
        db.close();
      }
    };
  });
}

export type StorageLockFailure = 'unavailable' | 'rejected';
const lockWarnings = {
  unavailable: '当前环境缺少跨页独占锁，正式进度仅保留在当前会话内存，禁止覆盖本地磁盘存档。',
  rejected: '跨页独占锁请求失败，本次保存未确认，请留在当前页重试。',
};

export interface StorageIO {
  /** 由结算页面持有，离开时释放。与主档对象和待提交队列的生命周期独立。 */
  receipts?: SettlementReceipts;
  lockProvider?: StorageLockProvider;
  readBackSave?: () => CampaignSaveV2 | null;
  readLegacySave?: () => SaveDataV1 | null;
  persistSave?: (save: CampaignSaveV2) => boolean;
  loadRun?: () => OvercontrolRunSave | null;
  saveRun?: (run: OvercontrolRunSave) => boolean;
  clearRun?: () => boolean;
}

function readAdapter<T>(read: (() => T | null) | undefined, fallback: () => StorageReadResult<T>): StorageReadResult<T> {
  if (!read) return fallback();
  try {
    const value = read();
    return value === null ? { status: 'missing' } : { status: 'ok', value };
  } catch (error) {
    return { status: 'unavailable', error };
  }
}

function tryWrite(operation: () => boolean): boolean {
  try {
    return operation();
  } catch {
    return false;
  }
}

export type CheckpointPersistenceState = 'persisted' | 'session_only' | 'unverified' | 'none';
export type CheckpointCleanupState =
  | 'cleaned' | 'pending_cleanup' | 'retained_on_failure' | 'memory_only_unrecoverable' | 'checkpoint_unverifiable' | 'not_applicable';

export function isRunClosed(save: CampaignSaveV2, runId: string): boolean {
  return !!save.abandonedRunIds?.includes(runId) || save.settledRunIds.includes(getOvercontrolRunSettlementId(runId));
}

// 写入成功而回读失败时，当前页的其他操作也必须等原提交可核实。不同存储适配器互相隔离。
const pendingWrites = new WeakMap<object, { revision: number; settlementId?: string }>();

type DefeatPayload = Parameters<typeof applyDefeatScrapPersistence>[1];
export type SettlementReceipts = Map<
  string,
  | { kind: 'victory'; summary: Omit<StageClearOutcome, 'next'> }
  | { kind: 'defeat'; summary: Omit<ReturnType<typeof applyDefeatScrapPersistence>, 'next'> }
  | {
      kind: 'terminal';
      outcome: 'victory' | 'defeat';
      totalNodes: 2 | 6;
      earnedScrap: number;
      newlyUnlockedAchievements: string[];
    }
>;
// 无页面的控制器调用按存储适配器隔离，浏览器页面显式提供本次结算的 Map。
const adapterReceipts = new WeakMap<object, SettlementReceipts>();

type PendingCampaignOperation =
  | { kind: 'init'; baseRevision: number; progress: CampaignProgressionSaveV1 }
  | { kind: 'victory'; payload: StageClearPayload }
  | { kind: 'defeat'; payload: DefeatPayload }
  | (Extract<CampaignAction, { kind: 'carry' }> & { submittedRevision?: number });

// 会话队列随返回给该页面的存档对象传递，绝不写入 JSON 或跨页面共享。
const pendingCampaignSettlements = new WeakMap<CampaignSaveV2, readonly PendingCampaignOperation[]>();

function startCampaign(save: CampaignSaveV2, progress: CampaignProgressionSaveV1): CampaignSaveV2 {
  return { ...save, selectedStageId: progress.nextStageId, selectedSquadId: progress.squadId, campaignProgress: progress };
}

function replayCampaign(save: CampaignSaveV2, operations: readonly PendingCampaignOperation[]) {
  for (const op of operations) {
    if (op.kind === 'init') save = startCampaign(save, op.progress);
    else if (op.kind === 'carry') save = setActCarryOver(save, op.actId, op.supply);
    else if (!save.settledRunIds.includes(op.payload.runId)) {
      save =
        op.kind === 'victory'
          ? applyStageClearPersistence(save, op.payload, () => false).next
          : applyDefeatScrapPersistence(save, op.payload, () => false).next;
    }
  }
  return save;
}

/** 按键排序，保留数组顺序。用完整规范化 JSON 比较，避免同修订、不同路线或反制状态被误认。 */
export function fingerprint(run: OvercontrolRunSave) {
  // 可选路线由引擎在恢复时按节点重建，身份取实际选择的 selectedRouteStageId。
  const stateDigest = JSON.stringify(
    { ...run, routeChoices: undefined, revision: run.revision ?? 0, runGeneration: run.runGeneration ?? 0 },
    (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
  );
  return {
    runId: run.runId,
    targetRevision: run.revision ?? 0,
    targetPhase: run.phase,
    targetNodeIndex: run.currentNodeIndex,
    targetStageId: run.selectedRouteStageId,
    stateDigest,
  };
}
const pendingRunWrite = new WeakMap<RunRevision, ReturnType<typeof fingerprint>>();
const pendingRunAuth = new WeakMap<RunRevision, RunAuth>();

/** 只沿本页同一局的引擎状态转换传递凭据，其他页面即使使用相同 runId 也无法认领。 */
export function inheritRunConfirmation<T extends OvercontrolRunSave>(previous: OvercontrolRunSave, next: T): T {
  if (previous.runId !== next.runId) throw new Error('连闯状态转换跨越了不同局次');
  const auth = pendingRunAuth.get(previous);
  if (auth) pendingRunAuth.set(next, auth);
  const pending = pendingRunWrite.get(previous);
  if (pending) pendingRunWrite.set(next, pending);
  return next;
}

type TransactionResult<T> = T & {
  lockStatus?: StorageLockFailure;
  persisted?: boolean;
  persistenceState?: PersistenceState | CheckpointPersistenceState;
};

/**
 * 复用主存档相同的跨页独占锁协议（测试注入锁 -> Web Locks + IndexedDB -> 纯 Web Locks / 纯 IndexedDB）。
 * 供独立存储键（如演练完成进度与清档纪元）在保持键隔离的同时消除跨标签读写竞争（P2-R5-03）。
 */
export async function runWithExclusiveStorageLock<T>(
  action: () => T,
  options?: {
    lockProvider?: StorageLockProvider;
    verifyAfterAbort?: () => boolean;
  },
): Promise<{ ok: true; value: T } | { ok: false; lockStatus: StorageLockFailure; warning: string }> {
  let verificationFailed = false;
  let lockStatus: StorageLockFailure = 'unavailable';
  try {
    const provider = options?.lockProvider ?? injectedLock;
    if (provider) {
      const value = await provider.request(action);
      return { ok: true, value };
    }
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const idb = typeof indexedDB !== 'undefined' ? indexedDB : undefined;
    const runInIdb = () =>
      withIndexedDbLock(idb!, action, () => {
        verificationFailed = !(options?.verifyAfterAbort?.() ?? false);
        return !verificationFailed;
      });
    if (typeof locks?.request === 'function') {
      const value = (await locks.request(storageLockName, { mode: 'exclusive' }, () =>
        idb ? runInIdb() : action(),
      )) as T;
      return { ok: true, value };
    }
    if (idb) {
      const value = await runInIdb();
      return { ok: true, value };
    }
  } catch {
    lockStatus = 'rejected';
  }
  return {
    ok: false,
    lockStatus,
    warning: verificationFailed
      ? '独占事务中止，暂时无法核实本次写入，请留在当前页重试。'
      : lockWarnings[lockStatus],
  };
}

export async function withStorageTransaction<T extends object>(
  current: CampaignSaveV2,
  io: StorageIO = {},
  action: (tx: StorageTransaction) => T,
): Promise<TransactionResult<T>> {
  let transaction: StorageTransaction;
  const execute = () => {
    transaction = new StorageTransaction(current, io);
    return action(transaction);
  };
  let verificationFailed = false;
  let lockStatus: StorageLockFailure = 'unavailable';
  try {
    const provider = io.lockProvider ?? injectedLock;
    if (provider) return await provider.request(execute);
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const idb = typeof indexedDB !== 'undefined' ? indexedDB : undefined;
    // 所有浏览器写入必须进入同一个对象仓。Web Locks 只做外层协调，拒绝时不打开数据库。
    const enter = () =>
      idb
        ? withIndexedDbLock(idb, execute, () => {
            verificationFailed = !transaction.verifyAfterAbort();
            return !verificationFailed;
          })
        : null;
    const result =
      typeof locks?.request === 'function'
        ? await locks.request(storageLockName, { mode: 'exclusive' }, enter)
        : await enter();
    if (result != null) return result;
  } catch {
    // 请求拒绝或事务中止后不得改用另一把锁。重读仅用于生成本页可恢复状态。
    lockStatus = 'rejected';
  }
  const projection = action(new StorageTransaction(current, io, true));
  return {
    ...projection,
    lockStatus,
    persisted: false,
    persistenceState: 'session_only',
    warning: verificationFailed ? '独占事务中止，暂时无法核实本次写入，请留在当前页重试。' : lockWarnings[lockStatus],
  };
}

/** 实例只在排他锁内使用。临界区内的读、校验、写、回读均同步执行，调用方不能复用锁外快照提交。 */
class StorageTransaction {
  readonly save: CampaignSaveV2;
  readonly stored: OvercontrolRunSave | null;
  /** 最近一次实际读回的断点，独立于下一次写入是否成功。 */
  confirmedRun: OvercontrolRunSave | null;
  readonly missing: boolean;
  readonly runError: boolean;
  readonly blocked: boolean;
  pendingConfirmation: boolean;
  confirmedSave: CampaignSaveV2 | null = null;
  private readonly key: object;

  private submittedRevision?: number;
  private readonly pending: readonly PendingCampaignOperation[];
  readonly source: 'blocked' | 'v1' | 'v2' | 'new';

  constructor(
    currentSave: CampaignSaveV2,
    private readonly io: StorageIO,
    readOnly = false,
  ) {
    const disk = readAuthoritativeCampaignBase(io);
    const run = this.readRun();
    this.key = io.readBackSave ?? readCampaignSaveV2Status;
    const pending = pendingWrites.get(this.key);
    if (
      pending &&
      disk.status === 'ok' &&
      disk.source === 'v2' &&
      (disk.save.saveRevision ?? 0) >= pending.revision &&
      (!pending.settlementId || disk.save.settledRunIds.includes(pending.settlementId))
    ) {
      pendingWrites.delete(this.key);
    }
    this.pendingConfirmation = pendingWrites.has(this.key);
    this.source = disk.status === 'ok' ? disk.source : 'blocked';
    this.missing = this.source === 'v1' || this.source === 'new';
    this.blocked = readOnly || this.pendingConfirmation || disk.status === 'blocked';
    this.stored = run.status === 'ok' ? run.value : null;
    this.confirmedRun = this.stored;
    this.runError = run.status === 'unavailable' || run.status === 'invalid';
    const operations = pendingCampaignSettlements.get(currentSave) ?? [];
    this.pending =
      disk.status === 'ok' && !this.pendingConfirmation
        ? operations.filter((op) => {
            // 首关建档失败时只在原主档上恢复。即使重置后同样没有战役，修订号也已变化。
            if (op.kind === 'init') return !disk.save.campaignProgress && op.baseRevision === (disk.save.saveRevision ?? 0);
            if (op.kind === 'carry') return op.submittedRevision === undefined || (disk.save.saveRevision ?? 0) < op.submittedRevision;
            return !disk.save.settledRunIds.includes(op.payload.runId);
          })
        : operations;
    this.save =
      disk.status === 'ok' && !this.pendingConfirmation
        ? this.retain(replayCampaign(disk.save, this.pending))
        : currentSave;
  }

  retain(next: CampaignSaveV2, operation?: PendingCampaignOperation) {
    if (!operation && !this.pending.length) return next;
    const session = { ...next };
    const operations = operation ? [...this.pending, structuredClone(operation)] : this.pending;
    // 传承没有独立的 runId。已写入但待读回的选择只保留到该次修订确认，避免覆盖后续跨页新选择。
    pendingCampaignSettlements.set(
      session,
      this.submittedRevision === undefined
        ? operations
        : operations.map((op) => (op.kind === 'carry' ? { ...op, submittedRevision: this.submittedRevision } : op)),
    );
    return session;
  }

  get receipts(): SettlementReceipts {
    if (this.io.receipts) return this.io.receipts;
    let receipts = adapterReceipts.get(this.key);
    if (!receipts) {
      receipts = new Map();
      adapterReceipts.set(this.key, receipts);
    }
    return receipts;
  }

  /** 重试原局时，重放已经计算了奖励。直接确认包含该局的完整状态，避免重复计入。 */
  settleCampaign(payload: StageClearPayload): StageClearOutcome;
  settleCampaign(payload: DefeatPayload): ReturnType<typeof applyDefeatScrapPersistence>;
  settleCampaign(payload: StageClearPayload | DefeatPayload) {
    const write = (next: CampaignSaveV2) => !!this.commit(next, payload.runId);
    const kind = 'stageId' in payload ? 'victory' : 'defeat';
    const retry = this.receipts.get(payload.runId);
    if (retry?.kind === kind && !payload.debugTainted && this.save.settledRunIds.includes(payload.runId)) {
      // 重放会先在会话内加入 runId，只有已读到磁盘记录，或本次提交并回读成功，才消费摘要。
      const replayed = this.pending.some(op => op.kind === kind && op.payload.runId === payload.runId);
      const persisted = !this.blocked && (!replayed || write(this.save));
      if (persisted) this.receipts.delete(payload.runId);
      return {
        ...retry.summary,
        next: this.confirmedSave ?? this.save,
        persisted,
        persistenceState: persisted ? ('persisted' as const) : ('session_only' as const),
        warning: persisted ? null : '主档写入未确认，请留在当前页重试。',
      };
    }
    if ('stageId' in payload) {
      const { next, ...summary } = applyStageClearPersistence(this.save, payload, write);
      if (summary.persistenceState === 'session_only') this.receipts.set(payload.runId, { kind: 'victory', summary });
      return {
        ...summary,
        next:
          this.confirmedSave ??
          (summary.persistenceState === 'session_only'
            ? this.retain(next, { kind: 'victory', payload })
            : next),
      };
    }
    const { next, ...summary } = applyDefeatScrapPersistence(this.save, payload, write);
    if (summary.persistenceState === 'session_only') this.receipts.set(payload.runId, { kind: 'defeat', summary });
    return {
      ...summary,
      next:
        this.confirmedSave ??
        (summary.persistenceState === 'session_only' ? this.retain(next, { kind: 'defeat', payload }) : next),
    };
  }

  private readSave() {
    return readAdapter(this.io.readBackSave, readCampaignSaveV2Status);
  }
  private readRun() {
    return readAdapter(this.io.loadRun, readActiveOvercontrolRunStatus);
  }

  verifyAfterAbort(): boolean {
    if (this.blocked || this.pendingConfirmation || this.runError) return false;
    const base = readAuthoritativeCampaignBase(this.io);
    const checkpoint = this.readRun();
    const expected = this.confirmedSave ?? this.save;
    if (
      base.status !== 'ok' ||
      base.source !== (this.confirmedSave ? 'v2' : this.source) ||
      base.save.saveRevision !== expected.saveRevision ||
      base.save.runGeneration !== expected.runGeneration ||
      !sameRunAuth(base.save.activeRunAuth, expected.activeRunAuth) ||
      !expected.settledRunIds.every((id) => base.save.settledRunIds.includes(id))
    )
      return false;
    return this.confirmedRun
      ? checkpoint.status === 'ok' && this.matches(this.confirmedRun, checkpoint.value)
      : checkpoint.status === 'missing';
  }

  /** 主档修订号仅在提交时分配。读不到最新版本时，连同断点变更一起暂停。 */
  commit(next: CampaignSaveV2, settlementId?: string): CampaignSaveV2 | null {
    if (this.blocked || this.pendingConfirmation) return null;
    const before = readAuthoritativeCampaignBase(this.io);
    const previous = this.confirmedSave ?? this.save;
    if (
      before.status !== 'ok' ||
      before.source !== (this.confirmedSave ? 'v2' : this.source) ||
      (before.save.saveRevision ?? 0) !== (previous.saveRevision ?? 0) ||
      before.save.runGeneration !== previous.runGeneration ||
      !sameRunAuth(before.save.activeRunAuth, previous.activeRunAuth)
    )
      return null;
    const revision = (previous.saveRevision ?? 0) + 1;
    if (
      !Number.isSafeInteger(revision) ||
      !Number.isSafeInteger(next.runGeneration) ||
      next.runGeneration < previous.runGeneration
    )
      return null;
    const candidate = { ...next, saveRevision: revision };
    const written = tryWrite(() => {
      if (this.io.persistSave) return this.io.persistSave(candidate);
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(candidate));
      return true;
    });
    if (!written) return null;
    const confirmed = this.readSave();
    if (
      confirmed.status === 'ok' &&
      confirmed.value.saveRevision === revision &&
      confirmed.value.runGeneration === candidate.runGeneration &&
      sameRunAuth(confirmed.value.activeRunAuth, candidate.activeRunAuth) &&
      (!settlementId || confirmed.value.settledRunIds.includes(settlementId))
    ) {
      this.confirmedSave = confirmed.value;
      return confirmed.value;
    }
    this.submittedRevision = revision;
    pendingWrites.set(this.key, { revision, settlementId });
    this.pendingConfirmation = true;
    return null;
  }

  matches(expected: RunRevision | null, stored = this.stored) {
    if (!expected) return !stored;
    if (!stored || !isMatchingOvercontrolRunRevision(stored, expected)) return false;
    return (
      !('selectedRouteStageId' in expected) ||
      fingerprint(stored).stateDigest === fingerprint(expected as OvercontrolRunSave).stateDigest
    );
  }

  /** 确认上一次 setItem 的目标，禁止仅凭递增的修订号接纳另一页的操作。 */
  expectedAfterRead<T extends RunRevision>(active: T, previous: T | null) {
    const pending = pendingRunWrite.get(active);
    if (
      pending &&
      this.stored &&
      pending.runId === active.runId &&
      pending.stateDigest === fingerprint(this.stored).stateDigest
    )
      return this.matches(active) ? active : restoreOvercontrolRun(this.stored);
    if (!this.stored && previous === active && pendingRunAuth.has(active)) return null;
    return previous;
  }

  /** 只有磁盘上的授权身份完整匹配，才把本页待确认的局次提升到新世代。 */
  expired(run: OvercontrolRunSave) {
    const pending = pendingRunAuth.get(run);
    if (pending) {
      if (this.blocked) return false;
      if (
        run.runId !== pending.runId ||
        this.save.runGeneration !== pending.generation ||
        !sameRunAuth(this.save.activeRunAuth, pending) ||
        isRunClosed(this.save, run.runId)
      )
        return true;
      run.runGeneration = pending.generation;
      delete run.baseRunGeneration;
      pendingRunAuth.delete(run);
    }
    const generation = run.baseRunGeneration ?? run.runGeneration ?? 0;
    if (run.baseRunGeneration !== undefined)
      return generation !== this.save.runGeneration || (!!this.stored && !isRunClosed(this.save, this.stored.runId));
    if (generation === this.save.runGeneration)
      return !!this.save.activeRunAuth && this.save.activeRunAuth.runId !== run.runId;
    return (
      generation > this.save.runGeneration ||
      this.stored?.runId !== run.runId ||
      (this.stored.runGeneration ?? 0) !== generation
    );
  }

  checkpointState(active: RunRevision | null): CheckpointPersistenceState {
    if (this.runError || (active && this.blocked && pendingRunAuth.has(active))) return 'unverified';
    if (!active) return 'none';
    return this.matches(active) ? 'persisted' : 'session_only';
  }

  saveRun<T extends OvercontrolRunSave>(next: T, expected: RunRevision | null, creating = false) {
    let target = next;
    const failure = (conflict: boolean, warning: string, unverified = this.runError) => ({
      ok: false,
      conflict,
      persisted: false,
      latestRun: this.stored,
      activeRun: target,
      warning,
      unverified,
    });
    if (this.blocked || this.runError || this.pendingConfirmation)
      return failure(false, this.blocked ? readWarning : '活动断点无法核实，进度仅保留在本页。');
    const replacingClosed = !expected && this.stored && isRunClosed(this.save, this.stored.runId);
    if (
      isRunClosed(this.save, next.runId) ||
      (!creating && this.expired(next)) ||
      (!this.matches(expected) && !replacingClosed) ||
      (this.stored?.runId === next.runId &&
        (creating ||
          (this.stored.revision ?? 0) > (next.revision ?? 0) ||
          this.stored.currentNodeIndex > next.currentNodeIndex))
    )
      return failure(true, '连闯已结束或断点已更新，已阻止覆盖。');

    // 先确认主档授权，再写活动断点。纯内存建局只能在原世代且无其他活动断点时补写。
    if (creating || next.baseRunGeneration !== undefined) {
      const runGeneration = this.save.runGeneration + 1;
      const auth = { runId: next.runId, generation: runGeneration, authToken: createUniqueRunId('runauth') };
      pendingRunAuth.set(target, auth);
      if (!this.commit({ ...this.save, runGeneration, activeRunAuth: auth })) {
        // 真正未写入时仍可按原世代重试。写后回读失败时只允许核实这一笔授权。
        if (!this.pendingConfirmation) pendingRunAuth.delete(target);
        return failure(false, '连闯授权写入未确认，请留在本页重试。', this.pendingConfirmation);
      }
      pendingRunAuth.delete(target);
      target = { ...next, runGeneration };
      delete target.baseRunGeneration;
    }
    const written = tryWrite(() => {
      if (this.io.saveRun) return this.io.saveRun(target);
      window.localStorage.setItem(RUN_STORAGE_KEY_V2, JSON.stringify(target));
      return true;
    });
    if (written) {
      const check = this.readRun();
      const pending = fingerprint(target);
      if (check.status === 'ok' && fingerprint(check.value).stateDigest === pending.stateDigest) {
        this.confirmedRun = check.value;
        pendingRunWrite.delete(target);
        return {
          ok: true,
          conflict: false,
          persisted: true,
          latestRun: check.value,
          activeRun: target,
          warning: null,
          unverified: false,
        };
      }
      pendingRunWrite.set(target, pending);
      return failure(false, '断点写入后暂时无法核实，请留在当前页重试。', true);
    }
    return failure(false, '断点写入未确认，最新进度仅保留在当前页面，刷新可能丢失。');
  }

  clearRun(expected: RunRevision) {
    const check = this.readRun();
    if (this.blocked || this.pendingConfirmation || check.status === 'unavailable' || check.status === 'invalid')
      return { cleared: false, conflict: false, latestRun: this.stored };
    if (check.status === 'missing') {
      this.confirmedRun = null;
      return { cleared: true, conflict: false, latestRun: null };
    }
    if (!this.matches(expected, check.value)) return { cleared: false, conflict: true, latestRun: check.value };
    const cleared =
      tryWrite(() => {
        if (this.io.clearRun) return this.io.clearRun();
        window.localStorage.removeItem(RUN_STORAGE_KEY_V2);
        return true;
      }) && this.readRun().status === 'missing';
    if (cleared) this.confirmedRun = null;
    return { cleared, conflict: false, latestRun: cleared ? null : check.value };
  }
}

export function saveActiveOvercontrolRunCas(next: OvercontrolRunSave, expected: RunRevision | null, io?: StorageIO) {
  return withStorageTransaction(createDefaultCampaignSaveV2(), io, (tx) => {
    // 底层显式新建和替换同样分配世代。已带世代的旧实例只能按原授权补写。
    const creating =
      (expected ? expected.runId !== next.runId : tx.save.runGeneration === 0) &&
      next.runGeneration === undefined &&
      next.baseRunGeneration === undefined;
    const result = tx.saveRun(next, expected, creating);
    const checkpointPersistenceState: CheckpointPersistenceState = result.unverified
      ? 'unverified'
      : result.persisted
        ? 'persisted'
        : tx.checkpointState(result.activeRun);
    return { ...result, nextRun: result.activeRun, confirmedRun: tx.confirmedRun, checkpointPersistenceState };
  });
}

export function clearActiveOvercontrolRunCas(expected: RunRevision, io?: StorageIO) {
  return withStorageTransaction(createDefaultCampaignSaveV2(), io, (tx) => tx.clearRun(expected));
}

export function saveDebugPreference(current: CampaignSaveV2, enabled: boolean) {
  return withStorageTransaction(current, {}, (tx) => {
    const persisted =
      !tx.blocked &&
      tryWrite(() => {
        const value = enabled ? '1' : '0';
        window.localStorage.setItem(DEBUG_MODE_STORAGE_KEY, value);
        return window.localStorage.getItem(DEBUG_MODE_STORAGE_KEY) === value;
      });
    return { persisted };
  });
}

/** 保留设置时直接替换主档，避免先删除主档导致设置丢失或重新迁移旧档。 */
export function clearAllSaveData(
  current: CampaignSaveV2,
  io?: StorageIO & {
    removeKey?: (key: string) => void;
    preserveSettings?: boolean;
  },
) {
  return withStorageTransaction(current, io, (tx) => {
    const failed = (warning: string) => ({ cleared: false, persisted: false, next: current, warning });
    // 拒锁时事务仍会执行只读回调。主档和断点均可读时才能开始清档。
    if (tx.blocked || tx.runError) return failed('本地档案暂时无法读写，请稍后重试清档。');

    const removeKey = io?.removeKey ?? ((key: string) => window.localStorage.removeItem(key));
    const keys = [STORAGE_KEY, RUN_STORAGE_KEY_V2, DEBUG_RUN_STORAGE_KEY];
    let next = createDefaultCampaignSaveV2();
    if (io?.preserveSettings === false) {
      keys.push(STORAGE_KEY_V2);
    } else {
      const settings = tx.source === 'new' ? current.settings : tx.save.settings;
      const confirmed = tx.commit({ ...next, settings: { ...settings }, runGeneration: tx.save.runGeneration + 1 });
      const fields = Object.keys(settings) as (keyof PlayerSettings)[];
      if (!confirmed || fields.some(key => confirmed.settings[key] !== settings[key])) {
        return failed('新档案写入或设置回读失败，请重试清档。');
      }
      next = confirmed;
    }

    for (const key of keys) {
      const removed = tryWrite(() => {
        removeKey(key);
        return true;
      });
      if (!removed) return failed('部分本地档案清除失败，请重试清档。');
    }
    tx.confirmedRun = null;
    return { cleared: true, persisted: true, next, warning: null };
  });
}

export function persistCampaignSaveV2(save: CampaignSaveV2, io?: StorageIO) {
  return withStorageTransaction(save, io, (tx) => ({
    persisted:
      (tx.save.saveRevision ?? 0) === (save.saveRevision ?? 0) &&
      tx.save.runGeneration === save.runGeneration &&
      sameRunAuth(tx.save.activeRunAuth, save.activeRunAuth) &&
      (!tx.missing || !tx.save.campaignFlags.migratedFromV1) &&
      !!tx.commit(save),
  })).then((result) => result.persisted);
}

export type CampaignAction =
  | { kind: 'purchase'; upgradeId: WorkshopUpgradeId }
  | { kind: 'toggle'; upgradeId: WorkshopUpgradeId }
  | { kind: 'carry'; actId: ActId; supply: ActCarryOverSupply | null }
  | { kind: 'init_campaign_progression'; squadId: PlayableSquadId; stageSeed: number; campaignId?: string; replace?: boolean }
  | { kind: 'reconcile_campaign_workshop' }
  | { kind: 'reset_campaign_progression' }
  | { kind: 'preferences'; patch: Partial<Pick<CampaignSaveV2, 'selectedStageId' | 'selectedSquadId' | 'selectedAscensionLevel' | 'selectedCombatIntensity'>> & {
      settings?: Partial<PlayerSettings>; storyIntroSeen?: boolean;
    } };

export function applyCampaignAction(current: CampaignSaveV2, action: CampaignAction, io?: StorageIO) {
  return withStorageTransaction(current, io, tx => {
    const save = tx.save;
    const reject = (warning: string) => ({ next: save, persisted: false, warning });
    if (tx.blocked && action.kind === 'purchase') return reject(readWarning);
    let next: CampaignSaveV2;
    let pending: PendingCampaignOperation | undefined;
    switch (action.kind) {
      case 'purchase': {
        const purchase = purchaseWorkshopUpgrade(save, action.upgradeId);
        if (!purchase.ok) return reject(purchase.error!);
        next = purchase.next;
        break;
      }
      case 'toggle': next = toggleWorkshopUpgrade(save, action.upgradeId); break;
      case 'carry':
        next = setActCarryOver(save, action.actId, action.supply);
        pending = action;
        break;
      case 'init_campaign_progression': {
        if (!save.unlockedSquads.includes(action.squadId)) {
          return reject('所选小队尚未解锁，无法开启新轮战役。');
        }
        if (save.campaignProgress && !action.replace) {
          next = save;
          break;
        }
        const progress = createFreshCampaignProgression({
          campaignId: action.campaignId ?? createUniqueRunId('camp'),
          squadId: action.squadId,
          stageSeed: action.stageSeed,
          workshopLevels: getActiveWorkshopLevels(save),
        });
        next = startCampaign(save, progress);
        if (!save.campaignProgress) pending = { kind: 'init', baseRevision: save.saveRevision ?? 0, progress };
        break;
      }
      case 'reconcile_campaign_workshop': {
        if (!save.campaignProgress) {
          next = save;
          break;
        }
        next = {
          ...save,
          campaignProgress: reconcileCampaignWorkshop(save.campaignProgress, getActiveWorkshopLevels(save)),
        };
        break;
      }
      case 'reset_campaign_progression': {
        next = {
          ...save,
          selectedStageId: '1-1',
          campaignProgress: null,
        };
        break;
      }
      case 'preferences': {
        const { selectedStageId, selectedSquadId, selectedAscensionLevel, selectedCombatIntensity, settings, storyIntroSeen } = action.patch;
        if ((selectedStageId && !save.unlockedStages.includes(selectedStageId)) ||
           (selectedSquadId && !save.unlockedSquads.includes(selectedSquadId)) ||
           (selectedAscensionLevel && selectedAscensionLevel > save.campaignFlags.highestAscensionUnlocked))
          return reject('所选关卡、小队或进阶等级尚未解锁。');
        const nextIntensity: CombatIntensity =
          selectedCombatIntensity === 'overclock'
            ? 'overclock'
            : selectedCombatIntensity === 'standard'
              ? 'standard'
              : (save.selectedCombatIntensity ?? 'standard');
        next = {
          ...save, selectedStageId: selectedStageId ?? save.selectedStageId,
          selectedSquadId: selectedSquadId ?? save.selectedSquadId,
          selectedAscensionLevel: selectedAscensionLevel ?? save.selectedAscensionLevel,
          selectedCombatIntensity: nextIntensity,
          settings: { ...save.settings, ...settings },
          campaignFlags: { ...save.campaignFlags, storyIntroSeen: storyIntroSeen ?? save.campaignFlags.storyIntroSeen },
        };
      }
    }
    const confirmed = tx.commit(next);
    if (!confirmed && action.kind === 'purchase') return reject('购买写入未确认，请核对车间等级和余额后再试。');
    return {
      next: confirmed ?? tx.retain(next, pending),
      persisted: !!confirmed, warning: confirmed ? null : tx.blocked ? readWarning : '保存未确认，当前变更仅在本页生效。',
    };
  });
}

export interface OvercontrolRunTerminalOutcome {
  next: CampaignSaveV2;
  outcome: 'victory' | 'defeat';
  earnedScrap: number;
  /** 主档中已确认存在整轮结算记录，独立于断点清理结果。 */
  rewardPersisted: boolean;
  pendingConfirmation: boolean;
  checkpointPersistenceState: CheckpointPersistenceState;
  /** 兼容旧调用方，等价于 rewardPersisted。 */
  persisted: boolean;
  clearedCheckpoint: boolean;
  checkpointCleanupState: CheckpointCleanupState;
  persistenceState: PersistenceState;
  duplicateRunIgnored: boolean;
  staleConflict: boolean;
  rejectedInvalid: boolean;
  isTrial: boolean;
  totalNodes: 2 | 6;
  newlyUnlockedAchievements: string[];
  warning: string | null;
  cleanupWarning: string | null;
}

export type StorageTransactionContext = StorageTransaction;

interface TerminalParams {
  outcome: 'victory' | 'defeat';
  rank?: StageRank | null;
  progress: number;
  kills: number;
  debugTainted?: boolean;
  earnedAchievements?: readonly string[];
  /** null 表示当前实例从未落盘。activeCheckpoint 保留本页最新节点，供失败时核对。 */
  expectedCheckpoint?: RunRevision | null;
  activeCheckpoint?: RunRevision;
}

interface TerminalIO extends StorageIO {
  writer?: (data: CampaignSaveV2) => boolean;
  readBack?: () => CampaignSaveV2 | null;
}

export function settleOvercontrolTerminal(
  tx: StorageTransactionContext, run: OvercontrolRunSave, params: TerminalParams,
): OvercontrolRunTerminalOutcome {
  const base = tx.save;
  const id = getOvercontrolRunSettlementId(run.runId);
  const expected = tx.expectedAfterRead(params.activeCheckpoint ?? run,
    params.expectedCheckpoint === undefined ? run : params.expectedCheckpoint);
  const victory = params.outcome === 'victory';
  const isTrial = run.trialActOnly === 'act1';
  const totalNodes = isTrial ? 2 : 6;
  const result: OvercontrolRunTerminalOutcome = {
    next: base, outcome: params.outcome, earnedScrap: 0, rewardPersisted: false, persisted: false,
    clearedCheckpoint: false, checkpointCleanupState: 'not_applicable', pendingConfirmation: false,
    checkpointPersistenceState: tx.checkpointState(params.activeCheckpoint ?? expected ?? run),
    persistenceState: 'skipped', duplicateRunIgnored: false, staleConflict: false, rejectedInvalid: false,
    isTrial, totalNodes, newlyUnlockedAchievements: [], warning: null, cleanupWarning: null,
  };
  const failure = (): OvercontrolRunTerminalOutcome => {
    const uncertain = result.checkpointPersistenceState === 'unverified' ||
      (result.checkpointPersistenceState === 'session_only' && (!!tx.stored || !!expected));
    const recoverable = result.checkpointPersistenceState === 'persisted';
    return {
      ...result, persistenceState: 'session_only', pendingConfirmation: tx.pendingConfirmation || tx.blocked,
      checkpointCleanupState: uncertain ? 'checkpoint_unverifiable' : recoverable ? 'retained_on_failure' : 'memory_only_unrecoverable',
      warning: uncertain ? '主档写入未确认，当前暂时无法核实本地断点状态，请留在当前页重试。' : recoverable
        ? '主档奖励待确认，已保留本地断点，可刷新后重试。'
        : '主档写入未确认，当前进度仅在本页有效，刷新或关闭页面将丢失进度。请留在当前页重试。',
    };
  };
  const access = canStartOvercontrolRun(base, run);
  if (params.debugTainted || !run.runId.trim() || !access.allowed || (run.totalNodes !== undefined && run.totalNodes !== totalNodes))
    return { ...result, rejectedInvalid: true, warning: access.reason ?? '当前连闯无法结算。' };
  if (victory ? run.phase !== 'victory' : run.phase !== 'in_battle' && run.phase !== 'defeat')
    return { ...result, rejectedInvalid: true, warning: '当前连闯阶段与结算结果不匹配。' };
  if (tx.blocked || tx.runError) return failure();
  const duplicate = base.settledRunIds.includes(id);
  if (!duplicate) {
    if (tx.expired(run) || base.abandonedRunIds?.includes(run.runId) || (expected && expected.runId !== run.runId) ||
        !tx.matches(expected))
      return { ...result, staleConflict: true, warning: '该连闯已放弃或断点已更新，已取消过期结算。' };
    const earnedScrap = computeRunScrapReward({ ...params, mode: 'overcontrol_run', victory });
    const progress = recordOvercontrolRunBestNodes(base, run);
    const clears = isTrial ? 'act1TrialClears' : 'overcontrolRunClears';
    const achievements = victory ? union(base.achievements, params.earnedAchievements ?? []) : base.achievements;
    const confirmed = tx.commit({
      ...progress, ...settleRun(base, id, params.kills, earnedScrap),
      // 纯内存连闯在终局首次恢复写入时，在同一次提交中完成世代分配。
      runGeneration: run.baseRunGeneration !== undefined ? base.runGeneration + 1 : base.runGeneration,
      activeRunAuth: null,
      campaignFlags: victory ? { ...progress.campaignFlags, [clears]: (base.campaignFlags[clears] ?? 0) + 1 } : progress.campaignFlags,
      achievements,
    }, id);
    const newlyUnlockedAchievements = achievements.filter(a => !base.achievements.includes(a));
    if (!confirmed) {
      // 只有确实提交过主档的这张结算单能认领后续确认，写入前失败不能认领其他页面的战果。
      if (tx.pendingConfirmation)
        tx.receipts.set(id, { kind: 'terminal', outcome: params.outcome, totalNodes, earnedScrap, newlyUnlockedAchievements });
      return failure();
    }
    result.next = confirmed;
    result.earnedScrap = earnedScrap;
    result.newlyUnlockedAchievements = newlyUnlockedAchievements;
    result.persistenceState = 'persisted';
  } else {
    const receipt = tx.receipts.get(id);
    if (receipt?.kind === 'terminal' && receipt.outcome === params.outcome && receipt.totalNodes === totalNodes) {
      result.earnedScrap = receipt.earnedScrap;
      result.newlyUnlockedAchievements = receipt.newlyUnlockedAchievements;
      result.persistenceState = 'persisted';
      tx.receipts.delete(id);
    }
  }
  result.duplicateRunIgnored = duplicate;
  result.rewardPersisted = result.persisted = true;
  result.checkpointPersistenceState = 'none';
  if (tx.stored?.runId === run.runId) {
    result.clearedCheckpoint = tx.clearRun(tx.stored).cleared;
    result.checkpointCleanupState = result.clearedCheckpoint ? 'cleaned' : 'pending_cleanup';
    if (!result.clearedCheckpoint)
      result.cleanupWarning = '奖励与记录已确认写入主档；旧断点清理受限，下次启动将自动安全清理且不会重复发奖。';
  }
  return result;
}

export function applyOvercontrolRunTerminalPersistence(
  current: CampaignSaveV2, run: OvercontrolRunSave, params: TerminalParams, io: TerminalIO = {},
) {
  return withStorageTransaction(current, {
    ...io, persistSave: io.writer ?? io.persistSave, readBackSave: io.readBack ?? io.readBackSave,
  }, tx => settleOvercontrolTerminal(tx, run, params));
}

export type OvercontrolRunVictoryOutcome = OvercontrolRunTerminalOutcome;

export function applyOvercontrolRunVictoryPersistence(
  current: CampaignSaveV2, run: OvercontrolRunSave,
  params: Omit<TerminalParams, 'progress' | 'outcome'> & {rank: StageRank}, io?: TerminalIO,
) {
  return applyOvercontrolRunTerminalPersistence(current, run, { ...params, outcome: 'victory', progress: 1 }, io);
}

// ============================================================================
// 保留 V1 全部兼容导出（确保 Round 6 原有单测零回归）
// ============================================================================

export interface VictorySaveOutcome {
  next: SaveDataV1;
  newlyUnlockedCourier: boolean;
  courierPersisted: boolean;
  persisted: boolean;
  skippedDebug: boolean;
}

export function recordVictoryProgress(
  current: SaveDataV1,
  payload: {
    domainId: DomainId;
    kills: number;
    debugTainted: boolean;
    alreadyPersistedCourier?: boolean;
  },
  writer: (data: SaveDataV1) => boolean = persistSaveData,
): VictorySaveOutcome {
  if (payload.debugTainted) {
    const alreadyPersisted = payload.alreadyPersistedCourier ?? current.unlockedSquads.includes('couriers');
    return {
      next: current,
      newlyUnlockedCourier: false,
      courierPersisted: alreadyPersisted,
      persisted: true,
      skippedDebug: true,
    };
  }

  const alreadyUnlockedInMemory = current.unlockedSquads.includes('couriers');
  const alreadyPersisted = payload.alreadyPersistedCourier ?? alreadyUnlockedInMemory;
  const nextUnlocked = alreadyUnlockedInMemory
    ? [...current.unlockedSquads]
    : [...current.unlockedSquads, 'couriers' as SquadId];
  const nextLiberated = current.liberatedDomains.includes(payload.domainId)
    ? [...current.liberatedDomains]
    : [...current.liberatedDomains, payload.domainId];

  const next: SaveDataV1 = {
    ...current,
    liberatedDomains: nextLiberated,
    unlockedSquads: nextUnlocked,
    bestKills: Math.max(current.bestKills, Math.max(0, Math.floor(payload.kills))),
    totalRuns: current.totalRuns + 1,
  };

  const persisted = writer(next);
  const courierPersisted = alreadyPersisted || persisted;
  return {
    next,
    newlyUnlockedCourier: !alreadyPersisted,
    courierPersisted,
    persisted,
    skippedDebug: false,
  };
}

export type VictoryUnlockState =
  | 'none'
  | 'debug'
  | 'unlocked_persisted'
  | 'unlocked_session_only'
  | 'already_owned';

export interface SavePersistenceState {
  saveData: SaveDataV1;
  persistedCourier: boolean;
  victoryUnlockState: VictoryUnlockState;
  saveWarning: string | null;
}

export function createInitialSavePersistenceState(initial: SaveDataV1): SavePersistenceState {
  return {
    saveData: initial,
    persistedCourier: initial.unlockedSquads.includes('couriers'),
    victoryUnlockState: 'none',
    saveWarning: null,
  };
}

export function applySquadSelectionPersistence(
  state: SavePersistenceState,
  squadId: SquadId,
  writer: (data: SaveDataV1) => boolean = persistSaveData,
): SavePersistenceState {
  if (squadId === 'couriers' && !state.saveData.unlockedSquads.includes('couriers')) {
    return state;
  }
  const next: SaveDataV1 = { ...state.saveData, selectedSquadId: squadId };
  const ok = writer(next);
  const nextPersistedCourier = state.persistedCourier || (ok && next.unlockedSquads.includes('couriers'));
  const nextUnlockState: VictoryUnlockState =
    nextPersistedCourier && state.victoryUnlockState === 'unlocked_session_only'
      ? 'unlocked_persisted'
      : state.victoryUnlockState;
  return {
    saveData: next,
    persistedCourier: nextPersistedCourier,
    victoryUnlockState: nextUnlockState,
    saveWarning: ok ? null : '本地存储不可用，当前小队切换仅在本次会话生效。',
  };
}

export function applyVictoryPersistence(
  state: SavePersistenceState,
  payload: { domainId: DomainId; kills: number; debugTainted: boolean },
  writer: (data: SaveDataV1) => boolean = persistSaveData,
): SavePersistenceState {
  const outcome = recordVictoryProgress(
    state.saveData,
    { ...payload, alreadyPersistedCourier: state.persistedCourier },
    writer,
  );
  if (outcome.skippedDebug) {
    return {
      ...state,
      victoryUnlockState: 'debug',
      saveWarning: null,
    };
  }
  if (!outcome.courierPersisted) {
    return {
      saveData: outcome.next,
      persistedCourier: false,
      victoryUnlockState: 'unlocked_session_only',
      saveWarning: null,
    };
  }
  if (outcome.newlyUnlockedCourier) {
    return {
      saveData: outcome.next,
      persistedCourier: true,
      victoryUnlockState: 'unlocked_persisted',
      saveWarning: null,
    };
  }
  return {
    saveData: outcome.next,
    persistedCourier: true,
    victoryUnlockState: 'already_owned',
    saveWarning: outcome.persisted ? null : '本地存储写入失败：本局战绩统计未持久化，已落盘的小队解锁不受影响。',
  };
}
