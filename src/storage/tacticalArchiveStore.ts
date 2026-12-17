import { TRAINING_DRILL_MAP, type TrainingDrillId } from '../content/tacticalArchive';
import { runWithExclusiveStorageLock, type StorageLockProvider } from './saveStore';

export const TRAINING_PROGRESS_STORAGE_KEY = 'overcontrol.trainingProgress.v1';
/** 跨标签清档单调版本键：即使进度键从未落盘，清档动作也能被其他标签页可靠观察并失效页内增量（P2-R4-01 / P2-R5-01）。 */
export const TRAINING_CLEAR_EPOCH_STORAGE_KEY = 'overcontrol.trainingProgress.clearEpoch.v1';

export interface TrainingClearEpoch {
  /** 单调递增清档版本号（从 1 起步；兼容旧纯字符串时记为 0）。 */
  version: number;
  /** 单调递增毫秒时间戳，用于在首读失败后区分历史清档与新近清档（P2-R5-02）。 */
  clearedAt: number;
  /** 本次清档唯一标识，用于写后回读校验。 */
  token: string;
}

interface PendingDrillEntry {
  drillId: TrainingDrillId;
  /** 创建该未落盘增量时本页观测到的清档纪元；首读未成功过时为 null。 */
  observedEpoch: TrainingClearEpoch | null;
  /** 是否在存储从未成功读取过的状态下产生（用于区分历史已有清档与之后发生的新清档）。 */
  createdWithoutRead: boolean;
  /** 本条增量产生的本地毫秒时间。 */
  createdAt: number;
}

/** 仅保留尚未确认落盘的本页增量演练进度及其所属清档纪元，防止跨标签清档复活或误删新课（P2-R3-02 / P2-R5-02）。 */
let pendingMemoryEntries: PendingDrillEntry[] = [];
let clearEpochInitialized = false;
let lastObservedClearEpoch: TrainingClearEpoch | null = null;
let lastKnownClearedAt = 0;
let localClearSeq = 0;

export function resetCompletedDrillsMemoryForTests(): void {
  pendingMemoryEntries = [];
  clearEpochInitialized = false;
  lastObservedClearEpoch = null;
  lastKnownClearedAt = 0;
  localClearSeq = 0;
}

function getLocalStorageSafe(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function parseClearEpoch(raw: string | null): TrainingClearEpoch | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TrainingClearEpoch> | null;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.version === 'number' &&
      Number.isInteger(parsed.version) &&
      parsed.version >= 1 &&
      typeof parsed.clearedAt === 'number' &&
      Number.isFinite(parsed.clearedAt) &&
      parsed.clearedAt >= 0 &&
      typeof parsed.token === 'string' &&
      parsed.token.length > 0
    ) {
      return {
        version: parsed.version,
        clearedAt: parsed.clearedAt,
        token: parsed.token,
      };
    }
  } catch {
    // 兼容旧版非 JSON 纯字符串纪元格式（如 `${Date.now()}:${seq}:${rand}`）
  }
  const legacyMatch = /^(\d+):(\d+):/.exec(raw);
  if (legacyMatch) {
    const ts = Number(legacyMatch[1]);
    return {
      version: 0,
      clearedAt: Number.isFinite(ts) ? ts : 0,
      token: raw,
    };
  }
  return {
    version: 0,
    clearedAt: Date.now(),
    token: raw,
  };
}

function isEpochNewer(candidate: TrainingClearEpoch, baseline: TrainingClearEpoch | null): boolean {
  if (!baseline) return true;
  if (candidate.version > 0 && baseline.version > 0) {
    if (candidate.version !== baseline.version) return candidate.version > baseline.version;
    if (candidate.clearedAt !== baseline.clearedAt) return candidate.clearedAt > baseline.clearedAt;
    return candidate.token !== baseline.token;
  }
  if (candidate.version > 0 && baseline.version === 0) return true;
  if (candidate.version === 0 && baseline.version > 0) return candidate.token !== baseline.token;
  return candidate.token !== baseline.token;
}

function getPendingDrillIds(): TrainingDrillId[] {
  return pendingMemoryEntries.map((entry) => entry.drillId);
}

