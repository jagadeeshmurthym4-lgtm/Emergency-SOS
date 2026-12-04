import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CircleHelp, MapPin, UserRound } from "lucide-react";
import { Modal } from "./components/Modal";
import { MobileNavigation, Sidebar } from "./components/Navigation";
import { Actions } from "./screens/Actions";
import { Bystander } from "./screens/Bystander";
import { Contacts } from "./screens/Contacts";
import { Dashboard } from "./screens/Dashboard";
import { History } from "./screens/History";
import { Profile } from "./screens/Profile";
import { loadProfile, saveProfile, type UserProfile } from "./services/profile";
import { Settings } from "./screens/Settings";
import { NearbyServices } from "./screens/NearbyServices";
import { createId, loadAlerts, saveAlerts, transitionAlertStatus } from "./services/alerts";
import { loadContacts, saveContacts } from "./services/contacts";
import { requestCurrentLocation, type LiveLocationStatus } from "./services/geolocation";
import {
  enqueueOfflineRecord,
  hasConfiguredSyncEndpoint,
  loadOfflineQueue,
  reconcileOfflineQueueLocally,
  recoverQueuedAlerts,
  saveOfflineQueueItems,
  syncPendingOfflineRecords,
  type OfflineQueueItem,
} from "./services/offlineQueue";
import { defaultPreferences, loadPreferences, savePreferences, type SafetyPreferences } from "./services/preferences";
import type { AlertEvent, AlertRecord, Contact, IncidentType, LocationState, Screen } from "./types";

type Notice = { title: string; message: string };
type AppShellStyle = CSSProperties & { "--text-zoom": number };
const SOS_COOLDOWN_MS = 30_000;
const SOS_SYNC_ENDPOINT = import.meta.env.VITE_SOS_SYNC_ENDPOINT ?? null;
const MIN_TEXT_ZOOM = 1;
const MAX_TEXT_ZOOM = 1.3;
const TEXT_ZOOM_STEP = 0.1;

const screenHashes: Record<Screen, string> = {
  Overview: "#overview",
  "Nearby Services": "#nearby",
  "Trusted contacts": "#contacts",
  "Alert history": "#history",
  "Bystander Mode": "#help-someone",
  "Emergency actions": "#actions",
  Profile: "#profile",
  Settings: "#settings",
};

function screenFromHash(hash: string): Screen {
  const entry = Object.entries(screenHashes).find(([, screenHash]) => screenHash === hash);
  return entry ? entry[0] as Screen : "Overview";
}

