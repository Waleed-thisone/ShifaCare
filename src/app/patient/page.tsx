"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { AppointmentDTO, UserDTO } from "@/lib/types";
import { ApiError, me, myAppointments, roleHome } from "@/lib/api";
import AppHeader from "@/components/AppHeader";
import AppointmentsPanel from "@/components/AppointmentsPanel";
import ChatPanel, { type ChatPanelHandle } from "@/components/ChatPanel";

export default function PatientPage() {
  const router = useRouter();
  const [session, setSession] = useState<{
    user: UserDTO;
    clinicDateShort: string;
    clinicDateLabel: string;
  } | null>(null);
  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [loadingAppts, setLoadingAppts] = useState(true);
  const [tab, setTab] = useState<"assistant" | "appointments">("assistant");
  const chatRef = useRef<ChatPanelHandle>(null);

  const refreshAppointments = useCallback(async () => {
    setLoadingAppts(true);
    try {
      const res = await myAppointments();
      setAppointments(res.appointments);
    } catch {
      // 401 is handled by api.ts redirect; keep the last known list otherwise.
    } finally {
      setLoadingAppts(false);
    }
  }, []);

  useEffect(() => {
    me()
      .then((res) => {
        if (res.user.role !== "PATIENT") {
          router.replace(roleHome(res.user.role));
          return;
        }
        setSession(res);
        void refreshAppointments();
      })
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) router.replace("/login");
      });
  }, [router, refreshAppointments]);

  if (!session) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-surface">
        <Loader2 className="animate-spin text-primary" size={28} aria-label="Loading" />
      </main>
    );
  }

  const sendToChat = (text: string) => {
    setTab("assistant");
    chatRef.current?.send(text);
  };

  const panel = (
    <AppointmentsPanel
      appointments={appointments}
      loading={loadingAppts}
      onRefresh={() => void refreshAppointments()}
      onReschedule={(appt) =>
        sendToChat(
          `I want to reschedule my appointment with ${appt.doctorName} on ${appt.dateLabel}`,
        )
      }
      onCancel={(appt) =>
        sendToChat(
          `I want to cancel my appointment with ${appt.doctorName} on ${appt.dateLabel} at ${appt.timeLabel}`,
        )
      }
    />
  );

  return (
    <div className="flex h-dvh flex-col bg-surface">
      <AppHeader
        user={session.user}
        clinicDateShort={session.clinicDateShort}
        clinicDateLabel={session.clinicDateLabel}
      />

      {/* Mobile tabs */}
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-3 md:hidden">
        <div className="flex rounded-xl border border-hairline bg-white p-1" role="tablist">
          {(
            [
              ["assistant", "Assistant"],
              ["appointments", "My appointments"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`min-h-10 flex-1 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                tab === key ? "bg-primary text-white" : "text-slate hover:bg-surface"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <main className="mx-auto flex min-h-0 w-full max-w-[1200px] flex-1 gap-5 px-4 py-4 sm:px-5">
        <div className={`min-h-0 min-w-0 flex-1 flex-col ${tab === "assistant" ? "flex" : "hidden"} md:flex`}>
          <ChatPanel
            ref={chatRef}
            userName={session.user.name.split(" ")[0]}
            onAppointmentsChanged={() => void refreshAppointments()}
          />
        </div>
        <aside
          className={`min-h-0 w-full flex-col md:flex md:w-[360px] md:shrink-0 ${
            tab === "appointments" ? "flex" : "hidden"
          }`}
        >
          {panel}
        </aside>
      </main>
    </div>
  );
}
