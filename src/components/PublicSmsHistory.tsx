import { useCallback, useEffect, useState } from "react";
import { MessageSquareText, ShieldCheck } from "lucide-react";
import { TurnstileChallenge } from "./TurnstileChallenge";
import { ensurePublicAccessToken, getPublicAccessToken, publicSosRequest } from "../services/publicSos";

type MessageStatus = "sending" | "accepted" | "delivered" | "failed" | "uncertain";
type AlertMessage = { name: string; phone: string; status: MessageStatus; updatedAt: string };
type AlertItem = { alertId: string; createdAt: string; includedLocation: boolean; messages: AlertMessage[] };

function isAlertList(value: unknown): value is { alerts: AlertItem[] } {
  if (typeof value !== "object" || value === null || !("alerts" in value) || !Array.isArray(value.alerts)) return false;
  return value.alerts.every((alert: unknown) =>
    typeof alert === "object" && alert !== null &&
    "alertId" in alert && typeof alert.alertId === "string" &&
    "createdAt" in alert && typeof alert.createdAt === "string" &&
    "includedLocation" in alert && typeof alert.includedLocation === "boolean" &&
    "messages" in alert && Array.isArray(alert.messages) &&
    alert.messages.every((message: unknown) =>
      typeof message === "object" && message !== null &&
      "name" in message && typeof message.name === "string" &&
      "phone" in message && typeof message.phone === "string" &&
      "updatedAt" in message && typeof message.updatedAt === "string" &&
      "status" in message &&
      ["sending", "accepted", "delivered", "failed", "uncertain"].includes(String(message.status)),
    ),
  );
}

function statusLabel(status: MessageStatus): string {
  switch (status) {
    case "sending": return "Outcome not confirmed; not resent";
    case "accepted": return "Queued by Twilio";
    case "delivered": return "Delivered";
    case "failed": return "Failed";
    default: return "Outcome uncertain; not resent";
  }
}

export function PublicSmsHistory() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [sessionReady, setSessionReady] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [challengeKey, setChallengeKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setIsLoading(true);
    try {
      const value: unknown = await publicSosRequest("/api/sos/alerts", "GET");
      if (!isAlertList(value)) throw new Error("Alert status response was invalid.");
      setAlerts(value.alerts);
      setSessionReady(true);
      setError(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "SMS alert status could not be loaded.");
      setSessionReady(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicAccessToken()
      .then(() => {
        if (active) return loadAlerts();
      })
      .catch(() => {
        if (active) {
          setIsLoading(false);
          setSessionReady(false);
        }
      });
    return () => { active = false; };
  }, [loadAlerts]);

  async function prepareSession() {
    if (!captchaToken || isPreparing) return;
    setIsPreparing(true);
    setError(null);
    try {
      await ensurePublicAccessToken(captchaToken);
      await loadAlerts();
    } catch {
      setError("A secure public session could not be started.");
      setSessionReady(false);
      setIsLoading(false);
    } finally {
      setIsPreparing(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  return (
    <section aria-labelledby="public-sms-history-title" className="surface-card public-sms-history">
      <div className="section-title-row">
        <div><span className="card-overline">SERVER-RECORDED DELIVERY STATUS</span><h2 id="public-sms-history-title">SMS alert history</h2></div>
        <span className="test-sms-icon"><MessageSquareText size={18} /></span>
      </div>
      <p className="test-sms-description">
        Twilio acceptance means queued, not delivered. Delivery changes only after a signature-verified provider callback.
      </p>
      {isLoading && <p aria-live="polite" className="test-sms-auth-status" role="status">Loading SMS status…</p>}
      {!sessionReady && !isLoading && (
        <div className="public-sms-session">
          <p>Access this private status list with your public session. No Google login is required.</p>
          <TurnstileChallenge
            action="public_session"
            key={challengeKey}
            onError={(message) => setError(message)}
            onToken={setCaptchaToken}
          />
          <button className="primary-button" disabled={!captchaToken || isPreparing} onClick={() => void prepareSession()} type="button">
            {isPreparing ? "Preparing…" : "Continue"}
          </button>
        </div>
      )}
      {sessionReady && alerts.length === 0 && !error && (
        <p className="no-events-copy">No server-recorded SMS alerts yet.</p>
      )}
      {sessionReady && alerts.length > 0 && (
        <div className="public-sms-alert-list">
          {alerts.map((alert) => (
            <article className="public-sms-history-alert" key={alert.alertId}>
              <div className="public-sms-history-heading">
                <strong>{alert.alertId}</strong>
                <time dateTime={alert.createdAt}>{new Intl.DateTimeFormat("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(alert.createdAt))}</time>
              </div>
              <p>{alert.includedLocation ? "Location included by sender choice." : "No location shared."}</p>
              <ul>
                {alert.messages.map((message, index) => (
                  <li key={`${message.phone}-${index}`}>
                    <span>{message.name} · {message.phone}</span>
                    <strong className={`public-sos-message-status public-sos-message-status--${message.status}`}>
                      {statusLabel(message.status)}
                    </strong>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
      {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
      <div className="test-sms-note"><ShieldCheck size={15} /><span>Provider status callbacks are validated with Twilio's signature. Unknown outcomes are never automatically resent.</span></div>
    </section>
  );
}
