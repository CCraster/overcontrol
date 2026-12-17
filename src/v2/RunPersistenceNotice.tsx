import type { CheckpointCleanupState } from '../storage/saveStore';

export function RunPersistenceNotice({state, cleanupWarning}: {
  state: CheckpointCleanupState; cleanupWarning?: string | null;
}) {
  if (state === 'not_applicable') return null;
  if (state === 'checkpoint_unverifiable')
    return <div className="v2-save-warn">主档写入未确认，当前暂时无法核实本地断点状态，请留在当前页重试。</div>;
  if (state === 'pending_cleanup')
    return <div className="v2-synergy-stamp">{cleanupWarning ?? '奖励已保存，旧断点待清理。'}</div>;
  if (state === 'cleaned') return <div className="v2-synergy-stamp">奖励已写入主档，旧断点已清理。</div>;
  return <div className="v2-save-warn">{state === 'retained_on_failure'
    ? '主档奖励待确认，已保留本地断点，可刷新后重试。'
    : '主档写入未确认，本地无已确认的当前断点。刷新或关闭页面将丢失本局进度，请留在当前页重试。'}</div>;
}
