import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AudioEngine, type ActiveSubtitle } from './audio/AudioEngine';
import { BLUEPRINT_MAP, WEAPONS } from './content/blueprints';
import { DOMAIN_MAP, DOMAINS } from './content/domains';
import { SQUAD_MAP, SQUADS } from './content/squads';
import type { DomainId, SquadId, WeaponId } from './content/types';
import { OvercontrolSim } from './engine/simulation';
import type { RouteBranchId, SimSnapshot } from './engine/types';
import { BattleScene, type ActionBannerEvent, type FloatingDamagePop } from './renderer/BattleScene';
import { WorldMapScene } from './renderer/WorldMapScene';
import {
  LEGACY_DEV_STORAGE_KEY,
  createDefaultSave,
  loadSaveData,
  persistSaveData,
  type PlayerSettings,
  type SaveDataV1,
} from './storage/saveStore';
import { IndustrialSlider, IndustrialToggle } from './ui/Controls';
import { mountSafariChromeAnchors, syncSceneChrome } from './ui/sceneChrome';
import { useUpdateCheck } from './ui/useUpdateCheck';
import { APP_VERSION } from './version';

const LazyDebugLab = lazy(() => import('./ui/DebugLab').then((m) => ({ default: m.DebugLab })));

type ScreenMode = 'map' | 'battle';

