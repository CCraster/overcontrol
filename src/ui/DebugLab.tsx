import { useState } from 'react';
import { BLUEPRINTS } from '../content/blueprints';
import type { SquadId, WeaponId } from '../content/types';

export interface DebugLabActions {
  fps: number;
  inBattle: boolean;
  onStartWithSquad: (squadId: SquadId) => void;
  onJumpCheckpoint: () => void;
  onJumpBoss: (phase: 1 | 2 | 3) => void;
  onAddTroops: (delta: number) => void;
  onSetWeapon: (weaponId: WeaponId) => void;
  onGrantBlueprint: (bpId: string) => void;
  onTriggerVoice: (lineId: string) => void;
  onUnlockAllSquads: () => void;
  onClose: () => void;
}

/**
 * 懒加载调试实验室（?debug=1），沿用精工工业风设计，支持任意状态一键直达 Boss、切换小队、注入蓝图与音频测试。
 */
export function DebugLab(props: DebugLabActions) {
  const [tab, setTab] = useState<'combat' | 'build' | 'audio'>('combat');

  return (
    <aside className="oc-debug-drawer" aria-label="OVERCONTROL DebugLab">
      <div className="oc-debug-header">
        <span className="oc-debug-title">DEBUG LAB · {Math.round(props.fps)} FPS</span>
        <button type="button" className="oc-pause-stamp" style={{ width: 28, height: 28, fontSize: 12 }} onClick={props.onClose}>
          ✕
        </button>
      </div>

      <div className="oc-debug-tabs">
        <button type="button" className={`oc-seg-btn ${tab === 'combat' ? 'is-active' : ''}`} onClick={() => setTab('combat')}>
          战局直达
        </button>
        <button type="button" className={`oc-seg-btn ${tab === 'build' ? 'is-active' : ''}`} onClick={() => setTab('build')}>
          构筑注入
        </button>
        <button type="button" className={`oc-seg-btn ${tab === 'audio' ? 'is-active' : ''}`} onClick={() => setTab('audio')}>
          广播音频
        </button>
      </div>

      <div className="oc-debug-body">
        {tab === 'combat' ? (
          <div className="oc-debug-grid">
            <button type="button" className="oc-chip-btn" onClick={() => props.onStartWithSquad('engineers')}>
              工程班开局
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onStartWithSquad('couriers')}>
              快运队开局
            </button>
            <button type="button" className="oc-chip-btn" onClick={props.onJumpCheckpoint}>
              直达检查站(撕包)
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onJumpBoss(1)}>
              直达 Boss P1
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onJumpBoss(2)}>
              直达 Boss P2(锁盾)
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onJumpBoss(3)}>
              直达 Boss P3(过热)
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onAddTroops(14)}>
              兵力 +14 (合体)
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onSetWeapon('overload_gatling')}>
              换装加特林
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onSetWeapon('micro_missiles')}>
              换装追踪导弹
            </button>
            <button type="button" className="oc-chip-btn" onClick={props.onUnlockAllSquads}>
              解锁首批双小队
            </button>
          </div>
        ) : null}

        {tab === 'build' ? (
          <div className="oc-debug-list">
            {BLUEPRINTS.slice(0, 9).map((bp) => (
              <button
                key={bp.id}
                type="button"
                className="oc-chip-btn oc-chip-wide"
                onClick={() => props.onGrantBlueprint(bp.id)}
              >
                + {bp.name}（{bp.shortEffect}）
              </button>
            ))}
          </div>
        ) : null}

        {tab === 'audio' ? (
          <div className="oc-debug-grid">
            <button type="button" className="oc-chip-btn" onClick={() => props.onTriggerVoice('route01_intro')}>
              ROUTE-01 开场
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onTriggerVoice('route01_gate_flipped')}>
              翻门吐槽
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onTriggerVoice('route01_boss_phase2')}>
              二阶段警告
            </button>
            <button type="button" className="oc-chip-btn" onClick={() => props.onTriggerVoice('squad_mech_online')}>
              机甲合体手台
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
