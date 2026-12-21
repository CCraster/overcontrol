import { Component, type ComponentType, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ActiveSubtitle } from '../audio/AudioEngine';
import { createDailyBreachDefinition } from '../campaign/dailyChallenge';
import {
  CAMPAIGN_OVERCLOCK_MAX_TIER,
  CAMPAIGN_RELIC_SLOT_CAP,
  createFreshCampaignProgression,
} from '../campaign/progression';
import { toCampaignCarryOverConfig } from '../campaign/checkpoint';
import {
  ACT_MAP,
  ASCENSION_PATCH_CONFIGS,
  CONTENT_VERSION,
  FORMAL_WEAPON_MAP,
  getWeaponDisplayName,
  WEAPON_MODULES,
  OMNI_TARGETED_PATCH_MAP,
  PLAYABLE_SQUAD_MAP,
  RULESET_VERSION,
  STAGE_MAP,
  ULTIMATE_MOD_MAP,
  WORKSHOP_UPGRADE_CONFIGS,
  createDefaultRunConfig,
  type ActCarryOverSupply,
  type ActId,
  type CombatIntensity,
  type PlayableSquadId,
  type RunConfig,
  type StageId,
  type UltimateModId,
  type WorkshopUpgradeId,
} from '../content/campaign';
import {
  M1_PROTOCOL_OPTIONS,
  MECH_THRESHOLD,
  buildIntraActCarryOverOptions,
  getBossHudDirective,
  getBossTacticStateKey,
  getMasterSwitchDirective,
  resolveDuoSynergy,
  type M1DefeatCause,
  type M1Snapshot,
  type M1SynergyId,
} from '../engine/m1Prototype';
import { DEBUG_WEAPON_OPTIONS, type DebugPhasePresetId } from '../debug/scenarios';
import { getProtocolOptionById, type M1ProtocolId } from '../engine/m1Director';
import { defenseLabels } from '../engine/damageHistory';
import type { CombatDamageFeedback } from '../engine/combatFeedback';
import { snapshotRunConfig } from '../engine/run/runConfig';
import {
  buildRunConfig,
  createOvercontrolRun,
  getUltimateModChoices,
  mitigatePatch,
  pickUltimateMod,
  selectRunRoute,
  type OvercontrolRunState,
} from '../engine/run/overcontrolRun';
import {
  DEBUG_MODE_STORAGE_KEY,
  RUN_STORAGE_KEY_V2,
  STORAGE_KEY_V2,
  applyCampaignAction,
  clearAllSaveData,
  createUniqueRunId,
  type CampaignAction,
  type CheckpointPersistenceState,
  getActiveWorkshopLevels,
  loadCampaignSaveV2,
  saveDebugPreference,
  type CampaignSaveV2,
  type CheckpointCleanupState,
  type PersistenceState,
  type PlayerSettings,
  type SettlementReceipts,
} from '../storage/saveStore';
import {
  ensureSafariChromeAnchors,
  installVisibleViewportInsetSync,
  syncSceneChromeColor,
  syncStandaloneClass,
} from '../vendor/web-game-kit/display';
import { resolveV2SceneChromeColor } from '../ui/sceneChrome';
import { installAntiZoomGuard } from '../ui/viewportGuard';
import { useUpdateCheck } from '../ui/useUpdateCheck';
import {
  scheduleMobileInstallHint,
  toggleFullscreen,
} from '../ui/mobileInstallHint';
import { TRAINING_DRILLS, type TrainingDrillId } from '../content/tacticalArchive';
import {
  TRAINING_CLEAR_EPOCH_STORAGE_KEY,
  TRAINING_PROGRESS_STORAGE_KEY,
  clearCompletedDrillsLocked,
  loadCompletedDrills,
  markDrillCompletedLocked,
  syncCompletedDrillsFromStorageEvent,
} from '../storage/tacticalArchiveStore';
import { MobileInstallGuideModal, useFullscreenControl } from './MobileInstallGuideModal';
import { TacticalArchiveModal } from './TacticalArchiveModal';
import type { DispatchHubProps, HubTabId } from './DispatchHub';
import type { OvercontrolRunIntermissionProps } from './OvercontrolRunIntermission';
import { RunPersistenceNotice } from './RunPersistenceNotice';
import { HomeScreen, SettingsModal, StoryIntroModal } from './HomeAndStoryShell';
import type { V2DebugOptions, V2RenderMetrics } from './FirstSceneShowcase';
import { PlayableFirstScene, type ProjectedCallout, type RewardChip, type SquadSpeechBubble } from './PlayableFirstScene';
import {
  abandonAuthorizedOvercontrolRun,
  advanceOvercontrolIntermissionStep,
  createDeployedRunContext,
  type DeployedRunContext,
  lockSettlementSnapshot,
  resolveOvercontrolRestartTrialMode,
  resolveResumeOvercontrolRun,
  settleRunDefeatSession,
  settleRunVictorySession,
  startAuthorizedOvercontrolRun,
  type ActiveDailyContext,
  type FinishedRunKind,
  type SessionVictoryBanner,
} from './runSessionController';
import type { V2DebugOverlayProps } from './V2DebugOverlay';
import './v2Styles.css';

const PORTRAIT_BASE = `${(import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')}assets/hd2d/`;

function portraitForSpeaker(speaker: ActiveSubtitle['speaker']): string {
  switch (speaker) {
    case 'engineers':
      return `${PORTRAIT_BASE}portrait_laozhou.webp`;
    case 'couriers':
      return `${PORTRAIT_BASE}portrait_achi.webp`;
    case 'electricians':
      return `${PORTRAIT_BASE}portrait_linggong.webp`;
    case 'volt02':
      return `${PORTRAIT_BASE}portrait_volt02.webp`;
    case 'omni99':
    case 'omni':
      return `${PORTRAIT_BASE}portrait_omni99.webp`;
    case 'tieshu':
      return `${PORTRAIT_BASE}portrait_tieshu.webp`;
    case 'sunian':
      return `${PORTRAIT_BASE}portrait_sunian.webp`;
    default:
      return `${PORTRAIT_BASE}portrait_route01.webp`;
  }
}

function compactMutatorTag(title?: string): string {
  if (!title) return 'SQ-00 工程班';
  return title.replace(/\s+/g, '').split('·')[0]!.slice(0, 7);
}

const TOTAL_SEGMENTS = 14;

const INITIAL_METRICS: V2RenderMetrics = {
  fps: 60,
  frameMs: 16.6,
  drawCalls: 0,
  triangles: 0,
  width: 390,
  height: 844,
  dpr: 2,
};

const DEFEAT_RECEIPT_COPY: Record<M1DefeatCause, { code: string; note: string }> = {
  laser_wall: {
    code: 'NAP-403-LASER',
    note: '违规穿越猩红热能检票区，系统已就地发放毛毯并开启 48 小时强制午休。',
  },
  cargo_truck: {
    code: 'NAP-503-TRUCK',
    note: '503 满载无人货车已替您完成极速投递（收件地址：OMNI 恒温休眠仓）。',
  },
  sniper_drone: {
    code: 'NAP-401-LOCK',
    note: '401 高空引导机完成 VIP 精准点名，建议下次见到红线立刻滑步切道。',
  },
  boss_railgun: {
    code: 'NAP-001-RAIL',
    note: '遭主脑重炮超额热情接待，您的小队工牌已礼貌归档至失物招领处。',
  },
  red_gate: {
    code: 'NAP-403-GATE',
    note: '未及覆写便强行刷卡通过红色休假闸机，系统判定您本人强烈渴望放假。',
  },
  container_block: {
    code: 'NAP-408-BOX',
    note: '与标准 404 集装箱亲密碰撞，已贴心为您自动签收「工伤带薪长假」。',
  },
  arc_conduit: {
    code: 'NAP-202-ARC',
    note: '高压泄洪电弧带已为您完成全身免费理疗，下次请先打爆路侧断路器再抢道。',
  },
  boss_ball_lightning: {
    code: 'NAP-203-ORB',
    note: 'VOLT-02 球形闪电末段锁定后直线突袭，下次看清锁定闪光后立刻滑步切道规避。',
  },
  boss_storm_strike: {
    code: 'NAP-203-STORM',
    note: '大坝超频雷暴落雷区完成定向点名，下次看到红圈蓄力请第一时间切道脱身。',
  },
  boss_omni_ring: {
    code: 'NAP-303-OMNI',
    note: 'OMNI v9.9 奇点数据环完成了礼貌接管，建议边走位边按序击碎红白数据环。',
  },
  elite_attack: {
    code: 'NAP-ELITE-LOCK',
    note: '遭关底精英锁道重击礼貌清场，请盯紧地面红色锁道预警与弱点暴露窗口。',
  },
  mirage_gate: {
    code: 'NAP-301-MIRAGE',
    note: '误入 OMNI 伪装完美通道，下次见到细微像素抖动闸门先点射戳穿真身。',
  },
  enemy_swarm: {
    code: 'NAP-404-SWARM',
    note: '被 OMNI 机械编队礼貌打包进快递箱，老周正在撬锁捞人中。',
  },
};

function resolveDefeatReceiptCopy(
  cause: M1DefeatCause | null | undefined,
  dmgSummary: M1Snapshot['damageSummary'] | null,
): { code: string; note: string } {
  const key: M1DefeatCause = cause ?? 'enemy_swarm';
  if (key !== 'enemy_swarm') {
    return DEFEAT_RECEIPT_COPY[key];
  }
  const label = dmgSummary?.finalBlowLabel ?? '';
  if (label.includes('电弧带')) return DEFEAT_RECEIPT_COPY.arc_conduit;
  if (label.includes('球形闪电')) return DEFEAT_RECEIPT_COPY.boss_ball_lightning;
  if (label.includes('雷暴') || label.includes('落雷')) return DEFEAT_RECEIPT_COPY.boss_storm_strike;
  if (label.includes('OMNI') || label.includes('数据环')) return DEFEAT_RECEIPT_COPY.boss_omni_ring;
  if (label.includes('幻觉') || label.includes('伪装')) return DEFEAT_RECEIPT_COPY.mirage_gate;
  if (label.includes('锁道') || label.includes('重压') || label.includes('清道夫') || label.includes('哨兵') || label.includes('双盾')) {
    return DEFEAT_RECEIPT_COPY.elite_attack;
  }
  return DEFEAT_RECEIPT_COPY.enemy_swarm;
}

interface ActiveCalloutItem extends ProjectedCallout {
  expiresAt: number;
}

function overclockLabel(hud: M1Snapshot) {
  if (hud.overclockTimer <= 0) return '';
  return hud.overclockDuration >= 900 ? '⚡ 常驻超频' : `⚡ 超频 ${Math.ceil(hud.overclockTimer)}s`;
}

/** 使用部署时的启用项，跨页修改车间不会改变本局。战前工具箱仅在战役模式发放。 */
function activeWorkshop(hud: M1Snapshot) {
  return WORKSHOP_UPGRADE_CONFIGS.filter(({ id }) =>
    (hud.workshopLevels?.[id] ?? 0) > 0 && (id !== 'ws_relic_pouch' || hud.runMode === 'campaign'));
}

function armamentCount(hud: M1Snapshot) {
  return Number(!!hud.coreBuild) + Number(!!hud.synergyBuild) + hud.weaponModules.length +
    hud.relicSummaries.length + Number(!!hud.carryOverBadge) + activeWorkshop(hud).length +
    hud.activeUltimateMods.length;
}

const CHOICE_EFFECTS: Record<M1ProtocolId, Record<ActId, string>> = {
  missile_turrets: { act1: '炮台自动追敌，翻门追加导弹', act2: '双炮台追击，快速拆断路器', act3: '声波导弹一击识破幻觉门' },
  courier_afterimage: { act1: '滑步更快，跨道劈出穿透月刃', act2: '跨道给电容柱充能，月刃重创涡轮', act3: '月刃破幻，弹反后立刻再滑步' },
  heavy_mech_flak: { act1: '换装机甲霰弹，近距离破盾拆箱', act2: '穿甲重炮专攻盾机和涡轮', act3: '机甲重炮强拆数据环和镜像' },
  chain_overload: { act1: '连锁闪电打后排，射速提升', act2: '闪电连续跳跃，打涡轮更痛', act3: '链闪重创棱镜机和幻觉门' },
  twin_barrages: { act1: '增加齐射，翻门震退周围敌人', act2: '断电或翻门引发雷暴震波', act3: '翻门或破幻时用声波扫清分身' },
  aegis_overdrive: { act1: '跨道弹反，集火电容和核心', act2: '弹反雷电，发射高压电弹', act3: '弹反激光，打出穿透重击' },
};

function protocolDescription(text: string) {
  return text.replace('假 S 牌匾印章', '总控装甲');
}

export function ArmamentSheet({ hud }: { hud: M1Snapshot }) {
  const squad = PLAYABLE_SQUAD_MAP[hud.startingSquadId];
  const firepower = hud.weaponId === 'overload_gatling'
    ? '高速连射，穿透前排目标'
    : FORMAL_WEAPON_MAP[hud.weaponId].strengths;
  const { mechs, soldiers } = hud.formation;
  const core = hud.coreBuild && getProtocolOptionById(hud.coreBuild, hud.actId);
  const synergy = hud.synergyBuild && getProtocolOptionById(hud.synergyBuild, hud.actId);
  const workshop = activeWorkshop(hud);
  const boosts = [
    overclockLabel(hud),
    hud.rockBoostTimer > 0 && `摇滚增伤 ${hud.rockBoostTimer.toFixed(1)}s`,
    hud.moduleBoostTimer > 0 && `模块增伤 ${hud.moduleBoostTimer.toFixed(1)}s`,
  ]
    .filter(Boolean).join(' · ');
  return (
    <div className="v2-armament-sheet">
      <section>
        <h3>编队与武器</h3>
        <p><strong>{squad.name} · {squad.leaderName}</strong>　{hud.weaponLabel}</p>
        <p>{firepower}</p>
        <p>{boosts || '暂无临时增益'}</p>
        {hud.weaponModules.length > 0 && (
          <p><strong>已焊模块 · {hud.weaponModules.length}</strong>　{hud.weaponModules.map(id => WEAPON_MODULES[id]).join(' / ')}</p>
        )}
      </section>
      <section>
        <h3>战力与生存</h3>
        <p><strong>{hud.troopCount} 兵</strong> · {mechs
          ? `${mechs} 台机甲 + ${soldiers} 护卫`
          : hud.troopCount >= MECH_THRESHOLD
            ? '兵力已达标 · 通过教学段后自动晋升机甲'
            : `距首台机甲差 ${MECH_THRESHOLD - hud.troopCount} 兵`}</p>
        <p>护盾 ×{hud.aegisCharges}　急停 ×{hud.estopCharges}</p>
      </section>
      <section>
        <h3>核心流派与协同</h3>
        {core ? <p><strong>{core.title}</strong> · {protocolDescription(core.desc)}</p> : <p>尚未选择核心流派</p>}
        {synergy && <p><strong>{synergy.title}</strong> · {synergy.desc}</p>}
        {hud.duoSynergy && <p><strong>融合技 · {hud.duoSynergy.title}</strong>　{hud.duoSynergy.desc}</p>}
        {hud.campaignOverclockTier > 0 && <p>战役超频 Lv.{hud.campaignOverclockTier}</p>}
        {hud.activeUltimateMods.map(id => (
          <p key={id}><strong>{ULTIMATE_MOD_MAP[id].title}</strong> · {ULTIMATE_MOD_MAP[id].desc}</p>
        ))}
      </section>
      <section>
        <h3>已收集遗物 · {hud.relicSummaries.length}</h3>
        {hud.relicSummaries.length === 0 && <p>尚未获取 · 击破货车、押运车或 Boss 装甲可获得</p>}
        {hud.relicSummaries.map(relic => (
          <p key={relic.id}>
            <strong>{relic.name} Lv.{relic.level}</strong><br />
            {relic.shortEffect} · 本局触发 {relic.triggers} 次
          </p>
        ))}
      </section>
      <section>
        <h3>404 车间与继承补给</h3>
        {workshop.length ? workshop.map(mod => {
          const level = hud.workshopLevels![mod.id]!;
          const desc =
            mod.id === 'ws_relic_pouch' && hud.pouchRelicGrants !== undefined
              ? hud.pouchRelicGrants === 0
                ? '受本幕遗物槽位上限限制，本局未额外发放'
                : hud.pouchRelicGrants < level
                  ? `受本幕等级上限限制，实际带入 1 件 Lv.${hud.pouchRelicGrants} 遗物`
                  : mod.levelDescs[level - 1]
              : mod.levelDescs[level - 1];
          return <p key={mod.id}><strong>{mod.name} Lv.{level}</strong> · {desc}</p>;
        }) : <p>未启用车间改装</p>}
        <p>{hud.carryOverBadge ?? '暂无继承补给'}</p>
      </section>
      <section>
        <h3>本局异常与 OMNI 补丁</h3>
        <p><strong>{hud.mutator.title}</strong> · {hud.mutator.desc}</p>
        {ASCENSION_PATCH_CONFIGS.slice(0, hud.ascensionLevel).map(patch => (
          <p key={patch.code}><strong>{patch.title}</strong> · {patch.ruleDesc}</p>
        ))}
        {hud.activeTargetedPatches.map(id => (
          <p key={id}>
            <strong>{OMNI_TARGETED_PATCH_MAP[id].title}{hud.mitigatedPatch === id && '（已反制 · 效果减半）'}</strong>
            {' · '}{OMNI_TARGETED_PATCH_MAP[id].effectDesc}
          </p>
        ))}
      </section>
    </div>
  );
}

interface StageHandoffState {
  /** 承接沿用上一场的出击方式，避免独立局在下一关碰到同关战役时被切换。 */
  nakedChallenge: boolean;
  fromStageId: StageId;
  toStageId: StageId;
  supply: ActCarryOverSupply | null;
  squadId: PlayableSquadId;
  ascension: 0 | 1 | 2 | 3 | 4 | 5;
}

/** 预热和首次打开共用同一个导入。加载完成后直接渲染组件，避免首次读取 lazy 时再次挂起。 */
export function createLazyPanel<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let pending: ReturnType<typeof load> | undefined;
  let resolved: ComponentType<P> | undefined;
  function preload() {
    return pending ??= load().then(module => {
      resolved = module.default;
      return module;
    }, error => {
      // 预热可能发生在离线期间，保留首次主动打开时的加载机会。
      pending = undefined;
      throw error;
    });
  }
  let Lazy = lazy(preload);
  return {
    preload,
    get Panel(): ComponentType<P> { return resolved ?? Lazy; },
    retry() {
      if (!resolved) Lazy = lazy(preload);
    },
  };
}

const hubPanel = createLazyPanel<DispatchHubProps>(async () => ({ default: (await import('./DispatchHub')).DispatchHub }));
const intermissionPanel = createLazyPanel<OvercontrolRunIntermissionProps>(async () => ({
  default: (await import('./OvercontrolRunIntermission')).OvercontrolRunIntermission,
}));
const debugPanel = createLazyPanel<V2DebugOverlayProps>(async () => ({
  default: (await import('./V2DebugOverlay')).V2DebugOverlay,
}));

function preloadDispatchHub() {
  // 预热失败时保持首页可用，主动打开时由错误边界提供重试入口。
  void hubPanel.preload().catch(() => {});
}

interface LazyPanelProps<P extends object> {
  panel: ReturnType<typeof createLazyPanel<P>>;
  panelProps: P;
  onHome: () => void;
  onBlockingChange?: (blocked: boolean) => void;
}

function LazyFallbackWatcher({ onChange }: { onChange: (loading: boolean) => void }) {
  useEffect(() => {
    onChange(true);
    return () => {
      onChange(false);
    };
  }, [onChange]);
  return null;
}

/** 只替换加载失败的面板，画布与战斗状态继续由主场景持有；加载态与报错态共用统一阻塞状态，防止失败切换时误恢复底层战斗（P2-R2-02）。 */
export class LazyPanelErrorBoundary<P extends object> extends Component<LazyPanelProps<P>> {
  state = { failed: false };
  private loadingBlocked = false;
  private lastBlocked = false;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  private setLoadingBlocked = (loading: boolean) => {
    this.loadingBlocked = loading;
    this.syncBlocking();
  };

  private syncBlocking() {
    const next = this.state.failed || this.loadingBlocked;
    if (next !== this.lastBlocked) {
      this.lastBlocked = next;
      this.props.onBlockingChange?.(next);
    }
  }

  componentDidMount() {
    this.syncBlocking();
  }

  componentDidUpdate() {
    this.syncBlocking();
  }

  componentWillUnmount() {
    this.loadingBlocked = false;
    if (this.lastBlocked) {
      this.lastBlocked = false;
      this.props.onBlockingChange?.(false);
    }
  }

