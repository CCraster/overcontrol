import {
  CONTENT_VERSION,
  FORMAL_WEAPON_MAP,
  PLAYABLE_SQUAD_MAP,
  RULESET_VERSION,
  STAGE_MAP,
  WORKSHOP_UPGRADE_CONFIGS,
  WORKSHOP_UPGRADE_MAP,
  type ActId,
  type FormalWeaponId,
  type WeaponModuleId,
  type PlayableSquadId,
  type StageId,
  type WorkshopUpgradeId,
} from '../content/campaign';
import type { M1CoreBuildId, M1RelicId, M1SynergyId } from '../engine/m1Director';
import { CAMPAIGN_RELIC_POOLS } from '../engine/m1Director';
import type { M1Snapshot } from '../engine/m1Prototype';

/**
 * M3 方案 B 九关战役成长预算（严格杜绝“第一幕毕业、后六关无脑平推”数值雪崩）：
 * 1. 按幕分阶段解锁遗物槽位与升阶上限（Act 1: 1槽 Lv.1 -> Act 2: 2槽 Lv.2 -> Act 3: 3槽 Lv.2），
 *    保证第一幕结束三遗物满级毕业率严格为 0%（远低于 20% 上限），第二、三幕持续有实质成长；
 * 2. 进关兵力采用“保底恢复 + 收益递减折算 + 按幕软上限”，低兵力过关有托底、高兵力有真实优势，
 *    但绝不直接把超额兵力折现为永久零件；
 * 3. 超频升阶按幕封顶（Act 1: Lv.1 / Act 2: Lv.2 / Act 3: Lv.3），提供有限机制收益而非无限堆伤；
 * 4. 急停次数精确保留余量（用光即 0，绝不每关自动充满），临时武器（过载加特林）关末自动结束不永久化。
 */
export const CAMPAIGN_RELIC_SLOT_CAP: Record<ActId, 1 | 2 | 3> = {
  act1: 1,
  act2: 2,
  act3: 3,
};

export const CAMPAIGN_RELIC_LEVEL_CAP: Record<ActId, 1 | 2> = {
  act1: 1,
  act2: 2,
  act3: 2,
};

export const CAMPAIGN_ENTRY_TROOP_FLOOR: Record<ActId, number> = {
  act1: 8,
  act2: 9,
  act3: 10,
};

export const CAMPAIGN_ENTRY_TROOP_CAP: Record<ActId, number> = {
  act1: 12,
  act2: 14,
  act3: 16,
};

export const CAMPAIGN_OVERCLOCK_MAX_TIER: Record<ActId, 1 | 2 | 3> = {
  act1: 1,
  act2: 2,
  act3: 3,
};

export const CAMPAIGN_MAX_ENTRY_AEGIS = 2;

/**
 * 继承战役分幕阻力校准系数（仅对携带 campaignProgression 的战役局生效；
 * 裸装重打、1-3 黄金基线、全城越权、每日异常与 Patch 进阶均保持 1.0）。
 */
export const CAMPAIGN_INHERITED_ENEMY_HP_SCALE: Record<ActId, number> = {
  act1: 1.06,
  act2: 1.46,
  act3: 1.62,
};

export const CAMPAIGN_INHERITED_BOSS_HP_SCALE: Record<ActId, number> = {
  act1: 1.05,
  act2: 1.46,
  act3: 1.62,
};

export interface CampaignProgressionSaveV1 {
  schemaVersion: 1;
  campaignId: string;
  revision: number;
  nextStageId: StageId;
  stageSeed: number;
  squadId: PlayableSquadId;
  permanentWeaponId: FormalWeaponId;
  weaponModules?: WeaponModuleId[];
  coreBuild: M1CoreBuildId | null;
  synergyBuild: M1SynergyId | null;
  overclockTier: 0 | 1 | 2 | 3;
  /** 全部已收集的遗物与当前等级（持久收藏，不丢失） */
  ownedRelics: Partial<Record<M1RelicId, 1 | 2>>;
  /** 当前幕生效装配中的遗物列表（按幕限制同时生效数量） */
  equippedRelics: M1RelicId[];
  /** 当前关的整编基准，保留护盾封顶前的战果，供车间反复切换时重算。 */
  baseTroops: number;
  baseAegisCharges: number;
  /** 下一关整编后的进关兵力（已计入 appliedWorkshopSnapshot 中的兵力改装） */
  troops: number;
  /** 下一关整编后的进关护盾（已计入 appliedWorkshopSnapshot 中的护盾改装，封顶 2） */
  aegisCharges: number;
  /** 急停按钮精确剩余次数（含 0，绝不自动回满） */
  remainingEstops: number;
  /** 本次出击已折算进整编资源的车间改装等级快照（防反复进出中枢重复发补给） */
  appliedWorkshopSnapshot: Partial<Record<WorkshopUpgradeId, number>>;
  rulesetVersion: string;
  contentVersion: string;
  sourceSettlementId: string;
  updatedAt: string;
}

