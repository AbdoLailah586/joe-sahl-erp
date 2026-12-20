"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useErp } from "@/context/ErpContext";
import {
  DEFAULT_PRINTER_PROFILES,
  DOC_TEMPLATE_LABELS,
  SAHL_TEMPLATES,
  type SahlDesktopConfig,
  type SahlDocTemplateKind,
} from "@/lib/sahl-config";
import {
  buildBarcodeLabelsHtml,
  buildDocumentHtml,
  openPrintWindow,
  type PrintPreviewEventDetail,
} from "@/lib/sahl-print";
import {
  X,
  Printer,
  Barcode,
  Download,
  Upload,
  Gauge,
  RefreshCw,
  Check,
  Sliders,
  Info,
  Headphones,
  KeyRound,
  Handshake,
  FileSpreadsheet,
  ScanBarcode,
  AlertCircle,
  Tag,
  Wifi,
  Wrench,
  BookOpen,
} from "lucide-react";

export type SahlModalId =
  | null
  | "print_options"
  | "template_designer"
  | "barcode_setup"
  | "backup"
  | "restore"
  | "import_items"
  | "import_accounts"
  | "import_opening"
  | "speed_test"
  | "update_check"
  | "other_tools"
  | "tour"
  | "about"
  | "support"
  | "subscription"
  | "distributors"
  | "einvoice";

