import { createId, parseAlertRecord, saveAlerts } from "./alerts";
import type { AlertRecord } from "../types";

export const OFFLINE_QUEUE_STORAGE_KEY = "emergency-sos.offline-queue.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type OfflineQueueItem = {
  alert: AlertRecord;
  updatedAt: string;
  attempts: number;
  lastAttemptAt: string | null;
  lastError: string | null;
};

export type OfflineQueueLoadResult = {
  items: OfflineQueueItem[];
  warning: string | null;
};

export type OfflineQueueCleanupResult = {
  alerts: AlertRecord[];
  items: OfflineQueueItem[];
  removedCount: number;
  warning: string | null;
};

export type OfflineReconciliationResult = {
  alerts: AlertRecord[];
  reconciledCount: number;
  pendingCount: number;
  warning: string | null;
};

export type OfflineSyncResult = {
  items: OfflineQueueItem[];
  attemptedCount: number;
  acknowledgedCount: number;
  endpointAvailable: boolean;
  warning: string | null;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status">>;

export function loadOfflineQueue(storage?: StorageLike): OfflineQueueLoadResult {
  try {
    const target = storage ?? window.localStorage;
    const raw = target.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (raw === null) return { items: [], warning: null };

    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.items)) {
      return { items: [], warning: "The offline queue is invalid and could not be recovered." };
    }

    const items: OfflineQueueItem[] = [];
    for (const entry of parsed.items) {
      if (!isObject(entry) || !isTimestamp(entry.updatedAt)) {
        return { items, warning: "Some offline records could not be recovered. Keep this browser data intact." };
      }
      const alert = parseAlertRecord(entry.alert);
      if (!alert) {
        return { items, warning: "Some offline records could not be recovered. Keep this browser data intact." };
      }
      const attempts = entry.attempts === undefined ? 0 : entry.attempts;
      const lastAttemptAt = entry.lastAttemptAt === undefined || entry.lastAttemptAt === null
        ? null
        : entry.lastAttemptAt;
      const lastError = entry.lastError === undefined || entry.lastError === null
        ? null
        : entry.lastError;
      if (
        typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 0
        || (lastAttemptAt !== null && !isTimestamp(lastAttemptAt))
        || (lastError !== null && typeof lastError !== "string")
      ) {
        return { items, warning: "Some offline records could not be recovered. Keep this browser data intact." };
      }
      items.push({
        alert,
        updatedAt: entry.updatedAt,
        attempts,
        lastAttemptAt: lastAttemptAt as string | null,
        lastError: lastError as string | null,
      });
    }

    return { items, warning: null };
  } catch {
    return { items: [], warning: "The offline queue could not be read from this device." };
  }
}

export function enqueueOfflineRecord(alert: AlertRecord, storage?: StorageLike): string | null {
  try {
    const target = storage ?? window.localStorage;
    const current = loadOfflineQueue(target);
    if (current.warning) return current.warning;

    const previous = current.items.find((item) => item.alert.id === alert.id);
    const nextItems = current.items.filter((item) => item.alert.id !== alert.id);
    const updatedAt = new Date(Math.max(
      Date.now(),
      previous ? Date.parse(previous.updatedAt) + 1 : 0,
    )).toISOString();
    nextItems.push({
      alert,
      updatedAt,
      attempts: previous?.attempts ?? 0,
      lastAttemptAt: previous?.lastAttemptAt ?? null,
      lastError: previous?.lastError ?? null,
    });
    return saveQueue(nextItems, target);
  } catch {
    return "The offline queue could not be saved. Check available browser storage.";
  }
}

export function removeOfflineRecord(alertId: string, storage?: StorageLike): string | null {
  try {
    const target = storage ?? window.localStorage;
    const queue = loadOfflineQueue(target);
    if (queue.warning) return queue.warning;
    const item = queue.items.find((current) => current.alert.id === alertId);
    return item ? removeQueueItem(alertId, item.updatedAt, target) : null;
  } catch {
    return "The offline queue could not be updated. Check available browser storage.";
  }
}

