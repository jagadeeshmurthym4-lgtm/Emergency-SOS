export const PROFILE_STORAGE_KEY = "emergency-sos.profile.v1";

export type UserProfile = {
  name: string;
  phoneNumbers: string[];
  bloodGroup: string;
  allergies: string;
  medications: string;
  iceNotes: string;
  persistLocally: boolean;
};

export const emptyProfile: UserProfile = {
  name: "",
  phoneNumbers: [],
  bloodGroup: "",
  allergies: "",
  medications: "",
  iceNotes: "",
  persistLocally: false,
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function loadProfile(storage?: StorageLike): UserProfile {
  try {
    const raw = (storage ?? window.localStorage).getItem(PROFILE_STORAGE_KEY);
    if (!raw) return emptyProfile;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.profile)) return emptyProfile;
    const value = parsed.profile;
    if (
      typeof value.name !== "string" ||
      !Array.isArray(value.phoneNumbers) ||
      !value.phoneNumbers.every((phone) => typeof phone === "string") ||
      typeof value.bloodGroup !== "string" ||
      typeof value.allergies !== "string" ||
      typeof value.medications !== "string" ||
      typeof value.iceNotes !== "string" ||
      value.persistLocally !== true
    ) return emptyProfile;

    return {
      name: value.name.slice(0, 80),
      phoneNumbers: value.phoneNumbers.slice(0, 10).map((phone) => phone.slice(0, 30)),
      bloodGroup: value.bloodGroup.slice(0, 20),
      allergies: value.allergies.slice(0, 500),
      medications: value.medications.slice(0, 500),
      iceNotes: value.iceNotes.slice(0, 500),
      persistLocally: true,
    };
  } catch {
    return emptyProfile;
  }
}

export function saveProfile(profile: UserProfile, storage?: StorageLike): string | null {
  try {
    const target = storage ?? window.localStorage;
    if (!profile.persistLocally) {
      target.removeItem(PROFILE_STORAGE_KEY);
      return null;
    }
    target.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ version: 1, profile }));
    return null;
  } catch {
    return "Profile could not be saved on this device. Check available browser storage.";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
