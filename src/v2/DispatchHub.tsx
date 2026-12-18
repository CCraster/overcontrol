import type { CheckpointPersistenceState } from '../storage/saveStore';
import { memo, useEffect, useMemo, useState } from 'react';
import { createDailyBreachDefinition, formatUtcDateKey } from '../campaign/dailyChallenge';
import {
  ACTS,
  ACT_MAP,
  ASCENSION_PATCH_CONFIGS,
  COMBAT_INTENSITY_CONFIGS,
  FORMAL_WEAPON_MAP,
  OMNI_TARGETED_PATCH_MAP,
  PLAYABLE_SQUAD_CONFIGS,
  STAGES,
  STAGE_MAP,
  WORKSHOP_UPGRADE_CONFIGS,
  type ActId,
  type CombatIntensity,
  type PlayableSquadId,
  type StageId,
  type WorkshopUpgradeId,
} from '../content/campaign';
import { STAGE_ENEMY_ROSTER_TAGS } from '../engine/enemies/actEnemies';
import { CAMPAIGN_OVERCLOCK_MAX_TIER, CAMPAIGN_RELIC_SLOT_CAP } from '../campaign/progression';
import {
  getActiveWorkshopLevels,
  isWorkshopUpgradeUnlocked,
  type CampaignSaveV2,
  type OvercontrolRunSave,
} from '../storage/saveStore';

const ASSET_BASE = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');

export type HubTabId = 'campaign' | 'workshop' | 'overcontrol_run' | 'daily';

export interface DispatchHubProps {
  save: CampaignSaveV2;
  activeRun: OvercontrolRunSave | null;
  runPersistenceState?: CheckpointPersistenceState;
  saveWarning: string | null;
  initialTab?: HubTabId;
  selectedStageId: StageId;
  selectedSquadId: PlayableSquadId;
  selectedAscension: 0 | 1 | 2 | 3 | 4 | 5;
  onSelectStage: (stageId: StageId) => void;
  onSelectSquad: (squadId: PlayableSquadId) => void;
  onSelectAscension: (level: 0 | 1 | 2 | 3 | 4 | 5) => void;
  onSelectIntensity?: (intensity: CombatIntensity) => void;
  onDeployCampaign: (
    stageId: StageId,
    squadId: PlayableSquadId,
    ascension: 0 | 1 | 2 | 3 | 4 | 5,
    ev?: Event,
    options?: { nakedChallenge?: boolean },
  ) => void;
  onReconcileCampaignWorkshop?: () => void;
  onResetCampaignProgression?: () => void;
  onPurchaseWorkshop: (upgradeId: WorkshopUpgradeId) => void;
  onToggleWorkshop: (upgradeId: WorkshopUpgradeId) => void;
  onClearActCarryOver?: (actId: ActId) => void;
  onStartOvercontrolRun: (
    squadId: PlayableSquadId,
    ascension: 0 | 1 | 2 | 3 | 4 | 5,
    ev?: Event,
    trialActOnly?: 'act1',
  ) => void;
  onResumeOvercontrolRun: (ev?: Event) => void;
  onAbandonOvercontrolRun: () => void;
  onDeployDaily: (ev?: Event, expectedDateUtc?: string) => void;
  onDailyIntro?: () => void;
  onLogoTap?: () => void;
  onBackHome?: () => void;
  onOpenArchive?: () => void;
  onOpenSettings?: () => void;
}

/**
 * OVERCONTROL v2.0 正式离线调度中枢（Dispatch Hub）：
 * - 顶部嵌入透明底品牌主标 Logo（overcontrol_logo.webp），兼容 360×740 / 390×844 / 1280×800；
 * - 支持三幕九关战役一键直发（首次默认 1-1、老档自动定位最新进度）、三小队切换、5 级机制型 Patch、
 *   「全城越权」6 节点跨幕连闯断点续玩与「每日异常」确定性挑战。
 */
