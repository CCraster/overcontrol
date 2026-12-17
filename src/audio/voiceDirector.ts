import { STAGE_MAP, type StageId } from '../content/campaign';
import { ACT_COMBAT_VOICES, STAGE_VOICES } from '../content/stageVoices';
import { VOICE_MAP, getVoiceTier } from '../content/voices';
import type { M1Snapshot } from '../engine/m1Prototype';
import type { SimEvent } from '../engine/types';

type PlayVoice = (id: string, openingTutorial?: boolean) => boolean;

function unsafeForBanter(s: M1Snapshot) {
  const b = s.boss;
  return s.status !== 'playing' || s.troopCount <= 3 || s.damageFlash > 0 || s.bossAlarm > 0 ||
    s.stageFormat.activeAlert || s.hotfixBanner || s.eventBanner?.tone === 'red' ||
    (b && (
      typeof b.phase !== 'number' ||
      (b.active && (
        b.railTelegraphLane !== null ||
        b.ringAttack?.phase === 'charging' ||
        b.eliteState?.telegraphProgress != null
      )) ||
      b.masterSwitch?.active ||
      b.metaPlaque?.active
    )) ||
    s.arcConduits.some(c => c.state === 'warning' || c.state === 'active') ||
    s.stormZones.some(zone => !zone.struck) ||
    s.enemies.some(e => e.sniperTargetLane !== null && e.sniperLockProgress > 0) ||
    s.props.some(p => !p.destroyed && p.kind === 'laser_wall' && p.z > -22);
}

/** 每次出击单独计数。重开同一连闯节点也可能复用 runId，不能靠 ID 识别新局。 */
export class VoiceDirector {
  private lastTroops?: number;
  private lowArmed = true;
  private lowCount = 0;
  private crossedCombo = false;
  private lastTactical = -Infinity;
  private lastBanter = -Infinity;
  private tacticalCount = 0;
  private banterCount = 0;
  private nextAllowed = new Map<string, number>();
  private taughtGold = false;
  private flipDue?: number;
  private quietUntil = 0;
  private patched = false;
  private relayed = false;
  private intercepted = false;
  private playedMid?: StageId;

  constructor(private readonly previousMid?: StageId) {}

  nextRun() {
    return new VoiceDirector(this.playedMid);
  }

  /** 先等本关特色操作，进度接近区间末尾时使用剩余的安全空档。 */
  private midReady(s: M1Snapshot): boolean {
    if (this.playedMid || this.previousMid === s.stageId || s.boss?.active || s.progress < 0.35 || s.progress > 0.65)
      return false;
    const stage = STAGE_MAP[s.stageId];
    if (stage.checkpointDistances.some(d => Math.abs(s.scrollDistance - d) < 18)) return false;
    if (s.progress >= 0.58) return true;
    switch (s.stageId) {
      case '1-1': return s.barrelsExploded >= 2 || s.gatesFlipped >= 2;
      case '1-2': return this.intercepted || s.segment >= 2;
      case '1-3': return s.segment >= 2;
      case '2-1': return s.breakersCut > 0;
      case '2-2': return this.patched;
      case '2-3': return s.segment === 3;
      case '3-1': return s.miragesRevealed >= 2;
      case '3-2': return this.relayed;
      case '3-3': return s.segment === 3;
    }
  }