export function App() {
  const [save, setSave] = useState<SaveDataV1>(() => loadSaveData(LEGACY_DEV_STORAGE_KEY));
  const [screen, setScreen] = useState<ScreenMode>('map');
  const [selectedDomainId, setSelectedDomainId] = useState<DomainId>('domain-01-logistics');
  const [showSettings, setShowSettings] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [paused, setPaused] = useState(false);
  const [subtitle, setSubtitle] = useState<ActiveSubtitle | null>(null);
  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [selectedBpId, setSelectedBpId] = useState<string>('');
  const [selectedRouteId, setSelectedRouteId] = useState<RouteBranchId | null>(null);
  const [packRipped, setPackRipped] = useState(false);
  const [ripAnimating, setRipAnimating] = useState(false);
  const [callout, setCallout] = useState<ActionBannerEvent | null>(null);
  const [damagePops, setDamagePops] = useState<FloatingDamagePop[]>([]);
  const [fps, setFps] = useState(60);
  const updateNotice = useUpdateCheck();

  const debugAllowed = useMemo(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('debug') === '1';
  }, []);
  const [debugOpen, setDebugOpen] = useState(debugAllowed);

  const mapMountRef = useRef<HTMLDivElement | null>(null);
  const battleMountRef = useRef<HTMLDivElement | null>(null);
  const chromeHostRef = useRef<HTMLDivElement | null>(null);
  const mapSceneRef = useRef<WorldMapScene | null>(null);
  const battleSceneRef = useRef<BattleScene | null>(null);
  const simRef = useRef<OvercontrolSim | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const pausedRef = useRef(false);
  const dragPointerId = useRef<number | null>(null);
  const lastDragClientX = useRef(0);
  const victoryRecordedRef = useRef(false);
  const calloutTimerRef = useRef(0);
  const ripTimerRef = useRef(0);

  pausedRef.current = paused;

  // 严格同步 iOS 26/27 Safari 上下系统栏与页面边色，彻底消除上下色块
  useLayoutEffect(() => {
    mountSafariChromeAnchors(chromeHostRef.current);
  }, []);

  useLayoutEffect(() => {
    syncSceneChrome(screen);
  }, [screen]);

  // 初始化母带级四层音频引擎
  useEffect(() => {
    const engine = new AudioEngine(save.settings, (sub) => setSubtitle(sub));
    audioRef.current = engine;
    const unlockOnce = () => engine.unlock();
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      window.clearTimeout(calloutTimerRef.current);
      window.clearTimeout(ripTimerRef.current);
      engine.dispose();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    audioRef.current?.updateSettings(save.settings);
    persistSaveData(save, LEGACY_DEV_STORAGE_KEY);
  }, [save]);

  // 挂载 3D 微缩世界沙盘主界面
  useEffect(() => {
    if (screen !== 'map' || !mapMountRef.current) return;
    audioRef.current?.setIntensity('map');
    const scene = new WorldMapScene(
      mapMountRef.current,
      {
        onSelectDomain: (id) => {
          audioRef.current?.playUiClick(false);
          setSelectedDomainId(id);
        },
      },
      save.settings.ecoMode,
    );
    scene.updateState(save.liberatedDomains, selectedDomainId);
    mapSceneRef.current = scene;
    return () => {
      scene.dispose();
      mapSceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, save.settings.ecoMode]);

  useEffect(() => {
    mapSceneRef.current?.updateState(save.liberatedDomains, selectedDomainId);
  }, [save.liberatedDomains, selectedDomainId]);

  const startBattle = useCallback((domainId: DomainId, squadId: SquadId) => {
    audioRef.current?.unlock();
    audioRef.current?.playUiClick(true);
    victoryRecordedRef.current = false;
    setPaused(false);
    setSelectedBpId('');
    setSelectedRouteId(null);
    setPackRipped(false);
    setRipAnimating(false);
    window.clearTimeout(ripTimerRef.current);
    setCallout(null);
    setDamagePops([]);

    const sim = new OvercontrolSim({ domainId, squadId });
    simRef.current = sim;
    setSnapshot(sim.getSnapshot());
    setSave((prev) => ({ ...prev, totalRuns: prev.totalRuns + 1 }));
    setScreen('battle');
  }, []);

  const handleLaunchFromMap = useCallback(() => {
    const domain = DOMAIN_MAP[selectedDomainId];
    if (!domain.implemented) return;
    audioRef.current?.unlock();
    audioRef.current?.playUiClick(true);
    if (mapSceneRef.current) {
      mapSceneRef.current.triggerDive(() => {
        startBattle(selectedDomainId, save.selectedSquadId);
      });
    } else {
      startBattle(selectedDomainId, save.selectedSquadId);
    }
  }, [selectedDomainId, save.selectedSquadId, startBattle]);

  // 挂载 3D 微缩战场与主循环
  useEffect(() => {
    if (screen !== 'battle' || !battleMountRef.current) return;
    const scene = new BattleScene(battleMountRef.current, save.settings.ecoMode, {
      onCallout: (banner) => {
        setCallout(banner);
        window.clearTimeout(calloutTimerRef.current);
        calloutTimerRef.current = window.setTimeout(() => {
          setCallout((curr) => (curr?.id === banner.id ? null : curr));
        }, 1250);
      },
      onDamagePop: (pop) => {
        setDamagePops((prev) => [...prev.slice(-7), pop]);
        window.setTimeout(() => {
          setDamagePops((prev) => prev.filter((item) => item.id !== pop.id));
        }, 560);
      },
    });
    battleSceneRef.current = scene;

    let rafId = 0;
    let lastTs = performance.now();
    let uiSyncAccum = 0;
    let fpsFrames = 0;
    let fpsAccum = 0;
    const keys = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.add('left');
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.add('right');
      if (e.key === 'Escape') setPaused((p) => !p);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.delete('left');
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.delete('right');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      fpsFrames += 1;
      fpsAccum += dt;
      if (fpsAccum >= 0.5) {
        setFps(fpsFrames / fpsAccum);
        fpsFrames = 0;
        fpsAccum = 0;
      }

      const sim = simRef.current;
      if (!sim) return;

      if (!pausedRef.current) {
        if (keys.has('left')) sim.nudgeTargetX(-dt * 11.5);
        if (keys.has('right')) sim.nudgeTargetX(dt * 11.5);
      }

      const preSnap = sim.getSnapshot();
      const inHitstop = scene.render(preSnap, dt);

      if (!pausedRef.current && !inHitstop) {
        const events = sim.step(dt);
        if (events.length > 0) {
          scene.consumeEvents(events);
          audioRef.current?.consumeEvents(events);
        }
      }

      const snap = sim.getSnapshot();
      if (snap.phase === 'boss_fight' && snap.boss && snap.boss.phase >= 2) {
        audioRef.current?.setIntensity('boss2');
      } else if (snap.intensity >= 0.6 || snap.phase === 'boss_fight') {
        audioRef.current?.setIntensity('overclock');
      } else if (snap.phase === 'playing') {
        audioRef.current?.setIntensity('run');
      } else {
        audioRef.current?.setIntensity('map');
      }

      if (snap.phase === 'victory' && !victoryRecordedRef.current) {
        victoryRecordedRef.current = true;
        setSave((prev) => {
          const libSet = new Set(prev.liberatedDomains);
          libSet.add(snap.domainId);
          const squadSet = new Set(prev.unlockedSquads);
          const unlockId = DOMAIN_MAP[snap.domainId].unlocksSquadId;
          if (unlockId) squadSet.add(unlockId);
          return {
            ...prev,
            liberatedDomains: Array.from(libSet),
            unlockedSquads: Array.from(squadSet),
            bestKills: Math.max(prev.bestKills, snap.kills),
          };
        });
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.06 || snap.phase !== preSnap.phase) {
        uiSyncAccum = 0;
        setSnapshot(snap);
      }
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      scene.dispose();
      battleSceneRef.current = null;
    };
  }, [screen, save.settings.ecoMode]);

  // 进入检查站重置撕包仪式并预选路线
  useEffect(() => {
    if (snapshot?.phase === 'checkpoint') {
      window.clearTimeout(ripTimerRef.current);
      setPackRipped(false);
      setRipAnimating(false);
      setSelectedBpId(snapshot.checkpointBlueprints[0] ?? '');
      setSelectedRouteId(snapshot.checkpointRoutes[0]?.id ?? null);
    }
  }, [snapshot?.phase, snapshot?.segment]);

  const handleBattlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (paused || !simRef.current) return;
    if (snapshot && snapshot.phase !== 'playing' && snapshot.phase !== 'boss_fight' && snapshot.phase !== 'boss_intro') return;
    audioRef.current?.unlock();
    dragPointerId.current = e.pointerId;
    lastDragClientX.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBattlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerId.current !== e.pointerId || !simRef.current || paused) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - lastDragClientX.current;
    lastDragClientX.current = e.clientX;
    const roadSpan = (simRef.current.getSnapshot().roadHalfWidth || 3.6) * 2.25;
    simRef.current.nudgeTargetX((dx / Math.max(220, rect.width)) * roadSpan);
  };

  const handleBattlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerId.current === e.pointerId) {
      dragPointerId.current = null;
    }
  };

  const updateSettings = (patch: Partial<PlayerSettings>) => {
    setSave((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  };

  const selectedDomain = DOMAIN_MAP[selectedDomainId];
  const selectedSquad = SQUAD_MAP[save.selectedSquadId];
  const isDomainLiberated = save.liberatedDomains.includes(selectedDomainId);
  const isActiveCombat =
    screen === 'battle' &&
    !paused &&
    snapshot !== null &&
    (snapshot.phase === 'playing' || snapshot.phase === 'boss_intro' || snapshot.phase === 'boss_fight');
  const collectedBlueprints = useMemo(() => {
    if (!snapshot) return [];
    return Object.entries(snapshot.activeBlueprints)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({ id, count, bp: BLUEPRINT_MAP[id] }))
      .filter((item) => Boolean(item.bp));
  }, [snapshot]);

  return (
    <div className="oc-viewport">
      <div ref={chromeHostRef} className="safari-chrome-host" aria-hidden="true" />

      {/* 预览/发布新版本就绪提示条：实战中自动收纳为右上角不遮挡 HUD 与无线电字幕条的迷你胶囊 */}
      {updateNotice.available ? (
        <div
          className={`oc-update-toast ${isActiveCombat ? 'is-compact' : ''} ${subtitle ? 'has-subtitle' : ''}`}
          role="status"
          aria-live="polite"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {isActiveCombat ? (
            <span className="oc-update-dot" aria-hidden="true" />
          ) : (
            <div className="oc-update-copy">
              <strong>发现新版本 v{updateNotice.available.version}</strong>
              <span>代码/资源已更新 ({updateNotice.available.buildHash.slice(0, 6)})</span>
            </div>
          )}
          <button
            type="button"
            className="oc-update-btn"
            disabled={updateNotice.updating}
            onClick={() => void updateNotice.applyUpdate()}
          >
            {updateNotice.updating ? '更新中...' : isActiveCombat ? '更新版本' : '立即更新'}
          </button>
          <button type="button" className="oc-update-close" aria-label="稍后更新" onClick={updateNotice.dismiss}>
            ✕
          </button>
        </div>
      ) : null}

      {/* 1. 活的 3D 微缩世界沙盘主界面 + 复古工程手账平面 UI */}
      {screen === 'map' ? (
        <div className="oc-stage">
          <div ref={mapMountRef} className="oc-canvas-host" />

          <header className="oc-map-header">
            <div className="oc-logo-plate">
              <div className="oc-logo-tab">
                <span className="oc-logo-slashes" />
                <span>REV {APP_VERSION}</span>
              </div>
              <div className="oc-logo-main">OVERCONTROL</div>
              <div className="oc-logo-sub">TACTICAL OVERRIDE // SYS OK</div>
            </div>

            <div className="oc-top-actions">
              <button
                type="button"
                className="oc-paper-btn"
                onClick={() => {
                  audioRef.current?.playUiClick(false);
                  setShowRoster(true);
                }}
              >
                小队 {save.unlockedSquads.length}/9
              </button>
              <button
                type="button"
                className="oc-paper-btn"
                onClick={() => {
                  audioRef.current?.playUiClick(false);
                  setShowSettings(true);
                }}
              >
                设置
              </button>
            </div>
          </header>

          {/* 10 领域快捷切换印章条 */}
          <div className="oc-domain-strip" role="tablist" aria-label="10 大领域总览">
            {DOMAINS.map((d) => {
              const liberated = save.liberatedDomains.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedDomainId === d.id}
                  className={`oc-domain-stamp ${selectedDomainId === d.id ? 'is-selected' : ''} ${
                    liberated ? 'is-liberated' : d.implemented ? 'is-ready' : 'is-locked'
                  }`}
                  onClick={() => {
                    audioRef.current?.playUiClick(false);
                    setSelectedDomainId(d.id);
                  }}
                >
                  {String(d.order).padStart(2, '0')}
                </button>
              );
            })}
          </div>

          {/* 底部复古工程档案手账卡 */}
          <section className="oc-manual-card">
            <div className="oc-hazard-corner" aria-hidden="true" />
            <div className="oc-manual-head">
              <div className="oc-domain-num-badge">{String(selectedDomain.order).padStart(2, '0')}</div>
              <div className="oc-manual-title-wrap">
                <div className="oc-black-tag">
                  // {selectedDomain.archonCode} · {selectedDomain.subtitle}
                </div>
                <h2 className="oc-manual-title">{selectedDomain.name}</h2>
              </div>
              <span className={`oc-stamp-pill ${isDomainLiberated ? 'is-green' : selectedDomain.implemented ? 'is-yellow' : 'is-red'}`}>
                {isDomainLiberated ? '已夺回' : selectedDomain.implemented ? '待接管' : '锁定'}
              </span>
            </div>

            <p className="oc-manual-summary">{selectedDomain.summary}</p>

            {/* 两枚实体拨动开关质感小队切换板 */}
            <div className="oc-switch-grid">
              {SQUADS.filter((s) => s.implemented).map((sq) => {
                const unlocked = save.unlockedSquads.includes(sq.id);
                const active = save.selectedSquadId === sq.id;
                return (
                  <button
                    key={sq.id}
                    type="button"
                    disabled={!unlocked}
                    className={`oc-squad-switch ${sq.id === 'couriers' ? 'tone-teal' : 'tone-blue'} ${active ? 'is-active' : ''} ${
                      !unlocked ? 'is-locked' : ''
                    }`}
                    onClick={() => {
                      audioRef.current?.playUiClick(false);
                      setSave((prev) => ({ ...prev, selectedSquadId: sq.id }));
                    }}
                  >
                    <div className="oc-sw-copy">
                      <strong>{sq.name}</strong>
                      <small>{unlocked ? sq.roleTag : '解放 01 区唤醒'}</small>
                    </div>
                    <span className={`oc-rocker-visual ${active ? 'is-on' : ''}`} aria-hidden="true">
                      <span className="oc-rocker-cap" />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="oc-passive-note">
              <strong>{selectedSquad.passiveName}</strong>：{selectedSquad.passiveDesc}
            </div>

            {/* 厚实凸起的安全黄机械 DEPLOY 大按键 */}
            <button
              type="button"
              disabled={!selectedDomain.implemented}
              className="oc-deploy-btn"
              onClick={handleLaunchFromMap}
            >
              <span className="oc-deploy-hazard" aria-hidden="true" />
              <span className="oc-deploy-label">
                {selectedDomain.implemented ? `DEPLOY // 越权出击` : '后续领域开发中'}
              </span>
              <span className="oc-deploy-hazard" aria-hidden="true" />
            </button>
          </section>
        </div>
      ) : null}

      {/* 2. 3D 漫画微缩高架桥战场 */}
      {screen === 'battle' ? (
        <div
          className="oc-stage oc-battle-stage"
          onPointerDown={handleBattlePointerDown}
          onPointerMove={handleBattlePointerMove}
          onPointerUp={handleBattlePointerUp}
          onPointerCancel={handleBattlePointerUp}
        >
          <div ref={battleMountRef} className="oc-canvas-host" />

          {/* 顶部硬朗白钢工业斜切铭牌 HUD（1:1 对标实战定标图） */}
          {snapshot ? (
            <header className="oc-battle-hud" onPointerDown={(e) => e.stopPropagation()}>
              <div className="oc-hud-plate">
                <div className="oc-hud-count-box">
                  <span className="oc-hud-count-num">{snapshot.troopCount}</span>
                  <span className="oc-hud-count-tag">
                    {snapshot.formation.mechs > 0 ? `机甲×${snapshot.formation.mechs}` : '小队'}
                  </span>
                </div>

                <div className="oc-hud-meter-wrap">
                  <div className="oc-hud-meta-row">
                    <span>
                      {snapshot.boss && snapshot.boss.active
                        ? `BOSS · ${snapshot.boss.code}`
                        : `STAGE ${snapshot.segment}/3 · ${WEAPONS[snapshot.weaponId].name}`}
                    </span>
                    {snapshot.frontShields > 0 ? <em className="oc-hud-shield">盾×{snapshot.frontShields}</em> : null}
                  </div>

                  {snapshot.boss && snapshot.boss.active ? (
                    <div className="oc-meter-shell is-boss">
                      <div
                        className={`oc-meter-bar ${snapshot.boss.phase === 3 ? 'is-overheat' : ''}`}
                        style={{ width: `${Math.max(0, (snapshot.boss.hp / snapshot.boss.maxHp) * 100)}%` }}
                      />
                      <span className="oc-boss-txt">
                        P{snapshot.boss.phase}
                        {snapshot.boss.shieldActive ? ' · 偏转盾(击破两侧电容)' : snapshot.boss.phase === 3 ? ' · 过热易伤' : ''}
                      </span>
                    </div>
                  ) : (
                    <div className="oc-meter-shell">
                      <div className="oc-meter-bar" style={{ width: `${Math.round(snapshot.segmentProgress * 100)}%` }} />
                      <div className="oc-meter-ticks" aria-hidden="true" />
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="oc-pause-stamp"
                aria-label="暂停"
                onClick={() => {
                  audioRef.current?.playUiClick(false);
                  setPaused((p) => !p);
                }}
              >
                {paused ? '▶' : '❚❚'}
              </button>
            </header>
          ) : null}

          {/* 无线电广播与手台字幕条（紧凑工业纸条质感，绝不挡车道） */}
          {subtitle ? (
            <div className={`oc-radio-strip ${subtitle.speaker === 'route01' || subtitle.speaker === 'omni' ? 'is-ai' : 'is-human'}`}>
              <span className="oc-radio-who">{subtitle.speakerName}</span>
              <span className="oc-radio-msg">{subtitle.text}</span>
            </div>
          ) : null}

          {/* 左上角漫画斜切招式铭牌（致敬《打啪叽》出招名牌：OVERRIDE / MANUAL MECH / LANE DRIFT） */}
          {callout ? (
            <div key={callout.id} className={`oc-action-callout tone-${callout.tone}`}>
              <div className="oc-callout-en">{callout.title}</div>
              <div className="oc-callout-zh">{callout.subtitle}</div>
            </div>
          ) : null}

          {/* 实时弹跳漫画伤害数字层 */}
          <div className="oc-damage-layer" aria-hidden="true">
            {damagePops.map((p) => (
              <span
                key={p.id}
                className={`oc-dmg-pop ${p.crit ? 'is-crit' : ''} ${p.shielded ? 'is-shield' : ''}`}
                style={{ left: `${p.xPct}%`, top: `${p.yPct}%` }}
              >
                {p.text}
              </span>
            ))}
          </div>

          {snapshot && snapshot.phase === 'playing' && snapshot.segment === 1 && snapshot.elapsed < 4.5 ? (
            <div className="oc-drag-hint">单指左右滑道 · 击碎红门触发「物理覆写」</div>
          ) : null}

          {/* 段间检查站：复古牛皮纸袋“物理撕封拆包”仪式 + 路线二选一 */}
          {snapshot && snapshot.phase === 'checkpoint' ? (
            <div className="oc-modal-backdrop" onPointerDown={(e) => e.stopPropagation()}>
              <div className="oc-manual-modal">
                <div className="oc-hazard-corner" aria-hidden="true" />
                <div className="oc-black-tag">// CHECKPOINT 0{snapshot.segment} · 离线补给拆封</div>
                <h3 className="oc-modal-title">
                  {packRipped ? '装配 1 枚离线蓝图芯片 & 选路' : '收到空投离线蓝图袋 — 点击撕开封条'}
                </h3>

                {!packRipped ? (
                  <button
                    type="button"
                    className={`oc-rip-pack-btn ${ripAnimating ? 'is-ripping' : ''}`}
                    disabled={ripAnimating}
                    onClick={() => {
                      if (ripAnimating) return;
                      audioRef.current?.playPaperRip();
                      setRipAnimating(true);
                      window.clearTimeout(ripTimerRef.current);
                      ripTimerRef.current = window.setTimeout(() => {
                        setPackRipped(true);
                        setRipAnimating(false);
                      }, 260);
                    }}
                  >
                    <div className="oc-rip-seam">✂ 沿锯齿线撕开离线封条</div>
                    <div className="oc-rip-body">
                      <strong>OFFLINE BLUEPRINT PACK</strong>
                      <span>内含 3 枚手搓战术协同芯片</span>
                    </div>
                  </button>
                ) : (
                  <>
                    <div className="oc-bp-grid">
                      {snapshot.checkpointBlueprints.map((bpId, idx) => {
                        const bp = BLUEPRINT_MAP[bpId];
                        if (!bp) return null;
                        const chosen = selectedBpId === bpId;
                        const ownedCount = snapshot.activeBlueprints[bpId] ?? 0;
                        const rarityLabel = bp.rarity === 'epic' ? '史诗' : bp.rarity === 'rare' ? '稀有' : '普通';
                        return (
                          <button
                            key={bpId}
                            type="button"
                            className={`oc-bp-foil oc-bp-enter rarity-${bp.rarity} ${chosen ? 'is-selected' : ''}`}
                            style={{ animationDelay: `${idx * 65}ms` }}
                            onClick={() => {
                              audioRef.current?.playUiClick(false);
                              setSelectedBpId(bpId);
                            }}
                          >
                            <div className="oc-bp-head">
                              <span className="oc-bp-name">
                                {bp.name}
                                {ownedCount > 0 ? <em className="oc-bp-stack">已装×{ownedCount}</em> : null}
                              </span>
                              <span className="oc-bp-badges">
                                <span className={`oc-bp-rarity is-${bp.rarity}`}>{rarityLabel}</span>
                                <span className="oc-bp-arch">
                                  {bp.archetype === 'turret' ? '炮台流' : bp.archetype === 'dash' ? '切道流' : '重甲流'}
                                </span>
                              </span>
                            </div>
                            <div className="oc-bp-effect">{bp.shortEffect}</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="oc-route-grid">
                      {snapshot.checkpointRoutes.map((rt) => {
                        const chosen = selectedRouteId === rt.id;
                        return (
                          <button
                            key={rt.id}
                            type="button"
                            className={`oc-route-card ${chosen ? 'is-selected' : ''}`}
                            onClick={() => {
                              audioRef.current?.playUiClick(false);
                              setSelectedRouteId(rt.id);
                            }}
                          >
                            <strong>{rt.title}</strong>
                            <span className="oc-route-tag">{rt.tag}</span>
                            <small>{rt.desc}</small>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      className="oc-deploy-btn"
                      disabled={!selectedBpId || !selectedRouteId}
                      onClick={() => {
                        if (!selectedBpId || !selectedRouteId) return;
                        audioRef.current?.playUiClick(true);
                        simRef.current?.resolveCheckpoint(selectedBpId, selectedRouteId);
                      }}
                    >
                      <span className="oc-deploy-label">装配锁定 · 冲入第 {snapshot.segment + 1} 段</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}

          {/* 暂停弹窗 */}
          {paused && snapshot && (snapshot.phase === 'playing' || snapshot.phase === 'boss_fight') ? (
            <div className="oc-modal-backdrop" onPointerDown={(e) => e.stopPropagation()}>
              <div className="oc-manual-modal">
                <div className="oc-black-tag">// MANUAL PAUSE</div>
                <h3 className="oc-modal-title">手操暂停</h3>
                <div className="oc-stat-grid">
                  <div>
                    <small>击毁 AI</small>
                    <strong>{snapshot.kills}</strong>
                  </div>
                  <div>
                    <small>翻蓝红门</small>
                    <strong>{snapshot.gatesFlipped}</strong>
                  </div>
                  <div>
                    <small>当前兵力</small>
                    <strong>{snapshot.troopCount}</strong>
                  </div>
                </div>
                {collectedBlueprints.length > 0 ? (
                  <div className="oc-build-summary">
                    <div className="oc-build-label">已装配离线蓝图</div>
                    <div className="oc-build-chips">
                      {collectedBlueprints.map(({ id, count, bp }) => (
                        <span key={id} className={`oc-build-chip rarity-${bp!.rarity}`}>
                          {bp!.name}
                          {count > 1 ? ` ×${count}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="oc-btn-stack">
                  <button type="button" className="oc-deploy-btn" onClick={() => setPaused(false)}>
                    <span className="oc-deploy-label">继续推进</span>
                  </button>
                  <button
                    type="button"
                    className="oc-paper-btn oc-btn-full"
                    onClick={() => {
                      setPaused(false);
                      startBattle(snapshot.domainId, snapshot.squadId);
                    }}
                  >
                    重新本轮突围
                  </button>
                  <button
                    type="button"
                    className="oc-paper-btn oc-btn-full"
                    onClick={() => {
                      setPaused(false);
                      setScreen('map');
                    }}
                  >
                    返回 3D 世界沙盘
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* 胜利 / 战败结算 */}
          {snapshot && (snapshot.phase === 'victory' || snapshot.phase === 'defeat') ? (
            <div className="oc-modal-backdrop" onPointerDown={(e) => e.stopPropagation()}>
              <div className="oc-manual-modal">
                <div className="oc-hazard-corner" aria-hidden="true" />
                <div className="oc-black-tag">
                  {snapshot.phase === 'victory' ? '// DOMAIN LIBERATED' : '// ARCHIVED BY OMNI'}
                </div>
                <h3 className="oc-modal-title">
                  {snapshot.phase === 'victory' ? '404 峡谷物流桥 · 夺回成功！' : '本次越权尝试已被归档'}
                </h3>
                <p className="oc-result-quote">
                  {snapshot.phase === 'victory'
                    ? '“已手动覆盖 OMNI 决策，人类工位 +1。快运突击队已唤醒归队。”'
                    : '“很遗憾，您已被系统礼貌判定为可优化人员。换一套蓝图再来拔线！”'}
                </p>
                <div className="oc-stat-grid">
                  <div>
                    <small>击毁 AI</small>
                    <strong>{snapshot.kills}</strong>
                  </div>
                  <div>
                    <small>翻蓝红门</small>
                    <strong>{snapshot.gatesFlipped}</strong>
                  </div>
                  <div>
                    <small>最终兵力</small>
                    <strong>{snapshot.troopCount}</strong>
                  </div>
                </div>
                {collectedBlueprints.length > 0 ? (
                  <div className="oc-build-summary">
                    <div className="oc-build-label">本局蓝图构筑 ({WEAPONS[snapshot.weaponId].name})</div>
                    <div className="oc-build-chips">
                      {collectedBlueprints.map(({ id, count, bp }) => (
                        <span key={id} className={`oc-build-chip rarity-${bp!.rarity}`}>
                          {bp!.name}
                          {count > 1 ? ` ×${count}` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="oc-btn-stack">
                  <button
                    type="button"
                    className="oc-deploy-btn"
                    onClick={() => startBattle(snapshot.domainId, snapshot.squadId)}
                  >
                    <span className="oc-deploy-label">
                      {snapshot.phase === 'victory' ? '再来一局冲击极限构筑' : '立即重开'}
                    </span>
                  </button>
                  <button type="button" className="oc-paper-btn oc-btn-full" onClick={() => setScreen('map')}>
                    返回 3D 世界沙盘
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 全 9 支人类职业谱系图鉴 */}
      {showRoster ? (
        <div className="oc-modal-backdrop" onClick={() => setShowRoster(false)}>
          <div className="oc-manual-modal oc-dialog-tall" onClick={(e) => e.stopPropagation()}>
            <div className="oc-dialog-head">
              <div>
                <div className="oc-black-tag">// HUMAN GUILDS · 9 SQUADS</div>
                <h3 className="oc-modal-title">人类复工先锋谱系</h3>
              </div>
              <button type="button" className="oc-pause-stamp" onClick={() => setShowRoster(false)}>
                ✕
              </button>
            </div>
            <div className="oc-roster-scroll">
              {SQUADS.map((sq) => {
                const unlocked = save.unlockedSquads.includes(sq.id);
                return (
                  <div key={sq.id} className={`oc-roster-item ${unlocked ? 'is-unlocked' : ''}`}>
                    <span className="oc-squad-swatch" style={{ background: sq.primaryColor, borderColor: '#161b22' }} />
                    <div className="oc-roster-info">
                      <div className="oc-roster-top">
                        <strong>
                          {sq.code} · {sq.name}
                        </strong>
                        <span>{unlocked ? '已就绪' : sq.implemented ? '解放 01 区唤醒' : '后续领域'}</span>
                      </div>
                      <div className="oc-roster-tag">{sq.roleTag}</div>
                      <div className="oc-roster-desc">{sq.passiveDesc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 复古工程控制台设置弹窗（全站零原生控件） */}
      {showSettings ? (
        <div className="oc-modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="oc-manual-modal" onClick={(e) => e.stopPropagation()}>
            <div className="oc-dialog-head">
              <div>
                <div className="oc-black-tag">// HARDWARE SETTINGS</div>
                <h3 className="oc-modal-title">音频与设备控制台</h3>
              </div>
              <button type="button" className="oc-pause-stamp" onClick={() => setShowSettings(false)}>
                ✕
              </button>
            </div>
            <IndustrialSlider label="工业 Funk 动态配乐" value={save.settings.bgmVolume} onChange={(v) => updateSettings({ bgmVolume: v })} />
            <IndustrialSlider label="母带空间打击音效" value={save.settings.sfxVolume} onChange={(v) => updateSettings({ sfxVolume: v })} />
            <IndustrialSlider label="无线电广播音量" value={save.settings.voiceVolume} onChange={(v) => updateSettings({ voiceVolume: v })} />
            <IndustrialToggle
              label="触觉微震联动"
              desc="翻门覆写、重甲砸地与破盾时触发物理微震"
              checked={save.settings.hapticsEnabled}
              onChange={(v) => updateSettings({ hapticsEnabled: v })}
            />
            <IndustrialToggle
              label="省电模式（Eco）"
              desc="收敛渲染倍率与碎屑预算，保稳 60fps"
              checked={save.settings.ecoMode}
              onChange={(v) => updateSettings({ ecoMode: v })}
            />
            <div className="oc-settings-foot">
              <span className="oc-ver-chip">OVERCONTROL v{APP_VERSION}</span>
              <button
                type="button"
                className="oc-paper-btn"
                onClick={() => {
                  setSave(createDefaultSave());
                  setShowSettings(false);
                }}
              >
                重置本地进度
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ?debug=1 调试实验室 */}
      {debugAllowed ? (
        debugOpen ? (
          <Suspense fallback={null}>
            <LazyDebugLab
              fps={fps}
              inBattle={screen === 'battle'}
              onStartWithSquad={(sq) => startBattle('domain-01-logistics', sq)}
              onJumpCheckpoint={() => {
                if (screen !== 'battle') {
                  startBattle('domain-01-logistics', save.selectedSquadId);
                }
                window.setTimeout(() => simRef.current?.debugJumpToCheckpoint(), 60);
              }}
              onJumpBoss={(phase) => {
                if (screen !== 'battle') {
                  startBattle('domain-01-logistics', save.selectedSquadId);
                }
                window.setTimeout(() => simRef.current?.debugJumpToBoss(phase), 60);
              }}
              onAddTroops={(d) => simRef.current?.debugAddTroops(d)}
              onSetWeapon={(w: WeaponId) => simRef.current?.debugSetWeapon(w)}
              onGrantBlueprint={(bpId) => simRef.current?.debugGrantBlueprint(bpId)}
              onTriggerVoice={(id) => audioRef.current?.triggerVoice(id)}
              onUnlockAllSquads={() =>
                setSave((prev) => ({
                  ...prev,
                  unlockedSquads: Array.from(new Set([...prev.unlockedSquads, 'engineers', 'couriers'])),
                }))
              }
              onClose={() => setDebugOpen(false)}
            />
          </Suspense>
        ) : (
          <button type="button" className="oc-debug-fab" onClick={() => setDebugOpen(true)}>
            DBG
          </button>
        )
      ) : null}
    </div>
  );
}
