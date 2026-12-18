"use client";

import React from "react";
import { RefreshCw, Power } from "lucide-react";

/**
 * Reusable Sahl desktop screen header strip matching screenshots 1-5:
 * Green Arabic screen title on the right; action buttons + Refresh + Close on the left.
 */
export function SahlPageHeader({
  title,
  onRefresh,
  refreshing = false,
  leftActions,
  showClose = true,
}: {
  title: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  leftActions?: React.ReactNode;
  showClose?: boolean;
}) {
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#D5D9E0]">
      <h2 className="sahl-title">{title}</h2>

      <div className="flex flex-wrap items-center gap-1.5">
        {leftActions}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-700 ${refreshing ? "animate-spin" : ""}`} />
            <span>تحديث</span>
          </button>
        )}
        {showClose && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("sahl-close-current-tab"))}
            className="sahl-tile px-3 py-1.5 text-xs flex items-center gap-1.5"
          >
            <Power className="w-3.5 h-3.5 text-slate-800" />
            <span>إغلاق</span>
          </button>
        )}
      </div>
    </div>
  );
}