  /** 空事件帧也推进翻门等待、兵力、连击与进度。剧情按顺序交付，其他反馈每帧只选一句。 */
  consume(events: readonly SimEvent[], s: M1Snapshot, play: PlayVoice): void {
    if (s.status === 'ready' || s.status === 'paused') return;
    const now = s.elapsed;
    const cues = ACT_COMBAT_VOICES[s.actId];
    const mid = STAGE_VOICES[s.stageId].mid;
    let firstTroops = this.lastTroops;
    let rescue = false;
    let parry = false;
    let aegis = false;
    let heist = false;
    let golden = false;
    let extended = false;
    let story = false;
    let selected: string | undefined;
    let priority = -1;
    const consider = (id: string) => {
      const line = VOICE_MAP[id];
      if (line && line.priority > priority) {
        selected = id;
        priority = line.priority;
      }
    };
    for (const ev of events) {
      switch (ev.type) {
        case 'voice':
          if (getVoiceTier(ev.lineId) === 'story') {
            story = true;
            play(ev.lineId);
          } else if (ev.lineId === cues.gate_flipped) {
            this.flipDue ??= now + 0.72;
          } else if (ev.lineId === cues.golden_gate) {
            golden = true;
          } else {
            consider(ev.lineId);
          }
          break;
        case 'squad_damaged':
          firstTroops ??= ev.feedback?.troopsBefore;
          rescue ||= ev.feedback?.kind === 'estop_rescue';
          parry ||= ev.feedback?.preventedBy === 'parry';
          aegis ||= ev.feedback?.preventedBy === 'aegis';
          if (ev.lost >= 3) this.quietUntil = now + 2;
          break;
        case 'gate_entered':
          extended ||= ev.gateKind === 'gold' && ev.overclockExtended === true;
          break;
        case 'obstacle_broken':
          // 只有实际取得互斥奖励才会发出 gold_convoy 击破事件。
          if (s.stageId === '1-2' && ev.kind === 'gold_convoy') this.intercepted = heist = true;
          break;
        case 'patch_pushed': this.patched = true; break;
        case 'ally_relay': this.relayed = true; break;
        case 'breaker_cut':
          if (s.actId === 'act3') consider('act3_breaker_cut');
          break;
        case 'segment_clear':
        case 'rail_charge':
        case 'omni_ring_burst':
        case 'boss_phase':
        case 'boss_entry':
          this.quietUntil = now + 2;
          break;
      }
    }

    const low = this.lowArmed && (firstTroops ?? 0) > 3 && s.troopCount > 0 && s.troopCount <= 3;
    this.lastTroops = s.troopCount;
    if (low || rescue) this.lowArmed = false;
    else if (s.troopCount >= 6) this.lowArmed = true;
    const combo = !this.crossedCombo && s.combo >= 20;
    this.crossedCombo ||= combo;

    if (golden || extended || heist || story || s.status !== 'playing') this.flipDue = undefined;
    if (s.status !== 'playing') return;
    const tutorial = s.stageId === '1-1' && now <= 18 && !this.taughtGold && (golden || extended);
    if (story && !tutorial) return;
    if (this.flipDue !== undefined && now >= this.flipDue) {
      this.flipDue = undefined;
      consider(cues.gate_flipped);
    }

    // 救命反馈优先，单次受击不得串播减员和格挡。高危提示独立于普通战术配额。
    if (rescue) selected = 'combat_estop_rescue';
    else if (low && this.lowCount < 2) selected = 'combat_low_troops';
    else if (heist) selected = 'act1_2_convoy_heist';
    else if (extended) selected = 'combat_golden_overclock';
    else if (golden) selected = cues.golden_gate;
    else if (parry) consider('combat_parry_block');
    else if (aegis) consider('combat_aegis_block');
    else if (combo) consider('combat_combo_20');

    if (!selected && !this.midReady(s)) return;
    const id = selected ?? mid;
    if (now < (this.nextAllowed.get(id) ?? 0)) return;
    const line = VOICE_MAP[id]!;
    const tactical = getVoiceTier(id) === 'tactical';
    const finale = s.stageId === '3-3';
    // 接力录音与救援提示同为优先级 9。终局接力已有画面和音效提示，声音计入普通战术配额。
    const urgent = tactical && line.priority >= 9 && !(finale && id.startsWith('relay_'));
    if (tactical) {
      // 苏念原录音提及“假牌匾”，在 3-3 实际击碎假牌匾前全程屏蔽（含 3-1/3-2，保留接力画面与特效，M-02）
      if (id === 'relay_sunian' && !s.boss?.metaPlaque?.shattered) return;
      if (!urgent && !tutorial &&
          (this.tacticalCount >= (finale ? 4 : 8) || now - this.lastTactical < (finale ? 8.5 : 5))) return;
    } else {
      if (s.boss?.active || (finale && id !== mid)) return;
      // 在有效区间结束前给本关环境对白留一次机会。
      const limit = !this.playedMid && this.previousMid !== s.stageId && s.progress <= 0.65 && id !== mid ? 3 : 4;
      if (this.banterCount >= limit || now - this.lastBanter < 12 || now < this.quietUntil || unsafeForBanter(s)) return;
    }
    const firstGold = tutorial && (id === cues.golden_gate || id === 'combat_golden_overclock');
    if (!play(id, firstGold)) return;
    if (firstGold) this.taughtGold = true;
    this.nextAllowed.set(id, now + line.cooldownSec);
    if (id === 'combat_low_troops') this.lowCount++;
    if (id === mid) this.playedMid = s.stageId;
    if (tactical) {
      this.lastTactical = now;
      if (!urgent) this.tacticalCount++;
    } else {
      this.lastBanter = now;
      this.banterCount++;
    }
  }
}
