import type { AlertEvent, AlertEventType } from "../types";

export const eventLabels: Record<AlertEventType, string> = {
  sos_initiated: "SOS initiated",
  location_permission_requested: "Location permission requested",
  location_captured: "Location captured",
  location_unavailable: "Location unavailable",
  alert_cancelled: "Alert cancelled",
  alert_resolved: "Alert resolved",
  bystander_reported: "Bystander incident recorded",
  offline_queued: "Saved to offline queue",
  offline_reconciled: "Offline record reconciled locally",
};

export function formatTimestamp(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function EventTimeline({ events }: { events: AlertEvent[] }) {
  return (
    <ol aria-label="Emergency timeline" className="emergency-timeline">
      {[...events].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp)).map((event) => (
        <li className="emergency-timeline-item" key={event.id}>
          <span aria-hidden="true" className={`emergency-timeline-dot emergency-timeline-dot--${event.type}`} />
          <div className="emergency-timeline-copy">
            <div className="emergency-timeline-heading">
              <strong>{eventLabels[event.type]}</strong>
              <time dateTime={event.timestamp}>{formatTimestamp(event.timestamp)}</time>
            </div>
            <p>{event.message}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