function addPendingMemoryEntry(drillId: TrainingDrillId, createdWithoutRead: boolean): void {
  const now = Date.now();
  const nextEntry: PendingDrillEntry = {
    drillId,
    observedEpoch: createdWithoutRead ? null : lastObservedClearEpoch,
    createdWithoutRead,
    createdAt: now,
  };
  const idx = pendingMemoryEntries.findIndex((entry) => entry.drillId === drillId);
  if (idx >= 0) {
    pendingMemoryEntries[idx] = nextEntry;
  } else {
    pendingMemoryEntries.push(nextEntry);
  }
}

/**
 * 按清档纪元精确判定每条待写内存增量的有效性（P2-R5-02）：
 * - 已观测过存储时：仅在收到严格更新的版本（或同版本不同 token）时失效，同一版本的迟到事件幂等保留；
 * - 首读失败产生的盲写增量：仅在清档时间严格晚于增量产生时间时失效，磁盘既有历史清档不会误删新课。
 */
function reconcilePendingEntriesWithEpoch(diskEpoch: TrainingClearEpoch | null): void {
  if (!diskEpoch) {
    // 磁盘尚无清档纪元：将盲写增量升级为已对齐状态（版本 0），后续一旦发生清档即可准确失效
    pendingMemoryEntries = pendingMemoryEntries.map((entry) =>
      entry.createdWithoutRead ? { ...entry, createdWithoutRead: false, observedEpoch: null } : entry,
    );
    return;
  }
  const surviving: PendingDrillEntry[] = [];
  for (const entry of pendingMemoryEntries) {
    if (entry.createdWithoutRead) {
      // 首次读取恢复：磁盘已有历史清档（clearedAt <= entry.createdAt）不得误删期间新完成的课程
      if (diskEpoch.clearedAt > entry.createdAt) {
        continue;
      }
      surviving.push({
        ...entry,
        createdWithoutRead: false,
        observedEpoch: diskEpoch,
      });
      continue;
    }
    if (diskEpoch.version > 0) {
      const observedVer = entry.observedEpoch?.version ?? 0;
      if (diskEpoch.version > observedVer) {
        continue;
      }
      if (
        diskEpoch.version === observedVer &&
        entry.observedEpoch !== null &&
        diskEpoch.token !== entry.observedEpoch.token
      ) {
        continue;
      }
      surviving.push(entry);
    } else {
      // 兼容旧版非结构化字符串纪元：仅在 token 变化时失效
      if (diskEpoch.token !== entry.observedEpoch?.token) {
        continue;
      }
      surviving.push(entry);
    }
  }
  pendingMemoryEntries = surviving;
}

function syncClearEpochFromStorage(storage: Storage): TrainingClearEpoch | null {
  const diskEpoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
  reconcilePendingEntriesWithEpoch(diskEpoch);
  lastObservedClearEpoch = diskEpoch;
  if (diskEpoch && diskEpoch.clearedAt > lastKnownClearedAt) {
    lastKnownClearedAt = diskEpoch.clearedAt;
  }
  clearEpochInitialized = true;
  return diskEpoch;
}

type DiskReadResult = { ok: true; drills: TrainingDrillId[]; epoch: TrainingClearEpoch | null } | { ok: false };

function readDiskDrills(storage: Storage | null): DiskReadResult {
  if (!storage) return { ok: false };
  try {
    const epoch = syncClearEpochFromStorage(storage);
    const stored = parseCompletedDrills(storage.getItem(TRAINING_PROGRESS_STORAGE_KEY));
    return { ok: true, drills: stored, epoch };
  } catch {
    return { ok: false };
  }
}

