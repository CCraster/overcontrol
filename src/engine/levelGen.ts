import type { WeaponId } from '../content/types';
import { SeededRng } from './rng';
import type { EnemyEntity, GateEntity, PropEntity, RouteBranchId, RouteChoice } from './types';

export interface SegmentBlueprintData {
  segment: 1 | 2 | 3;
  laneCount: 2 | 3;
  roadHalfWidth: number;
  length: number;
  gates: GateEntity[];
  enemies: EnemyEntity[];
  props: PropEntity[];
}

export const PLAYER_Z = 0;
export const RUN_SPEED_BASE = 12.2;

export function getLaneCenterX(lane: number, laneCount: number, roadHalfWidth: number): number {
  const laneWidth = (roadHalfWidth * 2) / laneCount;
  return -roadHalfWidth + laneWidth * (lane + 0.5);
}

export function getLaneIndex(x: number, laneCount: number, roadHalfWidth: number): number {
  const normalized = (x + roadHalfWidth) / (roadHalfWidth * 2);
  const idx = Math.floor(normalized * laneCount);
  return Math.max(0, Math.min(laneCount - 1, idx));
}

export function getCheckpointRoutes(nextSegment: 2 | 3): RouteChoice[] {
  if (nextSegment === 2) {
    return [
      {
        id: 'cargo_risk',
        title: '货运编组桥',
        tag: '高风险 · 超频金门',
        desc: '集装箱封道密集，但刷出高倍率充能红门与金色超频契约。',
        riskLevel: 'high',
      },
      {
        id: 'maintenance_steady',
        title: '旧城维修道',
        tag: '稳健 · 军火补给',
        desc: '路障较少，额外投放军火箱与稳健蓝门，适合快速扩编。',
        riskLevel: 'steady',
      },
    ];
  }
  return [
    {
      id: 'overclock_rush',
      title: '主跨超频快道',
      tag: '高回报 · 双连红门',
      desc: '三车道高速冲刺，密集双连充能红门，适合成型流派雪球翻倍。',
      riskLevel: 'high',
    },
    {
      id: 'armory_prep',
      title: '桥墩军械专线',
      tag: '决战整备 · 重武器',
      desc: '迎战 ROUTE-01 前必出高级重武器军火箱与防撞补兵通道。',
      riskLevel: 'steady',
    },
  ];
}

/**
 * 为第 1 场景「404 峡谷物流桥」编排每一段富有节奏感与博弈张力的微缩桥面关卡。
 * 世界坐标约定：玩家位于 z = 0，向前推进等价于物体从负 z（远处）向 z = 0 逼近。
 */
