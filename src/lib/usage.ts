export const WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DAILY_LIMIT_SECONDS = 3 * 60 * 60; // 3 hours (10,800 seconds)
const STORAGE_KEY = 'zeka_atolyesi_usage_buckets_v1';
const BUCKET_SECONDS = 60; // 1-minute rolling buckets

interface UsageBuckets {
  /** Unix minute key -> active seconds spent in that minute (max 60) */
  minutes: Record<string, number>;
}

export interface UsageSnapshot {
  usedSeconds: number;
  remainingSeconds: number;
  limitSeconds: number;
  percentUsed: number;
  isExhausted: boolean;
  /** Milliseconds until the oldest active bucket expires from the 24h window */
  nextResetMs: number | null;
}

function loadBuckets(): UsageBuckets {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { minutes: {} };
    const parsed = JSON.parse(raw) as Partial<UsageBuckets>;
    if (parsed && parsed.minutes && typeof parsed.minutes === 'object') {
      return { minutes: parsed.minutes };
    }
    return { minutes: {} };
  } catch {
    return { minutes: {} };
  }
}

function saveBuckets(buckets: UsageBuckets): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buckets));
  } catch {
    // Ignore storage quota issues quietly
  }
}

function pruneBuckets(buckets: UsageBuckets, nowMs: number): UsageBuckets {
  const cutoffMinute = Math.floor((nowMs - WINDOW_MS) / (BUCKET_SECONDS * 1000));
  const pruned: Record<string, number> = {};
  for (const [key, secs] of Object.entries(buckets.minutes)) {
    const minuteNum = Number(key);
    if (Number.isFinite(minuteNum) && minuteNum > cutoffMinute && secs > 0) {
      pruned[key] = Math.min(BUCKET_SECONDS, secs);
    }
  }
  return { minutes: pruned };
}

export function getUsageSnapshot(nowMs = Date.now()): UsageSnapshot {
  const pruned = pruneBuckets(loadBuckets(), nowMs);
  const entries = Object.entries(pruned.minutes)
    .map(([k, v]) => ({ minute: Number(k), seconds: v }))
    .sort((a, b) => a.minute - b.minute);

  const usedSeconds = Math.min(
    DAILY_LIMIT_SECONDS,
    Math.round(entries.reduce((acc, e) => acc + e.seconds, 0))
  );
  const remainingSeconds = Math.max(0, DAILY_LIMIT_SECONDS - usedSeconds);
  const percentUsed = Math.min(100, (usedSeconds / DAILY_LIMIT_SECONDS) * 100);
  const isExhausted = remainingSeconds <= 0;

  let nextResetMs: number | null = null;
  if (entries.length > 0) {
    const oldestExpiryMs = (entries[0].minute + 1) * BUCKET_SECONDS * 1000 + WINDOW_MS;
    nextResetMs = Math.max(0, oldestExpiryMs - nowMs);
  }

  return {
    usedSeconds,
    remainingSeconds,
    limitSeconds: DAILY_LIMIT_SECONDS,
    percentUsed,
    isExhausted,
    nextResetMs,
  };
}

export function recordActiveSeconds(secondsToAdd: number, nowMs = Date.now()): UsageSnapshot {
  const safeAdd = Math.max(0, Math.min(60, Math.round(secondsToAdd)));
  if (safeAdd === 0) return getUsageSnapshot(nowMs);

  const buckets = pruneBuckets(loadBuckets(), nowMs);
  const currentMinuteKey = String(Math.floor(nowMs / (BUCKET_SECONDS * 1000)));
  const prev = buckets.minutes[currentMinuteKey] ?? 0;
  buckets.minutes[currentMinuteKey] = Math.min(BUCKET_SECONDS, prev + safeAdd);
  saveBuckets(buckets);

  return getUsageSnapshot(nowMs);
}

export function formatDurationTr(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  if (hours > 0) {
    return `${hours} sa ${minutes} dk`;
  }
  if (minutes > 0) {
    return `${minutes} dk ${seconds} sn`;
  }
  return `${seconds} sn`;
}

export function formatResetCountdownTr(ms: number | null): string {
  if (ms === null || ms <= 0) return '0 dk';
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} sa ${minutes} dk`;
  if (hours > 0) return `${hours} sa`;
  return `${minutes} dk`;
}
