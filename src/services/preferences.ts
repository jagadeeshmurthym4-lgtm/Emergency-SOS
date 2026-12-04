export const PREFERENCES_STORAGE_KEY = "emergency-sos.preferences.v1";

export type SafetyPreferences = {
  sosCountdownSeconds: 3 | 4 | 5;
  hapticsEnabled: boolean;
  voiceEnabled: boolean;
  countryRegion: "India" | "Other region";
};

export const defaultPreferences: SafetyPreferences = {
  sosCountdownSeconds: 3,
  hapticsEnabled: false,
  voiceEnabled: true,
  countryRegion: "India",
};

export function loadPreferences(): SafetyPreferences {
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return defaultPreferences;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return defaultPreferences;
    const value = parsed as Record<string, unknown>;
    return {
      sosCountdownSeconds: value.sosCountdownSeconds === 4 || value.sosCountdownSeconds === 5
        ? value.sosCountdownSeconds
        : 3,
      hapticsEnabled: value.hapticsEnabled === true,
      voiceEnabled: value.voiceEnabled !== false,
      countryRegion: value.countryRegion === "Other region" ? "Other region" : "India",
    };
  } catch {
    return defaultPreferences;
  }
}

export function savePreferences(preferences: SafetyPreferences): string | null {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    return null;
  } catch {
    return "Settings could not be saved on this device.";
  }
}
