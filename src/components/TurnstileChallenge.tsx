import { useEffect, useRef, useState } from "react";

type TurnstileOptions = {
  sitekey: string;
  action: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
  theme?: "light" | "dark" | "auto";
};

declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, options: TurnstileOptions): string;
      remove(widgetId: string): void;
    };
  }
}

type TurnstileChallengeProps = {
  action: "public_session" | "sender_attestation" | "contact_add" | "contact_manage" | "sos_send";
  onToken: (token: string) => void;
  onError: (message: string) => void;
};

let scriptPromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (typeof window.turnstile !== "undefined") return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  const loading = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("#cloudflare-turnstile");
    const script = existing ?? document.createElement("script");
    const onLoad = () => resolve();
    const onError = () => reject(new Error("turnstile_script_unavailable"));

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.id = "cloudflare-turnstile";
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
  const settled = loading.catch((error: unknown) => {
    scriptPromise = null;
    throw error;
  });
  scriptPromise = settled;
  return settled;
}

export function TurnstileChallenge({ action, onToken, onError }: TurnstileChallengeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  const onErrorRef = useRef(onError);
  const [status, setStatus] = useState("Loading security check…");
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

  useEffect(() => {
    onTokenRef.current = onToken;
    onErrorRef.current = onError;
  }, [onError, onToken]);

  useEffect(() => {
    let active = true;
    let widgetId: string | null = null;
    if (!siteKey) {
      setStatus("Security verification is not configured.");
      onErrorRef.current("Security verification is unavailable. Try again later.");
      return;
    }

    void loadTurnstile().then(() => {
      if (!active || !containerRef.current || !window.turnstile) return;
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        callback: (token) => {
          setStatus("Security check complete.");
          onTokenRef.current(token);
        },
        "expired-callback": () => {
          setStatus("Security check expired. Complete it again.");
          onTokenRef.current("");
        },
        "error-callback": () => {
          setStatus("Security check could not be completed.");
          onTokenRef.current("");
          onErrorRef.current("Security verification could not be completed.");
        },
        theme: "light",
      });
      setStatus("Complete the security check to continue.");
    }).catch(() => {
      if (!active) return;
      setStatus("Security check is unavailable.");
      onErrorRef.current("Security verification is unavailable. Try again later.");
    });

    return () => {
      active = false;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [action, siteKey]);

  return (
    <div className="turnstile-challenge">
      <div aria-label="Security verification" ref={containerRef} />
      <p aria-live="polite" className="turnstile-status">{status}</p>
    </div>
  );
}