function mergeUniqueDrills(...lists: ReadonlyArray<readonly TrainingDrillId[]>): TrainingDrillId[] {
  const seen = new Set<TrainingDrillId>();
  const out: TrainingDrillId[] = [];
  for (const list of lists) {
    for (const id of list) {
      if (Object.prototype.hasOwnProperty.call(TRAINING_DRILL_MAP, id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

export function parseCompletedDrills(raw: string | null): TrainingDrillId[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<TrainingDrillId>();
    const out: TrainingDrillId[] = [];
    for (const id of parsed) {
      if (
        typeof id === 'string' &&
        Object.prototype.hasOwnProperty.call(TRAINING_DRILL_MAP, id) &&
        !seen.has(id as TrainingDrillId)
      ) {
        seen.add(id as TrainingDrillId);
        out.push(id as TrainingDrillId);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function loadCompletedDrills(): TrainingDrillId[] {
  const disk = readDiskDrills(getLocalStorageSafe());
  if (!disk.ok) return getPendingDrillIds();
  return mergeUniqueDrills(disk.drills, getPendingDrillIds());
}

/**
 * 响应跨标签 storage 同步事件（P2-R3-02 / P2-R4-01 / P2-R5-02）：
 * - 对同一清档版本的迟到事件幂等处理，绝不误删清档后新完成的待落盘课程；
 * - 收到严格更新的清档版本或无纪元保护的清空事件时，立即失效旧内存增量。
 */
export function syncCompletedDrillsFromStorageEvent(
  newValue: string | null,
  changedKey: string | null = TRAINING_PROGRESS_STORAGE_KEY,
): TrainingDrillId[] {
  const storage = getLocalStorageSafe();
  if (changedKey === null) {
    // 浏览器执行了 localStorage.clear()，所有键均被移除
    pendingMemoryEntries = [];
    lastObservedClearEpoch = null;
    clearEpochInitialized = true;
    return [];
  }
  if (changedKey === TRAINING_CLEAR_EPOCH_STORAGE_KEY) {
    const eventEpoch = parseClearEpoch(newValue);
    let liveDiskEpoch: TrainingClearEpoch | null = null;
    let liveDrills: TrainingDrillId[] = [];
    let liveReadable = false;
    if (storage) {
      try {
        liveDiskEpoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
        liveDrills = parseCompletedDrills(storage.getItem(TRAINING_PROGRESS_STORAGE_KEY));
        liveReadable = true;
      } catch {
        liveReadable = false;
      }
    }
    // 优先采用更高级别的有效纪元；同时允许旧版非 JSON 纪元事件独立生效
    let effectiveEpoch: TrainingClearEpoch | null = eventEpoch;
    if (liveReadable && liveDiskEpoch) {
      if (!effectiveEpoch) {
        effectiveEpoch = liveDiskEpoch;
      } else if (effectiveEpoch.version > 0 && liveDiskEpoch.version > effectiveEpoch.version) {
        effectiveEpoch = liveDiskEpoch;
      }
    }
    reconcilePendingEntriesWithEpoch(effectiveEpoch);
    if (effectiveEpoch && (!clearEpochInitialized || isEpochNewer(effectiveEpoch, lastObservedClearEpoch))) {
      lastObservedClearEpoch = effectiveEpoch;
      if (effectiveEpoch.clearedAt > lastKnownClearedAt) {
        lastKnownClearedAt = effectiveEpoch.clearedAt;
      }
      clearEpochInitialized = true;
    }
    return mergeUniqueDrills(liveDrills, getPendingDrillIds());
  }

  let liveDiskEpoch: TrainingClearEpoch | null = null;
  let liveDrills: TrainingDrillId[] | null = null;
  let liveEpochReadOk = false;
  if (storage) {
    try {
      liveDiskEpoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
      liveDrills = parseCompletedDrills(storage.getItem(TRAINING_PROGRESS_STORAGE_KEY));
      liveEpochReadOk = true;
    } catch {
      liveDiskEpoch = null;
      liveDrills = null;
      liveEpochReadOk = false;
    }
  }
  const effectiveEpoch = liveEpochReadOk ? liveDiskEpoch : lastObservedClearEpoch;
  if (effectiveEpoch) {
    reconcilePendingEntriesWithEpoch(effectiveEpoch);
    if (liveEpochReadOk && (!clearEpochInitialized || isEpochNewer(effectiveEpoch, lastObservedClearEpoch))) {
      lastObservedClearEpoch = effectiveEpoch;
      if (effectiveEpoch.clearedAt > lastKnownClearedAt) {
        lastKnownClearedAt = effectiveEpoch.clearedAt;
      }
      clearEpochInitialized = true;
    }
  }

  if (newValue === null) {
    if (!effectiveEpoch) {
      // 无清档纪元保护的直接删键视为清空
      pendingMemoryEntries = [];
      clearEpochInitialized = true;
      return [];
    }
    // 已有结构化清档纪元：由上方纪元对账决定保留（清档后新增）还是清除（清档前旧增量）
    return mergeUniqueDrills(liveDrills ?? [], getPendingDrillIds());
  }

  const stored = parseCompletedDrills(newValue);
  if (stored.length === 0) {
    if (!effectiveEpoch) {
      pendingMemoryEntries = [];
      return [];
    }
    return mergeUniqueDrills(liveDrills ?? [], getPendingDrillIds());
  }
  const storedSet = new Set(stored);
  pendingMemoryEntries = pendingMemoryEntries.filter((entry) => !storedSet.has(entry.drillId));
  return mergeUniqueDrills(stored, getPendingDrillIds());
}

function markDrillCompletedInternal(drillId: TrainingDrillId): {
  drills: TrainingDrillId[];
  persisted: boolean;
  committedJson: string | null;
} {
  const storage = getLocalStorageSafe();
  const disk = readDiskDrills(storage);
  // 严格区分「读取成功为空」与「读取失败」：读取失败时绝不拿残缺内存集合覆盖磁盘已有徽标（P2-R4-02）
  if (!disk.ok || !storage) {
    addPendingMemoryEntry(drillId, !clearEpochInitialized);
    return { drills: getPendingDrillIds(), persisted: false, committedJson: null };
  }
  const pendingIds = getPendingDrillIds();
  const existing = mergeUniqueDrills(disk.drills, pendingIds);
  if (existing.includes(drillId) && pendingIds.length === 0) {
    return { drills: existing, persisted: true, committedJson: null };
  }
  const next = mergeUniqueDrills(existing, [drillId]);
  const serialized = JSON.stringify(next);
  try {
    storage.setItem(TRAINING_PROGRESS_STORAGE_KEY, serialized);
    const confirmed = parseCompletedDrills(storage.getItem(TRAINING_PROGRESS_STORAGE_KEY));
    const confirmedSet = new Set(confirmed);
    if (next.every((id) => confirmedSet.has(id))) {
      pendingMemoryEntries = [];
      return { drills: confirmed, persisted: true, committedJson: serialized };
    }
  } catch {
    // 写盘受限时仅追加本次未落盘增量，不把已落盘的历史集合复制进内存（P2-R3-02）
  }
  addPendingMemoryEntry(drillId, false);
  return { drills: next, persisted: false, committedJson: null };
}

export function markDrillCompleted(drillId: TrainingDrillId): TrainingDrillId[] {
  if (!Object.prototype.hasOwnProperty.call(TRAINING_DRILL_MAP, drillId)) {
    return loadCompletedDrills();
  }
  return markDrillCompletedInternal(drillId).drills;
}

/** 经跨页独占锁串行执行「读取清档纪元 -> 合并 -> 落盘 -> 回读确认」，消除多标签并发写/清档竞态（P2-R5-03）。 */
export async function markDrillCompletedLocked(
  drillId: TrainingDrillId,
  lockProvider?: StorageLockProvider,
): Promise<{ drills: TrainingDrillId[]; persisted: boolean; warning?: string }> {
  if (!Object.prototype.hasOwnProperty.call(TRAINING_DRILL_MAP, drillId)) {
    return { drills: loadCompletedDrills(), persisted: true };
  }
  let committedJson: string | null = null;
  const lockResult = await runWithExclusiveStorageLock(
    () => {
      const outcome = markDrillCompletedInternal(drillId);
      committedJson = outcome.committedJson;
      return outcome;
    },
    {
      lockProvider,
      verifyAfterAbort: () => {
        if (committedJson === null) return false;
        const storage = getLocalStorageSafe();
        try {
          return storage?.getItem(TRAINING_PROGRESS_STORAGE_KEY) === committedJson;
        } catch {
          return false;
        }
      },
    },
  );
  if (lockResult.ok) {
    return {
      drills: lockResult.value.drills,
      persisted: lockResult.value.persisted,
    };
  }
  // 独占锁不可用或被拒绝时严禁无锁写盘，仅同步读取磁盘状态后暂存页内增量
  const storage = getLocalStorageSafe();
  const disk = readDiskDrills(storage);
  addPendingMemoryEntry(drillId, !disk.ok && !clearEpochInitialized);
  const drills = disk.ok ? mergeUniqueDrills(disk.drills, getPendingDrillIds()) : getPendingDrillIds();
  return {
    drills,
    persisted: false,
    warning: lockResult.warning,
  };
}

function clearCompletedDrillsInternal(): {
  ok: boolean;
  warning?: string;
  committedEpochToken?: string;
} {
  if (typeof window === 'undefined') {
    pendingMemoryEntries = [];
    return { ok: true };
  }
  try {
    const storage = window.localStorage;
    if (!storage) {
      pendingMemoryEntries = [];
      return { ok: true };
    }
    // 1) 读取既有清档纪元以生成严格单调递增的新版本与时间戳；读失败立即中止
    const prevEpoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
    const nextVersion = (prevEpoch && prevEpoch.version > 0 ? prevEpoch.version : 0) + 1;
    const nextClearedAt = Math.max(Date.now(), (prevEpoch?.clearedAt ?? 0) + 1, lastKnownClearedAt + 1);
    const nextToken = `${nextVersion}:${nextClearedAt}:${++localClearSeq}:${Math.random().toString(36).slice(2, 8)}`;
    const nextEpoch: TrainingClearEpoch = {
      version: nextVersion,
      clearedAt: nextClearedAt,
      token: nextToken,
    };
    const serializedEpoch = JSON.stringify(nextEpoch);

    // 2) 删除演练进度键并回读确认删除生效
    storage.removeItem(TRAINING_PROGRESS_STORAGE_KEY);
    if (storage.getItem(TRAINING_PROGRESS_STORAGE_KEY) !== null) {
      return { ok: false, warning: '演练进度清理未确认，请重试。' };
    }

    // 3) 写入并回读核验跨标签清档纪元，即使原进度键不存在也必须确认落盘（P2-R5-01）
    storage.setItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY, serializedEpoch);
    const confirmedEpoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
    if (
      !confirmedEpoch ||
      confirmedEpoch.version !== nextEpoch.version ||
      confirmedEpoch.clearedAt !== nextEpoch.clearedAt ||
      confirmedEpoch.token !== nextEpoch.token
    ) {
      return { ok: false, warning: '演练清档版本写入未确认，请重试。' };
    }

    pendingMemoryEntries = [];
    lastObservedClearEpoch = confirmedEpoch;
    lastKnownClearedAt = confirmedEpoch.clearedAt;
    clearEpochInitialized = true;
    return { ok: true, committedEpochToken: confirmedEpoch.token };
  } catch {
    return { ok: false, warning: '演练进度清理失败（浏览器存储受限），请重试。' };
  }
}

export function clearCompletedDrills(): { ok: boolean; warning?: string } {
  const res = clearCompletedDrillsInternal();
  return { ok: res.ok, warning: res.warning };
}

/** 经跨页独占锁串行执行演练进度清理与清档纪元落盘核验（P2-R5-01 / P2-R5-03）。 */
export async function clearCompletedDrillsLocked(
  lockProvider?: StorageLockProvider,
): Promise<{ ok: boolean; warning?: string }> {
  let committedEpochToken: string | null = null;
  const lockResult = await runWithExclusiveStorageLock(
    () => {
      const outcome = clearCompletedDrillsInternal();
      committedEpochToken = outcome.committedEpochToken ?? null;
      return outcome;
    },
    {
      lockProvider,
      verifyAfterAbort: () => {
        if (!committedEpochToken) return false;
        const storage = getLocalStorageSafe();
        if (!storage) return false;
        try {
          if (storage.getItem(TRAINING_PROGRESS_STORAGE_KEY) !== null) return false;
          const epoch = parseClearEpoch(storage.getItem(TRAINING_CLEAR_EPOCH_STORAGE_KEY));
          return epoch?.token === committedEpochToken;
        } catch {
          return false;
        }
      },
    },
  );
  if (!lockResult.ok) {
    return { ok: false, warning: lockResult.warning };
  }
  return { ok: lockResult.value.ok, warning: lockResult.value.warning };
}
