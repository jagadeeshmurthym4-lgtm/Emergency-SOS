import { useState, type ChangeEvent } from "react";
import { Download, LockKeyhole, MapPin, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Modal } from "../components/Modal";
import { ALERT_STORAGE_KEY, loadAlerts } from "../services/alerts";
import { CONTACT_STORAGE_KEY, loadContacts } from "../services/contacts";
import { loadOfflineQueue, OFFLINE_QUEUE_STORAGE_KEY, type OfflineQueueItem } from "../services/offlineQueue";
import type { SafetyPreferences } from "../services/preferences";
import type { UserProfile } from "../services/profile";
import type { AlertRecord, Contact, LocationState } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";

type BackupData = {
  alerts: AlertRecord[];
  contacts: Contact[];
  pendingRecords: OfflineQueueItem[];
  profile: UserProfile;
  preferences: SafetyPreferences;
};

export function Settings({
  locationState,
  isRequestingLocation,
  liveLocationStatus,
  preferences,
  onPreferencesChange,
  backupData,
  onRestoreBackup,
  onClearAllData,
}: {
  locationState: LocationState | null;
  isRequestingLocation: boolean;
  liveLocationStatus: LiveLocationStatus;
  preferences: SafetyPreferences;
  onPreferencesChange: (preferences: SafetyPreferences) => void;
  backupData: BackupData;
  onRestoreBackup: (data: BackupData) => void;
  onClearAllData: () => void;
}) {
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const permissionLabel = isRequestingLocation
    ? "Request in progress"
    : locationState === "captured"
      ? "Location captured"
      : locationState === "denied"
        ? "Permission denied"
        : locationState === "unsupported"
          ? "Not supported"
          : locationState === "error"
            ? "Unavailable"
            : liveLocationStatus === "available"
              ? "Location captured"
              : liveLocationStatus === "denied"
                ? "Permission denied"
                : liveLocationStatus === "requesting"
                  ? "Requesting permission"
                    : liveLocationStatus === "idle"
                      ? "Not requested"
                  : liveLocationStatus === "error"
                    ? "Unavailable"
                    : "Not supported";

  function exportBackup() {
    const backup = {
      format: "emergency-sos-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: backupData,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `emergency-sos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setBackupNotice("Backup exported. Keep the file somewhere private; it may contain sensitive personal and location data.");
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error("Backup files must be smaller than 5 MB.");
      const backup: unknown = JSON.parse(await file.text());
      if (!isRecord(backup) || backup.format !== "emergency-sos-backup" || backup.version !== 1 || !isRecord(backup.data)) {
        throw new Error("This is not a supported Emergency SOS backup.");
      }
      const data = backup.data;
      if (
        !Array.isArray(data.alerts) ||
        !Array.isArray(data.contacts) ||
        !Array.isArray(data.pendingRecords) ||
        !isUserProfile(data.profile) ||
        !isSafetyPreferences(data.preferences)
      ) throw new Error("The backup is missing required data or contains an invalid profile.");

      const serialized = new Map<string, string>([
        [ALERT_STORAGE_KEY, JSON.stringify({ version: 1, alerts: data.alerts })],
        [CONTACT_STORAGE_KEY, JSON.stringify({ version: 1, contacts: data.contacts })],
        [OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify({ version: 1, items: data.pendingRecords })],
      ]);
      const mockStorage = {
        getItem: (key: string) => serialized.get(key) ?? null,
        setItem: () => undefined,
        removeItem: () => undefined,
      };
      const alerts = loadAlerts(mockStorage);
      const contacts = loadContacts(mockStorage);
      const pendingRecords = loadOfflineQueue(mockStorage);
      if (alerts.warning || contacts.warning || pendingRecords.warning) {
        throw new Error("Backup validation failed. No data was changed.");
      }
      onRestoreBackup({
        alerts: alerts.alerts,
        contacts: contacts.contacts,
        pendingRecords: pendingRecords.items,
        profile: data.profile,
        preferences: data.preferences,
      });
      setBackupNotice("Backup restored to this device.");
    } catch (error) {
      setBackupNotice(error instanceof Error ? error.message : "The backup could not be read.");
    }
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">PRIVACY & PERMISSIONS</div><h1>Settings</h1><p>Review location access and app settings.</p></div>
      </header>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PERMISSIONS</span><h2>Location access</h2></div><span className={`permission-pill permission-pill--${locationState ?? "idle"}`}><span /> {permissionLabel}</span></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--blue"><MapPin size={18} /></div>
        <div className="setting-copy"><strong>Browser GPS</strong><span>GPS is requested only after you choose a location action or activate SOS. Nearby services keeps its location in page memory.</span></div>
        <button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Location and map privacy", message: "GPS is requested only after you choose to use your location or activate SOS. The standard OpenStreetMap tile service can see the approximate map area you view and your network address. Nearby searches send your coordinates to Overpass; route requests send your origin and selected destination coordinates to OSRM. Nearby location is kept in memory only, while a GPS snapshot added to SOS or bystander records is saved with that record on this device." })} type="button">Learn more</button>
        </div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--green"><LockKeyhole size={18} /></div>
          <div className="setting-copy"><strong>Map and location privacy</strong><span>Map tiles disclose the approximate viewed area to OpenStreetMap. Nearby coordinates are sent to Overpass for place search and to OSRM only when you request a route.</span></div>
          <ShieldCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">SAFETY PREFERENCES</span><h2>SOS and accessibility</h2></div></div>
        <label className="settings-control-row">
          <span><strong>Emergency number region</strong><small>India helplines are shown only when India is selected.</small></span>
          <select aria-label="Emergency number region" onChange={(event) => onPreferencesChange({ ...preferences, countryRegion: event.target.value as SafetyPreferences["countryRegion"] })} value={preferences.countryRegion}>
            <option>India</option>
            <option>Other region</option>
          </select>
        </label>
        <label className="settings-control-row">
          <span><strong>SOS countdown</strong><small>Tap SOS again during the countdown to cancel.</small></span>
          <select aria-label="SOS countdown duration" onChange={(event) => onPreferencesChange({ ...preferences, sosCountdownSeconds: Number(event.target.value) as SafetyPreferences["sosCountdownSeconds"] })} value={preferences.sosCountdownSeconds}>
            <option value={3}>3 seconds</option>
            <option value={4}>4 seconds</option>
            <option value={5}>5 seconds</option>
          </select>
        </label>
        <label className="settings-control-row settings-checkbox-row">
          <span><strong>Haptic countdown feedback</strong><small>Vibrate briefly when a countdown starts, if supported.</small></span>
          <input checked={preferences.hapticsEnabled} onChange={(event) => onPreferencesChange({ ...preferences, hapticsEnabled: event.target.checked })} type="checkbox" />
        </label>
        <label className="settings-control-row settings-checkbox-row">
          <span><strong>Voice controls</strong><small>Show optional browser speech controls on Overview.</small></span>
          <input checked={preferences.voiceEnabled} onChange={(event) => onPreferencesChange({ ...preferences, voiceEnabled: event.target.checked })} type="checkbox" />
        </label>
      </section>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">LOCAL DATA</span><h2>Backup and restore</h2></div></div>
        <p className="settings-data-copy">Export or restore contacts, alert history, pending records, profile, Medical ID, and preferences. Backup files are not encrypted.</p>
        <div className="settings-data-actions">
          <button className="secondary-button" onClick={exportBackup} type="button"><Download size={16} /> Export JSON backup</button>
          <label className="secondary-button settings-import-button"><Upload size={16} /> Import JSON backup<input accept="application/json,.json" aria-label="Import JSON backup" onChange={(event) => { void importBackup(event); }} type="file" /></label>
          <button className="danger-button" onClick={() => setConfirmClear(true)} type="button"><Trash2 size={16} /> Clear all local data</button>
        </div>
        {backupNotice && <p className="settings-feedback" role="status">{backupNotice}</p>}
      </section>

      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="LOCATION INFO">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
      {confirmClear && (
        <Modal onClose={() => setConfirmClear(false)} title="Clear all local data?" eyebrow="PERMANENT ACTION">
          <p className="modal-body-copy">This removes Emergency SOS contacts, profile and Medical ID, alert history, pending local records, and preferences from this browser. Download a backup first if you may need this information.</p>
          <div className="modal-actions"><button className="secondary-button" onClick={() => setConfirmClear(false)} type="button">Keep my data</button><button className="danger-button" onClick={() => { onClearAllData(); setConfirmClear(false); setBackupNotice("All Emergency SOS data was cleared from this browser."); }} type="button">Clear all local data</button></div>
        </Modal>
      )}
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUserProfile(value: unknown): value is UserProfile {
  return isRecord(value)
    && typeof value.name === "string"
    && value.name.length <= 80
    && Array.isArray(value.phoneNumbers)
    && value.phoneNumbers.length <= 10
    && value.phoneNumbers.every((phone) => typeof phone === "string")
    && value.phoneNumbers.every((phone) => phone.length <= 30)
    && typeof value.bloodGroup === "string"
    && value.bloodGroup.length <= 20
    && typeof value.allergies === "string"
    && value.allergies.length <= 500
    && typeof value.medications === "string"
    && value.medications.length <= 500
    && typeof value.iceNotes === "string"
    && value.iceNotes.length <= 500
    && typeof value.persistLocally === "boolean";
}

function isSafetyPreferences(value: unknown): value is SafetyPreferences {
  return isRecord(value)
    && (value.sosCountdownSeconds === 3 || value.sosCountdownSeconds === 4 || value.sosCountdownSeconds === 5)
    && typeof value.hapticsEnabled === "boolean"
    && typeof value.voiceEnabled === "boolean"
    && (value.countryRegion === "India" || value.countryRegion === "Other region");
}