export const DispatchHub = memo(function DispatchHub(props: DispatchHubProps) {
  const {
    save,
    activeRun,
    runPersistenceState = 'persisted',
    saveWarning,
    initialTab = 'campaign',
    selectedStageId,
    selectedSquadId,
    selectedAscension,
    onSelectStage,
    onSelectSquad,
    onSelectAscension,
    onSelectIntensity,
    onDeployCampaign,
    onReconcileCampaignWorkshop,
    onResetCampaignProgression,
    onPurchaseWorkshop,
    onToggleWorkshop,
    onClearActCarryOver,
    onStartOvercontrolRun,
    onResumeOvercontrolRun,
    onAbandonOvercontrolRun,
    onDeployDaily,
    onLogoTap,
    onBackHome,
    onOpenArchive,
    onOpenSettings,
  } = props;

  const [tab, setTab] = useState<HubTabId>(initialTab);
  useEffect(() => {
    if (tab === 'daily') props.onDailyIntro?.();
  }, [tab, props.onDailyIntro]);
  const [viewedAct, setViewedAct] = useState<ActId>(() => STAGE_MAP[selectedStageId]?.actId ?? 'act1');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const actDef = ACT_MAP[viewedAct];
  const actStages = STAGES.filter((s) => s.actId === viewedAct);
  const currentStage = STAGE_MAP[selectedStageId] ?? STAGE_MAP['1-1'];
  // 精确调度到下一个 UTC 零点自动刷新每日异常，并在前台恢复或点击出击时二次校验同日一致（P2-04 / P2-R2-03）
  const [dateUtc, setDateUtc] = useState(() => formatUtcDateKey());
  const [dailyDateRefreshedNotice, setDailyDateRefreshedNotice] = useState<string | null>(null);
  useEffect(() => {
    const refreshDate = () => {
      const next = formatUtcDateKey();
      setDateUtc((prev) => {
        if (prev === next) return prev;
        setDailyDateRefreshedNotice(null);
        return next;
      });
    };
    const now = new Date();
    const nextMidnightMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const delayMs = Math.max(50, Math.min(86_400_050, nextMidnightMs - now.getTime() + 50));
    const midnightTimer = window.setTimeout(refreshDate, delayMs);
    const fallbackTimer = window.setInterval(refreshDate, 30_000);
    window.addEventListener('focus', refreshDate);
    document.addEventListener('visibilitychange', refreshDate);
    return () => {
      window.clearTimeout(midnightTimer);
      window.clearInterval(fallbackTimer);
      window.removeEventListener('focus', refreshDate);
      document.removeEventListener('visibilitychange', refreshDate);
    };
  }, [dateUtc]);
  const dailyDef = useMemo(() => createDailyBreachDefinition(dateUtc), [dateUtc]);
  const todayDailyRec = save.dailyRecords.find((r) => r.challengeId === dailyDef.challengeId) ?? null;

  const isFreshSave = save.completedStages.length === 0;
  const maxAsc = save.campaignFlags.highestAscensionUnlocked;
  const endgameUnlocked = save.campaignFlags.endgameModesUnlocked;
  const act1TrialUnlocked = Boolean(save.campaignFlags.act1TrialUnlocked || save.completedStages.includes('1-3'));
  const workshopUnlocked = Boolean(save.campaignFlags.workshopUnlocked || save.completedStages.includes('1-1'));
  const patchUnlocked = save.campaignFlags.patchSystemUnlocked;
  const activeActCarry = save.actCarryOver?.[currentStage.actId] ?? null;
  const campaignProg = save.campaignProgress ?? null;
  const campaignProgStage = campaignProg ? STAGE_MAP[campaignProg.nextStageId] : null;
  const campaignProgActId = campaignProgStage?.actId ?? 'act1';
  const activeWsNow = getActiveWorkshopLevels(save);
  const workshopNeedsReconcile = Boolean(
    campaignProg &&
      WORKSHOP_UPGRADE_CONFIGS.some(
        (u) => (activeWsNow[u.id] ?? 0) !== (campaignProg.appliedWorkshopSnapshot[u.id] ?? 0),
      ),
  );
  const isDeployInheritedTarget = Boolean(
    selectedAscension === 0 &&
      ((campaignProg && campaignProg.nextStageId === selectedStageId) || (!campaignProg && selectedStageId === '1-1')),
  );
  const totalRunNodes = activeRun?.totalNodes ?? 6;
  const canAffordAnyWorkshop = WORKSHOP_UPGRADE_CONFIGS.some((u) => {
    const lv = save.workshopLevels?.[u.id] ?? 0;
    return isWorkshopUpgradeUnlocked(save, u.id) && lv < u.maxLevel && (save.offlineScrap ?? 0) >= u.costs[lv]!;
  });

  const handleActClick = (actId: ActId) => {
    setViewedAct(actId);
    const stagesInAct = STAGES.filter((s) => s.actId === actId);
    const unlockedInAct = stagesInAct.filter((s) => save.unlockedStages.includes(s.id));
    if (unlockedInAct.length > 0 && STAGE_MAP[selectedStageId].actId !== actId) {
      onSelectStage(unlockedInAct[unlockedInAct.length - 1]!.id);
    }
  };

  return (
    <div className="v2-hub-overlay" onPointerDown={(e) => e.stopPropagation()}>
      <div className={`v2-hub-shell is-${viewedAct}`}>
        {/* 品牌主标与模式切页 */}
        <div className="v2-hub-header">
          <div className="v2-hub-brand">
            <div className="v2-hub-brand-left">
              {onBackHome ? (
                <button type="button" className="v2-hub-back-btn" onClick={onBackHome} aria-label="返回游戏首页">
                  ← 首页
                </button>
              ) : null}
              <button
                type="button"
                className="v2-logo-tap-btn is-hub"
                aria-label="OVERCONTROL"
                onClick={onLogoTap}
              >
                <img
                  className="v2-hub-logo"
                  src={`${ASSET_BASE}assets/brand/overcontrol_logo.webp`}
                  alt="OVERCONTROL"
                  width={960}
                  height={324}
                  decoding="async"
                />
              </button>
            </div>
            <div className="v2-hub-tagline">
              <div className="v2-hub-tagline-top">
                <em>{save.completedStages.length}/9 解放</em>
                {onOpenArchive ? (
                  <button type="button" className="v2-hub-settings-btn is-archive" onClick={onOpenArchive}>
                    图鉴/演练
                  </button>
                ) : null}
                {onOpenSettings ? (
                  <button type="button" className="v2-hub-settings-btn" onClick={onOpenSettings}>
                    设置
                  </button>
                ) : null}
              </div>
              <span>离线调度中枢</span>
            </div>
          </div>

          <nav className="v2-hub-tabs is-quad" role="tablist" aria-label="调度模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'campaign'}
              className={`v2-hub-tab ${tab === 'campaign' ? 'is-active' : ''}`}
              onClick={() => setTab('campaign')}
            >
              三幕战役
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'workshop'}
              className={`v2-hub-tab ${tab === 'workshop' ? 'is-active' : ''} ${!workshopUnlocked ? 'is-locked' : ''}`}
              onClick={() => setTab('workshop')}
            >
              404车间
              {canAffordAnyWorkshop ? <i className="v2-hub-tab-dot" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'overcontrol_run'}
              className={`v2-hub-tab ${tab === 'overcontrol_run' ? 'is-active' : ''} ${
                !endgameUnlocked && !act1TrialUnlocked ? 'is-locked' : ''
              }`}
              onClick={() => setTab('overcontrol_run')}
            >
              {endgameUnlocked ? '全城越权' : '越权试炼'}
              {activeRun ? <i className="v2-hub-tab-dot" aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'daily'}
              className={`v2-hub-tab ${tab === 'daily' ? 'is-active' : ''} ${!endgameUnlocked ? 'is-locked' : ''}`}
              onClick={() => setTab('daily')}
            >
              每日异常
            </button>
          </nav>
        </div>

        {/* 如有进行中的跨幕连闯断点，顶部醒目提示一键续玩 */}
        {activeRun && tab === 'campaign' ? (
          <div className="v2-hub-resume-strip">
            <div>
              <em>
                {activeRun.trialActOnly ? 'ACT I TRIAL' : 'RUN IN PROGRESS'} // 节点{' '}
                {Math.min(totalRunNodes, activeRun.currentNodeIndex + 1)}/{totalRunNodes}
                {runPersistenceState === 'unverified' ? ' · 断点待核实' : runPersistenceState !== 'persisted' ? ' · ⚠ 仅内存暂存' : ''}
              </em>
              <strong>
                进行中的「{activeRun.trialActOnly ? '第 1 幕越权试炼' : '全城越权'}」（{activeRun.troops} 兵）
              </strong>
            </div>
            <button type="button" className="v2-hub-resume-btn" onClick={(e) => onResumeOvercontrolRun(e.nativeEvent)}>
              续玩
            </button>
          </div>
        ) : null}

        {saveWarning ? <div className="v2-save-warn">{saveWarning}</div> : null}

        {/* ==================== 模式 1：三幕九关战役 ==================== */}
        {tab === 'campaign' ? (
          <div className="v2-hub-body">
            {/* 3 幕导航条 */}
            <div className="v2-act-bar" role="tablist" aria-label="章节切换">
              {ACTS.map((act) => {
                const clearedCount = act.stages.filter((id) => save.completedStages.includes(id)).length;
                const unlockedCount = act.stages.filter((id) => save.unlockedStages.includes(id)).length;
                return (
                  <button
                    key={act.id}
                    type="button"
                    role="tab"
                    aria-selected={viewedAct === act.id}
                    className={`v2-act-pill is-${act.id} ${viewedAct === act.id ? 'is-active' : ''} ${
                      unlockedCount === 0 ? 'is-locked' : ''
                    }`}
                    onClick={() => handleActClick(act.id)}
                  >
                    <small>{act.code}</small>
                    <strong>{act.name}</strong>
                    <em>{unlockedCount === 0 ? '待解锁' : `${clearedCount}/3`}</em>
                  </button>
                );
              })}
            </div>

            <div className="v2-act-brief">
              <span>{actDef.subtitle}</span>
              <em>关底：{actDef.bossCode}</em>
            </div>

            {/* 当前幕 3 关突击推进路线图（清晰标出每关独立玩法形式、光影层次、首通奖励与连线进度） */}
            <div className="v2-stage-ladder is-roadmap" role="listbox" aria-label="突击推进路线图">
              {actStages.map((st, idx) => {
                const unlocked = save.unlockedStages.includes(st.id);
                const cleared = save.completedStages.includes(st.id);
                const rec = save.stageRecords[st.id];
                const isSelected = selectedStageId === st.id;
                return (
                  <div key={st.id} className="v2-stage-route-node">
                    {idx > 0 ? (
                      <div
                        className={`v2-stage-route-link ${
                          save.completedStages.includes(actStages[idx - 1]!.id) ? 'is-cleared' : ''
                        }`}
                        aria-hidden="true"
                      >
                        <i />
                        <span>突击推进</span>
                        <i />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={!unlocked}
                      className={`v2-stage-row ${isSelected ? 'is-selected' : ''} ${st.isActBoss ? 'is-boss' : ''} ${
                        cleared ? 'is-cleared' : ''
                      } ${!unlocked ? 'is-locked' : ''}`}
                      onClick={() => onSelectStage(st.id)}
                    >
                      <div className="v2-stage-code-col">
                        <span className="v2-stage-code">{st.code}</span>
                        {st.isActBoss ? (
                          <em className="v2-stage-boss-tag">BOSS</em>
                        ) : (
                          <em className="v2-stage-format-chip">{st.gameplayFormatTag}</em>
                        )}
                      </div>
                      <div className="v2-stage-info-col">
                        <div className="v2-stage-title-line">
                          <strong>{st.title}</strong>
                          <small className="v2-stage-light-tag">{st.lightingPreset.label}</small>
                        </div>
                        <span>{unlocked ? st.gameplayFormatDesc : '通关上一节点后解锁'}</span>
                        <em className="v2-stage-milestone">
                          {cleared ? '✓ 已获：' : '首通：'}
                          {st.milestoneRewardText}
                        </em>
                      </div>
                      <div className="v2-stage-badge-col">
                        {!unlocked ? (
                          <span className="v2-stage-lock">锁</span>
                        ) : rec?.bestRank ? (
                          <span className={`v2-stage-rank is-${rec.bestRank}`}>{rec.bestRank}</span>
                        ) : rec?.cleared ? (
                          <span className="v2-stage-rank is-legacy">通</span>
                        ) : (
                          <span className="v2-stage-new">待攻</span>
                        )}
                        {rec?.bestTimeSec ? <small>{Math.round(rec.bestTimeSec)}s</small> : null}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* 选中关战术简报 + 幕内突击补给传承提示 */}
            <div className="v2-stage-detail-card">
              <div className="v2-stage-detail-head">
                <em>
                  {currentStage.code} · [{currentStage.gameplayFormatTag}]
                  {currentStage.encounterName.startsWith(currentStage.encounterCode) ? '' : ` · ${currentStage.encounterCode}`}
                </em>
                <span>{currentStage.encounterName}</span>
              </div>
              <p>{currentStage.tacticalBrief}</p>
              <div className="v2-stage-enemy-roster" aria-label="本关专属敌兵阵容">
                <em>专属敌兵</em>
                {STAGE_ENEMY_ROSTER_TAGS[currentStage.id].map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
              {activeActCarry && currentStage.indexInAct > 1 ? (
                <div className="v2-carryover-pill">
                  <span>
                    ✦ 已装载幕内突击补给（来自 {activeActCarry.fromStageId}）：<strong>{activeActCarry.badgeText}</strong>
                  </span>
                  {onClearActCarryOver ? (
                    <button
                      type="button"
                      className="v2-carryover-clear"
                      onClick={() => onClearActCarryOver(currentStage.actId)}
                    >
                      卸下
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* 3 支可玩小队选择器（老周 / 阿驰 / 凌工） */}
            <div className="v2-hub-squad-row" role="radiogroup" aria-label="选择出击小队">
              {PLAYABLE_SQUAD_CONFIGS.map((sq) => {
                const unlocked = save.unlockedSquads.includes(sq.id);
                const active = selectedSquadId === sq.id;
                // G8 严格懒加载：未解锁的后期小队不提前拉取头像网络请求
                const showPortrait = unlocked || sq.id === 'engineers';
                return (
                  <button
                    key={sq.id}
                    type="button"
                    disabled={!unlocked}
                    className={`v2-hub-squad-card ${active ? 'is-active' : ''} ${!unlocked ? 'is-locked' : ''}`}
                    onClick={() => onSelectSquad(sq.id)}
                  >
                    <div className="v2-hub-squad-top">
                      {showPortrait ? (
                        <img
                          className="v2-hub-squad-avatar"
                          src={`${ASSET_BASE}assets/hd2d/${sq.portraitFile}`}
                          alt={sq.leaderName}
                        />
                      ) : (
                        <span className="v2-hub-squad-lock-avatar">{sq.code}</span>
                      )}
                      <div>
                        <strong>{sq.leaderName}</strong>
                        <small>{sq.code}</small>
                      </div>
                    </div>
                    <span className="v2-hub-squad-tag">
                      {unlocked ? sq.titleTag : sq.unlockRequirementText}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 5 级机制型 Patch 进阶档位（通关 2-3 后解锁） */}
            {patchUnlocked ? (
              <div className="v2-patch-bar">
                <div className="v2-patch-head">
                  <span>OMNI 机制补丁进阶</span>
                  <em>{selectedAscension === 0 ? '标准模式' : `PATCH LV.${selectedAscension}`}</em>
                </div>
                <div className="v2-patch-pills">
                  {([0, 1, 2, 3, 4, 5] as const).map((lv) => {
                    const locked = lv > maxAsc;
                    return (
                      <button
                        key={lv}
                        type="button"
                        disabled={locked}
                        className={`v2-patch-pill ${selectedAscension === lv ? 'is-active' : ''} ${locked ? 'is-locked' : ''}`}
                        onClick={() => onSelectAscension(lv)}
                      >
                        {lv === 0 ? '标准' : `Lv.${lv}`}
                      </button>
                    );
                  })}
                </div>
                {selectedAscension > 0 ? (
                  <p className="v2-patch-desc">
                    {ASCENSION_PATCH_CONFIGS[selectedAscension - 1]!.title}：
                    {ASCENSION_PATCH_CONFIGS[selectedAscension - 1]!.ruleDesc}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* M3 九关战役继承编队状态卡（仅标准战役显示，Patch 进阶独立隔离） */}
            {campaignProg && campaignProgStage && selectedAscension === 0 ? (
              <div className="v2-campaign-prog-card">
                <div className="v2-campaign-prog-head">
                  <em>
                    CAMPAIGN SQUAD // 推进至 {campaignProgStage.code} {campaignProgStage.title} · 种子 #{campaignProg.stageSeed}
                  </em>
                  <strong>
                    {PLAYABLE_SQUAD_CONFIGS.find((s) => s.id === campaignProg.squadId)?.leaderName} ·{' '}
                    {FORMAL_WEAPON_MAP[campaignProg.permanentWeaponId].label}
                  </strong>
                </div>
                <div className="v2-campaign-prog-chips">
                  <span>整编 {campaignProg.troops} 兵</span>
                  <span>护盾 {campaignProg.aegisCharges}/2</span>
                  <span>
                    遗物 {campaignProg.equippedRelics.length}/{CAMPAIGN_RELIC_SLOT_CAP[campaignProgActId]}（藏{' '}
                    {Object.keys(campaignProg.ownedRelics).length}）
                  </span>
                  <span>
                    超频 Lv.{campaignProg.overclockTier}/{CAMPAIGN_OVERCLOCK_MAX_TIER[campaignProgActId]}
                  </span>
                  <span>急停余量 {campaignProg.remainingEstops}</span>
                </div>
                <div className="v2-campaign-prog-actions">
                  {workshopNeedsReconcile && onReconcileCampaignWorkshop ? (
                    <button
                      type="button"
                      className="v2-campaign-prog-btn is-accent"
                      onClick={onReconcileCampaignWorkshop}
                    >
                      重新整编车间补给
                    </button>
                  ) : null}
                  {selectedStageId !== campaignProg.nextStageId ? (
                    <button
                      type="button"
                      className="v2-campaign-prog-btn"
                      onClick={() => {
                        setViewedAct(campaignProgActId);
                        onSelectStage(campaignProg.nextStageId);
                      }}
                    >
                      定位至 {campaignProgStage.code}
                    </button>
                  ) : null}
                  {onResetCampaignProgression ? (
                    <button type="button" className="v2-campaign-prog-btn is-muted" onClick={onResetCampaignProgression}>
                      开启新轮战役
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {onSelectIntensity ? (
              <div className="v2-home-intensity-strip" role="radiogroup" aria-label="调度作战强度切换">
                {COMBAT_INTENSITY_CONFIGS.map((tier) => {
                  const active = (save.selectedCombatIntensity ?? 'standard') === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`v2-home-intensity-pill is-${tier.id} ${active ? 'is-active' : ''}`}
                      onClick={() => {
                        if (!active) onSelectIntensity(tier.id);
                      }}
                    >
                      <em>{tier.code}</em>
                      <strong>{tier.label}</strong>
                      <small>{tier.id === 'overclock' ? '+30% 零件' : '硬核基线'}</small>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* 一键主出击按钮（明确区分九关继承推进 vs 裸装单关挑战） */}
            {selectedAscension > 0 ? (
              <button
                type="button"
                className="v2-primary-btn v2-hub-deploy-btn"
                onClick={(e) => onDeployCampaign(selectedStageId, selectedSquadId, selectedAscension, e.nativeEvent)}
              >
                部署 PATCH LV.{selectedAscension} · {currentStage.code} {currentStage.title}（独立进阶）
              </button>
            ) : isDeployInheritedTarget ? (
              <div className="v2-hub-deploy-stack">
                <button
                  type="button"
                  className="v2-primary-btn v2-hub-deploy-btn"
                  onClick={(e) =>
                    onDeployCampaign(
                      selectedStageId,
                      campaignProg ? campaignProg.squadId : selectedSquadId,
                      0,
                      e.nativeEvent,
                      { nakedChallenge: false },
                    )
                  }
                >
                  {campaignProg
                    ? `继承推进 ${currentStage.code} · ${currentStage.title}（${campaignProg.troops} 兵 · 遗物 ${campaignProg.equippedRelics.length}/${CAMPAIGN_RELIC_SLOT_CAP[campaignProgActId]}）`
                    : isFreshSave
                      ? `撕毁注销单 · 开启九关战役 ${currentStage.code}`
                      : `开启新轮九关战役 · ${currentStage.code} ${currentStage.title}`}
                </button>
                {campaignProg ? (
                  <button
                    type="button"
                    className="v2-secondary-btn v2-hub-naked-btn"
                    onClick={(e) =>
                      onDeployCampaign(selectedStageId, selectedSquadId, 0, e.nativeEvent, { nakedChallenge: true })
                    }
                  >
                    裸装单关挑战 {currentStage.code}（独立开局 · 不覆盖战役编队）
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="v2-primary-btn v2-hub-deploy-btn"
                onClick={(e) =>
                  onDeployCampaign(selectedStageId, selectedSquadId, 0, e.nativeEvent, { nakedChallenge: true })
                }
              >
                裸装重打 {currentStage.code} · {currentStage.title}
                {campaignProg ? `（保留 ${campaignProg.nextStageId} 战役编队）` : ''}
              </button>
            )}
          </div>
        ) : null}

        {/* ==================== 模式 1.5：404 离线车间永久沉淀 ==================== */}
        {tab === 'workshop' ? (
          <div className="v2-hub-body">
            <div className="v2-workshop-head">
              <div>
                <em>404 OFFLINE WORKSHOP // 永久手操改装</em>
                <h2>404 离线工匠车间</h2>
              </div>
              <div className="v2-scrap-pill">
                <span>离线零件</span>
                <strong>{save.offlineScrap ?? 0}</strong>
              </div>
            </div>
            <p className="v2-workshop-sub">
              每局战斗（无论胜败）都会结算离线零件。全部 6 项改装升级后可随时一键启用或停用，随时切回原味标准挑战。
            </p>
            <div className="v2-workshop-grid">
              {WORKSHOP_UPGRADE_CONFIGS.map((u) => {
                const unlocked = isWorkshopUpgradeUnlocked(save, u.id);
                const level = save.workshopLevels?.[u.id] ?? 0;
                const isMax = level >= u.maxLevel;
                const cost = isMax ? 0 : u.costs[level]!;
                const canAfford = unlocked && !isMax && (save.offlineScrap ?? 0) >= cost;
                const disabled = (save.workshopDisabledIds ?? []).includes(u.id);
                return (
                  <div
                    key={u.id}
                    className={`v2-workshop-card ${!unlocked ? 'is-locked' : ''} ${level > 0 && disabled ? 'is-paused-mod' : ''}`}
                  >
                    <div className="v2-workshop-card-top">
                      <div>
                        <span className="v2-workshop-code">{u.code} · {u.tag}</span>
                        <strong>{u.name}</strong>
                      </div>
                      <div className="v2-workshop-pips" aria-label={`当前等级 ${level}/${u.maxLevel}`}>
                        {Array.from({ length: u.maxLevel }).map((_, i) => (
                          <i key={i} className={i < level ? 'is-on' : ''} />
                        ))}
                      </div>
                    </div>
                    <p className="v2-workshop-desc">
                      {level > 0 ? u.levelDescs[level - 1] : u.desc}
                      {!isMax && unlocked ? ` → 下级：${u.levelDescs[level]}` : ''}
                    </p>
                    <div className="v2-workshop-card-actions">
                      {!unlocked ? (
                        <span className="v2-workshop-lock-tag">通关 {u.unlockedAfterStage} 解锁</span>
                      ) : isMax ? (
                        <span className="v2-workshop-max-tag">已满级 ✓</span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          className={`v2-workshop-buy-btn ${canAfford ? 'is-ready' : ''}`}
                          onClick={() => onPurchaseWorkshop(u.id)}
                        >
                          改装 · {cost} 零件
                        </button>
                      )}
                      {level > 0 && unlocked ? (
                        <button
                          type="button"
                          className={`v2-workshop-toggle-btn ${disabled ? 'is-off' : 'is-on'}`}
                          onClick={() => onToggleWorkshop(u.id)}
                        >
                          {disabled ? '已停用' : '已启用'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* ==================== 模式 2：全城越权 / 第 1 幕越权试炼 ==================== */}
        {tab === 'overcontrol_run' ? (
          <div className="v2-hub-body">
            <div className="v2-mode-hero is-run">
              <div className="v2-mode-eyebrow">
                {endgameUnlocked
                  ? 'OVERCONTROL RUN // 6 节点三幕肉鸽连闯'
                  : 'ACT I OVERCONTROL TRIAL // 2 节点越权试炼'}
              </div>
              <h2>{endgameUnlocked ? '全城越权 · 跨幕极限连战' : '第 1 幕越权试炼 · 肉鸽尝鲜'}</h2>
              <p>
                {endgameUnlocked ? (
                  <>
                    单局 10–14 分钟打穿三幕 6 节点（每幕路线二选一 + 幕底 Boss）。全 12 件遗物池（4 槽位）、3 阶构筑进化至{' '}
                    <strong>6 项终极改装</strong>，每幕结束接受 OMNI 行为分析并反制针对性热更新补丁！每节点尝试保存本地断点，确认保存后可刷新续玩。
                  </>
                ) : (
                  <>
                    通关 1-3 后提前开放 2 节点连闯试炼：选路突破外环/货运廊 → 接受 OMNI 市民异常行为分析与主动反制 → 携带遗物与老兵直击{' '}
                    <strong>ROUTE-01</strong>！通关 3-3 解锁完整三幕 6 节点连闯。
                  </>
                )}
              </p>
              <div className="v2-mode-stats">
                {endgameUnlocked ? (
                  <>
                    <span>完整连闯最远：{save.campaignFlags.overcontrolRunBestNodes}/6 节点</span>
                    <span>完整连闯通关：{save.campaignFlags.overcontrolRunClears} 次</span>
                    {(save.campaignFlags.act1TrialClears ?? 0) > 0 ? (
                      <span>第 1 幕试炼通关：{save.campaignFlags.act1TrialClears} 次</span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span>试炼最远：{save.campaignFlags.act1TrialBestNodes ?? 0}/2 节点</span>
                    <span>试炼通关：{save.campaignFlags.act1TrialClears ?? 0} 次</span>
                  </>
                )}
              </div>
            </div>

            {activeRun ? (
              <div className={`v2-active-run-card ${runPersistenceState !== 'persisted' ? 'is-session-only' : ''}`}>
                <div className="v2-active-run-head">
                  <em>
                    {runPersistenceState === 'persisted'
                      ? `本地断点已存档 · SEED #${activeRun.seed}`
                      : runPersistenceState === 'unverified' ? '本地断点暂时无法核实，请留在本页重试。'
                      : `⚠ 仅内存暂存（刷新会丢失）· SEED #${activeRun.seed}`}
                  </em>
                  <strong>
                    节点 {Math.min(totalRunNodes, activeRun.currentNodeIndex + 1)} / {totalRunNodes}
                  </strong>
                </div>
                <div className="v2-active-run-meta">
                  <span>小队：{PLAYABLE_SQUAD_CONFIGS.find((s) => s.id === activeRun.squadId)?.leaderName}</span>
                  <span>余兵：{activeRun.troops}</span>
                  <span>终极改装：{activeRun.ultimateMods.length}</span>
                  <span>OMNI 补丁：{activeRun.activeTargetedPatches.length}</span>
                </div>
                <div className="v2-result-actions">
                  <button type="button" className="v2-primary-btn" onClick={(e) => onResumeOvercontrolRun(e.nativeEvent)}>
                    继续当前{activeRun.trialActOnly ? '试炼' : '连闯'}
                  </button>
                  <button type="button" className="v2-secondary-btn" onClick={onAbandonOvercontrolRun}>
                    放弃本局档案
                  </button>
                </div>
              </div>
            ) : endgameUnlocked || act1TrialUnlocked ? (
              <>
                <div className="v2-hub-squad-row" role="radiogroup" aria-label="选择连闯小队">
                  {PLAYABLE_SQUAD_CONFIGS.map((sq) => {
                    const unlocked = save.unlockedSquads.includes(sq.id);
                    return (
                      <button
                        key={sq.id}
                        type="button"
                        disabled={!unlocked}
                        className={`v2-hub-squad-card ${selectedSquadId === sq.id ? 'is-active' : ''} ${!unlocked ? 'is-locked' : ''}`}
                        onClick={() => onSelectSquad(sq.id)}
                      >
                        <strong>{sq.leaderName}</strong>
                        <span className="v2-hub-squad-tag">{unlocked ? sq.titleTag : sq.unlockRequirementText}</span>
                      </button>
                    );
                  })}
                </div>
                {endgameUnlocked ? (
                  <div className="v2-result-actions">
                    <button
                      type="button"
                      className="v2-primary-btn v2-hub-deploy-btn"
                      onClick={(e) => onStartOvercontrolRun(selectedSquadId, selectedAscension, e.nativeEvent)}
                    >
                      开启「全城越权」6 节点三幕连闯
                    </button>
                    <button
                      type="button"
                      className="v2-secondary-btn"
                      onClick={(e) => onStartOvercontrolRun(selectedSquadId, 0, e.nativeEvent, 'act1')}
                    >
                      速开「第 1 幕越权试炼」（2 节点）
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="v2-primary-btn v2-hub-deploy-btn"
                    onClick={(e) => onStartOvercontrolRun(selectedSquadId, 0, e.nativeEvent, 'act1')}
                  >
                    开启「第 1 幕越权试炼」（2 节点尝鲜）
                  </button>
                )}
              </>
            ) : (
              <div className="v2-locked-mode-box">
                <strong>通关第 1 幕（1-3 ROUTE-01）即可抢先解锁「第 1 幕越权试炼」</strong>
                <p>当前战役完成度：{save.completedStages.length} / 9 关。推平 1-3 先尝鲜 2 节点越权试炼，推平 3-3 解锁完整三幕 6 节点！</p>
                <button type="button" className="v2-secondary-btn" onClick={() => setTab('campaign')}>
                  返回三幕战役推进
                </button>
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== 模式 3：每日异常（Daily Breach） ==================== */}
        {tab === 'daily' ? (
          <div className="v2-hub-body">
            <div className="v2-mode-hero is-daily">
              <div className="v2-mode-eyebrow">DAILY BREACH // {dailyDef.dateUtc} UTC</div>
              <h2>{dailyDef.title}</h2>
              <p>{dailyDef.briefing}</p>
              <div className="v2-daily-chips">
                <span>目标关卡：{dailyDef.stageId} {STAGE_MAP[dailyDef.stageId].title}</span>
                <span>固定小队：{PLAYABLE_SQUAD_CONFIGS.find((s) => s.id === dailyDef.squadId)?.leaderName}</span>
                <span>补丁等级：Lv.{dailyDef.ascensionLevel}</span>
                <span>OMNI 针对：{OMNI_TARGETED_PATCH_MAP[dailyDef.targetedPatchId].title}</span>
              </div>
              {todayDailyRec ? (
                <div className="v2-daily-best">
                  今日最佳成绩：<strong>{todayDailyRec.bestRank} 级</strong> · {todayDailyRec.bestScore} 分 ·{' '}
                  {Math.round(todayDailyRec.bestTimeSec)}s
                </div>
              ) : null}
            </div>

            {dailyDateRefreshedNotice ? (
              <div className="v2-daily-best" role="status">
                {dailyDateRefreshedNotice}
              </div>
            ) : null}

            {endgameUnlocked ? (
              <button
                type="button"
                className="v2-primary-btn v2-hub-deploy-btn"
                onClick={(e) => {
                  const liveDateUtc = formatUtcDateKey();
                  if (liveDateUtc !== dateUtc) {
                    setDateUtc(liveDateUtc);
                    setDailyDateRefreshedNotice(`已跨过 UTC 零点，已切换至今日（${liveDateUtc}）每日异常，请确认新种子后再次出击。`);
                    return;
                  }
                  setDailyDateRefreshedNotice(null);
                  onDeployDaily(e.nativeEvent, dailyDef.dateUtc);
                }}
              >
                接入今日每日异常（种子 #{dailyDef.seed}）
              </button>
            ) : (
              <div className="v2-locked-mode-box">
                <strong>通关 3-3 战役终局后开放每日异常</strong>
                <p>每日按 UTC 日期离线生成统一固定种子与规则集，无需联网即可体验同日同题，通关可生成归档单与朋友比拼成绩。</p>
                <button type="button" className="v2-secondary-btn" onClick={() => setTab('campaign')}>
                  返回战役推进
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
});

export { OvercontrolRunIntermission, type OvercontrolRunIntermissionProps } from './OvercontrolRunIntermission';
export { RunPersistenceNotice } from './RunPersistenceNotice';
