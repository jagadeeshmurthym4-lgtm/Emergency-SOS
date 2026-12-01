import { useState, type ReactNode } from "react";
import { Bell, ChevronRight, CircleCheck, LockKeyhole, MapPin, ShieldCheck, UserRound } from "lucide-react";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import type { LocationState } from "../types";

export function Settings({
  locationState,
  isRequestingLocation,
}: {
  locationState: LocationState | null;
  isRequestingLocation: boolean;
}) {
  const [preferences, setPreferences] = useState({ checkIn: true, reminders: false });
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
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
            : "Not requested";

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">MAKE IT YOURS <span className="eyebrow-divider">/</span> DEMO PROFILE</div><h1>Settings</h1><p>Your details and preferences, all in one place.</p></div>
      </header>

      <section className="surface-card profile-card">
        <div className="section-title-row"><div><span className="card-overline">PROFILE</span><h2>Your details</h2></div><button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Profile preview", message: "Profile editing is not connected in this demo. No account data will be changed." })} type="button">Edit profile</button></div>
        <div className="profile-summary">
          <div className="profile-avatar"><Avatar name="Asha Sharma" /></div>
          <div className="profile-main"><strong>Asha Sharma</strong><span>asha.sharma@example.com</span><small>Demo profile · not an account</small></div>
          <div className="profile-status"><CircleCheck size={15} /> Preview profile</div>
        </div>
        <div className="profile-details">
          <div><span>Phone number</span><strong>+91 98765 00000</strong></div>
          <div><span>Home city</span><strong>Mumbai, India</strong></div>
          <div><span>Member since</span><strong>Demo preview</strong></div>
        </div>
        <div className="demo-note"><span className="demo-note-star">✳</span> This profile is fictional sample data for the interface preview.</div>
      </section>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PERMISSIONS</span><h2>Location access</h2></div><span className={`permission-pill permission-pill--${locationState ?? "idle"}`}><span /> {permissionLabel}</span></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--blue"><MapPin size={18} /></div>
          <div className="setting-copy"><strong>Browser location</strong><span>Permission is requested only when you press “Get current location” on an active SOS record.</span></div>
          <button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Browser location", message: "Location is requested only from the active SOS screen after you explicitly choose Get current location. Coordinates are stored on this device. They are shared with Google Maps only if you open the map link." })} type="button">Learn more</button>
        </div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--green"><LockKeyhole size={18} /></div>
          <div className="setting-copy"><strong>Your privacy</strong><span>No coordinates are transmitted unless you choose to open the Google Maps link.</span></div>
          <ShieldCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PREFERENCES</span><h2>Emergency preferences</h2></div></div>
        <PreferenceRow
          checked={preferences.checkIn}
          description="A preview toggle for your personal safety plan."
          icon={<Bell size={18} />}
          label="Safety check-in reminders"
          onChange={(checked) => setPreferences((current) => ({ ...current, checkIn: checked }))}
          tint="purple"
        />
        <PreferenceRow
          checked={preferences.reminders}
          description="A preview toggle for optional safety tips."
          icon={<UserRound size={18} />}
          label="Occasional safety tips"
          onChange={(checked) => setPreferences((current) => ({ ...current, reminders: checked }))}
          tint="orange"
        />
        <div className="settings-footnote"><ChevronRight size={14} /> Preferences only change within this page session; no notifications are sent.</div>
      </section>

      <div className="settings-footer">Emergency SOS <span>·</span> UI preview <span>·</span> Version 0.1</div>
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="DEMO NOTICE">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}

function PreferenceRow({ checked, description, icon, label, onChange, tint }: {
  checked: boolean;
  description: string;
  icon: ReactNode;
  label: string;
  onChange: (checked: boolean) => void;
  tint: "purple" | "orange";
}) {
  return (
    <label className="setting-row preference-row">
      <span className={`setting-icon setting-icon--${tint}`}>{icon}</span>
      <span className="setting-copy"><strong>{label}</strong><span>{description}</span></span>
      <input aria-label={label} checked={checked} className="toggle-input" onChange={(event) => onChange(event.target.checked)} type="checkbox" />
    </label>
  );
}
