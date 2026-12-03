import { useEffect, useRef, useState } from "react";
import { CircleHelp, UserRound } from "lucide-react";
import { Modal } from "./components/Modal";
import { MobileNavigation, Sidebar } from "./components/Navigation";
import { Actions } from "./screens/Actions";
import { Contacts } from "./screens/Contacts";
import { Dashboard } from "./screens/Dashboard";
import { History } from "./screens/History";
import { Profile, type UserProfile } from "./screens/Profile";
import { Settings } from "./screens/Settings";
import { createId, loadAlerts, saveAlerts, transitionAlertStatus } from "./services/alerts";
import { loadContacts, saveContacts } from "./services/contacts";
import { requestCurrentLocation, watchCurrentLocation, type LiveLocationStatus } from "./services/geolocation";
import type { AlertEvent, AlertRecord, Contact, Screen } from "./types";

type Notice = { title: string; message: string };
const SOS_COOLDOWN_MS = 30_000;

function createEvent(type: AlertEvent["type"], message: string): AlertEvent {
  return { id: createId("event"), type, timestamp: new Date().toISOString(), message };
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<Screen>("Overview");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [initialAlerts] = useState(() => loadAlerts());
  const [initialContacts] = useState(() => loadContacts());
  const [alerts, setAlerts] = useState<AlertRecord[]>(initialAlerts.alerts);
  const [contacts, setContacts] = useState<Contact[]>(initialContacts.contacts);
  const alertsRef = useRef(initialAlerts.alerts);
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
      setLiveLocation,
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

  function showNotice(title: string, message: string) {
    setNotice({ title, message });
  }

  function commitAlerts(nextAlerts: AlertRecord[]) {
    alertsRef.current = nextAlerts;
    setAlerts(nextAlerts);
    setStorageWarning(saveAlerts(nextAlerts));
  }

  function commitContacts(nextContacts: Contact[]) {
    setContacts(nextContacts);
    setContactStorageWarning(saveContacts(nextContacts));
  }

  function updateAlert(alertId: string, update: (alert: AlertRecord) => AlertRecord) {
    const currentAlerts = alertsRef.current;
    const nextAlerts = currentAlerts.map((alert) => alert.id === alertId ? update(alert) : alert);
    if (nextAlerts.some((alert, index) => alert !== currentAlerts[index])) commitAlerts(nextAlerts);
  }

  function activateAlert() {
    if (alertsRef.current.some((alert) => alert.status === "ACTIVE")) return;
    const activatedAt = new Date().toISOString();
    const activationTime = Date.parse(activatedAt);
    if (activationTime - lastActivationAtRef.current < SOS_COOLDOWN_MS) return;
    lastActivationAtRef.current = activationTime;
    const alert: AlertRecord = {
      id: createId("sos"),
      activatedAt,
      status: "ACTIVE",
      location: null,
      locationState: "idle",
      locationError: null,
      events: [{
        id: createId("event"),
        type: "sos_initiated",
        timestamp: activatedAt,
        message: "SOS activated as a local record on this device. No call or notification was sent.",
      }],
    };
    commitAlerts([...alertsRef.current, alert]);
    setActivationNotice("SOS record created on this device. SMS is disabled; no one was notified.");
  }

  function closeAlert(alertId: string, status: "CANCELLED" | "RESOLVED") {
    const alert = alertsRef.current.find((item) => item.id === alertId);
    if (!alert || alert.status !== "ACTIVE") return;
    const eventType = status === "CANCELLED" ? "alert_cancelled" : "alert_resolved";
    const message = status === "CANCELLED"
      ? "The local SOS record was cancelled. No notification was sent."
      : "The local SOS record was marked resolved. No notification was sent.";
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

  function renderScreen() {
    switch (activeScreen) {
      case "Trusted contacts":
        return <Contacts contacts={contacts} onContactsChange={commitContacts} />;
      case "Alert history":
        return <History alerts={alerts} />;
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
    <div className="app-shell">
      <Sidebar active={activeScreen} onNavigate={setActiveScreen} profileName={profile.name} />
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-mark">S</span><span>Emergency SOS</span><span className="topbar-slash">/</span><strong>{activeScreen}</strong></div>
          <div className="topbar-actions">
            <span className="sms-disabled-label">SMS disabled</span>
            <button aria-label="About Emergency SOS" className="topbar-help" onClick={() => showNotice("About Emergency SOS", "SOS creates a local record only and does not contact anyone. SMS is unavailable and disabled for this submission. Live GPS is requested by your browser while the app is open; OpenStreetMap provides map tiles, and your profile details stay only in this page's memory.")} type="button"><CircleHelp size={17} /><span>About</span></button>
            <button aria-label="Open profile" className="topbar-profile" onClick={() => setActiveScreen("Profile")} type="button"><UserRound size={17} /><span className="topbar-profile-name">{profile.name || "Profile"}</span></button>
          </div>
        </header>
        <main className="main-content">
          <div className={`submission-banner ${combinedStorageWarning ? "submission-banner--warning" : ""}`} role={combinedStorageWarning ? "alert" : "status"}>
            <strong>{combinedStorageWarning ? "LOCAL STORAGE NOTICE" : "SOS READY · SMS UNAVAILABLE"}</strong>
            <span>{combinedStorageWarning || "SOS records and trusted contacts are stored only in this browser. SMS is disabled and unavailable; no message will be sent or reported as delivered."}</span>
          </div>
          {renderScreen()}
          <footer className="app-footer"><span>Emergency SOS <i>·</i> Local records · SMS unavailable</span><span>Browser GPS · session-only profile <b>♥</b></span></footer>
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
