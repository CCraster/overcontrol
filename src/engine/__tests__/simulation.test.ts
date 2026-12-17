import { describe, expect, it } from 'vitest';
import { BLUEPRINTS } from '../../content/blueprints';
import { DOMAINS } from '../../content/domains';
import { SQUADS } from '../../content/squads';
import { OvercontrolSim } from '../simulation';

describe('OVERCONTROL 全局注册表与纯 TS 规则引擎', () => {
  it('完整登记 10 大领域、9 支正交小队与 18 张零废卡核心蓝图', () => {
    expect(DOMAINS).toHaveLength(10);
    expect(SQUADS).toHaveLength(9);
    expect(BLUEPRINTS).toHaveLength(18);
    expect(DOMAINS[0]?.id).toBe('domain-01-logistics');
    expect(DOMAINS[0]?.implemented).toBe(true);
    expect(SQUADS.filter((s) => s.implemented).map((s) => s.id)).toEqual(['engineers', 'couriers', 'electricians']);
  });

  it('离线工程班射翻红门时触发 gate_flipped 并自动焊出支援炮台', () => {
    const sim = new OvercontrolSim({
      domainId: 'domain-01-logistics',
      squadId: 'engineers',
      seed: 42,
    });
    sim.debugGrantBlueprint('bp_fast_override');
    sim.debugSetWeapon('overload_gatling');

    // 对准右车道红门持续开火推进
    const initialGates = sim.getSnapshot().gates;
    const redGate = initialGates.find((g) => g.value < 0);
    expect(redGate).toBeDefined();
    sim.setTargetNormalizedX(redGate!.x > 0 ? 0.65 : -0.65);

    let flipped = false;
    let turretDeployed = false;
    for (let i = 0; i < 360; i += 1) {
      const evs = sim.step(1 / 60);
      if (evs.some((e) => e.type === 'gate_flipped')) flipped = true;
      if (evs.some((e) => e.type === 'turret_deployed')) turretDeployed = true;
      if (flipped && turretDeployed) break;
    }

    expect(flipped).toBe(true);
    expect(turretDeployed).toBe(true);
  });

  it('快运突击队跨车道切换触发滑铲加速与扇形齐射爆发', () => {
    const sim = new OvercontrolSim({
      domainId: 'domain-01-logistics',
      squadId: 'couriers',
      seed: 7,
    });
    sim.setTargetNormalizedX(-0.7);
    let firstBurst = false;
    for (let i = 0; i < 45; i += 1) {
      const evs = sim.step(1 / 60);
      if (evs.some((e) => e.type === 'lane_switched' && e.burst)) firstBurst = true;
    }
    expect(firstBurst).toBe(true);

    // 冷却结束后切回右道应可再次触发爆发
    sim.setTargetNormalizedX(0.75);
    let secondBurst = false;
    for (let i = 0; i < 45; i += 1) {
      const evs = sim.step(1 / 60);
      if (evs.some((e) => e.type === 'lane_switched' && e.burst)) {
        secondBurst = true;
        break;
      }
    }

    expect(secondBurst).toBe(true);
    expect(sim.getSnapshot().dashBoostTimer).toBeGreaterThan(0);
  });

  it('兵力增长自动合体晋升蓝金重装机甲，实体数受控且贴边滑道绝不超出桥面护栏', () => {
    const sim = new OvercontrolSim({
      domainId: 'domain-01-logistics',
      squadId: 'engineers',
      seed: 101,
    });
    sim.debugAddTroops(90);
    const snap = sim.getSnapshot();
    expect(snap.troopCount).toBeLessThanOrEqual(95);
    expect(snap.formation.mechs).toBeLessThanOrEqual(3);
    expect(snap.formation.soldiers + snap.formation.elites).toBeLessThanOrEqual(12);

    // 强行拖到最右与最左极限位置，验证中心 + 半宽严格留在护栏内侧（至少留出 0.2m 可见缝隙）
    sim.setTargetNormalizedX(1);
    for (let i = 0; i < 60; i += 1) sim.step(1 / 60);
    const rightSnap = sim.getSnapshot();
    expect(rightSnap.playerX + 1.84).toBeLessThanOrEqual(rightSnap.roadHalfWidth - 0.25);

    sim.setTargetNormalizedX(-1);
    for (let i = 0; i < 90; i += 1) sim.step(1 / 60);
    const leftSnap = sim.getSnapshot();
    expect(leftSnap.playerX - 1.84).toBeGreaterThanOrEqual(-(leftSnap.roadHalfWidth - 0.25));
  });

  it('1-12 人区间真实 1:1 增长地上步兵数量，开局增兵立竿见影', () => {
    const sim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'engineers', seed: 11 });
    const s8 = sim.getSnapshot().formation;
    expect(s8.mechs).toBe(0);
    expect(s8.elites + s8.soldiers).toBe(8);
    sim.debugAddTroops(4);
    const s12 = sim.getSnapshot().formation;
    expect(s12.mechs).toBe(0);
    expect(s12.elites + s12.soldiers).toBe(12);
  });

  it('三张核心蓝图回归：bp_lane_emp 独立冷却、bp_double_risk 翻蓝后真增 50%、bp_chain_arc 暴击未击杀可跳弧', () => {
    // 1) bp_lane_emp 独立冷却：连续 0.3s 内微抖跨道最多只发 1 道 EMP 波
    const empSim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'engineers', seed: 3 });
    empSim.debugGrantBlueprint('bp_lane_emp');
    let waveCount = 0;
    for (let i = 0; i < 20; i += 1) {
      empSim.setTargetNormalizedX(i % 2 === 0 ? -0.5 : 0.5);
      const evs = empSim.step(1 / 60);
      waveCount += evs.filter((e) => e.type === 'shockwave').length;
    }
    expect(waveCount).toBe(1);

    // 2) bp_double_risk：红门翻蓝并继续充能，过门结算获得 +50% 额外加成
    const riskSim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'engineers', seed: 42 });
    riskSim.debugGrantBlueprint('bp_double_risk');
    riskSim.debugGrantBlueprint('bp_fast_override');
    riskSim.debugSetWeapon('overload_gatling');
    const redGate = riskSim.getSnapshot().gates.find((g) => g.value < 0)!;
    riskSim.setTargetNormalizedX(redGate.x > 0 ? 0.65 : -0.65);
    let enteredLabel = '';
    for (let i = 0; i < 360; i += 1) {
      const evs = riskSim.step(1 / 60);
      const ge = evs.find((e) => e.type === 'gate_entered');
      if (ge && ge.type === 'gate_entered') {
        enteredLabel = ge.label;
        break;
      }
    }
    expect(Number(enteredLabel.replace('+', ''))).toBeGreaterThanOrEqual(6);

    // 3) bp_chain_arc：Boss P2 暴击命中未击杀的散热电容时触发真实 chain_arc 事件（或邻近多敌时）
    const arcSim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'couriers', seed: 55 });
    arcSim.debugGrantBlueprint('bp_chain_arc');
    arcSim.debugGrantBlueprint('bp_lane_crit');
    arcSim.debugGrantBlueprint('bp_lane_crit');
    arcSim.debugJumpToBoss(1);
    // 跳过 intro 进入 P1，让 P1 放无人机，切道叠暴击验证链弧事件
    let sawChainArc = false;
    for (let i = 0; i < 420; i += 1) {
      arcSim.setTargetNormalizedX(i % 40 < 20 ? -0.6 : 0.6);
      const evs = arcSim.step(1 / 60);
      if (evs.some((e) => e.type === 'chain_arc')) {
        sawChainArc = true;
        break;
      }
    }
    expect(sawChainArc).toBe(true);
  });

  it('不可破坏防暴路障真实拦截实弹并发出 prop_blocked 弹反事件', () => {
    const sim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'engineers', seed: 77 });
    sim.debugJumpToBoss(1);
    let blocked = false;
    // 在 P1 中路等待 Boss 空投集装箱并持续开火
    for (let i = 0; i < 420; i += 1) {
      const evs = sim.step(1 / 60);
      if (evs.some((e) => e.type === 'prop_blocked')) {
        blocked = true;
        break;
      }
    }
    expect(blocked).toBe(true);
  });

  it('ROUTE-01 二阶段展开动态偏转盾并部署左右散热电容，击破后强制破盾并可推进至三阶段含红激光预警直至胜利', () => {
    const sim = new OvercontrolSim({
      domainId: 'domain-01-logistics',
      squadId: 'engineers',
      seed: 2026,
    });
    sim.debugJumpToBoss(2);
    const snapP2 = sim.getSnapshot();
    expect(snapP2.boss?.phase).toBe(2);
    expect(snapP2.boss?.shieldActive).toBe(true);
    expect(snapP2.enemies.filter((e) => e.kind === 'capacitor')).toHaveLength(2);

    // 切道分别击毁左侧与右侧散热电容，触发破盾，并验证 P3 确实发出双道激光扫射预警而非 2 秒秒杀
    sim.debugAddTroops(45);
    sim.debugGrantBlueprint('bp_split_shot');
    sim.debugGrantBlueprint('bp_overclock_rpm');

    let shieldBroken = false;
    let reachedP3 = false;
    let sawLaserWarning = false;
    let won = false;
    for (let i = 0; i < 3600; i += 1) {
      const targetNorm = i % 120 < 60 ? -0.78 : 0.78;
      sim.setTargetNormalizedX(targetNorm);
      const evs = sim.step(1 / 60);
      if (evs.some((e) => e.type === 'boss_shield_broken')) shieldBroken = true;
      if (evs.some((e) => e.type === 'boss_phase' && e.phase === 3)) reachedP3 = true;
      if (sim.getSnapshot().warnings.some((w) => w.kind === 'laser_sweep')) sawLaserWarning = true;
      if (evs.some((e) => e.type === 'victory')) {
        won = true;
        break;
      }
    }

    expect(shieldBroken).toBe(true);
    expect(reachedP3).toBe(true);
    expect(sawLaserWarning).toBe(true);
    expect(won).toBe(true);
  });

  it('双层堆叠蓝图（快速焊装/应急肾上腺）、护盾击退与检查站直达全生效', () => {
    const sim = new OvercontrolSim({ domainId: 'domain-01-logistics', squadId: 'engineers', seed: 303 });
    sim.debugAddTroops(10); // 18 troops
    sim.debugGrantBlueprint('bp_mech_threshold'); // 门槛 10 -> 8: floor((18-4)/8) = 1
    expect(sim.getSnapshot().formation.mechs).toBe(1);
    sim.debugGrantBlueprint('bp_mech_threshold'); // 门槛 8 -> 6: floor((18-4)/6) = 2
    expect(sim.getSnapshot().formation.mechs).toBe(2);

    sim.debugJumpToCheckpoint();
    const cpSnap = sim.getSnapshot();
    expect(cpSnap.phase).toBe('checkpoint');
    expect(cpSnap.checkpointBlueprints).toHaveLength(3);
    expect(cpSnap.checkpointRoutes).toHaveLength(2);
    sim.resolveCheckpoint(cpSnap.checkpointBlueprints[0]!, cpSnap.checkpointRoutes[0]!.id);
    expect(sim.getSnapshot().phase).toBe('playing');
    expect(sim.getSnapshot().segment).toBe(2);
  });
});