function createEvent(type: AlertEvent["type"], message: string, timestamp = new Date().toISOString()): AlertEvent {
  return { id: createId("event"), type, timestamp, message };
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<Screen>(() =>
    typeof window === "undefined" ? "Overview" : screenFromHash(window.location.hash),
  );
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
  const [textZoom, setTextZoom] = useState(MIN_TEXT_ZOOM);
  const [highContrast, setHighContrast] = useState(false);
  const alertsRef = useRef(initialAlerts.alerts);
  const liveLocationRef = useRef<AlertRecord["location"]>(null);
  const retryingQueueRef = useRef(false);
  const retryRequestedRef = useRef(false);
  const updateAlertRef = useRef(updateAlert);
  const reconcileOfflineQueueRef = useRef(reconcileOfflineQueue);
  const hasInitialQueue = initialOfflineQueue.items.length > 0;
  const [lastActivationAt, setLastActivationAt] = useState(() =>
    Math.max(0, ...initialAlerts.alerts.map((alert) => Date.parse(alert.activatedAt))),
  );
  const [storageWarning, setStorageWarning] = useState<string | null>(initialAlerts.warning);
  const [contactStorageWarning, setContactStorageWarning] = useState<string | null>(initialContacts.warning);
  const [requestingLocationAlertId, setRequestingLocationAlertId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile());
  const [preferences, setPreferences] = useState<SafetyPreferences>(() => loadPreferences());
  const [liveLocation, setLiveLocation] = useState<AlertRecord["location"]>(null);
  const [liveLocationStatus, setLiveLocationStatus] = useState<LiveLocationStatus>("idle");
  const [liveLocationError, setLiveLocationError] = useState<string | null>(null);
  const [activationNotice, setActivationNotice] = useState<string | null>(null);
  const [activationCountdown, setActivationCountdown] = useState<number | null>(null);
  const completeSOSCountdownRef = useRef<() => void>(() => undefined);
  const [clock, setClock] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeAlert = [...alerts].reverse().find((alert) => alert.status === "ACTIVE") ?? null;
  const latestAlert = [...alerts].sort((left, right) => Date.parse(right.activatedAt) - Date.parse(left.activatedAt))[0] ?? null;
  const latestLocationAlert = [...alerts].reverse().find((alert) => alert.locationState !== "idle" || alert.location !== null) ?? null;
  const combinedStorageWarning = [storageWarning, contactStorageWarning].filter(Boolean).join(" ");
  const cooldownRemaining = lastActivationAt === 0 || clock === 0
    ? 0
    : Math.max(0, Math.min(SOS_COOLDOWN_MS, SOS_COOLDOWN_MS - (clock - lastActivationAt)));
  const syncEndpointAvailable = hasConfiguredSyncEndpoint(SOS_SYNC_ENDPOINT);

  useEffect(() => {
    completeSOSCountdownRef.current = () => createLocalAlert({
      origin: "self",
      location: null,
      locationState: "idle",
      locationError: null,
    });
  });

  useEffect(() => {
    if (activationCountdown === null) return;
    const timer = window.setTimeout(() => {
      if (activationCountdown <= 1) {
        setActivationCountdown(null);
        completeSOSCountdownRef.current();
      } else {
        setActivationCountdown(activationCountdown - 1);
      }
    }, 1_000);
    return () => window.clearTimeout(timer);
  }, [activationCountdown]);

  function navigateToScreen(screen: Screen) {
    setActiveScreen(screen);
    if (window.location.hash !== screenHashes[screen]) {
      window.history.pushState(null, "", screenHashes[screen]);
    }
  }

  useEffect(() => {
    const syncScreenFromUrl = () => setActiveScreen(screenFromHash(window.location.hash));
    window.addEventListener("popstate", syncScreenFromUrl);
    window.addEventListener("hashchange", syncScreenFromUrl);
    return () => {
      window.removeEventListener("popstate", syncScreenFromUrl);
      window.removeEventListener("hashchange", syncScreenFromUrl);
    };
  }, []);

  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const mainContent = document.querySelector<HTMLElement>(".main-content");
    if (mainContent) mainContent.scrollTop = 0;
  }, [activeScreen]);

  function showNotice(title: string, message: string) {
    setNotice({ title, message });
  }

  function changeTextZoom(direction: -1 | 1) {
    setTextZoom((current) => Number(Math.min(
      MAX_TEXT_ZOOM,
      Math.max(MIN_TEXT_ZOOM, current + direction * TEXT_ZOOM_STEP),
    ).toFixed(2)));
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
        if (result.warning.includes("queue could not be saved") || result.warning.includes("could not be read")) {
          setStorageWarning(result.warning);
        }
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

  useEffect(() => {
    updateAlertRef.current = updateAlert;
  });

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
    if (activationTime - lastActivationAt < SOS_COOLDOWN_MS) {
      setActivationNotice(`Please wait ${Math.ceil((SOS_COOLDOWN_MS - (activationTime - lastActivationAt)) / 1_000)} seconds before starting another record.`);
      return false;
    }
    setLastActivationAt(activationTime);
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const description = details.origin === "self"
      ? "SOS record created."
      : `Bystander ${details.incidentType ?? "other"} incident recorded.`;
    const events = [createEvent("sos_initiated", description, activatedAt)];
    if (details.origin === "bystander") {
      events.push(createEvent("bystander_reported", "Bystander report saved locally."));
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
      ? "The pending queue copy could not be saved; no sync request was made. See the storage notice."
      : persistence.historyWarning
        ? "Browser history could not be saved; the pending copy remains in browser storage."
        : offline
          ? "SOS record saved locally."
            : syncEndpointAvailable
              ? "SOS record saved locally; sync is pending."
              : "SOS record saved locally.");
    navigateToScreen("Overview");
    if (!details.location && captureLocationIfMissing) void getAlertLocation(alert.id);
    return true;
  }

  function activateAlert() {
    if (activationCountdown !== null) return;
    setActivationCountdown(preferences.sosCountdownSeconds);
    setActivationNotice(`SOS starts in ${preferences.sosCountdownSeconds} seconds. Activate again to cancel.`);
    if (preferences.hapticsEnabled) window.navigator.vibrate?.(80);
  }

  function cancelSOSCountdown() {
    setActivationCountdown(null);
    setActivationNotice("SOS countdown cancelled. No record was created.");
  }

  function updatePreferences(next: SafetyPreferences) {
    setPreferences(next);
    const warning = savePreferences(next);
    if (warning) setStorageWarning(warning);
  }

  function restoreBackup(data: {
    alerts: AlertRecord[];
    contacts: Contact[];
    pendingRecords: OfflineQueueItem[];
    profile: UserProfile;
    preferences: SafetyPreferences;
  }) {
    const historyWarning = saveAlerts(data.alerts);
    const contactsWarning = saveContacts(data.contacts);
    alertsRef.current = data.alerts;
    setAlerts(data.alerts);
    setStorageWarning(historyWarning);
    setContacts(data.contacts);
    setContactStorageWarning(contactsWarning);
    setProfile(data.profile);
    const profileWarning = saveProfile(data.profile);
    setOfflineQueueItems(data.pendingRecords);
    const queueWarning = saveOfflineQueueItems(data.pendingRecords);
    updatePreferences(data.preferences);
    const combinedWarning = [historyWarning, contactsWarning, profileWarning, queueWarning].filter(Boolean).join(" ") || null;
    setStorageWarning(combinedWarning);
  }

  function clearAllLocalData() {
    let warning: string | null = null;
    try {
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith("emergency-sos.")) window.localStorage.removeItem(key);
      }
    } catch {
      warning = "Some local data could not be removed from this browser.";
    }
    alertsRef.current = [];
    setAlerts([]);
    setContacts([]);
    setOfflineQueueItems([]);
    setProfile({ name: "", phoneNumbers: [], bloodGroup: "", allergies: "", medications: "", iceNotes: "", persistLocally: false });
    setPreferences(defaultPreferences);
    setStorageWarning(warning);
    setContactStorageWarning(null);
    setLiveLocation(null);
    liveLocationRef.current = null;
    setLiveLocationStatus("idle");
    setLiveLocationError(null);
    setActivationCountdown(null);
    setActivationNotice(null);
    setLastActivationAt(0);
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
      setLiveLocationStatus("unsupported");
      setLiveLocationError(message);
      updateAlert(alertId, (current) => ({
        ...current,
        locationState: "unsupported",
        locationError: message,
        events: [...current.events, createEvent("location_unavailable", message)],
      }));
      return;
    }

    setRequestingLocationAlertId(alertId);
    setLiveLocationStatus("requesting");
    setLiveLocationError(null);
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
        liveLocationRef.current = result.location;
        setLiveLocation(result.location);
        setLiveLocationStatus("available");
        setLiveLocationError(null);
        return {
          ...current,
          location: result.location,
          locationState: "captured",
          locationError: null,
          events: [...current.events, createEvent("location_captured", `Location captured with approximately ${Math.round(result.location.accuracy)} metres accuracy. Stored on this device.`)],
        };
      }

      setLiveLocationStatus(result.kind);
      setLiveLocationError(result.message);
      return {
        ...current,
        locationState: result.kind,
        locationError: result.message,
        events: [...current.events, createEvent("location_unavailable", result.message)],
      };
    });
  }

  function setNearbyLocation(location: NonNullable<AlertRecord["location"]>) {
    setLiveLocation(location);
    setLiveLocationStatus("available");
    setLiveLocationError(null);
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
      return;
    }

    void retryPendingQueue();
  }

  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      const active = alertsRef.current.find((alert) => alert.status === "ACTIVE");
      if (active) {
        const snapshot = liveLocationRef.current ?? active.location;
        updateAlertRef.current(active.id, (current) => ({
          ...current,
          location: snapshot,
          locationState: snapshot ? "captured" : current.locationState,
          locationError: snapshot ? null : current.locationError,
        }));
      }
    };
    const handleOnline = () => {
      setIsOnline(true);
      reconcileOfflineQueueRef.current();
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    if (navigator.onLine && hasInitialQueue) reconcileOfflineQueueRef.current();
    if (!navigator.onLine) handleOffline();
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [hasInitialQueue]);

  useEffect(() => {
    reconcileOfflineQueueRef.current = reconcileOfflineQueue;
  });

  function renderScreen() {
    switch (activeScreen) {
      case "Trusted contacts":
        return <Contacts contacts={contacts} liveLocation={liveLocation} onContactsChange={commitContacts} />;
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
        return <Actions countryRegion={preferences.countryRegion} />;
      case "Profile":
        return <Profile onSave={setProfile} profile={profile} />;
      case "Settings":
        return <Settings
          liveLocationStatus={liveLocationStatus}
          locationState={latestLocationAlert?.locationState ?? null}
          isRequestingLocation={requestingLocationAlertId !== null}
          preferences={preferences}
          onPreferencesChange={updatePreferences}
          backupData={{ alerts, contacts, pendingRecords: offlineQueueItems, profile, preferences }}
          onRestoreBackup={restoreBackup}
          onClearAllData={clearAllLocalData}
        />;
      case "Nearby Services":
        return <NearbyServices onLocation={setNearbyLocation} onNavigate={navigateToScreen} />;
      default:
        return (
          <Dashboard
            activeAlert={activeAlert}
            alerts={alerts}
            contacts={contacts}
            cooldownRemaining={cooldownRemaining}
            activationCountdown={activationCountdown}
            voiceEnabled={preferences.voiceEnabled}
            liveLocation={liveLocation}
            liveLocationError={liveLocationError}
            liveLocationStatus={liveLocationStatus}
            isRequestingLocation={requestingLocationAlertId === activeAlert?.id}
            locationState={activeAlert?.locationState ?? latestAlert?.locationState ?? "idle"}
            name={profile.name}
            notice={activationNotice}
            onActivate={activateAlert}
            onCancelActivation={cancelSOSCountdown}
            onCancel={(id) => closeAlert(id, "CANCELLED")}
            onNavigate={navigateToScreen}
            onRequestLocation={getAlertLocation}
            onResolve={(id) => closeAlert(id, "RESOLVED")}
            onDismissNotice={() => setActivationNotice(null)}
          />
        );
    }
  }

  const appShellStyle: AppShellStyle = { "--text-zoom": textZoom };
  const activeScreenLabel = activeScreen === "Nearby Services"
    ? "Nearby services"
    : activeScreen === "Bystander Mode"
      ? "Help someone"
      : activeScreen;

  return (
    <div className={`app-shell${textZoom > MIN_TEXT_ZOOM ? " app-shell--large-text" : ""}${highContrast ? " app-shell--high-contrast" : ""}`} style={appShellStyle}>
      <Sidebar active={activeScreen} onNavigate={navigateToScreen} profileName={profile.name} />
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-mark">S</span><span>Emergency SOS</span><span className="topbar-slash">/</span><strong>{activeScreenLabel}</strong></div>
          <div className="topbar-actions">
            <div aria-label="Text size controls" className="text-zoom-controls" role="group">
              <button aria-label="Decrease text size" className="accessibility-toggle" disabled={textZoom <= MIN_TEXT_ZOOM} onClick={() => changeTextZoom(-1)} type="button">A−</button>
              <button aria-label="Increase text size" className="accessibility-toggle" disabled={textZoom >= MAX_TEXT_ZOOM} onClick={() => changeTextZoom(1)} type="button">A+</button>
            </div>
            <button aria-label="Toggle high contrast" aria-pressed={highContrast} className="accessibility-toggle" onClick={() => setHighContrast((current) => !current)} type="button"><span aria-hidden="true">◐</span><span className="accessibility-toggle-label">Contrast</span></button>
            <button aria-label="About Emergency SOS" className="topbar-help" onClick={() => showNotice("About Emergency SOS", "SOS records are saved locally. A configured same-origin endpoint may receive saved records; this app does not dispatch emergency services. GPS is requested only after an action. OpenStreetMap tile requests reveal the approximate viewed area; Nearby Services sends GPS coordinates to Overpass for searches and to OSRM only when requesting a route.")} type="button"><CircleHelp size={17} /><span>About</span></button>
            <button aria-label="Open profile" className="topbar-profile" onClick={() => navigateToScreen("Profile")} type="button"><UserRound size={17} /><span className="topbar-profile-name">{profile.name || "Profile"}</span></button>
          </div>
        </header>
        <main className="main-content">
          {!isOnline && (
            <div className="network-banner network-banner--offline" role="status" aria-live="polite">
              <strong>OFFLINE</strong>
            </div>
          )}
          {isOnline && (
            <div className="network-banner network-banner--online" role="status" aria-live="polite">
              <strong>ONLINE</strong>
            </div>
          )}
          {offlineQueueItems.length > 0 && (
            <section className="pending-records" aria-labelledby="pending-records-heading">
              <div className="pending-records-heading">
                <div>
                  <h2 id="pending-records-heading">Pending local records <span>{offlineQueueItems.length}</span></h2>
                  <span className="pending-records-summary">{syncEndpointAvailable
                    ? "Saved locally; sync endpoint configured."
                    : "Local only; no sync endpoint configured."}</span>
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
          {combinedStorageWarning && (
            <div className="submission-banner submission-banner--warning" role="alert">
              <strong>LOCAL STORAGE NOTICE</strong>
              <span>{combinedStorageWarning}</span>
            </div>
          )}
          {renderScreen()}
          <footer className="app-footer"><span>Emergency SOS <i>·</i> Local records</span><span>Browser GPS · session-only profile <b>♥</b></span></footer>
        </main>
      </div>
      <MobileNavigation active={activeScreen} onNavigate={navigateToScreen} />
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="APP INFO">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
