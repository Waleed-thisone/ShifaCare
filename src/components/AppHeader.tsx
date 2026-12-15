"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, HeartPulse, LogOut } from "lucide-react";
import type { UserDTO } from "@/lib/types";
import { logout } from "@/lib/api";
import { Button, Chip } from "./ui";

const ROLE_LABEL: Record<UserDTO["role"], string> = {
  RECEPTION: "Reception",
  PATIENT: "Patient",
  DOCTOR: "Doctor",
};

export default function AppHeader({
  user,
  clinicDateShort,
  clinicDateLabel,
}: {
  user: UserDTO;
  clinicDateShort: string;
  clinicDateLabel: string;
}) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function onLogout() {
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      // Session already gone — still go to login.
    }
    router.replace("/login");
  }

  return (
    <header className="sticky top-0 z-20 border-b border-hairline bg-white">
      <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-4 py-2.5 sm:px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
          <HeartPulse size={20} strokeWidth={1.75} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] leading-tight font-semibold text-ink">
            ShifaCare Family Clinic
          </p>
          <p className="hidden text-xs leading-tight text-slate sm:block">
            AI Clinic Booking Assistant
          </p>
        </div>
        <Chip bg="#ccfbf1" color="#115e59" title={clinicDateLabel} className="ml-1 shrink-0">
          <CalendarDays size={13} aria-hidden />
          Clinic date: {clinicDateShort}
        </Chip>
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-sm leading-tight font-medium text-ink">{user.name}</p>
            <p className="text-xs leading-tight text-slate">{ROLE_LABEL[user.role]}</p>
          </div>
          <Button variant="secondary" loading={loggingOut} onClick={onLogout} aria-label="Log out">
            {!loggingOut && <LogOut size={16} aria-hidden />}
            <span className="hidden sm:inline">Log out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
