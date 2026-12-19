import type { CheckpointPersistenceState, OvercontrolRunSave } from '../storage/saveStore';
import { OMNI_TARGETED_PATCH_MAP, ULTIMATE_MOD_MAP, type StageId, type UltimateModId } from '../content/campaign';

export interface OvercontrolRunIntermissionProps {
  run: OvercontrolRunSave;
  ultimateModChoices: readonly UltimateModId[];
  isDebugPreview?: boolean;
  submitting?: boolean;
  persistenceState?: CheckpointPersistenceState;
  saveWarning?: string | null;
  onMitigatePatch: () => void;
  onPickUltimateMod: (modId: UltimateModId) => void;
  onSelectRouteAndDeploy: (stageId: StageId, ev?: Event) => void;
  onSaveAndReturnHub: () => void;
  onSaveAndReturnHome?: () => void;
}

/**
 * 「全城越权」跨幕连闯幕间整备与 OMNI 市民异常行为分析报告弹窗（G11）：
 * - 展示 OMNI 依据玩家上一幕真实观测行为推送的针对性补丁（含 1 次主动反制选项）；
 * - 第 3 幕前提供 6 选 3 终极改装；
 * - 提供下一节点路线二选一（或幕底 Boss 直击）及安全保存返回调度中枢 / 返回首页。
 */
export function OvercontrolRunIntermission(props: OvercontrolRunIntermissionProps) {
  const {
    run,
    ultimateModChoices,
    isDebugPreview = false,
    submitting = false,
    persistenceState = 'persisted',
    saveWarning = null,
    onMitigatePatch,
    onPickUltimateMod,
    onSelectRouteAndDeploy,
    onSaveAndReturnHub,
    onSaveAndReturnHome,
  } = props;
  const report = run.latestAnalysisReport;
  const patchDef = report ? OMNI_TARGETED_PATCH_MAP[report.deployedPatchId] : null;
  const needsModPick = ultimateModChoices.length > 0;

  const totalNodes = run.totalNodes ?? 6;
  return (
    <div className="v2-result-overlay" onPointerDown={(e) => e.stopPropagation()}>
      <div className="v2-protocol-panel v2-run-intermission">
        <div className="v2-protocol-top-row">
          <div>
            <div className="v2-start-eyebrow">
              {run.trialActOnly ? 'ACT I TRIAL' : 'OVERCONTROL RUN'} // 节点 {Math.min(totalNodes, run.currentNodeIndex + 1)} / {totalNodes} 整备
            </div>
            <h2 className="v2-protocol-title">
              {needsModPick ? '第 3 幕终极改装接入（三选一）' : '路线决策与 OMNI 行为分析'}
            </h2>
          </div>
        </div>

        <div className="v2-intermission-scroll">
          <div className="v2-run-summary-strip">
          <span>余兵 {run.troops}</span>
          <span>护盾 {run.aegisCharges}</span>
          <span>遗物 {Object.keys(run.relicLevels).length}/4</span>
          <span>累计得分 {run.totalScore}</span>
        </div>

        {/* OMNI 市民异常行为分析报告 */}
        {report && patchDef ? (
          <div className="v2-omni-analysis-box">
            <div className="v2-omni-analysis-head">
              <em>[OMNI 市民异常行为分析报告]</em>
              <strong>
                {patchDef.code} · {patchDef.title}
              </strong>
            </div>
            <ul className="v2-omni-analysis-list">
              {report.summaryLines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <p className="v2-omni-patch-effect">补丁机制：{patchDef.effectDesc}</p>
            <p className="v2-omni-patch-hint">反制建议：{patchDef.counterplayHint}</p>
            {report.canMitigate ? (
              <button type="button" className="v2-secondary-btn v2-mitigate-btn" onClick={onMitigatePatch}>
                启用本轮 1 次主动反制 · 削弱该补丁效果
              </button>
            ) : null}
          </div>
        ) : null}

        {/* 终极改装三选一（若进入第 3 幕尚未选择） */}
        {needsModPick ? (
          <div className="v2-protocol-list">
            {ultimateModChoices.map((modId) => {
              const mod = ULTIMATE_MOD_MAP[modId];
              return (
                <button
                  key={mod.id}
                  type="button"
                  className="v2-protocol-card is-accent-gold"
                  onClick={() => onPickUltimateMod(mod.id)}
                >
                  <div className="v2-protocol-head">
                    <span className="v2-protocol-code">{mod.code}</span>
                    <span className="v2-protocol-tag">{mod.tag}</span>
                  </div>
                  <strong>{mod.title}</strong>
                  <p>{mod.desc}</p>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="v2-protocol-list">
            {run.routeChoices.map((choice) => (
                <button
                  key={`${choice.nodeIndex}-${choice.stageId}`}
                  type="button"
                  disabled={submitting}
                  className={`v2-protocol-card ${choice.isBossNode ? 'is-accent-amber' : 'is-accent-cyan'}`}
                  onClick={(e) => onSelectRouteAndDeploy(choice.stageId, e.nativeEvent)}
                >
                <div className="v2-protocol-head">
                  <span className="v2-protocol-code">{choice.stageId}</span>
                  <span className="v2-protocol-tag">{choice.riskTag}</span>
                </div>
                <strong>{choice.label}</strong>
                <p>收益：{choice.rewardTag}</p>
              </button>
            ))}
          </div>
        )}

        {!isDebugPreview && persistenceState === 'unverified' ? (
          <div className="v2-save-warn">本地断点暂时无法核实，请留在本页重试。</div>
        ) : !isDebugPreview && persistenceState === 'session_only' ? (
          <div className="v2-save-warn">最新进度仅保存在当前会话内存，刷新或关闭页面会丢失。</div>
        ) : saveWarning ? <div className="v2-save-warn">{saveWarning}</div> : null}

          <div className="v2-result-actions-pair">
            <button type="button" className="v2-secondary-btn" onClick={onSaveAndReturnHub}>
              {isDebugPreview
                ? '预览不写档 · 返回中枢'
                : persistenceState === 'persisted'
                  ? '已存档 · 返回中枢'
                  : persistenceState === 'unverified' ? '断点待核实 · 返回中枢' : '仅本会话 · 返回中枢'}
            </button>
            {onSaveAndReturnHome ? (
              <button type="button" className="v2-secondary-btn" onClick={onSaveAndReturnHome}>
                返回首页
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