export function removeInactiveOfflineRecords(
  alerts: AlertRecord[],
  storage?: StorageLike,
): OfflineQueueCleanupResult {
  let target: StorageLike;
  try {
    target = storage ?? window.localStorage;
  } catch {
    return {
      alerts,
      items: [],
      removedCount: 0,
      warning: "Offline queue storage could not be accessed. Keep this browser data intact.",
    };
  }
  const queue = loadOfflineQueue(target);
  if (queue.warning) {
    return { alerts, items: queue.items, removedCount: 0, warning: queue.warning };
  }

  const recoveredAlerts = recoverQueuedAlerts(alerts, queue.items);
  const alertById = new Map(recoveredAlerts.map((alert) => [alert.id, alert]));
  const items = queue.items.filter((item) => alertById.get(item.alert.id)?.status === "ACTIVE");
  const removedCount = queue.items.length - items.length;
  if (removedCount === 0) {
    return { alerts: recoveredAlerts, items, removedCount, warning: null };
  }

  const historyWarning = saveAlerts(recoveredAlerts, target);
  if (historyWarning) {
    return {
      alerts: recoveredAlerts,
      items: queue.items,
      removedCount: 0,
      warning: `${historyWarning} Inactive records remain in the offline queue.`,
    };
  }
  const queueWarning = saveQueue(items, target);
  return {
    alerts: recoveredAlerts,
    items: queueWarning ? queue.items : items,
    removedCount: queueWarning ? 0 : removedCount,
    warning: queueWarning
      ? `${queueWarning} Inactive records remain in the previous local queue copy.`
      : null,
  };
}

export function hasConfiguredSyncEndpoint(
  endpoint: string | null | undefined,
  origin = typeof window === "undefined" ? "" : window.location.origin,
): boolean {
  if (!endpoint?.trim() || !origin) return false;
  try {
    return new URL(endpoint, origin).origin === origin;
  } catch {
    return false;
  }
}

export async function syncPendingOfflineRecords(
  endpoint: string | null | undefined,
  options: {
    storage?: StorageLike;
    fetcher?: FetchLike;
    now?: () => Date;
    origin?: string;
  } = {},
): Promise<OfflineSyncResult> {
  const queue = loadOfflineQueue(options.storage);
  const endpointAvailable = hasConfiguredSyncEndpoint(endpoint, options.origin);
  if (queue.warning) {
    return {
      items: queue.items,
      attemptedCount: 0,
      acknowledgedCount: 0,
      endpointAvailable,
      warning: queue.warning,
    };
  }
  if (!endpointAvailable) {
    return {
      items: queue.items,
      attemptedCount: 0,
      acknowledgedCount: 0,
      endpointAvailable: false,
      warning: queue.items.length > 0
        ? "No same-origin SOS sync endpoint is configured. Records remain pending on this device only."
        : null,
    };
  }

  const target = options.storage ?? window.localStorage;
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  const syncEndpoint = endpoint!.trim();
  const now = options.now ?? (() => new Date());
  let attemptedCount = 0;
  let acknowledgedCount = 0;
  let warning: string | null = null;
  const processedIds = new Set<string>();

  for (const queuedItem of queue.items) {
    if (processedIds.has(queuedItem.alert.id)) continue;
    processedIds.add(queuedItem.alert.id);
    const currentQueue = loadOfflineQueue(target);
    if (currentQueue.warning) {
      warning = currentQueue.warning;
      break;
    }
    const item = currentQueue.items.find((current) => current.alert.id === queuedItem.alert.id);
    if (!item) continue;
    const attemptedItem: OfflineQueueItem = {
      ...item,
      attempts: item.attempts + 1,
      lastAttemptAt: now().toISOString(),
      lastError: null,
    };
    const beforeAttemptWarning = replaceQueueItem(attemptedItem, target);
    if (beforeAttemptWarning) {
      warning = `${beforeAttemptWarning} No network attempt was made, and the record remains pending locally.`;
      break;
    }

    attemptedCount += 1;
    try {
      const response = await fetcher(syncEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `${item.alert.id}:${item.updatedAt}`,
        },
        body: JSON.stringify({ alert: item.alert, updatedAt: item.updatedAt }),
      });
      if (!response.ok) {
        warning = await retainFailedAttempt(
          attemptedItem,
          `The sync endpoint returned HTTP ${response.status}.`,
          target,
        );
        break;
      }

      const removeWarning = removeQueueItem(item.alert.id, item.updatedAt, target);
      if (removeWarning) {
        warning = `${removeWarning} The endpoint acknowledged this snapshot; any remaining local copy stays pending.`;
        break;
      }
      acknowledgedCount += 1;
    } catch {
      warning = await retainFailedAttempt(
        attemptedItem,
        "The network attempt failed.",
        target,
      );
      break;
    }
  }

  const latest = loadOfflineQueue(target);
  return {
    items: latest.items,
    attemptedCount,
    acknowledgedCount,
    endpointAvailable: true,
    warning: warning ?? latest.warning,
  };
}

export function recoverQueuedAlerts(
  alerts: AlertRecord[],
  items: OfflineQueueItem[],
): AlertRecord[] {
  const recovered = new Map(alerts.map((alert) => [alert.id, alert]));
  for (const item of items) {
    const existing = recovered.get(item.alert.id);
    if (existing && existing.status !== "ACTIVE") continue;
    if (item.alert.status !== "ACTIVE" || !existing || item.updatedAt >= latestAlertActivity(existing)) {
      recovered.set(item.alert.id, item.alert);
    }
  }
  return [...recovered.values()].sort((left, right) => Date.parse(left.activatedAt) - Date.parse(right.activatedAt));
}

