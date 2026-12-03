import { useEffect, useRef, useState } from "react";
import { CircleHelp, UserRound } from "lucide-react";
import { Modal } from "./components/Modal";
import { MobileNavigation, Sidebar } from "./components/Navigation";
import { Actions } from "./screens/Actions";
import { Bystander } from "./screens/Bystander";
import { Contacts } from "./screens/Contacts";
import { Dashboard } from "./screens/Dashboard";
import { History } from "./screens/History";
import { Profile, type UserProfile } from "./screens/Profile";
import { Settings } from "./screens/Settings";
import { createId, loadAlerts, saveAlerts, transitionAlertStatus } from "./services/alerts";
import { loadContacts, saveContacts } from "./services/contacts";
import { requestCurrentLocation, watchCurrentLocation, type LiveLocationStatus } from "./services/geolocation";
import {
  enqueueOfflineRecord,
  hasConfiguredSyncEndpoint,
  loadOfflineQueue,
  reconcileOfflineQueueLocally,
  recoverQueuedAlerts,
  syncPendingOfflineRecords,
  type OfflineQueueItem,
} from "./services/offlineQueue";
import type { AlertEvent, AlertRecord, Contact, IncidentType, LocationState, Screen } from "./types";

type Notice = { title: string; message: string };
const SOS_COOLDOWN_MS = 30_000;
const SOS_SYNC_ENDPOINT = import.meta.env.VITE_SOS_SYNC_ENDPOINT ?? null;

