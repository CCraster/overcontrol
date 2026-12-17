import {
  CONTENT_VERSION,
  isWeaponModuleId,
  PLAYABLE_SQUAD_MAP,
  RULESET_VERSION,
  STAGE_MAP,
  type FormalWeaponId,
  type PlayableSquadId,
  type StageId,
} from '../content/campaign';
import { CAMPAIGN_RELIC_POOLS } from '../engine/m1Director';
import type { M1CoreBuildId, M1RelicId, M1SynergyId } from '../engine/m1Director';
import {
  CAMPAIGN_ENTRY_TROOP_CAP,
  CAMPAIGN_ENTRY_TROOP_FLOOR,
  CAMPAIGN_MAX_ENTRY_AEGIS,
  CAMPAIGN_OVERCLOCK_MAX_TIER,
  CAMPAIGN_RELIC_LEVEL_CAP,
  CAMPAIGN_RELIC_SLOT_CAP,
  applyCampaignWorkshop,
  normalizeCampaignWorkshop,
  normalizeFormalWeapon,
  type CampaignCarryOverConfig,
  type CampaignProgressionSaveV1,
} from './progression';

const VALID_CORES = new Set<M1CoreBuildId>(['missile_turrets', 'courier_afterimage', 'heavy_mech_flak']);
const VALID_SYNERGIES = new Set<M1SynergyId>(['chain_overload', 'twin_barrages', 'aegis_overdrive']);

function readBaseResource(base: unknown, total: unknown, bonus: number, min: number, max: number): number {
  if (typeof base === 'number' && Number.isFinite(base)) return Math.max(min, Math.min(max, Math.floor(base)));
  if (typeof total !== 'number' || !Number.isFinite(total)) return min;
  return Math.max(min, Math.min(max, Math.floor(total) - bonus));
}

/**
 * 校验并净化持久化读取的九关战役进度快照（防伪造字段、跨版本串脏或非法装备组合）。
 */
