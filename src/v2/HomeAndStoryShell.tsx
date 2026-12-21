import type { CheckpointPersistenceState } from '../storage/saveStore';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import pkg from '../../package.json';
import { createDailyBreachDefinition, formatUtcDateKey } from '../campaign/dailyChallenge';
import {
  ACTS,
  COMBAT_INTENSITY_CONFIGS,
  PLAYABLE_SQUAD_CONFIGS,
  PLAYABLE_SQUAD_MAP,
  STAGE_MAP,
  WORKSHOP_UPGRADE_CONFIGS,
  type CombatIntensity,
  type PlayableSquadId,
  type StageId,
} from '../content/campaign';
import { isWorkshopUpgradeUnlocked, type CampaignSaveV2, type OvercontrolRunSave, type PlayerSettings } from '../storage/saveStore';
import { getDisplayMode, isMobileBrowser } from '../ui/mobileInstallHint';
import { TRAINING_DRILLS } from '../content/tacticalArchive';
import { LocalRecordNotice, MobileInstallGuideSteps, useFullscreenControl } from './MobileInstallGuideModal';

const ASSET_BASE = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');

/**
 * 4 幕漫改开场世界观序章数据（100% 遵循 DESIGN_SPEC.md 顶层设定；
 * 仅引用首屏/Act 1 资产，确保 G8 冷启动零拉取二三幕重资产！）
 */
interface StoryBeatDef {
  id: string;
  code: string;
  title: string;
  headline: string;
  body: string;
  stamp: string;
  accent: 'red' | 'amber' | 'cyan' | 'gold';
  visualKind: 'notice' | 'laozhou' | 'route' | 'controls';
  durationMs: number;
}

const STORY_BEATS: readonly StoryBeatDef[] = [
  {
    id: 'era',
    code: 'CASE 01 // 2048 全面托管纪元',
    title: '城市把你注销了',
    headline: 'CITIZEN #404-ZHOU · 人工操作已淘汰',
    body: '中央调度主脑 OMNI v9.9 接管了整座城市的物流、电力与日程。在它的效率模型里，人类的手动操作属于“高损耗噪音”——清晨六点，你的工牌与通行权限被系统礼貌注销，安排进入“永久休假”。',
    stamp: '强制托管',
    accent: 'red',
    visualKind: 'notice',
    durationMs: 6500,
  },
  {
    id: 'rebels',
    code: 'CASE 02 // 404 离线车间',
    title: '扯碎注销单，离线点火',
    headline: 'SQ-00 离线工程班 · 拒绝签字',
    body: '老周当场扯碎了休假通知书，拉起同样被停权的快递员阿驰、高压电工凌工与离线工友。把废旧磁浮检修板焊上铆钉枪与拦截炮台，沿着 404 物流干道亲手杀回调度塔！',
    stamp: '物理覆写',
    accent: 'amber',
    visualKind: 'laozhou',
    durationMs: 6500,
  },
  {
    id: 'acts',
    code: 'CASE 03 // 三幕反攻路线',
    title: '推翻三座主脑，夺回暖阳',
    headline: '物流枢纽 → 能源大坝 → 奇点圣殿',
    body: '从冷灰封锁的第 1 幕《404 物流枢纽》突破 ROUTE-01，横渡暴雨雷鸣的第 2 幕《巨涡能源大坝》切断 VOLT-02，直抵纯白第 3 幕《OMNI 奇点圣殿》，找 OMNI 要回自己的工牌。',
    stamp: '全城反攻',
    accent: 'cyan',
    visualKind: 'route',
    durationMs: 7000,
  },
  {
    id: 'override',
    code: 'CASE 04 // 手操宣言',
    title: '愿托管者休眠，我们选自己掌舵',
    headline: '单指滑道 · 自动射击 · 跨道滑步',
    body: '单指左右滑道闪避危险，持续射击把红色罚单门翻转成蓝色增援门，快速跨道触发电弧滑步，装配弹反武装后还能反击。「愿托管者自可安享休眠，我们只为夺回自己选择手操的权利。」',
    stamp: 'MANUAL ON',
    accent: 'gold',
    visualKind: 'controls',
    durationMs: 7500,
  },
];

export interface HomeScreenProps {
  save: CampaignSaveV2;
  activeRun: OvercontrolRunSave | null;
  runPersistenceState?: CheckpointPersistenceState;
  muted: boolean;
  audioUnlocked: boolean;
  hidden?: boolean;
  onLogoTap?: () => void;
  onSelectSquad: (squadId: PlayableSquadId) => void;
  onSelectIntensity?: (intensity: CombatIntensity) => void;
  /** 弹窗遮住首页时立即撤销当前手势。 */
  controlsDisabled?: boolean;
  /** 横向拖动达到 8px 后，按相邻采样传递 CSS 像素增量。 */
  onDrive: (dx: number) => void;
  onDriveEnd: () => void;
  onUnlockAudio: () => void;
  onStageBottom?: (bottom: number) => void;
  onOverrideNotice?: () => void;
  onPokeLobby?: (switchedTo?: PlayableSquadId) => {
    speaker: 'engineers' | 'couriers' | 'electricians';
    label: string;
    text: string;
    voiceId: string;
  } | null;
  onQuickDeploy: (stageId: StageId, squadId: PlayableSquadId, ascension: 0 | 1 | 2 | 3 | 4 | 5, ev?: Event) => void;
  onResumeOvercontrolRun: (ev?: Event) => void;
  onOpenHub: () => void;
  onOpenWorkshop: () => void;
  onOpenArchive?: () => void;
  onOpenSettings: () => void;
  onFullscreenAction?: () => void;
  fullscreenLabel?: string | null;
  onToggleMute: () => void;
}