function createEvent(type: AlertEvent["type"], message: string, timestamp = new Date().toISOString()): AlertEvent {
  return { id: createId("event"), type, timestamp, message };
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<Screen>("Overview");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [initialOfflineQueue] = useState(() => loadOfflineQueue());
  const [initialAlerts] = useState(() => {
    const saved = loadAlerts();
    return {
      alerts: recoverQueuedAlerts(saved.alerts, initialOfflineQueue.items),
      warning: [saved.warning, initialOfflineQueue.warning].filter(Boolean).join(" ") || null,
    };
  });
  const [initialContacts] = useState(() => loadContacts());
  const [alerts, setAlerts] = useState<AlertRecord[]>(initialAlerts.alerts);
  const [contacts, setContacts] = useState<Contact[]>(initialContacts.contacts);
  const [offlineQueueItems, setOfflineQueueItems] = useState<OfflineQueueItem[]>(initialOfflineQueue.items);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [isRetryingQueue, setIsRetryingQueue] = useState(false);
  const [networkNotice, setNetworkNotice] = useState<string | null>(null);
  const [largeText, setLargeText] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const alertsRef = useRef(initialAlerts.alerts);
  const liveLocationRef = useRef<AlertRecord["location"]>(null);
  const lastOfflineLocationSnapshotAtRef = useRef(0);
  const retryingQueueRef = useRef(false);
  const retryRequestedRef = useRef(false);
  const lastActivationAtRef = useRef(
    Math.max(0, ...initialAlerts.alerts.map((alert) => Date.parse(alert.activatedAt))),
  );
  const [storageWarning, setStorageWarning] = useState<string | null>(initialAlerts.warning);
  const [contactStorageWarning, setContactStorageWarning] = useState<string | null>(initialContacts.warning);
  const [requestingLocationAlertId, setRequestingLocationAlertId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile>({ name: "", phoneNumbers: [] });
  const [liveLocation, setLiveLocation] = useState<AlertRecord["location"]>(null);
  const [liveLocationStatus, setLiveLocationStatus] = useState<LiveLocationStatus>("requesting");
  const [liveLocationError, setLiveLocationError] = useState<string | null>(null);
  const [activationNotice, setActivationNotice] = useState<string | null>(null);
  const [clock, setClock] = useState(Date.now());

  useEffect(() => {
    return watchCurrentLocation(
      (location) => {
        liveLocationRef.current = location;
        setLiveLocation(location);
        if (typeof navigator === "undefined" || navigator.onLine) return;
        const active = alertsRef.current.find((alert) => alert.status === "ACTIVE");
        if (!active || Date.now() - lastOfflineLocationSnapshotAtRef.current < 10_000) return;
        lastOfflineLocationSnapshotAtRef.current = Date.now();
        updateAlert(active.id, (current) => ({
          ...current,
          location,
          locationState: "captured",
          locationError: null,
        }));
      },
      (status, message) => {
        setLiveLocationStatus(status);
        setLiveLocationError(message ?? null);
      },
    );
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeAlert = [...alerts].reverse().find((alert) => alert.status === "ACTIVE") ?? null;
  const latestAlert = [...alerts].sort((left, right) => Date.parse(right.activatedAt) - Date.parse(left.activatedAt))[0] ?? null;
  const latestLocationAlert = [...alerts].reverse().find((alert) => alert.locationState !== "idle" || alert.location !== null) ?? null;
  const combinedStorageWarning = [storageWarning, contactStorageWarning].filter(Boolean).join(" ");
  const cooldownRemaining = Math.max(0, Math.min(SOS_COOLDOWN_MS, SOS_COOLDOWN_MS - (clock - lastActivationAtRef.current)));
  const syncEndpointAvailable = hasConfiguredSyncEndpoint(SOS_SYNC_ENDPOINT);

  function showNotice(title: string, message: string) {
    setNotice({ title, message });
  }

  async function retryPendingQueue() {
    if (typeof navigator === "undefined" || !navigator.onLine) return;
    if (retryingQueueRef.current) {
      retryRequestedRef.current = true;
      return;
    }

    retryingQueueRef.current = true;
    setIsRetryingQueue(true);
    try {
      const result = await syncPendingOfflineRecords(SOS_SYNC_ENDPOINT);
      setOfflineQueueItems(result.items);
      if (result.warning) {
        setNetworkNotice(result.warning);
        if (result.warning.includes("queue could not be saved") || result.warning.includes("could not be read")) {
          setStorageWarning(result.warning);
        }
      } else if (result.acknowledgedCount > 0) {
        setNetworkNotice(
          `${result.acknowledgedCount} record${result.acknowledgedCount === 1 ? "" : "s"} acknowledged by the configured server. This does not confirm that anyone was contacted or help is arriving.`,
        );
      }
    } finally {
      retryingQueueRef.current = false;
      setIsRetryingQueue(false);
      if (retryRequestedRef.current) {
        retryRequestedRef.current = false;
        if (typeof navigator !== "undefined" && navigator.onLine) void retryPendingQueue();
      }
    }
  }

  function commitAlerts(nextAlerts: AlertRecord[], changedAlert?: AlertRecord) {
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    let alertsToSave = nextAlerts;
    let queueWarning: string | null = null;
    if (changedAlert) {
      const queuedAlert = !offline || changedAlert.events.some((event) => event.type === "offline_queued")
        ? changedAlert
        : {
          ...changedAlert,
          events: [...changedAlert.events, createEvent("offline_queued", "Saved locally while offline. No network attempt was made.")],
        };
      queueWarning = enqueueOfflineRecord(queuedAlert);
      if (!queueWarning) {
        alertsToSave = nextAlerts.map((alert) => alert.id === queuedAlert.id ? queuedAlert : alert);
      }
    }
    const historyWarning = saveAlerts(alertsToSave);
    const queueState = loadOfflineQueue();
    const warning = [historyWarning, queueWarning, queueState.warning].filter(Boolean).join(" ") || null;
    alertsRef.current = alertsToSave;
    setAlerts(alertsToSave);
    setOfflineQueueItems(queueState.items);
    setStorageWarning(warning);
    if (!offline && !historyWarning && !queueWarning && !queueState.warning && changedAlert) {
      queueMicrotask(() => { void retryPendingQueue(); });
    }
    return { historyWarning, queueWarning, warning };
  }

  function commitContacts(nextContacts: Contact[]) {
    setContacts(nextContacts);
    setContactStorageWarning(saveContacts(nextContacts));
  }

  function updateAlert(alertId: string, update: (alert: AlertRecord) => AlertRecord) {
    const currentAlerts = alertsRef.current;
    const nextAlerts = currentAlerts.map((alert) => alert.id === alertId ? update(alert) : alert);
    if (nextAlerts.some((alert, index) => alert !== currentAlerts[index])) {
      commitAlerts(nextAlerts, nextAlerts.find((alert) => alert.id === alertId));
    }
  }

  function createLocalAlert(details: {
    origin: "self" | "bystander";
    location: AlertRecord["location"];
    locationState: LocationState;
    locationError?: string | null;
    incidentType?: IncidentType;
    incidentNotes?: string;
  }, captureLocationIfMissing = true): boolean {
    if (alertsRef.current.some((alert) => alert.status === "ACTIVE")) {
      setActivationNotice("An emergency record is already active on this device.");
      return false;
    }
    const activatedAt = new Date().toISOString();
    const activationTime = Date.parse(activatedAt);
    if (activationTime - lastActivationAtRef.current < SOS_COOLDOWN_MS) {
      setActivationNotice(`Please wait ${Math.ceil((SOS_COOLDOWN_MS - (activationTime - lastActivationAtRef.current)) / 1_000)} seconds before starting another record.`);
      return false;
    }
    lastActivationAtRef.current = activationTime;
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const description = details.origin === "self"
      ? "SOS activated as a local record on this device."
      : `Bystander ${details.incidentType ?? "other"} incident recorded locally on this device.`;
    const events = [createEvent("sos_initiated", description, activatedAt)];
    if (details.origin === "bystander") {
      events.push(createEvent("bystander_reported", "This bystander report was saved locally; the app does not contact a responder."));
    }
    if (details.location) {
      events.push(createEvent("location_captured", `Incident location captured with approximately ${Math.round(details.location.accuracy)} metres accuracy.`));
    }
    const alert: AlertRecord = {
      id: createId("sos"),
      activatedAt,
      status: "ACTIVE",
      origin: details.origin,
      ...(details.incidentType ? { incidentType: details.incidentType } : {}),
      ...(details.incidentNotes ? { incidentNotes: details.incidentNotes } : {}),
      location: details.location,
      locationState: details.location ? "captured" : details.locationState,
      locationError: details.location ? null : details.locationError !== undefined
        ? details.locationError
        : details.origin === "self" ? liveLocationError : null,
      events,
    };
    const persistence = commitAlerts([...alertsRef.current, alert], alert);
    setActivationNotice(persistence.queueWarning
      ? `SOS record is active in this app session, but its pending local copy could not be saved. No network attempt was made. ${persistence.historyWarning ? "Browser history also could not be saved." : "The record is in browser history."} Check the local-storage notice.`
      : persistence.historyWarning
        ? "SOS record is active in this app session. Browser history could not be saved; its pending copy remains in browser storage. No one was contacted."
        : offline
          ? "SOS record saved locally in the offline queue. No contacts or emergency services were contacted."
            : syncEndpointAvailable
              ? "SOS record saved in this browser and may sync to the configured same-origin server. No contacts or emergency services were contacted."
              : "SOS record created and saved in this browser only. No contacts or emergency services were contacted.");
    setActiveScreen("Overview");
    if (!details.location && captureLocationIfMissing) void getAlertLocation(alert.id);
    return true;
  }

  function activateAlert() {
    const stateByStatus: Record<LiveLocationStatus, LocationState> = {
      requesting: "idle",
      available: "captured",
      denied: "denied",
      error: "error",
      unsupported: "unsupported",
    };
    createLocalAlert({
      origin: "self",
      location: liveLocation,
      locationState: liveLocation ? "captured" : stateByStatus[liveLocationStatus],
    });
  }

  function createBystanderIncident(report: {
    incidentType: IncidentType;
    notes: string;
    location: AlertRecord["location"];
    locationState: LocationState;
    locationError: string | null;
  }): boolean {
    return createLocalAlert({
      origin: "bystander",
      incidentType: report.incidentType,
      incidentNotes: report.notes,
      location: report.location,
      locationState: report.locationState,
      locationError: report.locationError,
    }, false);
  }

  function closeAlert(alertId: string, status: "CANCELLED" | "RESOLVED") {
    const alert = alertsRef.current.find((item) => item.id === alertId);
    if (!alert || alert.status !== "ACTIVE") return;
    const eventType = status === "CANCELLED" ? "alert_cancelled" : "alert_resolved";
    const message = status === "CANCELLED"
      ? "The local SOS record was cancelled."
      : "The local SOS record was marked resolved.";
    updateAlert(alertId, (alert) => {
      return transitionAlertStatus(alert, status, createEvent(eventType, message));
    });
    setRequestingLocationAlertId((current) => current === alertId ? null : current);
  }

  async function getAlertLocation(alertId: string) {
    const alert = alertsRef.current.find((item) => item.id === alertId);
    if (!alert || alert.status !== "ACTIVE" || requestingLocationAlertId === alertId) return;

    if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
      const message = "This browser does not support location access.";
      updateAlert(alertId, (current) => ({
        ...current,
        locationState: "unsupported",
        locationError: message,
        events: [...current.events, createEvent("location_unavailable", message)],
      }));
      return;
    }

    setRequestingLocationAlertId(alertId);
    updateAlert(alertId, (current) => ({
      ...current,
      locationError: null,
      events: [...current.events, createEvent("location_permission_requested", "Browser location permission was requested after you chose to get your location.")],
    }));

    const result = await requestCurrentLocation();
    setRequestingLocationAlertId((current) => current === alertId ? null : current);
    updateAlert(alertId, (current) => {
      if (current.status !== "ACTIVE") return current;
      if (result.kind === "success") {
        return {
          ...current,
          location: result.location,
          locationState: "captured",
          locationError: null,
          events: [...current.events, createEvent("location_captured", `Location captured with approximately ${Math.round(result.location.accuracy)} metres accuracy. Stored on this device.`)],
        };
      }

      return {
        ...current,
        locationState: result.kind,
        locationError: result.message,
        events: [...current.events, createEvent("location_unavailable", result.message)],
      };
    });
  }

  function reconcileOfflineQueue() {
    const result = reconcileOfflineQueueLocally(alertsRef.current);
    const queueState = loadOfflineQueue();
    setOfflineQueueItems(queueState.items);
    if (result.reconciledCount > 0) {
      alertsRef.current = result.alerts;
      setAlerts(result.alerts);
    }
    if (result.warning) {
      setStorageWarning(result.warning);
      setNetworkNotice(`${result.warning} Records remain pending locally.`);
      return;
    }

    if (result.reconciledCount > 0) {
      setNetworkNotice(`${result.reconciledCount} record${result.reconciledCount === 1 ? " is" : "s are"} available in this browser's history and remain pending for sync.`);
    } else {
      setNetworkNotice("Connection restored. No pending local records were waiting.");
    }
    void retryPendingQueue();
  }

  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      const active = alertsRef.current.find((alert) => alert.status === "ACTIVE");
      if (active) {
        const snapshot = liveLocationRef.current ?? active.location;
        lastOfflineLocationSnapshotAtRef.current = Date.now();
        updateAlert(active.id, (current) => ({
          ...current,
          location: snapshot,
          locationState: snapshot ? "captured" : current.locationState,
          locationError: snapshot ? null : current.locationError,
        }));
      }
      setNetworkNotice("The browser reports no network connection. Records remain on this device and are not delivered to anyone.");
    };
    const handleOnline = () => {
      setIsOnline(true);
      reconcileOfflineQueue();
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    if (navigator.onLine && initialOfflineQueue.items.length > 0) reconcileOfflineQueue();
    if (!navigator.onLine) handleOffline();
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  function renderScreen() {
    switch (activeScreen) {
      case "Trusted contacts":
        return <Contacts contacts={contacts} onContactsChange={commitContacts} />;
      case "Alert history":
        return <History alerts={alerts} />;
      case "Bystander Mode":
        return <Bystander
          canCreate={cooldownRemaining === 0}
          hasActiveAlert={Boolean(activeAlert)}
          liveLocation={liveLocation}
          onCreateIncident={createBystanderIncident}
        />;
      case "Emergency actions":
        return <Actions />;
      case "Profile":
        return <Profile onSave={setProfile} profile={profile} />;
      case "Settings":
        return <Settings
          liveLocationStatus={liveLocationStatus}
          locationState={latestLocationAlert?.locationState ?? null}
          isRequestingLocation={requestingLocationAlertId !== null}
        />;
      default:
        return (
          <Dashboard
            activeAlert={activeAlert}
            alerts={alerts}
            contacts={contacts}
            cooldownRemaining={cooldownRemaining}
            liveLocation={liveLocation}
            liveLocationError={liveLocationError}
            liveLocationStatus={liveLocationStatus}
            isRequestingLocation={requestingLocationAlertId === activeAlert?.id}
            locationState={activeAlert?.locationState ?? latestAlert?.locationState ?? "idle"}
            name={profile.name}
            notice={activationNotice}
            onActivate={activateAlert}
            onCancel={(id) => closeAlert(id, "CANCELLED")}
            onNavigate={setActiveScreen}
            onRequestLocation={getAlertLocation}
            onResolve={(id) => closeAlert(id, "RESOLVED")}
            onDismissNotice={() => setActivationNotice(null)}
          />
        );
    }
  }

  return (
    <div className={`app-shell${largeText ? " app-shell--large-text" : ""}${highContrast ? " app-shell--high-contrast" : ""}`}>
      <Sidebar active={activeScreen} onNavigate={setActiveScreen} profileName={profile.name} />
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-mark">S</span><span>Emergency SOS</span><span className="topbar-slash">/</span><strong>{activeScreen}</strong></div>
          <div className="topbar-actions">
            <button aria-label="Toggle large text" aria-pressed={largeText} className="accessibility-toggle" onClick={() => setLargeText((current) => !current)} type="button">A+</button>
            <button aria-label="Toggle high contrast" aria-pressed={highContrast} className="accessibility-toggle" onClick={() => setHighContrast((current) => !current)} type="button"><span aria-hidden="true">◐</span><span className="accessibility-toggle-label">Contrast</span></button>
            <button aria-label="About Emergency SOS" className="topbar-help" onClick={() => showNotice("About Emergency SOS", "SOS creates a local record and does not contact people or emergency services. A trusted same-origin sync endpoint may receive the record if one is configured. Live GPS is requested by your browser while the app is open; OpenStreetMap provides map tiles, and your profile details stay only in this page's memory.")} type="button"><CircleHelp size={17} /><span>About</span></button>
            <button aria-label="Open profile" className="topbar-profile" onClick={() => setActiveScreen("Profile")} type="button"><UserRound size={17} /><span className="topbar-profile-name">{profile.name || "Profile"}</span></button>
          </div>
        </header>
        <main className="main-content">
          {!isOnline && (
            <div className="network-banner network-banner--offline" role="status" aria-live="polite">
              <strong>OFFLINE MODE</strong>
              <span>The browser reports no network connection. Records are saved locally when browser storage is available; check any storage notice. No remote service or emergency responder receives them.</span>
            </div>
          )}
          {isOnline && (
            <div className="network-banner network-banner--online" role="status" aria-live="polite">
              <strong>ONLINE</strong>
              <span>The browser reports a network connection. This does not confirm that a sync endpoint or emergency service is reachable.</span>
            </div>
          )}
          {networkNotice && (
            <div className="network-banner network-banner--notice" role="status">
              <span>{networkNotice}</span>
              <button aria-label="Dismiss connection status" onClick={() => setNetworkNotice(null)} type="button">Dismiss</button>
            </div>
          )}
          {offlineQueueItems.length > 0 && (
            <section className="pending-records" aria-labelledby="pending-records-heading">
              <div className="pending-records-heading">
                <div>
                  <h2 id="pending-records-heading">Pending local records <span>{offlineQueueItems.length}</span></h2>
                  <p>{syncEndpointAvailable
                    ? "Records are saved in this browser before retry. A server acknowledgement does not mean emergency help was contacted."
                    : "No same-origin sync endpoint is configured. These records are local-only and have not been transmitted."}</p>
                </div>
                <button
                  type="button"
                  className="pending-records-retry"
                  disabled={!isOnline || isRetryingQueue}
                  onClick={() => { void retryPendingQueue(); }}
                >
                  {isRetryingQueue ? "Retrying…" : "Retry pending"}
                </button>
              </div>
              <ul>
                {offlineQueueItems.map((item) => (
                  <li key={item.alert.id}>
                    <div className="pending-record-main">
                      <strong>{item.alert.origin === "bystander" ? "Bystander report" : "SOS record"}</strong>
                      <span>{item.alert.location ? "GPS snapshot saved" : "No GPS snapshot"}</span>
                    </div>
                    <div className="pending-record-state">
                      <strong>{item.lastError ? "RETRY FAILED · LOCAL ONLY" : "PENDING · LOCAL ONLY"}</strong>
                      <span>Updated {new Date(item.updatedAt).toLocaleString()}</span>
                      {item.lastAttemptAt && <span>Last attempt {new Date(item.lastAttemptAt).toLocaleString()} · {item.attempts} total</span>}
                      {item.lastError && <span className="pending-record-error">{item.lastError}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className={`submission-banner ${combinedStorageWarning ? "submission-banner--warning" : ""}`} role={combinedStorageWarning ? "alert" : "status"}>
            <strong>{combinedStorageWarning ? "LOCAL STORAGE NOTICE" : "SOS READY"}</strong>
            <span>{combinedStorageWarning || (syncEndpointAvailable
              ? "SOS records and trusted contacts are saved locally. SOS records may sync to the configured same-origin server; contacts remain local."
              : "SOS records and trusted contacts are stored only in this browser.")}</span>
          </div>
          {renderScreen()}
          <footer className="app-footer"><span>Emergency SOS <i>·</i> Local records</span><span>Browser GPS · session-only profile <b>♥</b></span></footer>
        </main>
      </div>
      <MobileNavigation active={activeScreen} onNavigate={setActiveScreen} />
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="APP INFO">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
