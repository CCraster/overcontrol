import { useMemo, useRef, useState } from 'react';
import {
  TACTICAL_ARCHIVE_ENTRIES,
  TRAINING_DRILLS,
  TRAINING_DRILL_MAP,
  type ArchiveCategory,
  type TacticalArchiveEntry,
  type TrainingDrillGroup,
  type TrainingDrillId,
} from '../content/tacticalArchive';
import { ArchiveTacticalArt } from './ArchiveTacticalArt';
import { useModalFocusTrap } from './MobileInstallGuideModal';

const CATEGORY_TABS: ReadonlyArray<{ id: ArchiveCategory; label: string }> = [
  { id: 'enemies', label: `机制敌兵 (${TACTICAL_ARCHIVE_ENTRIES.filter((e) => e.category === 'enemies').length})` },
  { id: 'elites', label: `关底精英 (${TACTICAL_ARCHIVE_ENTRIES.filter((e) => e.category === 'elites').length})` },
  { id: 'bosses', label: `主脑 Boss (${TACTICAL_ARCHIVE_ENTRIES.filter((e) => e.category === 'bosses').length})` },
  { id: 'weapons_props', label: `武器与机关 (${TACTICAL_ARCHIVE_ENTRIES.filter((e) => e.category === 'weapons_props').length})` },
];

const DRILL_GROUP_TABS: ReadonlyArray<{ id: 'all' | TrainingDrillGroup; label: string }> = [
  { id: 'all', label: `全部 ${TRAINING_DRILLS.length} 课` },
  { id: 'core', label: `基础技巧 (${TRAINING_DRILLS.filter((d) => d.group === 'core').length})` },
  { id: 'act', label: `分幕机关 (${TRAINING_DRILLS.filter((d) => d.group === 'act').length})` },
  { id: 'elites', label: `六大精英 (${TRAINING_DRILLS.filter((d) => d.group === 'elites').length})` },
  { id: 'bosses', label: `关底 Boss (${TRAINING_DRILLS.filter((d) => d.group === 'bosses').length})` },
];

