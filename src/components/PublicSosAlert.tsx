import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, MessageSquareText, ShieldCheck } from "lucide-react";
import type { AlertRecord } from "../types";
import { Modal } from "./Modal";
import { TurnstileChallenge } from "./TurnstileChallenge";
import {
  ensurePublicAccessToken,
  getPublicAccessToken,
  publicSosRequest,
  type PublicAlertResult,
  type PublicRecipient,
} from "../services/publicSos";

type RecipientList = { recipients: PublicRecipient[] };

function isRecipientList(value: unknown): value is RecipientList {
  return typeof value === "object" && value !== null &&
    "recipients" in value && Array.isArray(value.recipients);
}

function isAlertResult(value: unknown): value is PublicAlertResult {
  return typeof value === "object" && value !== null &&
    "alertId" in value && typeof value.alertId === "string" &&
    "status" in value && ["accepted", "failed", "uncertain"].includes(String(value.status)) &&
    "message" in value && typeof value.message === "string" &&
    "messages" in value && Array.isArray(value.messages) &&
    value.messages.every((message: unknown) =>
      typeof message === "object" && message !== null &&
      "status" in message &&
      ["sending", "accepted", "delivered", "failed", "uncertain"].includes(String(message.status)),
    );
}

type PublicSosAlertProps = {
  alert: AlertRecord;
  isRequestingLocation: boolean;
  onRequestLocation: (alertId: string) => void;
  onNavigateToContacts: () => void;
};

