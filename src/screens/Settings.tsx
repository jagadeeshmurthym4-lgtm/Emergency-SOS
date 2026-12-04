import { useState, type ChangeEvent } from "react";
import { Download, LockKeyhole, MapPin, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Modal } from "../components/Modal";
import type { AppPreferences } from "../services/localData";
import type { LocationState } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";

const regions = [
  { code: "IN", label: "India" },
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "CA", label: "Canada" },
  { code: "AU", label: "Australia" },
];

export function Settings({
  locationState,
  isRequestingLocation,
  liveLocationStatus,
  preferences,
  onPreferencesChange,
  onClearLocalData,
  onExportBackup,
  onImportBackup,
  onImportSuccess,
}: {
  locationState: LocationState | null;
  isRequestingLocation: boolean;
  liveLocationStatus: LiveLocationStatus;
  preferences: AppPreferences;
  onPreferencesChange: (preferences: AppPreferences) => void;
  onClearLocalData: () => string | null;
  onExportBackup: () => string;
  onImportBackup: (json: string) => string | null;
  onImportSuccess: () => void;
}) {
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importing, setImporting] = useState(false);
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

  function updatePreference<K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) {
    onPreferencesChange({ ...preferences, [key]: value });
  }

  function exportBackup() {
    try {
      const file = new Blob([onExportBackup()], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `emergency-sos-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice({ title: "Backup exported", message: "Your local data backup was downloaded. Keep this JSON file somewhere private; it may contain personal and medical details." });
    } catch {
      setNotice({ title: "Backup unavailable", message: "The browser could not create a backup file." });
    }
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const error = onImportBackup(await file.text());
      if (error) {
        setNotice({ title: "Backup not imported", message: error });
      } else {
        onImportSuccess();
        setNotice({ title: "Backup imported", message: "Local data was validated and imported into this browser." });
      }
    } catch {
      setNotice({ title: "Backup not imported", message: "The selected backup could not be read." });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">PRIVACY & PERMISSIONS</div><h1>Settings</h1><p>Review location access, local data, and app preferences.</p></div>
      </header>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PERMISSIONS</span><h2>Location access</h2></div><span className={`permission-pill permission-pill--${locationState ?? "idle"}`}><span /> {permissionLabel}</span></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--blue"><MapPin size={18} /></div>
          <div className="setting-copy"><strong>Browser GPS</strong><span>GPS is requested only after you choose a location action or activate SOS. Nearby Services keeps its location in page memory.</span></div>
          <button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Location and map privacy", message: "GPS is requested only after you choose to use your location or activate SOS. The standard OpenStreetMap tile service can see the approximate map area you view and your network address. Nearby searches send your coordinates to Overpass; route requests send your origin and selected destination coordinates to OSRM. Nearby location is kept in memory only, while a GPS snapshot added to SOS or bystander records is saved with that record on this device." })} type="button">Learn more</button>
        </div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--green"><LockKeyhole size={18} /></div>
          <div className="setting-copy"><strong>Map and location privacy</strong><span>Map tiles disclose the approximate viewed area to OpenStreetMap. Nearby coordinates are sent to Overpass for place search and to OSRM only when you request a route.</span></div>
          <ShieldCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <section className="surface-card settings-card app-preferences">
        <div className="section-title-row"><div><span className="card-overline">ACCESSIBILITY & REGION</span><h2>App preferences</h2></div></div>
        <label className="preference-row"><span><strong>Haptic feedback</strong><small>Vibrate on supported devices when a local SOS record is created.</small></span><input checked={preferences.haptics} onChange={(event) => updatePreference("haptics", event.target.checked)} type="checkbox" /></label>
        <label className="preference-row"><span><strong>SOS hold duration</strong><small>Activation always requires at least a two-second hold.</small></span>
          <select aria-label="SOS hold duration" onChange={(event) => updatePreference("holdSeconds", Number(event.target.value))} value={preferences.holdSeconds}>
            {[2, 3, 4, 5].map((seconds) => <option key={seconds} value={seconds}>{seconds} seconds</option>)}
          </select>
        </label>
        <label className="preference-row"><span><strong>Voice commands</strong><small>Show hands-free commands with a separate confirmation step.</small></span><input checked={preferences.voiceCommands} onChange={(event) => updatePreference("voiceCommands", event.target.checked)} type="checkbox" /></label>
        <label className="preference-row"><span><strong>Country or region</strong><small>Emergency numbers are shown only for the selected supported region.</small></span>
          <select aria-label="Country or region" onChange={(event) => updatePreference("region", event.target.value)} value={preferences.region}>
            {regions.map((region) => <option key={region.code} value={region.code}>{region.label}</option>)}
          </select>
        </label>
      </section>

      <section className="surface-card settings-card local-data-settings">
        <div className="section-title-row"><div><span className="card-overline">THIS BROWSER</span><h2>Local data</h2></div><LockKeyhole size={20} /></div>
        <p className="form-hint">The app shell, helpline reference, and settings work offline. Contacts and opted-in Medical ID stay in browser storage and are never placed in the service-worker cache.</p>
        <div className="local-data-actions">
          <button className="secondary-button" onClick={exportBackup} type="button"><Download size={16} /> Export JSON backup</button>
          <label className="secondary-button file-import-button"><Upload size={16} /> {importing ? "Importing…" : "Import JSON backup"}<input accept="application/json,.json" aria-label="Import JSON backup" disabled={importing} onChange={(event) => { void importBackup(event); }} type="file" /></label>
          <button className="danger-button" onClick={() => setConfirmClear(true)} type="button"><Trash2 size={16} /> Clear all local data</button>
        </div>
      </section>

      {confirmClear && (
        <Modal onClose={() => setConfirmClear(false)} title="Clear all Emergency SOS data?" eyebrow="CONFIRM DATA DELETION">
          <p className="modal-body-copy">This removes SOS history, contacts, opted-in profile and Medical ID, and preferences from this browser. This cannot be undone. Export a backup first if you may need these records.</p>
          <div className="modal-actions"><button className="secondary-button" onClick={() => setConfirmClear(false)} type="button">Keep my data</button><button className="danger-button" onClick={() => {
            const error = onClearLocalData();
            setConfirmClear(false);
            setNotice(error
              ? { title: "Data not cleared", message: error }
              : { title: "Local data cleared", message: "Emergency SOS data was removed from this browser." });
          }} type="button">Clear local data</button></div>
        </Modal>
      )}
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="LOCAL DATA">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
