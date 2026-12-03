import { useState } from "react";
import { CircleCheck, LockKeyhole, MapPin, MessageSquareOff, ShieldCheck } from "lucide-react";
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
        <div><div className="eyebrow">PRIVACY & PERMISSIONS</div><h1>Settings</h1><p>Review location and messaging availability.</p></div>
      </header>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">PERMISSIONS</span><h2>Location access</h2></div><span className={`permission-pill permission-pill--${locationState ?? "idle"}`}><span /> {permissionLabel}</span></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--blue"><MapPin size={18} /></div>
          <div className="setting-copy"><strong>Live browser GPS</strong><span>Location access is requested while the dashboard is open. Your browser controls permission; live coordinates are not saved to a database.</span></div>
          <button className="secondary-button secondary-button--small" onClick={() => setNotice({ title: "Browser location", message: "The dashboard watches your position while the site is open. Coordinates are used to place the live map marker and are not saved in browser storage or a database. OpenStreetMap receives map-tile requests for the visible area." })} type="button">Learn more</button>
        </div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--green"><LockKeyhole size={18} /></div>
          <div className="setting-copy"><strong>Map privacy</strong><span>Map images come from OpenStreetMap. Your location is not included in SOS messages.</span></div>
          <ShieldCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <section className="surface-card settings-card">
        <div className="section-title-row"><div><span className="card-overline">MESSAGING</span><h2>SMS is unavailable</h2></div></div>
        <div className="setting-row setting-row--static">
          <div className="setting-icon setting-icon--orange"><MessageSquareOff size={18} /></div>
          <div className="setting-copy"><strong>SMS disabled</strong><span>This submission cannot send SMS. SOS activation never claims that a text was queued or delivered.</span></div>
          <CircleCheck className="setting-confirm-icon" size={18} />
        </div>
      </section>

      <div className="settings-footer">Emergency SOS <span>·</span> Local records <span>·</span> SMS unavailable</div>
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="LOCATION INFO">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
