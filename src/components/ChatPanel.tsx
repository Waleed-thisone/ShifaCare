"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Bot, RotateCcw, Send } from "lucide-react";
import type { AlternativeDTO, CardDTO, ChatResult } from "@/lib/types";
import {
  ApiError,
  chatHistory,
  confirmPending,
  declinePending,
  pickAlternative,
  streamChat,
} from "@/lib/api";
import ConfirmCard from "./ConfirmCard";
import AlternativesRow from "./AlternativesRow";
import VoiceButton from "./VoiceButton";
import { Button, Spinner } from "./ui";

interface LocalMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  card?: CardDTO;
  alternatives?: AlternativeDTO[];
  mode?: "book" | "reschedule";
  appointmentId?: string;
  error?: boolean;
  retryText?: string;
}

export interface ChatPanelHandle {
  send: (text: string) => void;
}

const QUICK_CHIPS = [
  "My appointments",
  "Book an appointment",
  "Reschedule my appointment",
  "Cancel my appointment",
];

let seq = 0;
const nextId = () => `m${++seq}-${Date.now()}`;

const ChatPanel = forwardRef<
  ChatPanelHandle,
  { userName: string; onAppointmentsChanged: () => void }
>(function ChatPanel({ userName, onAppointmentsChanged }, ref) {
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [stageText, setStageText] = useState<string | null>(null);
  const [stillWorking, setStillWorking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"confirm" | "decline" | "pick" | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const speakNextReplyRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(scrollToBottom, [messages, sending, stageText, scrollToBottom]);

  useEffect(
    () => () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    },
    [],
  );

  const loadHistory = useCallback(async () => {
    try {
      const { messages: history } = await chatHistory();
      if (history.length === 0) {
        setMessages([
          {
            id: nextId(),
            role: "assistant",
            content: `Assalam-o-Alaikum, ${userName}. I can book, reschedule or cancel your appointment. Try: "Book me with the dentist on Wednesday at 4".`,
          },
        ]);
      } else {
        setMessages(
          history.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            card: m.card,
            alternatives: m.alternatives,
            mode: m.mode,
            appointmentId: m.appointmentId,
          })),
        );
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // api.ts redirects
      setMessages([
        {
          id: nextId(),
          role: "assistant",
          content: `Assalam-o-Alaikum, ${userName}. I can book, reschedule or cancel your appointment.`,
        },
      ]);
    }
  }, [userName]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const appendResult = useCallback(
    (result: ChatResult) => {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: "assistant",
          content: result.reply,
          card: result.card ?? undefined,
          alternatives: result.alternatives?.length ? result.alternatives : undefined,
          mode: result.mode,
          appointmentId: result.appointmentId,
        },
      ]);
      if (result.appointmentsChanged) onAppointmentsChanged();
      if (speakNextReplyRef.current) {
        speakNextReplyRef.current = false;
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(result.reply);
            utterance.lang = "en-PK";
            window.speechSynthesis.speak(utterance);
          } catch {
            // Spoken replies are optional; the text reply is already shown.
          }
        }
      }
    },
    [onAppointmentsChanged],
  );

  const appendError = useCallback((message: string, retryText?: string) => {
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "assistant", content: message, error: true, retryText },
    ]);
  }, []);

  const send = useCallback(
    async (raw: string, options?: { fromVoice?: boolean }) => {
      const text = raw.trim();
      if (!text || sendingRef.current) return;
      sendingRef.current = true;
      speakNextReplyRef.current = Boolean(options?.fromVoice);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setVoiceNotice(null);
      setSending(true);
      setStillWorking(false);
      setMessages((prev) => [...prev, { id: nextId(), role: "user", content: text }]);

      // Stage queue: show each stage for at least 500ms; drain cap ~1.2s after resolve.
      const queue: string[] = [];
      let lastShownAt = 0;
      let timer: ReturnType<typeof setInterval> | null = null;
      const pump = () => {
        if (queue.length === 0) return;
        const now = Date.now();
        if (now - lastShownAt < 500) return;
        lastShownAt = now;
        setStageText(queue.shift()!);
      };
      timer = setInterval(pump, 100);
      const stillTimer = setTimeout(() => setStillWorking(true), 6000);
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 25000);

      try {
        const result = await streamChat(text, (t) => queue.push(t), controller.signal);
        // Let queued stages drain, capped at ~1.2s total.
        const drainStart = Date.now();
        while (queue.length > 0 && Date.now() - drainStart < 1200) {
          pump();
          await new Promise((r) => setTimeout(r, 60));
        }
        appendResult(result);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          appendError("That took too long. Please retry.", text);
        } else if (e instanceof ApiError) {
          if (e.status !== 401) appendError(e.message, text);
        } else {
          appendError("Connection problem. Please retry.", text);
        }
      } finally {
        if (timer) clearInterval(timer);
        clearTimeout(stillTimer);
        clearTimeout(abortTimer);
        setStageText(null);
        setStillWorking(false);
        setSending(false);
        sendingRef.current = false;
        speakNextReplyRef.current = false;
      }
    },
    [appendResult, appendError],
  );

  useImperativeHandle(ref, () => ({ send: (t: string) => void send(t) }), [send]);

  function markCard(messageId: string, state: CardDTO["state"]) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.card ? { ...m, card: { ...m.card, state } } : m,
      ),
    );
  }

  async function handleCardAction(msg: LocalMessage, action: "confirm" | "decline") {
    if (!msg.card || busyId) return;
    setBusyId(msg.id);
    setBusyAction(action);
    try {
      const result =
        action === "confirm"
          ? await confirmPending(msg.card.pendingId)
          : await declinePending(msg.card.pendingId);
      if (action === "decline") markCard(msg.id, "declined");
      else if (result.outcome === "ok") markCard(msg.id, "confirmed");
      else if (result.outcome === "expired") markCard(msg.id, "expired");
      else markCard(msg.id, "failed");
      appendResult(result);
    } catch (e) {
      if (e instanceof ApiError && e.code === "PENDING_NOT_FOUND") {
        appendError("That request is no longer available.");
        onAppointmentsChanged();
        void loadHistory();
      } else if (e instanceof ApiError) {
        if (e.status !== 401) appendError(e.message);
      } else {
        appendError("Connection problem. Please retry.");
      }
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  }

  async function handlePick(msg: LocalMessage, alt: AlternativeDTO) {
    if (busyId) return;
    setBusyId(msg.id);
    setBusyAction("pick");
    try {
      const result = await pickAlternative({
        alt,
        mode: msg.mode ?? "book",
        appointmentId: msg.appointmentId,
      });
      appendResult(result);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status !== 401) appendError(e.message);
      } else {
        appendError("Connection problem. Please retry.");
      }
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  }

  const latestPendingIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].card?.state === "pending") return i;
    }
    return -1;
  })();

  const anyBusy = sending || busyId !== null;

  return (
    <section
      aria-label="Booking assistant"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-hairline bg-white shadow-[0_1px_2px_rgba(11,46,53,.05),0_4px_16px_rgba(11,46,53,.05)]"
    >
      <div
        ref={scrollRef}
        className="chat-scroll min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        {messages.map((msg, i) =>
          msg.role === "user" ? (
            <div key={msg.id} className="bubble-in flex justify-end">
              <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary-soft px-3.5 py-2.5 text-[15px] break-words whitespace-pre-wrap text-ink">
                {msg.content}
              </div>
            </div>
          ) : (
            <div key={msg.id} className="bubble-in flex gap-2.5">
              <div
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white"
                aria-hidden
              >
                <Bot size={17} strokeWidth={1.75} />
              </div>
              <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-2.5">
                <div
                  className={`rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-[15px] break-words whitespace-pre-wrap ${
                    msg.error
                      ? "border-[#f3c2c2] bg-[#fde0ec]/50 text-ink"
                      : "border-hairline bg-white text-ink"
                  }`}
                >
                  {msg.content}
                  {msg.error && msg.retryText && (
                    <div className="mt-2">
                      <Button
                        variant="secondary"
                        className="min-h-9 text-[13px]"
                        disabled={anyBusy}
                        onClick={() => void send(msg.retryText!)}
                      >
                        <RotateCcw size={14} aria-hidden /> Retry
                      </Button>
                    </div>
                  )}
                </div>
                {msg.card && (
                  <ConfirmCard
                    card={msg.card}
                    busy={busyId === msg.id}
                    busyAction={
                      busyId === msg.id && busyAction !== "pick" ? busyAction : null
                    }
                    interactive={i === latestPendingIdx}
                    onConfirm={() => void handleCardAction(msg, "confirm")}
                    onDecline={() => void handleCardAction(msg, "decline")}
                  />
                )}
                {msg.alternatives && msg.alternatives.length > 0 && (
                  <AlternativesRow
                    alternatives={msg.alternatives}
                    busy={anyBusy}
                    showDoctor={msg.alternatives.some(
                      (a) => a.doctorSlug !== msg.alternatives![0].doctorSlug,
                    )}
                    onPick={(alt) => void handlePick(msg, alt)}
                  />
                )}
              </div>
            </div>
          ),
        )}

        {sending && (
          <div className="bubble-in flex gap-2.5" role="status">
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white"
              aria-hidden
            >
              <Bot size={17} strokeWidth={1.75} />
            </div>
            <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-hairline bg-surface-soft px-3.5 py-2.5 text-sm text-slate">
              <span className="text-primary">
                <Spinner size={16} />
              </span>
              <span>
                {stageText ?? "Understanding your request…"}
                {stillWorking ? " Still working…" : ""}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-hairline-soft px-4 pt-2.5 pb-3">
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={anyBusy}
              onClick={() => void send(chip)}
              className="rounded-full border border-hairline bg-surface-soft px-3 py-1.5 text-[13px] font-medium text-charcoal transition-colors hover:border-primary/50 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>
        {voiceNotice && (
          <p role="status" className="mb-2 text-[13px] text-slate">
            {voiceNotice}
          </p>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Message the booking assistant
          </label>
          <textarea
            id="chat-input"
            value={input}
            maxLength={1000}
            rows={1}
            placeholder="Type in English or Roman Urdu…"
            onChange={(e) => {
              setInput(e.target.value);
              setVoiceNotice(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                const text = input;
                setInput("");
                void send(text);
              }
            }}
            className="max-h-28 min-h-11 flex-1 resize-none rounded-xl border border-hairline bg-white px-3.5 py-2.5 text-[15px] text-ink placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none"
          />
          <VoiceButton
            disabled={anyBusy}
            autoSend
            onInterim={(text) => {
              setVoiceNotice(null);
              setInput(text);
            }}
            onTranscript={(text) => {
              setVoiceNotice(null);
              setInput(text);
              if (anyBusy) return;
              setInput("");
              void send(text, { fromVoice: true });
            }}
            onError={setVoiceNotice}
          />
          <button
            type="button"
            aria-label="Send message"
            disabled={!input.trim() || sending}
            onClick={() => {
              const text = input;
              setInput("");
              void send(text);
            }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            {sending ? <Spinner size={18} /> : <Send size={18} aria-hidden />}
          </button>
        </div>
      </div>
    </section>
  );
});

export default ChatPanel;