export function PublicSosAlert({
  alert,
  isRequestingLocation,
  onRequestLocation,
  onNavigateToContacts,
}: PublicSosAlertProps) {
  const [sessionReady, setSessionReady] = useState(false);
  const [recipientListLoaded, setRecipientListLoaded] = useState(false);
  const [sessionSetupOpen, setSessionSetupOpen] = useState(false);
  const [activeCount, setActiveCount] = useState(0);
  const [captchaToken, setCaptchaToken] = useState("");
  const [challengeKey, setChallengeKey] = useState(0);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [sendConfirmed, setSendConfirmed] = useState(false);
  const [result, setResult] = useState<PublicAlertResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sendLock = useRef(false);

  const hasCapturedLocation = alert.location !== null && alert.locationState === "captured";

  const refreshRecipientCount = useCallback(async () => {
    try {
      const value: unknown = await publicSosRequest("/api/sos/contacts", "GET");
      if (!isRecipientList(value)) throw new Error("Recipient list response was invalid.");
      setActiveCount(value.recipients.filter((recipient) =>
        recipient.status === "active").length);
      setSessionReady(true);
      setRecipientListLoaded(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Verified contacts could not be loaded.");
      setSessionReady(true);
      setRecipientListLoaded(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicAccessToken()
      .then(() => {
        if (active) setSessionReady(true);
      })
      .catch(() => {
        if (active) setSessionReady(false);
      });
    return () => { active = false; };
  }, [refreshRecipientCount]);

  const handleChallengeToken = useCallback((token: string) => {
    setCaptchaToken(token);
  }, []);
  const handleChallengeError = useCallback((message: string) => {
    setError(message);
  }, []);

  async function prepareSession() {
    if (!captchaToken || isPreparing) return;
    setIsPreparing(true);
    setError(null);
    try {
      await ensurePublicAccessToken(captchaToken);
      await refreshRecipientCount();
      setSessionSetupOpen(false);
    } catch {
      setError("A secure public session could not be started. Please try again.");
    } finally {
      setIsPreparing(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  function openReview() {
    setError(null);
    setResult(null);
    setIncludeLocation(false);
    setSendConfirmed(false);
    setCaptchaToken("");
    setChallengeKey((key) => key + 1);
    setIsReviewing(true);
  }

  async function sendAlert() {
    if (!captchaToken || !sendConfirmed || isSending || sendLock.current || activeCount < 1) return;
    sendLock.current = true;
    setIsSending(true);
    setError(null);
    try {
      const response: unknown = await publicSosRequest("/api/sos/send", "POST", {
        alertId: alert.id,
        confirmed: true,
        includeLocation,
        location: includeLocation && alert.location
          ? {
              latitude: alert.location.latitude,
              longitude: alert.location.longitude,
              accuracy: alert.location.accuracy,
            }
          : null,
        captchaToken,
      });
      if (!isAlertResult(response)) throw new Error("Emergency messaging response was invalid.");
      setResult(response);
      setIsReviewing(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The alert request could not be confirmed.");
    } finally {
      sendLock.current = false;
      setIsSending(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  return (
    <section aria-labelledby="public-sos-alert-title" className="public-sos-alert">
      <div className="public-sos-alert-heading">
        <div className="card-icon card-icon--peach"><MessageSquareText size={18} /></div>
        <div>
          <span className="card-overline">OPTIONAL · SEPARATE CONFIRMATION</span>
          <h3 id="public-sos-alert-title">Send an SOS text</h3>
        </div>
      </div>
      <p className="public-sos-alert-copy">
        Local SOS activation never sends a message. Public SMS is India-only and disabled unless explicitly enabled on the production server.
      </p>

      {!sessionReady ? (
        <div className="public-sos-session">
          <p>Optional: prepare secure messaging without Google login. SOS activation and location remain available regardless.</p>
          <button className="secondary-button" onClick={() => setSessionSetupOpen(true)} type="button">
            Prepare secure messaging
          </button>
        </div>
      ) : activeCount > 0 ? (
        <button className="primary-button public-sos-review-button" disabled={Boolean(result)} onClick={openReview} type="button">
          <MessageSquareText size={15} /> Review SMS to {activeCount} saved {activeCount === 1 ? "contact" : "contacts"}
        </button>
      ) : !recipientListLoaded ? (
        <button className="secondary-button public-sos-review-button" onClick={() => void refreshRecipientCount()} type="button">
          Check saved contacts
        </button>
      ) : (
        <div className="public-sos-no-recipients">
          <p>No server-stored SMS contacts are available. Local contacts are not used for messages.</p>
          <button className="subtle-link" onClick={onNavigateToContacts} type="button">Manage SMS recipients</button>
        </div>
      )}

      {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
      {result && (
        <div aria-live="polite" className="public-sos-result" role="status">
          <strong>
            {result.status === "accepted" ? "Request accepted"
              : result.status === "uncertain" ? "Request status uncertain"
                : "No messages succeeded"}
          </strong>
          <p>{result.message}</p>
          <ul>
            {result.messages.map((message, index) => (
              <li key={`${message.phone}-${index}`}>
                <span>{message.name} · {message.phone}</span>
                <strong className={`public-sos-message-status public-sos-message-status--${message.status}`}>
                  {message.status === "accepted" ? "Queued by Twilio"
                    : message.status === "delivered" ? "Delivered"
                      : message.status === "failed" ? "Failed / not delivered"
                        : message.status === "sending" ? "Outcome not confirmed; not resent"
                          : "Outcome uncertain; not resent"}
                </strong>
                {message.status === "accepted" && !message.trackingAvailable && (
                  <small>Provider status tracking is temporarily unavailable.</small>
                )}
                {(message.status === "sending" || message.status === "uncertain") && (
                  <small>Check SMS alert history. This alert will not be sent again automatically.</small>
                )}
              </li>
            ))}
          </ul>
          <p className="public-sos-result-note">Queued means Twilio accepted the request. It does not confirm delivery.</p>
        </div>
      )}

      <div className="test-sms-note">
        <ShieldCheck size={15} />
        <span>Messages can go only to contacts stored in this anonymous session. Sender attestation does not verify recipient permission. No real-time emergency response is guaranteed.</span>
      </div>

      {sessionSetupOpen && (
        <Modal onClose={() => !isPreparing && setSessionSetupOpen(false)} title="Prepare secure messaging?" eyebrow="OPTIONAL PUBLIC SESSION">
          <p className="modal-body-copy">This starts a private anonymous session for your saved contacts. It does not send an SMS. Your local SOS remains usable if setup fails.</p>
          <TurnstileChallenge
            action="public_session"
            key={`public-session-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button className="secondary-button" disabled={isPreparing} onClick={() => setSessionSetupOpen(false)} type="button">Not now</button>
            <button className="primary-button" disabled={!captchaToken || isPreparing} onClick={() => void prepareSession()} type="button">
              {isPreparing ? "Preparing…" : "Continue"}
            </button>
          </div>
        </Modal>
      )}

      {isReviewing && (
        <Modal onClose={() => !isSending && setIsReviewing(false)} title="Review SOS text" eyebrow="EXPLICIT SEND CONFIRMATION">
          <p className="modal-body-copy">
            This will send an emergency text to {activeCount} saved contact{activeCount === 1 ? "" : "s"} in this private session. The sender attestation does not verify recipient permission. It will not call emergency services. Twilio acceptance does not confirm delivery.
          </p>
          {hasCapturedLocation ? (
            <label className="public-sos-location-consent">
              <input checked={includeLocation} onChange={(event) => setIncludeLocation(event.target.checked)} type="checkbox" />
              <span><MapPin size={15} /> Include the location captured for this SOS in this message. Off by default.</span>
            </label>
          ) : (
            <div className="public-sos-location-empty">
              <p>No location will be shared. You can send a text without location.</p>
              <button
                className="secondary-button secondary-button--small"
                disabled={isRequestingLocation}
                onClick={() => {
                  setIsReviewing(false);
                  onRequestLocation(alert.id);
                }}
                type="button"
              >
                <MapPin size={14} /> {isRequestingLocation ? "Requesting…" : "Request location"}
              </button>
            </div>
          )}
          <label className="public-sos-confirm-checkbox">
            <input checked={sendConfirmed} onChange={(event) => setSendConfirmed(event.target.checked)} type="checkbox" />
            <span>I understand this will send an emergency SMS now to my saved contacts.</span>
          </label>
          <TurnstileChallenge
            action="sos_send"
            key={`sos-send-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button className="secondary-button" disabled={isSending} onClick={() => setIsReviewing(false)} type="button">Cancel</button>
            <button
              className="danger-button"
              disabled={!sendConfirmed || !captchaToken || isSending}
              onClick={() => void sendAlert()}
              type="button"
            >
              {isSending ? "Sending alert…" : "Confirm and send SMS"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
