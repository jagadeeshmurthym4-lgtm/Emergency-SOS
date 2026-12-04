import { beforeEach, describe, expect, it } from "vitest";
import {
  clearLocalAppData,
  exportLocalBackup,
  importLocalBackup,
  loadPreferences,
  loadStoredProfile,
  savePreferences,
  saveStoredProfile,
  PROFILE_STORAGE_KEY,
  PREFERENCES_STORAGE_KEY,
  type MedicalId,
} from "./localData";

const medicalId: MedicalId = {
  bloodGroup: "O+",
  allergies: "None known",
  medications: "",
  iceNotes: "",
};

describe("opt-in local profile and backup data", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("does not persist profile or Medical ID until the user opts in", () => {
    expect(saveStoredProfile({ name: "Riya", phoneNumbers: [] }, medicalId, false)).toBeNull();
    expect(localStorage.getItem(PROFILE_STORAGE_KEY)).toBeNull();

    expect(saveStoredProfile({ name: "Riya", phoneNumbers: [] }, medicalId, true)).toBeNull();
    expect(loadStoredProfile()).toEqual({ name: "Riya", phoneNumbers: [], medicalId });
  });

  it("rejects malformed or below-minimum hold preferences", () => {
    expect(savePreferences({ haptics: true, holdSeconds: 1, voiceCommands: true, region: "IN" })).toContain("invalid");
    expect(loadPreferences().holdSeconds).toBe(2);
    expect(savePreferences({ haptics: false, holdSeconds: 3, voiceCommands: false, region: "US" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "null")).toMatchObject({ holdSeconds: 3, region: "US" });
  });

  it("validates a JSON backup before replacing app data and can clear only app-owned keys", () => {
    localStorage.setItem("emergency-sos.contacts.v1", JSON.stringify({ version: 1, contacts: [] }));
    localStorage.setItem("unrelated-app.setting", "keep");
    const backup = exportLocalBackup();
    localStorage.setItem("emergency-sos.preferences.v1", JSON.stringify({ stale: true }));

    expect(importLocalBackup("{")).toContain("valid JSON");
    expect(localStorage.getItem("emergency-sos.preferences.v1")).toContain("stale");
    expect(importLocalBackup(backup)).toBeNull();
    expect(localStorage.getItem("emergency-sos.preferences.v1")).toBeNull();
    expect(localStorage.getItem("emergency-sos.contacts.v1")).not.toBeNull();

    expect(clearLocalAppData()).toBeNull();
    expect(localStorage.getItem("emergency-sos.contacts.v1")).toBeNull();
    expect(localStorage.getItem("unrelated-app.setting")).toBe("keep");
  });

  it("rejects invalid contacts in a backup without modifying existing data", () => {
    localStorage.setItem("keep", "value");
    const invalidBackup = JSON.stringify({
      format: "emergency-sos-backup",
      version: 1,
      records: {
        "emergency-sos.contacts.v1": JSON.stringify({ version: 1, contacts: [{ name: "Invalid" }] }),
      },
    });

    expect(importLocalBackup(invalidBackup)).toContain("invalid contacts");
    expect(localStorage.getItem("keep")).toBe("value");
  });

  it("rejects unrecognized application storage keys in a backup", () => {
    const backup = JSON.stringify({
      format: "emergency-sos-backup",
      version: 1,
      records: { "emergency-sos.unrecognized.v1": JSON.stringify({ value: "unexpected" }) },
    });
    expect(importLocalBackup(backup)).toContain("invalid records");
  });
});
