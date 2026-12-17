import { SeededRng } from '../engine/rng';
import {
  CONTENT_VERSION,
  DAILY_CHALLENGE_VERSION,
  OMNI_TARGETED_PATCH_CONFIGS,
  PLAYABLE_SQUAD_CONFIGS,
  RULESET_VERSION,
  SCORING_RULESET_VERSION,
  STAGE_MAP,
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type RunConfig,
  type StageId,
} from '../content/campaign';

function hashDailyKey(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface DailyBreachDefinition {
  dateUtc: string;
  challengeId: string;
  title: string;
  briefing: string;
  stageId: StageId;
  squadId: PlayableSquadId;
  seed: number;
  ascensionLevel: 1 | 2 | 3;
  targetedPatchId: OmniTargetedPatchId;
  runConfig: RunConfig;
}

export function formatUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 每日异常统一种子竞速生成器（G10 硬约束）：
 * 仅依赖显式传入的 UTC 日期字符串 + challengeVersion + rulesetVersion，
 * 同日所有玩家获得完全一致的关卡、小队、种子与补丁配置；同局跨午夜绝不中途改种。
 */
export function createDailyBreachDefinition(dateUtc: string = formatUtcDateKey()): DailyBreachDefinition {
  // 保留战场种子的命名空间，旧回放可复用同日地形。题目版本只影响各项独立抽签和成绩身份。
  const battleKey = `${dateUtc}|v2-daily-1|${RULESET_VERSION}|${CONTENT_VERSION}`;
  const seed = (hashDailyKey(battleKey) % 900000) + 100000;
  const draw = (field: string) => new SeededRng(hashDailyKey(`${field}:${DAILY_CHALLENGE_VERSION}|${seed}`)).nextUint32();
  // 跳过教学关，按不同域名分别混洗关卡、小队、难度与补丁。
  const stagePool: readonly StageId[] = ['1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'];
  const stageId = stagePool[draw('stage') % stagePool.length]!;
  const squadCfg = PLAYABLE_SQUAD_CONFIGS[draw('squad') % PLAYABLE_SQUAD_CONFIGS.length]!;
  const squadId = squadCfg.id;
  const ascensionLevel = ((draw('asc') % 3) + 1) as 1 | 2 | 3;
  const patchCfg = OMNI_TARGETED_PATCH_CONFIGS[draw('patch') % OMNI_TARGETED_PATCH_CONFIGS.length]!;
  const targetedPatchId = patchCfg.id;
  const challengeId = `daily-${dateUtc}-${DAILY_CHALLENGE_VERSION}-r${RULESET_VERSION}-c${CONTENT_VERSION}-${SCORING_RULESET_VERSION}`;

  const stageDef = STAGE_MAP[stageId];

  return {
    dateUtc,
    challengeId,
    title: `每日异常 · ${stageDef.code} ${stageDef.title}`,
    briefing: `使用 ${squadCfg.code} ${squadCfg.leaderName} 突破「${patchCfg.title}」与 Patch Lv.${ascensionLevel} 规则组合；今日离线统一题库，通关生成带种子的归档单可晒单同题比拼！`,
    stageId,
    squadId,
    seed,
    ascensionLevel,
    targetedPatchId,
    runConfig: {
      stageId,
      squadId,
      seed,
      mode: 'daily_breach',
      rulesetVersion: RULESET_VERSION,
      contentVersion: CONTENT_VERSION,
      ascensionLevel,
      activeTargetedPatches: [targetedPatchId],
      challengeId,
    },
  };
}
