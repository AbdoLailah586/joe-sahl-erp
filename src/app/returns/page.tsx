"use client";
import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { InvoiceEditor } from "@/components/InvoiceEditor";

function ReturnsContent() {
  const searchParams = useSearchParams();
  const initialMode =
    searchParams.get("mode") === "purchase_return" ? "purchase_return" : "sale_return";
  const [retType, setRetType] = useState<"sale_return" | "purchase_return">(initialMode);

  useEffect(() => {
    const param = searchParams.get("mode");
    if (param === "purchase_return" || param === "sale_return") {
      setRetType(param);
    }
  }, [searchParams]);

  return (
    <AppShell pageKey="returns" title="فواتير المرتجعات">
      <div className="space-y-2">
        <div className="no-print flex gap-2">
          <button
            onClick={() => setRetType("sale_return")}
            className={`px-4 py-1.5 rounded-[2px] border text-xs font-extrabold transition ${
              retType === "sale_return"
                ? "bg-[#00A86D] border-[#008354] text-white"
                : "sahl-tile text-slate-700"
            }`}
          >
            مرتجع بيع (من عميل)
          </button>
          <button
            onClick={() => setRetType("purchase_return")}
            className={`px-4 py-1.5 rounded-[2px] border text-xs font-extrabold transition ${
              retType === "purchase_return"
                ? "bg-[#983352] border-[#78233E] text-white"
                : "sahl-tile text-slate-700"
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

export default function ReturnsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-xs font-bold">جاري التحميل...</div>}>
      <ReturnsContent />
    </Suspense>
  );
}
