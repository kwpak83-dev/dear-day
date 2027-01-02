"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { initializePurchaseDiagnostics } from "../lib/smartstore/purchase-diagnostics";

export default function PhoneDiagnostics() {
  const pathname = usePathname();
  useEffect(() => {
    initializePurchaseDiagnostics();
    window.addEventListener("pageshow", initializePurchaseDiagnostics);
    window.addEventListener("focus", initializePurchaseDiagnostics);
    return () => {
      window.removeEventListener("pageshow", initializePurchaseDiagnostics);
      window.removeEventListener("focus", initializePurchaseDiagnostics);
    };
  }, [pathname]);
  return null;
}
