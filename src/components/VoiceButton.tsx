"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Square } from "lucide-react";
import type Vapi from "@vapi-ai/web";

interface VoiceButtonProps {
  onTranscript: (text: string) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
  disabled?: boolean;
  /** When false, a final transcript only fills the composer instead of sending. */
  autoSend?: boolean;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function speechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Extract only a final user transcript from a Vapi message event. */
function finalUserTranscript(message: unknown): string | null {
  if (!isRecord(message)) return null;
  if (message.type !== "transcript") return null;
  if (message.role !== "user") return null;
  if (message.transcriptType !== "final") return null;
  return typeof message.transcript === "string" ? message.transcript.trim() : null;
}

export default function VoiceButton({
  onTranscript,
  onInterim,
  onError,
  disabled = false,
  autoSend = true,
}: VoiceButtonProps) {
  const publicKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY?.trim();
  const assistantId = process.env.NEXT_PUBLIC_VAPI_ASSISTANT_ID?.trim();
  const vapiConfigured = Boolean(publicKey && assistantId);

  const [supported, setSupported] = useState(vapiConfigured);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [errored, setErrored] = useState(false);

  const callbacksRef = useRef({ onTranscript, onInterim, onError, autoSend });
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const vapiRef = useRef<Vapi | null>(null);
  const mountedRef = useRef(true);
  const finalSentRef = useRef(false);
  const lastVapiFinalRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });

  useEffect(() => {
    callbacksRef.current = { onTranscript, onInterim, onError, autoSend };
  }, [onTranscript, onInterim, onError, autoSend]);

  useEffect(() => {
    mountedRef.current = true;
    setSupported(vapiConfigured || speechRecognitionConstructor() !== null);
    return () => {
      mountedRef.current = false;
      try {
        recognitionRef.current?.abort();
      } catch {
        // Cleanup must never break the chat.
      }
      recognitionRef.current = null;
      const vapi = vapiRef.current;
      vapiRef.current = null;
      if (vapi) {
        try {
          vapi.removeAllListeners();
          void vapi.stop().catch(() => undefined);
        } catch {
          // Cleanup must never break the chat.
        }
      }
    };
  }, [vapiConfigured]);

  const reportError = useCallback((message: string) => {
    if (!mountedRef.current) return;
    setErrored(true);
    setActive(false);
    setSpeaking(false);
    setStarting(false);
    callbacksRef.current.onError(message);
  }, []);

  const deliverFinal = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text || !mountedRef.current) return;
    if (callbacksRef.current.autoSend) callbacksRef.current.onTranscript(text);
    else callbacksRef.current.onInterim(text);
  }, []);

  const stop = useCallback(async () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // Already stopped.
      }
    }

    const vapi = vapiRef.current;
    vapiRef.current = null;
    if (vapi) {
      try {
        vapi.removeAllListeners();
        await vapi.stop();
      } catch {
        // The call may already have ended.
      }
    }
    if (mountedRef.current) {
      setActive(false);
      setSpeaking(false);
      setStarting(false);
    }
  }, []);

  const startVapi = useCallback(async () => {
    if (!publicKey || !assistantId) return;
    setStarting(true);
    try {
      const { default: VapiClient } = await import("@vapi-ai/web");
      if (!mountedRef.current) return;
      const vapi = new VapiClient(publicKey);
      vapiRef.current = vapi;

      vapi.on("call-start", () => {
        if (!mountedRef.current) return;
        setStarting(false);
        setActive(true);
      });
      vapi.on("speech-start", () => {
        if (mountedRef.current) setSpeaking(true);
      });
      vapi.on("speech-end", () => {
        if (mountedRef.current) setSpeaking(false);
      });
      vapi.on("message", (message: unknown) => {
        const text = finalUserTranscript(message);
        if (!text) return;
        const now = Date.now();
        const last = lastVapiFinalRef.current;
        if (last.text === text && now - last.at < 1500) return;
        lastVapiFinalRef.current = { text, at: now };
        deliverFinal(text);
      });
      vapi.on("error", () => {
        if (vapiRef.current === vapi) vapiRef.current = null;
        try {
          vapi.removeAllListeners();
        } catch {
          // Ignore cleanup failures.
        }
        reportError("Voice assistant could not start. Please type your message instead.");
      });
      vapi.on("call-end", () => {
        if (vapiRef.current === vapi) vapiRef.current = null;
        try {
          vapi.removeAllListeners();
        } catch {
          // Ignore cleanup failures.
        }
        if (mountedRef.current) {
          setActive(false);
          setSpeaking(false);
          setStarting(false);
        }
      });

      const call = await vapi.start(assistantId);
      if (!mountedRef.current) {
        try {
          vapi.removeAllListeners();
          await vapi.stop();
        } catch {
          // Component already unmounted.
        }
        return;
      }
      if (!call) {
        if (vapiRef.current === vapi) vapiRef.current = null;
        vapi.removeAllListeners();
        reportError("Voice assistant could not start. Please type your message instead.");
        return;
      }
      setStarting(false);
      setActive(true);
    } catch {
      const vapi = vapiRef.current;
      vapiRef.current = null;
      if (vapi) {
        try {
          vapi.removeAllListeners();
        } catch {
          // Ignore cleanup failures.
        }
      }
      reportError("Voice assistant could not start. Please type your message instead.");
    }
  }, [assistantId, deliverFinal, publicKey, reportError]);

  const startWebSpeech = useCallback(() => {
    const Recognition = speechRecognitionConstructor();
    if (!Recognition) {
      reportError("Voice input is not supported in this browser.");
      return;
    }

    try {
      const recognition = new Recognition();
      recognitionRef.current = recognition;
      finalSentRef.current = false;
      recognition.lang = "en-PK";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        let interim = "";
        let final = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? "";
          if (result.isFinal) final += transcript;
          else interim += transcript;
        }
        if (interim.trim()) callbacksRef.current.onInterim(interim.trim());
        if (final.trim() && !finalSentRef.current) {
          finalSentRef.current = true;
          deliverFinal(final);
        }
      };
      recognition.onerror = (event) => {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        const message =
          event.error === "not-allowed" || event.error === "service-not-allowed"
            ? "Microphone permission was denied. Please allow it or type your message."
            : event.error === "no-speech"
              ? "I did not hear anything. Please try again or type your message."
              : "Voice input stopped. Please try again or type your message.";
        reportError(message);
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        if (mountedRef.current) {
          setActive(false);
          setSpeaking(false);
          setStarting(false);
        }
      };

      setStarting(true);
      recognition.start();
      setStarting(false);
      setActive(true);
      setSpeaking(true);
    } catch {
      recognitionRef.current = null;
      reportError("Voice input could not start. Please type your message instead.");
    }
  }, [deliverFinal, reportError]);

  if (!supported) return null;

  const busy = starting;
  const label = active
    ? vapiConfigured
      ? "Stop voice assistant"
      : "Stop listening"
    : vapiConfigured
      ? "Start voice assistant"
      : "Speak your message";

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={busy || (disabled && !active)}
      onClick={() => {
        setErrored(false);
        if (active) void stop();
        else if (vapiConfigured) void startVapi();
        else startWebSpeech();
      }}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "animate-pulse border-primary bg-primary text-white hover:bg-primary-pressed"
          : "border-hairline bg-white text-primary hover:border-primary/50 hover:bg-primary-soft"
      } ${speaking && active ? "ring-4 ring-primary/20" : ""}`}
    >
      {active ? (
        <Square size={17} aria-hidden />
      ) : errored ? (
        <MicOff size={18} aria-hidden />
      ) : (
        <Mic size={18} aria-hidden />
      )}
    </button>
  );
}