  render() {
    if (this.state.failed) {
      const retry = () => {
        this.props.panel.retry();
        this.setState({ failed: false });
      };
      return (
        <div className="v2-result-overlay v2-handoff-overlay" onPointerDown={e => e.stopPropagation()}>
          <div className="v2-handoff-card" role="alert">
            <h2 className="v2-handoff-title">面板加载失败</h2>
            <div className="v2-result-actions-pair">
              <button type="button" className="v2-primary-btn" onClick={retry}>重试加载</button>
              <button type="button" className="v2-secondary-btn" onClick={this.props.onHome}>返回首页</button>
            </div>
          </div>
        </div>
      );
    }
    const Panel = this.props.panel.Panel;
    const loadingFallback = (
      <div className="v2-result-overlay v2-handoff-overlay" onPointerDown={e => e.stopPropagation()}>
        <LazyFallbackWatcher onChange={this.setLoadingBlocked} />
        <div className="v2-handoff-card v2-lazy-loading-card" role="status" aria-live="polite">
          <h2 className="v2-handoff-title">正在加载离线面板…</h2>
          <p className="v2-lazy-loading-copy">弱网环境下首次载入可能需要几秒，也可随时返回首页。</p>
          <div className="v2-result-actions-pair">
            <button type="button" className="v2-secondary-btn" onClick={this.props.onHome}>返回首页</button>
          </div>
        </div>
      </div>
    );
    return <Suspense fallback={loadingFallback}><Panel {...this.props.panelProps} /></Suspense>;
  }
}

function DispatchHub(props: DispatchHubProps & { onBackHome: () => void }) {
  return <LazyPanelErrorBoundary panel={hubPanel} panelProps={props} onHome={props.onBackHome} />;
}

function OvercontrolRunIntermission(props: OvercontrolRunIntermissionProps & { onSaveAndReturnHome: () => void }) {
  return <LazyPanelErrorBoundary panel={intermissionPanel} panelProps={props} onHome={props.onSaveAndReturnHome} />;
}

function V2DebugOverlay({
  onHome,
  onBlockingChange,
  ...props
}: V2DebugOverlayProps & { onHome: () => void; onBlockingChange?: (blocked: boolean) => void }) {
  if (!props.debugEnabled && !props.showFps && !props.drawerOpen) return null;
  return (
    <LazyPanelErrorBoundary
      panel={debugPanel}
      panelProps={props}
      onHome={onHome}
      onBlockingChange={onBlockingChange}
    />
  );
}

export function BattleMessages({ banner, subtitle }: {
  banner: M1Snapshot['eventBanner'];
  subtitle: ActiveSubtitle | null;
}) {
  return <>
    {banner && (banner.tutorial || !subtitle) ? (
      <div className={`v2-event-banner is-${banner.tone}${banner.tutorial ? ' is-tutorial' : ''}`} role="status">
        <i className="v2-event-dot" aria-hidden="true" />
        <span>{banner.text}</span>
      </div>
    ) : null}
    {subtitle ? (
      <div className={`v2-radio-sub is-${subtitle.speaker}`} role="status">
        <div className="v2-radio-avatar">
          <img src={portraitForSpeaker(subtitle.speaker)} alt={subtitle.speakerName} />
        </div>
        <div className="v2-radio-copy">
          <em>{subtitle.speakerName}</em>
          <span>{subtitle.text}</span>
        </div>
      </div>
    ) : null}
  </>;
}

export function DamageReport({ status, summary }: {
  status: 'victory' | 'defeat';
  summary: M1Snapshot['damageSummary'];
}) {
  const { finalBlowLabel, primaryLossSource, encounterLossSource, totalActualLoss, preventedHits, recentKeyEvents } = summary;
  const defeated = status === 'defeat';
  return (
    <div className="v2-damage-telemetry-box">
      {defeated && finalBlowLabel && (
        <div className="v2-damage-telemetry-row">
          <span>终击致命来源</span><strong>{finalBlowLabel}</strong>
        </div>
      )}
      {!defeated && totalActualLoss === 0 ? (
        <div className="v2-damage-telemetry-row">
          <span>本局战损</span><strong>无伤完美通关</strong>
        </div>
      ) : primaryLossSource && (
        <div className="v2-damage-telemetry-row">
          <span>主要减员来源</span><strong>{primaryLossSource.label}（-{primaryLossSource.actualLoss} 兵）</strong>
        </div>
      )}
      {defeated && encounterLossSource && (
        <div className="v2-damage-telemetry-row">
          <span>关底遭遇战减员</span><strong>{encounterLossSource.label}（-{encounterLossSource.actualLoss} 兵）</strong>
        </div>
      )}
      <div className="v2-damage-telemetry-row">
        <span>拦阻次数</span>
        <strong>{preventedHits.aegis + preventedHits.dash_shield + preventedHits.parry + preventedHits.estop} 次</strong>
      </div>
      {preventedHits.dash_shield > 0 && (
        <div className="v2-damage-telemetry-row">
          <span>精密闪避 · 零减员</span><strong>{preventedHits.dash_shield} 次</strong>
        </div>
      )}
      {preventedHits.parry > 0 && (
        <div className="v2-damage-telemetry-row">
          <span>弹反挡伤</span><strong>{preventedHits.parry} 次</strong>
        </div>
      )}
      {defeated && recentKeyEvents.length > 0 && (
        <div className="v2-damage-timeline">
          <em>战损关键节点</em>
          {recentKeyEvents.slice(-4).map((ev, idx) => (
            <div key={idx} className="v2-damage-timeline-item">
              <span>{ev.t.toFixed(1)}s</span>
              <b>{ev.label}</b>
              <i className={ev.delta >= 0 ? 'is-gain' : 'is-loss'}>
                {ev.delta >= 0 ? `+${ev.delta}` : `${ev.delta}`} 兵
              </i>
            </div>
          ))}
        </div>
      )}
      {defeated && summary.actionableTip && <p className="v2-damage-tip">战术复盘：{summary.actionableTip}</p>}
    </div>
  );
}

type Plaque = NonNullable<NonNullable<M1Snapshot['boss']>['metaPlaque']>;

/** 印章跟随引擎指定的一侧。纸面让手势穿透至画布，只有签收按钮接收点击。 */
export function PlaqueCertificate({ mp, hud, reply, onAccept }: {
  mp: Plaque;
  hud: Pick<M1Snapshot, 'score' | 'kills' | 'elapsed'>;
  reply: string | null;
  onAccept: () => void;
}) {
  const showExplicitGuide = mp.elapsedSec >= 6 || mp.fakeAcceptClicks >= 2 || mp.swipeUnlocked;
  const damaged = mp.swipeUnlocked || mp.hp < mp.maxHp;
  const damage = Math.round(100 * (1 - mp.hp / mp.maxHp));
  return (
    <section className={`v2-meta-plaque-panel${damaged ? ' is-cracked' : ''}`}>
      <div className="v2-result-head">
        <div><div className="v2-result-eyebrow">OMNI // MUNICIPAL ARCHIVE</div>
          <h2 className="v2-result-title">《3-3 OMNI 托管结案证明》</h2>
        </div>
        <b className="v2-rank-badge">RANK S</b>
      </div>
      <div className="v2-brief-stats">
        <span>战术得分<b>{hud.score}</b></span>
        <span>击毁<b>{hud.kills}</b></span>
        <span>用时<b>{Math.round(hud.elapsed)}s</b></span>
      </div>
      <div className={`v2-certificate-body ${mp.sealX < 0 ? 'is-left' : ''}`}>
        <span>系统已为您代劳剩余全部战斗，永久休假即刻生效</span>
        <b className="v2-omni-seal">OMNI<br />终审红章</b>
      </div>
      {damaged && <div className="v2-plaque-damage" style={{ '--damage': damage + '%' } as React.CSSProperties}>
        破损 {damage}%
      </div>}
      <button type="button" className="v2-primary-btn v2-meta-fake-btn"
        onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onAccept(); }}>
        签收 S 级永久休假
      </button>
      {reply && <div className="v2-meta-quip-inline">{showExplicitGuide ? reply : '申请已受理，正在核对市民身份。'}</div>}
      {showExplicitGuide && <div className="v2-seal-guide" role="status">
        404 紧急通讯 · {mp.swipeUnlocked ? '瞄准红印，持续开火！' : `滑向${mp.sealX < 0 ? '左' : '右'}侧红印，轰碎牌匾！`}
      </div>}
      <small>签署即视作自愿永久移交手动操控权 · OMNI 市民条款第 99 条</small>
    </section>
  );
}

type MasterSwitchState = NonNullable<NonNullable<M1Snapshot['boss']>['masterSwitch']>;

/**
 * 3-3 实体红色总电闸主动下拉控件（H-01）：
 * - 未归中对准时保持只读提示（pointer-events: none），不干扰画布横向走位；
 * - 归中对准（alignedAtCenter）后解锁机械红闸拉杆，必须按住向下拉到底（或按 ↓ / 空格）才切断托管，中途松手弹簧回弹。
 */
export function MasterSwitchLever({ sw, onPull, onStep, onRelease }: {
  sw: MasterSwitchState;
  onPull: (progress: number, commit: boolean, ev?: Event) => void;
  onStep?: (delta: number, ev?: Event) => void;
  onRelease: (ev?: Event) => void;
}) {
  const drag = useRef<{ id: number; startY: number; captured: boolean; target?: HTMLDivElement | null } | null>(null);
  const onReleaseRef = useRef(onRelease);
  onReleaseRef.current = onRelease;
  const pulledRef = useRef(sw.pulled);
  pulledRef.current = sw.pulled;
  const directive = getMasterSwitchDirective(sw);
  const ratio = Math.max(0, Math.min(1, sw.pullProgress));
  const pct = Math.round(ratio * 100);

  // 失去归中或已完成拉闸时立即清空拖拽引用，杜绝重新归中后旧指针残留误拉（P1-02）
  useEffect(() => {
    if (!sw.alignedAtCenter || sw.pulled) {
      drag.current = null;
    }
  }, [sw.alignedAtCenter, sw.pulled]);

  // 仅在窗口失焦、切后台、全局 Escape/ArrowUp 撤销或控件真正卸载时取消未完成拉闸，严禁随父组件 HUD 刷新误中断跨帧拖拽（P0-R2-01 / P1-R3-01）
  useEffect(() => {
    const releaseDragCapture = () => {
      const active = drag.current;
      drag.current = null;
      if (active?.captured && active.target) {
        try {
          active.target.releasePointerCapture(active.id);
        } catch {
          // ignore
        }
      }
    };
    const clear = () => {
      releaseDragCapture();
      // 不依赖 React 已提交的 pullProgressRef：即使键盘队列尚未刷新到 HUD，失焦也立即通知引擎同步清空未消费步进（P1-R3-01）
      if (!pulledRef.current) onReleaseRef.current();
    };
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) clear();
    };
    const onWindowKeyDown = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if ((ev.key === 'Escape' || ev.key === 'ArrowUp') && drag.current) {
        releaseDragCapture();
        if (!pulledRef.current) onReleaseRef.current();
      }
    };
    window.addEventListener?.('blur', clear);
    window.addEventListener?.('pagehide', clear);
    window.addEventListener?.('keydown', onWindowKeyDown as EventListener);
    document?.addEventListener?.('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener?.('blur', clear);
      window.removeEventListener?.('pagehide', clear);
      window.removeEventListener?.('keydown', onWindowKeyDown as EventListener);
      document?.removeEventListener?.('visibilitychange', onVisibility);
      const hadDrag = drag.current !== null;
      releaseDragCapture();
      if (hadDrag && !pulledRef.current) onReleaseRef.current();
    };
  }, []);

  if (!sw.alignedAtCenter) {
    return (
      <div className="v2-master-switch-cue" role="status">
        <em>MANUAL OVERRIDE // PHYSICAL MASTER SWITCH</em>
        <strong>{directive.cueText}</strong>
      </div>
    );
  }

  const cancelPull = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    drag.current = null;
    if (!sw.pulled) onRelease(e.nativeEvent);
  };

  return (
    <section className="v2-master-switch-console">
      <div className="v2-master-switch-cue is-locked" role="status">
        <em>MANUAL OVERRIDE // PHYSICAL MASTER SWITCH</em>
        <strong>{directive.cueText}</strong>
      </div>
      <div
        className={`v2-master-switch-lever${sw.phase === 'pulling' ? ' is-pulling' : ''}`}
        role="slider"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="实体红色总电闸拉杆，向下拉到底切断 OMNI 托管"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        style={{ '--pull': `${pct}%`, '--pull-ratio': String(ratio) } as React.CSSProperties}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0 || sw.pulled || !sw.alignedAtCenter) return;
          e.stopPropagation();
          let captured = false;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            captured = true;
          } catch {
            // 兼容合成指针环境
          }
          drag.current = { id: e.pointerId, startY: e.clientY, captured, target: e.currentTarget };
          onPull(Math.max(0.06, sw.pullProgress), false, e.nativeEvent);
        }}
        onPointerMove={e => {
          const active = drag.current;
          if (!active || active.id !== e.pointerId || sw.pulled || !sw.alignedAtCenter) return;
          // 鼠标左键已松开时绝不以悬停移动推进拉闸（P1-02）
          if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
            cancelPull(e);
            return;
          }
          e.stopPropagation();
          const nextRatio = Math.max(0, Math.min(1, (e.clientY - active.startY) / 88));
          if (nextRatio >= 1) {
            drag.current = null;
            onPull(1, true, e.nativeEvent);
          } else {
            onPull(Math.max(0.06, nextRatio), false, e.nativeEvent);
          }
        }}
        onPointerUp={e => {
          const active = drag.current;
          if (!active || active.id !== e.pointerId) return;
          e.stopPropagation();
          drag.current = null;
          if (sw.pulled || !sw.alignedAtCenter) return;
          const finalRatio = Math.max(0, Math.min(1, (e.clientY - active.startY) / 88));
          if (finalRatio >= 1) onPull(1, true, e.nativeEvent);
          else onRelease(e.nativeEvent);
        }}
        onPointerCancel={cancelPull}
        onLostPointerCapture={cancelPull}
        onPointerLeave={e => {
          const active = drag.current;
          if (active && active.id === e.pointerId && !active.captured) cancelPull(e);
        }}
        onKeyDown={e => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S' || e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (onStep) {
              onStep(0.36, e.nativeEvent);
            } else {
              const next = Math.min(1, sw.pullProgress + 0.36);
              onPull(next, next >= 1, e.nativeEvent);
            }
          } else if (e.key === 'ArrowUp' || e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            const active = drag.current;
            drag.current = null;
            if (active?.captured) {
              try {
                e.currentTarget.releasePointerCapture(active.id);
              } catch {
                // ignore
              }
            }
            // 不传时间戳，立即同步撤销未消费队列并复位，避免同帧旧拖拽/旧步进继续提交（P1-R3-01）
            onRelease();
          }
        }}
      >
        <div className="v2-master-switch-rail" aria-hidden="true">
          <i className="v2-master-switch-fill" />
          <span className="v2-master-switch-handle">
            <b>拉下总闸</b>
            <em>{pct > 0 ? `${pct}%` : '▼ 下拉断电'}</em>
          </span>
        </div>
        <small className="v2-master-switch-hint">松手会回弹 · 桌面端可按 ↓ 或空格</small>
      </div>
    </section>
  );
}

const DEBUG_TAP_TARGET = 7;
const DEBUG_TAP_WINDOW_MS = 4000;
/** 章节承接卡自动切入倒计时（5 秒，轻点非按钮区域即永久暂停本次倒计时，改由玩家手动进入）。 */
const HANDOFF_AUTO_DEPLOY_MS = 5000;
const HANDOFF_AUTO_DEPLOY_SECONDS = Math.ceil(HANDOFF_AUTO_DEPLOY_MS / 1000);

function readInitialDebugEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  const param = new URLSearchParams(window.location.search).get('debug');
  if (param === '0' || param === 'false') return false;
  if (param === '1' || param === 'true') return true;
  try {
    return window.localStorage.getItem(DEBUG_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * OVERCONTROL v2.0 完整三幕九关战役 + 「全城越权」跨幕连闯 + 每日异常主视图：
 * - 待机态展示带品牌主标 Logo 的正式离线调度中枢（DispatchHub）；
 * - 战中动态适配三幕 3D 生态、9 关遭遇战 HUD、OMNI P2 Meta 假 S 牌匾与 P3 实体总电闸演出；
 * - 结算态呈现 P2-02 真实战损归因回执单、跨幕剧情解锁与一键推进下一关。
 */
export function V2FirstSceneView() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<PlayableFirstScene | null>(null);
  const prevTroopsRef = useRef<number>(8);
  const lastDamageFeedbackRef = useRef<CombatDamageFeedback | null>(null);
  const activeDailyRef = useRef<ActiveDailyContext | null>(null);
  const lastFinishedRunKindRef = useRef<FinishedRunKind>(null);
  const deployCampaignRef = useRef<
    ((stageId: StageId, squadId: PlayableSquadId, ascension: 0 | 1 | 2 | 3 | 4 | 5, ev?: Event) => void) | null
  >(null);
  const quickDeployBlockedRef = useRef<boolean>(false);
  const topOverlayModalOpenRef = useRef<boolean>(false);
  const prevTopOverlayOpenRef = useRef<boolean>(false);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const drillHudRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const chromeHostRef = useRef<HTMLDivElement | null>(null);
  const fullscreenRequestEpochRef = useRef<number>(0);
  const onHomeReadyRef = useRef<boolean>(false);
  const logoTapRef = useRef<{ count: number; lastAt: number; timer: number }>({ count: 0, lastAt: 0, timer: 0 });
  const updateNotice = useUpdateCheck();

  const defaultDebugOn = readInitialDebugEnabled();

  const initialSaveLoaded = useRef<{ save: CampaignSaveV2; warning: string | null } | null>(null);
  if (!initialSaveLoaded.current) {
    initialSaveLoaded.current = loadCampaignSaveV2();
  }
  const [save, setSave] = useState<CampaignSaveV2>(initialSaveLoaded.current.save);
  const [saveWarning, setSaveWarning] = useState<string | null>(initialSaveLoaded.current.warning);
  const saveRef = useRef<CampaignSaveV2>(save);
  const [activeRun, setActiveRun] = useState<OvercontrolRunState | null>(null);
  const activeRunRef = useRef<OvercontrolRunState | null>(null);
  // 仅在确认写入或接收更新的磁盘断点后更新，未保存的本页操作继续基于上次确认版本。
  const persistedRunRef = useRef<OvercontrolRunState | null>(null);
  // 大厅的两个引用可以被 storage 更新，已出击战斗只认部署时的上下文。
  const deployedRunRef = useRef<DeployedRunContext | null>(null);
  const deployedModeRef = useRef<RunConfig['mode'] | null>(null);
  const receiptRef = useRef<SettlementReceipts | null>(null);
  const [staleResult, setStaleResult] = useState(false);
  const [settling, setSettling] = useState(false);
  const [victorySettlementState, setVictorySettlementState] = useState<'pending' | 'persisted' | 'failed'>('pending');
  const [handoffError, setHandoffError] = useState<string | null>(null);
  // 先应用前一笔事务返回的会话进度，再从 ref 读取下一笔输入。跨页排他由存储层提供。
  const storageQueue = useRef(Promise.resolve());
  const enqueueStorage = useCallback((task: () => Promise<void>) => {
    storageQueue.current = storageQueue.current.then(task).catch(error => {
      console.error('OVERCONTROL 存档操作失败', error);
      setSaveWarning('存档操作异常，请留在当前页重试。');
    });
    return storageQueue.current;
  }, []);
  const retrySettlement = useRef<(() => Promise<void>) | null>(null);
  const lastCampaignSettlement = useRef<(() => Promise<void>) | null>(null);
  const [lastFinishedRunKind, setLastFinishedRunKind] = useState<FinishedRunKind>(null);

  /** P0-01：调试「连闯测试」完全运行在内存隔离态，绝不覆写正式 overcontrol.run.v2 档案 */
  const [debugRunPreview, setDebugRunPreview] = useState<OvercontrolRunState | null>(null);
  const debugRunPreviewRef = useRef<OvercontrolRunState | null>(null);
  debugRunPreviewRef.current = debugRunPreview;
  const [runPersistenceState, setRunPersistenceState] = useState<CheckpointPersistenceState>('none');
  const [runIntermissionOpen, setRunIntermissionOpenRaw] = useState(false);
  const [routeSubmitting, setRouteSubmitting] = useState(false);
  const [debugLazyBlocked, setDebugLazyBlocked] = useState(false);
  const runIntermissionOpenRef = useRef(false);
  const runNavEpochRef = useRef(0);
  const routeSubmittingRef = useRef(false);
  const routeDeployPromiseRef = useRef<Promise<void> | null>(null);
  const startRunInFlightRef = useRef<{ epoch: number; promise: Promise<void> } | null>(null);
  const resumeRunInFlightRef = useRef<{ epoch: number; promise: Promise<void> } | null>(null);
  const setRunIntermissionOpen = useCallback((open: boolean) => {
    runIntermissionOpenRef.current = open;
    if (!open) runNavEpochRef.current += 1;
    setRunIntermissionOpenRaw(open);
  }, []);

  const [victoryInfo, setVictoryInfo] = useState<SessionVictoryBanner | null>(null);
  const [defeatScrapEarned, setDefeatScrapEarned] = useState<number>(0);
  const [defeatPersistenceState, setDefeatPersistenceState] = useState<PersistenceState>('skipped');
  const [defeatCleanupState, setDefeatCleanupState] = useState<CheckpointCleanupState>('not_applicable');
  const [defeatCleanupWarning, setDefeatCleanupWarning] = useState<string | null>(null);
  const [carryOverChoices, setCarryOverChoices] = useState<ActCarryOverSupply[]>([]);
  const [selectedCarryOverKind, setSelectedCarryOverKind] = useState<ActCarryOverSupply['kind'] | null>(null);
  const [handoffState, setHandoffState] = useState<StageHandoffState | null>(null);
  const [handoffCountdownPaused, setHandoffCountdownPaused] = useState(false);
  const [handoffSecondsLeft, setHandoffSecondsLeft] = useState(HANDOFF_AUTO_DEPLOY_SECONDS);
  const handoffPausedRef = useRef(false);
  const handoffTokenRef = useRef(0);
  handoffPausedRef.current = handoffCountdownPaused;
  const openHandoff = useCallback((next: StageHandoffState | null) => {
    handoffTokenRef.current += 1;
    handoffPausedRef.current = false;
    setHandoffCountdownPaused(false);
    setHandoffSecondsLeft(HANDOFF_AUTO_DEPLOY_SECONDS);
    setHandoffState(next);
  }, []);
  const [hubInitialTab, setHubInitialTab] = useState<HubTabId>('campaign');
  const [fakePlaqueReply, setFakePlaqueReply] = useState<string | null>(null);
  const [debugToast, setDebugToast] = useState<string | null>(null);

  const [debugEnabled, setDebugEnabled] = useState(defaultDebugOn);
  const [showFps, setShowFps] = useState(defaultDebugOn);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const metricsNeeded = useRef(false);
  metricsNeeded.current = debugEnabled || showFps || drawerOpen;
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const syncMuted = useCallback((next: boolean) => {
    mutedRef.current = next;
    setMuted(next);
  }, []);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [metrics, setMetrics] = useState<V2RenderMetrics>(INITIAL_METRICS);
  const [hud, setHud] = useState<M1Snapshot | null>(null);
  const [rewardChip, setRewardChip] = useState<RewardChip | null>(null);
  const prevBossTacticKeyRef = useRef<string>('none');
  const [troopPulse, setTroopPulse] = useState<'none' | 'gain' | 'loss' | 'heavy' | 'shield' | 'mech' | 'estop'>('none');
  const [damageChip, setDamageChip] = useState<{
    id: number;
    kind: CombatDamageFeedback['kind'];
    deltaText: string;
    sourceText: string;
    remaining: number;
  } | null>(null);
  const [radioHistory, setRadioHistory] = useState<Pick<ActiveSubtitle, 'id' | 'speaker' | 'speakerName' | 'text'>[]>([]);
  const [subtitle, setSubtitle] = useState<ActiveSubtitle | null>(null);
  const [squadBubble, setSquadBubble] = useState<SquadSpeechBubble | null>(null);
  const [callouts, setCallouts] = useState<ActiveCalloutItem[]>([]);
  const [pauseSeconds, setPauseSeconds] = useState(0);
  // 首屏导航状态：默认停留在沉浸式「首页」，首次进入自动播放 4 幕漫改背景故事介绍
  const [readyScreen, setReadyScreen] = useState<'home' | 'hub'>('home');
  const [storyIntroOpen, setStoryIntroOpen] = useState<boolean>(() => !save.campaignFlags.storyIntroSeen);
  const [storyIntroIsReplay, setStoryIntroIsReplay] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [archiveModalTab, setArchiveModalTab] = useState<'bestiary' | 'drills' | null>(null);
  const [installGuideMode, setInstallGuideMode] = useState<'first-visit' | 'fullscreen' | null>(null);
  const [completedDrills, setCompletedDrills] = useState<TrainingDrillId[]>(() => loadCompletedDrills());
  const [drillBannerDismissed, setDrillBannerDismissed] = useState<boolean>(false);
  const completedDrillRecordedRef = useRef<TrainingDrillId | null>(null);
  const fullscreenControl = useFullscreenControl();
  const [renderOpts, setRenderOpts] = useState<V2DebugOptions>({
    reflectorEnabled: true,
    bloomEnabled: true,
    shadowsEnabled: true,
    animPlaying: true,
    swipeSensitivity: '48',
  });

  const showDebugToast = useCallback((msg: string, durationMs = 2000) => {
    window.clearTimeout(logoTapRef.current.timer);
    setDebugToast(msg);
    logoTapRef.current.timer = window.setTimeout(() => {
      setDebugToast(null);
    }, durationMs);
  }, []);

  const changeDebugMode = useCallback((enabled: boolean) => {
    setDebugEnabled(enabled);
    if (!enabled) setDrawerOpen(false);
    void enqueueStorage(async () => {
      const result = await saveDebugPreference(saveRef.current, enabled);
      if (!result.persisted) setSaveWarning('调试偏好仅在当前页生效。');
    });
  }, [enqueueStorage]);

  /**
   * 品牌 Logo 隐藏连点 7 次 Debug 开关彩蛋：
   * - 默认不放进系统设置面板；第 4/5/6 下弹漫画倒数 Toast，第 7 下切换 Debug 模式并持久化。
   */
  const handleLogoTap = useCallback(() => {
    const now = Date.now();
    const state = logoTapRef.current;
    if (now - state.lastAt > DEBUG_TAP_WINDOW_MS) {
      state.count = 0;
    }
    state.lastAt = now;
    state.count += 1;

    const remaining = DEBUG_TAP_TARGET - state.count;
    const actionLabel = debugEnabled ? '关闭' : '开启';
    if (remaining > 0 && remaining <= 3) {
      showDebugToast(`再点击 ${remaining} 次${actionLabel}开发者 Debug 模式`, 1800);
      return;
    }
    if (remaining <= 0) {
      state.count = 0;
      const next = !debugEnabled;
      changeDebugMode(next);
      setShowFps(next);
      showDebugToast(
        next ? '✓ 已开启开发者 Debug 模式（FPS / 调试控制台已就绪）' : '已关闭开发者 Debug 模式',
        2600,
      );
    }
  }, [debugEnabled, showDebugToast, changeDebugMode]);

  const updateSaveAndPersist = useCallback(
    (action: CampaignAction) =>
      enqueueStorage(async () => {
        const res = await applyCampaignAction(saveRef.current, action);
        saveRef.current = res.next;
        setSave(res.next);
        setSaveWarning(res.warning);
        if (action.kind === 'purchase') {
          showDebugToast(res.warning ?? '✓ 404 离线车间改装已焊装生效', 1800);
          if (res.persisted) gameRef.current?.playInterfaceVoice('workshop_upgrade_eng');
        }
      }),
    [showDebugToast, enqueueStorage],
  );

  const applyRunState = useCallback(
    (
      res: Pick<
        Awaited<ReturnType<typeof resolveResumeOvercontrolRun>>,
        'latestSave' | 'nextRun' | 'confirmedRun' | 'checkpointPersistenceState' | 'warning'
      >,
      updateCheckpoint = true,
    ) => {
      saveRef.current = res.latestSave;
      setSave(res.latestSave);
      setSaveWarning(res.warning);
      // 战役结算重试期间，大厅可能已从另一页同步过连闯进度。
      if (!updateCheckpoint) return;
      activeRunRef.current = res.nextRun;
      persistedRunRef.current = res.confirmedRun;
      setActiveRun(res.nextRun);
      setRunPersistenceState(res.checkpointPersistenceState);
      if (!res.nextRun && !debugRunPreviewRef.current) setRunIntermissionOpen(false);
    },
    [],
  );

  // 仅清理上一局的结算回执与重试状态，用于同配置重开时保留原部署模式。
  const clearSettlementState = useCallback(() => {
    receiptRef.current?.clear();
    receiptRef.current = null;
    retrySettlement.current = null;
    lastCampaignSettlement.current = null;
    setStaleResult(false);
  }, []);

  const clearBattleSession = useCallback(() => {
    deployedRunRef.current = null;
    deployedModeRef.current = null;
    clearSettlementState();
  }, [clearSettlementState]);

  const deployRunNode = useCallback(
    (run: OvercontrolRunState, confirmed: OvercontrolRunState | null, ev?: Event) => {
      const game = gameRef.current;
      if (!game) return;
      const context = createDeployedRunContext(run, confirmed, buildRunConfig(run));
      clearBattleSession();
      deployedRunRef.current = context;
      deployedModeRef.current = context.deployedMode;
      setVictoryInfo(null);
      setRunIntermissionOpen(false);
      // 场景加载复用部署上下文已冻结的同一份配置快照，防止二次读取导致模式偏移。
      game.loadStage(context.deployedConfig, true, ev, { preserveCriticalVoice: true, asyncDeploy: true });
    },
    [clearBattleSession],
  );

  const handleSelectStage = useCallback(
    (stageId: StageId) => {
      if (!saveRef.current.unlockedStages.includes(stageId)) return;
      void updateSaveAndPersist({ kind: 'preferences', patch: { selectedStageId: stageId } });
      gameRef.current?.applyStageLighting(stageId);
    },
    [updateSaveAndPersist],
  );

  const handlePurchaseWorkshop = useCallback(
    (upgradeId: WorkshopUpgradeId) => {
      void updateSaveAndPersist({ kind: 'purchase', upgradeId });
    }, [updateSaveAndPersist],
  );

  const handleToggleWorkshop = useCallback(
    (upgradeId: WorkshopUpgradeId) => {
      void updateSaveAndPersist({ kind: 'toggle', upgradeId });
    },
    [updateSaveAndPersist],
  );

  const handleClearActCarryOver = useCallback(
    (actId: ActId) => {
      void updateSaveAndPersist({ kind: 'carry', actId, supply: null });
    },
    [updateSaveAndPersist],
  );

  const handleReconcileCampaignWorkshop = useCallback(() => {
    void updateSaveAndPersist({ kind: 'reconcile_campaign_workshop' }).then(() => {
      showDebugToast('✓ 已按最新 404 车间改装重新整编战役出击补给', 1900);
    });
  }, [updateSaveAndPersist, showDebugToast]);

  const handleResetCampaignProgression = useCallback(() => {
    void updateSaveAndPersist({ kind: 'reset_campaign_progression' }).then(() => {
      gameRef.current?.applyStageLighting('1-1');
      showDebugToast('已重置当前战役轮次，可从 1-1 重新开启九关推进', 2000);
    });
  }, [updateSaveAndPersist, showDebugToast]);

  const endHomeDrive = useCallback(() => gameRef.current?.endHomeDrive(), []);
  const backToHomeScreen = useCallback(() => {
    runNavEpochRef.current += 1;
    setReadyScreen('home');
  }, []);
  const captureModalReturnFocus = useCallback(() => {
    if (topOverlayModalOpenRef.current || typeof document === 'undefined') return;
    const active = document.activeElement as unknown;
    const isFocusable =
      typeof active === 'object' &&
      active !== null &&
      typeof (active as { focus?: unknown }).focus === 'function' &&
      (typeof HTMLElement === 'undefined' || active instanceof HTMLElement);
    if (isFocusable && active !== document.body) {
      modalReturnFocusRef.current = active as HTMLElement;
    }
  }, []);
  const openSettings = useCallback(() => {
    captureModalReturnFocus();
    topOverlayModalOpenRef.current = true;
    runNavEpochRef.current += 1;
    setSettingsOpen(true);
  }, [captureModalReturnFocus]);
  const handleMasterSwitchPull = useCallback((progress: number, commit: boolean, ev?: Event) => {
    gameRef.current?.setMasterSwitchPull(progress, commit, ev);
  }, []);
  const handleMasterSwitchStep = useCallback((delta: number, ev?: Event) => {
    gameRef.current?.stepMasterSwitchPull(delta, ev);
  }, []);
  const handleMasterSwitchRelease = useCallback((ev?: Event) => {
    gameRef.current?.releaseMasterSwitchPull(ev);
  }, []);
  const handleDailyIntro = useCallback(() => gameRef.current?.playInterfaceVoice('daily_breach_intro'), []);
  const measureHomeStage = useCallback((bottom: number) => gameRef.current?.setHomeStageBottom(bottom), []);

  const handleSelectSquad = useCallback(
    (squadId: PlayableSquadId) => {
      if (!saveRef.current.unlockedSquads.includes(squadId)) return;
      void updateSaveAndPersist({ kind: 'preferences', patch: { selectedSquadId: squadId } });
    },
    [updateSaveAndPersist],
  );

  const handleSelectAscension = useCallback(
    (level: 0 | 1 | 2 | 3 | 4 | 5) => {
      if (level > saveRef.current.campaignFlags.highestAscensionUnlocked) return;
      void updateSaveAndPersist({ kind: 'preferences', patch: { selectedAscensionLevel: level } });
    },
    [updateSaveAndPersist],
  );

  const handleSelectIntensity = useCallback(
    (intensity: CombatIntensity) => {
      void updateSaveAndPersist({ kind: 'preferences', patch: { selectedCombatIntensity: intensity } });
    },
    [updateSaveAndPersist],
  );

  useLayoutEffect(() => {
    ensureSafariChromeAnchors(chromeHostRef.current);
  }, []);

  useEffect(() => {
    const disposeViewportSync = installVisibleViewportInsetSync({
      getAppElement: () => viewportRef.current,
      // 避开首帧后 350ms 预热调度中枢的定时器刻度
      settleDelaysMs: [120, 360, 800],
    });
    const disposeAntiZoom = installAntiZoomGuard();
    const onFullscreenChange = () => syncStandaloneClass();
    const hasDocEvents = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    if (hasDocEvents) {
      document.addEventListener('fullscreenchange', onFullscreenChange);
      document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    }
    return () => {
      disposeViewportSync();
      disposeAntiZoom();
      if (hasDocEvents && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      }
    };
  }, []);

  useEffect(() => {
    if (!mountRef.current) return;
    let pulseTimer = 0;
    let hubPreloadTimer = 0;
    const dismissBootSplash = () => {
      const splash = document.getElementById('oc-boot-splash');
      if (!splash || splash.classList.contains('is-done')) return;
      splash.classList.add('is-done');
      window.setTimeout(() => splash.remove(), 260);
    };
    const splashFallbackTimer = window.setTimeout(dismissBootSplash, 650);

    // 回调触发时立即捕获本次部署的身份与模式，禁止按快照宣称的 runMode 绕过部署上下文。
    const settlementIdentity = (snap: M1Snapshot) => {
      const io = { receipts: (receiptRef.current ??= new Map()) };
      const deployedContext = deployedRunRef.current;
      const deployedMode = deployedContext?.deployedMode ?? deployedModeRef.current;
      if (deployedContext) {
        return {
          activeRun: deployedContext.deployedRun,
          expectedStoredRun: deployedContext.expectedCheckpoint,
          deployedContext,
          deployedMode,
          io,
        };
      }
      if (snap.runMode === 'overcontrol_run') {
        return { activeRun: null, expectedStoredRun: null, deployedContext: null, deployedMode, io };
      }
      return {
        activeRun: activeRunRef.current,
        expectedStoredRun: persistedRunRef.current,
        deployedContext: null,
        deployedMode,
        io,
      };
    };
    const game = new PlayableFirstScene(mountRef.current, {
      initialSquadId: saveRef.current.selectedSquadId,
      initialStageId: saveRef.current.selectedStageId,
      onFirstRender: () => {
        dismissBootSplash();
        hubPreloadTimer = window.setTimeout(preloadDispatchHub, 350);
      },
      onAudioUnlocked: (u) => setAudioUnlocked(u),
      metricsNeeded: () => metricsNeeded.current,
      onMetrics: (nextMetrics) => {
        if (!metricsNeeded.current) return;
        setMetrics(nextMetrics);
      },
      onRunStart: () => setRadioHistory([]),
      onSubtitle: (sub) => {
        setSubtitle(sub);
        if (sub && !sub.id.startsWith('lobby_')) {
          const { id, speaker, speakerName, text } = sub;
          setRadioHistory(lines => [...lines.slice(-5), { id, speaker, speakerName, text }]);
        }
      },
      onSquadBubble: (bubble) => setSquadBubble(bubble),
      onRunVictory: (rawSnap) => {
        if (rawSnap.trainingDrill) return;
        const snap = lockSettlementSnapshot(rawSnap);
        const isTainted = Boolean(snap.debugTainted || game.isCurrentRunDebugTainted());
        const profile = game.getBehaviorProfile();
        const request = {
          save: saveRef.current,
          ...settlementIdentity(snap),
          debugRunPreview: debugRunPreviewRef.current,
          activeDaily: activeDailyRef.current,
          snap,
          isTainted,
          profile,
          fallbackRunId: game.getCurrentRunId(),
        };
        const submit = (): Promise<void> => {
          setSettling(true);
          retrySettlement.current = null;
          setVictorySettlementState('pending');
          return enqueueStorage(async () => {
            if (gameRef.current !== game) return;
            try {
              const res = await settleRunVictorySession({ ...request, save: saveRef.current });
              if (gameRef.current !== game || receiptRef.current !== request.io.receipts) return;
              const state = res.victoryInfo?.persistenceState;
              setVictorySettlementState(state === 'persisted' ? 'persisted' : 'failed');
              if (!res.staleConflict && (state === 'session_only' || res.lockStatus)) retrySettlement.current = submit;
              setStaleResult(Boolean(res.staleConflict));
              applyRunState({ ...res, latestSave: res.nextSave }, snap.runMode === 'overcontrol_run' && !isTainted);
              debugRunPreviewRef.current = res.nextDebugRunPreview;
              setDebugRunPreview(res.nextDebugRunPreview);
              setRunIntermissionOpen(res.openIntermission);
              if (res.finishedRunKind) {
                lastFinishedRunKindRef.current = res.finishedRunKind;
                setLastFinishedRunKind(res.finishedRunKind);
              }
              if (res.staleConflict) {
                setCarryOverChoices([]);
                setSelectedCarryOverKind(null);
              }
              if (res.victoryInfo) {
                const nextCarryOpts =
                  !res.staleConflict && snap.runMode === 'campaign' && !isTainted && !snap.campaignInherited
                    ? buildIntraActCarryOverOptions(snap)
                    : [];
                setCarryOverChoices(nextCarryOpts);
                setSelectedCarryOverKind(nextCarryOpts[0]?.kind ?? null);
                setVictoryInfo(res.victoryInfo);
              }
            } catch (error) {
              retrySettlement.current = submit;
              setVictorySettlementState('failed');
              throw error;
            } finally {
              if (gameRef.current === game) setSettling(false);
            }
          });
        };
        lastCampaignSettlement.current = snap.runMode === 'campaign' || snap.runMode === 'advanced_patch' ? submit : null;
        void submit();
      },
      onRunDefeat: (rawSnap) => {
        if (rawSnap.trainingDrill) return;
        const snap = lockSettlementSnapshot(rawSnap);
        const isTainted = Boolean(snap.debugTainted || game.isCurrentRunDebugTainted());
        setCarryOverChoices([]);
        setSelectedCarryOverKind(null);
        const request = {
          save: saveRef.current,
          ...settlementIdentity(snap),
          debugRunPreview: debugRunPreviewRef.current,
          snap,
          isTainted,
          fallbackRunId: game.getCurrentRunId(),
        };
        const submit = (): Promise<void> => {
          setSettling(true);
          retrySettlement.current = null;
          return enqueueStorage(async () => {
            if (gameRef.current !== game) return;
            try {
              const res = await settleRunDefeatSession({ ...request, save: saveRef.current });
              if (gameRef.current !== game || receiptRef.current !== request.io.receipts) return;
              if (!res.staleConflict && (res.rewardPersistenceState === 'session_only' || res.lockStatus))
                retrySettlement.current = submit;
              setStaleResult(Boolean(res.staleConflict));
              applyRunState({ ...res, latestSave: res.nextSave }, snap.runMode === 'overcontrol_run' && !isTainted);
              debugRunPreviewRef.current = res.nextDebugRunPreview;
              setDebugRunPreview(res.nextDebugRunPreview);
              if (res.closeIntermission) setRunIntermissionOpen(false);
              if (res.finishedRunKind) {
                lastFinishedRunKindRef.current = res.finishedRunKind;
                setLastFinishedRunKind(res.finishedRunKind);
              }
              setDefeatScrapEarned(res.earnedScrap);
              setDefeatPersistenceState(res.rewardPersistenceState);
              setDefeatCleanupState(res.checkpointCleanupState);
              setDefeatCleanupWarning(res.cleanupWarning);
            } catch (error) {
              retrySettlement.current = submit;
              throw error;
            } finally {
              if (gameRef.current === game) setSettling(false);
            }
          });
        };
        void submit();
      },
      onRequestQuickDeploy: (ev, source) => {
        if (quickDeployBlockedRef.current) return;
        // 待机态画布点击交由首页/中枢显式按钮或互动彩蛋处理，仅空格键经统一战役授权入口发车（R2-P0-02）
        if (source !== 'keyboard') return;
        deployCampaignRef.current?.(
          saveRef.current.selectedStageId,
          saveRef.current.selectedSquadId,
          saveRef.current.selectedAscensionLevel,
          ev instanceof Event ? ev : undefined,
        );
      },
      onReward: setRewardChip,
      onHudUpdate: (snap) => {
        const fb = snap.latestDamageFeedback;
        if (!fb && lastDamageFeedbackRef.current) {
          lastDamageFeedbackRef.current = null;
          setDamageChip(null);
        }
        if (fb && fb !== lastDamageFeedbackRef.current) {
          lastDamageFeedbackRef.current = fb;
          const pulseKind =
            fb.kind === 'mech_downgrade'
              ? 'mech'
              : fb.kind === 'heavy_loss'
                ? 'heavy'
                : fb.kind === 'shield_block' || fb.kind === 'parry_block' || fb.kind === 'precision_dodge'
                  ? 'shield'
                  : fb.kind === 'estop_rescue'
                    ? 'estop'
                    : 'loss';
          const deltaText =
            fb.kind === 'mech_downgrade'
              ? `机甲离线 -${fb.actualLoss}`
              : fb.kind === 'shield_block'
                ? '护盾抵挡'
                : fb.kind === 'parry_block'
                  ? defenseLabels.parry
                  : fb.kind === 'precision_dodge'
                    ? defenseLabels.dash_shield
                    : fb.kind === 'estop_rescue'
                      ? '急停保命'
                      : `-${fb.actualLoss}`;
          setTroopPulse(pulseKind);
          setDamageChip({
            id: fb.id,
            kind: fb.kind,
            deltaText,
            sourceText: fb.kind === 'shield_block' && fb.aegisAfter !== undefined
              ? `${fb.aegisAfter ? `剩 ${fb.aegisAfter} 层` : '护盾碎裂'} · ${fb.shortSourceLabel}`
              : fb.shortSourceLabel,
            remaining: fb.troopsAfter,
          });
          prevTroopsRef.current = snap.troopCount;
          window.clearTimeout(pulseTimer);
          pulseTimer = window.setTimeout(
            () => setTroopPulse('none'),
            fb.kind === 'heavy_loss' || fb.kind === 'mech_downgrade' ? 420 : 280,
          );
        } else if (snap.troopCount !== prevTroopsRef.current) {
          const dir = snap.troopCount > prevTroopsRef.current ? 'gain' : 'loss';
          prevTroopsRef.current = snap.troopCount;
          setTroopPulse(dir);
          window.clearTimeout(pulseTimer);
          pulseTimer = window.setTimeout(() => setTroopPulse('none'), 240);
        }
        const nextBossTacticKey = getBossTacticStateKey(snap.boss);
        if (nextBossTacticKey !== prevBossTacticKeyRef.current) {
          prevBossTacticKeyRef.current = nextBossTacticKey;
          setCallouts((prev) =>
            prev.some((c) => c.category === 'boss_tactic') ? prev.filter((c) => c.category !== 'boss_tactic') : prev,
          );
        }
        setHud(snap);
      },
      onCallouts: (items) => {
        const now = performance.now();
        const rankOf = (cat: ActiveCalloutItem['category']): number =>
          cat === 'boss_major' ? 3 : cat === 'boss_tactic' ? 2 : 1;
        setCallouts((prev) => {
          const alive = prev.filter(
            (c) =>
              c.expiresAt > now &&
              (c.category !== 'boss_tactic' || c.tacticKey === prevBossTacticKeyRef.current),
          );
          const bossMode = items.some((it) => it.inBossFight);
          if (bossMode) {
            const incoming = items[0]!;
            if (incoming.category === 'boss_tactic' && incoming.tacticKey !== prevBossTacticKeyRef.current) {
              return alive.slice(-1);
            }
            const existing = alive.find((c) => c.inBossFight);
            if (existing && rankOf(existing.category) > rankOf(incoming.category)) {
              return [existing];
            }
            return [{ ...incoming, expiresAt: now + 660 }];
          }
          const merged: ActiveCalloutItem[] = [...alive];
          for (const it of items) {
            for (let i = merged.length - 1; i >= 0; i--) {
              if (merged[i]!.id === it.id || merged[i]!.text === it.text) merged.splice(i, 1);
            }
            merged.push({ ...it, expiresAt: now + 760 });
          }
          const capped = merged.slice(-2);
          if (capped.length === 2 && Math.abs(capped[0]!.yPct - capped[1]!.yPct) < 5.5) {
            capped[0] = { ...capped[0]!, yPct: Math.max(19, capped[1]!.yPct - 5.8) };
          }
          return capped;
        });
      },
    });
    gameRef.current = game;
    game.applySettings(saveRef.current.settings);
    syncMuted(
      saveRef.current.settings.bgmVolume <= 0 &&
        saveRef.current.settings.sfxVolume <= 0 &&
        saveRef.current.settings.voiceVolume <= 0,
    );

    const cleanupTimer = window.setInterval(() => {
      const now = performance.now();
      setCallouts((prev) => (prev.some((c) => c.expiresAt <= now) ? prev.filter((c) => c.expiresAt > now) : prev));
    }, 250);

    // 首屏同步和跨页事件仅读取已确认进度，主动继续时才尝试补写本页进度；同步演练进度与清档版本跨页变化（P2-07 / P2-R3-02 / P2-R4-01）。
    const handleStorageSync = (ev?: StorageEvent) => {
      if (
        ev &&
        (ev.key === TRAINING_PROGRESS_STORAGE_KEY ||
          ev.key === TRAINING_CLEAR_EPOCH_STORAGE_KEY ||
          ev.key === null)
      ) {
        setCompletedDrills(
          syncCompletedDrillsFromStorageEvent(
            ev.key === null ? null : ev.newValue,
            ev.key,
          ),
        );
        if (ev.key === TRAINING_PROGRESS_STORAGE_KEY || ev.key === TRAINING_CLEAR_EPOCH_STORAGE_KEY) return;
      }
      return enqueueStorage(async () => {
        if (ev?.key && ev.key !== STORAGE_KEY_V2 && ev.key !== RUN_STORAGE_KEY_V2) return;
        const synced = await resolveResumeOvercontrolRun(saveRef.current, activeRunRef.current, persistedRunRef.current, undefined, false);
        if (gameRef.current !== game) return;
        const prevSettings = saveRef.current.settings;
        const nextSettings = synced.latestSave.settings;
        const volumesChanged =
          prevSettings.bgmVolume !== nextSettings.bgmVolume ||
          prevSettings.sfxVolume !== nextSettings.sfxVolume ||
          prevSettings.voiceVolume !== nextSettings.voiceVolume;
        const preserveQuickMute = !volumesChanged && mutedRef.current;
        const preserveVolumeOverride = !volumesChanged && !mutedRef.current;
        applyRunState(synced);
        game.applySettings(nextSettings, { preserveQuickMute, preserveVolumeOverride });
        syncMuted(
          preserveQuickMute ||
            (!preserveVolumeOverride &&
              nextSettings.bgmVolume <= 0 &&
              nextSettings.sfxVolume <= 0 &&
              nextSettings.voiceVolume <= 0),
        );
      });
    };
    void handleStorageSync();
    window.addEventListener('storage', handleStorageSync);

    return () => {
      window.removeEventListener('storage', handleStorageSync);
      window.clearTimeout(splashFallbackTimer);
      window.clearTimeout(hubPreloadTimer);
      window.clearTimeout(pulseTimer);
      window.clearTimeout(logoTapRef.current.timer);
      window.clearInterval(cleanupTimer);
      game.dispose();
      gameRef.current = null;
    };
  }, [applyRunState, enqueueStorage, syncMuted]);

  const status = hud?.status ?? 'ready';
  const activeDrill = hud?.trainingDrill ?? null;
  const drillCompletionReady = Boolean(
    activeDrill?.completed && status !== 'choosing' && !hud?.pendingCrateChoice,
  );
  const modalBlockingBattle = Boolean(
    settingsOpen || storyIntroOpen || archiveModalTab || installGuideMode || runIntermissionOpen,
  );
  const battleOverlayModalOpen = Boolean(settingsOpen || archiveModalTab || installGuideMode);
  // 3-3 结案证明和解放演出仍在 playing 内运行，保留实时瞄准与演出。Debug 懒加载遮罩与图鉴/安装引导弹窗同步暂停底层 3D（P2-05）。
  const shouldPause3d = (status === 'ready' && readyScreen === 'hub') ||
    modalBlockingBattle ||
    Boolean(drillCompletionReady && !drillBannerDismissed) ||
    Boolean(handoffState || handoffError) ||
    debugLazyBlocked || status === 'paused' || status === 'choosing' || status === 'victory' || status === 'defeat';
  useEffect(() => {
    gameRef.current?.setRenderingPaused(shouldPause3d);
  }, [shouldPause3d]);

  const handleOpenInstallGuide = useCallback(
    (mode: 'first-visit' | 'fullscreen') => {
      captureModalReturnFocus();
      // 失效尚未完成的异步连闯继续导航，防止安装引导弹窗背后意外拉起战斗（P2-R3-01）
      topOverlayModalOpenRef.current = true;
      runNavEpochRef.current += 1;
      setSettingsOpen(false);
      setArchiveModalTab(null);
      setInstallGuideMode(mode);
    },
    [captureModalReturnFocus],
  );

  // 移动端普通浏览器在首页空闲时按 0/3/7 天节奏弹出「添加到主屏幕」引导；后台自动取消计时防误记已读。
  const homeIdleForInstallHint =
    status === 'ready' &&
    readyScreen === 'home' &&
    !storyIntroOpen &&
    !settingsOpen &&
    !archiveModalTab &&
    !installGuideMode &&
    !runIntermissionOpen &&
    !drawerOpen;
  useEffect(() => {
    if (!homeIdleForInstallHint) return;
    return scheduleMobileInstallHint(() => {
      handleOpenInstallGuide('first-visit');
    });
  }, [homeIdleForInstallHint, handleOpenInstallGuide]);

  // 演练课程真正达成且无待处理军火箱/协议选择时才记录独立完成徽标，并走跨页独占锁落盘（P1-07 / P2-R5-03）
  useEffect(() => {
    if (!drillCompletionReady || !activeDrill) return;
    if (completedDrillRecordedRef.current === activeDrill.drillId) return;
    const drillId = activeDrill.drillId;
    const activeGame = gameRef.current;
    completedDrillRecordedRef.current = drillId;
    setCompletedDrills((prev) => (prev.includes(drillId) ? prev : [...prev, drillId]));
    void enqueueStorage(async () => {
      const result = await markDrillCompletedLocked(drillId);
      if (gameRef.current === activeGame) {
        setCompletedDrills(result.drills);
      }
    });
  }, [drillCompletionReady, activeDrill?.drillId, enqueueStorage]);

  // 返回大厅、切队和跨页同步后，预览均跟随首页的待命小队。
  useEffect(() => {
    if (status === 'ready') gameRef.current?.setStartingSquad(save.selectedSquadId);
  }, [status, save.selectedSquadId]);

  const relay = hud?.activeRelays[0];
  const stageDef = STAGE_MAP[hud?.stageId ?? save.selectedStageId] ?? STAGE_MAP['1-1'];
  const inBattleChrome = status !== 'ready' && !storyIntroOpen && !runIntermissionOpen;

  useLayoutEffect(() => {
    syncSceneChromeColor(resolveV2SceneChromeColor(stageDef.id, inBattleChrome), '--scene-edge');
    syncStandaloneClass();
  }, [stageDef.id, inBattleChrome, fullscreenControl]);
  const actDef = ACT_MAP[stageDef.actId];
  const bossTacticKey = getBossTacticStateKey(hud?.boss);

  useEffect(() => {
    setCallouts((prev) =>
      prev.some((c) => c.category === 'boss_tactic' && c.tacticKey !== bossTacticKey)
        ? prev.filter((c) => c.category !== 'boss_tactic' || c.tacticKey === bossTacticKey)
        : prev,
    );
  }, [bossTacticKey]);

  useEffect(() => {
    if (status !== 'paused') {
      setPauseSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setPauseSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  // 战损牌短暂显示，连续受击时按最近一次重新计时。
  useEffect(() => {
    if (!damageChip) return;
    const t = window.setTimeout(() => setDamageChip(null), 980);
    return () => window.clearTimeout(t);
  }, [damageChip]);

  // Meta 牌匾消失时自动清空礼貌吐槽
  useEffect(() => {
    if (!hud?.boss?.metaPlaque?.active) {
      setFakePlaqueReply(null);
    }
  }, [hud?.boss?.metaPlaque?.active]);

  const handleDeployCampaign = useCallback(
    (
      stageId: StageId,
      squadId: PlayableSquadId,
      ascension: 0 | 1 | 2 | 3 | 4 | 5,
      ev?: Event,
      preserveCriticalVoice = true,
      explicitCarryOver?: ActCarryOverSupply | null,
      options?: { nakedChallenge?: boolean },
    ) => {
      if (topOverlayModalOpenRef.current) return false;
      if (!gameRef.current || !saveRef.current.unlockedStages.includes(stageId) || !saveRef.current.unlockedSquads.includes(squadId)) {
        setSaveWarning('所选关卡或小队尚未解锁，无法出击。');
        return false;
      }
      const clampedAsc = (
        saveRef.current.campaignFlags.patchSystemUnlocked
          ? Math.min(ascension, saveRef.current.campaignFlags.highestAscensionUnlocked)
          : 0
      ) as 0 | 1 | 2 | 3 | 4 | 5;
      const randomSeed = Math.floor(Math.random() * 899999) + 100000;
      const targetStage = STAGE_MAP[stageId];
      const activeWs = getActiveWorkshopLevels(saveRef.current);

      let effectiveSeed = randomSeed;
      let campaignCarryConfig = undefined;

      if (clampedAsc === 0 && !options?.nakedChallenge) {
        const existingProg = saveRef.current.campaignProgress ?? null;
        if (existingProg?.nextStageId === stageId && existingProg.squadId === squadId) {
          effectiveSeed = existingProg.stageSeed;
          campaignCarryConfig = toCampaignCarryOverConfig(existingProg, stageId);
        } else if (!existingProg && stageId === '1-1') {
          const freshCampaignId = createUniqueRunId('camp');
          const freshProg = createFreshCampaignProgression({
            campaignId: freshCampaignId,
            squadId,
            stageId: '1-1',
            stageSeed: randomSeed,
            workshopLevels: activeWs,
          });
          campaignCarryConfig = toCampaignCarryOverConfig(freshProg, '1-1');
          void updateSaveAndPersist({
            kind: 'init_campaign_progression',
            squadId,
            stageSeed: randomSeed,
            campaignId: freshCampaignId,
          });
        }
      }

      const savedCarry =
        !campaignCarryConfig && targetStage.indexInAct > 1
          ? saveRef.current.actCarryOver?.[targetStage.actId] ?? null
          : null;
      const effectiveCarry = campaignCarryConfig
        ? null
        : explicitCarryOver !== undefined
          ? explicitCarryOver
          : savedCarry;
      const cfg = snapshotRunConfig({
        ...createDefaultRunConfig(stageId, squadId, effectiveSeed),
        mode: clampedAsc > 0 ? 'advanced_patch' : 'campaign',
        ascensionLevel: clampedAsc,
        combatIntensity: saveRef.current.selectedCombatIntensity ?? 'standard',
        ...(Object.keys(activeWs).length > 0 ? { workshopLevels: activeWs } : {}),
        ...(campaignCarryConfig ? { campaignProgression: campaignCarryConfig } : {}),
        ...(effectiveCarry && effectiveCarry.actId === targetStage.actId && targetStage.indexInAct > 1
          ? { actCarryOver: effectiveCarry }
          : {}),
      });
      gameRef.current?.loadStage(cfg, true, ev, { preserveCriticalVoice });
      runNavEpochRef.current += 1;
      activeDailyRef.current = null;
      debugRunPreviewRef.current = null;
      setDebugRunPreview(null);
      setVictoryInfo(null);
      setDefeatScrapEarned(0);
      setCarryOverChoices([]);
      setSelectedCarryOverKind(null);
      openHandoff(null);
      setRunIntermissionOpen(false);
      clearBattleSession();
      deployedModeRef.current = cfg.mode;
      return true;
    },
    [clearBattleSession, openHandoff, updateSaveAndPersist],
  );
  deployCampaignRef.current = handleDeployCampaign;
  const deployFromHub = useCallback<DispatchHubProps['onDeployCampaign']>(
    (stageId, squadId, ascension, ev, opts) => handleDeployCampaign(stageId, squadId, ascension, ev, true, undefined, opts),
    [handleDeployCampaign],
  );
  quickDeployBlockedRef.current = Boolean(
    storyIntroOpen ||
      settingsOpen ||
      archiveModalTab ||
      installGuideMode ||
      runIntermissionOpen ||
      handoffState ||
      handoffError ||
      drawerOpen,
  );
  const topOverlayModalOpen = Boolean(archiveModalTab || installGuideMode || settingsOpen);
  topOverlayModalOpenRef.current = topOverlayModalOpen;
  onHomeReadyRef.current =
    status === 'ready' && readyScreen === 'home' && !storyIntroOpen && !runIntermissionOpen;
  // 先解除演练 HUD 的 inert 再执行下方焦点归还 effect，确保从 HUD「选课」打开档案后按 Esc 可恢复原按钮焦点（P2-R4-04）
  useEffect(() => {
    const el = drillHudRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) el.inert = battleOverlayModalOpen;
  }, [battleOverlayModalOpen]);
  // 父组件 effect 晚于 HomeScreen 与演练 HUD 解除 inert 执行，确保高层模态关闭后键盘焦点可靠回到原触发按钮（P2-R3-06 / P2-R4-04）
  useEffect(() => {
    const wasOpen = prevTopOverlayOpenRef.current;
    prevTopOverlayOpenRef.current = topOverlayModalOpen;
    if (wasOpen && !topOverlayModalOpen) {
      const returnEl = modalReturnFocusRef.current;
      modalReturnFocusRef.current = null;
      if (returnEl && returnEl.isConnected) {
        try {
          returnEl.focus();
        } catch {
          // 忽略元素不可聚焦时的异常
        }
      }
    }
  }, [topOverlayModalOpen]);

  // 手动切入和倒计时使用同一份会话授权，部署失败也立即退出承接卡。
  const deployHandoff = useCallback((h: StageHandoffState, ev?: Event) => {
    openHandoff(null);
    try {
      if (!handleDeployCampaign(h.toStageId, h.squadId, h.ascension, ev, true, h.supply, { nakedChallenge: h.nakedChallenge })) {
        setHandoffError('下一关尚未解锁或场景未就绪，请重试结算或返回中枢。');
        return;
      }
      handleSelectStage(h.toStageId);
    } catch (error) {
      console.error('切入下一关失败', h.toStageId, error);
      setHandoffError('切入下一关失败，请重试结算或返回调度中枢。');
    }
  }, [handleDeployCampaign, handleSelectStage, openHandoff]);

  const handlePauseHandoffCountdown = useCallback((e: { stopPropagation?: () => void; target?: unknown }) => {
    e.stopPropagation?.();
    const target = e.target as { closest?: (selector: string) => unknown } | null | undefined;
    if (target?.closest?.('button')) return;
    if (!handoffPausedRef.current) {
      handoffPausedRef.current = true;
      setHandoffCountdownPaused(true);
    }
  }, []);

  useEffect(() => {
    if (!handoffState || handoffCountdownPaused) return;
    const activeToken = handoffTokenRef.current;
    const deadline = Date.now() + HANDOFF_AUTO_DEPLOY_MS;
    const timer = window.setTimeout(() => {
      if (handoffPausedRef.current || handoffTokenRef.current !== activeToken) return;
      deployHandoff(handoffState);
    }, HANDOFF_AUTO_DEPLOY_MS);
    const ticker = window.setInterval(() => {
      if (handoffPausedRef.current || handoffTokenRef.current !== activeToken) return;
      setHandoffSecondsLeft(Math.max(1, Math.ceil((deadline - Date.now()) / 1000)));
    }, 200);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(ticker);
    };
  }, [handoffState, handoffCountdownPaused, deployHandoff]);

  const handleDeployDaily = useCallback((ev?: Event, expectedDateUtc?: string) => {
    if (!saveRef.current.campaignFlags.endgameModesUnlocked) {
      setSaveWarning('通关 3-3 战役终局后才可解锁每日异常。');
      return;
    }
    const daily = createDailyBreachDefinition(expectedDateUtc);
    const frozenDailyCfg = snapshotRunConfig(daily.runConfig);
    runNavEpochRef.current += 1;
    clearBattleSession();
    deployedModeRef.current = frozenDailyCfg.mode;
    activeDailyRef.current = {
      challengeId: daily.challengeId,
      dateUtc: daily.dateUtc,
      seed: daily.seed,
      targetedPatchId: daily.targetedPatchId,
      rulesetVersion: frozenDailyCfg.rulesetVersion,
      contentVersion: frozenDailyCfg.contentVersion,
    };
    debugRunPreviewRef.current = null;
    setDebugRunPreview(null);
    setVictoryInfo(null);
    setDefeatScrapEarned(0);
    openHandoff(null);
    setRunIntermissionOpen(false);
    gameRef.current?.loadStage(frozenDailyCfg, true, ev, { preserveCriticalVoice: true });
  }, [clearBattleSession, openHandoff]);

  const handleStartOvercontrolRun = useCallback(
    (squadId: PlayableSquadId, ascension: 0 | 1 | 2 | 3 | 4 | 5, ev?: Event, trialActOnly?: 'act1') => {
      // 在途新开事务仍在同一导航代次内时复用同一 Promise，避免双击连续递增 runGeneration（P1-R2-03）
      if (startRunInFlightRef.current && startRunInFlightRef.current.epoch === runNavEpochRef.current) {
        return startRunInFlightRef.current.promise;
      }
      const navEpoch = ++runNavEpochRef.current;
      const pending = enqueueStorage(async () => {
        if (navEpoch !== runNavEpochRef.current) return;
        activeDailyRef.current = null;
        debugRunPreviewRef.current = null;
        setDebugRunPreview(null);
        setVictoryInfo(null);
        setDefeatScrapEarned(0);
        openHandoff(null);
        const seed = Math.floor(Math.random() * 899999) + 100000;
        const started = await startAuthorizedOvercontrolRun(saveRef.current, {
          seed,
          squadId,
          ascension,
          trialActOnly,
          expectedPrevRun: persistedRunRef.current,
        });
        if (started.ok || started.conflict) applyRunState(started);
        // 异步落盘期间若玩家已返回中枢/首页、打开设置、放弃本局或切入预览，仅保留已同步存档状态，不强行弹出整备页或开战（P1-11 / P1-R2-03）
        if (navEpoch !== runNavEpochRef.current) return;
        if (!started.ok || !started.run) {
          if (started.warning) showDebugToast(started.warning, 2400);
          return;
        }
        if (started.run.phase === 'in_battle') deployRunNode(started.run, started.confirmedRun, ev);
        else {
          clearBattleSession();
          setRunIntermissionOpen(true);
        }
      }).finally(() => {
        if (startRunInFlightRef.current?.promise === pending) startRunInFlightRef.current = null;
      });
      startRunInFlightRef.current = { epoch: navEpoch, promise: pending };
      return pending;
    },
    [enqueueStorage, applyRunState, showDebugToast, clearBattleSession, deployRunNode, openHandoff, setRunIntermissionOpen],
  );

  const handleStartDebugOvercontrolRunPreview = useCallback(() => {
    runNavEpochRef.current += 1;
    clearBattleSession();
    activeDailyRef.current = null;
    setVictoryInfo(null);
    openHandoff(null);
    setStoryIntroOpen(false);
    setSettingsOpen(false);
    const fresh = createOvercontrolRun(404901, saveRef.current.selectedSquadId, 0);
    debugRunPreviewRef.current = fresh;
    setDebugRunPreview(fresh);
    setRunIntermissionOpen(true);
  }, [clearBattleSession, openHandoff, setRunIntermissionOpen]);

  const handleResumeOvercontrolRun = useCallback(
    (ev?: Event) => {
      if (topOverlayModalOpenRef.current) return Promise.resolve();
      if (resumeRunInFlightRef.current && resumeRunInFlightRef.current.epoch === runNavEpochRef.current) {
        return resumeRunInFlightRef.current.promise;
      }
      const navEpoch = ++runNavEpochRef.current;
      const pending = enqueueStorage(async () => {
        if (navEpoch !== runNavEpochRef.current || topOverlayModalOpenRef.current) return;
        const synced = await resolveResumeOvercontrolRun(
          saveRef.current,
          activeRunRef.current,
          persistedRunRef.current,
        );
        applyRunState(synced);
        if (navEpoch !== runNavEpochRef.current || topOverlayModalOpenRef.current) return;
        if (synced.warning) showDebugToast(synced.warning, 2400);
        const run = synced.run;
        if (!run) return;
        debugRunPreviewRef.current = null;
        setDebugRunPreview(null);
        setVictoryInfo(null);
        if (run.phase === 'in_battle') {
          deployRunNode(run, synced.confirmedRun, ev);
        } else {
          clearBattleSession();
          setRunIntermissionOpen(true);
        }
      }).finally(() => {
        if (resumeRunInFlightRef.current?.promise === pending) resumeRunInFlightRef.current = null;
      });
      resumeRunInFlightRef.current = { epoch: navEpoch, promise: pending };
      return pending;
    },
    [enqueueStorage, applyRunState, showDebugToast, deployRunNode, clearBattleSession, setRunIntermissionOpen],
  );

  const handleAbandonOvercontrolRun = useCallback(() => {
    // 放弃操作立刻作废任何在途续玩/新开/选路事务；若后续用户又切入预览或新战斗，旧放弃事务仅同步存档绝不清空新上下文（P1-R2-03 / P1-R3-03）
    const navEpoch = ++runNavEpochRef.current;
    return enqueueStorage(async () => {
      const res = await abandonAuthorizedOvercontrolRun(
        saveRef.current,
        activeRunRef.current,
        undefined,
        persistedRunRef.current,
      );
      applyRunState(res);
      if (navEpoch !== runNavEpochRef.current) return;
      if (res.abandoned) {
        clearBattleSession();
        setRunIntermissionOpen(false);
      }
      if (res.warning) showDebugToast(res.warning, 2400);
    });
  }, [enqueueStorage, applyRunState, showDebugToast, clearBattleSession, setRunIntermissionOpen]);

  const handleMitigatePatch = useCallback(
    () =>
      enqueueStorage(async () => {
        const target = debugRunPreviewRef.current ?? activeRunRef.current;
        const isDebug = Boolean(debugRunPreviewRef.current);
        if (!target) return;
        if (isDebug) {
          try {
            const next = mitigatePatch(target);
            debugRunPreviewRef.current = next;
            setDebugRunPreview(next);
          } catch {
            // ignore if already mitigated
          }
          return;
        }
        const res = await advanceOvercontrolIntermissionStep(
          saveRef.current,
          target,
          { kind: 'mitigate' },
          undefined,
          persistedRunRef.current,
        );
        applyRunState(res);
      }),
    [enqueueStorage, applyRunState],
  );

  const handlePickUltimateMod = useCallback(
    (modId: UltimateModId) =>
      enqueueStorage(async () => {
        const target = debugRunPreviewRef.current ?? activeRunRef.current;
        const isDebug = Boolean(debugRunPreviewRef.current);
        if (!target) return;
        if (isDebug) {
          try {
            const next = pickUltimateMod(target, modId);
            debugRunPreviewRef.current = next;
            setDebugRunPreview(next);
          } catch {
            // ignore
          }
          return;
        }
        const res = await advanceOvercontrolIntermissionStep(
          saveRef.current,
          target,
          { kind: 'pick_mod', modId },
          undefined,
          persistedRunRef.current,
        );
        applyRunState(res);
      }),
    [enqueueStorage, applyRunState],
  );

  const handleSelectRouteAndDeploy = useCallback(
    (stageId: StageId, ev?: Event) => {
      if (!runIntermissionOpenRef.current) return Promise.resolve();
      // 同一节点选路落盘期间双击直接复用在途事务，绝不撤销已开始写入的有效部署（P1-10）
      if (routeSubmittingRef.current && routeDeployPromiseRef.current) {
        return routeDeployPromiseRef.current;
      }
      const navEpoch = runNavEpochRef.current;
      routeSubmittingRef.current = true;
      setRouteSubmitting(true);
      const pending = enqueueStorage(async () => {
        try {
          if (navEpoch !== runNavEpochRef.current || !runIntermissionOpenRef.current) return;
          const target = debugRunPreviewRef.current ?? activeRunRef.current;
          const isDebug = Boolean(debugRunPreviewRef.current);
          if (!target) return;
          if (isDebug) {
            try {
              const next = selectRunRoute(target, stageId);
              clearBattleSession();
              debugRunPreviewRef.current = next;
              setDebugRunPreview(next);
              setRunIntermissionOpen(false);
              gameRef.current?.loadStage(buildRunConfig(next), true, ev, { debugTainted: true, asyncDeploy: true });
            } catch {
              // ignore
            }
            return;
          }
          const res = await advanceOvercontrolIntermissionStep(
            saveRef.current,
            target,
            { kind: 'select_route', stageId },
            undefined,
            persistedRunRef.current,
          );
          applyRunState(res);
          // 异步存储返回前若玩家已离场或切入 Debug 预览，保护已写入状态并跳过过期部署（M-08 / P1-11）
          if (
            navEpoch === runNavEpochRef.current &&
            runIntermissionOpenRef.current &&
            !debugRunPreviewRef.current &&
            res.ok &&
            res.nextRun
          ) {
            deployRunNode(res.nextRun, res.confirmedRun, ev);
          }
        } finally {
          routeSubmittingRef.current = false;
          routeDeployPromiseRef.current = null;
          setRouteSubmitting(false);
        }
      });
      routeDeployPromiseRef.current = pending;
      return pending;
    },
    [enqueueStorage, applyRunState, deployRunNode, clearBattleSession, setRunIntermissionOpen],
  );

  const handleReturnToHub = useCallback(() => {
    modalReturnFocusRef.current = null;
    runNavEpochRef.current += 1;
    clearBattleSession();
    openHandoff(null);
    setHandoffError(null);
    activeDailyRef.current = null;
    setRunIntermissionOpen(false);
    setVictoryInfo(null);
    setSettingsOpen(false);
    setArchiveModalTab(null);
    setInstallGuideMode(null);
    setDrillBannerDismissed(false);
    completedDrillRecordedRef.current = null;
    setReadyScreen('hub');
    gameRef.current?.returnToHub({ preserveCriticalVoice: true });
  }, [clearBattleSession, openHandoff, setRunIntermissionOpen]);

  const handleReturnToHome = useCallback(() => {
    modalReturnFocusRef.current = null;
    runNavEpochRef.current += 1;
    clearBattleSession();
    openHandoff(null);
    setHandoffError(null);
    activeDailyRef.current = null;
    setRunIntermissionOpen(false);
    setVictoryInfo(null);
    setSettingsOpen(false);
    setArchiveModalTab(null);
    setInstallGuideMode(null);
    setDrillBannerDismissed(false);
    completedDrillRecordedRef.current = null;
    setReadyScreen('home');
    gameRef.current?.returnToHub({ preserveCriticalVoice: true });
  }, [clearBattleSession, openHandoff, setRunIntermissionOpen]);

  const handleOpenArchive = useCallback(
    (initialTab: 'bestiary' | 'drills' = 'bestiary') => {
      captureModalReturnFocus();
      // 失效尚未完成的异步连闯继续导航，防止关闭档案后后台意外切页（P2-06）
      topOverlayModalOpenRef.current = true;
      runNavEpochRef.current += 1;
      setSettingsOpen(false);
      setInstallGuideMode(null);
      setArchiveModalTab(initialTab);
    },
    [captureModalReturnFocus],
  );

  const handleStartTrainingDrill = useCallback(
    (drillId: TrainingDrillId, ev?: Event, focusEntryId?: string) => {
      modalReturnFocusRef.current = null;
      runNavEpochRef.current += 1;
      clearBattleSession();
      openHandoff(null);
      setHandoffError(null);
      activeDailyRef.current = null;
      setRunIntermissionOpen(false);
      setVictoryInfo(null);
      setSettingsOpen(false);
      setArchiveModalTab(null);
      setInstallGuideMode(null);
      setDrillBannerDismissed(false);
      completedDrillRecordedRef.current = null;
      gameRef.current?.startTrainingDrill(drillId, ev, focusEntryId);
    },
    [clearBattleSession, openHandoff, setRunIntermissionOpen],
  );

  const handleFullscreenAction = useCallback(() => {
    if (fullscreenControl === 'enter' || fullscreenControl === 'exit') {
      const reqEpoch = ++fullscreenRequestEpochRef.current;
      const navEpoch = runNavEpochRef.current;
      void toggleFullscreen(fullscreenControl).catch(() => {
        // 仅当本次全屏请求仍有效、仍在首页就绪态、未发生切页导航且当前没有其他高层模态时，才降级展示安装引导（P2-R4-03）
        if (
          reqEpoch !== fullscreenRequestEpochRef.current ||
          navEpoch !== runNavEpochRef.current ||
          topOverlayModalOpenRef.current ||
          !onHomeReadyRef.current
        ) {
          return;
        }
        handleOpenInstallGuide('fullscreen');
      });
      return;
    }
    if (fullscreenControl === 'guide') {
      handleOpenInstallGuide('fullscreen');
    }
  }, [fullscreenControl, handleOpenInstallGuide]);

  const fullscreenButtonLabel =
    fullscreenControl === 'exit'
      ? '退出全屏'
      : fullscreenControl === 'enter' || fullscreenControl === 'guide'
        ? '全屏'
        : null;

  const handleFinishStoryIntro = useCallback(() => {
    setStoryIntroOpen(false);
    setStoryIntroIsReplay(false);
    if (!saveRef.current.campaignFlags.storyIntroSeen) {
      void updateSaveAndPersist({ kind: 'preferences', patch: { storyIntroSeen: true } });
    }
  }, [updateSaveAndPersist]);

  const handleReplayStoryIntro = useCallback(() => {
    setSettingsOpen(false);
    setStoryIntroIsReplay(true);
    setStoryIntroOpen(true);
  }, []);

  const handleUpdateSettings = useCallback(
    (patch: Partial<PlayerSettings>) => {
      const nextSettings: PlayerSettings = { ...saveRef.current.settings, ...patch };
      void updateSaveAndPersist({ kind: 'preferences', patch: { settings: patch } });
      const touchesAudioVolume =
        patch.bgmVolume !== undefined || patch.sfxVolume !== undefined || patch.voiceVolume !== undefined;
      const preserveQuickMute = !touchesAudioVolume && mutedRef.current;
      const preserveVolumeOverride = !touchesAudioVolume && !mutedRef.current;
      gameRef.current?.applySettings(nextSettings, { preserveQuickMute, preserveVolumeOverride });
      syncMuted(
        preserveQuickMute ||
          (!preserveVolumeOverride &&
            nextSettings.bgmVolume <= 0 &&
            nextSettings.sfxVolume <= 0 &&
            nextSettings.voiceVolume <= 0),
      );
    },
    [syncMuted, updateSaveAndPersist],
  );

  const handleClearAllSaves = useCallback(() => {
    runNavEpochRef.current += 1;
    void enqueueStorage(async () => {
      const res = await clearAllSaveData(saveRef.current);
      if (!res.cleared || !res.persisted) {
        const warning = res.warning ?? '清档未确认，请重试。';
        setSaveWarning(warning);
        showDebugToast(warning, 3200);
        return;
      }
      clearBattleSession();
      saveRef.current = res.next;
      setSave(res.next);
      setSaveWarning(res.warning);
      activeRunRef.current = null;
      persistedRunRef.current = null;
      setActiveRun(null);
      setRunPersistenceState('none');
      debugRunPreviewRef.current = null;
      setDebugRunPreview(null);
      activeDailyRef.current = null;
      setRunIntermissionOpen(false);
      setVictoryInfo(null);
      setDefeatScrapEarned(0);
      setCarryOverChoices([]);
      setSelectedCarryOverKind(null);
      openHandoff(null);
      setHandoffError(null);
      const drillClear = await clearCompletedDrillsLocked();
      if (drillClear.ok) {
        setCompletedDrills([]);
      } else {
        setCompletedDrills(loadCompletedDrills());
      }
      modalReturnFocusRef.current = null;
      setArchiveModalTab(null);
      setInstallGuideMode(null);
      setDrillBannerDismissed(false);
      completedDrillRecordedRef.current = null;
      setSettingsOpen(false);
      setReadyScreen('home');
      gameRef.current?.applySettings(res.next.settings);
      syncMuted(
        res.next.settings.bgmVolume <= 0 &&
          res.next.settings.sfxVolume <= 0 &&
          res.next.settings.voiceVolume <= 0,
      );
      gameRef.current?.setStartingSquad('engineers');
      gameRef.current?.applyStageLighting('1-1');
      gameRef.current?.returnToHub({ preserveCriticalVoice: false });
      const combinedWarn = !drillClear.ok
        ? `${res.warning ? `${res.warning}；` : ''}${drillClear.warning ?? '演练进度清理失败，请重试。'}`
        : res.warning;
      if (!drillClear.ok) {
        setSaveWarning(combinedWarn);
        showDebugToast(combinedWarn ?? '主档已清除，但演练进度清理未确认，请在设置中重试', 3200);
      } else {
        showDebugToast(res.warning ?? '✓ 已清除全部本地档案，进度已重置为全新初始状态', 2400);
      }
    });
  }, [clearBattleSession, enqueueStorage, openHandoff, showDebugToast, syncMuted]);

  const handleStartFromStoryIntro = useCallback(
    (ev?: Event) => {
      handleFinishStoryIntro();
      handleDeployCampaign(
        saveRef.current.selectedStageId,
        saveRef.current.selectedSquadId,
        saveRef.current.selectedAscensionLevel,
        ev,
      );
    },
    [handleDeployCampaign, handleFinishStoryIntro],
  );

  // 战斗正式开跑时自动收起首次开场序章与设置弹窗（重温模式在暂停界面不受影响）
  useEffect(() => {
    if (status === 'playing') {
      setStoryIntroOpen(false);
      setStoryIntroIsReplay(false);
      setSettingsOpen(false);
    }
  }, [status]);

  const resetOverlaysForDebugJump = useCallback(() => {
    clearBattleSession();
    activeDailyRef.current = null;
    debugRunPreviewRef.current = null;
    setDebugRunPreview(null);
    setVictoryInfo(null);
    openHandoff(null);
    setRunIntermissionOpen(false);
    setStoryIntroOpen(false);
    setSettingsOpen(false);
    setArchiveModalTab(null);
    setReadyScreen('home');
  }, [clearBattleSession, openHandoff, setRunIntermissionOpen]);

  const handleDebugJumpStage = useCallback(
    (
      stageId: StageId,
      seed?: number,
      squadId?: PlayableSquadId,
      ascension?: 0 | 1 | 2 | 3 | 4 | 5,
    ) => {
      resetOverlaysForDebugJump();
      const sq: PlayableSquadId =
        squadId ?? (stageId.startsWith('2') ? 'electricians' : saveRef.current.selectedSquadId);
      const asc = ascension ?? 0;
      const cfg: RunConfig = {
        stageId,
        squadId: sq,
        seed: seed ?? 404101,
        mode: asc > 0 ? 'advanced_patch' : 'campaign',
        rulesetVersion: RULESET_VERSION,
        contentVersion: CONTENT_VERSION,
        ascensionLevel: asc,
      };
      // P0-01：将 debugTainted 注入 PlayableFirstScene 生命周期，重开亦绝不洗白
      gameRef.current?.loadStage(cfg, true, undefined, { debugTainted: true });
    },
    [resetOverlaysForDebugJump],
  );

  /** 一键跨关直达任意精英/Boss/检查站阶段：自动清弹窗、切至目标关并立刻跳入对应阶段。 */
  const handleDebugJumpStagePhase = useCallback(
    (
      stageId: StageId,
      presetId: DebugPhasePresetId,
      seed?: number,
      squadId?: PlayableSquadId,
      ascension?: 0 | 1 | 2 | 3 | 4 | 5,
    ) => {
      resetOverlaysForDebugJump();
      const sq: PlayableSquadId =
        squadId ?? (stageId.startsWith('2') ? 'electricians' : saveRef.current.selectedSquadId);
      const asc = ascension ?? 0;
      const targetSeed = seed ?? hud?.runSeed ?? 404101;
      const cfg: RunConfig = {
        stageId,
        squadId: sq,
        seed: targetSeed,
        mode: asc > 0 ? 'advanced_patch' : 'campaign',
        rulesetVersion: RULESET_VERSION,
        contentVersion: CONTENT_VERSION,
        ascensionLevel: asc,
      };
      gameRef.current?.loadStage(cfg, true, undefined, { debugTainted: true });
      gameRef.current?.jumpToDebugPhase(presetId, targetSeed);
    },
    [hud?.runSeed, resetOverlaysForDebugJump],
  );

  const handleDebugJumpPhase = useCallback(
    (presetId: DebugPhasePresetId) => {
      const targetStage = hud?.stageId ?? saveRef.current.selectedStageId;
      if (!hud || hud.status === 'ready' || hud.status === 'victory' || hud.status === 'defeat') {
        handleDebugJumpStagePhase(targetStage, presetId);
        return;
      }
      resetOverlaysForDebugJump();
      gameRef.current?.jumpToDebugPhase(presetId);
    },
    [handleDebugJumpStagePhase, hud, resetOverlaysForDebugJump],
  );

  const handleDebugJumpBeat = useCallback(
    (beatIndex: number) => {
      const targetStage = hud?.stageId ?? saveRef.current.selectedStageId;
      if (!hud || hud.status === 'ready' || hud.status === 'victory' || hud.status === 'defeat') {
        handleDebugJumpStage(targetStage);
      } else {
        resetOverlaysForDebugJump();
      }
      gameRef.current?.jumpToDebugBeat(beatIndex);
    },
    [handleDebugJumpStage, hud, resetOverlaysForDebugJump],
  );

  const handleDebugJumpDailyPreview = useCallback(() => {
    clearBattleSession();
    activeDailyRef.current = null;
    debugRunPreviewRef.current = null;
    setDebugRunPreview(null);
    setVictoryInfo(null);
    openHandoff(null);
    setRunIntermissionOpen(false);
    setStoryIntroOpen(false);
    setSettingsOpen(false);
    const daily = createDailyBreachDefinition();
    const cfg = snapshotRunConfig({ ...daily.runConfig, debugTainted: true });
    gameRef.current?.loadStage(cfg, true, undefined, { debugTainted: true });
  }, [clearBattleSession, openHandoff]);

  const handleDebugRestart = useCallback(
    (sameSeed: boolean, ev?: Event) => {
      clearBattleSession();
      activeDailyRef.current = null;
      debugRunPreviewRef.current = null;
      setDebugRunPreview(null);
      setVictoryInfo(null);
      openHandoff(null);
      setRunIntermissionOpen(false);
      setStoryIntroOpen(false);
      setSettingsOpen(false);
      gameRef.current?.debugRestartRun(sameSeed, ev);
    },
    [clearBattleSession, openHandoff],
  );

  const handleDebugCopyRepro = useCallback(async (): Promise<{ copied: boolean; json: string } | null> => {
    const json = gameRef.current?.getDebugReproJson();
    if (!json) return null;
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(json);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      const el = document.createElement('textarea');
      el.value = json;
      el.setAttribute('readonly', 'true');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      document.body.appendChild(el);
      try {
        el.focus();
        el.select();
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(el);
      }
    }
    if (copied) {
      showDebugToast('已复制复现参数 JSON', 1600);
    } else {
      console.info('[OVERCONTROL DEBUG REPRO]\n' + json);
      showDebugToast('剪贴板受限：已展开复现参数并输出控制台', 2400);
    }
    return { copied, json };
  }, [showDebugToast]);

  const handleRenderOptsChange = useCallback((patch: Partial<V2DebugOptions>) => {
    setRenderOpts((prev) => {
      const next = { ...prev, ...patch };
      gameRef.current?.setDebugOptions(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = !mutedRef.current;
    syncMuted(next);
    if (!next) {
      const cur = saveRef.current.settings;
      if (cur.bgmVolume <= 0 && cur.sfxVolume <= 0 && cur.voiceVolume <= 0) {
        void updateSaveAndPersist({
          kind: 'preferences',
          patch: { settings: { bgmVolume: 0.75, sfxVolume: 0.75, voiceVolume: 0.75 } },
        });
      }
    }
    gameRef.current?.setMuted(next);
  }, [syncMuted, updateSaveAndPersist]);

  const troops = hud?.troopCount ?? 8;
  const progress = hud?.progress ?? 0;
  const activeSegments = Math.min(TOTAL_SEGMENTS, Math.max(1, Math.round(progress * TOTAL_SEGMENTS)));
  const mechPips = Math.min(5, Math.floor((troops / MECH_THRESHOLD) * 5));
  const crate = hud?.pendingCrateChoice;
  const isOverclock = (hud?.overclockTimer ?? 0) > 0;
  const isPaused = status === 'paused' || !renderOpts.animPlaying;
  const boss = hud?.boss;
  const plaque = boss?.active && boss.metaPlaque?.active && !boss.metaPlaque.shattered ? boss.metaPlaque : null;
  const bossCinePhase =
    boss?.active &&
    (boss.phase === 'entering' ||
      boss.phase === 'to_phase2' ||
      boss.phase === 'to_phase3' ||
      boss.phase === 'to_phase4' ||
      boss.phase === 'liberating')
      ? boss.phase
      : null;

  const bossCombatActive = Boolean(boss?.active && typeof boss.phase === 'number');
  const quietRadio = damageChip?.kind === 'heavy_loss' || damageChip?.kind === 'mech_downgrade' ||
    boss?.masterSwitch?.active ||
    (bossCombatActive && (
      boss?.railTelegraphLane != null || (boss?.railBeamFlash ?? 0) > 0 ||
      boss?.ringAttack?.phase === 'charging' || (boss?.ringAttack?.burstFlash ?? 0) > 0 ||
      boss?.omniOmega?.judgment?.phase === 'charging' || (boss?.omniOmega?.judgment?.burstFlash ?? 0) > 0 ||
      (boss?.eliteState?.telegraphProgress ?? 0) > 0
    ));
  const dmgSummary = hud?.damageSummary ?? null;
  const defeatInfo = resolveDefeatReceiptCopy(hud?.defeatCause, dmgSummary);
  const displayedRun = debugRunPreview ?? activeRun;
  const ultimateModChoices = displayedRun ? getUltimateModChoices(displayedRun) : [];
  const choosingCityRoute = runIntermissionOpen && !debugRunPreview && activeRun && !activeRun.trialActOnly &&
    !ultimateModChoices.length && activeRun.routeChoices.length > 0;
  useEffect(() => {
    if (choosingCityRoute) gameRef.current?.playInterfaceVoice('overcontrol_run_intro');
  }, [choosingCityRoute]);
  const nextStageDef = stageDef.nextStageId ? STAGE_MAP[stageDef.nextStageId] : null;
  const canProceedNextStage = Boolean(
    !staleResult &&
      !settling &&
      nextStageDef &&
      save.unlockedStages.includes(nextStageDef.id) &&
      hud?.runMode !== 'overcontrol_run' &&
      hud?.runMode !== 'daily_breach',
  );

  return (
    <div ref={viewportRef} className="v2-viewport">
      <div ref={chromeHostRef} className="safari-chrome-host" aria-hidden="true" />

      {updateNotice.available ? (
        <div className="v2-update-toast" role="status" aria-live="polite" onPointerDown={(e) => e.stopPropagation()}>
          <span className="v2-update-dot" aria-hidden="true" />
          <span className="v2-update-text">新版本 v{updateNotice.available.version}</span>
          <button
            type="button"
            className="v2-update-btn"
            disabled={updateNotice.updating}
            onClick={() => void updateNotice.applyUpdate().catch(() => showDebugToast('更新失败，请稍后重试。'))}
          >
            {updateNotice.updating ? '更新中...' : '立即更新'}
          </button>
          <button type="button" className="v2-update-close" aria-label="关闭" onClick={updateNotice.dismiss}>
            <svg className="v2-close-icon" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2.5 2.5 11.5 11.5M11.5 2.5 2.5 11.5" />
            </svg>
          </button>
        </div>
      ) : null}

      {debugToast ? (
        <div className="v2-debug-toast" role="status" aria-live="polite" onPointerDown={(e) => e.stopPropagation()}>
          {debugToast}
        </div>
      ) : null}

      <div ref={mountRef} className="v2-canvas-host">
        {relay && status === 'playing' && (
          <div className={`v2-relay-cut is-${relay.hero}`} key={relay.id} aria-hidden="true">
            <img src={portraitForSpeaker(relay.hero === 'achi' ? 'couriers' :
              relay.hero === 'linggong' ? 'electricians' : relay.hero)} alt="" />
            <b>{relay.label.split(' · ')[0]}</b>
          </div>
        )}
        {rewardChip && status === 'playing' && (
          <div
            key={rewardChip.title}
            className={`v2-reward-chip is-${rewardChip.tone}${damageChip ? ' is-paired' : ''}${rewardChip.detail ? '' : ' is-small'}`}
            role="status"
          >
            <strong>{rewardChip.title}</strong>
            {rewardChip.detail && <span>{rewardChip.detail}</span>}
          </div>
        )}
        {damageChip && status === 'playing' ? (
          <div key={damageChip.id} className={`v2-dmg-chip is-${damageChip.kind}`} role="status" aria-live="polite">
            <strong>{damageChip.deltaText}</strong>
            <span>{damageChip.sourceText}</span>
            {damageChip.remaining > 0 && damageChip.remaining <= 3 && troops === damageChip.remaining ? (
              <b>仅剩 {troops} 人</b>
            ) : null}
          </div>
        ) : null}
      </div>

      {status !== 'ready' && !runIntermissionOpen ? (
        <header className="v2-hud" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-hud-chassis">
            <span className="v2-corner-bracket tl" aria-hidden="true" />
            <span className="v2-corner-bracket tr" aria-hidden="true" />
            <span className="v2-corner-bracket bl" aria-hidden="true" />
            <span className="v2-corner-bracket br" aria-hidden="true" />

            <div className={`v2-squad-core ${troops > 0 && troops <= 3 ? 'is-critical' : ''} ${troopPulse !== 'none' ? `is-${troopPulse}` : ''}`}>
              <div className="v2-squad-top">
                <svg className="v2-unit-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M12 2L20 6.5V17.5L12 22L4 17.5V6.5L12 2Z"
                    fill="rgba(45, 224, 255, 0.14)"
                    stroke="#3be8ff"
                    strokeWidth="1.6"
                  />
                  <path d="M8.5 11.5L12 8.2L15.5 11.5M9.5 15.2H14.5" stroke="#ff9a2e" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <span className="v2-squad-num">{troops}</span>
              </div>
              <div className="v2-squad-pips" aria-hidden="true">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <i
                    key={idx}
                    className={idx < mechPips ? (hud && hud.formation.mechs > 0 ? 'is-hot' : 'is-on') : ''}
                  />
                ))}
              </div>
            </div>

            <div className="v2-hud-divider" aria-hidden="true" />

            <div className="v2-progress-block">
              <div className="v2-meta-line">
                <span className="v2-chapter-code">
                  <em>{stageDef.code}</em> {stageDef.title}
                </span>
                <span className={`v2-signal-pill ${isOverclock ? 'is-overclock' : ''}`}>
                  <i className="v2-live-dot" />
                  {DEBUG_WEAPON_OPTIONS.find((weapon) => weapon.id === hud?.weaponId)?.shortLabel}
                </span>
              </div>

              <div className="v2-rail-row">
                <div
                  className="v2-rail-track"
                  role="progressbar"
                  aria-valuenow={Math.round(progress * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  {Array.from({ length: TOTAL_SEGMENTS }).map((_, idx) => {
                    const active = idx < activeSegments;
                    const frontier = idx === activeSegments - 1;
                    const dangerZone = idx >= TOTAL_SEGMENTS - 3;
                    return (
                      <span
                        key={idx}
                        className={`v2-rail-cell ${active ? 'is-filled' : ''} ${frontier ? 'is-frontier' : ''} ${
                          dangerZone ? 'is-danger' : ''
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="v2-boss-node" aria-label={`${stageDef.encounterCode} 遭遇节点`}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" fill="rgba(255, 36, 66, 0.16)" stroke="#ff354d" strokeWidth="1.6" />
                    <circle cx="12" cy="12" r="4.2" fill="#ff354d" />
                    <circle cx="12" cy="12" r="1.8" fill="#ffd8dc" />
                  </svg>
                </div>
              </div>

              <div className="v2-ruler-ticks" aria-hidden="true">
                <span>
                  {hud?.buildLabel
                    ? `★ ${hud.buildLabel}`
                    : hud?.ascensionLevel
                      ? `PATCH LV.${hud.ascensionLevel}`
                      : compactMutatorTag(hud?.mutator.title)}
                </span>
                <span className="is-red">
                  {actDef.code} · {Math.round(progress * 100)}%
                </span>
              </div>
            </div>
          </div>

          <div className="v2-hud-btns">
            <button
              type="button"
              className={`v2-pause-btn ${muted ? 'is-muted' : ''}`}
              aria-label={muted ? '取消静音' : '静音'}
              onClick={handleToggleMute}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3.5 7.5H7L11.5 4V16L7 12.5H3.5V7.5Z" fill="currentColor" />
                {muted ? (
                  <path d="M14 7.5L17.5 12.5M17.5 7.5L14 12.5" stroke="#ff5b6e" strokeWidth="1.8" strokeLinecap="round" />
                ) : (
                  <path
                    d="M14.2 7.2C15.4 8.6 15.4 11.4 14.2 12.8M16.4 5.2C18.5 7.8 18.5 12.2 16.4 14.8"
                    stroke="#3be8ff"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    fill="none"
                  />
                )}
              </svg>
            </button>

            <button
              type="button"
              className="v2-pause-btn"
              aria-label={isPaused ? '继续游戏' : '暂停游戏'}
              onClick={(e) => {
                if (!renderOpts.animPlaying) {
                  handleRenderOptsChange({ animPlaying: true });
                } else {
                  gameRef.current?.togglePause(e.nativeEvent);
                }
              }}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                {!isPaused ? (
                  <>
                    <rect x="5" y="4" width="3.2" height="12" rx="0.8" fill="currentColor" />
                    <rect x="11.8" y="4" width="3.2" height="12" rx="0.8" fill="currentColor" />
                  </>
                ) : (
                  <path d="M6 4.2L15.8 10L6 15.8Z" fill="currentColor" />
                )}
              </svg>
            </button>
          </div>
        </header>
      ) : null}

      {/* 状态带与演练目标条、Boss 血条、机关引导、字幕在纵向流中依次排列，彻底消除 375px 重叠与触控冲突（P2-01）。 */}
      <div className={`v2-top-stack${battleOverlayModalOpen ? ' is-muted-behind' : ''}`}>
        {hud && !plaque && status === 'playing' && !battleOverlayModalOpen && (
          <div className="v2-survival-strip">
            <span key={hud.aegisCharges} className={`v2-aegis-badge${hud.aegisCharges ? ' is-active' : ''}`}>
              <svg viewBox="0 0 16 18" aria-hidden="true">
                <path fill="currentColor" d="M8 1 15 4v5q0 5-7 8-7-3-7-8V4z" />
                <path fill="#132031" d="m8 4 4.7 2v3Q12.7 12 8 14.3z" />
              </svg>
              {hud.aegisCharges ? `护盾 ×${hud.aegisCharges}` : '无盾'}
            </span>
            {hud.estopCharges > 0 && <span>急停 ×{hud.estopCharges}</span>}
            {hud.combatIntensity === 'overclock' && !activeDrill ? (
              <b className="v2-intensity-hud-badge">高压</b>
            ) : null}
            {isOverclock && (
              <span className="v2-boost-badge">
                {overclockLabel(hud)}
                {hud.overclockDuration < 900 && (
                  <i style={{ transform: `scaleX(${hud.overclockTimer / hud.overclockDuration})` }} />
                )}
              </span>
            )}
            {(hud.rockBoostTimer > 0 || hud.moduleBoostTimer > 0) && <span>增伤</span>}
            <button type="button" aria-label="暂停并查看武装状态" onClick={e => gameRef.current?.togglePause(e.nativeEvent)}>
              <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
                <path d="M8 0 16 4 8 8 0 4zm-6 7 6 3 6-3 2 1-8 4-8-4zm0 4 6 3 6-3 2 1-8 4-8-4z" />
              </svg>
              武装 ×{armamentCount(hud)}
            </button>
          </div>
        )}
        {activeDrill && status === 'playing' && !plaque ? (
          <div
            ref={drillHudRef}
            className={`v2-drill-hud${battleOverlayModalOpen ? ' is-hidden' : ''}`}
            aria-hidden={battleOverlayModalOpen}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="v2-drill-hud-head">
              <span className="v2-drill-hud-code">
                {activeDrill.code} ({activeDrill.order}/{TRAINING_DRILLS.length})
              </span>
              <strong>{activeDrill.title}</strong>
              <div className="v2-drill-hud-btns">
                <button
                  type="button"
                  onClick={(e) => handleStartTrainingDrill(activeDrill.drillId, e.nativeEvent, activeDrill.focusEntryId)}
                >
                  重练
                </button>
                <button type="button" onClick={() => handleOpenArchive('drills')}>
                  选课
                </button>
              </div>
            </div>
            <ul className="v2-drill-hud-list">
              {activeDrill.objectives.map((obj) => (
                <li key={obj.id} className={obj.done ? 'is-done' : ''}>
                  <i>{obj.done ? '✓' : '○'}</i>
                  <span>{obj.label}</span>
                </li>
              ))}
            </ul>
            <p className="v2-drill-hud-tip">{activeDrill.coachTip}</p>
          </div>
        ) : null}
        {boss?.active && !plaque && status === 'playing' ? (
          <div
            className={`v2-boss-bar ${boss.stunTimer > 0 ? 'is-stunned' : ''} ${
              boss.phase === 3 || boss.phase === 'to_phase3' ? 'is-phase2' : ''
            } ${boss.phase === 4 || boss.phase === 'to_phase4' ? 'is-omega' : ''} ${
              boss.phase === 'liberating' ? 'is-liberating' : ''
            }`}
            role="status"
          >
            <div className="v2-boss-bar-head">
              <span className="v2-boss-name">
                <em>
                  {boss.phase === 'entering' || boss.phase === 1
                    ? 'P1'
                    : boss.phase === 'to_phase2' || boss.phase === 2
                      ? 'P2'
                      : boss.phase === 'to_phase4' || boss.phase === 4
                        ? boss.omniOmega?.enraged
                          ? 'Ω 狂暴'
                          : 'P4 Ω'
                        : boss.phase === 'liberating'
                          ? 'FREE'
                          : 'P3'}
                </em>{' '}
                {boss.name}
              </span>
              <span className="v2-boss-state">{getBossHudDirective(boss)}</span>
            </div>
            <div className="v2-boss-track">
              <div
                className="v2-boss-fill"
                style={{ width: `${Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100))}%` }}
              />
              {boss.isActBoss && boss.phase !== 4 && boss.phase !== 'to_phase4' ? (
                <>
                  <i className="v2-boss-phase-notch" style={{ left: '66%' }} aria-hidden="true" />
                  <i className="v2-boss-phase-notch" style={{ left: '34%' }} aria-hidden="true" />
                </>
              ) : boss.phase === 4 || boss.phase === 'to_phase4' ? (
                <i className="v2-boss-phase-notch" style={{ left: '50%' }} aria-hidden="true" />
              ) : null}
            </div>

            {(boss.phase === 2 || boss.phase === 'to_phase2') &&
            (boss.bossKind === 'route01' || boss.bossKind === 'volt02') ? (
              <div className="v2-cap-row">
                <div className={`v2-cap-pill ${boss.capLeftBroken ? 'is-broken' : ''}`}>
                  <span>{boss.bossKind === 'volt02' ? '左磁电涡轮' : '左散热电容'}</span>
                  {boss.capLeftBroken ? (
                    <b>已轰毁 ✓</b>
                  ) : (
                    <div className="v2-cap-bar">
                      <i style={{ width: `${Math.round((boss.capLeftHp / Math.max(1, boss.capLeftMaxHp)) * 100)}%` }} />
                    </div>
                  )}
                </div>
                <div className={`v2-cap-pill ${boss.capRightBroken ? 'is-broken' : ''}`}>
                  <span>{boss.bossKind === 'volt02' ? '右磁电涡轮' : '右散热电容'}</span>
                  {boss.capRightBroken ? (
                    <b>已轰毁 ✓</b>
                  ) : (
                    <div className="v2-cap-bar">
                      <i style={{ width: `${Math.round((boss.capRightHp / Math.max(1, boss.capRightMaxHp)) * 100)}%` }} />
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {plaque && hud && status === 'playing' && (
          <PlaqueCertificate mp={plaque} hud={hud} reply={fakePlaqueReply}
            onAccept={() => {
              const reply = gameRef.current?.acceptFakePlaqueOffer();
              if (reply) setFakePlaqueReply(reply);
            }} />
        )}

        {boss?.active && status === 'playing' && boss.masterSwitch?.active && !boss.masterSwitch.pulled ? (
          <MasterSwitchLever
            sw={boss.masterSwitch}
            onPull={handleMasterSwitchPull}
            onStep={handleMasterSwitchStep}
            onRelease={handleMasterSwitchRelease}
          />
        ) : null}

        {hud?.carryOverBadge && !hud.stageFormat.hasMechanicMeter && status === 'playing' && !boss?.active ? (
          <span className="v2-format-carry-pill">✦ {hud.carryOverBadge}</span>
        ) : null}

        {hud?.stageFormat.hasMechanicMeter && status === 'playing' && !boss?.active && !bossCinePhase ? (
          <div className={`v2-format-strip ${hud.stageFormat.activeAlert ? 'is-alert' : ''}`} role="status">
            <span className="v2-format-tag">{hud.stageFormat.tag}</span>
            <div className="v2-format-meter-wrap">
              <div className="v2-format-meter-head">
                <em>{hud.stageFormat.activeAlert ?? hud.stageFormat.meterLabel}</em>
                <b>{hud.stageFormat.meterValueText}</b>
              </div>
              <div className="v2-format-meter-bar">
                <i style={{ width: `${Math.max(4, Math.min(100, Math.round(hud.stageFormat.meterRatio * 100)))}%` }} />
              </div>
            </div>
            {hud.carryOverBadge ? <span className="v2-format-carry-pill">✦ {hud.carryOverBadge}</span> : null}
          </div>
        ) : null}

        {hud?.hotfixBanner && status === 'playing' && !boss?.active ? (
          <div className="v2-event-banner is-red" role="status">
            <i className="v2-event-dot" aria-hidden="true" />
            <span>
              [{hud.hotfixBanner.code}] {hud.hotfixBanner.title} · {hud.hotfixBanner.desc}
            </span>
          </div>
        ) : null}

        {hud && status === 'playing' && !plaque ? (
          <BattleMessages
            banner={!bossCinePhase && !boss?.active && !hud.hotfixBanner ? hud.eventBanner : null}
            subtitle={quietRadio && subtitle?.tier === 'banter' ? null : subtitle}
          />
        ) : null}

        {hud && !plaque && hud.combo >= 3 && status === 'playing' ? (
          <div className="v2-combo-badge" aria-hidden="true">
            <strong>×{hud.combo}</strong>
            <span>CHAIN</span>
          </div>
        ) : null}
      </div>

      {/* 电影压边转场横幅（覆盖全部三幕九关遭遇战与暖阳/虹光/晨曦解放！） */}
      {bossCinePhase && boss ? (
        <div
          className={`v2-cine-overlay ${
            bossCinePhase === 'liberating' ? 'is-gold' : bossCinePhase === 'to_phase4' ? 'is-omega' : ''
          }`}
          aria-hidden="true"
        >
          <div className="v2-cine-bar top" />
          <div className="v2-cine-banner">
            <em>
              {bossCinePhase === 'entering'
                ? `WARNING // ${stageDef.encounterCode} ENGAGED`
                : bossCinePhase === 'to_phase2'
                  ? boss.bossKind === 'volt02'
                    ? 'PHASE II // TWIN MAGNETIC TURBINES'
                    : boss.bossKind === 'omni99'
                      ? 'PHASE II // META AUTO-CLEAR PROTOCOL'
                      : 'PHASE II // DUAL HEAT CAPACITORS'
                  : bossCinePhase === 'to_phase3'
                    ? boss.bossKind === 'volt02'
                      ? 'PHASE III // HYPER-STORM OVERLOAD'
                      : boss.bossKind === 'omni99'
                        ? 'PHASE III // PHYSICAL MASTER SWITCH'
                        : 'PHASE III // THERMAL OVERDRIVE'
                    : bossCinePhase === 'to_phase4'
                      ? 'CRITICAL OVERRIDE // PHASE IV · OMNI Ω'
                      : stageDef.liberationHeadline}
            </em>
            <strong>
              {bossCinePhase === 'entering'
                ? `${boss.name} · 全面拦截`
                : bossCinePhase === 'to_phase2'
                  ? boss.bossKind === 'volt02'
                    ? '双联旋转磁电涡轮上线 · 击毁瘫痪 3 秒'
                    : boss.bossKind === 'omni99'
                      ? 'OMNI 授勋仪式 · 永久休假许可'
                      : '偏转盾展开 · 逐个轰爆左右散热电容'
                  : bossCinePhase === 'to_phase3'
                    ? boss.bossKind === 'volt02'
                      ? '外壳崩裂 · 全桥面超频雷暴泄洪'
                      : boss.bossKind === 'omni99'
                        ? '外壳粉碎 · 归中对准并拉下实体红总闸'
                        : '外甲炸飞 · 双联高压轨道炮上线'
                    : bossCinePhase === 'to_phase4'
                      ? '假断电反转 · 奇点暴走体觉醒 · 引爆安全侧锚点破核'
                      : stageDef.liberationSubline}
            </strong>
          </div>
          <div className="v2-cine-bar bottom" />
        </div>
      ) : null}

      {/* 3D 投影漫画贴纸浮字 + 小队气泡 */}
      <div className="v2-callout-layer" aria-hidden="true">
        {squadBubble && status === 'playing' && !rewardChip && !damageChip ? (
          <div
            key={squadBubble.id}
            className={`v2-squad-bubble is-${squadBubble.speaker}`}
            style={{
              left: `${squadBubble.xPct}%`,
              top: `${squadBubble.yPct}%`,
              ['--tail-x' as string]: `${squadBubble.tailPct}%`,
            }}
          >
            <em>{squadBubble.speakerLabel}</em>
            <span>{squadBubble.text}</span>
          </div>
        ) : null}
        {!plaque && callouts
          .filter((c) => c.category !== 'boss_tactic' || c.tacticKey === bossTacticKey)
          .map((c) => (
            <span
              key={c.id}
              className={`v2-callout is-${c.tone}`}
              style={{ left: `${c.xPct}%`, top: `${c.yPct}%` }}
            >
              {c.text}
            </span>
          ))}
      </div>

      {/* 沉浸式游戏首页（常驻挂载防返回 Logo 闪烁）与离线调度中枢（Dispatch Hub）分层切换 */}
      {status === 'ready' && !runIntermissionOpen ? (
        <HomeScreen
          save={save}
          activeRun={activeRun}
          runPersistenceState={runPersistenceState}
          muted={muted}
          audioUnlocked={audioUnlocked}
          hidden={readyScreen !== 'home'}
          onLogoTap={handleLogoTap}
          onSelectSquad={handleSelectSquad}
          onSelectIntensity={handleSelectIntensity}
          controlsDisabled={settingsOpen || storyIntroOpen || Boolean(archiveModalTab) || Boolean(installGuideMode) || drawerOpen}
          onUnlockAudio={() => gameRef.current?.unlockAudioOnly()}
          onPokeLobby={switchedTo => gameRef.current?.pokeHomeLobby(
            STAGE_MAP[save.selectedStageId].actId, save.completedStages.length === 9, switchedTo,
          ) ?? null}
          onDrive={dx => gameRef.current?.driveHomeSquad(dx)}
          onDriveEnd={endHomeDrive}
          onStageBottom={measureHomeStage}
          onOverrideNotice={() => gameRef.current?.overrideHomeNotice()}
          onQuickDeploy={handleDeployCampaign}
          onResumeOvercontrolRun={handleResumeOvercontrolRun}
          onOpenHub={() => {
            runNavEpochRef.current += 1;
            setHubInitialTab('campaign');
            setReadyScreen('hub');
          }}
          onOpenWorkshop={() => {
            runNavEpochRef.current += 1;
            setHubInitialTab('workshop');
            setReadyScreen('hub');
          }}
          onOpenArchive={() => handleOpenArchive('bestiary')}
          onOpenSettings={openSettings}
          onFullscreenAction={handleFullscreenAction}
          fullscreenLabel={fullscreenButtonLabel}
          onToggleMute={handleToggleMute}
        />
      ) : null}

      {status === 'ready' && !runIntermissionOpen && readyScreen === 'hub' ? (
        <DispatchHub
          save={save}
          activeRun={activeRun}
          runPersistenceState={runPersistenceState}
          saveWarning={saveWarning}
          initialTab={hubInitialTab}
          selectedStageId={save.selectedStageId}
          selectedSquadId={save.selectedSquadId}
          selectedAscension={save.selectedAscensionLevel}
          onSelectStage={handleSelectStage}
          onSelectSquad={handleSelectSquad}
          onSelectIntensity={handleSelectIntensity}
          onSelectAscension={handleSelectAscension}
          onDeployCampaign={deployFromHub}
          onReconcileCampaignWorkshop={handleReconcileCampaignWorkshop}
          onResetCampaignProgression={handleResetCampaignProgression}
          onPurchaseWorkshop={handlePurchaseWorkshop}
          onToggleWorkshop={handleToggleWorkshop}
          onClearActCarryOver={handleClearActCarryOver}
          onStartOvercontrolRun={handleStartOvercontrolRun}
          onResumeOvercontrolRun={handleResumeOvercontrolRun}
          onAbandonOvercontrolRun={handleAbandonOvercontrolRun}
          onDeployDaily={handleDeployDaily}
          onDailyIntro={handleDailyIntro}
          onLogoTap={handleLogoTap}
          onBackHome={backToHomeScreen}
          onOpenArchive={() => handleOpenArchive('bestiary')}
          onOpenSettings={openSettings}
        />
      ) : null}

      {/* 首次撕单与设置中的四幕档案共享完成入口 */}
      {storyIntroOpen ? (
        <StoryIntroModal
          isReplay={storyIntroIsReplay}
          onFinishToHome={handleFinishStoryIntro}
          onStartBattleNow={status === 'ready' ? handleStartFromStoryIntro : undefined}
          onTear={() => gameRef.current?.overrideHomeNotice()}
          onInteractAudio={(beatIdx) => gameRef.current?.playStoryBeatAudio(beatIdx)}
        />
      ) : null}

      {/* 系统设置面板（三通道音量 / 省电档 / 移动端添加桌面与本地记录提醒 / 重看开场背景故事 / 清除本地档案） */}
      {settingsOpen ? (
        <SettingsModal
          settings={save.settings}
          onUpdateSettings={handleUpdateSettings}
          onReplayStoryIntro={handleReplayStoryIntro}
          onClearAllSaves={handleClearAllSaves}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {/* 「全城越权」跨幕连闯幕间整备与 OMNI 市民异常行为分析报告 */}
      {runIntermissionOpen && displayedRun ? (
        <OvercontrolRunIntermission
          run={displayedRun}
          ultimateModChoices={ultimateModChoices}
          isDebugPreview={Boolean(debugRunPreview)}
          submitting={routeSubmitting}
          persistenceState={runPersistenceState}
          saveWarning={saveWarning}
          onMitigatePatch={handleMitigatePatch}
          onPickUltimateMod={handlePickUltimateMod}
          onSelectRouteAndDeploy={handleSelectRouteAndDeploy}
          onSaveAndReturnHub={handleReturnToHub}
          onSaveAndReturnHome={handleReturnToHome}
        />
      ) : null}

      {/* 弹窗态（检查站 / 暂停 / 结算）独立顶部悬浮语音条：彻底脱离弹窗 flex 文档流，首页待机态下移避开顶部操作栏 */}
      {subtitle &&
      (status === 'choosing' || status === 'paused' || status === 'victory' || status === 'defeat' ||
        (status === 'ready' && !subtitle.id.startsWith('lobby_') && !storyIntroOpen && !settingsOpen)) ? (
        <div
          className={`v2-modal-radio-float${status === 'ready' && readyScreen === 'home' ? ' is-below-topbar' : ''}`}
          aria-live="polite"
        >
          <div className={`v2-radio-sub is-${subtitle.speaker}`} role="status">
            <div className="v2-radio-avatar">
              <img src={portraitForSpeaker(subtitle.speaker)} alt={subtitle.speakerName} />
            </div>
            <div className="v2-radio-copy">
              <em>{subtitle.speakerName}</em>
              <span>{subtitle.text}</span>
            </div>
          </div>
        </div>
      ) : null}

      {status === 'choosing' && crate && hud ? (
        <div className="v2-result-overlay" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-protocol-panel" role="dialog" aria-label="武器箱三选一">
            <div className="v2-protocol-top-row">
              <div>
                <div className="v2-start-eyebrow">离线军火箱 · 三选一</div>
                <h2 className="v2-protocol-title">当前装备 · {hud.weaponLabel}</h2>
              </div>
            </div>
            <div className="v2-protocol-list">
              {([
                [
                  'equip',
                  'amber',
                  crate.weaponId === hud.weaponId && crate.weaponId !== 'overload_gatling' ? 'OVERCLOCK WEAPON' : 'SWAP WEAPON',
                  crate.weaponId === hud.weaponId && crate.weaponId !== 'overload_gatling' ? '超频当前武器' : '换装主武器',
                  crate.weaponId === 'overload_gatling'
                    ? `临时装备${getWeaponDisplayName('overload_gatling')} 20 秒`
                    : crate.weaponId === hud.weaponId
                      ? `保留${FORMAL_WEAPON_MAP[crate.weaponId].label}并进入 20 秒全火力过载`
                      : '换上' + FORMAL_WEAPON_MAP[crate.weaponId].label,
                ],
                [
                  'extract_module',
                  'cyan',
                  hud.weaponModules.includes(crate.moduleId) ? 'OVERCLOCK MOD' : 'WELD MODULE',
                  hud.weaponModules.includes(crate.moduleId) ? '过载该模块 · 保留现武器' : '提取模块 · 保留现武器',
                  hud.weaponModules.includes(crate.moduleId)
                    ? '已安装该模块 · 改为超频 12 秒 + 增伤 12 秒 + 护盾 +1'
                    : WEAPON_MODULES[crate.moduleId],
                ],
                ['salvage', 'orange', 'FIELD SALVAGE', '拆解强化', '队员 +2 · 离网护盾 +1 · 超频 10 秒'],
              ] as const).map(([choice, accent, tag, title, detail]) => (
                <button key={choice} type="button" className={`v2-protocol-card v2-crate is-accent-${accent}`}
                  onClick={(e) => gameRef.current?.selectProtocol(choice, e.nativeEvent)}>
                  <span className="v2-crate-tag">{tag}</span>
                  <strong>{title}</strong>
                  <p>{detail}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : status === 'choosing' ? (
        <div className="v2-result-overlay" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-protocol-panel">
            <div className="v2-protocol-top-row">
              <div>
                <div className="v2-start-eyebrow">
                  {hud?.checkpointTier === 1
                    ? 'CHECKPOINT 01 // 核心武装改装'
                    : 'CHECKPOINT 02 // 3×3 协同模块接入'}
                </div>
                <h2 className="v2-protocol-title">
                  {hud?.checkpointTier === 1 ? '选择本局核心战术流派' : '选择二阶协同触发融合技'}
                </h2>
              </div>
            </div>

            <div className="v2-protocol-list">
              {(hud?.protocolChoices ?? M1_PROTOCOL_OPTIONS.slice(0, 3)).map((opt) => {
                const duoPreview =
                  hud?.checkpointTier === 2 && hud.coreBuild
                    ? resolveDuoSynergy(hud.coreBuild, opt.id as M1SynergyId, stageDef.actId)
                    : null;
                const isCoreTier = hud?.checkpointTier === 1;
                const currentInSlot = isCoreTier ? hud?.coreBuild : hud?.synergyBuild;
                const isInheritedChoice = Boolean(hud?.campaignInherited);
                const maxOc = CAMPAIGN_OVERCLOCK_MAX_TIER[stageDef.actId];
                const curOc = hud?.campaignOverclockTier ?? 0;
                const nextOc = Math.min(maxOc, curOc + 1);
                const ocDeltaCopy =
                  nextOc === 1
                    ? '翻门力矩 +12%'
                    : nextOc === 2
                      ? '滑步充能 -10% · +1 护盾'
                      : '弱点伤害 +12% · +2 兵';
                const campaignModeBadge = isInheritedChoice
                  ? !currentInSlot
                    ? { cls: 'is-fresh', label: '✦ 首次装配', detail: null as string | null }
                    : currentInSlot === opt.id
                      ? curOc < maxOc
                        ? {
                            cls: 'is-overclock',
                            label: `⚡ 超频 Lv.${nextOc}/${maxOc}`,
                            detail: `机制强化：${ocDeltaCopy}`,
                          }
                        : {
                            cls: 'is-resupply',
                            label: '⚙ 战地整编',
                            detail: '已达本幕超频上限：补给 +2 兵并续期炮台',
                          }
                      : {
                          cls: 'is-swap',
                          label: '⇄ 无损改配',
                          detail: '切换流派并重算融合，不重复领一次性补兵',
                        }
                  : null;
                const badge = campaignModeBadge?.label ?? duoPreview?.title ?? '首次装配';
                const effect = currentInSlot === opt.id && campaignModeBadge
                  ? curOc < maxOc ? ocDeltaCopy : '补充 2 名队员，延长炮台时间'
                  : CHOICE_EFFECTS[opt.id][stageDef.actId];
                return (
                  <article key={opt.id} className={`v2-protocol-card is-accent-${opt.accent}`}>
                    <button type="button" className="v2-choice-pick"
                      onClick={(e) => gameRef.current?.selectProtocol(opt.id, e.nativeEvent)}>
                      <span className="v2-protocol-head">
                        <strong>{opt.title}</strong>
                        <span className="v2-protocol-tag">{badge}</span>
                      </span>
                      <span>{effect}</span>
                    </button>
                    <details className="v2-choice-details">
                      <summary>查看数值与融合详情</summary>
                      <p>{protocolDescription(opt.desc)}</p>
                      {campaignModeBadge?.detail && <p>{campaignModeBadge.detail}</p>}
                      {duoPreview && <div className="v2-duo-preview">
                        <em>★ {duoPreview.title} · {duoPreview.tag}</em>
                        <span>{duoPreview.desc}</span>
                      </div>}
                    </details>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 实战演练场通关指引卡（仅在无军火箱/协议选择挂起时展示，绝不与选框叠压，P1-07） */}
      {activeDrill && drillCompletionReady && status !== 'ready' && !archiveModalTab && !settingsOpen && (!drillBannerDismissed || status === 'victory') ? (
        <div className="v2-result-overlay v2-drill-done-overlay" role="dialog" aria-modal="true" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-result-card v2-drill-done-card">
            <div className="v2-result-head">
              <div>
                <div className="v2-result-eyebrow">DRILL CLEARED // {activeDrill.code}</div>
                <h2 className="v2-result-title">演练目标已达成!</h2>
              </div>
              <span className="v2-pause-stamp is-drill-ok">已掌握</span>
            </div>
            <div className="v2-result-body">
              <p className="v2-drill-done-copy">
                已完成「{activeDrill.title}」全部核心操作（用时 {activeDrill.elapsedSec.toFixed(1)} 秒，演练进度不占用主档）。
              </p>
              <div className="v2-result-actions">
                {activeDrill.order < TRAINING_DRILLS.length ? (
                  <button
                    type="button"
                    className="v2-primary-btn"
                    onClick={(e) =>
                      handleStartTrainingDrill(TRAINING_DRILLS[activeDrill.order]!.id, e.nativeEvent)
                    }
                  >
                    下一课：{TRAINING_DRILLS[activeDrill.order]!.title} →
                  </button>
                ) : null}
                <div className="v2-result-actions-pair">
                  <button
                    type="button"
                    className="v2-secondary-btn"
                    onClick={(e) => handleStartTrainingDrill(activeDrill.drillId, e.nativeEvent, activeDrill.focusEntryId)}
                  >
                    再练一次
                  </button>
                  {status !== 'victory' ? (
                    <button
                      type="button"
                      className="v2-secondary-btn"
                      onClick={() => setDrillBannerDismissed(true)}
                    >
                      留在场内继续试招
                    </button>
                  ) : null}
                </div>
                <div className="v2-result-actions-pair">
                  <button
                    type="button"
                    className="v2-secondary-btn"
                    onClick={() => {
                      handleReturnToHome();
                      handleOpenArchive('drills');
                    }}
                  >
                    返回演练目录
                  </button>
                  <button type="button" className="v2-secondary-btn" onClick={handleReturnToHome}>
                    返回首页
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 暂停遮罩（含 10 秒元吐槽彩蛋与安全返回调度中枢） */}
      {status === 'paused' ? (
        <div className="v2-result-overlay" onPointerDown={(e) => e.stopPropagation()}>
          <div className="v2-result-card is-paused">
            <div className="v2-result-head">
              <div>
                <div className="v2-result-eyebrow">
                  SYSTEM PAUSED // {stageDef.code} · SEED #{hud?.runSeed ?? 404101}
                </div>
                <h2 className="v2-result-title">本局武装与状态单</h2>
              </div>
              <span className="v2-pause-stamp">已暂停</span>
            </div>
            <div className="v2-armament-scroll" tabIndex={0} role="region" aria-label="本局武装详情">
              {pauseSeconds >= 10 && (
                <div className="v2-meta-quip">
                  <em>[OMNI 贴心广播]</em> 市民，您已发呆 {pauseSeconds}{' '}
                  秒。本系统已为您生成《终身带薪发呆证》，点击「继续推进」即可当场撕毁申请表。
                </div>
              )}
              {hud && <ArmamentSheet hud={hud} />}
              {radioHistory.length > 0 && (
                <details className="v2-radio-history">
                  <summary>近期无线电通讯 · {radioHistory.length}</summary>
                  {radioHistory.map((line, i) => (
                    <p key={line.id + i}><b>{line.speakerName}</b>{line.text}</p>
                  ))}
                </details>
              )}
            </div>
            <div className="v2-result-actions">
              <button
                type="button"
                className="v2-primary-btn"
                onClick={(e) => gameRef.current?.togglePause(e.nativeEvent)}
              >
                继续推进
              </button>
              <div className="v2-result-actions-pair">
                <button
                  type="button"
                  className="v2-secondary-btn"
                  onClick={(e) =>
                    activeDrill
                      ? handleStartTrainingDrill(activeDrill.drillId, e.nativeEvent, activeDrill.focusEntryId)
                      : gameRef.current?.restartGame(false, e.nativeEvent)
                  }
                >
                  {activeDrill ? '重练本课' : '重新开局'}
                </button>
                <button type="button" className="v2-secondary-btn" onClick={openSettings}>
                  系统设置
                </button>
              </div>
              <div className="v2-result-actions-pair">
                <button type="button" className="v2-secondary-btn" onClick={() => handleOpenArchive('bestiary')}>
                  战术档案
                </button>
                <button type="button" className="v2-secondary-btn" onClick={handleReturnToHub}>
                  返回调度中枢
                </button>
              </div>
              <div className="v2-result-actions-pair">
                <button type="button" className="v2-secondary-btn" onClick={handleReturnToHome}>
                  返回首页
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 战报归档单（通关剧情钩子与解锁 / P2-02 真实战损归因回执单；演练模式绝不弹正式战报） */}
      {settling ? <div className="v2-result-overlay">正在写入本地主档...</div> : null}
      {!settling && !handoffError && !handoffState && !activeDrill && (status === 'victory' || status === 'defeat') && !runIntermissionOpen ? (
        <div className="v2-result-overlay" onPointerDown={(e) => e.stopPropagation()}>
          <div className={`v2-result-card v2-settlement is-${status}`}>
            <div className="v2-result-head">
              <div>
                <div className="v2-result-eyebrow">
                  {status === 'victory'
                    ? `${stageDef.code} OVERRIDE ARCHIVE // SEED #${hud?.runSeed ?? 404101}`
                    : `${defeatInfo.code} // ${stageDef.code} · SEED #${hud?.runSeed ?? 404101}`}
                </div>
                <h2 className="v2-result-title">
                  {status === 'victory' ? `《${stageDef.code} 越权行动归档单》` : '《OMNI 市民强制休假回执单》'}
                </h2>
              </div>
              {status === 'victory' && hud ? <span className={`v2-rank-badge is-${hud.rank}`}>{hud.rank}</span> : null}
            </div>

            <div className="v2-result-body">
            {status === 'defeat' ? (
              <>
                <div className="v2-receipt-note">
                  <b>{dmgSummary?.finalBlowLabel ?? '机械围攻'}</b> · {dmgSummary?.actionableTip || defeatInfo.note}
                </div>
                {staleResult && <div className="v2-save-warn">本场战果已过期，已保留最新连闯进度。</div>}
                {defeatScrapEarned > 0 ? (
                  <div className="v2-scrap-reward-line">
                    ⚙ 回收离线零件 <strong>+{defeatScrapEarned}</strong>（404 车间库存 {save.offlineScrap}
                    {defeatPersistenceState === 'persisted' ? ' · 已写入本地主档' : ' · 仅会话暂存'}）
                  </div>
                ) : null}
                <RunPersistenceNotice state={defeatCleanupState} cleanupWarning={defeatCleanupWarning} />
                {retrySettlement.current && defeatCleanupState === 'not_applicable' ? (
                  <div className="v2-save-warn">{saveWarning ?? '主档写入未确认，请重试结算。'}</div>
                ) : null}
              </>
            ) : (
              <div className="v2-victory-banner">
                <div className="v2-unlock-line">
                  {hud?.debugTainted || victoryInfo?.skippedDebug ? (
                    <>⚠ 调试跳转通关 · 本局成绩不写入正式存档与解锁</>
                  ) : staleResult ? (
                    <div className="v2-save-warn">
                      {hud?.runMode === 'campaign' ? victoryInfo?.warning : '本场战果已过期，已保留最新连闯进度。'}
                    </div>
                  ) : victorySettlementState === 'pending' ? (
                    <>正在写入本地主档...</>
                  ) : victoryInfo?.checkpointCleanupState === 'checkpoint_unverifiable' || victoryInfo?.checkpointCleanupState === 'retained_on_failure' || victoryInfo?.checkpointCleanupState === 'memory_only_unrecoverable' ? (
                    <RunPersistenceNotice state={victoryInfo.checkpointCleanupState} />
                  ) : victoryInfo?.persistenceState === 'skipped' && !retrySettlement.current ? (
                    <>本次未追加奖励</>
                  ) : victorySettlementState !== 'persisted' || victoryInfo?.persistenceState !== 'persisted' ? (
                    <div className="v2-save-warn">{saveWarning ?? '主档写入未确认，请留在当前页重试结算。'}</div>
                  ) : victoryInfo?.newlyUnlockedSquad ? (
                    <>
                      ✓ 永久解锁新小队：
                      <strong>
                        {PLAYABLE_SQUAD_MAP[victoryInfo.newlyUnlockedSquad].code}{' '}
                        {PLAYABLE_SQUAD_MAP[victoryInfo.newlyUnlockedSquad].name}（
                        {PLAYABLE_SQUAD_MAP[victoryInfo.newlyUnlockedSquad].leaderName}）
                      </strong>
                    </>
                  ) : victoryInfo?.newlyUnlockedEndgame ? (
                    <>✓ 三幕终局完成！已正式解锁「全城越权」跨幕连闯、「每日异常」与 5 级 Patch！</>
                  ) : victoryInfo?.newlyUnlockedStage ? (
                    <>
                      ✓ {stageDef.code} 已解放归档 · 已解锁下一节点{' '}
                      <strong>
                        {victoryInfo.newlyUnlockedStage} {STAGE_MAP[victoryInfo.newlyUnlockedStage].title}
                      </strong>
                    </>
                  ) : hud?.runMode === 'overcontrol_run' ? (
                    (victoryInfo?.overcontrolRunTotalNodes ?? (lastFinishedRunKind === 'trial_act1' ? 2 : 6)) === 2 ? (
                      <>★ 「第 1 幕越权试炼」2/2 节点全通！</>
                    ) : (
                      <>★ 「全城越权」6/6 节点跨幕连闯全通！</>
                    )
                  ) : hud?.runMode === 'daily_breach' ? (
                    <>✓ 今日每日异常通关归档</>
                  ) : (
                    <>✓ {stageDef.code} {stageDef.title} 已解放归档</>
                  )}
                </div>
                {victoryInfo && victoryInfo.earnedScrap > 0 ? (
                  <div className="v2-scrap-reward-line is-victory">
                    ⚙ 缴获离线零件 <strong>+{victoryInfo.earnedScrap}</strong>（404 车间库存 {save.offlineScrap}
                    {victoryInfo.persistenceState === 'persisted' ? ' · 已写入本地主档' : ' · 仅会话暂存'}）
                  </div>
                ) : null}
                {victorySettlementState === 'persisted' && victoryInfo?.newlyUnlockedWorkshop ? (
                  <div className="v2-synergy-stamp">
                    ★ 已解锁「404 离线车间」永久改装！回中枢可随时消耗零件升级并自由开关
                  </div>
                ) : null}
                {victorySettlementState === 'persisted' && victoryInfo?.newlyUnlockedAct1Trial ? (
                  <div className="v2-synergy-stamp">
                    ★ 已抢先解锁「第 1 幕越权试炼」（2 节点连闯与 OMNI 行为分析）！
                  </div>
                ) : null}
                {victoryInfo?.cleanupWarning ? (
                  <div className="v2-synergy-stamp">ℹ {victoryInfo.cleanupWarning}</div>
                ) : null}
                {!staleResult && !retrySettlement.current && (victoryInfo?.warning || (saveWarning && saveWarning !== victoryInfo?.cleanupWarning)) ? (
                  <div className="v2-save-warn">
                    {victoryInfo?.warning ?? (saveWarning !== victoryInfo?.cleanupWarning ? saveWarning : null)}
                  </div>
                ) : null}
              </div>
            )}

            {hud && (
              <div className="v2-brief-stats">
                <span>击毁<b>{hud.kills}</b></span>
                <span>翻门 / 闪断<b>{hud.gatesFlipped} / {hud.bossRailDodges + hud.bossRailInterrupts}</b></span>
                <span>战术得分<b>{hud.score}</b></span>
              </div>
            )}

            {/* 幕内突击补给传承 3 选 1（仅同幕 X-1 / X-2 正式通关且推进下一关时呈现） */}
            {status === 'victory' && carryOverChoices.length > 0 && canProceedNextStage && nextStageDef ? (
              <div className="v2-carry-picker">
                <div className="v2-carry-picker-head">
                  <em>ASSAULT CARRY-OVER // 幕内突击传承</em>
                  <span>任选 1 项战果带入 {nextStageDef.code} 开局</span>
                </div>
                <div className="v2-carry-picker-grid">
                  {carryOverChoices.map((opt) => {
                    const active = selectedCarryOverKind === opt.kind;
                    return (
                      <button
                        key={opt.kind}
                        type="button"
                        className={`v2-carry-card ${active ? 'is-active' : ''}`}
                        onClick={() => setSelectedCarryOverKind(opt.kind)}
                      >
                        <strong>{opt.title}</strong>
                        <small>{opt.desc}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="v2-result-actions">
              {retrySettlement.current ? (
                <button type="button" className="v2-primary-btn" onClick={() => void retrySettlement.current?.()}>
                  重试结算
                </button>
              ) : null}
              {status === 'victory' && canProceedNextStage && nextStageDef ? (
                <button
                  type="button"
                  className="v2-primary-btn"
                  onClick={() => {
                    if (!hud || staleResult || settling) return;
                    const chosen =
                      carryOverChoices.find((c) => c.kind === selectedCarryOverKind) ?? carryOverChoices[0] ?? null;
                    if (chosen) {
                      void updateSaveAndPersist({ kind: 'carry', actId: nextStageDef.actId, supply: chosen });
                    }
                    openHandoff({
                      fromStageId: stageDef.id,
                      toStageId: nextStageDef.id,
                      supply: chosen,
                      nakedChallenge: !hud.campaignInherited,
                      squadId: hud.startingSquadId,
                      ascension: hud.ascensionLevel,
                    });
                  }}
                >
                  推进下一关 {nextStageDef.code} · {nextStageDef.title}（{nextStageDef.gameplayFormatTag}）
                </button>
              ) : retrySettlement.current || staleResult ? null : (
                <button
                  type="button"
                  className="v2-primary-btn"
                  onClick={(e) => {
                    setVictoryInfo(null);
                    // R2-P0-01 / P0-03：调试预览终局再战独立于正式断点，始终重启新的调试预览。
                    if (hud?.runMode === 'overcontrol_run' && hud.debugTainted && !debugRunPreviewRef.current) {
                      handleStartDebugOvercontrolRunPreview();
                      return;
                    }
                    if (hud?.runMode === 'overcontrol_run' && !activeRunRef.current && !debugRunPreviewRef.current) {
                      const trialMode = resolveOvercontrolRestartTrialMode(
                        saveRef.current,
                        lastFinishedRunKindRef.current,
                      );
                      handleStartOvercontrolRun(
                        saveRef.current.selectedSquadId,
                        trialMode ? 0 : saveRef.current.selectedAscensionLevel,
                        e.nativeEvent,
                        trialMode,
                      );
                      return;
                    }
                    if (hud?.runMode === 'overcontrol_run' && !hud.debugTainted) {
                      void handleResumeOvercontrolRun(e.nativeEvent);
                      return;
                    }
                    clearSettlementState();
                    gameRef.current?.restartGame(false, e.nativeEvent);
                  }}
                >
                  {hud?.runMode === 'overcontrol_run'
                    ? resolveOvercontrolRestartTrialMode(save, lastFinishedRunKind) === 'act1'
                      ? status === 'victory'
                        ? '再战「第 1 幕越权试炼」（2 节点）'
                        : '重新开启「第 1 幕越权试炼」（2 节点）'
                      : status === 'victory'
                        ? '再战「全城越权」（6 节点）'
                        : '重新开启「全城越权」（6 节点）'
                    : status === 'victory'
                      ? hud?.runMode === 'daily_breach'
                        ? '重刷今日每日异常'
                        : '新种子再战'
                      : '撕毁休假单 · 新开一局'}
                </button>
              )}
              <div className="v2-result-actions-pair">
                {hud?.runMode !== 'overcontrol_run' && hud?.runMode !== 'daily_breach' ? (
                  <button
                    type="button"
                    className="v2-secondary-btn"
                    onClick={(e) => {
                      setVictoryInfo(null);
                      clearSettlementState();
                      gameRef.current?.restartGame(true, e.nativeEvent);
                    }}
                  >
                    同种子复仇
                  </button>
                ) : null}
                <button type="button" className="v2-secondary-btn" onClick={openSettings}>
                  系统设置
                </button>
              </div>
              <div className="v2-result-actions-pair">
                <button type="button" className="v2-secondary-btn" onClick={handleReturnToHub}>
                  返回调度中枢
                </button>
                <button type="button" className="v2-secondary-btn" onClick={handleReturnToHome}>
                  返回首页
                </button>
              </div>
            </div>
            <details className="v2-settlement-details">
              <summary>展开详细战报与黑匣子档案</summary>
              {hud ? (
                <div className="v2-stat-grid">
                  <div>
                    <small>击毁 AI / 内讧借刀</small>
                    <strong>
                      {hud.kills} / {hud.friendlyFireKills}
                    </strong>
                  </div>
                  <div>
                    <small>翻门 / 主炮闪断</small>
                    <strong>
                      {hud.gatesFlipped} / {hud.bossRailDodges + hud.bossRailInterrupts}
                    </strong>
                  </div>
                  <div>
                    <small>战术总分 / 受伤次数</small>
                    <strong>
                      {hud.score} / {hud.damageTakenCount}
                    </strong>
                  </div>
                  <div>
                    <small>用时 / 遗物收集</small>
                    <strong>
                      {Math.round(hud.elapsed)}s / {hud.relicSummaries.length}
                    </strong>
                  </div>
                </div>
              ) : null}

              {hud && hud.relicSummaries.length > 0 ? (
                <div className="v2-relic-row">
                  {hud.relicSummaries.map((r) => (
                    <span key={r.id} className="v2-relic-chip">
                      ✦ {r.name} Lv.{r.level} · {r.shortEffect}
                      {r.triggers > 0 ? ` ×${r.triggers}` : ''}
                    </span>
                  ))}
                </div>
              ) : null}

              {status === 'victory' ? <>
                {victorySettlementState === 'persisted' && victoryInfo?.campaignProgressAdvanced && save.campaignProgress ? (
                  <div className="v2-synergy-stamp">
                    ✦ 战役编队已整编至 {save.campaignProgress.nextStageId}（{save.campaignProgress.troops} 兵 · 遗物{' '}
                    {save.campaignProgress.equippedRelics.length}/
                    {CAMPAIGN_RELIC_SLOT_CAP[STAGE_MAP[save.campaignProgress.nextStageId].actId]} · 超频 Lv.
                    {save.campaignProgress.overclockTier}）
                  </div>
                ) : null}
                {victoryInfo && victoryInfo.newlyUnlockedAchievements.length > 0 ? (
                  <div className="v2-synergy-stamp">
                    ★ 达成战术徽章：{victoryInfo.newlyUnlockedAchievements.join(' · ')}
                  </div>
                ) : null}
                {hud?.duoSynergy ? (
                  <div className="v2-synergy-stamp">
                    ★ 协同武装：<b>{hud.duoSynergy.title}</b>（{hud.duoSynergy.tag}）
                  </div>
                ) : null}
                <p className="v2-story-hook">
                  <strong>【黑匣子档案解密】</strong> {stageDef.victoryHook}
                </p>
              </> : <p>{defeatInfo.note}</p>}
              {dmgSummary && <DamageReport status={status} summary={dmgSummary} />}
            </details>
            </div>
          </div>
        </div>
      ) : null}

      {/* 5 秒漫改章节承接过渡卡（展示上关带入战果 + 下关玩法形式与目标；轻点屏幕可随时暂停倒计时改为手动进入） */}
      {handoffError ? (
        <div className="v2-result-overlay v2-handoff-overlay">
          <div className="v2-handoff-card">
            <div className="v2-save-warn">{handoffError}</div>
            <button type="button" className="v2-primary-btn" onClick={() => {
              setHandoffError(null);
              void lastCampaignSettlement.current?.();
            }}>重试结算</button>
            <div className="v2-result-actions-pair">
              <button type="button" className="v2-secondary-btn" onClick={handleReturnToHub}>返回调度中枢</button>
              <button type="button" className="v2-secondary-btn" onClick={handleReturnToHome}>返回首页</button>
            </div>
          </div>
        </div>
      ) : null}
      {handoffState ? (
        <div
          className="v2-result-overlay v2-handoff-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="突击章节承接"
          onPointerDown={handlePauseHandoffCountdown}
          onClick={handlePauseHandoffCountdown}
        >
          <div className="v2-handoff-card">
            <div className="v2-handoff-eyebrow">
              NEXT ASSAULT // {handoffState.fromStageId} ━━▶ {handoffState.toStageId}
            </div>
            <h2 className="v2-handoff-title">
              {STAGE_MAP[handoffState.toStageId].code} {STAGE_MAP[handoffState.toStageId].title}
            </h2>
            <div className="v2-handoff-badges">
              <span className="v2-handoff-format">{STAGE_MAP[handoffState.toStageId].gameplayFormatTag}</span>
              <span className="v2-handoff-light">{STAGE_MAP[handoffState.toStageId].lightingPreset.label}</span>
            </div>
            <p className="v2-handoff-desc">{STAGE_MAP[handoffState.toStageId].gameplayFormatDesc}</p>
            {handoffState.supply ? (
              <div className="v2-handoff-supply">
                <em>✦ 已装载上关战果补给</em>
                <strong>
                  {handoffState.supply.title} · {handoffState.supply.badgeText}
                </strong>
              </div>
            ) : null}
            <div className={`v2-handoff-timer-row ${handoffCountdownPaused ? 'is-paused' : ''}`} role="status">
              <strong>{handoffCountdownPaused ? '已暂停倒计时' : `${handoffSecondsLeft} 秒后自动切入`}</strong>
              <span>{handoffCountdownPaused ? '请手动点击下方按钮进入' : '轻点屏幕暂停倒计时'}</span>
            </div>
            <div className={`v2-handoff-bar ${handoffCountdownPaused ? 'is-paused' : ''}`} aria-hidden="true">
              <i />
            </div>
            <button
              type="button"
              className="v2-primary-btn"
              onClick={(e) => {
                e.stopPropagation?.();
                deployHandoff(handoffState, e.nativeEvent);
              }}
            >
              立即切入 {STAGE_MAP[handoffState.toStageId].code} →
            </button>
            <button
              type="button"
              className="v2-secondary-btn"
              onClick={(e) => {
                e.stopPropagation?.();
                handleReturnToHub();
              }}
            >
              返回中枢
            </button>
          </div>
        </div>
      ) : null}

      {/* 连点品牌 Logo 7 次激活的实时 FPS/DrawCalls 浮标与新一代 4-Tab Debug 控制台 */}
      <V2DebugOverlay
        onHome={() => {
          setDebugEnabled(false);
          setShowFps(false);
          setDrawerOpen(false);
          setDebugLazyBlocked(false);
          handleReturnToHome();
        }}
        onBlockingChange={setDebugLazyBlocked}
        debugEnabled={debugEnabled}
        showFps={showFps}
        drawerOpen={drawerOpen}
        metrics={metrics}
        renderOpts={renderOpts}
        hud={hud}
        activeStageId={hud?.stageId ?? save.selectedStageId}
        onToggleDebugEnabled={() => changeDebugMode(!debugEnabled)}
        onToggleShowFps={() => setShowFps((prev) => !prev)}
        onToggleDrawer={() => setDrawerOpen((prev) => !prev)}
        onChangeRenderOpts={handleRenderOptsChange}
        onJumpStage={handleDebugJumpStage}
        onJumpStagePhase={handleDebugJumpStagePhase}
        onJumpOvercontrolRunPreview={handleStartDebugOvercontrolRunPreview}
        onJumpDailyPreview={handleDebugJumpDailyPreview}
        onJumpPhase={handleDebugJumpPhase}
        onJumpBeat={handleDebugJumpBeat}
        onSetWeapon={(weaponId) => gameRef.current?.debugSetWeapon(weaponId)}
        onSetBuild={(core, synergy) => gameRef.current?.debugSetBuild(core, synergy)}
        onSetTroops={(troops) => gameRef.current?.debugSetTroops(troops)}
        onSetAegis={(charges) => gameRef.current?.debugSetAegis(charges)}
        onSetOvercontrolCharge={(value) => gameRef.current?.debugSetOvercontrolCharge(value)}
        onTriggerOvercontrolBurst={() => gameRef.current?.debugTriggerOvercontrolBurst()}
        onToggleGodMode={(enabled) => gameRef.current?.setDebugGodMode(enabled)}
        onToggleDamageBoost={(enabled) => gameRef.current?.setDebugDamageBoost(enabled)}
        onGrantRelic={(relicId) => gameRef.current?.debugGrantRelic(relicId)}
        onToggleTargetedPatch={(patchId) => gameRef.current?.debugToggleTargetedPatch(patchId)}
        onTriggerDamageCase={(caseId) => gameRef.current?.debugTriggerDamageCase(caseId)}
        onSpawnEntity={(spawnId) => gameRef.current?.debugSpawnEntity(spawnId)}
        onSetTimeScale={(scale) => gameRef.current?.setDebugTimeScale(scale)}
        onTogglePause={(ev) => gameRef.current?.togglePause(ev)}
        onStepSingleTick={() => gameRef.current?.stepSingleDebugTick()}
        onCopyRepro={handleDebugCopyRepro}
        onRestart={handleDebugRestart}
        onReturnToHub={handleReturnToHub}
      />

      {/* 高层独立模态：404 战术档案与移动端主屏幕引导固定挂载在调度中枢与暂停页之后且 z-index 最高（P1-09） */}
      {archiveModalTab ? (
        <TacticalArchiveModal
          initialTab={archiveModalTab}
          completedDrills={completedDrills}
          onStartDrill={handleStartTrainingDrill}
          onClose={() => setArchiveModalTab(null)}
          manageReturnFocusExternally
        />
      ) : null}

      {installGuideMode ? (
        <MobileInstallGuideModal
          mode={installGuideMode}
          onClose={() => setInstallGuideMode(null)}
          manageReturnFocusExternally
        />
      ) : null}

      {status === 'playing' && hud && !plaque && !hud.boss?.masterSwitch?.active ? (
        hud.overcontrolBurstTimer > 0 ? (
          <div className={`v2-overcontrol-gauge is-active ${showFps ? 'with-fps' : ''}`} aria-live="polite">
            <span className="v2-oc-badge">⚡ 越权超载 {hud.overcontrolBurstTimer.toFixed(1)}s · 全弹穿甲</span>
            <span className="v2-oc-track">
              <i
                style={{
                  transform: `scaleX(${Math.max(
                    0,
                    Math.min(1, hud.overcontrolBurstTimer / Math.max(0.1, hud.overcontrolBurstDuration)),
                  )})`,
                }}
              />
            </span>
          </div>
        ) : hud.overcontrolReady ? (
          <button
            type="button"
            className={`v2-overcontrol-gauge is-ready ${showFps ? 'with-fps' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => gameRef.current?.triggerOvercontrolBurst(e.nativeEvent)}
          >
            <span className="v2-oc-arrow" aria-hidden="true">▲</span>
            <span className="v2-oc-badge">上滑爆发 · 越权超载就绪</span>
          </button>
        ) : (
          <div className={`v2-overcontrol-gauge is-charging ${showFps ? 'with-fps' : ''}`} aria-hidden="true">
            <span className="v2-oc-label">越权</span>
            <span className="v2-oc-track">
              <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, hud.overcontrolCharge / 100))})` }} />
            </span>
            <span className="v2-oc-pct">{Math.floor(hud.overcontrolCharge)}%</span>
          </div>
        )
      ) : null}

      {status === 'playing' ? (
        <footer className={`v2-bottom-cue ${showFps ? 'with-fps' : ''}`} aria-hidden="true">
          <span className="v2-chevrons left">‹</span>
          <span className="v2-cue-label">
            {(hud?.dashReadyRatio ?? 1) >= 0.99 ? '电弧就绪' : '电弧充能中'}
          </span>
          <span className="v2-dash-meter">
            <i style={{ width: `${Math.round((hud?.dashReadyRatio ?? 1) * 100)}%` }} />
          </span>
          <span className="v2-chevrons right">›</span>
        </footer>
      ) : null}
    </div>
  );
}
