"use client";
import React, { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { InvoiceEditor } from "@/components/InvoiceEditor";

export default function ReturnsPage() {
  const [retType, setRetType] = useState<"sale_return" | "purchase_return">("sale_return");
  return (
    <AppShell pageKey="returns" title="فواتير المرتجعات">
      <div className="space-y-3">
        <div className="no-print flex gap-2">
          <button
            onClick={() => setRetType("sale_return")}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${
              retType === "sale_return" ? "bg-rose-600 text-white" : "bg-white border border-slate-200 text-slate-700"
            }`}
          >
            مرتجع بيع (من عميل)
          </button>
          <button
            onClick={() => setRetType("purchase_return")}
            className={`px-4 py-2 rounded-xl text-xs font-bold ${
              retType === "purchase_return" ? "bg-amber-600 text-white" : "bg-white border border-slate-200 text-slate-700"
            }`}
          >
            مرتجع شراء (لمورد)
          </button>
        </div>
        <InvoiceEditor key={retType} mode={retType} />
      </div>
    </AppShell>
  );
}
