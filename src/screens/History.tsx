import { useState } from "react";
import { ArrowUpRight, CalendarDays, ExternalLink, MapPin, Siren } from "lucide-react";
import { EventTimeline, formatTimestamp } from "../components/EventTimeline";
import { Modal } from "../components/Modal";
import type { AlertRecord } from "../types";

export function History({ alerts }: { alerts: AlertRecord[] }) {
  const [selected, setSelected] = useState<AlertRecord | null>(null);
  const sortedAlerts = [...alerts].sort((left, right) => Date.parse(right.activatedAt) - Date.parse(left.activatedAt));

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div><div className="eyebrow">YOUR SAFETY JOURNAL <span className="eyebrow-divider">/</span> STORED ON THIS DEVICE</div><h1>Alert history</h1><p>Actual SOS and location events recorded by this browser.</p></div>
        <div className="heading-count"><span className="heading-count-number">{alerts.length}</span><span>{alerts.length === 1 ? "local record" : "local records"}</span></div>
      </header>

      <section className="surface-card history-card">
        <div className="section-title-row history-card-head">
          <div><span className="card-overline">ACTIVITY LOG</span><h2>Recent SOS records</h2></div>
          <span className="demo-tag">LOCAL ONLY</span>
        </div>
        {sortedAlerts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><CalendarDays size={23} /></div>
            <h3>No alerts recorded on this device</h3>
            <p>After you confirm SOS activation, its actual events and timestamps will appear here.</p>
          </div>
        ) : (
          <>
            <div className="history-table-header"><span>ALERT</span><span>STARTED</span><span>LOCATION</span><span>STATUS</span><span /></div>
            <div className="history-list">
              {sortedAlerts.map((alert) => (
                <article className="history-row" key={alert.id}>
                  <div className="history-activity"><span className="history-icon"><Siren size={18} /></span><div><strong>{alert.origin === "bystander" ? "Bystander incident" : "Emergency SOS"}</strong><span>{alert.origin === "bystander" && alert.incidentType ? `${incidentLabel(alert.incidentType)} · ` : ""}Local record · {alert.id}</span></div></div>
                  <div className="history-date"><strong>{formatTimestamp(alert.activatedAt)}</strong><span>{alert.events.length} {alert.events.length === 1 ? "event" : "events"}</span></div>
                  <div className="history-location">
                    {alert.location ? <><MapPin size={14} /><span>{alert.location.latitude.toFixed(5)}, {alert.location.longitude.toFixed(5)}</span></> : <span className="history-no-location">No location captured</span>}
                  </div>
                  <span className={`status-badge status-badge--${alert.status.toLowerCase()}`}>{alert.status}</span>
                  <button aria-label={`View details for alert ${alert.id}`} className="history-view-button" onClick={() => setSelected(alert)} type="button"><ArrowUpRight size={17} /></button>
                </article>
              ))}
            </div>
          </>
        )}
        <div className="demo-note"><span className="demo-note-star">✳</span> Records are stored in this browser’s local storage. No contacts or emergency services receive these records.</div>
      </section>

      {selected && (
        <Modal onClose={() => setSelected(null)} title="Emergency SOS details" eyebrow="ON-DEVICE RECORD" size="wide">
          <div className="alert-detail-grid">
            <div><span>Alert ID</span><strong><code>{selected.id}</code></strong></div>
            <div><span>Status</span><strong><span className={`status-badge status-badge--${selected.status.toLowerCase()}`}>{selected.status}</span></strong></div>
            <div className="alert-detail-location"><span>{selected.origin === "bystander" ? "Report created" : "SOS initiated"}</span><strong>{formatTimestamp(selected.activatedAt)}</strong></div>
            {selected.origin === "bystander" && selected.incidentType && <div><span>Incident type</span><strong>{incidentLabel(selected.incidentType)}</strong></div>}
            {selected.origin === "bystander" && selected.incidentNotes && <div className="alert-detail-notes"><span>Incident notes</span><p>{selected.incidentNotes}</p></div>}
            {selected.location && (
              <div className="alert-detail-location">
                <span>Captured location · accuracy ±{Math.round(selected.location.accuracy)} m</span>
                <strong>{selected.location.latitude.toFixed(5)}, {selected.location.longitude.toFixed(5)}</strong>
                <a className="map-link" href={selected.location.mapsUrl} rel="noreferrer" target="_blank"><MapPin size={14} /> Open in Google Maps <ExternalLink size={12} /></a>
                <small className="location-privacy-note">Coordinates are shared with Google Maps only if you open the link.</small>
              </div>
            )}
          </div>
          <div className="history-detail-timeline"><span className="card-overline">EMERGENCY TIMELINE</span><EventTimeline events={selected.events} /></div>
          <p className="modal-body-copy">This record is saved locally. SOS, location and status updates do not notify contacts or emergency services.</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setSelected(null)} type="button">Done</button></div>
        </Modal>
      )}
    </div>
  );
}

function incidentLabel(incidentType: NonNullable<AlertRecord["incidentType"]>): string {
  return incidentType === "medical" ? "Medical emergency" : incidentType === "accident" ? "Accident" : "Other emergency";
}
