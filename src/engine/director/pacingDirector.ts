// 固定波次之间仅在场上已清空且离下一波足够远时派出巡逻队。
export interface PacingCheckInput {
  enabled: boolean;
  elapsedSec: number;
  dt: number;
  inRunPhase: boolean;
  hasActiveTarget: boolean;
  scrollDistance: number;
  runDistance: number;
  checkpointDistances: readonly number[];
  beatDistances: readonly number[];
  beatsFired: readonly boolean[];
}

export interface PacingDecision {
  spawnPatrolVanguard: boolean;
  vanguardIndex: number;
}

const MIN_VANGUARD_GAP_SEC = 2.6;
const IDLE_TRIGGER_SEC = 0.72;
const BOUNDARY_GUARD_METERS = 16;
const NEXT_BEAT_GUARD_METERS = 14;
const MAX_VANGUARDS_PER_STAGE = 10;

export class BoundedPacingDirector {
  private lastBeatSec = 0;
  private idleSec = 0;
  private spawnedCount = 0;

  reset(): void {
    this.lastBeatSec = 0;
    this.idleSec = 0;
    this.spawnedCount = 0;
  }

  noteBeatFired(elapsedSec: number): void {
    this.lastBeatSec = elapsedSec;
    this.idleSec = 0;
  }

  evaluate(input: PacingCheckInput): PacingDecision {
    if (!input.enabled || !input.inRunPhase || this.spawnedCount >= MAX_VANGUARDS_PER_STAGE) {
      this.idleSec = 0;
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }

    if (input.hasActiveTarget) {
      this.idleSec = 0;
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }

    this.idleSec += input.dt;
    if (this.idleSec < IDLE_TRIGGER_SEC) {
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }
    if (input.elapsedSec - this.lastBeatSec < MIN_VANGUARD_GAP_SEC) {
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }

    // 检查站和关底 Boss 入口前留出自然呼吸缓冲，绝不贴脸刷怪
    const nextBoundary = this.findNextBoundary(input.scrollDistance, input.checkpointDistances, input.runDistance);
    if (nextBoundary - input.scrollDistance < BOUNDARY_GUARD_METERS) {
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }

    // 仅在正式波次区间内（已开始第 0 波且仍有后续波次）补位巡逻前锋；既尊重 beatsFired 全置 true 的孤立测试，也不在关底前乱插波
    const totalBeats = input.beatsFired.length;
    if (totalBeats <= 0) return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    const nextIdx = input.beatsFired.findIndex((fired) => !fired);
    if (nextIdx <= 0) {
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }
    const nextBeatDist = input.beatDistances[nextIdx]!;
    if (nextBeatDist - input.scrollDistance < NEXT_BEAT_GUARD_METERS) {
      return { spawnPatrolVanguard: false, vanguardIndex: this.spawnedCount };
    }

    this.idleSec = 0;
    this.lastBeatSec = input.elapsedSec;
    const vanguardIndex = this.spawnedCount;
    this.spawnedCount += 1;
    return { spawnPatrolVanguard: true, vanguardIndex };
  }

  private findNextBoundary(
    scrollDistance: number,
    checkpointDistances: readonly number[],
    runDistance: number,
  ): number {
    for (const cp of checkpointDistances) {
      if (cp > scrollDistance + 0.5) return cp;
    }
    return runDistance;
  }
}