export function reconcileOfflineQueueLocally(
  alerts: AlertRecord[],
  storage?: StorageLike,
): OfflineReconciliationResult {
  let target: StorageLike;
  try {
    target = storage ?? window.localStorage;
  } catch {
    return {
      alerts,
      reconciledCount: 0,
      pendingCount: 0,
      warning: "Offline queue storage could not be accessed. Keep this browser data intact.",
    };
  }
  const queue = loadOfflineQueue(target);
  if (queue.warning) {
    return { alerts, reconciledCount: 0, pendingCount: queue.items.length, warning: queue.warning };
  }
  if (queue.items.length === 0) {
    return { alerts, reconciledCount: 0, pendingCount: 0, warning: null };
  }

  const recovered = recoverQueuedAlerts(alerts, queue.items);
  const reconciledAt = new Date().toISOString();
  const queueIds = new Set(queue.items.map((item) => item.alert.id));
  const offlineQueueIds = new Set(queue.items
    .filter((item) => item.alert.events.some((event) => event.type === "offline_queued"))
    .map((item) => item.alert.id));
  const nextAlerts = recovered.map((alert) => queueIds.has(alert.id)
    && offlineQueueIds.has(alert.id)
    && !alert.events.some((event) => event.type === "offline_reconciled")
    ? {
      ...alert,
      events: [...alert.events, {
        id: createId("event"),
        type: "offline_reconciled" as const,
        timestamp: reconciledAt,
        message: "Offline record reconciled with this browser's history. No remote service was contacted.",
      }],
    }
    : alert);

  const saveWarning = saveAlerts(nextAlerts, target);
  if (saveWarning) {
    return {
      alerts,
      reconciledCount: 0,
      pendingCount: queue.items.length,
      warning: `${saveWarning} Offline records remain queued on this device.`,
    };
  }

  const latestAlerts = new Map(nextAlerts.map((alert) => [alert.id, alert]));
  const queueWarning = saveQueue(queue.items.map((item) => ({
    ...item,
    alert: latestAlerts.get(item.alert.id) ?? item.alert,
    updatedAt: latestAlerts.has(item.alert.id) ? reconciledAt : item.updatedAt,
  })), target);
  return {
    alerts: nextAlerts,
    reconciledCount: queue.items.length,
    pendingCount: queue.items.length,
    warning: queueWarning
      ? `${queueWarning} Records remain in the previous local queue copy.`
      : null,
  };
}

function replaceQueueItem(item: OfflineQueueItem, storage: StorageLike): string | null {
  const queue = loadOfflineQueue(storage);
  if (queue.warning) return queue.warning;
  if (!queue.items.some((current) => current.alert.id === item.alert.id)) {
    return "The pending record disappeared before it could be synchronized.";
  }
  return saveQueue(queue.items.map((current) => current.alert.id === item.alert.id ? item : current), storage);
}

function removeQueueItem(alertId: string, expectedUpdatedAt: string, storage: StorageLike): string | null {
  const queue = loadOfflineQueue(storage);
  if (queue.warning) return queue.warning;
  const current = queue.items.find((item) => item.alert.id === alertId);
  if (!current) return null;
  if (current.updatedAt !== expectedUpdatedAt) {
    return "A newer local snapshot remains pending and will be retried with its own idempotency key.";
  }
  return saveQueue(queue.items.filter((item) => item.alert.id !== alertId), storage);
}

async function retainFailedAttempt(
  item: OfflineQueueItem,
  message: string,
  storage: StorageLike,
): Promise<string> {
  const queue = loadOfflineQueue(storage);
  if (queue.warning) {
    return `${message} The record remains pending locally, but retry details could not be read.`;
  }
  const current = queue.items.find((queued) => queued.alert.id === item.alert.id);
  if (!current) return `${message} No pending local copy was found to update.`;
  if (current.updatedAt !== item.updatedAt) {
    return `${message} A newer local snapshot remains pending for retry.`;
  }
  const warning = replaceQueueItem({ ...current, lastError: message }, storage);
  return warning
    ? `${warning} The record remains pending locally; its retry details may not have been saved.`
    : `${message} The record remains pending on this device only.`;
}

function saveQueue(items: OfflineQueueItem[], storage: StorageLike): string | null {
  try {
    storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify({ version: 1, items }));
    return null;
  } catch {
    return "The offline queue could not be saved. Check available browser storage.";
  }
}

function latestAlertActivity(alert: AlertRecord): string {
  return alert.events.reduce(
    (latest, event) => event.timestamp > latest ? event.timestamp : latest,
    alert.activatedAt,
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
