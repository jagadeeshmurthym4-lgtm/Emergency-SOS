import { useEffect, useRef, useState } from "react";
import { Bell, ChevronDown, CircleHelp } from "lucide-react";
import { Modal } from "./components/Modal";
import { MobileNavigation, Sidebar } from "./components/Navigation";
import { Actions } from "./screens/Actions";
import { Contacts } from "./screens/Contacts";
import { Dashboard } from "./screens/Dashboard";
import { History } from "./screens/History";
import { Settings } from "./screens/Settings";
import { createId, loadAlerts, saveAlerts, transitionAlertStatus } from "./services/alerts";
import { loadContacts, saveContacts } from "./services/contacts";
import { requestCurrentLocation } from "./services/geolocation";
import { clearOAuthReturnToActions, shouldReturnToActionsAfterOAuth } from "./services/supabase";
import type { AlertEvent, AlertRecord, Contact, Screen } from "./types";

type Notice = { title: string; message: string };

function createEvent(type: AlertEvent["type"], message: string): AlertEvent {
  return { id: createId("event"), type, timestamp: new Date().toISOString(), message };
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<Screen>(() =>
    shouldReturnToActionsAfterOAuth() ? "Emergency actions" : "Overview",
  );
  const [notice, setNotice] = useState<Notice | null>(null);
  const [initialAlerts] = useState(() => loadAlerts());
  const [initialContacts] = useState(() => loadContacts());
  const [alerts, setAlerts] = useState<AlertRecord[]>(initialAlerts.alerts);
  const [contacts, setContacts] = useState<Contact[]>(initialContacts.contacts);
  const alertsRef = useRef(initialAlerts.alerts);
  const [storageWarning, setStorageWarning] = useState<string | null>(initialAlerts.warning);
  const [contactStorageWarning, setContactStorageWarning] = useState<string | null>(initialContacts.warning);
  const [requestingLocationAlertId, setRequestingLocationAlertId] = useState<string | null>(null);

  useEffect(() => {
    clearOAuthReturnToActions();
  }, []);

  const activeAlert = [...alerts].reverse().find((alert) => alert.status === "ACTIVE") ?? null;
  const latestAlert = [...alerts].sort((left, right) => Date.parse(right.activatedAt) - Date.parse(left.activatedAt))[0] ?? null;
  const latestLocationAlert = [...alerts].reverse().find((alert) => alert.locationState !== "idle" || alert.location !== null) ?? null;
  const combinedStorageWarning = [storageWarning, contactStorageWarning].filter(Boolean).join(" ");
  const sampleContactNotice = contacts.some((contact) => contact.isSample) ? "Fictional starter contacts are included. " : "";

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
      case "Settings":
        return <Settings locationState={latestLocationAlert?.locationState ?? null} isRequestingLocation={requestingLocationAlertId !== null} />;
      default:
        return (
          <Dashboard
            activeAlert={activeAlert}
            alerts={alerts}
            contacts={contacts}
            isRequestingLocation={requestingLocationAlertId === activeAlert?.id}
            locationState={activeAlert?.locationState ?? latestAlert?.locationState ?? "idle"}
            onActivate={activateAlert}
            onCancel={(id) => closeAlert(id, "CANCELLED")}
            onNavigate={setActiveScreen}
            onRequestLocation={getAlertLocation}
            onResolve={(id) => closeAlert(id, "RESOLVED")}
          />
        );
    }
  }

  return (
    <div className="app-shell">
      <Sidebar active={activeScreen} onNavigate={setActiveScreen} />
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-context"><span className="topbar-context-mark">S</span><span>Emergency SOS</span><span className="topbar-slash">/</span><strong>{activeScreen}</strong></div>
          <div className="topbar-actions">
            <span className="preview-label"><span /> UI PREVIEW</span>
            <button aria-label="About this demo" className="topbar-help" onClick={() => showNotice("About this preview", "Local SOS records stay in this browser and activation does not contact anyone. Location is requested only after you choose Get current location. Public SMS is disabled unless explicitly enabled on the production server. If enabled, a separate confirmation is required for server-stored contacts; the one-time sender attestation does not verify recipient permission. Coordinates are off by default. Twilio acceptance does not confirm delivery. Emergency Actions offers confirmed tel links; you must place any call yourself.")} type="button"><CircleHelp size={17} /><span>About</span></button>
            <button aria-label="Demo notifications" className="topbar-notification" onClick={() => showNotice("No app notifications", "The app does not provide push notifications or live monitoring. Public SMS is disabled by default; local SOS activation does not send messages.")} type="button"><Bell size={18} /><span className="notification-dot" /></button>
            <div className="topbar-profile"><span className="avatar avatar--small">AS</span><span className="topbar-profile-name">Asha</span><ChevronDown size={14} /></div>
          </div>
        </header>
        <main className="main-content">
          <div className={`demo-banner ${combinedStorageWarning ? "demo-banner--warning" : ""}`} role={combinedStorageWarning ? "alert" : undefined}>
            <span className="demo-banner-mark">✳</span>
            <strong>{combinedStorageWarning ? "LOCAL STORAGE NOTICE" : "LOCAL RECORDS + DISABLED SMS"}</strong>
            <span>{combinedStorageWarning || `${sampleContactNotice}Local SOS/GPS remain on this device. Public SMS is disabled by default; contact attestation does not verify recipient permission.`}</span>
          </div>
          {renderScreen()}
          <footer className="app-footer"><span>Emergency SOS <i>·</i> Local records with SMS disabled by default</span><span>Sender attestation · separate send confirmation <b>♥</b></span></footer>
        </main>
      </div>
      <MobileNavigation active={activeScreen} onNavigate={setActiveScreen} />
      {notice && (
        <Modal onClose={() => setNotice(null)} title={notice.title} eyebrow="PROTOTYPE NOTICE">
          <p className="modal-body-copy">{notice.message}</p>
          <div className="modal-actions"><button className="primary-button" onClick={() => setNotice(null)} type="button">Understood</button></div>
        </Modal>
      )}
    </div>
  );
}
