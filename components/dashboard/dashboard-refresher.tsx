"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function DashboardRefresher() {
  const router = useRouter();
  const hasRefreshedOnMount = useRef(false);
  const [isPending, startTransition] = useTransition();
  const [isSpinning, setIsSpinning] = useState(false);

  // Trigger a single router.refresh() when the dashboard mounts (e.g. client-side navigation back to "/")
  // to bypass Next.js 14's 30s Client-Side Router Cache without polling or loops.
  useEffect(() => {
    if (hasRefreshedOnMount.current) return;
    hasRefreshedOnMount.current = true;
    startTransition(() => {
      router.refresh();
    });
  }, [router]);

  const handleManualRefresh = () => {
    setIsSpinning(true);
    startTransition(() => {
      router.refresh();
    });
    setTimeout(() => setIsSpinning(false), 600);
  };

  const loading = isPending || isSpinning;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleManualRefresh}
      disabled={loading}
      className="text-xs gap-1.5 border-[#E2ECEB] bg-white hover:bg-[#F3F8F7] text-[#11232B]"
      title="Refresh dashboard metrics"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#078783]" : ""}`} />
      <span>{loading ? "Refreshing..." : "Refresh"}</span>
    </Button>
  );
}
