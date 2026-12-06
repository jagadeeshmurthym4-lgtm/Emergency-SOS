import { loadAlerts, ALERT_STORAGE_KEY } from "./alerts";
import { loadContacts, CONTACT_STORAGE_KEY } from "./contacts";
import { OFFLINE_QUEUE_STORAGE_KEY, loadOfflineQueue } from "./offlineQueue";
import { isLanguage, LANGUAGE_STORAGE_KEY } from "./language";

export const PROFILE_STORAGE_KEY = "emergency-sos.profile.v1";
export const PREFERENCES_STORAGE_KEY = "emergency-sos.preferences.v1";
export const APP_STORAGE_PREFIX = "emergency-sos.";
const BACKUP_STORAGE_KEYS = new Set([
  ALERT_STORAGE_KEY,
  CONTACT_STORAGE_KEY,
  OFFLINE_QUEUE_STORAGE_KEY,
  PROFILE_STORAGE_KEY,
  PREFERENCES_STORAGE_KEY,
  LANGUAGE_STORAGE_KEY,
]);

export type MedicalId = {
  bloodGroup: string;
  allergies: string;
  medications: string;
  iceNotes: string;
};

export type StoredProfile = {
  name: string;
  phoneNumbers: string[];
  medicalId: MedicalId;
};

export type AppPreferences = {
  haptics: boolean;
  holdSeconds: number;
  voiceCommands: boolean;
  region: string;
};

export const EMPTY_MEDICAL_ID: MedicalId = {
  bloodGroup: "",
  allergies: "",
  medications: "",
  iceNotes: "",
};

export const DEFAULT_PREFERENCES: AppPreferences = {
  haptics: true,
  holdSeconds: 2,
  voiceCommands: true,
  region: "IN",
};

export function loadStoredProfile(storage?: Storage): StoredProfile {
  try {
    const raw = (storage ?? window.localStorage).getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { name: "", phoneNumbers: [], medicalId: EMPTY_MEDICAL_ID };
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || parsed.optIn !== true ||
      !isRecord(parsed.profile) || !isRecord(parsed.medicalId)) {
      return { name: "", phoneNumbers: [], medicalId: EMPTY_MEDICAL_ID };
    }
    const { name, phoneNumbers } = parsed.profile;
    const medicalId = parseMedicalId(parsed.medicalId);
    if (typeof name !== "string" || name.length > 80 ||
      !Array.isArray(phoneNumbers) || phoneNumbers.some((phone) => typeof phone !== "string" || phone.length > 30) ||
      !medicalId) {
      return { name: "", phoneNumbers: [], medicalId: EMPTY_MEDICAL_ID };
    }
    return { name, phoneNumbers, medicalId };
  } catch {
    return { name: "", phoneNumbers: [], medicalId: EMPTY_MEDICAL_ID };
  }
}

export function hasStoredProfileOptIn(storage?: Storage): boolean {
  try {
    const raw = (storage ?? window.localStorage).getItem(PROFILE_STORAGE_KEY);
    if (!raw) return false;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1 || value.optIn !== true ||
      !isRecord(value.profile) || !isRecord(value.medicalId)) return false;
    const medicalId = parseMedicalId(value.medicalId);
    const { name, phoneNumbers } = value.profile;
    return medicalId !== null && typeof name === "string" && name.length <= 80 &&
      Array.isArray(phoneNumbers) && phoneNumbers.every((phone) => typeof phone === "string" && phone.length <= 30);
  } catch {
    return false;
  }
}

export function saveStoredProfile(
  profile: Omit<StoredProfile, "medicalId">,
  medicalId: MedicalId,
  optedIn: boolean,
  storage?: Storage,
): string | null {
  try {
    const target = storage ?? window.localStorage;
    if (!optedIn) {
      target.removeItem(PROFILE_STORAGE_KEY);
      return null;
    }
    if (
      profile.name.length > 80 ||
      profile.phoneNumbers.some((phone) => phone.length > 30) ||
      Object.values(medicalId).some((value) => value.length > 1000)
    ) return "Profile and Medical ID details exceed the allowed length.";
    target.setItem(PROFILE_STORAGE_KEY, JSON.stringify({
      version: 1,
      optIn: true,
      profile,
      medicalId,
    }));
    return null;
  } catch {
    return "Profile and Medical ID could not be saved on this device.";
  }
}