function resolvePublicAsset(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${path.replace(/^\/+/, '')}`;
}

function EntryArtwork({ entry }: { entry: TacticalArchiveEntry }) {
  if (entry.imagePath) {
    const src = resolvePublicAsset(entry.imagePath);
    if (entry.spriteSheetCols && entry.spriteSheetCols > 1) {
      return (
        <div
          className="v2-archive-thumb is-sheet"
          style={{
            borderColor: entry.accentColor,
            backgroundImage: `url("${src}")`,
            backgroundSize: `${entry.spriteSheetCols * 100}% 100%`,
            backgroundPosition: '0% 50%',
          }}
          role="img"
          aria-label={entry.name}
        />
      );
    }
    return (
      <div className="v2-archive-thumb" style={{ borderColor: entry.accentColor }}>
        <img src={src} alt={entry.name} loading="lazy" />
      </div>
    );
  }
  if (entry.illustrationId) {
    return (
      <div className="v2-archive-thumb is-vector" style={{ borderColor: entry.accentColor }}>
        <ArchiveTacticalArt id={entry.illustrationId} accent={entry.accentColor} />
      </div>
    );
  }
  return (
    <div className="v2-archive-thumb is-icon" style={{ borderColor: entry.accentColor, color: entry.accentColor }}>
      <span>{entry.code}</span>
    </div>
  );
}

export interface TacticalArchiveModalProps {
  initialTab?: 'bestiary' | 'drills';
  completedDrills: readonly TrainingDrillId[];
  onStartDrill: (drillId: TrainingDrillId, ev?: Event, focusEntryId?: string) => void;
  onClose: () => void;
  /** 由宿主在打开前捕获并在解除首页 inert 后统一归还焦点（P2-R3-06）。 */
  manageReturnFocusExternally?: boolean;
}

export function TacticalArchiveModal({
  initialTab = 'bestiary',
  completedDrills,
  onStartDrill,
  onClose,
  manageReturnFocusExternally = false,
}: TacticalArchiveModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  useModalFocusTrap(dialogRef, closeBtnRef, onClose, !manageReturnFocusExternally);
  const [activeTab, setActiveTab] = useState<'bestiary' | 'drills'>(initialTab);
  const [category, setCategory] = useState<ArchiveCategory>('enemies');
  const [drillGroup, setDrillGroup] = useState<'all' | TrainingDrillGroup>('all');

  const completedSet = useMemo(() => new Set(completedDrills), [completedDrills]);
  const entries = useMemo(
    () => TACTICAL_ARCHIVE_ENTRIES.filter((item) => item.category === category),
    [category],
  );
  const visibleDrills = useMemo(
    () => (drillGroup === 'all' ? TRAINING_DRILLS : TRAINING_DRILLS.filter((d) => d.group === drillGroup)),
    [drillGroup],
  );

  return (
    <div
      ref={dialogRef}
      className="v2-result-overlay v2-archive-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="404 战术档案与全机制实战演练场"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="v2-result-card v2-archive-modal">
        <div className="v2-result-head">
          <div>
            <div className="v2-result-eyebrow">
              404 TACTICAL ARCHIVE // 演练进度 {completedSet.size}/{TRAINING_DRILLS.length}
            </div>
            <h2 className="v2-result-title">404 战术档案与实战演练</h2>
          </div>
          <button ref={closeBtnRef} type="button" className="v2-settings-x" onClick={onClose} aria-label="关闭战术档案">
            <svg className="v2-close-icon" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2.5 2.5 11.5 11.5M11.5 2.5 2.5 11.5" />
            </svg>
          </button>
        </div>

        <div className="v2-archive-main-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bestiary'}
            className={`v2-archive-tab-btn${activeTab === 'bestiary' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('bestiary')}
          >
            敌情与机制图鉴（{TACTICAL_ARCHIVE_ENTRIES.length}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'drills'}
            className={`v2-archive-tab-btn${activeTab === 'drills' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('drills')}
          >
            全机制演练场（{completedSet.size}/{TRAINING_DRILLS.length}）
          </button>
        </div>

        {activeTab === 'bestiary' ? (
          <>
            <div className="v2-archive-sub-tabs">
              {CATEGORY_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`v2-archive-pill${category === t.id ? ' is-active' : ''}`}
                  onClick={() => setCategory(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="v2-archive-scroll">
              <div className="v2-archive-grid">
                {entries.map((entry) => {
                  const drill = TRAINING_DRILL_MAP[entry.drillId];
                  return (
                    <article key={entry.id} className="v2-archive-card">
                      <div className="v2-archive-card-top">
                        <EntryArtwork entry={entry} />
                        <div className="v2-archive-card-meta">
                          <div className="v2-archive-code-row">
                            <span className="v2-archive-code" style={{ color: entry.accentColor }}>
                              {entry.code}
                            </span>
                            <span className="v2-archive-act-tag">{entry.actTag}</span>
                          </div>
                          <h3>{entry.name}</h3>
                          <p className="v2-archive-summary">{entry.roleSummary}</p>
                        </div>
                      </div>

                      {entry.armorOrTriggerNote ? (
                        <div className="v2-archive-armor-note">
                          <strong>机制触发 / 易伤窗口：</strong>
                          {entry.armorOrTriggerNote}
                        </div>
                      ) : null}

                      <div className="v2-archive-cols">
                        <div>
                          <div className="v2-archive-sec-label">招牌机制</div>
                          <ul>
                            {entry.signatureMoves.map((m, i) => (
                              <li key={i}>{m}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="v2-archive-sec-label">反制技巧</div>
                          <ul>
                            {entry.counterTips.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="v2-archive-card-foot">
                        <span className="v2-archive-drill-ref">
                          对应演练：{drill.code} · {drill.title}
                        </span>
                        <button
                          type="button"
                          className="v2-archive-go-btn"
                          onClick={(e) => onStartDrill(entry.drillId, e.nativeEvent, entry.id)}
                        >
                          去演练此机制 →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="v2-archive-sub-tabs">
              {DRILL_GROUP_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`v2-archive-pill${drillGroup === t.id ? ' is-active' : ''}`}
                  onClick={() => setDrillGroup(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="v2-archive-scroll">
              <div className="v2-drill-intro-banner">
                <strong>全机制自由演练沙盒（{TRAINING_DRILLS.length} 课全覆盖）</strong>
                <span>
                  复用真实战斗引擎与三幕场景，涵盖全部机制怪、互斥补给、军火箱、大坝断路 EMP、圣殿假门接力、6 大精英与 3 大 Boss（含 OMNI Ω 终局四阶段）。演练自动补员永不战败、不消耗也不污染主线存档，通关后可留在场内持续试招。
                </span>
              </div>
              <div className="v2-drill-list">
                {visibleDrills.map((drill) => {
                  const done = completedSet.has(drill.id);
                  return (
                    <article key={drill.id} className={`v2-drill-card${done ? ' is-done' : ''}`}>
                      <div className="v2-drill-card-head">
                        <div className="v2-drill-code-wrap">
                          <span className="v2-drill-code">{drill.code}</span>
                          <span className="v2-drill-cat">{drill.categoryLabel}</span>
                          <span className="v2-drill-stage">场景 {drill.stageId}</span>
                        </div>
                        <span className={`v2-drill-status${done ? ' is-done' : ''}`}>
                          {done ? '✓ 已演练' : '待演练'}
                        </span>
                      </div>
                      <h3>{drill.title}</h3>
                      <p className="v2-drill-summary">{drill.summary}</p>
                      <div className="v2-drill-tags">
                        {drill.keyTechniques.map((tag) => (
                          <span key={tag} className="v2-drill-tag">
                            {tag}
                          </span>
                        ))}
                      </div>
                      <ul className="v2-drill-obj-preview">
                        {drill.objectiveHints.map((hint, i) => (
                          <li key={i}>目标 {i + 1}：{hint}</li>
                        ))}
                      </ul>
                      <div className="v2-drill-card-foot">
                        <button
                          type="button"
                          className="v2-primary-btn v2-drill-start-btn"
                          onClick={(e) => onStartDrill(drill.id, e.nativeEvent)}
                        >
                          {done ? '重新演练本课 →' : '进入实战演练 →'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
