import {
  ACT_MAP,
  ALL_RELIC_MAP,
  FORMAL_WEAPON_MAP,
  OMNI_TARGETED_PATCH_MAP,
  PLAYABLE_SQUAD_MAP,
  STAGE_MAP,
  ULTIMATE_MOD_MAP,
  WORKSHOP_UPGRADE_MAP,
  WEAPON_MODULES,
  type ActCarryOverSupply,
} from '../../content/campaign';
import { M1_CORE_BUILDS, M1_SYNERGY_CARDS, type M1CoreBuildId, type M1SynergyId } from '../m1Director';
import type { CampaignRunConfig } from '../m1Prototype';

type Reader<T> = (value: unknown) => T;
type Fields<T> = { [K in keyof T]-?: Reader<T[K]> };

function invalid(key: string): never {
  throw new TypeError(`无效的战斗配置字段 ${key}`);
}

// 只访问白名单内的自有字段一次，并返回无原型对象，避免全局 Object.prototype 污染渗入配置或嵌套字典。
function readFields<T extends object>(source: unknown, fields: Fields<T>): T {
  if (!source || typeof source !== 'object' || Array.isArray(source)) invalid('config');
  const result = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(fields) as (keyof T & string)[]) {
    const value = Object.hasOwn(source, key) ? Reflect.get(source, key) : undefined;
    const parsed = fields[key](value);
    if (parsed !== undefined) result[key] = parsed;
  }
  return result as T;
}

const optional =
  <T>(read: Reader<T>) =>
  (v: unknown) =>
    v === undefined ? undefined : read(v);
const nullable =
  <T>(read: Reader<T>) =>
  (v: unknown) =>
    v === null ? null : read(v);
const text = (v: unknown) => (typeof v === 'string' ? v : invalid('string'));
const flag = (v: unknown) => (typeof v === 'boolean' ? v : invalid('boolean'));
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : invalid('number'));
const id =
  <K extends string>(map: Record<K, unknown>) =>
  (v: unknown) =>
    typeof v === 'string' && Object.hasOwn(map, v) ? (v as K) : invalid('id');
const oneOf =
  <T extends string | number>(...options: T[]) =>
  (v: unknown) =>
    options.find((key) => key === v) ?? invalid('enum');
const formalWeapon = id(FORMAL_WEAPON_MAP);
const weapon = (v: unknown) => (v === 'overload_gatling' ? v : formalWeapon(v));

function ids<K extends string>(map: Record<K, unknown>) {
  const read = id(map);
  return (v: unknown) => {
    if (!Array.isArray(v)) invalid('array');
    const result: K[] = [];
    // 按下标复制，避开外部数组的迭代器、map 和 toJSON。
    for (let i = 0, n = v.length; i < n; i++) {
      if (!Object.hasOwn(v, i)) invalid('array');
      result.push(read(v[i]));
    }
    return result;
  };
}

function levels<K extends string>(map: Record<K, unknown>) {
  type Levels = Partial<Record<K, number>>;
  const fields = Object.create(null) as Fields<Levels>;
  for (const key of Object.keys(map) as K[]) fields[key] = optional(number);
  return (v: unknown) => readFields<Levels>(v, fields);
}

const carryFields: Fields<NonNullable<CampaignRunConfig['carryOver']>> = {
  troops: optional(number),
  aegisCharges: optional(number),
  coreBuild: optional(
    nullable((v) => (M1_CORE_BUILDS.some((c) => c.id === v) ? (v as M1CoreBuildId) : invalid('coreBuild'))),
  ),
  synergyBuild: optional(
    nullable((v) => (M1_SYNERGY_CARDS.some((c) => c.id === v) ? (v as M1SynergyId) : invalid('synergyBuild'))),
  ),
  weaponId: optional(weapon),
  weaponModules: optional(ids(WEAPON_MODULES)),
  relicLevels: optional(levels(ALL_RELIC_MAP)),
};
const supplyFields: Fields<ActCarryOverSupply> = {
  fromStageId: id(STAGE_MAP),
  actId: id(ACT_MAP),
  kind: oneOf('veterans', 'relic', 'weapon'),
  title: text,
  badgeText: text,
  desc: text,
  bonusTroops: optional(number),
  bonusAegis: optional(number),
  relicId: optional(id(ALL_RELIC_MAP)),
  weaponId: optional(weapon),
};
const campaignProgFields: Fields<NonNullable<CampaignRunConfig['campaignProgression']>> = {
  campaignId: text,
  revision: number,
  permanentWeaponId: formalWeapon,
  weaponModules: optional(ids(WEAPON_MODULES)),
  coreBuild: nullable((v) => (M1_CORE_BUILDS.some((c) => c.id === v) ? (v as M1CoreBuildId) : invalid('coreBuild'))),
  synergyBuild: nullable((v) => (M1_SYNERGY_CARDS.some((c) => c.id === v) ? (v as M1SynergyId) : invalid('synergyBuild'))),
  overclockTier: oneOf(0, 1, 2, 3),
  ownedRelics: levels(ALL_RELIC_MAP) as Reader<NonNullable<CampaignRunConfig['campaignProgression']>['ownedRelics']>,
  equippedRelics: ids(ALL_RELIC_MAP) as Reader<NonNullable<CampaignRunConfig['campaignProgression']>['equippedRelics']>,
  troops: number,
  aegisCharges: number,
  remainingEstops: number,
  relicSlotCap: oneOf(1, 2, 3),
  relicLevelCap: oneOf(1, 2),
  overclockMaxTier: oneOf(1, 2, 3),
};
const configFields: Fields<CampaignRunConfig> = {
  stageId: id(STAGE_MAP),
  squadId: id(PLAYABLE_SQUAD_MAP),
  seed: number,
  mode: oneOf('campaign', 'overcontrol_run', 'daily_breach', 'advanced_patch'),
  rulesetVersion: text,
  contentVersion: text,
  runId: optional(text),
  challengeId: optional(text),
  debugTainted: optional(flag),
  ascensionLevel: optional(oneOf(0, 1, 2, 3, 4, 5)),
  combatIntensity: optional(oneOf('standard', 'overclock')),
  compactRunNode: optional(flag),
  activeTargetedPatches: optional(ids(OMNI_TARGETED_PATCH_MAP)),
  activeUltimateMods: optional(ids(ULTIMATE_MOD_MAP)),
  patchLane: optional(oneOf(0, 1)),
  mitigatedPatch: optional(id(OMNI_TARGETED_PATCH_MAP)),
  metroUses: optional(number),
  remainingEstops: optional(number),
  workshopLevels: optional(levels(WORKSHOP_UPGRADE_MAP)),
  carryOver: optional((v) => readFields(v, carryFields)),
  actCarryOver: optional(nullable((v) => readFields(v, supplyFields))),
  campaignProgression: optional(nullable((v) => readFields(v, campaignProgFields))),
};

export function snapshotRunConfig(source: CampaignRunConfig): CampaignRunConfig {
  const snap = readFields(source, configFields);
  // 硬约束（P0-2）：只有标准战役（mode='campaign' 且 Patch Lv.0）允许挂载九关继承进度，其他模式一律剥离
  if (snap.campaignProgression && (snap.mode !== 'campaign' || (snap.ascensionLevel ?? 0) > 0)) {
    delete snap.campaignProgression;
  }
  return snap;
}