export function sanitizeCampaignProgressionSave(
  raw: unknown,
  unlockedStages: readonly StageId[],
  unlockedSquads: readonly PlayableSquadId[],
): CampaignProgressionSaveV1 | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion !== 1) return null;
  if (typeof r.campaignId !== 'string' || !r.campaignId.trim()) return null;
  if (typeof r.nextStageId !== 'string' || !(r.nextStageId in STAGE_MAP)) return null;
  const nextStageId = r.nextStageId as StageId;
  if (!unlockedStages.includes(nextStageId)) return null;
  if (typeof r.squadId !== 'string' || !(r.squadId in PLAYABLE_SQUAD_MAP)) return null;
  const squadId = r.squadId as PlayableSquadId;
  if (!unlockedSquads.includes(squadId)) return null;
  if (r.rulesetVersion !== RULESET_VERSION || r.contentVersion !== CONTENT_VERSION) return null;

  const actId = STAGE_MAP[nextStageId].actId;
  const stageSeed =
    typeof r.stageSeed === 'number' && Number.isFinite(r.stageSeed) && r.stageSeed > 0
      ? Math.floor(r.stageSeed)
      : 404101;
  const revision =
    typeof r.revision === 'number' && Number.isFinite(r.revision) && r.revision >= 1
      ? Math.floor(r.revision)
      : 1;
  const coreBuild =
    typeof r.coreBuild === 'string' && VALID_CORES.has(r.coreBuild as M1CoreBuildId)
      ? (r.coreBuild as M1CoreBuildId)
      : null;
  const synergyBuild =
    coreBuild && typeof r.synergyBuild === 'string' && VALID_SYNERGIES.has(r.synergyBuild as M1SynergyId)
      ? (r.synergyBuild as M1SynergyId)
      : null;
  const permanentWeaponId: FormalWeaponId = normalizeFormalWeapon(
    typeof r.permanentWeaponId === 'string' ? r.permanentWeaponId : undefined,
    squadId,
  );
  const rawOverclock = typeof r.overclockTier === 'number' && Number.isFinite(r.overclockTier) ? Math.floor(r.overclockTier) : 0;
  const overclockTier = Math.max(0, Math.min(CAMPAIGN_OVERCLOCK_MAX_TIER[actId], rawOverclock)) as 0 | 1 | 2 | 3;

  const validRelics = new Set(CAMPAIGN_RELIC_POOLS[actId].map((relic) => relic.id));
  const ownedRelics: Partial<Record<M1RelicId, 1 | 2>> = {};
  if (r.ownedRelics && typeof r.ownedRelics === 'object') {
    for (const [k, v] of Object.entries(r.ownedRelics as Record<string, unknown>)) {
      if (validRelics.has(k as M1RelicId) && (v === 1 || v === 2)) {
        ownedRelics[k as M1RelicId] = v;
      }
    }
  }
  const slotCap = CAMPAIGN_RELIC_SLOT_CAP[actId];
  const equippedRelics: M1RelicId[] = [];
  if (Array.isArray(r.equippedRelics)) {
    for (const item of r.equippedRelics) {
      if (
        typeof item === 'string' &&
        validRelics.has(item as M1RelicId) &&
        ownedRelics[item as M1RelicId] &&
        !equippedRelics.includes(item as M1RelicId) &&
        equippedRelics.length < slotCap
      ) {
        equippedRelics.push(item as M1RelicId);
      }
    }
  }

  const levels = normalizeCampaignWorkshop(r.appliedWorkshopSnapshot);
  const floor = CAMPAIGN_ENTRY_TROOP_FLOOR[actId];
  // 旧快照只记录加成后的总量。已封顶时按能确认的剩余量恢复，之后保存独立基准。
  const baseTroops = readBaseResource(
    r.baseTroops, r.troops, levels.ws_squad_reserve ?? 0, floor, CAMPAIGN_ENTRY_TROOP_CAP[actId],
  );
  const baseAegis = readBaseResource(
    r.baseAegisCharges, r.aegisCharges, levels.ws_aegis_plate ?? 0, 0, CAMPAIGN_MAX_ENTRY_AEGIS,
  );
  const rawEstops =
    typeof r.remainingEstops === 'number' && Number.isFinite(r.remainingEstops) ? Math.floor(r.remainingEstops) : 0;
  const remainingEstops = Math.max(0, Math.min(2, rawEstops));

  return {
    schemaVersion: 1,
    campaignId: r.campaignId,
    revision,
    nextStageId,
    stageSeed,
    squadId,
    permanentWeaponId,
    weaponModules: Array.isArray(r.weaponModules) ? [...new Set(r.weaponModules.filter(isWeaponModuleId))] : [],
    coreBuild,
    synergyBuild,
    overclockTier,
    ownedRelics,
    equippedRelics,
    ...applyCampaignWorkshop(baseTroops, baseAegis, levels),
    remainingEstops,
    rulesetVersion: RULESET_VERSION,
    contentVersion: CONTENT_VERSION,
    sourceSettlementId: typeof r.sourceSettlementId === 'string' ? r.sourceSettlementId : 'migrated',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
  };
}

/**
 * 将持久化进度转为引擎只读进关配置（按目标幕解析遗物槽位、等级与超频预算）。
 */
export function toCampaignCarryOverConfig(
  progress: CampaignProgressionSaveV1,
  targetStageId: StageId = progress.nextStageId,
): CampaignCarryOverConfig {
  const actId = STAGE_MAP[targetStageId].actId;
  const slotCap = CAMPAIGN_RELIC_SLOT_CAP[actId];
  const levelCap = CAMPAIGN_RELIC_LEVEL_CAP[actId];
  const overclockMaxTier = CAMPAIGN_OVERCLOCK_MAX_TIER[actId];
  return {
    campaignId: progress.campaignId,
    revision: progress.revision,
    permanentWeaponId: progress.permanentWeaponId,
    weaponModules: progress.weaponModules?.slice(),
    coreBuild: progress.coreBuild,
    synergyBuild: progress.synergyBuild,
    overclockTier: Math.min(overclockMaxTier, progress.overclockTier) as 0 | 1 | 2 | 3,
    ownedRelics: { ...progress.ownedRelics },
    equippedRelics: progress.equippedRelics.slice(0, slotCap),
    troops: progress.troops,
    aegisCharges: progress.aegisCharges,
    remainingEstops: progress.remainingEstops,
    relicSlotCap: slotCap,
    relicLevelCap: levelCap,
    overclockMaxTier,
  };
}
