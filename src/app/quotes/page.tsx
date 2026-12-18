"use client";
import { AppShell } from "@/components/AppShell";
import { InvoiceEditor } from "@/components/InvoiceEditor";

export default function QuotesPage() {
  return (
    <AppShell pageKey="quotes" title="عروض الأسعار وحجز البضاعة">
      <InvoiceEditor mode="quote" />
    </AppShell>
  );
}
