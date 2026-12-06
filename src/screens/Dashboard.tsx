import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Check,
  HeartHandshake,
  MapPin,
  Phone,
  ShieldCheck,
  Siren,
  UsersRound,
} from "lucide-react";
import { ActiveAlertPanel } from "../components/ActiveAlertPanel";
import { Avatar } from "../components/Avatar";
import { EventTimeline, formatTimestamp } from "../components/EventTimeline";
import { VoiceControls } from "../components/VoiceControls";
import { WorldMap } from "../components/WorldMap";
import type { AlertRecord, Contact, LocationState, Screen } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";
import { advanceResponderSimulation, createResponderSimulation, type ResponderSimulation } from "../services/responderSimulation";
import type { Language } from "../services/language";
import { translate } from "../services/language";

type DashboardProps = {
  alerts: AlertRecord[];
  contacts: Contact[];
  activeAlert: AlertRecord | null;
  cooldownRemaining: number;
  holdSeconds: number;
  voiceCommandsEnabled: boolean;
  liveLocation: AlertRecord["location"];
  liveLocationError: string | null;
  liveLocationStatus: LiveLocationStatus;
  isRequestingLocation: boolean;
  locationState: LocationState;
  name: string;
  notice: string | null;
  onActivate: () => void;
  onCancel: (alertId: string) => void;
  onNavigate: (screen: Screen) => void;
  onRequestLocation: (alertId: string) => void;
  onResolve: (alertId: string) => void;
  onDismissNotice: () => void;
  language: Language;
};

