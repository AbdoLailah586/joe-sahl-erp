"use client";
import { AppShell } from "@/components/AppShell";
import { InvoiceEditor } from "@/components/InvoiceEditor";

export default function PurchasesPage() {
  return (
    <AppShell pageKey="purchases" title="فواتير المشتريات">
      <InvoiceEditor mode="purchase" />
    </AppShell>
  );
}