export function generateLogisticsSegment(
  segment: 1 | 2 | 3,
  branch: RouteBranchId | null,
  rng: SeededRng,
  nextId: () => number,
): SegmentBlueprintData {
  const laneCount: 2 | 3 = segment === 3 ? 3 : 2;
  const roadHalfWidth = laneCount === 3 ? 4.8 : 3.6;
  const length = segment === 1 ? 680 : segment === 2 ? 780 : 820;

  const gates: GateEntity[] = [];
  const enemies: EnemyEntity[] = [];
  const props: PropEntity[] = [];

  const laneW = (roadHalfWidth * 2) / laneCount;
  let pairSeq = 1;

  const addGatePair = (
    z: number,
    specs: Array<{
      lane: number;
      kind: GateEntity['kind'];
      value: number;
      chargeStepHp?: number;
      protocolId?: string;
      label?: string;
      subLabel?: string;
    }>,
  ) => {
    const pairId = pairSeq++;
    for (const spec of specs) {
      const x = getLaneCenterX(spec.lane, laneCount, roadHalfWidth);
      const label =
        spec.label ??
        (spec.kind === 'troop_mul'
          ? `×${spec.value}`
          : spec.value >= 0
            ? `+${spec.value}`
            : `${spec.value}`);
      gates.push({
        id: nextId(),
        pairId,
        lane: spec.lane,
        laneCount,
        x,
        width: laneW * 0.84,
        z,
        kind: spec.kind,
        value: spec.value,
        initialValue: spec.value,
        chargeAccum: 0,
        chargeStepHp: spec.chargeStepHp ?? (segment === 1 ? 34 : segment === 2 ? 48 : 66),
        isOverclocked: spec.kind === 'overclock_contract',
        flippedFromRed: false,
        protocolId: spec.protocolId,
        label,
        subLabel: spec.subLabel,
        consumed: false,
        hitFlash: 0,
      });
    }
  };

  const addDroneWave = (zStart: number, rows: number, cols: number, laneOffsetX: number, hp: number) => {
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const offsetX = (c - (cols - 1) / 2) * 0.85;
        enemies.push({
          id: nextId(),
          kind: 'drone',
          x: laneOffsetX + offsetX,
          z: zStart - r * 1.35,
          radius: 0.42,
          hp,
          maxHp: hp,
          speed: 2.0 + segment * 0.35,
          troopDamage: 1,
          shieldLane: -1,
          shieldTrackTimer: 0,
          shieldLocked: false,
          hitFlash: 0,
          stunTimer: 0,
          dead: false,
        });
      }
    }
  };

  const addShieldbot = (z: number, lane: number, hp: number) => {
    enemies.push({
      id: nextId(),
      kind: 'shieldbot',
      x: getLaneCenterX(lane, laneCount, roadHalfWidth),
      z,
      radius: 0.72,
      hp,
      maxHp: hp,
      speed: 1.5,
      troopDamage: 3,
      shieldLane: lane,
      shieldTrackTimer: 0,
      shieldLocked: false,
      hitFlash: 0,
      stunTimer: 0,
      dead: false,
    });
  };

  const addHeavyMech = (z: number, lane: number, hp: number) => {
    enemies.push({
      id: nextId(),
      kind: 'heavy_mech',
      x: getLaneCenterX(lane, laneCount, roadHalfWidth),
      z,
      radius: 0.92,
      hp,
      maxHp: hp,
      speed: 1.35,
      troopDamage: 4,
      shieldLane: -1,
      shieldTrackTimer: 0,
      shieldLocked: false,
      hitFlash: 0,
      stunTimer: 0,
      dead: false,
    });
  };

  const addCrate = (z: number, lane: number, hp: number, rewardWeaponId: WeaponId) => {
    props.push({
      id: nextId(),
      kind: 'weapon_crate',
      lane,
      x: getLaneCenterX(lane, laneCount, roadHalfWidth),
      z,
      width: 1.45,
      depth: 1.45,
      hp,
      maxHp: hp,
      rewardWeaponId,
      hitFlash: 0,
      destroyed: false,
    });
  };

  const addBarrel = (z: number, lane: number, hp: number) => {
    props.push({
      id: nextId(),
      kind: 'fuel_barrel',
      lane,
      x: getLaneCenterX(lane, laneCount, roadHalfWidth),
      z,
      width: 0.95,
      depth: 0.95,
      hp,
      maxHp: hp,
      hitFlash: 0,
      destroyed: false,
    });
  };

  const addContainer = (z: number, lane: number) => {
    props.push({
      id: nextId(),
      kind: 'container',
      lane,
      x: getLaneCenterX(lane, laneCount, roadHalfWidth),
      z,
      width: laneW * 0.74,
      depth: 2.6,
      hp: 99999,
      maxHp: 99999,
      hitFlash: 0,
      destroyed: false,
    });
  };

  // --- 分段编排节奏 ---
  const stepSpacing = 52;
  const totalBeats = Math.floor((length - 60) / stepSpacing);
  const crateWeapons: WeaponId[] =
    segment === 1
      ? ['overload_gatling', 'breach_shotgun']
      : segment === 2
        ? ['overload_gatling', 'micro_missiles', 'breach_shotgun']
        : ['micro_missiles', 'overload_gatling', 'breach_shotgun'];

  for (let beat = 0; beat < totalBeats; beat += 1) {
    // 首组教学门位于 z=-40（约 3.3 秒准备窗），确保玩家读完开场无线电后仍从容打翻红门
    const z = -(40 + beat * stepSpacing);
    const leftLane = 0;
    const rightLane = laneCount - 1;
    const midLane = laneCount === 3 ? 1 : 0;

    if (beat === 0) {
      // 开场第一帧即见经典“左蓝 +3 / 右红 -4（可打翻）”教学门组 + 军火箱 + 巡检机波次，成长斜率平滑不膨胀
      addGatePair(z, [
        { lane: leftLane, kind: 'troop_add', value: 2 + segment },
        { lane: rightLane, kind: 'troop_add', value: -(3 + segment), chargeStepHp: 32, subLabel: '射击覆写' },
        ...(laneCount === 3
          ? [{ lane: midLane, kind: 'protocol_buff' as const, value: 1, protocolId: 'rpm_up', label: '射速+20%', subLabel: '协议' }]
          : []),
      ]);
      addCrate(z - 16, rightLane, 140 + segment * 65, 'overload_gatling');
      addDroneWave(z - 26, 2, 3, getLaneCenterX(leftLane, laneCount, roadHalfWidth), 42 + segment * 22);
      continue;
    }

    // 交替编排：充能红门抉择 / 协议门 / 军火箱 + 油桶 / 盾卫与精英波次
    const isHighRisk = branch === 'cargo_risk' || branch === 'overclock_rush';
    const isSteady = branch === 'maintenance_steady' || branch === 'armory_prep';

    if (beat % 2 === 1) {
      const redLane = rng.next() > 0.5 ? leftLane : rightLane;
      const otherLane = redLane === leftLane ? rightLane : leftLane;
      const redInit = -(4 + segment * 2 + (isHighRisk ? 2 : 0));

      const specs: Array<{
        lane: number;
        kind: GateEntity['kind'];
        value: number;
        chargeStepHp?: number;
        protocolId?: string;
        label?: string;
        subLabel?: string;
      }> = [
        {
          lane: redLane,
          kind: 'troop_add',
          value: redInit,
          chargeStepHp: isHighRisk ? 28 : 34,
          subLabel: '射击覆写',
        },
        beat === 3 || (isHighRisk && beat === 5)
          ? {
              lane: otherLane,
              kind: 'overclock_contract',
              value: 2,
              protocolId: 'overclock_promote',
              label: '超频合体',
              subLabel: '金门契约',
            }
          : {
              lane: otherLane,
              kind: 'protocol_buff',
              value: 1,
              protocolId: beat % 4 === 1 ? 'split_temp' : 'rpm_up',
              label: beat % 4 === 1 ? '弹道+1' : '射速+20%',
              subLabel: '战术协议',
            },
      ];

      if (laneCount === 3) {
        specs.push({
          lane: midLane,
          kind: 'troop_mul',
          value: 1.5,
          label: '×1.5',
          subLabel: '兵力倍增',
        });
      }
      addGatePair(z, specs);

      // 在门后放置军火箱或燃料桶 + 巡检机波次
      const crateLane = otherLane;
      if (beat === 1 || beat === 5 || (isSteady && beat === 3)) {
        addCrate(z - 22, crateLane, 95 + segment * 55, rng.pick(crateWeapons));
      } else {
        addBarrel(z - 20, crateLane, 50 + segment * 25);
      }

      addDroneWave(
        z - 32,
        2 + (segment >= 2 ? 1 : 0),
        laneCount === 3 ? 4 : 3,
        getLaneCenterX(redLane, laneCount, roadHalfWidth),
        46 + segment * 24 + beat * 6,
      );
    } else {
      // 偶数拍：障碍 + 盾卫 / 重甲精英 + 兵力倍率门
      const obstacleLane = rng.int(0, laneCount - 1);
      if (segment >= 2 || isHighRisk) {
        addContainer(z + 10, obstacleLane);
      }
      const openLane = (obstacleLane + 1) % laneCount;

      addGatePair(z - 12, [
        { lane: openLane, kind: 'troop_add', value: 2 + segment * 2 },
        {
          lane: obstacleLane,
          kind: 'troop_add',
          value: -(4 + segment * 2),
          chargeStepHp: 32 + segment * 8,
          subLabel: '射击覆写',
        },
      ]);

      // 投放 403 自适应盾卫或炭黑重甲精英（提高坦度确保稳定触发 403 锁盾骗道机制）
      if (segment >= 2) {
        addShieldbot(z - 34, openLane, 280 + segment * 150 + beat * 24);
      }
      if (segment === 3 || beat >= 4) {
        addHeavyMech(z - 40, obstacleLane, 340 + segment * 165 + beat * 28);
      } else {
        addDroneWave(
          z - 34,
          2,
          3,
          getLaneCenterX(openLane, laneCount, roadHalfWidth),
          38 + segment * 22,
        );
      }
    }
  }

  // 第 3 段终点前给一座必出重武器军火箱，确保 Boss 战爽感拉满
  if (segment === 3) {
    addCrate(-(length - 62), 1, 180, branch === 'armory_prep' ? 'micro_missiles' : 'overload_gatling');
  }

  return {
    segment,
    laneCount,
    roadHalfWidth,
    length,
    gates,
    enemies,
    props,
  };
}
