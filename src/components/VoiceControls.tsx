import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff } from "lucide-react";
import { getSpeechRecognitionConstructor, normalizeVoiceCommand, speakGuidance } from "../services/voice";
import type { AlertLocation, Screen } from "../types";
import type { LiveLocationStatus } from "../services/geolocation";
import type { SpeechRecognitionLike } from "../services/voice";

type PendingAction = "activate" | "cancel" | null;

type VoiceControlsProps = {
  activeAlertId: string | null;
  cooldownRemaining: number;
  location: AlertLocation | null;
  locationStatus: LiveLocationStatus;
  onActivate: () => void;
  onCancel: (alertId: string) => void;
  onNavigate: (screen: Screen) => void;
};

export function VoiceControls({
  activeAlertId,
  cooldownRemaining,
  location,
  locationStatus,
  onActivate,
  onCancel,
  onNavigate,
}: VoiceControlsProps) {
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const pendingActionRef = useRef<PendingAction>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const Recognition = getSpeechRecognitionConstructor();

  useEffect(() => () => {
    recognitionRef.current?.stop();
  }, []);

  function setPending(action: PendingAction) {
    pendingActionRef.current = action;
    setPendingAction(action);
  }

  function announce(message: string) {
    const spoken = speakGuidance(message);
    setStatus(spoken
      ? message
      : `${message} Spoken guidance is unavailable; read the on-screen feedback.`);
  }

  function handleTranscript(transcript: string) {
    const command = normalizeVoiceCommand(transcript);
    const pending = pendingActionRef.current;

    if (pending === "activate") {
      if (command === "confirm sos" || command === "confirm activation") {
        setPending(null);
        onActivate();
        announce("SOS record activated on this device. No one was contacted.");
        return;
      }
      if (command === "cancel" || command === "stop") {
        setPending(null);
        announce("SOS activation cancelled.");
        return;
      }
      announce("To confirm, say confirm SOS. To stop, say cancel.");
      return;
    }

    if (pending === "cancel") {
      if (command === "confirm cancel sos" || command === "confirm cancellation") {
        const alertId = activeAlertId;
        setPending(null);
        if (alertId) {
          onCancel(alertId);
          announce("The local SOS record was cancelled.");
        } else {
          announce("There is no active SOS record to cancel.");
        }
        return;
      }
      if (command === "stop" || command === "keep active") {
        setPending(null);
        announce("The local SOS record remains active.");
        return;
      }
      announce("To cancel this local record, say confirm cancel SOS. To stop, say keep active.");
      return;
    }

    if (command.includes("activate sos") || command === "sos") {
      if (activeAlertId) {
        announce("An SOS record is already active on this device.");
      } else if (cooldownRemaining > 0) {
        announce(`Please wait ${Math.ceil(cooldownRemaining / 1_000)} seconds before creating another record.`);
      } else {
        setPending("activate");
        announce("To activate a local SOS record, say confirm SOS. No one will be contacted.");
      }
      return;
    }

    if (command.includes("cancel sos")) {
      if (!activeAlertId) {
        announce("There is no active SOS record to cancel.");
      } else {
        setPending("cancel");
        announce("To cancel the local SOS record, say confirm cancel SOS.");
      }
      return;
    }

    if (command.includes("help someone") || command.includes("bystander mode")) {
      setPending(null);
      onNavigate("Bystander Mode");
      announce("Opening Help Someone. You can save a local incident report.");
      return;
    }

    if (command.includes("where am i") || command.includes("my location")) {
      if (!location) {
        announce(locationStatus === "denied"
          ? "Location permission is denied. Use the screen controls to review browser settings."
          : "Your current GPS location is not available yet.");
      } else {
        announce(`Your location is ${location.latitude.toFixed(4)} latitude and ${location.longitude.toFixed(4)} longitude, accuracy about ${Math.round(location.accuracy)} metres.`);
      }
      return;
    }

    announce("Command not recognized. Try activate SOS, cancel SOS, help someone, or where am I.");
  }

  function startListening() {
    if (!Recognition) {
      announce("Voice recognition is unavailable. Use the on-screen controls.");
      return;
    }

    try {
      const recognition = new Recognition();
      recognition.lang = "en-US";
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript) handleTranscript(transcript);
      };
      recognition.onerror = (event) => {
        setPending(null);
        setStatus(event.error === "not-allowed"
          ? "Microphone permission was denied. Use the on-screen controls."
          : "Voice input stopped. Use the on-screen controls.");
      };
      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      setListening(true);
      announce("Listening. Say activate SOS, cancel SOS, help someone, or where am I.");
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setStatus("Voice input could not start. Use the on-screen controls.");
    }
  }

  return (
    <section aria-label="Voice-first controls" className="voice-controls">
      <div className="voice-controls-copy">
        <span className="card-overline">VOICE & ACCESSIBILITY</span>
        <h2>Hands-free help</h2>
        <p>Voice commands need microphone permission. SOS and Help Someone remain available by touch.</p>
        <p className="voice-command-list">Try: “Activate SOS”, “Cancel SOS”, “Help Someone”, or “Where am I”.</p>
      </div>
      <div className="voice-controls-actions">
        {Recognition ? (
          <button className="voice-start-button" disabled={listening} onClick={startListening} type="button">
            {listening ? <MicOff size={18} /> : <Mic size={18} />}
            {listening ? "Listening…" : "Start voice command"}
          </button>
        ) : (
          <div className="voice-fallback"><AudioLines size={17} /> Voice recognition unavailable; use touch controls.</div>
        )}
        {status && <p aria-live="polite" className="voice-feedback" role="status">{status}</p>}
        {pendingAction && <p className="voice-confirmation-hint">Voice confirmation pending: {pendingAction === "activate" ? "confirm SOS" : "confirm cancel SOS"}.</p>}
      </div>
    </section>
  );
}
