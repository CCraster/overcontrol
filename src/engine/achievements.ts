import type { M1Snapshot, OmniBehaviorProfile } from './m1Prototype';

/** 只结算可由终态和本局行为验证的成就。重复授予由存档按名称去重。 */
export function evaluateRunAchievements(snap: M1Snapshot, profile: OmniBehaviorProfile): string[] {
  if (snap.status !== 'victory' || snap.debugTainted) return [];
  const result: string[] = [];
  if (snap.stageId === '1-1') result.push('初破封锁');
  if (snap.boss?.bossKind === 'elite' && snap.bossHitsTaken === 0) result.push('无伤精英');
  if (profile.friendlyFireKills >= 5) result.push('借刀大师');
  if (profile.gatesFlipped >= 6) result.push('红门改写王');
  if (snap.breakersCut >= 3) result.push('雷暴断路手');
  if (snap.miragesRevealed >= 3) result.push('破幻之眼');
  if (snap.bossRailInterrupts >= 2) result.push('连续断轨');
  if (snap.boss?.bossKind === 'volt02' && snap.boss.capLeftBroken && snap.boss.capRightBroken)
    result.push('涡轮拆解师');
  if (snap.boss?.masterSwitch?.pulled) {
    result.push('总闸终结者');
    if (snap.runMode === 'overcontrol_run') result.push('全城越权通关');
  }
  return result;
}
