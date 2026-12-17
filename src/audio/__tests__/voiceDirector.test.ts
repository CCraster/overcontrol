import { describe, expect, it } from 'vitest';
import { createDefaultRunConfig, STAGES, type StageId } from '../../content/campaign';
import { ACT_COMBAT_VOICES, STAGE_VOICES, type CombatVoiceCue } from '../../content/stageVoices';
import { getVoiceTier } from '../../content/voices';
import { buildCombatDamageFeedback } from '../../engine/combatFeedback';
import { M1CoreSimulation, type M1Snapshot } from '../../engine/m1Prototype';
import type { SimEvent } from '../../engine/types';
import { VoiceDirector } from '../voiceDirector';

const voice = (lineId: string): SimEvent => ({ type: 'voice', lineId });
const voices = (events: SimEvent[]) => events.flatMap(ev => ev.type === 'voice' ? [ev.lineId] : []);

function damage(preventedBy: 'parry' | 'aegis' | 'dash_shield' | 'estop'): SimEvent {
  const feedback = buildCombatDamageFeedback({
    id: 1, tick: 1, sourceRole: 'drone', x: 0, z: 0, preventedBy,
    troopsBefore: 8, troopsAfter: preventedBy === 'estop' ? 3 : 8, mechsBefore: 0, mechsAfter: 0,
  });
  return { type: 'squad_damaged', x: 0, z: 0, shielded: true, lost: feedback.actualLoss, feedback };
}

function frameRunner(stageId: StageId = '1-1', director = new VoiceDirector()) {
  const sim = new M1CoreSimulation(createDefaultRunConfig(stageId, 'engineers', 100001));
  sim.startRun();
  const base = sim.getSnapshot();
  const frame = (elapsed: number, events: SimEvent[] = [], change: Partial<M1Snapshot> = {}, accepted = true) => {
    const played: string[] = [];
    const snap = {
      ...base, eventBanner: null, stageFormat: { ...base.stageFormat, activeAlert: null },
      enemies: [], props: [], arcConduits: [], stormZones: [], elapsed, ...change,
    };
    director.consume(events, snap, id => {
      if (accepted) played.push(id);
      return accepted;
    });
    return played;
  };
  return { frame, director, sim };
}

