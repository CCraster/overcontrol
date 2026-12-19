import { useState } from 'react';
import {
  OMNI_TARGETED_PATCH_CONFIGS,
  PLAYABLE_SQUAD_CONFIGS,
  STAGES,
  STAGE_MAP,
  type ExtendedRelicId,
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type StageId,
} from '../content/campaign';
import type { WeaponId } from '../content/types';
import {
  DEBUG_BOSS_SHORTCUTS,
  DEBUG_DAMAGE_CASES,
  DEBUG_SPAWN_OPTIONS,
  DEBUG_TIME_SCALES,
  DEBUG_WEAPON_OPTIONS,
  getStageBeatCount,
  getStageDebugPhases,
  type DebugDamageCaseId,
  type DebugPhasePresetId,
  type DebugSpawnId,
  type DebugTimeScale,
} from '../debug/scenarios';
import {
  M1_RELIC_DEFS,
  type M1CoreBuildId,
  type M1SynergyId,
} from '../engine/m1Director';
import {
  OVERCONTROL_MECHANIC_HP_BALANCE_SCALE,
  OVERCONTROL_SWARM_HP_BALANCE_SCALE,
  type M1Snapshot,
} from '../engine/m1Prototype';
import type { V2DebugOptions, V2RenderMetrics } from './FirstSceneShowcase';

type DebugTabId = 'stage' | 'loadout' | 'sandbox' | 'telemetry';

const CORE_DEBUG_OPTIONS: readonly { id: M1CoreBuildId; label: string }[] = [
  { id: 'missile_turrets', label: '导弹炮台' },
  { id: 'courier_afterimage', label: '残影月刃' },
  { id: 'heavy_mech_flak', label: '重装机甲' },
];

const SYNERGY_DEBUG_OPTIONS: readonly { id: M1SynergyId; label: string }[] = [
  { id: 'chain_overload', label: '链闪过载' },
  { id: 'twin_barrages', label: '双倍齐射' },
  { id: 'aegis_overdrive', label: '破核护盾' },
];

const PRESET_SEEDS = [100001, 404101, 404901, 738343, 990357] as const;

export interface V2DebugOverlayProps {
  debugEnabled: boolean;
  showFps: boolean;
  drawerOpen: boolean;
  metrics: V2RenderMetrics;
  renderOpts: V2DebugOptions;
  hud: M1Snapshot | null;
  activeStageId?: StageId;
  onToggleDebugEnabled: () => void;
  onToggleShowFps: () => void;
  onToggleDrawer: () => void;
  onChangeRenderOpts: (patch: Partial<V2DebugOptions>) => void;
  onJumpStage?: (stageId: StageId, seed?: number, squadId?: PlayableSquadId, ascension?: 0 | 1 | 2 | 3 | 4 | 5) => void;
  onJumpStagePhase?: (
    stageId: StageId,
    presetId: DebugPhasePresetId,
    seed?: number,
    squadId?: PlayableSquadId,
    ascension?: 0 | 1 | 2 | 3 | 4 | 5,
  ) => void;
  onJumpOvercontrolRunPreview?: () => void;
  onJumpDailyPreview?: () => void;
  onJumpPhase?: (presetId: DebugPhasePresetId) => void;
  onJumpBeat?: (beatIndex: number) => void;
  onSetWeapon?: (weaponId: WeaponId) => void;
  onSetBuild?: (core: M1CoreBuildId | null, synergy: M1SynergyId | null) => void;
  onSetTroops?: (troops: number) => void;
  onSetAegis?: (charges: number) => void;
  onSetOvercontrolCharge?: (value: number) => void;
  onTriggerOvercontrolBurst?: () => void;
  onToggleGodMode?: (enabled: boolean) => void;
  onToggleDamageBoost?: (enabled: boolean) => void;
  onGrantRelic?: (relicId: ExtendedRelicId) => void;
  onToggleTargetedPatch?: (patchId: OmniTargetedPatchId) => void;
  onTriggerDamageCase?: (caseId: DebugDamageCaseId) => void;
  onSpawnEntity?: (spawnId: DebugSpawnId) => void;
  onSetTimeScale?: (scale: DebugTimeScale) => void;
  onTogglePause?: (ev?: Event) => void;
  onStepSingleTick?: () => void;
  onCopyRepro?: () => Promise<{ copied: boolean; json: string } | null> | { copied: boolean; json: string } | null;
  onRestart?: (sameSeed: boolean, ev?: Event) => void;
  onReturnToHub?: () => void;
}

