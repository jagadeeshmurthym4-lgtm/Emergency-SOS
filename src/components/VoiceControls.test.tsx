import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceControls } from "./VoiceControls";
import type { SpeechRecognitionEventLike, SpeechRecognitionLike } from "../services/voice";

class FakeSpeechRecognition implements SpeechRecognitionLike {
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  onend: SpeechRecognitionLike["onend"] = null;
  start = vi.fn();
  stop = vi.fn();
}

const recognitions: FakeSpeechRecognition[] = [];

function emitTranscript(recognition: FakeSpeechRecognition, transcript: string) {
  const result = Object.assign([{ transcript }], { length: 1, isFinal: true });
  recognition.onresult?.({ results: [result] } as SpeechRecognitionEventLike);
}

describe("voice-first emergency controls", () => {
  let originalSpeechRecognition: PropertyDescriptor | undefined;
  let originalWebkitSpeechRecognition: PropertyDescriptor | undefined;

  beforeEach(() => {
    recognitions.length = 0;
    originalSpeechRecognition = Object.getOwnPropertyDescriptor(window, "SpeechRecognition");
    originalWebkitSpeechRecognition = Object.getOwnPropertyDescriptor(window, "webkitSpeechRecognition");
  });

  afterEach(() => {
    if (originalSpeechRecognition) {
      Object.defineProperty(window, "SpeechRecognition", originalSpeechRecognition);
    } else {
      Reflect.deleteProperty(window, "SpeechRecognition");
    }
    if (originalWebkitSpeechRecognition) {
      Object.defineProperty(window, "webkitSpeechRecognition", originalWebkitSpeechRecognition);
    } else {
      Reflect.deleteProperty(window, "webkitSpeechRecognition");
    }
  });

  it("requires a spoken confirmation before activating SOS", async () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class extends FakeSpeechRecognition {
        constructor() {
          super();
          recognitions.push(this);
        }
      },
    });
    const onActivate = vi.fn();
    const user = userEvent.setup();
    render(
      <VoiceControls
        activeAlertId={null}
        cooldownRemaining={0}
        location={null}
        locationStatus="requesting"
        onActivate={onActivate}
        onCancel={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => emitTranscript(recognitions[0]!, "activate SOS"));
    expect(onActivate).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Say confirm SOS to activate.");

    act(() => recognitions[0]!.onend?.());
    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => emitTranscript(recognitions[1]!, "confirm SOS"));
    expect(onActivate).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("SOS record activated.");
  });

  it("keeps touch controls available when speech recognition is unsupported", () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: undefined });
    render(
      <VoiceControls
        activeAlertId={null}
        cooldownRemaining={0}
        location={null}
        locationStatus="unsupported"
        onActivate={vi.fn()}
        onCancel={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );

    expect(screen.getByText(/Voice recognition unavailable\. Use touch controls\./)).toBeInTheDocument();
    expect(screen.getByText(/Use the microphone for voice commands or the touch controls/)).toBeInTheDocument();
  });

  it("requires voice confirmation before cancelling the active local SOS record", async () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class extends FakeSpeechRecognition {
        constructor() {
          super();
          recognitions.push(this);
        }
      },
    });
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(
      <VoiceControls
        activeAlertId="alert-1"
        cooldownRemaining={0}
        location={null}
        locationStatus="requesting"
        onActivate={vi.fn()}
        onCancel={onCancel}
        onNavigate={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => emitTranscript(recognitions[0]!, "cancel SOS"));
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Say confirm cancel SOS to cancel.");

    act(() => recognitions[0]!.onend?.());
    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => emitTranscript(recognitions[1]!, "confirm cancel SOS"));

    expect(onCancel).toHaveBeenCalledWith("alert-1");
    expect(screen.getByRole("status")).toHaveTextContent("SOS record cancelled.");
  });

  it("reports microphone permission errors and lets voice input be retried", async () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class extends FakeSpeechRecognition {
        constructor() {
          super();
          recognitions.push(this);
        }
      },
    });
    const user = userEvent.setup();
    render(
      <VoiceControls
        activeAlertId={null}
        cooldownRemaining={0}
        location={null}
        locationStatus="unsupported"
        onActivate={vi.fn()}
        onCancel={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => {
      recognitions[0]!.onerror?.({ error: "not-allowed" });
      recognitions[0]!.onend?.();
    });

    expect(screen.getByRole("status")).toHaveTextContent("Microphone permission denied. Use touch controls.");
    expect(screen.getByRole("button", { name: "Start voice command" })).toBeEnabled();
  });
});
