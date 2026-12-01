import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { Info, MessageSquareText, ShieldCheck } from "lucide-react";
import { Modal } from "./Modal";
import {
  clearOAuthReturnToActions,
  getSupabaseClient,
  prepareOAuthReturnToActions,
} from "../services/supabase";

const alertIdPattern = /^sos-[a-zA-Z0-9][a-zA-Z0-9-]{5,119}$/;
const testMessagePrefix = "SOS TEST ONLY:";
const initialMessage = "SOS TEST ONLY: This is a test message, not an emergency alert.";

type Feedback = { kind: "success" | "error"; message: string };

function isValidMessage(message: string): boolean {
  const value = message.trim();
  return value.length >= 20 &&
    value.length <= 320 &&
    value.startsWith(`${testMessagePrefix} `) &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

export function TestSmsPanel() {
  const supabase = getSupabaseClient();
  const [alertId, setAlertId] = useState("");
  const [message, setMessage] = useState(initialMessage);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [authLoading, setAuthLoading] = useState(supabase !== null);
  const [session, setSession] = useState<Session | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const isValidAlertId = alertIdPattern.test(alertId.trim());
  const canReview = isValidAlertId && isValidMessage(message);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    let authStateResolved = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (_event !== "INITIAL_SESSION" || nextSession !== null) authStateResolved = true;
      if (!active) return;
      setSession(nextSession);
      setAuthLoading(false);
      setAuthMessage(null);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (!authStateResolved) setSession(data.session);
      setAuthLoading(false);
      if (error && !authStateResolved) setAuthMessage("The saved sign-in could not be restored. Sign in with Google again.");
    }).catch(() => {
      if (!active) return;
      if (!authStateResolved) {
        setSession(null);
        setAuthMessage("The saved sign-in could not be restored. Sign in with Google again.");
      }
      setAuthLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  async function signInWithGoogle() {
    if (!supabase || isAuthBusy) return;
    setIsAuthBusy(true);
    setAuthMessage(null);
    prepareOAuthReturnToActions();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (error) {
        clearOAuthReturnToActions();
        setAuthMessage("Google sign-in could not be started. Check the Supabase OAuth configuration.");
      }
    } catch {
      clearOAuthReturnToActions();
      setAuthMessage("Google sign-in could not be started. Check the Supabase OAuth configuration.");
    } finally {
      setIsAuthBusy(false);
    }
  }

  async function signOut() {
    if (!supabase || isAuthBusy) return;
    setIsAuthBusy(true);
    setAuthMessage(null);
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) {
        setAuthMessage("Sign-out failed. Please try again.");
        return;
      }
      setSession(null);
      setIsConfirming(false);
      setFeedback(null);
    } catch {
      setAuthMessage("Sign-out failed. Please try again.");
    } finally {
      setIsAuthBusy(false);
    }
  }

  function reviewRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canReview) return;
    setFeedback(null);
    setIsConfirming(true);
  }

  async function sendTestSms() {
    if (!canReview || !session?.access_token || isSending) return;
    setIsSending(true);

    try {
      const response = await fetch("/api/sos/test-sms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ alertId: alertId.trim(), message: message.trim() }),
      });

      const result: unknown = await response.json();
      if (response.status === 202 && typeof result === "object" && result !== null && "status" in result && result.status === "accepted") {
        setAuthMessage(null);
        setFeedback({
          kind: "success",
          message: "Twilio accepted the test request. Delivery is not confirmed.",
        });
      } else if (response.status === 401) {
        setSession(null);
        setFeedback(null);
        setAuthMessage("Your sign-in is invalid or expired. Sign in with Google again.");
      } else if (response.status === 403) {
        setFeedback({ kind: "error", message: "This account is not authorized to use test SMS." });
      } else if (response.status === 409) {
        setFeedback({
          kind: "error",
          message: "This alert ID has already been used for a test attempt. Use a new local SOS record.",
        });
      } else if (response.status === 429) {
        setFeedback({ kind: "error", message: "The SMS test rate limit has been reached. Try again later." });
      } else {
        setFeedback({
          kind: "error",
          message: "The request could not be confirmed. The alert ID may be locked to prevent a duplicate.",
        });
      }
    } catch {
      setFeedback({
        kind: "error",
        message: "The request could not be confirmed. The alert ID may be locked to prevent a duplicate.",
      });
    } finally {
      setIsSending(false);
      setIsConfirming(false);
    }
  }

  return (
    <section aria-labelledby="test-sms-title" className="surface-card test-sms-card">
      <div className="section-title-row">
        <div>
          <span className="card-overline">ALLOWLISTED DESTINATION ONLY</span>
          <h2 id="test-sms-title">Test SMS integration</h2>
        </div>
        <span className="test-sms-icon"><MessageSquareText size={18} /></span>
      </div>
      <p className="test-sms-description">
        Use an unused alert ID from local history to send a clearly marked test message to the server-configured number.
        Saved contacts are never used. This action is separate from SOS activation and requires confirmation.
      </p>
      {authMessage && <p className="test-sms-feedback test-sms-feedback--error" role="alert">{authMessage}</p>}
      {!supabase && <p className="test-sms-feedback test-sms-feedback--error" role="alert">Test SMS requires Supabase URL and anon-key configuration.</p>}
      {supabase && authLoading && <p aria-live="polite" className="test-sms-auth-status" role="status">Checking saved sign-in…</p>}
      {supabase && !authLoading && !session && (
        <div className="test-sms-auth">
          <p>Sign in with the authorized Google account to access test SMS. The public SOS dashboard remains available without signing in.</p>
          <button className="primary-button" disabled={isAuthBusy} onClick={() => void signInWithGoogle()} type="button">
            {isAuthBusy ? "Opening Google sign-in…" : "Sign in with Google"}
          </button>
        </div>
      )}
      {supabase && session && (
        <>
          <div className="test-sms-account">
            <span>Signed in as <strong>{session.user.email ?? "Google account"}</strong></span>
            <button className="secondary-button secondary-button--small" disabled={isAuthBusy} onClick={() => void signOut()} type="button">
              {isAuthBusy ? "Signing out…" : "Sign out"}
            </button>
          </div>
          <form className="test-sms-form" onSubmit={reviewRequest}>
            <label>
              Alert ID from local history
              <input
                autoComplete="off"
                maxLength={124}
                minLength={10}
                onChange={(event) => setAlertId(event.target.value)}
                pattern="sos-[A-Za-z0-9][A-Za-z0-9-]{5,119}"
                placeholder="sos-..."
                required
                value={alertId}
              />
              <small className="test-sms-field-hint">Copy an unused `sos-…` ID from Alert History.</small>
            </label>
            <label>
              Test message
              <textarea
                maxLength={320}
                minLength={20}
                onChange={(event) => setMessage(event.target.value)}
                required
                value={message}
              />
              <small className="test-sms-field-hint">Must start with “SOS TEST ONLY:” and be 20–320 characters. Do not include sensitive information.</small>
            </label>
            <div className="test-sms-form-footer">
              <span>{message.length}/320 characters</span>
              <button className="primary-button" disabled={!canReview || isSending} type="submit">
                Review test SMS
              </button>
            </div>
          </form>
          <div className="test-sms-note">
            <Info size={15} />
            <span>No SMS is sent when SOS is activated. A successful response means Twilio accepted the request, not that it was delivered.</span>
          </div>
        </>
      )}
      {feedback && (
        <p className={`test-sms-feedback test-sms-feedback--${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.kind === "success" && <ShieldCheck size={15} />}
          {feedback.message}
        </p>
      )}
      {isConfirming && (
        <Modal onClose={() => { if (!isSending) setIsConfirming(false); }} title="Send test SMS?" eyebrow="TEST ONLY">
          <p className="modal-body-copy">
            This will send the message only to the server-configured test number. It will not use saved contacts or notify anyone else.
            Twilio acceptance does not confirm delivery. Continue only if this is an intentional test.
          </p>
          <div className="modal-actions">
            <button className="secondary-button" disabled={isSending} onClick={() => setIsConfirming(false)} type="button">Cancel</button>
            <button className="primary-button" disabled={isSending} onClick={() => void sendTestSms()} type="button">
              {isSending ? "Sending test..." : "Confirm test SMS"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