function SwitchRow(props: { label: string; desc?: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="v2-dbg-row">
      <div className="v2-dbg-copy">
        <strong>{props.label}</strong>
        {props.desc ? <small>{props.desc}</small> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={props.on}
        className={`v2-dbg-switch ${props.on ? 'is-on' : ''}`}
        onClick={props.onToggle}
      >
        <span className="v2-dbg-knob" />
      </button>
    </div>
  );
}

/**
 * OVERCONTROL v2.2 新一代 4-Tab 漫画工业风 Debug 控制台（全站零原生表单控件）：
 * - Tab 1 关卡：三幕九关 + 连闯/每日预览 + 固定种子 + 按当前关动态生成合法阶段与波次直达；
 * - Tab 2 构筑：3 小队、7 武器热切、3×3 核心/协同、5 级 Patch、6 条 OMNI 补丁与遗物授予；
 * - Tab 3 沙盒：无敌开关、兵力/护盾快设、模拟受击 4 联 Case、前方定点刷怪与核心机关；
 * - Tab 4 遥测：安全时间缩放（0.25x–2x）、单步帧进、一键复制复现参数、空档/渲染池防空气敌/评分构成监控与图形开关。
 */
export function V2DebugOverlay(props: V2DebugOverlayProps) {
  const { debugEnabled, showFps, drawerOpen, metrics, renderOpts, hud } = props;
  const [activeTab, setActiveTab] = useState<DebugTabId>('stage');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const [fallbackReproJson, setFallbackReproJson] = useState<string | null>(null);

  if (!debugEnabled) return null;

  const roundedFps = Math.round(metrics.fps);
  const fpsTone = roundedFps >= 50 ? 'is-good' : roundedFps >= 30 ? 'is-warn' : 'is-bad';
  const trisLabel = metrics.triangles >= 1000 ? `${(metrics.triangles / 1000).toFixed(1)}k` : String(metrics.triangles);

  const stageId: StageId = hud?.stageId ?? props.activeStageId ?? '1-1';
  const stageDef = STAGE_MAP[stageId];
  const stagePhases = getStageDebugPhases(stageId);
  const beatCount = getStageBeatCount(stageId);
  const activeSeed = hud?.runSeed ?? 404101;
  const activeSquad: PlayableSquadId = hud?.startingSquadId ?? 'engineers';
  const activeAscension = (hud?.ascensionLevel ?? 0) as 0 | 1 | 2 | 3 | 4 | 5;
  const activeTimeScale: DebugTimeScale = hud?.debugTimeScale ?? 1;
  const godMode = Boolean(hud?.debugGodMode);
  const damageBoost = Boolean(hud?.debugDamageBoost);
  const telemetry = hud?.telemetry;
  const scoreBreakdown = telemetry?.scoreBreakdown;
  const pools = metrics.renderPools;
  const downtimePct = telemetry ? Math.round(telemetry.downtimeRatio * 100) : 0;
  const downtimeTone = downtimePct >= 25 ? 'is-bad' : downtimePct >= 15 ? 'is-warn' : 'is-good';
  const droppedTotal = (pools?.droppedEnemies ?? 0) + (pools?.droppedProjectiles ?? 0);

  const relicLevelMap = new Map<string, number>();
  if (hud) {
    for (const r of hud.relicSummaries) relicLevelMap.set(r.id, r.level);
  }

  const triggerCopyRepro = async () => {
    const res = await props.onCopyRepro?.();
    if (!res) return;
    if (res.copied) {
      setFallbackReproJson(null);
      setCopyStatus('copied');
      window.setTimeout(() => setCopyStatus((prev) => (prev === 'copied' ? 'idle' : prev)), 1600);
    } else {
      setFallbackReproJson(res.json);
      setCopyStatus('fallback');
    }
  };

  return (
    <>
      {showFps ? (
        <button
          type="button"
          className={`v2-fps-pill ${fpsTone}`}
          aria-label="实时帧率监控，点击打开调试面板"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={props.onToggleDrawer}
        >
          <span className="v2-fps-dot" aria-hidden="true" />
          <strong>{roundedFps} FPS</strong>
          <span className="v2-fps-meta">
            {metrics.drawCalls}DC{activeTimeScale !== 1 ? ` · ${activeTimeScale}x` : ''}
            {godMode ? ' · 无敌' : ''}
            {damageBoost ? ' · 1.5x伤' : ''}
            {droppedTotal > 0 ? ` · ⚠${droppedTotal}` : ''}
          </span>
        </button>
      ) : null}

      {!drawerOpen ? (
        <button
          type="button"
          className="v2-dbg-fab"
          aria-label="打开 Debug 面板"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={props.onToggleDrawer}
        >
          DBG{hud?.debugTainted ? '·T' : ''}
        </button>
      ) : (
        <aside className="v2-dbg-drawer" aria-label="OVERCONTROL Debug 面板" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-dbg-head">
            <div className="v2-dbg-title">
              <span className={`v2-fps-dot ${fpsTone}`} aria-hidden="true" />
              <span>DEBUG CONSOLE</span>
              {hud?.debugTainted ? <em className="v2-dbg-taint-pill">隔离·不写档</em> : null}
            </div>
            <div className="v2-dbg-head-actions">
              {props.onCopyRepro ? (
                <button
                  type="button"
                  className="v2-dbg-mini-btn"
                  title="复制完整可复现场景 JSON"
                  onClick={() => void triggerCopyRepro()}
                >
                  {copyStatus === 'copied' ? '已复制' : copyStatus === 'fallback' ? '手动复制' : '复现'}
                </button>
              ) : null}
              <button type="button" className="v2-dbg-close" aria-label="收起调试面板" onClick={props.onToggleDrawer}>
                <svg className="v2-close-icon" viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M2.5 2.5 11.5 11.5M11.5 2.5 2.5 11.5" />
                </svg>
              </button>
            </div>
          </div>

          {fallbackReproJson ? (
            <div className="v2-dbg-repro-box">
              <div className="v2-dbg-repro-head">
                <span>剪贴板受限（已输出控制台），长按或全选下方参数手动复制：</span>
                <button
                  type="button"
                  className="v2-dbg-mini-btn"
                  onClick={() => {
                    setFallbackReproJson(null);
                    setCopyStatus('idle');
                  }}
                >
                  收起
                </button>
              </div>
              <pre className="v2-dbg-repro-pre">{fallbackReproJson}</pre>
            </div>
          ) : null}

          {/* 顶部常驻紧凑关键指标栏 */}
          <div className="v2-dbg-metrics">
            <div>
              <small>帧率 / 耗时</small>
              <strong className={fpsTone}>
                {roundedFps} FPS · {metrics.frameMs.toFixed(1)}ms
              </strong>
            </div>
            <div>
              <small>Draw / 面数</small>
              <strong>
                {metrics.drawCalls} / {trisLabel}
              </strong>
            </div>
            <div>
              <small>
                {stageDef.code} · {hud?.status ?? 'ready'}
              </small>
              <strong>
                {hud ? `${hud.troopCount}兵 · ${hud.aegisCharges}盾 · ${hud.rank}` : '未进战'}
              </strong>
            </div>
            <div>
              <small>跑图空档 / 丢弃</small>
              <strong className={droppedTotal > 0 ? 'is-bad' : downtimeTone}>
                {downtimePct}% · {droppedTotal > 0 ? `丢${droppedTotal}` : '0丢弃'}
              </strong>
            </div>
          </div>

          {/* 顶部常驻独立开关条：无敌 + 1.5 倍伤害（允许正常写档与推进解锁） */}
          {props.onToggleGodMode || props.onToggleDamageBoost ? (
            <div className="v2-dbg-quick-toggles">
              {props.onToggleGodMode ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={godMode}
                  className={`v2-dbg-quick-toggle ${godMode ? 'is-on' : ''}`}
                  onClick={() => props.onToggleGodMode?.(!godMode)}
                >
                  <span>
                    无敌<small>写档</small>
                  </span>
                  <em>{godMode ? 'ON' : 'OFF'}</em>
                </button>
              ) : null}
              {props.onToggleDamageBoost ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={damageBoost}
                  className={`v2-dbg-quick-toggle ${damageBoost ? 'is-boost-on' : ''}`}
                  onClick={() => props.onToggleDamageBoost?.(!damageBoost)}
                >
                  <span>
                    1.5x 伤害<small>写档</small>
                  </span>
                  <em>{damageBoost ? 'ON' : 'OFF'}</em>
                </button>
              ) : null}
            </div>
          ) : null}

          {/* 4-Tab 导航（纯按钮，零原生控件） */}
          <div className="v2-dbg-tabs" role="tablist" aria-label="Debug 控制台分类">
            {(
              [
                ['stage', '关卡'],
                ['loadout', '构筑'],
                ['sandbox', '沙盒'],
                ['telemetry', '遥测'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`v2-dbg-tab ${activeTab === id ? 'is-active' : ''}`}
                onClick={() => setActiveTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="v2-dbg-body">
            {/* ==================== TAB 1: 关卡 / 阶段 / 种子 ==================== */}
            {activeTab === 'stage' ? (
              <div className="v2-dbg-panel">
                {props.onJumpStage ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">
                      三幕九关跳关（隔离态·不写正式存档）
                    </div>
                    <div className="v2-dbg-stage-pills">
                      {STAGES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          className={`v2-dbg-stage-btn ${stageId === st.id ? 'is-active' : ''}`}
                          onClick={() => props.onJumpStage?.(st.id, activeSeed, activeSquad, activeAscension)}
                        >
                          {st.code}
                        </button>
                      ))}
                      {props.onJumpOvercontrolRunPreview ? (
                        <button
                          type="button"
                          className="v2-dbg-stage-btn is-run"
                          onClick={() => {
                            props.onJumpOvercontrolRunPreview?.();
                            props.onToggleDrawer();
                          }}
                        >
                          连闯预览
                        </button>
                      ) : null}
                      {props.onJumpDailyPreview ? (
                        <button
                          type="button"
                          className="v2-dbg-stage-btn is-daily"
                          onClick={() => {
                            props.onJumpDailyPreview?.();
                            props.onToggleDrawer();
                          }}
                        >
                          每日预览
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {props.onJumpStage ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">固定种子（当前 #{activeSeed}）</div>
                    <div className="v2-dbg-chip-grid">
                      {PRESET_SEEDS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={`v2-dbg-chip ${activeSeed === s ? 'is-active' : ''}`}
                          onClick={() => props.onJumpStage?.(stageId, s, activeSquad, activeAscension)}
                        >
                          #{s}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="v2-dbg-chip"
                        onClick={() => props.onJumpStage?.(stageId, activeSeed + 1, activeSquad, activeAscension)}
                      >
                        种子+1
                      </button>
                    </div>
                  </div>
                ) : null}

                {props.onJumpStagePhase ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">全 9 关精英 / Boss 一键直达（跨关一步进战）</div>
                    <div className="v2-dbg-actions is-compact">
                      {DEBUG_BOSS_SHORTCUTS.map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          className={`v2-dbg-act-btn is-${sc.tone}`}
                          onClick={() => {
                            props.onJumpStagePhase?.(sc.stageId, sc.presetId, activeSeed, undefined, activeAscension);
                            props.onToggleDrawer();
                          }}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onJumpPhase ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">
                      {stageDef.code} {stageDef.title} · 合法阶段直达
                    </div>
                    <div className="v2-dbg-actions">
                      {stagePhases.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.desc}
                          className={`v2-dbg-act-btn is-${preset.tone}`}
                          onClick={() => {
                            props.onJumpPhase?.(preset.id);
                            props.onToggleDrawer();
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onJumpBeat ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">波次直达（W1–W{beatCount}）</div>
                    <div className="v2-dbg-wave-grid">
                      {Array.from({ length: beatCount }, (_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="v2-dbg-wave-btn"
                          onClick={() => {
                            props.onJumpBeat?.(idx);
                            props.onToggleDrawer();
                          }}
                        >
                          W{idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="v2-dbg-section">
                  <div className="v2-dbg-actions">
                    {props.onRestart ? (
                      <>
                        <button
                          type="button"
                          className="v2-dbg-act-btn"
                          onClick={(e) => {
                            props.onRestart?.(true, e.nativeEvent);
                            props.onToggleDrawer();
                          }}
                        >
                          同种重开
                        </button>
                        <button
                          type="button"
                          className="v2-dbg-act-btn"
                          onClick={(e) => {
                            props.onRestart?.(false, e.nativeEvent);
                            props.onToggleDrawer();
                          }}
                        >
                          新种重开
                        </button>
                      </>
                    ) : null}
                    {props.onReturnToHub ? (
                      <button
                        type="button"
                        className="v2-dbg-act-btn"
                        onClick={() => {
                          props.onReturnToHub?.();
                          props.onToggleDrawer();
                        }}
                      >
                        返回中枢
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* ==================== TAB 2: 构筑 / 武器 / 补丁 / 遗物 ==================== */}
            {activeTab === 'loadout' ? (
              <div className="v2-dbg-panel">
                {props.onJumpStage ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">出击小队（切换即重开本关）</div>
                    <div className="v2-dbg-chip-grid is-cols-3">
                      {PLAYABLE_SQUAD_CONFIGS.map((sq) => (
                        <button
                          key={sq.id}
                          type="button"
                          className={`v2-dbg-chip ${activeSquad === sq.id ? 'is-active' : ''}`}
                          onClick={() => props.onJumpStage?.(stageId, activeSeed, sq.id, activeAscension)}
                        >
                          {sq.leaderName}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onSetWeapon ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">
                      主武器 · {hud?.weaponLabel ?? '未进战'}
                    </div>
                    <div className="v2-dbg-chip-grid">
                      {DEBUG_WEAPON_OPTIONS.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          title={w.label}
                          className={`v2-dbg-chip ${hud?.weaponId === w.id ? 'is-active' : ''}`}
                          onClick={() => props.onSetWeapon?.(w.id)}
                        >
                          {w.shortLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onSetBuild ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">
                      流派与协同 · {hud?.buildLabel ?? '无核心'}
                    </div>
                    <div className="v2-dbg-chip-grid is-cols-2">
                      <button
                        type="button"
                        className={`v2-dbg-chip ${!hud?.coreBuild ? 'is-active' : ''}`}
                        onClick={() => props.onSetBuild?.(null, null)}
                      >
                        无核心
                      </button>
                      {CORE_DEBUG_OPTIONS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`v2-dbg-chip ${hud?.coreBuild === c.id ? 'is-active' : ''}`}
                          onClick={() => props.onSetBuild?.(c.id, hud?.synergyBuild ?? null)}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                    <div className="v2-dbg-chip-grid is-cols-2 is-sub">
                      <button
                        type="button"
                        className={`v2-dbg-chip ${!hud?.synergyBuild ? 'is-active' : ''}`}
                        onClick={() => props.onSetBuild?.(hud?.coreBuild ?? null, null)}
                      >
                        无协同
                      </button>
                      {SYNERGY_DEBUG_OPTIONS.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`v2-dbg-chip ${hud?.synergyBuild === s.id ? 'is-active' : ''}`}
                          onClick={() => props.onSetBuild?.(hud?.coreBuild ?? 'missile_turrets', s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onJumpStage ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">Patch 进阶等级（当前 Lv.{activeAscension}）</div>
                    <div className="v2-dbg-wave-grid">
                      {([0, 1, 2, 3, 4, 5] as const).map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          className={`v2-dbg-wave-btn ${activeAscension === lv ? 'is-active' : ''}`}
                          onClick={() => props.onJumpStage?.(stageId, activeSeed, activeSquad, lv)}
                        >
                          Lv.{lv}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onToggleTargetedPatch ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">OMNI 针对性补丁（实时开关）</div>
                    <div className="v2-dbg-chip-grid is-cols-2">
                      {OMNI_TARGETED_PATCH_CONFIGS.map((patch) => {
                        const active = hud?.activeTargetedPatches.includes(patch.id) ?? false;
                        return (
                          <button
                            key={patch.id}
                            type="button"
                            title={patch.effectDesc}
                            className={`v2-dbg-chip ${active ? 'is-warn-active' : ''}`}
                            onClick={() => props.onToggleTargetedPatch?.(patch.id)}
                          >
                            {patch.code} {patch.title.slice(0, 4)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {props.onGrantRelic ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">标准遗物授予（点击获得/升 Lv.2）</div>
                    <div className="v2-dbg-chip-grid is-cols-2">
                      {M1_RELIC_DEFS.map((relic) => {
                        const lv = relicLevelMap.get(relic.id) ?? 0;
                        return (
                          <button
                            key={relic.id}
                            type="button"
                            title={relic.shortEffect}
                            className={`v2-dbg-chip ${lv > 0 ? 'is-active' : ''}`}
                            onClick={() => props.onGrantRelic?.(relic.id)}
                          >
                            {relic.name.slice(0, 5)}
                            {lv > 0 ? ` L${lv}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* ==================== TAB 3: 沙盒 / 模拟战损 / 定点刷怪 ==================== */}
            {activeTab === 'sandbox' ? (
              <div className="v2-dbg-panel">
                <div className="v2-dbg-section">
                  {props.onToggleGodMode ? (
                    <SwitchRow
                      label="无敌开关（不扣实战兵力）"
                      desc="手动模拟受击按钮仍可穿透验收"
                      on={godMode}
                      onToggle={() => props.onToggleGodMode?.(!godMode)}
                    />
                  ) : null}
                  {props.onToggleDamageBoost ? (
                    <SwitchRow
                      label="1.5x 伤害开关（我方全火力 1.5 倍）"
                      desc="独立于无敌开关，覆盖主武器、机甲与炮台"
                      on={damageBoost}
                      onToggle={() => props.onToggleDamageBoost?.(!damageBoost)}
                    />
                  ) : null}
                  {props.onSetTroops ? (
                    <>
                      <div className="v2-dbg-stage-head">
                        兵力快设（当前 {hud?.troopCount ?? 8} 兵 · {hud?.formation.mechs ?? 0} 机甲）
                      </div>
                      <div className="v2-dbg-chip-grid">
                        <button
                          type="button"
                          className="v2-dbg-chip"
                          onClick={() => props.onSetTroops?.(Math.max(1, (hud?.troopCount ?? 8) - 5))}
                        >
                          -5 兵
                        </button>
                        <button
                          type="button"
                          className="v2-dbg-chip"
                          onClick={() => props.onSetTroops?.((hud?.troopCount ?? 8) + 5)}
                        >
                          +5 兵
                        </button>
                        <button type="button" className="v2-dbg-chip" onClick={() => props.onSetTroops?.(1)}>
                          残血 1
                        </button>
                        <button type="button" className="v2-dbg-chip" onClick={() => props.onSetTroops?.(17)}>
                          17 步兵
                        </button>
                        <button type="button" className="v2-dbg-chip" onClick={() => props.onSetTroops?.(18)}>
                          18 机甲
                        </button>
                        <button type="button" className="v2-dbg-chip" onClick={() => props.onSetTroops?.(38)}>
                          38 双机
                        </button>
                      </div>
                    </>
                  ) : null}
                  {props.onSetAegis ? (
                    <>
                      <div className="v2-dbg-stage-head">离网护盾层数（当前 {hud?.aegisCharges ?? 0}）</div>
                      <div className="v2-dbg-wave-grid">
                        {[0, 1, 2, 3, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`v2-dbg-wave-btn ${(hud?.aegisCharges ?? 0) === n ? 'is-active' : ''}`}
                            onClick={() => props.onSetAegis?.(n)}
                          >
                            {n}盾
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}
                  {props.onSetOvercontrolCharge || props.onTriggerOvercontrolBurst ? (
                    <>
                      <div className="v2-dbg-stage-head">
                        越权超载爆发（
                        {hud && hud.overcontrolBurstTimer > 0
                          ? `爆发中 ${hud.overcontrolBurstTimer.toFixed(1)}s`
                          : `${Math.round(hud?.overcontrolCharge ?? 0)}% · 已用 ${hud?.overcontrolBurstsUsed ?? 0} 次`}
                        ）
                      </div>
                      <div className="v2-dbg-actions">
                        {props.onSetOvercontrolCharge ? (
                          <>
                            <button
                              type="button"
                              className="v2-dbg-act-btn is-gold"
                              onClick={() => props.onSetOvercontrolCharge?.(100)}
                            >
                              满能 100%
                            </button>
                            <button
                              type="button"
                              className="v2-dbg-act-btn"
                              onClick={() => props.onSetOvercontrolCharge?.(0)}
                            >
                              清零 0%
                            </button>
                          </>
                        ) : null}
                        {props.onTriggerOvercontrolBurst ? (
                          <button
                            type="button"
                            className="v2-dbg-act-btn is-accent"
                            onClick={() => {
                              props.onTriggerOvercontrolBurst?.();
                              props.onToggleDrawer();
                            }}
                          >
                            立刻爆发
                          </button>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </div>

                {props.onTriggerDamageCase ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">模拟受击与战损反馈 Case</div>
                    <div className="v2-dbg-actions">
                      {DEBUG_DAMAGE_CASES.map((dc) => (
                        <button
                          key={dc.id}
                          type="button"
                          title={dc.desc}
                          className={`v2-dbg-act-btn is-dmg-${dc.tone}`}
                          onClick={() => props.onTriggerDamageCase?.(dc.id)}
                        >
                          {dc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {props.onSpawnEntity ? (
                  <>
                    <div className="v2-dbg-section">
                      <div className="v2-dbg-stage-head">前方定点刷怪 · 通用敌群</div>
                      <div className="v2-dbg-chip-grid">
                        {DEBUG_SPAWN_OPTIONS.filter((s) => s.group === 'enemy_common').map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            className="v2-dbg-chip"
                            onClick={() => props.onSpawnEntity?.(sp.id)}
                          >
                            {sp.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="v2-dbg-section">
                      <div className="v2-dbg-stage-head">前方定点刷怪 · 分幕专属怪</div>
                      <div className="v2-dbg-chip-grid">
                        {DEBUG_SPAWN_OPTIONS.filter((s) => s.group === 'enemy_act').map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            className="v2-dbg-chip is-accent-chip"
                            onClick={() => props.onSpawnEntity?.(sp.id)}
                          >
                            {sp.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="v2-dbg-section">
                      <div className="v2-dbg-stage-head">前方定点刷机关</div>
                      <div className="v2-dbg-chip-grid">
                        {DEBUG_SPAWN_OPTIONS.filter((s) => s.group === 'mechanic').map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            className="v2-dbg-chip"
                            onClick={() => props.onSpawnEntity?.(sp.id)}
                          >
                            {sp.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* ==================== TAB 4: 时间 / 遥测 / 评分 / 渲染开关 ==================== */}
            {activeTab === 'telemetry' ? (
              <div className="v2-dbg-panel">
                <div className="v2-dbg-section">
                  <div className="v2-dbg-stage-head">安全时间控制（不触发后台限幅）</div>
                  <div className="v2-dbg-wave-grid">
                    {DEBUG_TIME_SCALES.map((scale) => (
                      <button
                        key={scale}
                        type="button"
                        className={`v2-dbg-wave-btn ${activeTimeScale === scale ? 'is-active' : ''}`}
                        onClick={() => props.onSetTimeScale?.(scale)}
                      >
                        {scale}x
                      </button>
                    ))}
                  </div>
                  <div className="v2-dbg-actions is-sub">
                    {props.onTogglePause ? (
                      <button
                        type="button"
                        className="v2-dbg-act-btn is-cyan"
                        onClick={(e) => props.onTogglePause?.(e.nativeEvent)}
                      >
                        {hud?.status === 'paused' ? '继续战斗' : '暂停战斗'}
                      </button>
                    ) : null}
                    {props.onStepSingleTick ? (
                      <button
                        type="button"
                        className="v2-dbg-act-btn is-accent"
                        onClick={() => props.onStepSingleTick?.()}
                      >
                        +1 帧单步 (16.7ms)
                      </button>
                    ) : null}
                  </div>
                </div>

                {telemetry ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">跑图空档与目标遥测（Tick #{telemetry.tick}）</div>
                    <div className="v2-dbg-kv-grid">
                      <div>
                        <small>空档占比</small>
                        <strong className={downtimeTone}>
                          {downtimePct}% ({telemetry.downtimeSec.toFixed(1)}s / {telemetry.runElapsedSec.toFixed(1)}s)
                        </strong>
                      </div>
                      <div>
                        <small>最长连续空档</small>
                        <strong>
                          {telemetry.longestStreakSec.toFixed(2)}s（当前 {telemetry.currentStreakSec.toFixed(1)}s）
                        </strong>
                      </div>
                      <div>
                        <small>当前有效目标</small>
                        <strong>
                          敌{telemetry.activeTargetBreakdown.enemies} · 门{telemetry.activeTargetBreakdown.gates} · 道具
                          {telemetry.activeTargetBreakdown.props} · 机关{telemetry.activeTargetBreakdown.arenaHazards}
                        </strong>
                      </div>
                      {hud ? (
                        <>
                          <div>
                            <small>越权超载状态</small>
                            <strong>
                              {hud.overcontrolBurstTimer > 0
                                ? `爆发 ${hud.overcontrolBurstTimer.toFixed(1)}s`
                                : hud.overcontrolReady
                                  ? '100% 就绪'
                                  : `${Math.round(hud.overcontrolCharge)}%`}{' '}
                              · 已用 {hud.overcontrolBurstsUsed} 次
                            </strong>
                          </div>
                          <div>
                            <small>实时平衡曲线（{Math.round(hud.scrollDistance)}m）</small>
                            <strong>
                              爬坡 {Math.round(hud.balanceRampFactor * 100)}% · 怪 ×
                              {(1 + (OVERCONTROL_SWARM_HP_BALANCE_SCALE - 1) * hud.balanceRampFactor).toFixed(2)} / 机 ×
                              {(1 + (OVERCONTROL_MECHANIC_HP_BALANCE_SCALE - 1) * hud.balanceRampFactor).toFixed(2)} · 兵力 ×
                              {hud.troopDpsScale.toFixed(2)}
                            </strong>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {pools ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">渲染池对照（逻辑 / 渲染 / 丢弃）</div>
                    <div className="v2-dbg-kv-grid">
                      <div>
                        <small>全部敌人</small>
                        <strong className={pools.droppedEnemies > 0 ? 'is-bad' : 'is-good'}>
                          {pools.logicalEnemies} / {pools.renderedEnemies} / 丢{pools.droppedEnemies}
                        </strong>
                      </div>
                      <div>
                        <small>分幕专属怪</small>
                        <strong className={pools.droppedActEnemies > 0 ? 'is-bad' : 'is-good'}>
                          {pools.logicalActEnemies} / {pools.renderedActEnemies} / 丢{pools.droppedActEnemies}
                        </strong>
                      </div>
                      <div>
                        <small>弹道池（活跃 {pools.activeDrawPools}/{pools.totalDrawPools}）</small>
                        <strong className={pools.droppedProjectiles > 0 ? 'is-bad' : 'is-good'}>
                          {pools.logicalProjectiles} / {pools.renderedProjectiles} / 丢{pools.droppedProjectiles}
                        </strong>
                      </div>
                    </div>
                  </div>
                ) : null}

                {scoreBreakdown ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">
                      评分拆解（{scoreBreakdown.totalScore} / S线 {scoreBreakdown.sThreshold} · {scoreBreakdown.rank}）
                    </div>
                    <div className="v2-dbg-score-line">
                      <span>战+{scoreBreakdown.combatScore}</span>
                      <span>门+{scoreBreakdown.gateScore}</span>
                      <span>术+{scoreBreakdown.tacticalScore}</span>
                      <span>经+{scoreBreakdown.economyScore}</span>
                      {scoreBreakdown.victoryBonus > 0 ? <span>胜+{scoreBreakdown.victoryBonus}</span> : null}
                      {scoreBreakdown.cleanBonus > 0 ? <span>净+{scoreBreakdown.cleanBonus}</span> : null}
                      <span>损{scoreBreakdown.damagePenalty}</span>
                      {scoreBreakdown.emptyDashPenalty < 0 ? <span>空滑{scoreBreakdown.emptyDashPenalty}</span> : null}
                      <span>滑+{scoreBreakdown.dashScore}</span>
                    </div>
                    {scoreBreakdown.rankBlockReason ? (
                      <div className="v2-dbg-note">S 阻断原因：{scoreBreakdown.rankBlockReason}</div>
                    ) : null}
                  </div>
                ) : null}

                {hud && hud.damageSummary.recentKeyEvents.length > 0 ? (
                  <div className="v2-dbg-section">
                    <div className="v2-dbg-stage-head">最近战损流水</div>
                    <div className="v2-dbg-log">
                      {hud.damageSummary.recentKeyEvents.slice(-4).map((ev, idx) => (
                        <div key={`${ev.t}-${idx}`} className="v2-dbg-log-item">
                          <span>{ev.t.toFixed(1)}s</span>
                          <strong>{ev.label}</strong>
                          <em className={ev.delta < 0 ? 'is-bad' : 'is-good'}>
                            {ev.delta > 0 ? `+${ev.delta}` : ev.delta}
                          </em>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="v2-dbg-section">
                  <div className="v2-dbg-stage-head">图形与输入开关</div>
                  <div className="v2-dbg-list">
                    <SwitchRow
                      label="帧率浮窗（FPS）"
                      desc="实时查看帧率与 DrawCalls"
                      on={showFps}
                      onToggle={props.onToggleShowFps}
                    />
                    <SwitchRow
                      label="Debug 模式"
                      desc="关闭后可连点 Logo 7 次重新唤出"
                      on={debugEnabled}
                      onToggle={props.onToggleDebugEnabled}
                    />
                    <SwitchRow
                      label="哑光漫画街面"
                      desc="高反差硬光影漫改地面着色"
                      on={renderOpts.reflectorEnabled}
                      onToggle={() => props.onChangeRenderOpts({ reflectorEnabled: !renderOpts.reflectorEnabled })}
                    />
                    <SwitchRow
                      label="高光辉光（Bloom）"
                      on={renderOpts.bloomEnabled}
                      onToggle={() => props.onChangeRenderOpts({ bloomEnabled: !renderOpts.bloomEnabled })}
                    />
                    <SwitchRow
                      label="实时阴影"
                      on={renderOpts.shadowsEnabled}
                      onToggle={() => props.onChangeRenderOpts({ shadowsEnabled: !renderOpts.shadowsEnabled })}
                    />
                    <SwitchRow
                      label="紧凑拇指灵敏度（48% 屏宽）"
                      desc={
                        renderOpts.swipeSensitivity === '62'
                          ? '当前 62% 屏宽全跨度（点击切回 48%）'
                          : '当前 48% 屏宽全跨度（点击切 62% 对照）'
                      }
                      on={renderOpts.swipeSensitivity !== '62'}
                      onToggle={() =>
                        props.onChangeRenderOpts({
                          swipeSensitivity: renderOpts.swipeSensitivity === '62' ? '48' : '62',
                        })
                      }
                    />
                    <SwitchRow
                      label="动态运行"
                      desc="关闭可定格画面检视细节"
                      on={renderOpts.animPlaying}
                      onToggle={() => props.onChangeRenderOpts({ animPlaying: !renderOpts.animPlaying })}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      )}
    </>
  );
}