export function SahlMenuModals({
  activeModal,
  onClose,
  onOpenOfflineModal,
  onSwitchModal,
}: {
  activeModal: SahlModalId;
  onClose: () => void;
  onOpenOfflineModal: () => void;
  onSwitchModal: (id: SahlModalId) => void;
}) {
  const {
    appSettings,
    sahlConfig,
    updateSahlConfig,
    bootstrap,
    effectiveUser,
    isOffline,
    swReady,
    featureFlags,
    canAction,
    canPage,
    refreshSessionAndData,
    warmOfflineAssets,
    fmtNum,
    fmtDateTime,
    beep,
  } = useErp();

  const [previewEvent, setPreviewEvent] = useState<PrintPreviewEventDetail | null>(null);
  const [draftCfg, setDraftCfg] = useState<SahlDesktopConfig>(sahlConfig);
  const [receiptFooterDraft, setReceiptFooterDraft] = useState(appSettings?.receiptFooter || "");
  const [saveMsg, setSaveMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Template designer state
  const [designerKind, setDesignerKind] = useState<SahlDocTemplateKind>("sale");

  // Backup snapshots state
  const [snapshots, setSnapshots] = useState<Array<Record<string, unknown>>>([]);

  // Restore state
  const [restoreFileObj, setRestoreFileObj] = useState<Record<string, unknown> | null>(null);
  const [restoreFileName, setRestoreFileName] = useState("");
  const [restorePreview, setRestorePreview] = useState<{ tables: { table: string; rows: number }[]; totalRows: number } | null>(null);

  // Import state
  const [importRows, setImportRows] = useState<Record<string, unknown>[]>([]);
  const [importStatus, setImportStatus] = useState("");

  // Speed test state
  const [pings, setPings] = useState<number[]>([]);

  useEffect(() => {
    setDraftCfg(sahlConfig);
    setReceiptFooterDraft(appSettings?.receiptFooter || "");
    setSaveMsg("");
  }, [activeModal, sahlConfig, appSettings?.receiptFooter]);

  // Global Print Preview Listener (triggered by triggerSahlPrint / triggerSahlBarcodePrint)
  useEffect(() => {
    function onPreview(ev: Event) {
      const detail = (ev as CustomEvent<PrintPreviewEventDetail>).detail;
      if (detail?.html) setPreviewEvent(detail);
    }
    window.addEventListener("sahl-open-print-preview", onPreview);
    return () => window.removeEventListener("sahl-open-print-preview", onPreview);
  }, []);

  // Load backup snapshots when backup modal opens
  useEffect(() => {
    if (activeModal === "backup" && !isOffline) {
      fetch("/api/backup", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.snapshots) setSnapshots(d.snapshots);
        })
        .catch(() => {});
    }
  }, [activeModal, isOffline]);

  const bizMeta = useMemo(
    () => ({
      businessName: appSettings?.businessName || "JOE-STORE",
      businessPhone: appSettings?.businessPhone || "",
      businessAddress: appSettings?.businessAddress || "",
      taxNumber: appSettings?.taxNumber || "",
      receiptFooter: receiptFooterDraft || appSettings?.receiptFooter || "",
      currencySymbol: appSettings?.currencySymbol || "ج.م",
      taxEnabled: Boolean(appSettings?.taxEnabled),
      defaultTaxRate: appSettings?.defaultTaxRate || 14,
    }),
    [appSettings, receiptFooterDraft]
  );

  // Live previews
  const designerPreviewHtml = useMemo(() => {
    if (activeModal !== "template_designer") return "";
    return buildDocumentHtml(
      {
        kind: designerKind,
        titleAr: DOC_TEMPLATE_LABELS[designerKind],
        titleEn: designerKind.toUpperCase(),
        docNumber: 1042,
        dateStr: new Date().toLocaleString("en-GB"),
        accountName: "عميل تجريبي - JOE STORE",
        accountPhone: "01000000000",
        previousBalance: 1250,
        currentBalance: 1750,
        paymentMode: "نقدي",
        treasuryName: "نقدي",
        warehouseName: "المخزن الرئيسي",
        cashierName: effectiveUser?.displayName || "مدير النظام",
        lines: [
          { code: "101", barcode: "6221001", name: "كابل ايفون سريع أصلي", unitName: "قطعة", quantity: 2, unitPrice: 150, discount: 0, total: 300 },
          { code: "205", barcode: "6221002", name: "باور بانك 10000mAh", unitName: "قطعة", quantity: 1, unitPrice: 200, discount: 0, total: 200 },
        ],
        subtotal: 500,
        discountAmount: 0,
        total: 500,
        paidAmount: 500,
        remainingAmount: 0,
      },
      bizMeta,
      draftCfg
    );
  }, [activeModal, designerKind, bizMeta, draftCfg, effectiveUser?.displayName]);

  const barcodePreviewHtml = useMemo(() => {
    if (activeModal !== "barcode_setup") return "";
    return buildBarcodeLabelsHtml(
      [
        {
          nameAr: bootstrap?.items?.[0]?.nameAr || "صنف تجريبي للباركود",
          barcode: bootstrap?.items?.[0]?.barcode || "622100001234",
          itemNumber: bootstrap?.items?.[0]?.itemNumber || 1,
          defaultSellPrice: bootstrap?.items?.[0]?.defaultSellPrice || 150,
          tierPrices: bootstrap?.items?.[0]?.tierPrices,
          copies: draftCfg.barcodeConfig.twoStickersHor ? 2 : 1,
        },
      ],
      draftCfg.barcodeConfig,
      bizMeta
    );
  }, [activeModal, draftCfg.barcodeConfig, bizMeta, bootstrap?.items]);

  async function saveConfigWithFeedback(patch: Partial<SahlDesktopConfig>, alsoFooter = false) {
    setBusy(true);
    setSaveMsg("");
    try {
      const r = await updateSahlConfig(patch, true);
      if (alsoFooter && canAction("settings.manage") && appSettings) {
        await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appSettings: { ...appSettings, receiptFooter: receiptFooterDraft } }),
        }).catch(() => {});
        await refreshSessionAndData(true);
      }
      beep(r.ok ? "save" : "error");
      setSaveMsg(r.ok ? "تم الحفظ بنجاح وتطبيقه على كل شاشات الطباعة." : r.error || "تم الحفظ محلياً فقط.");
    } finally {
      setBusy(false);
    }
  }

  async function runSpeedTest() {
    setBusy(true);
    setPings([]);
    const results: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      try {
        await fetch(`/api/bootstrap?epoch=999999999&_=${Date.now()}`, { cache: "no-store" });
        results.push(Math.round(performance.now() - t0));
      } catch {
        results.push(-1);
      }
      setPings([...results]);
    }
    setBusy(false);
  }

  async function handleRestoreFile(file: File | undefined) {
    if (!file) return;
    setRestoreFileName(file.name);
    setSaveMsg("");
    setRestorePreview(null);
    try {
      const text = await file.text();
      const json = JSON.parse(text) as Record<string, unknown>;
      setRestoreFileObj(json);
      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...json, mode: "preview", fileName: file.name }),
      });
      const d = await res.json();
      if (!res.ok) {
        setSaveMsg(d.error || "الملف غير صالح");
        return;
      }
      setRestorePreview({ tables: d.tables || [], totalRows: d.totalRows || 0 });
    } catch {
      setSaveMsg("تعذر قراءة ملف JSON — تأكد أنه ملف نسخة احتياطية صادر من سهل السحابي.");
    }
  }

  async function executeRestore() {
    if (!restoreFileObj) return;
    if (!confirm("هل أنت متأكد من استرجاع هذه النسخة الاحتياطية؟ سيتم إضافة السجلات الغائبة دون حذف الموجود.")) return;
    setBusy(true);
    setSaveMsg("");
    try {
      const res = await fetch("/api/backup/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...restoreFileObj, mode: "restore", fileName: restoreFileName }),
      });
      const d = await res.json();
      if (!res.ok) {
        setSaveMsg(d.error || "فشل الاسترجاع");
        return;
      }
      beep("save");
      setSaveMsg(`تم استرجاع ${d.restoredRows} سجل من ${d.tablesCount} جدول بنجاح.`);
      await refreshSessionAndData(true);
    } finally {
      setBusy(false);
    }
  }

  async function handleExcelUpload(file: File | undefined, kind: "items" | "accounts" | "opening_stock") {
    if (!file) return;
    setImportStatus("جاري قراءة الملف...");
    setImportRows([]);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const rawRows = await readSheet(file);
      if (rawRows.length < 2) {
        setImportStatus("الملف فارغ أو يحتوي على صف العناوين فقط.");
        return;
      }
      const headers = rawRows[0].map((c) => String(c ?? "").trim().toLowerCase());
      const parsed: Record<string, unknown>[] = [];
      for (let r = 1; r < rawRows.length; r++) {
        const row = rawRows[r];
        if (!row || row.every((c) => c === null || c === undefined || String(c).trim() === "")) continue;
        const obj: Record<string, unknown> = {};
        if (kind === "items") {
          const get = (...keys: string[]) => {
            const idx = headers.findIndex((h) => keys.some((k) => h.includes(k)));
            return idx >= 0 ? row[idx] : undefined;
          };
          obj.nameAr = get("اسم", "name") ?? row[0] ?? "";
          obj.barcode = get("باركود", "barcode") ?? row[1] ?? "";
          obj.code = get("كود", "code") ?? "";
          obj.category = get("تصنيف", "category") ?? "";
          obj.sellPrice = Number(get("بيع", "sell", "price") ?? row[2] ?? 0) || 0;
          obj.cost = Number(get("شراء", "تكلف", "cost") ?? row[3] ?? 0) || 0;
          obj.quantity = Number(get("كمي", "رصيد", "qty") ?? row[4] ?? 0) || 0;
        } else if (kind === "opening_stock") {
          const get = (...keys: string[]) => {
            const idx = headers.findIndex((h) => keys.some((k) => h.includes(k)));
            return idx >= 0 ? row[idx] : undefined;
          };
          obj.barcode = get("باركود", "barcode") ?? row[0] ?? "";
          obj.quantity = Number(get("كمي", "رصيد", "qty") ?? row[1] ?? 0) || 0;
          obj.cost = get("تكلف", "شراء", "cost") != null ? Number(get("تكلف", "شراء", "cost")) : undefined;
        } else {
          const get = (...keys: string[]) => {
            const idx = headers.findIndex((h) => keys.some((k) => h.includes(k)));
            return idx >= 0 ? row[idx] : undefined;
          };
          obj.name = get("اسم", "name") ?? row[0] ?? "";
          obj.accountType = get("نوع", "طبيع", "type") ?? row[1] ?? "customer";
          obj.phone = get("هاتف", "موبايل", "phone") ?? row[2] ?? "";
          obj.classification = get("تصنيف", "class") ?? "";
          obj.openingBalance = Number(get("رصيد", "bal") ?? row[3] ?? 0) || 0;
          obj.address = get("عنوان", "addr") ?? "";
        }
        parsed.push(obj);
      }
      setImportRows(parsed);
      setImportStatus(`تم قراءة ${parsed.length} صف — راجع المعاينة ثم اضغط تنفيذ الاستيراد.`);
    } catch {
      setImportStatus("تعذر قراءة ملف Excel (.xlsx). يرجى تحميل النموذج القياسي أولاً.");
    }
  }

  async function downloadImportTemplate(kind: "items" | "accounts" | "opening_stock") {
    const writeXlsxFile = (await import("write-excel-file/browser")).default;
    const sheet =
      kind === "items"
        ? [
            [{ value: "اسم الصنف" }, { value: "الباركود" }, { value: "سعر البيع" }, { value: "سعر الشراء" }, { value: "الكمية" }, { value: "التصنيف" }],
            [{ value: "كابل ايفون أصلي" }, { value: "6221000101" }, { value: "150" }, { value: "90" }, { value: "10" }, { value: "كابلات" }],
          ]
        : kind === "opening_stock"
          ? [
              [{ value: "الباركود" }, { value: "الكمية" }, { value: "متوسط التكلفة" }],
              [{ value: "6221000101" }, { value: "25" }, { value: "90" }],
            ]
          : [
              [{ value: "اسم الحساب" }, { value: "طبيعة الحساب" }, { value: "الهاتف" }, { value: "الرصيد الافتتاحي" }, { value: "التصنيف" }],
              [{ value: "عميل تجريبي" }, { value: "عميل" }, { value: "01000000000" }, { value: "0" }, { value: "تجزئة" }],
            ];
    await writeXlsxFile(sheet, { rightToLeft: true }, { worker: false }).toFile(`sahl-template-${kind}.xlsx`);
  }

  async function executeImport(kind: "items" | "accounts" | "opening_stock") {
    if (importRows.length === 0) return;
    setBusy(true);
    setImportStatus("");
    try {
      const res = await fetch("/api/items/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          warehouseId: bootstrap?.warehouses?.[0]?.id || "wh-main",
          rows: importRows,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setImportStatus(d.error || "فشل الاستيراد");
        return;
      }
      beep("save");
      setImportStatus(`تم الاستيراد بنجاح: مضاف (${d.imported}) | محدث (${d.updated}) | متخطى (${d.skipped}).`);
      setImportRows([]);
      await refreshSessionAndData(true);
    } finally {
      setBusy(false);
    }
  }

  const enabledFlagsCount = Object.values(featureFlags).filter(Boolean).length;
  const totalFlagsCount = Object.keys(featureFlags).length || 38;
  const avgPing = pings.filter((p) => p >= 0).length
    ? Math.round(pings.filter((p) => p >= 0).reduce((a, b) => a + b, 0) / pings.filter((p) => p >= 0).length)
    : null;

  return (
    <>
      {/* GLOBAL PRINT PREVIEW MODAL */}
      {previewEvent && (
        <div className="no-print fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-3">
          <div className="bg-white rounded-[3px] border-2 border-[#1AB353] shadow-2xl w-full max-w-4xl h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 bg-[#F4F5F7] border-b border-[#CBD2DC] text-xs">
              <div className="font-extrabold text-slate-900 flex items-center gap-2">
                <Printer className="w-4 h-4 text-[#1AB353]" />
                <span>معاينة قبل الطباعة — {previewEvent.title}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openPrintWindow(previewEvent.html)}
                  className="sahl-btn-green px-4 py-1 flex items-center gap-1.5 text-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الآن ({sahlConfig.printOptions.copies} نسخة)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewEvent(null)}
                  className="sahl-tile px-3 py-1 text-xs"
                >
                  إغلاق
                </button>
              </div>
            </div>
            <div className="flex-1 bg-[#E5E7EB] p-3 overflow-auto">
              <iframe
                title="print-preview"
                sandbox="allow-same-origin"
                srcDoc={previewEvent.html}
                className="w-full h-full bg-white shadow border border-slate-300"
              />
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE MENU MODAL */}
      {activeModal && (
        <div className="no-print fixed inset-0 z-[60] bg-black/55 flex items-center justify-center p-3">
          <div className="bg-white rounded-[3px] border border-[#9BA3B0] shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col text-xs overflow-hidden">
            {/* Print Options */}
            {activeModal === "print_options" && (
              <>
                <ModalHead title="خيارات الطباعة" icon={<Printer className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 overflow-y-auto space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="sahl-panel p-3 bg-[#F9FAFB] space-y-2">
                      <div className="font-black text-[#00A2E8] border-b pb-1">سلوك الطباعة والطابعة الإفتراضية</div>
                      <label className="block">
                        <span className="font-bold block mb-1">الطابعة الإفتراضية</span>
                        <select
                          value={draftCfg.defaultPrinter}
                          onChange={(e) => setDraftCfg({ ...draftCfg, defaultPrinter: e.target.value as SahlDesktopConfig["defaultPrinter"] })}
                          className="sahl-input w-full px-2.5 py-1.5 font-bold"
                        >
                          {DEFAULT_PRINTER_PROFILES.map((p) => (
                            <option key={p.id} value={p.id}>{p.labelAr}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="font-bold block mb-1">عدد النسخ الافتراضي عند الطباعة</span>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={draftCfg.printOptions.copies}
                          onChange={(e) => setDraftCfg({ ...draftCfg, printOptions: { ...draftCfg.printOptions, copies: Math.max(1, Math.min(10, Number(e.target.value) || 1)) } })}
                          className="sahl-input w-28 px-2.5 py-1.5 font-black text-center"
                        />
                      </label>
                      {[
                        { k: "previewBeforePrint", l: "إظهار نافذة المعاينة قبل الطباعة" },
                        { k: "autoPrintOnSave", l: "طباعة الفاتورة تلقائياً بعد الحفظ" },
                        { k: "askBeforePrint", l: "السؤال قبل الطباعة عند الحفظ" },
                      ].map((row) => (
                        <label key={row.k} className="flex items-center gap-2 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(draftCfg.printOptions[row.k as keyof SahlDesktopConfig["printOptions"]])}
                            onChange={(e) => setDraftCfg({ ...draftCfg, printOptions: { ...draftCfg.printOptions, [row.k]: e.target.checked } })}
                          />
                          <span>{row.l}</span>
                        </label>
                      ))}
                    </div>

                    <div className="sahl-panel p-3 bg-[#F9FAFB] space-y-1.5">
                      <div className="font-black text-[#00A2E8] border-b pb-1">العناصر الظاهرة في الفاتورة والمستندات</div>
                      {[
                        { k: "showLogo", l: "إظهار اللوجو في أعلى المستند" },
                        { k: "showBusinessInfo", l: "إظهار بيانات الشركة (العنوان / الهاتف / الرقم الضريبي)" },
                        { k: "showPrevBalance", l: "إظهار الرصيد السابق والحالي للعميل" },
                        { k: "showBarcodeQr", l: "إظهار الباركود / QR أسفل الفاتورة" },
                        { k: "showCashierName", l: "إظهار اسم المستخدم / الكاشير" },
                        { k: "showTimestamp", l: "إظهار التاريخ والوقت التفصيلي" },
                        { k: "showItemCode", l: "إظهار عمود كود الصنف" },
                        { k: "showUnitColumn", l: "إظهار عمود الوحدة (في A4/A5)" },
                        { k: "priceIncludesTax", l: "إظهار ملاحظة السعر شامل الضريبة" },
                        { k: "showSignatures", l: "إظهار خانات التوقيعات (في A4/A5)" },
                      ].map((row) => (
                        <label key={row.k} className="flex items-center gap-2 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(draftCfg.printOptions[row.k as keyof SahlDesktopConfig["printOptions"]])}
                            onChange={(e) => setDraftCfg({ ...draftCfg, printOptions: { ...draftCfg.printOptions, [row.k]: e.target.checked } })}
                          />
                          <span>{row.l}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="font-bold block mb-1">رسالة تذييل الفاتورة (تظهر أسفل كل فاتورة)</label>
                    <input
                      type="text"
                      value={receiptFooterDraft}
                      onChange={(e) => setReceiptFooterDraft(e.target.value)}
                      className="sahl-input w-full px-3 py-1.5 font-bold"
                    />
                  </div>

                  {saveMsg && <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-3 py-1.5 font-bold">{saveMsg}</div>}
                  <div className="flex items-center justify-between pt-2 border-t">
                    <button type="button" onClick={() => onSwitchModal("template_designer")} className="sahl-tile px-3 py-1.5">
                      فتح تصميم نماذج الطباعة
                    </button>
                    <div className="flex gap-2">
                      <button type="button" onClick={onClose} className="sahl-tile px-4 py-1.5">إلغاء</button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveConfigWithFeedback({ defaultPrinter: draftCfg.defaultPrinter, printOptions: draftCfg.printOptions }, true)}
                        className="sahl-btn-yellow px-6 py-1.5"
                      >
                        حفظ خيارات الطباعة
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Template Designer */}
            {activeModal === "template_designer" && (
              <>
                <ModalHead title="تصميم واختيار نماذج الطباعة" icon={<Sliders className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5 space-y-2.5">
                    <div>
                      <label className="font-extrabold block mb-1">نوع المستند</label>
                      <select
                        value={designerKind}
                        onChange={(e) => setDesignerKind(e.target.value as SahlDocTemplateKind)}
                        className="sahl-input w-full px-2.5 py-1.5 font-bold"
                      >
                        {(Object.keys(SAHL_TEMPLATES) as SahlDocTemplateKind[]).map((k) => (
                          <option key={k} value={k}>{DOC_TEMPLATE_LABELS[k]}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="font-extrabold block mb-1">النموذج الافتراضي لهذا المستند</label>
                      <div className="border border-[#CFD5DE] max-h-48 overflow-y-auto divide-y">
                        {SAHL_TEMPLATES[designerKind].map((tpl) => {
                          const selected = draftCfg.templateDefaults[designerKind] === tpl.id;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => setDraftCfg({ ...draftCfg, templateDefaults: { ...draftCfg.templateDefaults, [designerKind]: tpl.id } })}
                              className={`w-full px-2.5 py-1.5 text-right flex items-center justify-between ${
                                selected ? "bg-[#1AB353] text-white font-extrabold" : "hover:bg-[#E8FAEE] font-bold"
                              }`}
                            >
                              <span>{tpl.labelAr}</span>
                              {selected && <Check className="w-3.5 h-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="sahl-panel p-2.5 bg-[#F9FAFB] space-y-2">
                      <div className="font-extrabold text-[#00A2E8]">لوجو الشركة المخصص للطباعة</div>
                      <div className="flex items-center gap-2">
                        <label className="sahl-tile px-3 py-1 cursor-pointer">
                          اختيار صورة اللوجو
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              const reader = new FileReader();
                              reader.onload = () => setDraftCfg((c) => ({ ...c, customLogoDataUrl: String(reader.result || "") }));
                              reader.readAsDataURL(f);
                            }}
                          />
                        </label>
                        {draftCfg.customLogoDataUrl && (
                          <button type="button" onClick={() => setDraftCfg({ ...draftCfg, customLogoDataUrl: "" })} className="sahl-tile px-2.5 py-1 text-red-700">
                            إزالة
                          </button>
                        )}
                      </div>
                    </div>
                    {saveMsg && <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-2.5 py-1.5 font-bold">{saveMsg}</div>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openPrintWindow(designerPreviewHtml)}
                        className="sahl-tile px-3 py-1.5 flex items-center gap-1"
                      >
                        <Printer className="w-3.5 h-3.5" /> طباعة تجربة
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveConfigWithFeedback({ templateDefaults: draftCfg.templateDefaults, customLogoDataUrl: draftCfg.customLogoDataUrl })}
                        className="sahl-btn-green flex-1 py-1.5"
                      >
                        حفظ النموذج
                      </button>
                    </div>
                  </div>
                  <div className="md:col-span-7 bg-[#E5E7EB] border border-[#CBD2DC] p-2 min-h-[380px] flex flex-col">
                    <div className="text-[11px] font-bold text-slate-600 mb-1">معاينة حية: {draftCfg.templateDefaults[designerKind]}</div>
                    <iframe title="designer-preview" sandbox="allow-same-origin" srcDoc={designerPreviewHtml} className="w-full flex-1 bg-white border" />
                  </div>
                </div>
              </>
            )}

            {/* Barcode Setup */}
            {activeModal === "barcode_setup" && (
              <>
                <ModalHead title="إعداد الباركود" icon={<Barcode className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-7 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { k: "widthMm", l: "عرض الملصق (مم)" },
                        { k: "heightMm", l: "ارتفاع الملصق (مم)" },
                        { k: "topMarginMm", l: "الهامش العلوي (مم)" },
                        { k: "leftMarginMm", l: "الهامش الأيسر (مم)" },
                        { k: "fontSize", l: "حجم خط الاسم" },
                        { k: "headerFontSize", l: "حجم خط العنوان" },
                        { k: "priceFontSize", l: "حجم خط السعر" },
                        { k: "twoStickersSpaceMm", l: "المسافة (مم)" },
                      ].map((f) => (
                        <label key={f.k} className="flex flex-col justify-end">
                          <span className="text-[10px] font-bold text-slate-600 block mb-0.5 whitespace-nowrap">{f.l}</span>
                          <input
                            type="number"
                            step="any"
                            value={Number(draftCfg.barcodeConfig[f.k as keyof SahlDesktopConfig["barcodeConfig"]])}
                            onChange={(e) =>
                              setDraftCfg({
                                ...draftCfg,
                                barcodeConfig: { ...draftCfg.barcodeConfig, [f.k]: Number(e.target.value) || 0 },
                              })
                            }
                            className="sahl-input w-full px-2 py-1 font-bold text-center"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[10px] font-bold text-slate-600 block mb-0.5">عنوان المتجر أعلى الملصق</span>
                        <input
                          type="text"
                          value={draftCfg.barcodeConfig.headerText}
                          onChange={(e) => setDraftCfg({ ...draftCfg, barcodeConfig: { ...draftCfg.barcodeConfig, headerText: e.target.value } })}
                          placeholder="مثال: JOE-STORE"
                          className="sahl-input w-full px-2 py-1 font-bold"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold text-slate-600 block mb-0.5">اسم طابعة الباركود</span>
                        <input
                          type="text"
                          value={draftCfg.barcodeConfig.printerName}
                          onChange={(e) => setDraftCfg({ ...draftCfg, barcodeConfig: { ...draftCfg.barcodeConfig, printerName: e.target.value } })}
                          className="sahl-input w-full px-2 py-1"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold text-slate-600 block mb-0.5">قائمة السعر المطبوعة</span>
                        <select
                          value={draftCfg.barcodeConfig.priceTierId}
                          onChange={(e) => setDraftCfg({ ...draftCfg, barcodeConfig: { ...draftCfg.barcodeConfig, priceTierId: e.target.value } })}
                          className="sahl-input w-full px-2 py-1 font-bold"
                        >
                          {(bootstrap?.priceTiers || [{ id: "tier-retail", nameAr: "قطاعي" }]).map((t) => (
                            <option key={t.id} value={t.id}>{t.nameAr}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-bold text-slate-600 block mb-0.5">نوع الباركود</span>
                        <select
                          value={draftCfg.barcodeConfig.codeKind}
                          onChange={(e) => setDraftCfg({ ...draftCfg, barcodeConfig: { ...draftCfg.barcodeConfig, codeKind: e.target.value as "CODE128" | "CODE39" | "EAN13" } })}
                          className="sahl-input w-full px-2 py-1 font-bold"
                        >
                          <option value="CODE128">Code 128</option>
                          <option value="EAN13">EAN-13</option>
                          <option value="CODE39">Code 39</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1 bg-[#F9FAFB] p-2.5 border border-[#D4D8DF]">
                      {[
                        { k: "printTitle", l: "طباعة اسم الصنف" },
                        { k: "printTitleOnTwoLines", l: "الاسم على سطرين" },
                        { k: "printPrice", l: "طباعة سعر البيع" },
                        { k: "printCode", l: "طباعة رقم/خطوط الباركود" },
                        { k: "priceIncTax", l: "السعر شامل الضريبة" },
                        { k: "twoStickersHor", l: "ملصقان متجاوران أفقياً" },
                      ].map((row) => (
                        <label key={row.k} className="flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(draftCfg.barcodeConfig[row.k as keyof SahlDesktopConfig["barcodeConfig"]])}
                            onChange={(e) => setDraftCfg({ ...draftCfg, barcodeConfig: { ...draftCfg.barcodeConfig, [row.k]: e.target.checked } })}
                          />
                          <span>{row.l}</span>
                        </label>
                      ))}
                    </div>
                    {saveMsg && <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-2.5 py-1.5 font-bold">{saveMsg}</div>}
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => openPrintWindow(barcodePreviewHtml)} className="sahl-tile px-3 py-1.5 flex items-center gap-1">
                        <Printer className="w-3.5 h-3.5" /> طباعة ملصق تجريبي
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveConfigWithFeedback({ barcodeConfig: draftCfg.barcodeConfig })}
                        className="sahl-btn-yellow flex-1 py-1.5"
                      >
                        حفظ إعدادات الباركود
                      </button>
                    </div>
                  </div>
                  <div className="md:col-span-5 bg-[#E5E7EB] border border-[#CBD2DC] p-2 flex flex-col">
                    <div className="text-[11px] font-bold text-slate-600 mb-1">
                      معاينة الملصق ({draftCfg.barcodeConfig.widthMm}×{draftCfg.barcodeConfig.heightMm} مم)
                    </div>
                    <iframe title="bc-preview" sandbox="allow-same-origin" srcDoc={barcodePreviewHtml} className="w-full flex-1 min-h-[220px] bg-white border" />
                  </div>
                </div>
              </>
            )}

            {/* Backup */}
            {activeModal === "backup" && (
              <>
                <ModalHead title="عمل نسخة احتياطية (Ctrl+B)" icon={<Download className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 space-y-3 overflow-y-auto">
                  <p className="text-slate-600 font-bold">اختر صيغة النسخة الاحتياطية الكاملة لقاعدة البيانات السحابية:</p>
                  <div className="flex flex-wrap gap-2">
                    <a href="/api/backup?download=json" className="sahl-btn-green px-5 py-2 flex items-center gap-2">
                      <Download className="w-4 h-4" /> تحميل نسخة JSON (للاسترجاع الفوري)
                    </a>
                    <a href="/api/backup?download=sql" className="sahl-btn-yellow px-5 py-2 flex items-center gap-2">
                      <Download className="w-4 h-4" /> تحميل نسخة SQL كاملة
                    </a>
                    <button type="button" onClick={onOpenOfflineModal} className="sahl-tile px-4 py-2">
                      إدارة مجلد النسخ المحلي
                    </button>
                  </div>
                  <div className="border-t pt-2">
                    <div className="font-black text-slate-800 mb-1.5">آخر اللقطات الاحتياطية المسجلة ({snapshots.length})</div>
                    <div className="max-h-56 overflow-y-auto border border-[#D4D8DF]">
                      <table className="sahl-grid">
                        <thead>
                          <tr>
                            <th>الملف</th>
                            <th>السبب</th>
                            <th>الجداول</th>
                            <th>الصفوف</th>
                            <th>التاريخ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snapshots.map((s) => (
                            <tr key={String(s.id)}>
                              <td className="font-mono text-[11px]">{String(s.fileName)}</td>
                              <td>{String(s.triggerReason)}</td>
                              <td>{String(s.tablesCount)}</td>
                              <td>{String(s.totalRows)}</td>
                              <td>{fmtDateTime(String(s.createdAt))}</td>
                            </tr>
                          ))}
                          {snapshots.length === 0 && (
                            <tr><td colSpan={5} className="p-4 text-center text-slate-400">لا توجد لقطات سابقة بعد.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Restore */}
            {activeModal === "restore" && (
              <>
                <ModalHead title="إسترجاع نسخة احتياطية" icon={<Upload className="w-4 h-4 text-[#00A2E8]" />} onClose={onClose} />
                <div className="p-4 space-y-3 overflow-y-auto">
                  <div className="sahl-panel p-3 bg-[#F9FAFB] space-y-2">
                    <p className="font-bold text-slate-700">ارفع ملف نسخة احتياطية بصيغة JSON تم تصديره من برنامج سهل السحابي:</p>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleRestoreFile(e.target.files?.[0])}
                      className="block w-full text-xs"
                    />
                  </div>
                  {restorePreview && (
                    <div className="space-y-2">
                      <div className="font-extrabold text-[#169F47]">
                        ملف صالح: {restoreFileName} — إجمالي {fmtNum(restorePreview.totalRows)} سجل في {restorePreview.tables.length} جدول
                      </div>
                      <div className="max-h-48 overflow-y-auto border border-[#D4D8DF]">
                        <table className="sahl-grid">
                          <thead><tr><th>الجدول</th><th>عدد الصفوف</th></tr></thead>
                          <tbody>
                            {restorePreview.tables.map((t) => (
                              <tr key={t.table}><td className="font-mono">{t.table}</td><td>{fmtNum(t.rows)}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button type="button" disabled={busy} onClick={() => void executeRestore()} className="sahl-btn-green px-6 py-2">
                        {busy ? "جاري الاسترجاع..." : "تنفيذ استرجاع النسخة الاحتياطية"}
                      </button>
                    </div>
                  )}
                  {saveMsg && <div className="bg-[#FFF8DF] border border-[#E5C547] px-3 py-2 font-bold">{saveMsg}</div>}
                </div>
              </>
            )}

            {/* Excel Import */}
            {(activeModal === "import_items" || activeModal === "import_accounts" || activeModal === "import_opening") && (
              (() => {
                const kind = activeModal === "import_items" ? "items" : activeModal === "import_accounts" ? "accounts" : "opening_stock";
                const label = activeModal === "import_items" ? "استيراد الأصناف من Excel" : activeModal === "import_accounts" ? "استيراد الحسابات من Excel" : "استيراد رصيد أول المدة من Excel";
                return (
                  <>
                    <ModalHead title={label} icon={<FileSpreadsheet className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                    <div className="p-4 space-y-3 overflow-y-auto">
                      <div className="flex flex-wrap gap-2 items-center justify-between bg-[#F9FAFB] border border-[#D4D8DF] p-3">
                        <div className="font-bold text-slate-700">1) حمّل نموذج Excel القياسي أو اختر ملف `.xlsx` جاهز:</div>
                        <button type="button" onClick={() => void downloadImportTemplate(kind)} className="sahl-tile px-3 py-1.5 flex items-center gap-1">
                          <Download className="w-3.5 h-3.5" /> تحميل نموذج Excel
                        </button>
                      </div>
                      <input type="file" accept=".xlsx" onChange={(e) => void handleExcelUpload(e.target.files?.[0], kind)} className="block w-full" />
                      {importStatus && <div className="bg-[#E8FAEE] border border-[#8AD7A4] text-[#0E6D31] px-3 py-1.5 font-bold">{importStatus}</div>}
                      {importRows.length > 0 && (
                        <div className="space-y-2">
                          <div className="max-h-52 overflow-auto border border-[#D4D8DF]">
                            <table className="sahl-grid">
                              <thead>
                                <tr>
                                  {Object.keys(importRows[0]).map((k) => <th key={k}>{k}</th>)}
                                </tr>
                              </thead>
                              <tbody>
                                {importRows.slice(0, 30).map((r, i) => (
                                  <tr key={i}>
                                    {Object.keys(importRows[0]).map((k) => <td key={k}>{String(r[k] ?? "")}</td>)}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <button type="button" disabled={busy} onClick={() => void executeImport(kind)} className="sahl-btn-green px-6 py-2">
                            {busy ? "جاري الاستيراد..." : `تنفيذ الاستيراد (${importRows.length} صف)`}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()
            )}

            {/* Server Speed Test */}
            {activeModal === "speed_test" && (
              <>
                <ModalHead title="سرعة الإتصال بالسيرفر" icon={<Gauge className="w-4 h-4 text-[#00A2E8]" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="sahl-panel p-3 bg-[#F9FAFB]">
                      <div className="text-slate-500 font-bold">حالة الشبكة</div>
                      <div className={`text-base font-black ${isOffline ? "text-red-600" : "text-[#169F47]"}`}>
                        {isOffline ? "غير متصل" : "متصل بالسحابة"}
                      </div>
                    </div>
                    <div className="sahl-panel p-3 bg-[#F9FAFB]">
                      <div className="text-slate-500 font-bold">متوسط زمن الاستجابة</div>
                      <div className="text-base font-black text-[#003B66]">{avgPing != null ? `${avgPing} ms` : "—"}</div>
                    </div>
                    <div className="sahl-panel p-3 bg-[#F9FAFB]">
                      <div className="text-slate-500 font-bold">رقم إصدار الكتالوج</div>
                      <div className="text-base font-black">{appSettings?.catalogEpoch ?? 1}</div>
                    </div>
                  </div>
                  {pings.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {pings.map((p, idx) => (
                        <span key={idx} className={`px-2.5 py-1 border font-mono font-bold ${p < 0 ? "bg-red-50 border-red-300 text-red-700" : "bg-[#E8FAEE] border-[#8AD7A4] text-[#0E6D31]"}`}>
                          #{idx + 1}: {p < 0 ? "فشل" : `${p} ms`}
                        </span>
                      ))}
                    </div>
                  )}
                  <button type="button" disabled={busy} onClick={() => void runSpeedTest()} className="sahl-btn-yellow px-6 py-2 flex items-center gap-2">
                    <RefreshCw className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} />
                    <span>{busy ? "جاري القياس..." : "ابدأ اختبار سرعة الاتصال"}</span>
                  </button>
                </div>
              </>
            )}

            {/* Update Check */}
            {activeModal === "update_check" && (
              <>
                <ModalHead title="تحديث البرنامج عبر الإنترنت" icon={<RefreshCw className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <div className="sahl-panel p-3 bg-[#E8FAEE] border-[#8AD7A4] font-bold text-[#0E6D31]">
                    الإصدار الحالي: سهل لإدارة الأعمال السحابي v17.03 — Service Worker: {swReady ? "نشط ومحدّث" : "جاري التحقق"}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || isOffline}
                      onClick={async () => {
                        setBusy(true);
                        await warmOfflineAssets();
                        await refreshSessionAndData(true);
                        setBusy(false);
                        setSaveMsg("تم تحديث الكتالوج وملفات الأوفلاين لأحدث نسخة من السيرفر.");
                      }}
                      className="sahl-btn-green px-5 py-2"
                    >
                      تحديث الكاش والبيانات الآن
                    </button>
                    <button type="button" onClick={onClose} className="sahl-tile px-4 py-2">إغلاق</button>
                  </div>
                  {saveMsg && <div className="font-bold text-[#169F47]">{saveMsg}</div>}
                </div>
              </>
            )}

            {/* Other Tools (Cloud & Joe Store modules tucked cleanly here!) */}
            {activeModal === "other_tools" && (
              <>
                <ModalHead title="وظائف أخرى" icon={<Wrench className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {canPage("pricing") && (
                    <Link href="/pricing" onClick={onClose} className="sahl-tile p-3 flex items-center gap-2.5 hover:border-[#1AB353]">
                      <Tag className="w-5 h-5 text-[#D97706]" />
                      <div>
                        <div className="font-black">تعديل أسعار البيع الجماعية</div>
                        <div className="text-[11px] text-slate-500">تعديل يدوي أو بنسبة % مع التقريب والنسخ الاحتياطي</div>
                      </div>
                    </Link>
                  )}
                  {canPage("sales_scan") && (
                    <Link href="/sales-scan" onClick={onClose} className="sahl-tile p-3 flex items-center gap-2.5 hover:border-[#1AB353]">
                      <ScanBarcode className="w-5 h-5 text-[#C2410C]" />
                      <div>
                        <div className="font-black">البائعين بالـ Scan والشيفتات</div>
                        <div className="text-[11px] text-slate-500">إدارة الورديات وعمولات البائعين بالباركود</div>
                      </div>
                    </Link>
                  )}
                  {canPage("missing_items") && (
                    <Link href="/missing-items" onClick={onClose} className="sahl-tile p-3 flex items-center gap-2.5 hover:border-[#1AB353]">
                      <AlertCircle className="w-5 h-5 text-[#BE185D]" />
                      <div>
                        <div className="font-black">سجل النواقص وطلبات العملاء</div>
                        <div className="text-[11px] text-slate-500">تسجيل الأصناف المفقودة وتصديرها للطلب</div>
                      </div>
                    </Link>
                  )}
                  {canPage("sync") && (
                    <Link href="/sync" onClick={onClose} className="sahl-tile p-3 flex items-center gap-2.5 hover:border-[#1AB353]">
                      <RefreshCw className="w-5 h-5 text-[#1AB353]" />
                      <div>
                        <div className="font-black">مزامنة متجر Joe Store</div>
                        <div className="text-[11px] text-slate-500">الربط اللحظي للكميات والأسعار مع المتجر الإلكتروني</div>
                      </div>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOfflineModal();
                    }}
                    className="sahl-tile p-3 flex items-center gap-2.5 text-right hover:border-[#1AB353]"
                  >
                    <Wifi className="w-5 h-5 text-[#00A2E8]" />
                    <div>
                      <div className="font-black">مركز العمل الأوفلاين والمجلد المحلي</div>
                      <div className="text-[11px] text-slate-500">حالة PWA، طابور العمليات المعلقة، وربط مجلد الجهاز</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await refreshSessionAndData(true);
                      onClose();
                    }}
                    className="sahl-tile p-3 flex items-center gap-2.5 text-right hover:border-[#1AB353]"
                  >
                    <RefreshCw className="w-5 h-5 text-slate-700" />
                    <div>
                      <div className="font-black">إعادة تحميل ومزامنة كل البيانات</div>
                      <div className="text-[11px] text-slate-500">تحديث الأصناف والحسابات والمخازن من السيرفر</div>
                    </div>
                  </button>
                </div>
              </>
            )}

            {/* Quick Tour */}
            {activeModal === "tour" && (
              <>
                <ModalHead title="أهلاً بكم — تعلم استخدام سهل" icon={<BookOpen className="w-4 h-4 text-[#00A2E8]" />} onClose={onClose} />
                <div className="p-4 space-y-3 overflow-y-auto">
                  <ol className="space-y-1.5 list-decimal pr-4 text-slate-700 font-bold leading-relaxed">
                    <li>ابدأ من قائمة <strong>برنامج سهل ← إعداد سهل</strong> لضبط المخازن والخزائن وقوائم الأسعار والصلاحيات.</li>
                    <li>أدخل الأصناف من <strong>البضاعة</strong> أو استوردها من Excel عبر <strong>برنامج سهل ← استيراد بيانات</strong>.</li>
                    <li>افتح <strong>بيع | جديد</strong> للعمل الفوري بالباركود أو أوفلاين عند انقطاع الإنترنت.</li>
                    <li>اضبط <strong>خيارات الطباعة</strong> و<strong>إعداد الباركود</strong> و<strong>تصميم نماذج الطباعة</strong> من قائمة <strong>برنامج سهل</strong>.</li>
                  </ol>
                  <div className="border-t pt-2">
                    <div className="font-black text-[#00A2E8] mb-1.5">اختصارات لوحة المفاتيح</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                      {[
                        ["F1", "حول البرنامج"],
                        ["F4", "طباعة الفاتورة"],
                        ["F5", "تعديل الكمية"],
                        ["F6", "تعديل السعر"],
                        ["F7", "المزيد / خصم السطر"],
                        ["F8", "حذف الصنف المحدد"],
                        ["F9 / Ctrl+S", "حفظ"],
                        ["F10", "فاتورة جديدة"],
                        ["F11", "شاشة السداد"],
                        ["F12", "حفظ | طباعة | جديد"],
                        ["Ctrl+B", "عمل نسخة احتياطية"],
                        ["Ctrl+L", "قفل المستخدم"],
                      ].map(([k, v]) => (
                        <div key={k} className="bg-[#F4F5F7] border border-[#D4D8DF] px-2 py-1 flex justify-between">
                          <span className="font-bold">{v}</span>
                          <kbd className="font-mono font-black text-[#003B66]">{k}</kbd>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex justify-end"><button type="button" onClick={onClose} className="sahl-btn-yellow px-6 py-1.5">حسناً</button></div>
                </div>
              </>
            )}

            {/* About (F1) */}
            {activeModal === "about" && (
              <>
                <ModalHead title="حول البرنامج (F1)" icon={<Info className="w-4 h-4 text-[#1AB353]" />} onClose={onClose} />
                <div className="p-5 space-y-3 text-center">
                  <div className="w-16 h-16 mx-auto bg-[#1AB353] text-white rounded-[8px] flex items-center justify-center font-black text-2xl">سهل</div>
                  <h3 className="text-lg font-black text-slate-900">سهل لإدارة الأعمال — الإصدار 17.03</h3>
                  <p className="text-slate-600 font-bold">الشركة: {appSettings?.businessName || "like sahl"}</p>
                  <p className="text-slate-500">المستخدم الحالي: {effectiveUser?.displayName} | متزامن سحابياً مع Neon PostgreSQL & Joe Store</p>
                  <div className="flex justify-center pt-2">
                    <button type="button" onClick={onClose} className="sahl-btn-green px-8 py-1.5">موافق</button>
                  </div>
                </div>
              </>
            )}

            {/* Support */}
            {activeModal === "support" && (
              <>
                <ModalHead title="خدمة العملاء / اتصل بنا" icon={<Headphones className="w-4 h-4 text-[#1E4F9A]" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <div className="sahl-panel p-3 bg-[#F9FAFB] space-y-1.5">
                    <div className="font-black text-sm text-[#1E4F9A]">{appSettings?.businessName || "سهل لإدارة الأعمال"}</div>
                    {appSettings?.businessPhone && <div className="font-bold">هاتف / واتساب: {appSettings.businessPhone}</div>}
                    {appSettings?.businessAddress && <div className="text-slate-600">العنوان: {appSettings.businessAddress}</div>}
                    <div className="text-slate-600">يمكنك مراجعة اختصارات لوحة المفاتيح ودليل الاستخدام السريع أو فحص سرعة السيرفر.</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onSwitchModal("tour")} className="sahl-tile px-4 py-1.5">تعلم استخدام سهل</button>
                    <button type="button" onClick={() => onSwitchModal("speed_test")} className="sahl-tile px-4 py-1.5">سرعة الإتصال بالسيرفر</button>
                    <button type="button" onClick={onClose} className="sahl-btn-yellow px-6 py-1.5 mr-auto">إغلاق</button>
                  </div>
                </div>
              </>
            )}

            {/* Subscription */}
            {activeModal === "subscription" && (
              <>
                <ModalHead title="اشتراكي وحالة المنظومة السحابية" icon={<KeyRound className="w-4 h-4 text-[#1E4F9A]" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="sahl-panel p-2.5 bg-[#E8FAEE] border-[#8AD7A4]">
                      <div className="text-[10px] font-bold text-slate-600">الأصناف المسجلة</div>
                      <div className="text-base font-black text-[#0E6D31]">{fmtNum(bootstrap?.items?.length || 0)}</div>
                    </div>
                    <div className="sahl-panel p-2.5 bg-[#F9FAFB]">
                      <div className="text-[10px] font-bold text-slate-600">الحسابات</div>
                      <div className="text-base font-black">{fmtNum(bootstrap?.accounts?.length || 0)}</div>
                    </div>
                    <div className="sahl-panel p-2.5 bg-[#F9FAFB]">
                      <div className="text-[10px] font-bold text-slate-600">المخازن / الخزائن</div>
                      <div className="text-base font-black">{fmtNum(bootstrap?.warehouses?.length || 0)} / {fmtNum(bootstrap?.treasuries?.length || 0)}</div>
                    </div>
                    <div className="sahl-panel p-2.5 bg-[#F9FAFB]">
                      <div className="text-[10px] font-bold text-slate-600">الميزات المفعلة</div>
                      <div className="text-base font-black text-[#1E4F9A]">{enabledFlagsCount}/{totalFlagsCount}</div>
                    </div>
                  </div>
                  <div className="sahl-panel p-3 bg-[#FFF8DF] border-[#E5C547] font-bold text-amber-950">
                    الشركة: {appSettings?.businessName || "like sahl"} — الإصدار 17.03 — اتصال قاعدة البيانات: {isOffline ? "أوفلاين" : "متصل لحظياً"}
                  </div>
                  <div className="flex justify-end"><button type="button" onClick={onClose} className="sahl-btn-yellow px-6 py-1.5">حسناً</button></div>
                </div>
              </>
            )}

            {/* Distributors */}
            {activeModal === "distributors" && (
              <>
                <ModalHead title="الموزعين والشركاء" icon={<Handshake className="w-4 h-4 text-[#1E4F9A]" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <p className="font-bold text-slate-700">نسخة سهل السحابية الخاصة بمشروع <strong>{appSettings?.businessName || "like sahl"}</strong> مُدارة ومربوطة مباشرة مع قاعدة بياناتكم الخاصة ومتجر Joe Store.</p>
                  <div className="flex justify-end"><button type="button" onClick={onClose} className="sahl-btn-yellow px-6 py-1.5">إغلاق</button></div>
                </div>
              </>
            )}

            {/* E-Invoice */}
            {activeModal === "einvoice" && (
              <>
                <ModalHead title="إرسال الفواتير الإلكترونية" icon={<Printer className="w-4 h-4 text-slate-600" />} onClose={onClose} />
                <div className="p-4 space-y-3">
                  <p className="font-bold text-slate-700">
                    الربط مع منظومة الفاتورة الإلكترونية (مصلحة الضرائب) حالياً <strong>{sahlConfig.eInvoiceEnabled ? "مفعل" : "غير مفعل"}</strong>.
                    يمكنك طباعة فواتير بصيغة <code>0140 - Electronic Invoice</code> متضمنة رمز QR من خيارات نماذج الطباعة.
                  </p>
                  <div className="flex gap-2 justify-end">
                    <button type="button" onClick={() => onSwitchModal("template_designer")} className="sahl-tile px-4 py-1.5">فتح نماذج الطباعة</button>
                    <button type="button" onClick={onClose} className="sahl-btn-yellow px-5 py-1.5">إغلاق</button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ModalHead({ title, icon, onClose }: { title: string; icon: React.ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between px-3.5 py-2 bg-[#F4F5F7] border-b border-[#CBD2DC]">
      <div className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
        {icon}
        <span>{title}</span>
      </div>
      <button type="button" onClick={onClose} className="p-1 hover:bg-slate-200 rounded-[2px]" aria-label="إغلاق">
        <X className="w-4 h-4 text-slate-600" />
      </button>
    </div>
  );
}
