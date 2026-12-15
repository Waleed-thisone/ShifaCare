"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { HeartPulse, Loader2 } from "lucide-react";
import { me, roleHome } from "@/lib/api";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    me()
      .then((res) => {
        if (!cancelled) router.replace(roleHome(res.user.role));
      })
      .catch(() => {
        if (!cancelled) router.replace("/login");
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-surface px-4">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-white">
        <HeartPulse size={30} strokeWidth={1.75} />
      </div>
      <p className="text-xl font-semibold text-ink">ShifaCare Family Clinic</p>
      <Loader2 className="animate-spin text-primary" size={24} aria-label="Loading" />
    </main>
  );
}
