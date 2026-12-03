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
    expect(screen.getByRole("status")).toHaveTextContent("say confirm SOS");
    expect(screen.getByRole("status")).toHaveTextContent("Spoken guidance is unavailable");

    act(() => recognitions[0]!.onend?.());
    await user.click(screen.getByRole("button", { name: "Start voice command" }));
    act(() => emitTranscript(recognitions[1]!, "confirm SOS"));
    expect(onActivate).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("No one was contacted");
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

    expect(screen.getByText(/Voice recognition unavailable; use touch controls/)).toBeInTheDocument();
    expect(screen.getByText(/SOS and Help Someone remain available by touch/)).toBeInTheDocument();
  });
});
