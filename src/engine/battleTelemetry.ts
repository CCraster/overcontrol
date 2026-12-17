import type { ScoreBreakdown } from './scoring';

/**
 * 渲染层实体池遥测（由 Three.js 场景统计并上报 Debug 面板，杜绝“逻辑有怪、渲染槽溢出成空气敌人”）。
 */
export interface RenderPoolStats {
  logicalEnemies: number;
  renderedEnemies: number;
  droppedEnemies: number;
  logicalActEnemies: number;
  renderedActEnemies: number;
  droppedActEnemies: number;
  logicalProjectiles: number;
  renderedProjectiles: number;
  droppedProjectiles: number;
  activeDrawPools: number;
  totalDrawPools: number;
}

export function createEmptyRenderPoolStats(): RenderPoolStats {
  return {
    logicalEnemies: 0,
    renderedEnemies: 0,
    droppedEnemies: 0,
    logicalActEnemies: 0,
    renderedActEnemies: 0,
    droppedActEnemies: 0,
    logicalProjectiles: 0,
    renderedProjectiles: 0,
    droppedProjectiles: 0,
    activeDrawPools: 0,
    totalDrawPools: 0,
  };
}

/**
 * 引擎侧纯确定性战斗遥测快照（严禁消耗战斗 RNG 或修改任何逻辑状态）。
 */
export interface BattleTelemetrySnapshot {
  tick: number;
  runElapsedSec: number;
  downtimeSec: number;
  downtimeRatio: number;
  currentStreakSec: number;
  longestStreakSec: number;
  hasActiveTarget: boolean;
  activeTargetBreakdown: {
    enemies: number;
    gates: number;
    props: number;
    arenaHazards: number;
  };
  logicalCounts: {
    enemies: number;
    actExclusiveEnemies: number;
    projectiles: number;
    props: number;
    gates: number;
    turrets: number;
  };
  scoreBreakdown: ScoreBreakdown;
}

export interface TelemetryLiveCounts {
  tick: number;
  aliveEnemies: number;
  actExclusiveEnemies: number;
  activeGates: number;
  activeProps: number;
  activeArenaHazards: number;
  projectiles: number;
  turrets: number;
}

export interface TelemetryStepInput extends TelemetryLiveCounts {
  dt: number;
  inRunPhase: boolean;
  hitstopActive: boolean;
}

/**
 * 独立无副作用战斗遥测追踪器：
 * - 口径与独立评测一致：统计跑图阶段内“无存活敌人、无未处理闸门、无未摧毁道具、无场内机关/接力”的无目标空档时长；
 * - 顿帧、暂停、检查站与 Boss 阶段均不计入跑图空档。
 */
export class BattleTelemetryTracker {
  private tick = 0;
  private runElapsedSec = 0;
  private downtimeSec = 0;
  private currentStreakSec = 0;
  private longestStreakSec = 0;
  private hasActiveTarget = false;
  private activeTargetBreakdown = {
    enemies: 0,
    gates: 0,
    props: 0,
    arenaHazards: 0,
  };
  private logicalCounts = {
    enemies: 0,
    actExclusiveEnemies: 0,
    projectiles: 0,
    props: 0,
    gates: 0,
    turrets: 0,
  };

  reset(): void {
    this.tick = 0;
    this.runElapsedSec = 0;
    this.downtimeSec = 0;
    this.currentStreakSec = 0;
    this.longestStreakSec = 0;
    this.hasActiveTarget = false;
    this.activeTargetBreakdown = { enemies: 0, gates: 0, props: 0, arenaHazards: 0 };
    this.logicalCounts = {
      enemies: 0,
      actExclusiveEnemies: 0,
      projectiles: 0,
      props: 0,
      gates: 0,
      turrets: 0,
    };
  }

  syncLiveCounts(counts: TelemetryLiveCounts): void {
    this.tick = counts.tick;
    this.activeTargetBreakdown = {
      enemies: counts.aliveEnemies,
      gates: counts.activeGates,
      props: counts.activeProps,
      arenaHazards: counts.activeArenaHazards,
    };
    this.logicalCounts = {
      enemies: counts.aliveEnemies,
      actExclusiveEnemies: counts.actExclusiveEnemies,
      projectiles: counts.projectiles,
      props: counts.activeProps,
      gates: counts.activeGates,
      turrets: counts.turrets,
    };
    this.hasActiveTarget =
      counts.aliveEnemies > 0 ||
      counts.activeGates > 0 ||
      counts.activeProps > 0 ||
      counts.activeArenaHazards > 0;
  }

  recordFixedStep(input: TelemetryStepInput): void {
    this.syncLiveCounts(input);

    if (!input.inRunPhase || input.hitstopActive) {
      this.currentStreakSec = 0;
      return;
    }

    this.runElapsedSec += input.dt;
    if (!this.hasActiveTarget) {
      this.downtimeSec += input.dt;
      this.currentStreakSec += input.dt;
      if (this.currentStreakSec > this.longestStreakSec) {
        this.longestStreakSec = this.currentStreakSec;
      }
    } else {
      this.currentStreakSec = 0;
    }
  }

  getSnapshot(scoreBreakdown: ScoreBreakdown, liveCounts?: TelemetryLiveCounts): BattleTelemetrySnapshot {
    const ratio = this.runElapsedSec > 0 ? this.downtimeSec / this.runElapsedSec : 0;
    const activeTargetBreakdown = liveCounts
      ? {
          enemies: liveCounts.aliveEnemies,
          gates: liveCounts.activeGates,
          props: liveCounts.activeProps,
          arenaHazards: liveCounts.activeArenaHazards,
        }
      : { ...this.activeTargetBreakdown };
    const logicalCounts = liveCounts
      ? {
          enemies: liveCounts.aliveEnemies,
          actExclusiveEnemies: liveCounts.actExclusiveEnemies,
          projectiles: liveCounts.projectiles,
          props: liveCounts.activeProps,
          gates: liveCounts.activeGates,
          turrets: liveCounts.turrets,
        }
      : { ...this.logicalCounts };
    const hasActiveTarget = liveCounts
      ? liveCounts.aliveEnemies > 0 ||
        liveCounts.activeGates > 0 ||
        liveCounts.activeProps > 0 ||
        liveCounts.activeArenaHazards > 0
      : this.hasActiveTarget;
    return {
      tick: liveCounts ? liveCounts.tick : this.tick,
      runElapsedSec: this.runElapsedSec,
      downtimeSec: this.downtimeSec,
      downtimeRatio: Math.max(0, Math.min(1, ratio)),
      currentStreakSec: this.currentStreakSec,
      longestStreakSec: this.longestStreakSec,
      hasActiveTarget,
      activeTargetBreakdown,
      logicalCounts,
      scoreBreakdown,
    };
  }
}