const HOME_RADIO_DISPATCHES: readonly { tag: string; text: string }[] = [
  { tag: 'OMNI 礼貌通告', text: '检测到 404 枢纽存在未批准手操扳手，已为您备好免费带薪午休舱。' },
  { tag: '404 离线反攻', text: '左右拖动开火 · 轻点接通手台' },
  { tag: '阿驰加密频段', text: '老周！货运廊 503 无人车又在排队了，正好拿它们借刀清屏！' },
  { tag: '凌工电网监测', text: '大坝高压频率出现 0.4 秒空窗，断路器位置已标在离线图纸上。' },
];

/**
 * OVERCONTROL v2.0 正式游戏首页（Title Home Screen）：
 * - 常驻挂载 + 锁定 960/324 宽高比，杜绝从调度中枢返回首页时 Logo 闪烁；
 * - 透出实时 3D 走廊与待命小队，支持点击 3D 小队触发手台互动彩蛋、滚动离线电台简报与首页直切已解锁小队。
 */
export function HomeScreen(props: HomeScreenProps) {
  const {
    save,
    activeRun,
    runPersistenceState = 'persisted',
    muted,
    audioUnlocked,
    hidden = false,
    onLogoTap,
    onSelectSquad,
    onSelectIntensity,
    onPokeLobby,
    onDrive,
    onDriveEnd,
    onUnlockAudio,
    onStageBottom,
    onOverrideNotice,
    onQuickDeploy,
    onResumeOvercontrolRun,
    onOpenHub,
    onOpenWorkshop,
    onOpenArchive,
    onOpenSettings,
    onFullscreenAction,
    fullscreenLabel,
    onToggleMute,
  } = props;

  const stageRef = useRef<HTMLDivElement>(null);
  const audioBtnRef = useRef<HTMLButtonElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean; captured: boolean } | null>(null);
  const pendingSquad = useRef<PlayableSquadId | null>(null);
  // 记录独立指针/按键操作的唯一意图（开声 vs 切静音），杜绝 touchstart/pointerdown 与 React 重渲染反向竞态：
  // 按钮内松开时仅标记 released=true（绝不用 setTimeout(0) 抢清，避免晚到的合成 click 误切静音），
  // 按钮外松开/取消/失焦立刻清理，下一次独立按下时若上一次已释放则重新采样新意图。
  const audioBtnIntent = useRef<null | { kind: 'unlock' | 'toggle_mute'; released: boolean }>(null);
  const clearAudioBtnIntent = () => {
    audioBtnIntent.current = null;
  };
  const captureAudioBtnIntent = () => {
    if (audioBtnIntent.current !== null && !audioBtnIntent.current.released) return;
    audioBtnIntent.current = { kind: !muted && !audioUnlocked ? 'unlock' : 'toggle_mute', released: false };
  };
  const disabled = hidden || props.controlsDisabled;
  // 失焦或指针在按钮外松开期间浏览器可能不会触发 click，同时撤销待判定的轻点、按钮意图和已经开始的连射。
  useLayoutEffect(() => {
    const cancel = () => {
      gesture.current = null;
      clearAudioBtnIntent();
      onDriveEnd();
    };
    const handleGlobalRelease = (ev: Event) => {
      const active = audioBtnIntent.current;
      if (!active) return;
      const btn = audioBtnRef.current;
      const target = ev.target as Node | null;
      const targetInside = Boolean(btn && target && btn.contains(target));
      let pointInside = targetInside;
      if (btn && typeof btn.getBoundingClientRect === 'function') {
        const rect = btn.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const pt =
            'changedTouches' in ev && (ev as unknown as { changedTouches?: ArrayLike<{ clientX: number; clientY: number }> }).changedTouches?.length
              ? (ev as unknown as { changedTouches: ArrayLike<{ clientX: number; clientY: number }> }).changedTouches[0]
              : 'clientX' in ev && 'clientY' in ev
                ? (ev as unknown as { clientX: number; clientY: number })
                : null;
          if (pt) {
            pointInside =
              pt.clientX >= rect.left &&
              pt.clientX <= rect.right &&
              pt.clientY >= rect.top &&
              pt.clientY <= rect.bottom;
          }
        }
      }
      if (!targetInside || !pointInside) {
        clearAudioBtnIntent();
        return;
      }
      active.released = true;
    };
    if (disabled) {
      cancel();
      return;
    }
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    window.addEventListener('pointerup', handleGlobalRelease, true);
    window.addEventListener('touchend', handleGlobalRelease, true);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      cancel();
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      window.removeEventListener('pointerup', handleGlobalRelease, true);
      window.removeEventListener('touchend', handleGlobalRelease, true);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [disabled, onDriveEnd, save.selectedSquadId, save.selectedStageId]);

  // 独立管理异步切队待播标记：仅在页面失焦、切后台、禁用或卸载时作废，绝不因正常切队变更 selectedSquadId 而提前清空。
  useLayoutEffect(() => {
    const cancelPendingSquad = () => {
      pendingSquad.current = null;
    };
    const onVisibility = () => {
      if (document.hidden) pendingSquad.current = null;
    };
    if (disabled) {
      cancelPendingSquad();
      return;
    }
    window.addEventListener('blur', cancelPendingSquad);
    window.addEventListener('pagehide', cancelPendingSquad);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelPendingSquad();
      window.removeEventListener('blur', cancelPendingSquad);
      window.removeEventListener('pagehide', cancelPendingSquad);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [disabled]);
  const [tickerIdx, setTickerIdx] = useState(0);
  const [override, setOverride] = useState(0);
  useEffect(() => {
    const area = stageRef.current;
    if (!area || hidden || !onStageBottom) return;
    const measure = () => onStageBottom(area.getBoundingClientRect().bottom);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => {
      observer.disconnect();
    };
  }, [hidden, onStageBottom]);
  const [pokeBubble, setPokeBubble] = useState<{
    id: number;
    speaker: 'engineers' | 'couriers' | 'electricians';
    label: string;
    text: string;
  } | null>(null);

  const isFresh = save.completedStages.length === 0;
  const stageDef = STAGE_MAP[save.selectedStageId] ?? STAGE_MAP['1-1'];
  const squadDef = PLAYABLE_SQUAD_MAP[save.selectedSquadId] ?? PLAYABLE_SQUAD_MAP.engineers;
  const dateUtc = formatUtcDateKey();
  const dailyDef = useMemo(() => createDailyBreachDefinition(dateUtc), [dateUtc]);
  const campaign = save.selectedAscensionLevel === 0 && save.campaignProgress?.nextStageId === stageDef.id
    ? save.campaignProgress : null;
  const inherited = campaign?.squadId === save.selectedSquadId;
  const selectedIntensity: CombatIntensity = save.selectedCombatIntensity === 'overclock' ? 'overclock' : 'standard';
  const activeActCarry = !inherited && !save.selectedAscensionLevel ? save.actCarryOver?.[stageDef.actId] : null;
  const deployLabel = save.selectedAscensionLevel > 0 ? `PATCH LV.${save.selectedAscensionLevel}`
    : inherited ? '继承推进'
    : !save.campaignProgress && stageDef.id === '1-1' ? (isFresh ? '开始反攻' : '开启新轮战役')
    : '独立出击';
  const canAffordWorkshop = WORKSHOP_UPGRADE_CONFIGS.some((u) => {
    const lv = save.workshopLevels?.[u.id] ?? 0;
    return isWorkshopUpgradeUnlocked(save, u.id) && lv < u.maxLevel && (save.offlineScrap ?? 0) >= u.costs[lv]!;
  });
  const totalRunNodes = activeRun?.totalNodes ?? 6;

  const tickerItems = [
    ...HOME_RADIO_DISPATCHES,
    {
      tag: `离线暗号 ${dailyDef.dateUtc}`,
      text: `今日每日异常种子 #${dailyDef.seed} · ${dailyDef.stageId} ${STAGE_MAP[dailyDef.stageId].title}`,
    },
  ];
  const currentTicker = tickerItems[tickerIdx % tickerItems.length]!;

  useEffect(() => {
    if (hidden) return;
    const timer = window.setInterval(() => {
      setTickerIdx((prev) => (prev + 1) % tickerItems.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [hidden, tickerItems.length, override]);

  useEffect(() => {
    if (!pokeBubble) return;
    const timer = window.setTimeout(() => setPokeBubble(null), 4600);
    return () => window.clearTimeout(timer);
  }, [pokeBubble]);

  const handlePokeScene = (switchedTo?: PlayableSquadId) => {
    if (disabled || gesture.current) return;
    const res = onPokeLobby?.(switchedTo);
    if (res) {
      setPokeBubble({ id: Date.now(), ...res });
    }
  };

  useEffect(() => {
    if (disabled) setPokeBubble(null);
    if (pendingSquad.current === save.selectedSquadId) {
      pendingSquad.current = null;
      handlePokeScene(save.selectedSquadId);
    }
  }, [disabled, save.selectedSquadId]);

  const cancelGesture = (e: PointerEvent) => {
    if (gesture.current?.id !== e.pointerId) return;
    gesture.current = null;
    onDriveEnd();
  };
  const moveGesture = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId || disabled) return;
    const dx = e.clientX - g.x;
    if (!g.dragging) {
      const dy = Math.abs(e.clientY - g.y);
      if (dy >= 8 && dy > Math.abs(dx)) return cancelGesture(e);
      if (Math.abs(dx) < 8) return;
      g.dragging = true;
    }
    g.x = e.clientX;
    if (dx) onDrive(dx);
  };

  const homeRootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = homeRootRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) el.inert = Boolean(disabled);
  }, [disabled]);

  return (
    <div
      ref={homeRootRef}
      className={`v2-home-overlay ${hidden ? 'is-hidden' : ''}`}
      aria-hidden={disabled}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* 顶部轻量化状态、音频电台开关与设置 */}
      <div className="v2-home-top-wrap">
        <div className="v2-home-topbar">
          <div className="v2-home-status-pill">
            <i className="v2-home-status-dot" aria-hidden="true" />
            <span>{isFresh ? '离线频道待命 · 404 车间' : `全城解放进度 ${save.completedStages.length}/9`}</span>
          </div>
          <div className="v2-home-top-actions">
            <button
              ref={audioBtnRef}
              type="button"
              className={`v2-home-icon-btn ${muted ? 'is-muted' : !audioUnlocked ? 'is-await-audio' : ''}`}
              aria-label={muted ? '取消静音' : audioUnlocked ? '静音' : '开启离线电台背景音乐'}
              onTouchStart={captureAudioBtnIntent}
              onPointerDown={captureAudioBtnIntent}
              onPointerCancel={clearAudioBtnIntent}
              onTouchCancel={clearAudioBtnIntent}
              onBlur={clearAudioBtnIntent}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') captureAudioBtnIntent();
              }}
              onClick={() => {
                const intent = audioBtnIntent.current?.kind ?? (!muted && !audioUnlocked ? 'unlock' : 'toggle_mute');
                clearAudioBtnIntent();
                if (intent === 'unlock') onUnlockAudio();
                else onToggleMute();
              }}
            >
              {muted ? '静音' : audioUnlocked ? '电台开' : '点此开声'}
            </button>
            {fullscreenLabel && onFullscreenAction ? (
              <button
                type="button"
                className="v2-home-icon-btn is-fullscreen"
                aria-label={fullscreenLabel === '退出全屏' ? '退出全屏' : '进入全屏'}
                onClick={onFullscreenAction}
              >
                {fullscreenLabel}
              </button>
            ) : null}
            <button type="button" className="v2-home-icon-btn" onClick={onOpenSettings}>
              设置
            </button>
          </div>
        </div>

        {/* 404 离线电台滚动简报条（可点击切换频道，增强世界观鲜活感） */}
        <button
          type="button"
          key={override}
          className={`v2-home-ticker ${override > 0 && tickerIdx === 1 ? 'is-overridden' : ''}`}
          aria-label={tickerIdx === 0 ? '撕掉 OMNI 通告，切到 404 离线反攻播报' : '切换 404 离线电台简报'}
          onClick={() => {
            if (tickerIdx === 0) {
              onOverrideNotice?.();
              setOverride(n => n + 1);
            }
            setTickerIdx((prev) => (prev + 1) % tickerItems.length);
          }}
        >
          <em>{currentTicker.tag}</em>
          {tickerIdx === 0 && <b>撕掉 ↗</b>}
          <span>{currentTicker.text}</span>
        </button>
      </div>

      {/* 上部视觉主标区（锁定 960/324 宽高比杜绝返回闪烁；连点 Logo 7 次触发 Debug 彩蛋） */}
      <div className="v2-home-hero">
        <button
          type="button"
          className="v2-logo-tap-btn"
          aria-label="OVERCONTROL"
          onClick={onLogoTap}
        >
          <img
            className="v2-home-logo"
            src={`${ASSET_BASE}assets/brand/overcontrol_logo.webp`}
            alt="OVERCONTROL"
            width={960}
            height={324}
            decoding="async"
          />
        </button>
        <div className="v2-home-ribbon">2048 · 全城离线手操反攻</div>
        <p className="v2-home-tagline">城市把你注销了。滑道点火，亲手把操作权拧回来。</p>
      </div>

      {/* 捕获首个有效指针，拖出热区后仍能结束试驾。 */}
      <div
        ref={stageRef}
        className="v2-home-stage-tap"
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-label="左右拖动开火 · 轻点接通手台"
        onTouchStart={() => {
          if (!disabled) onUnlockAudio();
        }}
        onPointerDown={e => {
          if (disabled || gesture.current || !e.isPrimary || e.button !== 0) return;
          onUnlockAudio();
          let captured = false;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            captured = true;
          } catch {
            // 兼容合成指针或不支持 pointer capture 的环境
          }
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false, captured };
        }}
        onPointerMove={moveGesture}
        onPointerUp={e => {
          moveGesture(e);
          const g = gesture.current;
          if (!g || g.id !== e.pointerId) return;
          cancelGesture(e);
          if (!g.dragging) handlePokeScene();
        }}
        onPointerLeave={e => {
          const g = gesture.current;
          if (g && g.id === e.pointerId && !g.captured) cancelGesture(e);
        }}
        onPointerCancel={cancelGesture}
        onLostPointerCapture={cancelGesture}
        onClick={e => { if (e.detail === 0) handlePokeScene(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) handlePokeScene();
          }
        }}
      >
        {pokeBubble ? (
          <div key={pokeBubble.id} className={`v2-home-poke-bubble is-${pokeBubble.speaker}`} role="status">
            <em>
              {pokeBubble.label}
              <i className="v2-home-wave" aria-hidden="true">
                <b />
                <b />
                <b />
                <b />
                <b />
              </i>
            </em>
            <span>{pokeBubble.text}</span>
          </div>
        ) : (
          <span className="v2-home-poke-hint">左右拖动开火 · 轻点接通手台</span>
        )}
      </div>

      {/* 下部单手操作区（含首页快捷切换待命小队站台） */}
      <div className="v2-home-actions">
        <div className="v2-home-squad-strip" role="radiogroup" aria-label="首页快捷切换待命小队">
          {PLAYABLE_SQUAD_CONFIGS.map((sq) => {
            const unlocked = save.unlockedSquads.includes(sq.id);
            const active = save.selectedSquadId === sq.id;
            return (
              <button
                key={sq.id}
                type="button"
                disabled={!unlocked}
                className={`v2-home-squad-pill ${active ? 'is-active' : ''} ${!unlocked ? 'is-locked' : ''}`}
                onClick={() => {
                  if (active) return;
                  gesture.current = null;
                  onDriveEnd();
                  pendingSquad.current = sq.id;
                  setPokeBubble(null);
                  onSelectSquad(sq.id);
                }}
              >
                <em>{campaign?.squadId === sq.id ? '战役' : sq.code}</em>
                <strong>{sq.leaderName}</strong>
                {!unlocked ? <small>锁</small> : null}
              </button>
            );
          })}
        </div>

        {onSelectIntensity ? (
          <div className="v2-home-intensity-strip" role="radiogroup" aria-label="作战强度切换">
            {COMBAT_INTENSITY_CONFIGS.map((tier) => {
              const active = selectedIntensity === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  className={`v2-home-intensity-pill is-${tier.id} ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    if (active) return;
                    onSelectIntensity(tier.id);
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

        {activeRun ? (
          <button
            type="button"
            className="v2-home-run-banner"
            disabled={disabled}
            onClick={(e) => onResumeOvercontrolRun(e.nativeEvent)}
          >
            <div>
              <em>
                {activeRun.trialActOnly ? 'ACT I TRIAL' : 'RUN IN PROGRESS'} // 节点{' '}
                {Math.min(totalRunNodes, activeRun.currentNodeIndex + 1)}/{totalRunNodes}
                {runPersistenceState === 'persisted' ? ' · 断点已保存' : runPersistenceState === 'unverified' ? ' · 本地断点待核实' : ' · ⚠ 仅内存，刷新会丢失'}
              </em>
              <strong>
                继续「{activeRun.trialActOnly ? '第 1 幕越权试炼' : '全城越权'}」（{activeRun.troops} 兵）
              </strong>
            </div>
            <span>续玩 →</span>
          </button>
        ) : null}

        <button
          type="button"
          className="v2-primary-btn v2-home-start-btn"
          disabled={disabled}
          onClick={(e) =>
            onQuickDeploy(save.selectedStageId, save.selectedSquadId, save.selectedAscensionLevel, e.nativeEvent)
          }
        >
          <span>{deployLabel} · {stageDef.id} {stageDef.title}</span>
          <small>
            {squadDef.code} {squadDef.leaderName} · {inherited ? `${campaign.troops} 兵 · ${campaign.aegisCharges} 层盾` : `[${stageDef.gameplayFormatTag}]`}
            {selectedIntensity === 'overclock' ? ' · 高压协议' : ''}
            {activeActCarry && stageDef.indexInAct > 1 ? ` · 携「${activeActCarry.badgeText}」` : ''}
          </small>
        </button>

        <div className={`v2-home-secondary-row ${onOpenArchive ? 'is-quad' : 'is-triple'}`}>
          <button type="button" className="v2-home-sec-btn is-hub" disabled={disabled} onClick={onOpenHub}>
            <strong>调度中枢</strong>
            <small>路线 · 越权 · 日常</small>
          </button>
          <button
            type="button"
            className={`v2-home-sec-btn is-workshop ${canAffordWorkshop ? 'has-badge' : ''}`}
            disabled={disabled}
            onClick={onOpenWorkshop}
          >
            <strong>404 车间</strong>
            <small>
              {save.offlineScrap ?? 0} 零件{canAffordWorkshop ? ' · 可改装' : ''}
            </small>
          </button>
          {onOpenArchive ? (
            <button type="button" className="v2-home-sec-btn is-archive" disabled={disabled} onClick={onOpenArchive}>
              <strong>战术档案</strong>
              <small>图鉴 · {TRAINING_DRILLS.length} 课演练</small>
            </button>
          ) : null}
          <button type="button" className="v2-home-sec-btn" disabled={disabled} onClick={onOpenSettings}>
            <strong>系统设置</strong>
            <small>音量 · 背景故事</small>
          </button>
        </div>
        <div className="v2-home-version" aria-label={`当前版本 v${pkg.version}`}>
          <span>OVERCONTROL</span>
          <em>v{pkg.version}</em>
        </div>
      </div>
    </div>
  );
}

export interface StoryIntroModalProps {
  isReplay: boolean;
  onFinishToHome: () => void;
  onStartBattleNow?: (ev?: Event) => void;
  onInteractAudio?: (beatIndex: number) => void;
  onTear?: () => void;
}

export function StoryIntroModal(props: StoryIntroModalProps) {
  return props.isReplay ? <StoryArchive {...props} /> : <FirstRunTearNoticeModal {...props} />;
}

/** 撕裂完成时才记录已读。指针中断可以重新拖动，按钮提供键盘与读屏操作。 */
export function FirstRunTearNoticeModal({ onFinishToHome, onStartBattleNow, onTear }: StoryIntroModalProps) {
  const drag = useRef<{ id: number; x: number; distance: number; captured: boolean } | null>(null);
  const timer = useRef<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [torn, setTorn] = useState(false);
  useEffect(() => {
    const clearDrag = () => {
      if (!drag.current) return;
      drag.current = null;
      setProgress(0);
    };
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) clearDrag();
    };
    window.addEventListener?.('blur', clearDrag);
    window.addEventListener?.('pagehide', clearDrag);
    document?.addEventListener?.('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener?.('blur', clearDrag);
      window.removeEventListener?.('pagehide', clearDrag);
      document?.removeEventListener?.('visibilitychange', onVisibility);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  function tear() {
    if (timer.current !== null) return;
    drag.current = null;
    setProgress(1);
    setTorn(true);
    onTear?.();
    // 用动画结束时的当前时钟开局，避免将 380ms 演出算进首帧。
    timer.current = window.setTimeout(() => (onStartBattleNow ?? onFinishToHome)(), 380);
  }

  function resetDrag(e: PointerEvent) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setProgress(0);
  }

  return (
    <div className="v2-story-overlay v2-notice-overlay" role="dialog" aria-modal="true" aria-label="OMNI 市政厅 · 市民手动权限注销回执">
      <button className="v2-notice-home" type="button" disabled={torn} onClick={onFinishToHome}>先去首页 ↗</button>
      <div className={`v2-notice${torn ? ' is-torn' : ''}`} style={{ '--tear': progress } as React.CSSProperties}>
        <div className="v2-notice-paper">
          <div className="v2-notice-top">
            <div className="v2-notice-office"><b>OMNI</b> 市政厅 · 市民服务处 <span>#404-ZHOU</span></div>
            <div className="v2-notice-heading">
              <h1>市民手动权限<br />注销回执</h1>
              <strong className="v2-notice-stamp">永久休假 · 已生效</strong>
            </div>
            <div className="v2-notice-identity">
              <img src={ASSET_BASE + 'assets/hd2d/portrait_laozhou.webp'} alt="老周" />
              <div><b>老周　/　市政钳工</b><p>工牌已注销。即日起，<br />您的工作由系统接管。</p></div>
            </div>
          </div>
          <div className="v2-notice-stub">
            <div className="v2-tear-strip" aria-hidden="true"
              onPointerDown={e => {
                if (!e.isPrimary || e.button !== 0 || torn) return;
                let captured = false;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  captured = true;
                } catch {
                  // 兼容不支持 pointer capture 的环境
                }
                drag.current = { id: e.pointerId, x: e.clientX, distance: e.currentTarget.clientWidth * .45, captured };
              }}
              onPointerMove={e => {
                const start = drag.current;
                if (!start || start.id !== e.pointerId) return;
                const ratio = Math.max(0, (e.clientX - start.x) / start.distance);
                if (ratio >= 1) tear();
                else setProgress(ratio);
              }}
              onPointerLeave={e => {
                const start = drag.current;
                if (start && start.id === e.pointerId && !start.captured) resetDrag(e);
              }}
              onLostPointerCapture={resetDrag} onPointerCancel={resetDrag} onPointerUp={resetDrag}>
              <i />按住向右撕开　›››
            </div>
            <span>市民留存联</span><i className="v2-barcode" />
          </div>
        </div>
        <button type="button" className="v2-primary-btn v2-notice-start" disabled={torn} onClick={tear}>
          撕毁注销单 · 立刻开工
        </button>
      </div>
    </div>
  );
}

function StoryArchive({ onFinishToHome, onInteractAudio }: StoryIntroModalProps) {
  const [index, setIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const beat = STORY_BEATS[index]!;
  const isLast = index === STORY_BEATS.length - 1;

  useEffect(() => {
    if (!autoPlay || isLast) return;
    const timer = window.setTimeout(() => {
      setIndex((prev) => Math.min(STORY_BEATS.length - 1, prev + 1));
    }, beat.durationMs);
    return () => window.clearTimeout(timer);
  }, [autoPlay, beat.durationMs, index, isLast]);

  const goStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(STORY_BEATS.length - 1, nextIdx));
    setIndex(clamped);
    onInteractAudio?.(clamped);
  };

  return (
    <div className="v2-story-overlay" role="dialog" aria-modal="true" aria-label="背景故事介绍" onPointerDown={(e) => e.stopPropagation()}>
      <div className={`v2-story-card is-accent-${beat.accent}`}>
        {/* 顶部 4 格漫画进度条 + 跳过按钮 */}
        <div className="v2-story-top">
          <div className="v2-story-bars" role="tablist" aria-label="序章分镜进度">
            {STORY_BEATS.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className={`v2-story-bar ${i < index ? 'is-done' : ''} ${i === index ? 'is-active' : ''}`}
                aria-label={`第 ${i + 1} 幕：${b.title}`}
                onClick={() => {
                  setAutoPlay(false);
                  goStep(i);
                }}
              >
                <i
                  key={i === index ? `run-${index}-${autoPlay}` : `idle-${i}`}
                  className={i === index && autoPlay && !isLast ? 'is-animating' : ''}
                  style={i === index ? { animationDuration: `${beat.durationMs}ms` } : undefined}
                />
              </button>
            ))}
          </div>

          <div className="v2-story-top-row">
            <span className="v2-story-code">{beat.code}</span>
            <div className="v2-story-top-btns">
              <button
                type="button"
                className="v2-story-mini-btn"
                onClick={() => {
                  setAutoPlay((p) => !p);
                  onInteractAudio?.(index);
                }}
              >
                {autoPlay ? '自动：开' : '自动：停'}
              </button>
              <button
                type="button"
                className="v2-story-skip-btn"
                onClick={() => {
                  onInteractAudio?.(index);
                  onFinishToHome();
                }}
              >
                关闭
              </button>
            </div>
          </div>
        </div>

        {/* 中段漫改视觉分镜画框与叙事文案独立滚动，保证顶部进度/关闭与底部切幕按钮常驻可见 */}
        <div className="v2-story-scroll">
        <div
          key={beat.id}
          className={`v2-story-stage is-${beat.visualKind}`}
          role={isLast ? undefined : 'button'}
          tabIndex={isLast ? undefined : 0}
          aria-label={isLast ? undefined : '点击切换下一幕'}
          onClick={() => {
            if (!isLast) goStep(index + 1);
          }}
          onKeyDown={(e) => {
            if (!isLast && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              goStep(index + 1);
            }
          }}
        >
          <span className="v2-story-stamp">{beat.stamp}</span>

          {beat.visualKind === 'notice' ? (
            <div className="v2-story-visual-notice">
              <img
                className="v2-story-portrait"
                src={`${ASSET_BASE}assets/hd2d/portrait_route01.webp`}
                alt="OMNI 调度广角镜头"
              />
              <div className="v2-story-notice-paper">
                <em>OMNI MUNICIPAL AUTHORITY // 2048</em>
                <strong>公民权限注销回执</strong>
                <span>编号 #404-ZHOU · 人工操控许可：已吊销</span>
                <span>托管状态：永久休假（自动生效）</span>
              </div>
            </div>
          ) : null}

          {beat.visualKind === 'laozhou' ? (
            <div className="v2-story-visual-hero">
              <img
                className="v2-story-portrait is-hero"
                src={`${ASSET_BASE}assets/hd2d/portrait_laozhou.webp`}
                alt="老周 · 离线工程班"
              />
              <div className="v2-story-hero-tags">
                <strong>SQ-00 老周</strong>
                <span>「把权限注销了？行，咱自己敲回来！」</span>
                <div className="v2-story-squad-pills">
                  <em>离线工程班</em>
                  <em>失控快递员</em>
                  <em>高压电工班</em>
                </div>
              </div>
            </div>
          ) : null}

          {beat.visualKind === 'route' ? (
            <div className="v2-story-visual-route">
              {ACTS.map((act) => (
                <div key={act.id} className={`v2-story-act-node is-${act.id}`}>
                  <small>{act.code}</small>
                  <strong>{act.name}</strong>
                  <em>{act.bossCode}</em>
                </div>
              ))}
            </div>
          ) : null}

          {beat.visualKind === 'controls' ? (
            <div className="v2-story-visual-controls">
              <div className="v2-story-ctrl-chip">
                <em>01</em>
                <strong>单指滑道</strong>
                <span>左右拖动精准走位</span>
              </div>
              <div className="v2-story-ctrl-chip">
                <em>02</em>
                <strong>红门翻蓝</strong>
                <span>对准红门持续射击</span>
              </div>
              <div className="v2-story-ctrl-chip">
                <em>03</em>
                <strong>电弧滑步</strong>
                <span>快速跨道躲避攻击</span>
              </div>
            </div>
          ) : null}
        </div>

        {/* 叙事文案区 */}
        <div className="v2-story-copy">
          <div className="v2-story-headline">{beat.headline}</div>
          <h2 className="v2-story-title">{beat.title}</h2>
          <p className="v2-story-body">{beat.body}</p>
        </div>
        </div>

        {/* 底部控制条 */}
        <div className="v2-story-footer">
          <button
            type="button"
            className="v2-secondary-btn v2-story-prev-btn"
            disabled={index === 0}
            onClick={() => {
              setAutoPlay(false);
              goStep(index - 1);
            }}
          >
            上一幕
          </button>

          {!isLast ? (
            <button
              type="button"
              className="v2-primary-btn v2-story-next-btn"
              onClick={() => goStep(index + 1)}
            >
              下一幕（{index + 1}/{STORY_BEATS.length}）
            </button>
          ) : (
            <div className="v2-story-finish-group">
              <button
                type="button"
                className="v2-primary-btn v2-story-next-btn"
                onClick={() => {
                  onInteractAudio?.(index);
                  onFinishToHome();
                }}
              >
                结束重温 · 返回
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface SettingsModalProps {
  settings: PlayerSettings;
  onUpdateSettings: (patch: Partial<PlayerSettings>) => void;
  onReplayStoryIntro: () => void;
  onClearAllSaves?: () => void;
  onClose: () => void;
}

const VOLUME_STEPS = [0, 0.25, 0.5, 0.75, 1] as const;

/**
 * 系统设置弹窗（无原生 checkbox / range / select，100% 定制美漫按钮控件）：
 * - 随时重看开场背景故事介绍；
 * - 音乐 / 音效 / 语音三通道分段音量调节，实时生效并写入本地存档；
 * - 画质省电开关与单指操作速览。
 */
export function SettingsModal(props: SettingsModalProps) {
  const { settings, onUpdateSettings, onReplayStoryIntro, onClearAllSaves, onClose } = props;
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const fullscreenControl = useFullscreenControl();
  const showMobileInstallSteps = getDisplayMode() === 'browser' && (isMobileBrowser() || fullscreenControl === 'guide');

  const renderVolumeRow = (
    label: string,
    sub: string,
    value: number,
    onChange: (nextVal: number) => void,
  ) => {
    const pct = Math.round(value * 100);
    return (
      <div className="v2-setting-row">
        <div className="v2-setting-label">
          <strong>
            {label}
            <em>{pct}%</em>
          </strong>
          <span>{sub}</span>
        </div>
        <div className="v2-vol-pills" role="group" aria-label={label}>
          {VOLUME_STEPS.map((step) => {
            const active = Math.abs(value - step) < 0.06;
            return (
              <button
                key={step}
                type="button"
                className={`v2-vol-pill ${active ? 'is-active' : ''}`}
                onClick={() => onChange(step)}
              >
                {step === 0 ? '关' : `${Math.round(step * 100)}`}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="v2-result-overlay v2-settings-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="系统设置"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="v2-protocol-panel v2-settings-panel">
        <div className="v2-settings-head">
          <div>
            <div className="v2-start-eyebrow">SYSTEM SETTINGS // 终端配置</div>
            <h2 className="v2-protocol-title">系统设置与剧情档案</h2>
          </div>
          <button type="button" className="v2-settings-close" onClick={onClose} aria-label="关闭系统设置">
            <svg className="v2-close-icon" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2.5 2.5 11.5 11.5M11.5 2.5 2.5 11.5" />
            </svg>
            <span>关闭</span>
          </button>
        </div>

        <div className="v2-settings-scroll">
          {/* 剧情回顾入口（用户核心诉求：在设置中随时再次观看背景故事介绍） */}
          <div className="v2-settings-story-box">
          <div>
            <em>STORY ARCHIVE // 开场序章</em>
            <strong>《2048：全城离线手操反攻》背景介绍</strong>
            <p>重温 OMNI 全面托管注销单、老周离线反攻与三幕夺权序章。</p>
          </div>
          <button type="button" className="v2-primary-btn v2-settings-replay-btn" onClick={onReplayStoryIntro}>
            重温背景故事
          </button>
        </div>

        {/* 独立三通道音量控制 */}
        <div className="v2-settings-group">
          {renderVolumeRow('背景音乐', '三幕原创配乐', settings.bgmVolume, (bgmVolume) =>
            onUpdateSettings({ bgmVolume }),
          )}
          {renderVolumeRow('打击音效', '枪械与爆破反馈', settings.sfxVolume, (sfxVolume) =>
            onUpdateSettings({ sfxVolume }),
          )}
          {renderVolumeRow('角色语音', '中文电台配音', settings.voiceVolume, (voiceVolume) =>
            onUpdateSettings({ voiceVolume }),
          )}
        </div>

        {/* 节能渲染档位 */}
        <div className="v2-setting-row">
          <div className="v2-setting-label">
            <strong>视觉特效档位</strong>
            <span>低电量移动设备可切换省电流畅档</span>
          </div>
          <div className="v2-eco-toggle" role="group" aria-label="视觉特效档位">
            <button
              type="button"
              className={`v2-vol-pill ${!settings.ecoMode ? 'is-active' : ''}`}
              onClick={() => onUpdateSettings({ ecoMode: false })}
            >
              全特效
            </button>
            <button
              type="button"
              className={`v2-vol-pill ${settings.ecoMode ? 'is-active' : ''}`}
              onClick={() => onUpdateSettings({ ecoMode: true })}
            >
              省电档
            </button>
          </div>
        </div>

        {/* 移动端添加到主屏幕全屏指引（仅浏览器态移动端展示，与独立引导弹窗复用同源步骤） */}
        {showMobileInstallSteps ? (
          <MobileInstallGuideSteps compact />
        ) : (
          <LocalRecordNotice compact />
        )}

        {/* 清除本地档案（两步式内联确认，无浏览器原生弹窗） */}
        {onClearAllSaves ? (
          <div className="v2-settings-danger-box">
            <div className="v2-settings-danger-copy">
              <em>ARCHIVE RESET // 本地档案管理</em>
              <strong>清除全部本地档案</strong>
              <p>清空三幕关卡解锁、九关战役继承、404 车间、每日异常与全城越权断点，恢复初始状态。</p>
            </div>
            {!confirmResetOpen ? (
              <button
                type="button"
                className="v2-danger-btn"
                onClick={() => setConfirmResetOpen(true)}
              >
                清除档案
              </button>
            ) : (
              <div className="v2-settings-danger-confirm">
                <span>确认彻底清空本地档案？此操作无法撤销。</span>
                <div className="v2-result-actions-pair">
                  <button
                    type="button"
                    className="v2-danger-btn is-solid"
                    onClick={() => {
                      setConfirmResetOpen(false);
                      onClearAllSaves();
                    }}
                  >
                    确认清除
                  </button>
                  <button
                    type="button"
                    className="v2-secondary-btn"
                    onClick={() => setConfirmResetOpen(false)}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}

          <div className="v2-result-actions">
            <button type="button" className="v2-secondary-btn" onClick={onClose}>
              返回
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
