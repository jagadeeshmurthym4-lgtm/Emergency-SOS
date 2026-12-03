import { useEffect, useState, type FormEvent } from "react";
import { LocateFixed, ShieldAlert } from "lucide-react";
import type { AlertLocation, IncidentType, LocationState } from "../types";
import { requestCurrentLocation } from "../services/geolocation";
import { formatTimestamp } from "../components/EventTimeline";

type BystanderReport = {
  incidentType: IncidentType;
  notes: string;
  location: AlertLocation | null;
  locationState: LocationState;
  locationError: string | null;
};

type BystanderProps = {
  liveLocation: AlertLocation | null;
  hasActiveAlert: boolean;
  canCreate: boolean;
  onCreateIncident: (report: BystanderReport) => boolean;
};

export function Bystander({
  liveLocation,
  hasActiveAlert,
  canCreate,
  onCreateIncident,
}: BystanderProps) {
  const [incidentType, setIncidentType] = useState<IncidentType>("accident");
  const [notes, setNotes] = useState("");
  const [incidentLocation, setIncidentLocation] = useState<AlertLocation | null>(liveLocation);
  const [locationState, setLocationState] = useState<LocationState>(liveLocation ? "captured" : "idle");
  const [locationError, setLocationError] = useState<string | null>(null);
  const [capturingLocation, setCapturingLocation] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (liveLocation && locationState !== "captured") {
      setIncidentLocation(liveLocation);
      setLocationState("captured");
      setLocationError(null);
    }
  }, [liveLocation, locationState]);

  async function captureIncidentLocation() {
    setCapturingLocation(true);
    setLocationError(null);
    const result = await requestCurrentLocation();
    setCapturingLocation(false);
    if (result.kind === "success") {
      setIncidentLocation(result.location);
      setLocationState("captured");
      return;
    }
    setIncidentLocation(null);
    setLocationState(result.kind);
    setLocationError(result.message);
  }

  function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hasActiveAlert) {
      setFormError("An emergency record is already active. Resolve or cancel it before starting another.");
      return;
    }
    if (!canCreate) {
      setFormError("Please wait for the cooldown to finish before starting another record.");
      return;
    }
    const created = onCreateIncident({
      incidentType,
      notes: notes.trim(),
      location: incidentLocation,
      locationState: incidentLocation ? "captured" : locationState,
      locationError,
    });
    if (!created) {
      setFormError("This incident could not be saved. Check the current SOS status and try again.");
    }
  }

  return (
    <div className="screen-stack">
      <header className="page-heading">
        <div>
          <div className="eyebrow">ACCOUNT-FREE ASSISTANCE <span className="eyebrow-divider">/</span> THIS DEVICE ONLY</div>
          <h1>Help someone</h1>
          <p>Save a local incident record. This app does not contact responders or emergency services.</p>
        </div>
      </header>

      <section className="surface-card bystander-card">
        <div className="bystander-warning">
          <ShieldAlert size={20} />
          <div><strong>Bystander mode</strong><span>For immediate danger, call your local emergency number directly. This app does not contact responders or emergency services.</span></div>
        </div>
        <form className="bystander-form" onSubmit={submitReport}>
          <label>
            What happened?
            <select onChange={(event) => setIncidentType(event.target.value as IncidentType)} value={incidentType}>
              <option value="accident">Accident</option>
              <option value="medical">Medical emergency</option>
              <option value="other">Other emergency</option>
            </select>
          </label>
          <label>
            Incident notes <span className="optional-label">Optional · avoid sensitive details</span>
            <textarea maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder="Briefly describe what help may be needed" value={notes} />
          </label>

          <div className="incident-location">
            <div className="incident-location-heading"><LocateFixed size={18} /><div><strong>Incident location</strong><span>This phone’s GPS is used; confirm it is where help is needed.</span></div></div>
            {incidentLocation ? (
              <p className="incident-location-result" role="status">
                {incidentLocation.latitude.toFixed(5)}, {incidentLocation.longitude.toFixed(5)}
                {" · "}accuracy ±{Math.round(incidentLocation.accuracy)} m
                {" · "}{formatTimestamp(incidentLocation.capturedAt)}
              </p>
            ) : (
              <p aria-live="polite" className={`incident-location-result ${locationError ? "incident-location-result--error" : ""}`}>
                {locationError ?? "No coordinates captured yet. You can still save the report without a location."}
              </p>
            )}
            <button className="secondary-button incident-location-button" disabled={capturingLocation} onClick={captureIncidentLocation} type="button">
              <LocateFixed size={16} /> {capturingLocation ? "Getting location…" : incidentLocation ? "Refresh incident location" : "Capture incident location"}
            </button>
          </div>

          {hasActiveAlert && <p className="bystander-form-error" role="alert">An SOS record is already active on this device.</p>}
          {formError && <p className="bystander-form-error" role="alert">{formError}</p>}
          <p className="bystander-local-note">A local record is saved first. If configured, a trusted same-origin sync server may receive it; this app does not notify contacts, emergency services, or a responder.</p>
          <button className="danger-button bystander-submit" disabled={hasActiveAlert || !canCreate} type="submit">Save incident locally</button>
        </form>
      </section>
    </div>
  );
}
