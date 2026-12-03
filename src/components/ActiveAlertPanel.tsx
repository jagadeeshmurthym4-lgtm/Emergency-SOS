import { useState } from "react";
import { AlertTriangle, Check, ExternalLink, MapPin, X } from "lucide-react";
import { EventTimeline, formatTimestamp } from "./EventTimeline";
import { Modal } from "./Modal";
import type { AlertRecord } from "../types";

type ActiveAlertPanelProps = {
  alert: AlertRecord;
  isRequestingLocation: boolean;
  onRequestLocation: (alertId: string) => void;
  onCancel: (alertId: string) => void;
  onResolve: (alertId: string) => void;
};

export function ActiveAlertPanel({
  alert,
  isRequestingLocation,
  onRequestLocation,
  onCancel,
  onResolve,
}: ActiveAlertPanelProps) {
  const [confirmation, setConfirmation] = useState<"cancel" | "resolve" | null>(null);
  const isBystanderReport = alert.origin === "bystander";

  return (
    <section aria-label="Active emergency" className="active-emergency-card">
      <div className="active-emergency-heading">
        <div className="active-emergency-icon"><AlertTriangle size={20} /></div>
        <div className="active-emergency-title"><span>{isBystanderReport ? "BYSTANDER REPORT · THIS DEVICE ONLY" : "ACTIVE EMERGENCY · THIS DEVICE ONLY"}</span><h2>{isBystanderReport ? "Local incident is active" : "Local SOS is active"}</h2></div>
        <span className="status-badge status-badge--active">ACTIVE</span>
      </div>
      <p className="active-emergency-disclaimer">This is a local record. No call was placed and no contacts or emergency services were contacted.</p>
      <div className="active-alert-meta">
        <div><span>Alert ID</span><code>{alert.id}</code></div>
        <div><span>Started</span><time dateTime={alert.activatedAt}>{formatTimestamp(alert.activatedAt)}</time></div>
        {isBystanderReport && alert.incidentType && <div><span>Incident type</span><strong>{incidentLabel(alert.incidentType)}</strong></div>}
        {isBystanderReport && alert.incidentNotes && <div className="active-alert-notes"><span>Incident notes</span><p>{alert.incidentNotes}</p></div>}
      </div>

      <section aria-label="Current location" className="location-panel">
        <div className="location-panel-heading"><span className="location-panel-icon"><MapPin size={17} /></span><div><strong>{isBystanderReport ? "Incident location" : "Current location"}</strong><span>Browser GPS is requested when needed; you can refresh it below.</span></div></div>
        {isRequestingLocation ? (
          <div aria-live="polite" className="location-state location-state--loading"><span className="loading-spinner" /> Requesting browser location permission…</div>
        ) : (
          <>
            {alert.locationError && (
              <div aria-live="assertive" className={`location-state location-state--${alert.locationState}`} role="alert">{alert.locationError}</div>
            )}
            {alert.location ? (
              <div aria-live="polite" className="location-result">
                <div className="location-coordinates">
                  <div><span>Latitude</span><strong>{alert.location.latitude.toFixed(5)}</strong></div>
                  <div><span>Longitude</span><strong>{alert.location.longitude.toFixed(5)}</strong></div>
                  <div><span>Accuracy</span><strong>±{Math.round(alert.location.accuracy)} m</strong></div>
                </div>
                <p>{alert.locationState === "captured" ? "Captured" : "Last captured"} {formatTimestamp(alert.location.capturedAt)} · stored in this browser.</p>
                <a className="map-link" href={alert.location.mapsUrl} rel="noreferrer" target="_blank"><MapPin size={14} /> Open in Google Maps <ExternalLink size={12} /></a>
                <p className="location-privacy-note">Coordinates are stored in browser storage (not encrypted) and shared with Google Maps only if you open the link.</p>
              </div>
            ) : !alert.locationError ? (
              <div aria-live="polite" className="location-state">No location has been requested.</div>
            ) : null}
          </>
        )}
        {!isRequestingLocation && (
          <button className="secondary-button location-request-button" disabled={alert.status !== "ACTIVE"} onClick={() => onRequestLocation(alert.id)} type="button">
            <MapPin size={15} /> {alert.location ? "Refresh location" : isBystanderReport ? "Capture incident location" : "Get current location"}
          </button>
        )}
      </section>

      <div className="active-timeline-section">
        <div className="active-timeline-heading"><span className="card-overline">EMERGENCY TIMELINE</span><span>{alert.events.length} {alert.events.length === 1 ? "event" : "events"}</span></div>
        <EventTimeline events={alert.events} />
      </div>
      <div className="active-alert-actions">
        <span>Resolve or cancel this local record when you’re ready.</span>
        <div>
          <button aria-label="Cancel active alert" className="secondary-button active-cancel-button" onClick={() => setConfirmation("cancel")} type="button"><X size={14} /> Cancel alert</button>
          <button className="primary-button active-resolve-button" onClick={() => setConfirmation("resolve")} type="button"><Check size={14} /> Mark resolved</button>
        </div>
      </div>

      {confirmation && (
        <Modal
          onClose={() => setConfirmation(null)}
          title={confirmation === "cancel" ? "Cancel this local alert?" : "Resolve this local alert?"}
          eyebrow="CONFIRM STATUS CHANGE"
        >
          <p className="modal-body-copy">
            {confirmation === "cancel"
              ? "This marks the on-device SOS record as cancelled. It does not notify contacts or emergency services."
              : "This marks the on-device SOS record as resolved. It does not contact anyone."}
          </p>
          <div className="modal-actions">
            <button className="secondary-button" onClick={() => setConfirmation(null)} type="button">Keep active</button>
            <button
              className={confirmation === "cancel" ? "danger-button" : "primary-button"}
              onClick={() => {
                if (confirmation === "cancel") onCancel(alert.id);
                else onResolve(alert.id);
                setConfirmation(null);
              }}
              type="button"
            >{confirmation === "cancel" ? "Confirm cancellation" : "Confirm resolved"}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function incidentLabel(incidentType: NonNullable<AlertRecord["incidentType"]>): string {
  return incidentType === "medical" ? "Medical emergency" : incidentType === "accident" ? "Accident" : "Other emergency";
}