export function Dashboard({
  alerts,
  contacts,
  activeAlert,
  cooldownRemaining,
  holdSeconds,
  voiceCommandsEnabled,
  liveLocation,
  liveLocationError,
  liveLocationStatus,
  isRequestingLocation,
  locationState,
  name,
  notice,
  onActivate,
  onCancel,
  onNavigate,
  onRequestLocation,
  onResolve,
  onDismissNotice,
  language,
}: DashboardProps) {
  const [responderSimulation, setResponderSimulation] = useState<ResponderSimulation | null>(null);
  const [holdingSos, setHoldingSos] = useState(false);
  const [holdFeedback, setHoldFeedback] = useState<string | null>(null);
  const [sosAnnouncement, setSosAnnouncement] = useState("");
  const holdTimerRef = useRef<number | null>(null);
  const holdFeedbackTimerRef = useRef<number | null>(null);
  const now = new Date();
  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now).toUpperCase();
  const recentEvents = alerts
    .flatMap((alert) => alert.events.map((event) => ({ alert, event })))
    .slice(-2);
  const recentAlerts = [...alerts]
    .sort((left, right) => Date.parse(right.activatedAt) - Date.parse(left.activatedAt))
    .slice(0, 2);
  const selectedContacts = contacts.filter((contact) => contact.selectedForAlerts);
  const locationAvailability = {
    idle: "Not requested",
    captured: "Available",
    denied: "Permission denied",
    error: "Unavailable",
    unsupported: "Unsupported",
  }[locationState];

  useEffect(() => {
    if (!activeAlert) setResponderSimulation(null);
  }, [activeAlert]);

  useEffect(() => {
    if (!responderSimulation || responderSimulation.stage === "arrived") return;
    const timer = window.setInterval(() => {
      setResponderSimulation((current) => current
        ? advanceResponderSimulation(current)
        : current);
    }, 250);
    return () => window.clearInterval(timer);
  }, [responderSimulation]);

  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    if (holdFeedbackTimerRef.current !== null) window.clearTimeout(holdFeedbackTimerRef.current);
  }, []);

  function startResponderDemo() {
    if (!activeAlert || !liveLocation) return;
    setResponderSimulation(createResponderSimulation(liveLocation));
  }

  function stopResponderDemo() {
    setResponderSimulation(null);
  }

  function cancelAlert(alertId: string) {
    onCancel(alertId);
    setSosAnnouncement("SOS cancelled");
  }

  function cancelSosHold(showFeedback = false) {
    const holdWasInProgress = holdTimerRef.current !== null;
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    setHoldingSos(false);
    if (!holdWasInProgress) return;
    setSosAnnouncement("SOS cancelled");
    if (!showFeedback) return;
    setHoldFeedback(`Hold for ${holdSeconds} seconds to trigger SOS`);
    if (holdFeedbackTimerRef.current !== null) window.clearTimeout(holdFeedbackTimerRef.current);
    holdFeedbackTimerRef.current = window.setTimeout(() => {
      holdFeedbackTimerRef.current = null;
      setHoldFeedback(null);
    }, 3_000);
  }

  function beginSosHold() {
    if (activeAlert || cooldownRemaining > 0 || holdTimerRef.current !== null) return;
    if (holdFeedbackTimerRef.current !== null) window.clearTimeout(holdFeedbackTimerRef.current);
    holdFeedbackTimerRef.current = null;
    setHoldFeedback(null);
    setHoldingSos(true);
    setSosAnnouncement("Holding SOS...");
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      setHoldingSos(false);
      setSosAnnouncement("SOS record created");
      onActivate();
    }, holdSeconds * 1_000);
  }

  const responderStatus = responderSimulation
    ? responderSimulation.stage === "assigned"
      ? "Assigned"
      : responderSimulation.stage === "on-the-way"
        ? "On the way"
        : "Arrived"
    : "Not started";
  const responderEta = responderSimulation?.stage === "arrived"
    ? "Arrived"
    : responderSimulation
      ? `00:${String(responderSimulation.etaSeconds).padStart(2, "0")}`
      : "—";

  return (
    <div className="screen-stack">
      <header className="page-heading page-heading--dashboard">
        <div>
          <div className="eyebrow">{todayLabel} <span className="eyebrow-divider">/</span> YOUR SAFETY SPACE</div>
          <h1>{name ? `${greeting}, ${name}` : "Your safety space"} <svg aria-hidden="true" className="wave-icon" fill="none" viewBox="0 0 20 20"><path d="m10 1.5 1.7 5.2 5.2 1.7-5.2 1.7L10 15.3l-1.7-5.2-5.2-1.7 5.2-1.7L10 1.5Z" fill="currentColor" /><path d="m16.1 12.8.8 2.4 2.4.8-2.4.8-.8 2.4-.8-2.4-2.4-.8 2.4-.8.8-2.4Z" fill="currentColor" /></svg></h1>
          <p>{translate(language, "dashboard.subtitle")}</p>
        </div>
        <div className="heading-side-note"><span className="status-pulse" /> Personal SOS dashboard</div>
      </header>

      <section aria-label="Emergency SOS" className="sos-hero">
        <div className="sos-hero-orb sos-hero-orb--one" />
        <div className="sos-hero-orb sos-hero-orb--two" />
        <div className="sos-copy">
          <span className="sos-kicker"><span className="sos-kicker-dot" /> YOUR PERSONAL SAFETY PLAN</span>
          <h2>{translate(language, "dashboard.hero_title")}</h2>
          <p id="sos-hold-instructions">{translate(language, "dashboard.hero_subtitle", { seconds: holdSeconds })}</p>
        </div>
        <div className="sos-control-wrap">
          <button
            aria-describedby="sos-hold-instructions"
            aria-label={activeAlert ? "SOS alert is already active" : "Activate SOS"}
            className={`sos-button ${activeAlert ? "sos-button--active" : ""}${holdingSos ? " sos-button--holding" : ""}`}
            disabled={Boolean(activeAlert) || cooldownRemaining > 0}
            onContextMenu={(event) => event.preventDefault()}
            onBlur={() => cancelSosHold()}
            onKeyDown={(event) => {
              if ((event.key === " " || event.key === "Enter") && !event.repeat) {
                event.preventDefault();
                beginSosHold();
              }
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") cancelSosHold(true);
            }}
            onPointerCancel={() => cancelSosHold()}
            onPointerDown={(event) => {
              if (event.button === 0) beginSosHold();
            }}
            onPointerLeave={() => cancelSosHold()}
            onPointerUp={() => cancelSosHold(true)}
            type="button"
          >
            <span className="sos-button-inner"><Siren size={27} strokeWidth={1.8} /><strong>SOS</strong><small>{activeAlert ? translate(language, "sos.active") : cooldownRemaining > 0 ? translate(language, "sos.cooldown", { seconds: Math.ceil(cooldownRemaining / 1_000) }) : holdingSos ? translate(language, "sos.holding") : translate(language, "sos.hold", { seconds: holdSeconds })}</small></span>
          </button>
          <svg aria-hidden="true" className={`sos-progress-ring${holdingSos ? " sos-progress-ring--active" : ""}`} viewBox="0 0 120 120" style={{ "--hold-duration": `${holdSeconds}s` } as CSSProperties}>
            <circle className="sos-progress-ring-track" cx="60" cy="60" r="56" />
            <circle className="sos-progress-ring-progress" cx="60" cy="60" r="56" />
          </svg>
          <span className="sos-ring sos-ring--one" />
          <span className="sos-ring sos-ring--two" />
        </div>
      </section>

      {holdFeedback && <p aria-atomic="true" className="sos-hold-feedback" role="status">{holdFeedback}</p>}
      <span aria-atomic="true" aria-live="polite" className="sr-only" role="status">{sosAnnouncement}</span>

      {notice && <div className="activation-notice" role="status"><span>{notice}</span><button aria-label="Dismiss SOS status" onClick={onDismissNotice} type="button">Dismiss</button></div>}

      {voiceCommandsEnabled && (
        <VoiceControls
          activeAlertId={activeAlert?.id ?? null}
          cooldownRemaining={cooldownRemaining}
          location={liveLocation}
          locationStatus={liveLocationStatus}
          onActivate={onActivate}
          onCancel={cancelAlert}
          onNavigate={onNavigate}
        />
      )}

      <section aria-label="Simulated responder tracking" className="surface-card responder-tracking">
        <div>
          <span className="card-overline">SIMULATED RESPONDER</span>
          <h2>Responder tracking demo</h2>
          <p>Illustrative route and movement based on your GPS position.</p>
        </div>
        <div className="responder-tracking-status" aria-live="polite">
          <span><strong>Status</strong>{responderStatus}</span>
          <span><strong>Simulated ETA</strong>{responderEta}</span>
        </div>
        <button
          className="secondary-button responder-start-button"
          disabled={!activeAlert || !liveLocation}
          onClick={startResponderDemo}
          type="button"
        >
          {responderSimulation?.stage === "arrived" ? "Restart simulation" : responderSimulation ? "Restart simulation" : "Start simulated response"}
        </button>
        {responderSimulation && (
          <button
            className="secondary-button responder-stop-button"
            onClick={stopResponderDemo}
            type="button"
          >
            Stop simulation
          </button>
        )}
        {!liveLocation && <p className="responder-requirement">Allow GPS access and activate a local record to start the demo.</p>}
      </section>

      <WorldMap
        location={liveLocation ?? activeAlert?.location ?? null}
        simulation={responderSimulation}
        status={liveLocationStatus}
        statusMessage={liveLocationError}
      />

      {activeAlert && (
        <ActiveAlertPanel
          alert={activeAlert}
          isRequestingLocation={isRequestingLocation}
          onCancel={cancelAlert}
          onRequestLocation={onRequestLocation}
          onResolve={onResolve}
        />
      )}

      <section aria-label="Safety overview" className="overview-grid">
        <article className="surface-card safety-card">
          <div className="card-title-row">
            <div className="card-icon card-icon--mint"><ShieldCheck size={19} /></div>
            <span className="card-overline">LOCAL SOS STATUS</span>
            <span className="demo-tag">ON DEVICE</span>
          </div>
          <div className={`safety-status ${activeAlert ? "safety-status--active" : ""}`}><span className="safety-status-dot" />{activeAlert ? "Emergency active" : "No active SOS"}</div>
          <div className="safety-footer safety-footer--spaced"><span>Saved alert records</span><strong>{alerts.length}</strong></div>
          <div className="safety-footer"><span>Current location</span><strong>{locationAvailability}</strong></div>
        </article>
        <article className="surface-card stat-card">
          <div className="card-title-row">
            <div className="card-icon card-icon--lavender"><UsersRound size={19} /></div>
            <span className="card-overline">TRUSTED CIRCLE</span>
            <button aria-label="View trusted contacts" className="text-icon-button" onClick={() => onNavigate("Trusted contacts")} type="button"><ArrowUpRight size={17} /></button>
          </div>
          <div className="stat-value">{contacts.length} {contacts.length === 1 ? "person" : "people"}</div>
          <p className="card-subtext">{selectedContacts.length} selected</p>
          <div className="avatar-stack">
            {selectedContacts.slice(0, 3).map((contact) => <Avatar key={contact.id} name={contact.name} small />)}
            {selectedContacts.length === 0 && <span className="avatar avatar--more">0</span>}
            <span className="avatar-stack-label">{selectedContacts.length === 0 ? "No recipients selected" : "Selected contacts"}</span>
          </div>
        </article>
        <article className="surface-card stat-card activity-stat">
          <div className="card-title-row">
            <div className="card-icon card-icon--peach"><Clock3 size={19} /></div>
            <span className="card-overline">RECENT ACTIVITY</span>
            <button aria-label="View alert history" className="text-icon-button" onClick={() => onNavigate("Alert history")} type="button"><ArrowUpRight size={17} /></button>
          </div>
          <div className="stat-value">{alerts.length === 0 ? "No alert records" : `${alerts.length} local ${alerts.length === 1 ? "record" : "records"}`}</div>
          <p className="card-subtext">Saved on this device</p>
          <div className="activity-mini"><span className="activity-mini-icon"><Clock3 size={14} /></span><span>{activeAlert ? "An SOS record is currently active" : "No emergency is active"}</span></div>
        </article>
      </section>

      <section className="dashboard-lower-grid">
        <article className="surface-card contacts-preview">
          <div className="section-title-row">
            <div><span className="card-overline">YOUR PEOPLE</span><h2>Trusted circle</h2></div>
            <button className="subtle-link" onClick={() => onNavigate("Trusted contacts")} type="button">Manage contacts <ArrowRight size={15} /></button>
          </div>
          <div className="contact-preview-list">
            {selectedContacts.slice(0, 2).map((contact) => (
              <div className="contact-preview" key={contact.id}>
                <Avatar name={contact.name} />
                <div className="contact-preview-copy"><strong>{contact.name}</strong><span>{contact.relationship} <i /> {contact.phone}</span></div>
                <span className="selected-for-alerts-badge"><Check size={12} /> Selected</span>
              </div>
            ))}
            {selectedContacts.length === 0 && <p className="selected-contacts-empty">Add people to your trusted circle.</p>}
          </div>
        </article>

        <article className="surface-card activity-card">
          <div className="section-title-row">
            <div><span className="card-overline">ON-DEVICE EVENT LOG</span><h2>Recent activity</h2></div>
            <button aria-label="Open full alert history" className="text-icon-button" onClick={() => onNavigate("Alert history")} type="button"><ArrowUpRight size={18} /></button>
          </div>
          {recentEvents.length > 0 ? (
            <EventTimeline events={recentEvents.map(({ event }) => event)} />
          ) : (
            <p className="no-events-copy">Saved SOS and location events will appear here.</p>
          )}
          {recentAlerts.length > 0 && (
            <div aria-label="Recent alert history" className="dashboard-recent-alerts" role="region">
              {recentAlerts.map((alert) => (
                <div className="dashboard-recent-alert" key={alert.id}>
                  <div><strong>{alert.id}</strong><time dateTime={alert.activatedAt}>{formatTimestamp(alert.activatedAt)}</time></div>
                  <span className={`status-badge status-badge--${alert.status.toLowerCase()}`}>{alert.status}</span>
                </div>
              ))}
            </div>
          )}
          <div className="activity-card-footer"><span>Stored locally</span></div>
        </article>
      </section>

      <section aria-label={translate(language, "quick.title")} className="quick-actions-row">
        <div className="quick-actions-label"><span className="card-overline">{translate(language, "quick.title")}</span><span>{translate(language, "quick.subtitle")}</span></div>
        <a className="quick-action" href="tel:112"><span className="quick-action-icon quick-action-icon--red"><Phone size={17} /></span><span>{translate(language, "helpline.national")}</span></a>
        <a className="quick-action" href="tel:181"><span className="quick-action-icon quick-action-icon--red"><Phone size={17} /></span><span>{translate(language, "helpline.women")}</span></a>
        <a className="quick-action" href="tel:1098"><span className="quick-action-icon quick-action-icon--red"><Phone size={17} /></span><span>{translate(language, "helpline.child")}</span></a>
        <button className="quick-action" onClick={() => onNavigate("Trusted contacts")} type="button"><span className="quick-action-icon quick-action-icon--violet"><UsersRound size={17} /></span><span>{translate(language, "quick.contacts")}</span><ArrowRight size={15} /></button>
        <button className="quick-action" onClick={() => onNavigate("Nearby Services")} type="button"><span className="quick-action-icon quick-action-icon--violet"><MapPin size={17} /></span><span>{translate(language, "quick.nearby")}</span><ArrowRight size={15} /></button>
        <button className="quick-action quick-action--bystander" onClick={() => onNavigate("Bystander Mode")} type="button"><span className="quick-action-icon quick-action-icon--red"><HeartHandshake size={17} /></span><span>{translate(language, "quick.bystander")}</span><ArrowRight size={15} /></button>
      </section>
    </div>
  );
}