describe('关卡对白与引擎语音事件', () => {
  it.each(STAGES)('$id 三队开场、中控、登场和通关由当前关卡决定', stage => {
    const [act, level] = stage.id.split('-');
    const prefix = 'act' + act + '_' + level;
    const host = ['route01', 'volt02', 'omni99'][Number(act) - 1]!;
    const intro = host + '_intro' + (['1-3', '2-1', '3-1'].includes(stage.id) ? '' : '_' + act + '_' + level);
    for (const squad of ['engineers', 'couriers', 'electricians'] as const) {
      const sim = new M1CoreSimulation(createDefaultRunConfig(stage.id, squad, 100001));
      sim.startRun();
      const start = stage.id === '1-3' && squad === 'engineers' ? 'eng_start'
        : prefix + '_start' + (squad === 'couriers' && ['1-2', '1-3'].includes(stage.id) ? '_courier'
          : squad === 'electricians' && stage.id === '1-3' ? '_electrician' : '');
      const opening = voices(sim.step(0).events);
      expect(opening).toContain(start);
      expect(opening).not.toContain('courier_build_online');
      expect(opening).not.toContain('linggong_start');
      const announcements = Array.from({ length: 14 }, () => voices(sim.step(0.25).events)).flat();
      expect(announcements.filter(id => id.includes('_intro'))).toEqual([intro]);
      sim['spawnRoute01Boss']();
      const entry = stage.isActBoss ? host + '_boss_entry' : prefix + '_elite_entry';
      expect(voices(sim.step(0).events)).toContain(entry);
      sim['triggerBossLiberation']();
      const clear = stage.isActBoss ? (act === '3' ? 'omni99_epilogue' : host + '_boss_defeat')
        : prefix + '_clear' + (stage.id === '1-2' && squad === 'couriers' ? '_courier' : '');
      expect(voices(sim.step(0).events)).toEqual([clear]);
      for (const id of [start, intro, entry, clear]) expect(getVoiceTier(id)).toBe('story');
    }
  });

  it.each(['1-1', '2-1', '3-1'] as const)('%s 六类事件分幕，致命重击只产生战败广播', stage => {
    const { sim } = frameRunner(stage);
    sim.step(0);
    const act = sim.getSnapshot().actId;
    const host = { act1: 'route01', act2: 'volt02', act3: 'omni99' }[act];
    const cues: CombatVoiceCue[] = ['gate_flipped', 'golden_gate', 'heavy_loss', 'player_defeat', 'friendly_fire', 'camera_broken'];
    for (const cue of cues) sim['combatVoice'](cue);
    const actual = voices(sim.step(0).events);
    expect(actual).toEqual(cues.map(cue => host + '_' + (cue === 'heavy_loss' ? 'nap_archived' : cue)));
    expect(actual.map(getVoiceTier)).toEqual(['banter', 'tactical', 'banter', 'story', 'tactical', 'banter']);
    sim['damageSquad'](100, 0, 0, 'enemy_swarm');
    expect(voices(sim.step(0).events)).toEqual([host + '_player_defeat']);
  });

  it.each(['2-1', '3-3'] as const)('%s 真实切电只发一次，圣殿切电无大坝变体', stage => {
    const { sim, director } = frameRunner(stage);
    sim.step(0);
    const arena = sim['arena'];
    arena.conduit(1, -30, 10);
    const prop = sim.getSnapshot().props.find(p => p.id === arena.conduits.at(-1)!.breakerId)!;
    arena.cut(prop, null, sim.getSnapshot().actId);
    arena.cut(prop, null, sim.getSnapshot().actId);
    const { events, snapshot } = sim.step(0);
    const id = stage === '3-3' ? 'act3_breaker_cut' : 'act2_breaker_cut';
    expect(voices(events)).toEqual([id]);
    const played: string[] = [];
    director.consume(events, snapshot, line => !!played.push(line));
    expect(played).toEqual([id]);
  });
});

