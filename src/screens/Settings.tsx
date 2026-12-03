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

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">PRIVACY & PERMISSIONS</div><h1>Settings</h1><p>Review location access and app settings.</p></div>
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
