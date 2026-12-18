"use client";
import { AppShell } from "@/components/AppShell";
import { InvoiceEditor } from "@/components/InvoiceEditor";

export default function PosPage() {
  return (
    <AppShell pageKey="pos" title="شاشة البيع (الكاشير)">
      <InvoiceEditor mode="sale" />
    </AppShell>
  );
}
