import { describe, expect, it } from 'vitest';
import { createDefaultRunConfig } from '../../content/campaign';
import type { WeaponId } from '../../content/types';
import {
  buildCombatDamageFeedback,
  computeCombatPrimarySalvoCount,
  resolvePlayerWeaponVisualKind,
} from '../combatFeedback';
import { M1_RELIC_BY_ID } from '../m1Director';
import { M1CoreSimulation, PLAYER_Z } from '../m1Prototype';

const DT = 1 / 60;

describe('战中护盾与收获事件', () => {
  it('挡伤记录消费瞬间的层数，同帧重新获得护盾不改写历史', () => {
    const sim = new M1CoreSimulation(100000);
    sim.startRun();
    sim.debugSetAegis(2);
    sim.debugTriggerDamageCase('shield_block');
    sim.debugTriggerDamageCase('shield_block');
    sim.grantSpecificRelic('thermal_box');
    const { events, snapshot } = sim.step(0);
    const blocks = events.filter(e => e.type === 'squad_damaged');
    expect(blocks).toMatchObject([
      { shielded: true, lost: 0, feedback: { kind: 'shield_block', aegisBefore: 2, aegisAfter: 1 } },
      { shielded: true, lost: 0, feedback: { kind: 'shield_block', aegisBefore: 1, aegisAfter: 0 } },
    ]);
    expect(snapshot.aegisCharges).toBe(1);
    expect(snapshot.damageTakenCount).toBe(0);
  });

  it.each([
    ['gold', 'add', 3, 8, 3],
    ['mul', 'mul', 2, 8, 8],
    ['mul', 'mul', 2, 2, 4],
    ['add', 'add', 5, 8, 5],
    ['bribe', 'bribe', 8, 8, 8],
    ['bribe', 'bribe', 0, 8, 0],
    ['red', 'add', -2, 8, -2],
    ['mirage', 'add', -4, 8, -4],
  ] as const)('实际过门 %s（%s %i，%i 兵），按本次结算发送一次事件', (gateKind, kind, value, troops, delta) => {
    const sim = new M1CoreSimulation(100001);
    sim.startRun();
    sim.debugSetTroops(troops);
    sim['spawnGatePair'](PLAYER_Z, { kind, value, mirage: gateKind === 'mirage' }, { kind: 'add', value: 1 });
    const gate = sim['gates'].at(-2)!;
    if (gateKind === 'gold') Object.assign(gate, { flippedFromRed: true, overclocked: true, label: '+3 ★' });
    const { snapshot, events } = sim.step(DT);
    expect(events.filter(e => e.type === 'gate_entered')).toMatchObject([{
      gateKind, delta, overclocked: gateKind === 'gold', positive: delta >= 0,
    }]);
    expect(snapshot.troopCount).toBe(troops + delta);
    if (gateKind === 'gold') {
      expect(snapshot.overclockTimer).toBe(12);
      expect(snapshot.overclockDuration).toBe(12);
      expect(snapshot.turrets).toHaveLength(1);
    }
    if (gateKind === 'bribe' && !delta) expect(snapshot.aegisCharges).toBe(1);
    expect(sim.step(DT).events.some(e => e.type === 'gate_entered')).toBe(false);
  });

  it('授予、升级、折现分别通知。满槽拒绝和无具体遗物的直接转化互相区分', () => {
    const sim = new M1CoreSimulation(100002);
    sim.startRun();
    const grants = () => sim.step(0).events.filter(e => e.type === 'relic_granted');
    for (const id of ['wrench_14', 'red_estop', 'rock_tape'] as const) {
      expect(sim.grantSpecificRelic(id)).toBe(true);
      expect(sim.grantSpecificRelic(id)).toBe(true);
      const summary = sim.getSnapshot().relicSummaries.find(r => r.id === id)!;
      const def = M1_RELIC_BY_ID[id];
      expect(summary.shortEffect).toBe(def.lv2Desc);
      expect(grants()).toMatchObject([
        { relicId: id, level: 1, name: def.name, shortEffect: def.shortEffect, converted: false },
        { relicId: id, level: 2, name: def.name, shortEffect: def.lv2Desc, converted: false },
      ]);
    }
    expect(sim.grantSpecificRelic('thermal_box')).toBe(false);
    expect(grants()).toEqual([]);
    expect(sim.grantSpecificRelic('wrench_14')).toBe(false);
    sim['grantRelic']('缴获', 1, -10);
    expect(grants()).toMatchObject([
      { converted: true, relicId: 'wrench_14', level: 2 },
      { converted: true, relicId: '', level: 0, x: 1, z: -10 },
    ]);
    expect(sim.getSnapshot().troopCount).toBe(14);
    expect(grants()).toEqual([]);
  });
});