export function loadPreferences(storage?: Storage): AppPreferences {
  try {
    const raw = (storage ?? window.localStorage).getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) ||
      typeof value.haptics !== "boolean" ||
      typeof value.holdSeconds !== "number" || !Number.isInteger(value.holdSeconds) || value.holdSeconds < 2 || value.holdSeconds > 5 ||
      typeof value.voiceCommands !== "boolean" ||
      typeof value.region !== "string" || !/^[A-Z]{2}$/.test(value.region)) {
      return DEFAULT_PREFERENCES;
    }
    return {
      haptics: value.haptics,
      holdSeconds: value.holdSeconds,
      voiceCommands: value.voiceCommands,
      region: value.region,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(preferences: AppPreferences, storage?: Storage): string | null {
  try {
    if (!Number.isInteger(preferences.holdSeconds) || preferences.holdSeconds < 2 || preferences.holdSeconds > 5 ||
      !/^[A-Z]{2}$/.test(preferences.region)) return "Settings are invalid and were not saved.";
    (storage ?? window.localStorage).setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    return null;
  } catch {
    return "Settings could not be saved on this device.";
  }
}

export function exportLocalBackup(storage?: Storage): string {
  const records: Record<string, string> = {};
  const target = storage ?? window.localStorage;
  for (let index = 0; index < target.length; index += 1) {
    const key = target.key(index);
    if (key?.startsWith(APP_STORAGE_PREFIX)) {
      const value = target.getItem(key);
      if (value !== null) records[key] = value;
    }
  }
  return JSON.stringify({ format: "emergency-sos-backup", version: 1, records }, null, 2);
}

export function importLocalBackup(json: string, storage?: Storage): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "Backup is not valid JSON.";
  }
  if (!isRecord(parsed) || parsed.format !== "emergency-sos-backup" || parsed.version !== 1 ||
    !isRecord(parsed.records)) {
    return "Backup format is not supported or contains invalid records.";
  }

  const records: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.records)) {
    if (!BACKUP_STORAGE_KEYS.has(key) || typeof value !== "string") {
      return "Backup format is not supported or contains invalid records.";
    }
    records[key] = value;
  }
  if (records[LANGUAGE_STORAGE_KEY] !== undefined && !isLanguage(records[LANGUAGE_STORAGE_KEY])) {
    return "Backup contains an invalid language preference.";
  }
  const staged = new Map<string, string>();
  const stagedStorage: Storage = {
    get length() { return staged.size; },
    clear: () => staged.clear(),
    key: (index) => Array.from(staged.keys())[index] ?? null,
    getItem: (key) => staged.get(key) ?? null,
    removeItem: (key) => { staged.delete(key); },
    setItem: (key, value) => { staged.set(key, value); },
  };
  for (const [key, value] of Object.entries(records)) stagedStorage.setItem(key, value);

  if (records[ALERT_STORAGE_KEY] !== undefined && loadAlerts(stagedStorage).warning) return "Backup contains invalid SOS records.";
  if (records[CONTACT_STORAGE_KEY] !== undefined && loadContacts(stagedStorage).warning) return "Backup contains invalid contacts.";
  if (records[OFFLINE_QUEUE_STORAGE_KEY] !== undefined && loadOfflineQueue(stagedStorage).warning) return "Backup contains an invalid offline queue.";
  if (records[PROFILE_STORAGE_KEY] !== undefined) {
    const profileStorage = createRecordStorage(records);
    if (!hasStoredProfileOptIn(profileStorage)) {
      return "Backup contains invalid opted-in profile or Medical ID data.";
    }
  }
  if (records[PREFERENCES_STORAGE_KEY] !== undefined) {
    const preferencesStorage = createRecordStorage(records);
    const preferences = loadPreferences(preferencesStorage);
    try {
      if (JSON.stringify(preferences) !== JSON.stringify(JSON.parse(records[PREFERENCES_STORAGE_KEY]))) {
        return "Backup contains invalid settings.";
      }
    } catch {
      return "Backup contains invalid settings.";
    }
  }

  const target = storage ?? window.localStorage;
  const previous = new Map<string, string>();
  try {
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (key?.startsWith(APP_STORAGE_PREFIX)) {
        const value = target.getItem(key);
        if (value !== null) previous.set(key, value);
      }
    }
    for (const key of Array.from(previous.keys())) target.removeItem(key);
    for (const key of Object.keys(records)) {
      target.setItem(key, records[key]);
    }
    return null;
  } catch {
    try {
      for (let index = target.length - 1; index >= 0; index -= 1) {
        const key = target.key(index);
        if (key?.startsWith(APP_STORAGE_PREFIX)) target.removeItem(key);
      }
      for (const [key, value] of previous) target.setItem(key, value);
    } catch {
      return "Backup import failed and the previous browser data could not be fully restored.";
    }
    return "Backup could not be imported because browser storage is unavailable.";
  }
}

function createRecordStorage(records: Record<string, string>): Storage {
  return {
    get length() { return Object.keys(records).length; },
    clear: () => {},
    key: (index) => Object.keys(records)[index] ?? null,
    getItem: (key) => records[key] ?? null,
    removeItem: () => {},
    setItem: () => {},
  };
}

function parseMedicalId(value: unknown): MedicalId | null {
  if (!isRecord(value)) return null;
  const { bloodGroup, allergies, medications, iceNotes } = value;
  if (typeof bloodGroup !== "string" || bloodGroup.length > 1000 ||
    typeof allergies !== "string" || allergies.length > 1000 ||
    typeof medications !== "string" || medications.length > 1000 ||
    typeof iceNotes !== "string" || iceNotes.length > 1000) return null;
  return {
    bloodGroup,
    allergies,
    medications,
    iceNotes,
  };
}

export function clearLocalAppData(storage?: Storage): string | null {
  try {
    const target = storage ?? window.localStorage;
    const keys: string[] = [];
    for (let index = 0; index < target.length; index += 1) {
      const key = target.key(index);
      if (key?.startsWith(APP_STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => target.removeItem(key));
    return null;
  } catch {
    return "Emergency SOS local data could not be cleared.";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