/** 引擎只读消费的战役继承进关契约 */
export interface CampaignCarryOverConfig {
  campaignId: string;
  revision: number;
  permanentWeaponId: FormalWeaponId;
  weaponModules?: WeaponModuleId[];
  coreBuild: M1CoreBuildId | null;
  synergyBuild: M1SynergyId | null;
  overclockTier: 0 | 1 | 2 | 3;
  ownedRelics: Partial<Record<M1RelicId, 1 | 2>>;
  equippedRelics: readonly M1RelicId[];
  troops: number;
  aegisCharges: number;
  remainingEstops: number;
  relicSlotCap: 1 | 2 | 3;
  relicLevelCap: 1 | 2;
  overclockMaxTier: 1 | 2 | 3;
}

export function normalizeFormalWeapon(
  weaponId: string | undefined,
  fallbackSquadId: PlayableSquadId,
): FormalWeaponId {
  if (weaponId && Object.hasOwn(FORMAL_WEAPON_MAP, weaponId)) {
    return weaponId as FormalWeaponId;
  }
  return PLAYABLE_SQUAD_MAP[fallbackSquadId].weaponId;
}

type WorkshopLevels = CampaignProgressionSaveV1['appliedWorkshopSnapshot'];

export function normalizeCampaignWorkshop(raw: unknown): WorkshopLevels {
  const levels: WorkshopLevels = {};
  if (!raw || typeof raw !== 'object') return levels;
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(WORKSHOP_UPGRADE_MAP, key) || typeof value !== 'number' || !Number.isFinite(value) || value < 1)
      continue;
    const id = key as WorkshopUpgradeId;
    levels[id] = Math.min(WORKSHOP_UPGRADE_MAP[id].maxLevel, Math.floor(value));
  }
  return levels;
}

/** 车间只影响本次出击的总量，整编基准只在进入新关时变化。 */
export function applyCampaignWorkshop(baseTroops: number, baseAegisCharges: number, levels: WorkshopLevels) {
  return {
    baseTroops,
    baseAegisCharges,
    troops: baseTroops + (levels.ws_squad_reserve ?? 0),
    aegisCharges: Math.min(CAMPAIGN_MAX_ENTRY_AEGIS, baseAegisCharges + (levels.ws_aegis_plate ?? 0)),
    appliedWorkshopSnapshot: levels,
  };
}

export function computeCampaignEntryResources(params: {
  endTroops: number;
  endAegis: number;
  nextActId: ActId;
  workshopLevels?: WorkshopLevels;
}) {
  const ws = normalizeCampaignWorkshop(params.workshopLevels);
  const floor = CAMPAIGN_ENTRY_TROOP_FLOOR[params.nextActId];
  const baseCap = CAMPAIGN_ENTRY_TROOP_CAP[params.nextActId];
  const earnedAboveFloor = Math.max(0, params.endTroops - floor);
  const veteranCarry = Math.floor(Math.sqrt(earnedAboveFloor) * 1.15);
  const baseTroops = Math.min(baseCap, floor + veteranCarry);

  // 战果最多保留一层护盾，超过兵力软上限 12 人再奖励一层。
  const carried = Math.min(1, Math.max(0, params.endAegis));
  const surplusBonus = params.endTroops - baseCap >= 12 ? 1 : 0;
  const resources = applyCampaignWorkshop(baseTroops, carried + surplusBonus, ws);
  return {
    ...resources,
    surplusAegisGranted: resources.aegisCharges > carried + (ws.ws_aegis_plate ?? 0),
  };
}

export function createFreshCampaignProgression(params: {
  campaignId: string;
  squadId: PlayableSquadId;
  stageId?: StageId;
  stageSeed: number;
  workshopLevels?: Partial<Record<WorkshopUpgradeId, number>>;
}): CampaignProgressionSaveV1 {
  const stageId = params.stageId ?? '1-1';
  const actId = STAGE_MAP[stageId].actId;
  const ws = normalizeCampaignWorkshop(params.workshopLevels);
  return {
    schemaVersion: 1,
    campaignId: params.campaignId,
    revision: 1,
    nextStageId: stageId,
    stageSeed: params.stageSeed,
    squadId: params.squadId,
    weaponModules: [],
    permanentWeaponId: PLAYABLE_SQUAD_MAP[params.squadId].weaponId,
    coreBuild: null,
    synergyBuild: null,
    overclockTier: 0,
    ownedRelics: {},
    equippedRelics: [],
    ...applyCampaignWorkshop(CAMPAIGN_ENTRY_TROOP_FLOOR[actId], 0, ws),
    remainingEstops: 0,
    rulesetVersion: RULESET_VERSION,
    contentVersion: CONTENT_VERSION,
    sourceSettlementId: 'init',
    updatedAt: new Date().toISOString(),
  };
}

