import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALERT_STORAGE_KEY } from "./alerts";
import {
  enqueueOfflineRecord,
  hasConfiguredSyncEndpoint,
  loadOfflineQueue,
  OFFLINE_QUEUE_STORAGE_KEY,
  removeInactiveOfflineRecords,
  removeOfflineRecord,
  reconcileOfflineQueueLocally,
  syncPendingOfflineRecords,
} from "./offlineQueue";
import type { AlertRecord } from "../types";

const storage = window.localStorage;

function makeAlert(id = "sos-offline-test"): AlertRecord {
  const timestamp = new Date().toISOString();
  return {
    id,
    activatedAt: timestamp,
    status: "ACTIVE",
    origin: "self",
    location: {
      latitude: 37.7749,
      longitude: -122.4194,
      accuracy: 10,
      capturedAt: timestamp,
      mapsUrl: "https://www.google.com/maps/search/?api=1&query=37.7749%2C-122.4194",
    },
    locationState: "captured",
    locationError: null,
    events: [{
      id: `${id}-event`,
      type: "sos_initiated",
      timestamp,
      message: "Saved on this device.",
    }],
  };
}

describe("offline SOS queue", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps the newest local snapshot for each alert", () => {
    const first = makeAlert();
    const updated = {
      ...first,
      events: [...first.events, {
        id: "sos-offline-update",
        type: "location_captured" as const,
        timestamp: new Date(Date.now() + 1_000).toISOString(),
        message: "Location snapshot saved locally.",
      }],
    };

    expect(enqueueOfflineRecord(first)).toBeNull();
    expect(enqueueOfflineRecord(updated)).toBeNull();
    const queue = loadOfflineQueue();
    expect(queue.warning).toBeNull();
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]?.alert.events).toHaveLength(2);
  });

  it("removes only the cleared record from the pending queue", () => {
    const clearedAlert = makeAlert("sos-cleared");
    const otherAlert = makeAlert("sos-still-active");
    enqueueOfflineRecord(clearedAlert);
    enqueueOfflineRecord(otherAlert);

    expect(removeOfflineRecord(clearedAlert.id)).toBeNull();

    expect(loadOfflineQueue().items.map((item) => item.alert.id)).toEqual([otherAlert.id]);
  });

  it("migrates inactive legacy queue records into history before removing them", () => {
    const activeAlert = makeAlert("sos-still-active");
    const cancelledAlert: AlertRecord = {
      ...makeAlert("sos-cancelled"),
      status: "CANCELLED",
      events: [{
        id: "sos-cancelled-event",
        type: "alert_cancelled",
        timestamp: new Date(Date.now() + 1_000).toISOString(),
        message: "The local SOS record was cancelled.",
      }],
    };
    enqueueOfflineRecord(activeAlert);
    enqueueOfflineRecord(cancelledAlert);

    const result = removeInactiveOfflineRecords([]);

    expect(result.warning).toBeNull();
    expect(result.removedCount).toBe(1);
    expect(result.alerts.map((alert) => alert.id)).toEqual([activeAlert.id, cancelledAlert.id]);
    expect(result.items.map((item) => item.alert.id)).toEqual([activeAlert.id]);
    expect(JSON.parse(localStorage.getItem(ALERT_STORAGE_KEY) ?? "null").alerts)
      .toContainEqual(expect.objectContaining({ id: cancelledAlert.id, status: "CANCELLED" }));
    expect(loadOfflineQueue().items.map((item) => item.alert.id)).toEqual([activeAlert.id]);
  });

  it("recovers queued records into local history while retaining them as pending", () => {
    const alert = makeAlert();
    alert.events.push({
      id: `${alert.id}-offline-queued`,
      type: "offline_queued",
      timestamp: alert.activatedAt,
      message: "Saved to this device's offline queue.",
    });
    expect(enqueueOfflineRecord(alert)).toBeNull();

    const result = reconcileOfflineQueueLocally([]);

    expect(result.warning).toBeNull();
    expect(result.reconciledCount).toBe(1);
    expect(result.pendingCount).toBe(1);
    expect(result.alerts[0]?.id).toBe(alert.id);
    expect(result.alerts[0]?.events.at(-1)?.type).toBe("offline_reconciled");
    expect(JSON.parse(localStorage.getItem(ALERT_STORAGE_KEY) ?? "null").alerts).toHaveLength(1);
    expect(loadOfflineQueue().items).toHaveLength(1);
  });

  it("does not label a previously online record as reconciled from offline mode", () => {
    const alert = makeAlert();
    enqueueOfflineRecord(alert);

    const result = reconcileOfflineQueueLocally([]);

    expect(result.alerts[0]?.events.some((event) => event.type === "offline_reconciled")).toBe(false);
    expect(result.pendingCount).toBe(1);
  });

  it("retains queued data when local history cannot be written", () => {
    const alert = makeAlert();
    expect(enqueueOfflineRecord(alert)).toBeNull();
    const failingStorage = {
      getItem: storage.getItem.bind(storage),
      setItem(key: string, value: string) {
        if (key === ALERT_STORAGE_KEY) throw new Error("quota");
        storage.setItem(key, value);
      },
      removeItem: storage.removeItem.bind(storage),
    };

    const result = reconcileOfflineQueueLocally([], failingStorage);

    expect(result.warning).toMatch(/remain queued/);
    expect(result.pendingCount).toBe(1);
    expect(loadOfflineQueue().items).toHaveLength(1);
  });

  it("reports when browser storage is unavailable without throwing", () => {
    const unavailableStorage = {
      getItem() { throw new Error("storage blocked"); },
      setItem() { throw new Error("storage blocked"); },
      removeItem() { throw new Error("storage blocked"); },
    };

    expect(enqueueOfflineRecord(makeAlert(), unavailableStorage)).toMatch(/could not be read from this device/);
    const result = reconcileOfflineQueueLocally([], unavailableStorage);
    expect(result.warning).toMatch(/could not be read from this device/);
    expect(result.alerts).toEqual([]);
  });

  it("recognizes only configured same-origin sync endpoints", () => {
    expect(hasConfiguredSyncEndpoint(null, "https://sos.example.test")).toBe(false);
    expect(hasConfiguredSyncEndpoint("/api/sos/sync", "https://sos.example.test")).toBe(true);
    expect(hasConfiguredSyncEndpoint("https://other.example.test/sync", "https://sos.example.test")).toBe(false);
  });

  it("keeps records local-only and makes no request when no endpoint is configured", async () => {
    enqueueOfflineRecord(makeAlert());
    const fetcher = vi.fn();

    const result = await syncPendingOfflineRecords(null, { storage, fetcher });

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.endpointAvailable).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.warning).toMatch(/remain pending on this device only/);
  });

  it("does not attempt a request unless the retry metadata is persisted first", async () => {
    const alert = makeAlert();
    enqueueOfflineRecord(alert);
    const failingStorage = {
      getItem: storage.getItem.bind(storage),
      setItem(key: string, value: string) {
        if (key === OFFLINE_QUEUE_STORAGE_KEY) throw new Error("quota");
        storage.setItem(key, value);
      },
      removeItem: storage.removeItem.bind(storage),
    };
    const fetcher = vi.fn();

    const result = await syncPendingOfflineRecords("/api/sos/sync", {
      storage: failingStorage,
      fetcher,
      origin: "https://sos.example.test",
    });

    expect(fetcher).not.toHaveBeenCalled();
    expect(result.attemptedCount).toBe(0);
    expect(result.items).toHaveLength(1);
    expect(result.warning).toMatch(/No network attempt was made/);
  });

  it("persists the latest location and retry metadata before sending the request", async () => {
    const alert = makeAlert();
    enqueueOfflineRecord(alert);
    const fetcher = vi.fn(async (_input: string, init?: RequestInit) => {
      const saved = loadOfflineQueue(storage).items[0];
      expect(saved?.attempts).toBe(1);
      expect(saved?.lastAttemptAt).toBe("2026-02-01T10:00:00.000Z");
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
      expect(body).toMatchObject({ alert: { location: alert.location } });
      return { ok: false, status: 503 };
    });

    await syncPendingOfflineRecords("/api/sos/sync", {
      storage,
      fetcher,
      origin: "https://sos.example.test",
      now: () => new Date("2026-02-01T10:00:00.000Z"),
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("keeps a newer local snapshot pending if it changes during an in-flight request", async () => {
    const alert = makeAlert();
    const newerAlert = {
      ...alert,
      events: [...alert.events, {
        id: `${alert.id}-updated`,
        type: "location_captured" as const,
        timestamp: new Date(Date.now() + 1_000).toISOString(),
        message: "New location snapshot.",
      }],
    };
    enqueueOfflineRecord(alert);
    const fetcher = vi.fn(async () => {
      expect(enqueueOfflineRecord(newerAlert)).toBeNull();
      return { ok: true, status: 200 };
    });

    const result = await syncPendingOfflineRecords("/api/sos/sync", {
      storage,
      fetcher,
      origin: "https://sos.example.test",
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.alert.events).toHaveLength(2);
    expect(result.warning).toMatch(/newer local snapshot remains pending/);
    expect(result.acknowledgedCount).toBe(0);
  });

  it("retains a failed retry and retries with the same idempotency key after reconnect", async () => {
    const alert = makeAlert();
    enqueueOfflineRecord(alert);
    const idempotencyKey = `${alert.id}:${loadOfflineQueue(storage).items[0]?.updatedAt}`;
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    const options = {
      storage,
      fetcher,
      origin: "https://sos.example.test",
      now: () => new Date("2026-02-01T10:00:00.000Z"),
    };

    const firstAttempt = await syncPendingOfflineRecords("/api/sos/sync", options);
    expect(firstAttempt.items).toHaveLength(1);
    expect(firstAttempt.items[0]?.attempts).toBe(1);
    expect(firstAttempt.items[0]?.lastError).toContain("HTTP 503");
    expect(firstAttempt.warning).toMatch(/remains pending on this device only/);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: { "Idempotency-Key": idempotencyKey },
    });

    const retryAfterReconnect = await syncPendingOfflineRecords("/api/sos/sync", options);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
      headers: { "Idempotency-Key": idempotencyKey },
    });
    expect(retryAfterReconnect.items).toHaveLength(0);
    expect(retryAfterReconnect.acknowledgedCount).toBe(1);
  });
});
