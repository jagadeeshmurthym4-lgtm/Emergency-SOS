import type {
  AlertEvent,
  AlertEventType,
  AlertLocation,
  AlertRecord,
  LocationState,
} from "../types";

export const ALERT_STORAGE_KEY = "emergency-sos.alerts.v1";

const alertStatuses = new Set(["ACTIVE", "CANCELLED", "RESOLVED"]);
const locationStates = new Set(["idle", "captured", "denied", "error", "unsupported"]);
const eventTypes = new Set<AlertEventType>([
  "sos_initiated",
  "location_permission_requested",
  "location_captured",
  "location_unavailable",
  "alert_cancelled",
  "alert_resolved",
  "bystander_reported",
  "offline_queued",
  "offline_reconciled",
]);

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export type AlertLoadResult = {
  alerts: AlertRecord[];
  warning: string | null;
};

export function createId(prefix: string): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") {
    return `${prefix}-${cryptoApi.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;
}

export function transitionAlertStatus(
  alert: AlertRecord,
  status: "CANCELLED" | "RESOLVED",
  event: AlertEvent,
): AlertRecord {
  const expectedEventType = status === "CANCELLED" ? "alert_cancelled" : "alert_resolved";
  if (alert.status !== "ACTIVE" || event.type !== expectedEventType) return alert;
  return { ...alert, status, events: [...alert.events, event] };
}

export function loadAlerts(storage?: StorageLike): AlertLoadResult {
  try {
    const target = storage ?? window.localStorage;
    const raw = target.getItem(ALERT_STORAGE_KEY);
    if (raw === null) return { alerts: [], warning: null };

    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.alerts)) {
      return { alerts: [], warning: "Saved alert history was invalid and has been ignored." };
    }

    const alerts = parsed.alerts.map(parseAlertRecord);
    if (alerts.some((alert) => alert === null)) {
      return { alerts: [], warning: "Saved alert history was invalid and has been ignored." };
    }

    const validAlerts = alerts.filter((alert): alert is AlertRecord => alert !== null);
    const activeAlerts = validAlerts.filter((alert) => alert.status === "ACTIVE");
    const alertIds = validAlerts.map((alert) => alert.id);
    if (activeAlerts.length > 1 || new Set(alertIds).size !== alertIds.length) {
      return { alerts: [], warning: "Saved alert history was invalid and has been ignored." };
    }

    return { alerts: validAlerts, warning: null };
  } catch {
    return { alerts: [], warning: "Saved alert history could not be read. New alerts may not persist." };
  }
}

export function saveAlerts(alerts: AlertRecord[], storage?: StorageLike): string | null {
  try {
    const target = storage ?? window.localStorage;
    target.setItem(ALERT_STORAGE_KEY, JSON.stringify({ version: 1, alerts }));
    return null;
  } catch {
    return "Alert history could not be saved on this device.";
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function parseLocation(value: unknown): AlertLocation | null {
  if (!isObject(value)) return null;
  const { latitude, longitude, accuracy, capturedAt } = value;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    typeof accuracy !== "number" ||
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    !isTimestamp(capturedAt)
  ) {
    return null;
  }

  return {
    latitude,
    longitude,
    accuracy,
    capturedAt,
    mapsUrl: createMapsUrl(latitude, longitude),
  };
}

function parseEvent(value: unknown): AlertEvent | null {
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.type !== "string" ||
    !eventTypes.has(value.type as AlertEventType) ||
    !isTimestamp(value.timestamp) ||
    typeof value.message !== "string"
  ) {
    return null;
  }

  return {
    id: value.id,
    type: value.type as AlertEventType,
    timestamp: value.timestamp,
    message: value.message,
  };
}

export function parseAlertRecord(value: unknown): AlertRecord | null {
  const incidentTypes = new Set(["accident", "medical", "other"]);
  if (
    !isObject(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    !isTimestamp(value.activatedAt) ||
    typeof value.status !== "string" ||
    !alertStatuses.has(value.status) ||
    typeof value.locationState !== "string" ||
    !locationStates.has(value.locationState) ||
    !(value.locationError === null || typeof value.locationError === "string") ||
    (value.origin !== undefined && value.origin !== "self" && value.origin !== "bystander") ||
    (value.incidentType !== undefined && (typeof value.incidentType !== "string" || !incidentTypes.has(value.incidentType))) ||
    (value.incidentNotes !== undefined && (typeof value.incidentNotes !== "string" || value.incidentNotes.length > 500)) ||
    (value.origin === "bystander" && (typeof value.incidentType !== "string" || !incidentTypes.has(value.incidentType))) ||
    !Array.isArray(value.events)
  ) {
    return null;
  }

  const location = value.location === null ? null : parseLocation(value.location);
  if (value.location !== null && location === null) return null;
  if (value.locationState === "captured" && location === null) return null;
  if (value.locationState === "idle" && location !== null) return null;

  const events = value.events.map(parseEvent);
  if (events.some((event) => event === null)) return null;

  return {
    id: value.id,
    activatedAt: value.activatedAt,
    status: value.status as AlertRecord["status"],
    origin: value.origin === "bystander" ? "bystander" : "self",
    ...(value.incidentType ? { incidentType: value.incidentType as AlertRecord["incidentType"] } : {}),
    ...(typeof value.incidentNotes === "string" ? { incidentNotes: value.incidentNotes } : {}),
    location,
    locationState: value.locationState as LocationState,
    locationError: value.locationError,
    events: events as AlertEvent[],
  };
}