/**
 * 胜利后按九关成长预算整编下一关战役进度（同一结算幂等推进，临时武器不永久化）。
 */
export function advanceCampaignProgressionAfterVictory(params: {
  prev: CampaignProgressionSaveV1 | null;
  victorySnap: M1Snapshot;
  workshopLevels?: Partial<Record<WorkshopUpgradeId, number>>;
  settlementId: string;
  nextSeed: number;
}): CampaignProgressionSaveV1 | null {
  const { prev, victorySnap, settlementId, nextSeed } = params;
  const clearedStage = STAGE_MAP[victorySnap.stageId];
  const nextStageId = clearedStage.nextStageId;
  if (!nextStageId) {
    // 3-3 通关完成整轮九关战役，归档完结（返回 null 表示主线轮次已通关，可开新一轮）
    return null;
  }

  const nextActId = STAGE_MAP[nextStageId].actId;
  const resources = computeCampaignEntryResources({
    endTroops: victorySnap.troopCount,
    endAegis: victorySnap.aegisCharges,
    nextActId,
    workshopLevels: params.workshopLevels,
  });

  // 合并全部已收集的遗物（保留原收藏等级，并纳入本局新获/升阶遗物）
  const ownedRelics: Partial<Record<M1RelicId, 1 | 2>> = { ...(prev?.ownedRelics ?? {}) };
  for (const r of victorySnap.relicSummaries) {
    const id = r.id as M1RelicId;
    if (CAMPAIGN_RELIC_POOLS[clearedStage.actId].some((relic) => relic.id === id)) {
      const lv: 1 | 2 = r.level >= 2 ? 2 : 1;
      ownedRelics[id] = Math.max(ownedRelics[id] ?? 0, lv) as 1 | 2;
    }
  }

  const slotCap = CAMPAIGN_RELIC_SLOT_CAP[nextActId];
  const equippedSet: M1RelicId[] = [];
  for (const id of prev?.equippedRelics ?? []) {
    if (ownedRelics[id] && !equippedSet.includes(id) && equippedSet.length < slotCap) {
      equippedSet.push(id);
    }
  }
  for (const r of victorySnap.relicSummaries) {
    const id = r.id as M1RelicId;
    if (ownedRelics[id] && !equippedSet.includes(id) && equippedSet.length < slotCap) {
      equippedSet.push(id);
    }
  }

  const nextOverclock = Math.min(
    CAMPAIGN_OVERCLOCK_MAX_TIER[nextActId],
    Math.max(0, victorySnap.campaignOverclockTier ?? prev?.overclockTier ?? 0),
  ) as 0 | 1 | 2 | 3;

  // 急停次数严格保存战后真实余量（0 即 0，绝不自动回满）；若本局刚首次获得且未消耗则已是 victorySnap.estopCharges
  const remainingEstops = Math.max(0, Math.min(2, Math.floor(victorySnap.estopCharges)));

  return {
    schemaVersion: 1,
    campaignId: prev?.campaignId ?? `camp-${settlementId}`,
    revision: (prev?.revision ?? 0) + 1,
    nextStageId,
    stageSeed: nextSeed,
    squadId: victorySnap.startingSquadId,
    weaponModules: [...victorySnap.weaponModules],
    permanentWeaponId: normalizeFormalWeapon(victorySnap.permanentWeaponId, victorySnap.startingSquadId),
    coreBuild: victorySnap.coreBuild,
    synergyBuild: victorySnap.synergyBuild,
    overclockTier: nextOverclock,
    ownedRelics,
    equippedRelics: equippedSet,
    baseTroops: resources.baseTroops,
    baseAegisCharges: resources.baseAegisCharges,
    troops: resources.troops,
    aegisCharges: resources.aegisCharges,
    remainingEstops,
    appliedWorkshopSnapshot: resources.appliedWorkshopSnapshot,
    rulesetVersion: RULESET_VERSION,
    contentVersion: CONTENT_VERSION,
    sourceSettlementId: settlementId,
    updatedAt: new Date().toISOString(),
  };
}

/** 同一套改装重复整编时保留修订号，其他情况从战果基准重算。 */
export function reconcileCampaignWorkshop(
  progress: CampaignProgressionSaveV1,
  currentWorkshopLevels: WorkshopLevels,
): CampaignProgressionSaveV1 {
  const levels = normalizeCampaignWorkshop(currentWorkshopLevels);
  const sameWs = WORKSHOP_UPGRADE_CONFIGS.every(
    ({ id }) => (progress.appliedWorkshopSnapshot[id] ?? 0) === (levels[id] ?? 0),
  );
  if (sameWs) return progress;

  return {
    ...progress,
    revision: progress.revision + 1,
    ...applyCampaignWorkshop(progress.baseTroops, progress.baseAegisCharges, levels),
    updatedAt: new Date().toISOString(),
  };
}
