import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MessageSquareText, ShieldCheck, Trash2 } from "lucide-react";
import { Modal } from "./Modal";
import { TurnstileChallenge } from "./TurnstileChallenge";
import {
  ensurePublicAccessToken,
  getPublicAccessToken,
  PUBLIC_SOS_ATTESTATION_VERSION,
  publicSosRequest,
  type PublicRecipient,
} from "../services/publicSos";

type RecipientList = {
  recipients: PublicRecipient[];
  attested: boolean;
  attestationVersion: string;
};

function isRecipientList(value: unknown): value is RecipientList {
  return typeof value === "object" && value !== null &&
    "recipients" in value && Array.isArray(value.recipients) &&
    "attested" in value && typeof value.attested === "boolean" &&
    "attestationVersion" in value && typeof value.attestationVersion === "string";
}

export function PublicSmsContacts() {
  const [recipients, setRecipients] = useState<PublicRecipient[]>([]);
  const [attested, setAttested] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [challengeKey, setChallengeKey] = useState(0);
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [attestationOpen, setAttestationOpen] = useState(false);
  const [attestationConfirmed, setAttestationConfirmed] = useState(false);
  const [removing, setRemoving] = useState<PublicRecipient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRecipients = useCallback(async () => {
    setIsLoading(true);
    try {
      const result: unknown = await publicSosRequest("/api/sos/contacts", "GET");
      if (!isRecipientList(result)) throw new Error("Emergency contacts could not be loaded.");
      setRecipients(result.recipients);
      setAttested(result.attested);
      setSessionReady(true);
      setError(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Emergency contacts could not be loaded.");
      setSessionReady(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicAccessToken()
      .then(() => {
        if (active) return loadRecipients();
      })
      .catch(() => {
        if (active) {
          setIsLoading(false);
          setSessionReady(false);
        }
      });
    return () => { active = false; };
  }, [loadRecipients]);

  const handleChallengeError = useCallback((message: string) => {
    setError(message);
  }, []);

  const handleChallengeToken = useCallback((token: string) => {
    setCaptchaToken(token);
    if (!token) setError("Please complete the security check again.");
  }, []);

  async function createSession(token: string) {
    setIsBusy(true);
    setError(null);
    try {
      await ensurePublicAccessToken(token);
      setSessionReady(true);
      await loadRecipients();
    } catch {
      setError("A private device session could not be started. Please try again.");
      setSessionReady(false);
    } finally {
      setIsBusy(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  function startEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setCaptchaToken("");
    setChallengeKey((key) => key + 1);
    if (attested) setEnrolling(true);
    else {
      setAttestationConfirmed(false);
      setAttestationOpen(true);
    }
  }

  async function recordAttestation() {
    if (!captchaToken || !attestationConfirmed || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const result = await publicSosRequest<{ attested: boolean; attestationVersion: string }>(
        "/api/sos/attest",
        "POST",
        {
          confirmed: true,
          version: PUBLIC_SOS_ATTESTATION_VERSION,
          captchaToken,
        },
      );
      if (!result.attested || result.attestationVersion !== PUBLIC_SOS_ATTESTATION_VERSION) {
        throw new Error("Sender attestation could not be confirmed.");
      }
      setAttested(true);
      setAttestationOpen(false);
      setEnrolling(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sender attestation could not be recorded.");
    } finally {
      setIsBusy(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  async function saveRecipient() {
    if (!captchaToken || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await publicSosRequest("/api/sos/contacts", "POST", {
        name: formName.trim(),
        phone: formPhone.trim(),
        captchaToken,
      });
      setNotice("Contact saved to this private session. No SMS was sent during setup.");
      setFormName("");
      setFormPhone("");
      setEnrolling(false);
      await loadRecipients();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The contact could not be saved.");
    } finally {
      setIsBusy(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  function confirmRemoval(recipient: PublicRecipient) {
    setRemoving(recipient);
    setError(null);
    setCaptchaToken("");
    setChallengeKey((key) => key + 1);
  }

  async function removeRecipient() {
    if (!removing || !captchaToken || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await publicSosRequest("/api/sos/contacts", "DELETE", {
        id: removing.id,
        captchaToken,
      });
      setNotice(`${removing.name} was removed from your server-side contact list.`);
      setRemoving(null);
      await loadRecipients();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The contact could not be removed.");
    } finally {
      setIsBusy(false);
      setCaptchaToken("");
      setChallengeKey((key) => key + 1);
    }
  }

  return (
    <section aria-labelledby="public-sms-contacts-title" className="surface-card public-sms-contacts">
      <div className="section-title-row">
        <div>
          <span className="card-overline">PRIVATE ANONYMOUS SESSION</span>
          <h2 id="public-sms-contacts-title">SMS alert contacts</h2>
        </div>
        <span className="test-sms-icon"><MessageSquareText size={18} /></span>
      </div>
      <p className="test-sms-description">
        Available only in India based on server-side IP country detection. Add up to five family contacts to this server-stored list; Indian +91 mobile numbers only. Local device contacts are never used as message destinations. Adding a contact does not send an SMS.
      </p>

      {isLoading && <p aria-live="polite" className="test-sms-auth-status" role="status">Loading private contact list…</p>}
      {!sessionReady && !isLoading && (
        <div className="public-sms-session">
          <p>A private anonymous device session keeps this list separate from other visitors. No Google login is required.</p>
          <TurnstileChallenge
            action="public_session"
            key={`session-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          <button
            className="primary-button"
            disabled={!captchaToken || isBusy}
            onClick={() => void createSession(captchaToken)}
            type="button"
          >
            {isBusy ? "Preparing private session…" : "Continue"}
          </button>
        </div>
      )}

      {sessionReady && (
        <>
          <div className="public-recipient-list">
            {recipients.length === 0 && (
              <p className="no-events-copy">No server-stored contacts yet. Contacts stored only in this browser are not used for SMS.</p>
            )}
            {recipients.map((recipient) => (
              <article className="public-recipient-row" key={recipient.id}>
                <div>
                  <strong>{recipient.name}</strong>
                  <span>{recipient.phone}</span>
                </div>
                <span className="status-badge status-badge--resolved">ACTIVE</span>
                <button
                  aria-label={`Remove ${recipient.name} from SMS contacts`}
                  className="icon-button icon-button--danger"
                  onClick={() => confirmRemoval(recipient)}
                  type="button"
                >
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
          {recipients.length < 5 && (
            <form className="public-sms-enroll-form" onSubmit={startEnrollment}>
              <label>
                Contact name
                <input
                  maxLength={80}
                  onChange={(event) => setFormName(event.target.value)}
                  placeholder="Name shown in your list"
                  required
                  value={formName}
                />
              </label>
              <label>
                Indian mobile number (+91 E.164)
                <input
                  autoComplete="tel"
                  onChange={(event) => setFormPhone(event.target.value)}
                  placeholder="+919876543210"
                  pattern="\+91[6-9][0-9]{9}"
                  required
                  type="tel"
                  title="Enter an Indian mobile number in +91 E.164 format, such as +919876543210."
                  value={formPhone}
                />
              </label>
              <button className="primary-button" type="submit">Add contact</button>
            </form>
          )}
        </>
      )}

      {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
      {notice && <p className="test-sms-feedback test-sms-feedback--success" role="status"><ShieldCheck size={15} />{notice}</p>}
      <div className="test-sms-note">
        <ShieldCheck size={15} />
        <span>
          {attested
            ? "One-time sender attestation is recorded for this anonymous session. It records your representation; it does not verify each person's permission."
            : "A one-time sender attestation is required before the first contact is saved. It is not recipient verification or proof of consent."}
        </span>
      </div>
      <p className="no-events-copy">
        This contact list is tied to this browser's anonymous Supabase session. Clearing browser storage or losing that session makes these contacts unrecoverable; there is no account-recovery flow.
      </p>

      {attestationOpen && (
        <Modal
          onClose={() => !isBusy && setAttestationOpen(false)}
          title="Confirm sender attestation"
          eyebrow="ONE-TIME SETUP"
        >
          <p className="modal-body-copy">
            Before adding your first family contact, confirm that you are authorized to list these people and have a lawful basis to use their numbers for emergency alerts. This records your representation only; it does not verify a recipient or prove their consent.
          </p>
          <label className="public-sos-confirm-checkbox">
            <input
              checked={attestationConfirmed}
              onChange={(event) => setAttestationConfirmed(event.target.checked)}
              type="checkbox"
            />
            <span>I confirm this sender attestation for my private session.</span>
          </label>
          <TurnstileChallenge
            action="sender_attestation"
            key={`attestation-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button className="secondary-button" disabled={isBusy} onClick={() => setAttestationOpen(false)} type="button">Cancel</button>
            <button
              className="primary-button"
              disabled={!captchaToken || !attestationConfirmed || isBusy}
              onClick={() => void recordAttestation()}
              type="button"
            >
              {isBusy ? "Recording…" : "Confirm once"}
            </button>
          </div>
        </Modal>
      )}

      {enrolling && (
        <Modal onClose={() => !isBusy && setEnrolling(false)} title="Save emergency contact?" eyebrow="SERVER-STORED CONTACT">
          <p className="modal-body-copy">
            Save {formName.trim()} ({formPhone.trim()}) to this private session? The number is encrypted at rest. No verification message or emergency SMS will be sent during setup.
          </p>
          <TurnstileChallenge
            action="contact_add"
            key={`contact-add-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          {error && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button className="secondary-button" disabled={isBusy} onClick={() => setEnrolling(false)} type="button">Cancel</button>
            <button className="primary-button" disabled={!captchaToken || isBusy} onClick={() => void saveRecipient()} type="button">
              {isBusy ? "Saving…" : "Save contact"}
            </button>
          </div>
        </Modal>
      )}

      {removing && (
        <Modal onClose={() => !isBusy && setRemoving(null)} title="Remove SMS contact?" eyebrow="REMOVE FROM ALERT LIST">
          <p className="modal-body-copy">Remove {removing.name} from this server-side contact list? Future alerts will no longer be sent to this number.</p>
          <TurnstileChallenge
            action="contact_manage"
            key={`remove-${challengeKey}`}
            onError={handleChallengeError}
            onToken={handleChallengeToken}
          />
          <div className="modal-actions">
            <button className="secondary-button" disabled={isBusy} onClick={() => setRemoving(null)} type="button">Keep contact</button>
            <button className="danger-button" disabled={!captchaToken || isBusy} onClick={() => void removeRecipient()} type="button">
              {isBusy ? "Removing…" : "Confirm removal"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
