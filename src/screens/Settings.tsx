import { useState } from "react";
import { LockKeyhole, MapPin, ShieldCheck } from "lucide-react";
import { Modal } from "../components/Modal";
import type { LocationState } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";

export function Settings({
  locationState,
  isRequestingLocation,
  liveLocationStatus,
}: {
  locationState: LocationState | null;
  isRequestingLocation: boolean;
  liveLocationStatus: LiveLocationStatus;
}) {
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
            : liveLocationStatus === "available"
              ? "Live tracking active"
              : liveLocationStatus === "denied"
                ? "Permission denied"
                : liveLocationStatus === "requesting"
                  ? "Requesting permission"
                  : liveLocationStatus === "error"
                    ? "Unavailable"
                    : "Not supported";

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">PRIVACY & PERMISSIONS</div><h1>Settings</h1><p>Review location access and app settings.</p></div>
      </header>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PERMISSIONS</span><h2>Location access</h2></div><span className={`permission-pill permission-pill--${locationState ?? "idle"}`}><span /> {permissionLabel}</span></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--blue"><MapPin size={18} /></div>
          <div className="setting-copy"><strong>Live browser GPS</strong><span>The dashboard watches browser GPS while open. Coordinates remain in page memory until saved with an SOS record.</span></div>
          <button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Browser location", message: "Live coordinates remain in page memory until saved with an SOS record. OpenStreetMap supplies map tiles for the visible area." })} type="button">Learn more</button>
        </div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--green"><LockKeyhole size={18} /></div>
          <div className="setting-copy"><strong>Map privacy</strong><span>OpenStreetMap supplies map tiles. A configured sync endpoint may receive saved SOS records.</span></div>
          <ShieldCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <div className="settings-footer">Emergency SOS <span>·</span> Local records</div>
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="LOCATION INFO">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