describe('每帧语音选择', () => {
  it.each(STAGES)('$id 中段安全空档仅一次，剧情占用与危险预警暂缓，连续重试隔局播放', stage => {
    const { director, frame } = frameRunner(stage.id);
    const mid = 'act' + stage.id.replace('-', '_') + '_mid';
    expect(STAGE_VOICES[stage.id].mid).toBe(mid);
    const change = { progress: 0.6 };
    expect(frame(10, [], { progress: 0.34 })).toEqual([]);
    expect(frame(20, [], { ...change, status: 'choosing' })).toEqual([]);
    expect(frame(21, [], { ...change, bossAlarm: 1 })).toEqual([]);
    expect(frame(22, [], change, false)).toEqual([]);
    expect(frame(23, [], change)).toEqual([mid]);
    expect(frame(60, [], change)).toEqual([]);
    const retry = director.nextRun();
    expect(frameRunner(stage.id, retry).frame(30, [], change)).toEqual([]);
    expect(frameRunner(stage.id, retry.nextRun()).frame(30, [], change)).toEqual([mid]);
    expect(frameRunner(stage.id).frame(30, [], { progress: 0.66 })).toEqual([]);
  });

  it('2-2 等待真实补丁后安全空档，3-1 等待多次验真', () => {
    const { frame } = frameRunner('2-2');
    expect(frame(10, [], { progress: 0.4 })).toEqual([]);
    expect(frame(11, [{ type: 'patch_pushed', code: 'p', title: 'p' }, voice('volt02_patch_push')], { progress: 0.41 }))
      .toEqual(['volt02_patch_push']);
    expect(frame(17, [], { progress: 0.45 })).toEqual(['act2_2_mid']);
    const audit = frameRunner('3-1').frame;
    expect(audit(11, [], { progress: 0.42, miragesRevealed: 1 })).toEqual([]);
    expect(audit(13, [], { progress: 0.44, miragesRevealed: 2 })).toEqual(['act3_1_mid']);
  });

  it('急停、低兵、弹反与护盾同帧按风险选择，滑步护盾不算弹反', () => {
    const { frame } = frameRunner();
    const blocked = [damage('aegis'), damage('parry')];
    expect(frame(0, [damage('dash_shield')])).toEqual([]);
    expect(frame(1, [...blocked, damage('estop')], { troopCount: 3 })).toEqual(['combat_estop_rescue']);
    expect(frame(2, [], { troopCount: 3 })).toEqual([]);
    expect(frame(22, [], { troopCount: 5 })).toEqual([]);
    expect(frame(23, [], { troopCount: 2 })).toEqual([]);
    frame(24, [], { troopCount: 6 });
    expect(frame(25, blocked, { troopCount: 3 })).toEqual(['combat_low_troops']);
    frame(44);
    expect(frame(45, [], { troopCount: 1 })).toEqual(['combat_low_troops']);
    frame(66);
    expect(frame(67, [], { troopCount: 3 })).toEqual([]);
    expect(frame(68, blocked)).toEqual(['combat_parry_block']);
    expect(frame(74, [damage('aegis')])).toEqual(['combat_aegis_block']);
  });

  it('同帧战败抑制减员和急停，同帧结语仍按故事顺序交付', () => {
    const { frame } = frameRunner('3-2');
    const c = ACT_COMBAT_VOICES.act3;
    expect(frame(20, [voice(c.heavy_loss), damage('estop'), { type: 'defeat' }, voice(c.player_defeat)],
      { status: 'defeat', troopCount: 0 })).toEqual([c.player_defeat]);
    expect(frameRunner('2-3').frame(90, [voice('volt02_boss_defeat'), voice('act2_manifesto_victory')]))
      .toEqual(['volt02_boss_defeat', 'act2_manifesto_victory']);
  });

  it('首局开场与金门同帧也保留首次教学，后续金门走正常节拍', () => {
    const { sim, director } = frameRunner();
    const calls: [string, boolean | undefined][] = [];
    const play = (id: string, tutorial?: boolean) => { calls.push([id, tutorial]); return true; };
    const gold = voice(ACT_COMBAT_VOICES.act1.golden_gate);
    director.consume([voice('act1_1_start'), gold], { ...sim.getSnapshot(), elapsed: 3 }, play);
    director.consume([gold], { ...sim.getSnapshot(), elapsed: 17 }, play);
    expect(calls.filter(c => c[1])).toEqual([[ACT_COMBAT_VOICES.act1.golden_gate, true]]);
  });

  it('3-3 普通战术相隔至少 8.5 秒、最多四句，Boss 期间保留紧急提示', () => {
    const { frame, sim } = frameRunner('3-3');
    const armor = voice('squad_mech_online');
    expect(frame(1, [armor])).toHaveLength(1);
    expect(frame(9.49, [voice('squad_crate_weapon')])).toEqual([]);
    expect(frame(9.5, [voice('squad_crate_weapon')])).toHaveLength(1);
    expect(frame(24, [armor])).toHaveLength(1);
    expect(frame(40, [armor])).toHaveLength(1);
    expect(frame(56, [armor])).toEqual([]);
    sim.jumpToBossPhase2();
    expect(frame(57, [voice('relay_tieshu')])).toEqual([]);
    expect(frame(58, [voice('combat_combo_20')])).toEqual([]);
    expect(frame(60, [voice('omni99_camera_broken')], { boss: sim.getSnapshot().boss })).toEqual([]);
    expect(frame(61, [damage('estop')])).toEqual(['combat_estop_rescue']);
  });

  it('普通翻门等 720ms，金门升级取消翻门；只有实际延长超频才报奖励', () => {
    const { frame } = frameRunner('2-2');
    const c = ACT_COMBAT_VOICES.act2;
    expect(frame(0, [voice(c.gate_flipped)])).toEqual([]);
    expect(frame(0.39)).toEqual([]);
    expect(frame(0.4, [voice(c.golden_gate)])).toEqual([c.golden_gate]);
    expect(frame(0.5)).toEqual([]);
    expect(frame(6, [voice(c.gate_flipped)])).toEqual([]);
    expect(frame(6.71)).toEqual([]);
    expect(frame(6.72)).toEqual([c.gate_flipped]);
    const gate = { type: 'gate_entered', x: 0, z: 0, positive: true, label: '+3', gateKind: 'gold' } as const;
    expect(frame(15, [{ ...gate, overclockExtended: false }])).toEqual([]);
    expect(frame(16, [voice(c.gate_flipped), voice(c.golden_gate), { ...gate, overclockExtended: true }]))
      .toEqual(['combat_golden_overclock']);
    expect(frame(17)).toEqual([]);
  });

  it('1-2 劫车必须成功，劫车优先于连击和普通翻门，空事件帧只报第一次 20 连击', () => {
    const truck = { type: 'obstacle_broken', kind: 'gold_convoy', x: 0, z: -10 } as const;
    const { frame } = frameRunner('1-2');
    expect(frame(0, [], { combo: 19 })).toEqual([]);
    expect(frame(1, [truck, voice('route01_gate_flipped')], { combo: 22 })).toEqual(['act1_2_convoy_heist']);
    expect(frame(2)).toEqual([]);
    expect(frame(31, [], { combo: 25 })).toEqual([]);
    const other = frameRunner('1-3').frame;
    expect(other(1, [truck])).toEqual([]);
    expect(other(2, [], { combo: 20 })).toEqual(['combat_combo_20']);
    expect(other(35, [], { combo: 21 })).toEqual([]);
  });

  it('战术和闲聊独立限频，达到配额后仍交付急停与剧情', () => {
    const { frame } = frameRunner();
    const armor = voice('squad_mech_online');
    const camera = voice('route01_camera_broken');
    expect(frame(1, [armor])).toHaveLength(1);
    expect(frame(5.9, [voice('squad_crate_weapon')])).toEqual([]);
    expect(frame(6, [voice('squad_crate_weapon')])).toHaveLength(1);
    for (let i = 1; i <= 6; i++) expect(frame(6 + 16 * i, [armor])).toHaveLength(1);
    expect(frame(120, [armor])).toEqual([]);
    expect(frame(121, [damage('estop')])).toEqual(['combat_estop_rescue']);
    expect(frame(122, [voice('route01_boss_entry')])).toEqual(['route01_boss_entry']);
    const late = { progress: 0.7 };
    expect(frame(123, [camera], late)).toHaveLength(1);
    expect(frame(134, [voice('route01_nap_archived')], late)).toEqual([]);
    for (let i = 1; i <= 3; i++) expect(frame(123 + 12 * i, [camera], late)).toHaveLength(1);
    expect(frame(180, [camera], late)).toEqual([]);
  });

  it('M-02：苏念接力语音在 3-1、3-2 与 3-3 击碎假牌匾前全程屏蔽，击碎后才允许播放', () => {
    for (const stageId of ['3-1', '3-2', '3-3'] as const) {
      const { frame } = frameRunner();
      expect(frame(30, [voice('relay_sunian')], { stageId, actId: 'act3' })).toEqual([]);
    }
    const { frame } = frameRunner();
    const afterShatter = {
      stageId: '3-3' as const,
      actId: 'act3' as const,
      boss: { active: true, phase: 2 as const, railTelegraphLane: null, metaPlaque: { active: false, shattered: true } } as M1Snapshot['boss'],
    };
    expect(frame(30, [voice('relay_sunian')], afterShatter)).toEqual(['relay_sunian']);
  });
});