describe('M2 战损统一反馈边界、火力解耦与 7 武器独立视觉弹道', () => {
  it('覆盖 25->19、38->37、18->17、重机甲保底、护盾抵挡与急停反增援 6 类关键边界', () => {
    // 1) 25 -> 19 满编重伤：即使可见站位未缩编，仍抛出离队剪影并标记 heavy_loss
    const f25 = buildCombatDamageFeedback({
      id: 1,
      tick: 10,
      sourceRole: 'cargo_truck',
      x: 0,
      z: 1.45,
      troopsBefore: 25,
      troopsAfter: 19,
      mechsBefore: 1,
      mechsAfter: 1,
    });
    expect(f25.kind).toBe('heavy_loss');
    expect(f25.ejectedVisualCount).toBe(3);

    // 2) 38 -> 37 双机甲降级为单机甲
    const f38 = buildCombatDamageFeedback({
      id: 2,
      tick: 11,
      sourceRole: 'sniper_drone',
      x: 0,
      z: 1.45,
      troopsBefore: 38,
      troopsAfter: 37,
      mechsBefore: 2,
      mechsAfter: 1,
    });
    expect(f38.kind).toBe('mech_downgrade');
    expect(f38.ejectedVisualCount).toBe(1);

    // 3) 18 -> 17 普通流派掉单机甲 -> mech_downgrade
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 404101));
    sim.startRun();
    sim.debugSetBuild(null, null);
    sim.debugSetTroops(18);
    expect(sim.getSnapshot().formation.mechs).toBe(1);
    sim.debugTriggerDamageCase('light_hit');
    const downSnap = sim.getSnapshot();
    expect(downSnap.troopCount).toBe(16);
    expect(downSnap.formation.mechs).toBe(0);
    expect(downSnap.latestDamageFeedback?.kind).toBe('mech_downgrade');
    expect(downSnap.latestDamageFeedback?.mechsBefore).toBe(1);
    expect(downSnap.latestDamageFeedback?.mechsAfter).toBe(0);

    // 4) 18 -> 16 重装机甲核心有保底 1 台机甲，不误报 mech_downgrade
    const heavySim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 404101));
    heavySim.startRun();
    heavySim.debugSetBuild('heavy_mech_flak', null);
    heavySim.debugSetTroops(18);
    expect(heavySim.getSnapshot().formation.mechs).toBe(1);
    heavySim.debugTriggerDamageCase('light_hit');
    const heavySnap = heavySim.getSnapshot();
    expect(heavySnap.formation.mechs).toBe(1);
    expect(heavySnap.latestDamageFeedback?.kind).toBe('light_loss');

    // 5) 护盾抵挡 -> shield_block 且 0 离队剪影
    heavySim.debugTriggerDamageCase('shield_block');
    expect(heavySim.getSnapshot().latestDamageFeedback?.kind).toBe('shield_block');
    expect(heavySim.getSnapshot().latestDamageFeedback?.ejectedVisualCount).toBe(0);

    // 6) 急停从不足 3 员保底到 3 员（netDelta > 0） -> estop_rescue 且 0 离队剪影
    heavySim.debugSetTroops(2);
    heavySim.debugTriggerDamageCase('estop_trigger');
    const estopSnap = heavySim.getSnapshot();
    expect(estopSnap.troopCount).toBe(3);
    expect(estopSnap.latestDamageFeedback?.kind).toBe('estop_rescue');
    expect(estopSnap.latestDamageFeedback?.netDelta).toBe(1);
    expect(estopSnap.latestDamageFeedback?.ejectedVisualCount).toBe(0);
  });

  it('7 种主武器各自生成唯一 visualKind 且与滑步新月刃隔离，中途换枪不影响已飞出弹丸', () => {
    const weapons: readonly WeaponId[] = [
      'rivet_rifle',
      'dual_pulse',
      'arc_coil',
      'overload_gatling',
      'micro_missiles',
      'breach_shotgun',
      'sonic_cannon',
    ];
    const visualKinds = new Set<string>();

    for (const w of weapons) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'engineers', 404101));
      sim.startRun();
      sim.debugSetWeapon(w);
      let foundVisual: string | undefined;
      for (let i = 0; i < 30 && !foundVisual; i++) {
        sim.step(DT);
        const p = sim.getSnapshot().projectiles.find((pr) => pr.source === 'player');
        if (p) {
          foundVisual = p.visualKind;
          expect(p.visualKind).toBe(resolvePlayerWeaponVisualKind(w));
        }
      }
      expect(foundVisual, `武器 ${w} 应生成独立 visualKind`).toBeDefined();
      visualKinds.add(foundVisual!);
    }
    expect(visualKinds.size).toBe(7);
    expect(visualKinds.has('crescent_blade')).toBe(false);

    // 中途换枪：已飞出的声波炮弹丸保持 visualKind='sonic_cannon' 与原 weaponId 不变
    const swapSim = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 404101));
    swapSim.startRun();
    swapSim.debugSetWeapon('sonic_cannon');
    for (let i = 0; i < 25; i++) {
      swapSim.step(DT);
      if (swapSim.getSnapshot().projectiles.some((p) => p.visualKind === 'sonic_cannon')) break;
    }
    const sonicBefore = swapSim.getSnapshot().projectiles.find((p) => p.visualKind === 'sonic_cannon')!;
    expect(sonicBefore).toBeDefined();
    swapSim.debugSetWeapon('arc_coil');
    swapSim.step(DT);
    const sonicAfter = swapSim.getSnapshot().projectiles.find((p) => p.id === sonicBefore.id);
    expect(sonicAfter?.visualKind).toBe('sonic_cannon');
    expect(sonicAfter?.weaponId).toBe('sonic_cannon');

    // 火力解耦函数与既有阈值精确对齐
    expect(computeCombatPrimarySalvoCount(8, 0)).toBe(4);
    expect(computeCombatPrimarySalvoCount(18, 1)).toBe(3);
    expect(computeCombatPrimarySalvoCount(38, 2)).toBe(3);
  });
});
