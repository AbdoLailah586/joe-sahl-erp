import { buildBarcodeSvgString } from "@/lib/barcode";
import {
  DEFAULT_SAHL_CONFIG,
  SAHL_TEMPLATES,
  type SahlBarcodeConfig,
  type SahlDesktopConfig,
  type SahlDocTemplateKind,
  type SahlTemplateOption,
} from "@/lib/sahl-config";

export interface PrintableLineItem {
  code?: string;
  barcode?: string;
  name: string;
  unitName?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  total: number;
  notes?: string;
}

export interface PrintableDocumentPayload {
  kind: SahlDocTemplateKind;
  titleAr: string;
  titleEn?: string;
  docNumber: string | number;
  dateStr: string;
  accountName?: string;
  accountPhone?: string;
  accountAddress?: string;
  previousBalance?: number | null;
  currentBalance?: number | null;
  paymentMode?: string;
  treasuryName?: string;
  warehouseName?: string;
  cashierName?: string;
  referenceNo?: string;
  notes?: string;
  lines: PrintableLineItem[];
  subtotal?: number;
  discountAmount?: number;
  extraChargeName?: string;
  extraChargeAmount?: number;
  taxAmount?: number;
  total: number;
  paidAmount?: number;
  remainingAmount?: number;
  templateIdOverride?: string;
}

export interface PrintableBusinessMeta {
  businessName: string;
  businessPhone?: string;
  businessAddress?: string;
  taxNumber?: string;
  receiptFooter?: string;
  currencySymbol?: string;
  taxEnabled?: boolean;
  defaultTaxRate?: string | number;
}

export function escHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(val: number | undefined | null, symbol = "ج.م"): string {
  const n = Number(val ?? 0);
  const safe = Number.isFinite(n) ? n : 0;
  return `${safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${symbol}`.trim();
}

export function resolveTemplateMeta(kind: SahlDocTemplateKind, templateId: string): SahlTemplateOption {
  const options = SAHL_TEMPLATES[kind] || SAHL_TEMPLATES.sale;
  return options.find((t) => t.id === templateId) || options[0];
}

function buildQrLikeSvg(payload: string, size = 76): string {
  // Deterministic lightweight visual matrix for receipt verification reference
  const safe = payload || "SAHL";
  const cells = 15;
  const step = size / cells;
  const rects: string[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isFinder =
        (r < 4 && c < 4) ||
        (r < 4 && c >= cells - 4) ||
        (r >= cells - 4 && c < 4);
      let on = false;
      if (isFinder) {
        const lr = r < 4 ? r : r - (cells - 4);
        const lc = c < 4 ? c : c - (cells - 4);
        on = lr === 0 || lr === 3 || lc === 0 || lc === 3 || (lr >= 1 && lr <= 2 && lc >= 1 && lc <= 2);
      } else {
        const ch = safe.charCodeAt((r * 7 + c * 13) % safe.length);
        on = ((ch + r * 3 + c * 5) % 3) === 0;
      }
      if (on) {
        rects.push(`<rect x="${(c * step).toFixed(1)}" y="${(r * step).toFixed(1)}" width="${step.toFixed(1)}" height="${step.toFixed(1)}" fill="#000"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${rects.join("")}</svg>`;
}

export function buildDocumentHtml(
  doc: PrintableDocumentPayload,
  biz: PrintableBusinessMeta,
  cfgInput?: SahlDesktopConfig | null
): string {
  const cfg = cfgInput || DEFAULT_SAHL_CONFIG;
  const opts = cfg.printOptions;
  const templateId = doc.templateIdOverride || cfg.templateDefaults[doc.kind] || "0020 - 80mm";
  const tpl = resolveTemplateMeta(doc.kind, templateId);
  const symbol = biz.currencySymbol || "ج.م";
  const isThermal = tpl.paper === "80mm" || tpl.paper === "57mm";
  const isBilingual = tpl.style === "bilingual";
  const isColored = tpl.style === "colored";
  const isDotMatrix = tpl.style === "dotmatrix";
  const isEinvoice = tpl.style === "einvoice";
  const isDelivery = tpl.style === "delivery";
  const isInstallment = tpl.style === "installment";
  const isCafe = tpl.style === "cafe";

  const pageWidthCss =
    tpl.paper === "57mm" ? "54mm" : tpl.paper === "80mm" ? "76mm" : tpl.paper === "A5" ? "148mm" : "210mm";
  const fontCss = isDotMatrix ? "'Courier New', monospace" : "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif";
  const accentBg = isColored ? "#1ab353" : isEinvoice ? "#0f172a" : "#e6e8ec";
  const accentColor = isColored || isEinvoice ? "#ffffff" : "#111827";

  const copies = Math.max(1, Math.min(10, Number(opts.copies || 1)));

  const buildSingleCopy = (copyIndex: number) => {
    const logoHtml =
      opts.showLogo && cfg.customLogoDataUrl
        ? `<img src="${escHtml(cfg.customLogoDataUrl)}" alt="logo" style="max-height:${isThermal ? 42 : 58}px;margin:0 auto 4px;display:block;object-fit:contain;" />`
        : opts.showLogo
          ? `<div style="display:inline-flex;align-items:center;justify-content:center;width:${isThermal ? 32 : 42}px;height:${isThermal ? 32 : 42}px;background:#1ab353;color:#fff;font-weight:900;border-radius:4px;font-size:${isThermal ? 14 : 18}px;margin-bottom:4px;">سهل</div>`
          : "";

    const bizInfoHtml = opts.showBusinessInfo
      ? `
        <div style="font-weight:800;font-size:${isThermal ? 14 : 18}px;">${escHtml(biz.businessName)}</div>
        ${biz.businessPhone ? `<div style="font-size:${isThermal ? 10 : 12}px;">${isBilingual ? "Tel / هاتف: " : "هاتف: "}${escHtml(biz.businessPhone)}</div>` : ""}
        ${biz.businessAddress ? `<div style="font-size:${isThermal ? 10 : 12}px;">${escHtml(biz.businessAddress)}</div>` : ""}
        ${biz.taxNumber ? `<div style="font-size:${isThermal ? 10 : 11}px;">${isBilingual ? "Tax ID / الرقم الضريبي: " : "الرقم الضريبي: "}${escHtml(biz.taxNumber)}</div>` : ""}
      `
      : `<div style="font-weight:800;font-size:${isThermal ? 13 : 16}px;">${escHtml(biz.businessName)}</div>`;

    const metaRows: string[] = [];
    if (doc.accountName) metaRows.push(`<div><strong>${isBilingual ? "Account / الحساب:" : "الحساب:"}</strong> ${escHtml(doc.accountName)}</div>`);
    if (doc.accountPhone) metaRows.push(`<div><strong>${isBilingual ? "Phone / هاتف:" : "هاتف:"}</strong> ${escHtml(doc.accountPhone)}</div>`);
    if (doc.accountAddress) metaRows.push(`<div><strong>${isBilingual ? "Address / العنوان:" : "العنوان:"}</strong> ${escHtml(doc.accountAddress)}</div>`);
    if (doc.paymentMode) metaRows.push(`<div><strong>${isBilingual ? "Payment / السداد:" : "طريقة السداد:"}</strong> ${escHtml(doc.paymentMode)}</div>`);
    if (doc.warehouseName) metaRows.push(`<div><strong>${isBilingual ? "Warehouse / المخزن:" : "المخزن:"}</strong> ${escHtml(doc.warehouseName)}</div>`);
    if (doc.treasuryName) metaRows.push(`<div><strong>${isBilingual ? "Treasury / الخزينة:" : "الخزينة:"}</strong> ${escHtml(doc.treasuryName)}</div>`);
    if (doc.referenceNo) metaRows.push(`<div><strong>${isBilingual ? "Ref / المرجع:" : "المرجع:"}</strong> ${escHtml(doc.referenceNo)}</div>`);
    if (opts.showCashierName && doc.cashierName) metaRows.push(`<div><strong>${isBilingual ? "User / المستخدم:" : "المستخدم:"}</strong> ${escHtml(doc.cashierName)}</div>`);
    if (opts.showTimestamp) metaRows.push(`<div><strong>${isBilingual ? "Date / التاريخ:" : "التاريخ:"}</strong> ${escHtml(doc.dateStr)}</div>`);

    const showPrices = !isDelivery && !isCafe;
    const headerCols = [
      ...(opts.showItemCode ? [`<th>${isBilingual ? "Code<br/>كود" : "كود"}</th>`] : []),
      `<th style="text-align:right;">${isBilingual ? "Item<br/>الصنف" : "الصنف"}</th>`,
      ...(opts.showUnitColumn && !isThermal ? [`<th>${isBilingual ? "Unit<br/>الوحدة" : "الوحدة"}</th>`] : []),
      `<th>${isBilingual ? "Qty<br/>ك" : isThermal ? "ك" : "الكمية"}</th>`,
      ...(showPrices ? [`<th>${isBilingual ? "Price<br/>سعر" : "السعر"}</th>`] : []),
      ...(showPrices && !isThermal ? [`<th>${isBilingual ? "Disc<br/>خصم" : "خصم"}</th>`] : []),
      ...(showPrices ? [`<th>${isBilingual ? "Total<br/>إجمالي" : "الإجمالي"}</th>`] : []),
    ].join("");

    const bodyRows = doc.lines
      .map(
        (l) => `
          <tr>
            ${opts.showItemCode ? `<td style="text-align:center;font-family:monospace;">${escHtml(l.code || l.barcode || "-")}</td>` : ""}
            <td style="text-align:right;font-weight:700;">${escHtml(l.name)}${l.notes ? `<div style="font-size:9px;color:#555;font-weight:400;">${escHtml(l.notes)}</div>` : ""}</td>
            ${opts.showUnitColumn && !isThermal ? `<td style="text-align:center;">${escHtml(l.unitName || "قطعة")}</td>` : ""}
            <td style="text-align:center;font-weight:700;">${escHtml(l.quantity)}</td>
            ${showPrices ? `<td style="text-align:center;">${fmtMoney(l.unitPrice, isThermal ? "" : symbol)}</td>` : ""}
            ${showPrices && !isThermal ? `<td style="text-align:center;">${l.discount ? fmtMoney(l.discount, "") : "0"}</td>` : ""}
            ${showPrices ? `<td style="text-align:center;font-weight:800;">${fmtMoney(l.total, isThermal ? "" : symbol)}</td>` : ""}
          </tr>
        `
      )
      .join("");

    const balanceHtml =
      opts.showPrevBalance && (doc.previousBalance != null || doc.currentBalance != null)
        ? `
          <div style="display:flex;justify-content:space-between;font-size:${isThermal ? 10 : 12}px;border-top:1px dashed #999;padding-top:4px;margin-top:4px;">
            ${doc.previousBalance != null ? `<span>${isBilingual ? "Prev Bal / رصيد سابق:" : "رصيد سابق:"} <strong>${fmtMoney(doc.previousBalance, symbol)}</strong></span>` : "<span></span>"}
            ${doc.currentBalance != null ? `<span>${isBilingual ? "Current Bal / رصيد حالي:" : "الرصيد الحالي:"} <strong>${fmtMoney(doc.currentBalance, symbol)}</strong></span>` : ""}
          </div>
        `
        : "";

    const qrBarcodeHtml = opts.showBarcodeQr
      ? isEinvoice
        ? `<div style="text-align:center;margin-top:8px;">${buildQrLikeSvg(`${biz.businessName}|${biz.taxNumber || ""}|${doc.docNumber}|${doc.total}`, 84)}<div style="font-size:9px;margin-top:2px;">QR / رمز الفاتورة الإلكترونية</div></div>`
        : `<div style="max-width:${isThermal ? "180px" : "240px"};margin:8px auto 0;text-align:center;">${buildBarcodeSvgString(String(doc.docNumber || "0000"), isThermal ? 28 : 34)}</div>`
      : "";

    const installmentHtml = isInstallment
      ? `
        <div style="margin-top:12px;border:1px solid #333;padding:8px;font-size:11px;line-height:1.8;">
          <div style="font-weight:800;margin-bottom:4px;">بنود عقد البيع بالتقسيط</div>
          <div>يقر المشتري باستلام الأصناف الموضحة أعلاه بحالة سليمة ويتعهد بسداد المتبقي (${fmtMoney(doc.remainingAmount ?? doc.total, symbol)}) في المواعيد المتفق عليها.</div>
        </div>
      `
      : "";

    const signaturesHtml =
      opts.showSignatures && !isThermal
        ? `
          <div style="display:flex;justify-content:space-between;margin-top:24px;padding-top:8px;font-size:11px;font-weight:700;">
            <div style="text-align:center;width:30%;border-top:1px solid #444;padding-top:4px;">${isBilingual ? "Prepared By / المستلم" : "توقيع المستلم"}</div>
            <div style="text-align:center;width:30%;border-top:1px solid #444;padding-top:4px;">${isBilingual ? "Accountant / المحاسب" : "توقيع المحاسب"}</div>
            <div style="text-align:center;width:30%;border-top:1px solid #444;padding-top:4px;">${isBilingual ? "Authorized / المدير" : "اعتماد الإدارة"}</div>
          </div>
        `
        : "";

    return `
      <div class="sahl-copy" style="width:${pageWidthCss};max-width:100%;margin:0 auto;padding:${isThermal ? "6px" : "16px"};border:${isThermal ? "none" : "1px solid #cbd5e1"};background:#fff;page-break-after:${copyIndex < copies - 1 ? "always" : "auto"};">
        <div style="text-align:center;border-bottom:2px ${isThermal ? "dashed" : "solid"} #111;padding-bottom:6px;margin-bottom:8px;">
          ${logoHtml}
          ${bizInfoHtml}
          <div style="margin-top:4px;font-weight:900;font-size:${isThermal ? 13 : 16}px;background:${accentBg};color:${accentColor};padding:3px 8px;display:inline-block;border-radius:2px;">
            ${escHtml(doc.titleAr)}${isBilingual && doc.titleEn ? ` / ${escHtml(doc.titleEn)}` : ""} #${escHtml(doc.docNumber)}
          </div>
          ${copies > 1 ? `<div style="font-size:9px;color:#555;margin-top:2px;">نسخة ${copyIndex + 1} من ${copies}</div>` : ""}
        </div>

        <div style="display:${isThermal ? "block" : "grid"};grid-template-columns:1fr 1fr;gap:4px 16px;font-size:${isThermal ? 10 : 12}px;margin-bottom:8px;line-height:1.6;">
          ${metaRows.join("")}
        </div>

        ${
          doc.lines.length > 0
            ? `
          <table style="width:100%;border-collapse:collapse;font-size:${isThermal ? 10 : 12}px;margin-bottom:8px;">
            <thead>
              <tr style="background:${accentBg};color:${accentColor};">
                ${headerCols}
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
            </tbody>
          </table>
        `
            : ""
        }

        ${
          showPrices
            ? `
          <div style="border-top:2px ${isThermal ? "dashed" : "solid"} #111;padding-top:6px;font-size:${isThermal ? 11 : 13}px;space-y:3px;">
            ${doc.subtotal != null && doc.subtotal !== doc.total ? `<div style="display:flex;justify-content:space-between;"><span>${isBilingual ? "Subtotal / الإجمالي الفرعي:" : "الإجمالي الفرعي:"}</span><strong>${fmtMoney(doc.subtotal, symbol)}</strong></div>` : ""}
            ${doc.discountAmount ? `<div style="display:flex;justify-content:space-between;color:#b91c1c;"><span>${isBilingual ? "Discount / الخصم:" : "الخصم:"}</span><strong>- ${fmtMoney(doc.discountAmount, symbol)}</strong></div>` : ""}
            ${doc.extraChargeAmount ? `<div style="display:flex;justify-content:space-between;"><span>${escHtml(doc.extraChargeName || (isBilingual ? "Extra / إضافات" : "إضافات"))}:</span><strong>+ ${fmtMoney(doc.extraChargeAmount, symbol)}</strong></div>` : ""}
            ${doc.taxAmount ? `<div style="display:flex;justify-content:space-between;"><span>${isBilingual ? "VAT / الضريبة:" : "ضريبة القيمة المضافة:"}</span><strong>${fmtMoney(doc.taxAmount, symbol)}</strong></div>` : ""}
            <div style="display:flex;justify-content:space-between;font-weight:900;font-size:${isThermal ? 14 : 16}px;margin-top:4px;padding:4px 6px;background:${isColored ? "#e8faee" : "#f1f5f9"};border:1px solid #94a3b8;">
              <span>${isBilingual ? "NET TOTAL / الصافي:" : "الصافي النهائي:"}</span>
              <span>${fmtMoney(doc.total, symbol)}</span>
            </div>
            ${opts.priceIncludesTax ? `<div style="font-size:9px;color:#475569;text-align:center;margin-top:2px;">الأسعار شاملة ضريبة القيمة المضافة إن وجدت</div>` : ""}
            ${doc.paidAmount != null ? `<div style="display:flex;justify-content:space-between;font-size:11px;margin-top:3px;"><span>المدفوع: <strong>${fmtMoney(doc.paidAmount, symbol)}</strong></span><span>المتبقي: <strong>${fmtMoney(doc.remainingAmount ?? Math.max(0, doc.total - doc.paidAmount), symbol)}</strong></span></div>` : ""}
          </div>
        `
            : ""
        }

        ${balanceHtml}
        ${doc.notes ? `<div style="margin-top:6px;font-size:11px;border-top:1px dashed #cbd5e1;padding-top:4px;"><strong>ملاحظات:</strong> ${escHtml(doc.notes)}</div>` : ""}
        ${installmentHtml}
        ${signaturesHtml}
        ${qrBarcodeHtml}

        ${biz.receiptFooter ? `<div style="text-align:center;border-top:1px dashed #94a3b8;margin-top:8px;padding-top:5px;font-size:${isThermal ? 9 : 11}px;color:#334155;">${escHtml(biz.receiptFooter)}</div>` : ""}
        <div style="text-align:center;font-size:8px;color:#64748b;margin-top:4px;">نموذج: ${escHtml(tpl.id)} — سهل لإدارة الأعمال</div>
      </div>
    `;
  };

  const copiesHtml = Array.from({ length: copies }, (_, idx) => buildSingleCopy(idx)).join("");

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(doc.titleAr)} #${escHtml(doc.docNumber)}</title>
  <style>
    @page { margin: ${isThermal ? "2mm" : "8mm"}; size: ${isThermal ? `${pageWidthCss} auto` : tpl.paper}; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 8px; font-family: ${fontCss}; direction: rtl; color: #111827; background: #fff; }
    table th, table td { border: 1px solid ${isThermal ? "#cbd5e1" : "#64748b"}; padding: ${isThermal ? "3px 4px" : "5px 7px"}; }
    @media print { body { padding: 0; } .sahl-copy { border: none !important; } }
  </style>
</head>
<body>${copiesHtml}</body>
</html>`;
}

export interface PrintableBarcodeItem {
  nameAr: string;
  barcode?: string | null;
  itemNumber: number | string;
  defaultSellPrice: number;
  tierPrices?: Record<string, number>;
  copies?: number;
}

export function buildBarcodeLabelsHtml(
  items: PrintableBarcodeItem[],
  bc: SahlBarcodeConfig,
  biz: PrintableBusinessMeta
): string {
  const symbol = biz.currencySymbol || "ج.م";
  const taxRate = biz.taxEnabled ? Number(biz.defaultTaxRate || 0) : 0;
  const cols = bc.twoStickersHor ? 2 : 1;
  const labelW = `${bc.widthMm}mm`;
  const labelH = `${bc.heightMm}mm`;

  const cards: string[] = [];
  for (const it of items) {
    const count = Math.max(1, Math.min(100, Number(it.copies ?? bc.defaultCopiesPerItem ?? 1)));
    const basePrice = Number(it.tierPrices?.[bc.priceTierId] ?? it.defaultSellPrice ?? 0);
    const displayPrice = bc.priceIncTax && taxRate > 0 ? Math.round(basePrice * (1 + taxRate / 100) * 100) / 100 : basePrice;
    const codeStr = it.barcode || String(it.itemNumber);

    for (let c = 0; c < count; c++) {
      const svg = bc.printCode ? buildBarcodeSvgString(codeStr, Math.max(18, Math.round(bc.heightMm * 1.1))) : "";
      const cardHtml = `
        <div style="width:${labelW};height:${labelH};padding:1.2mm 1.8mm;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;overflow:hidden;border:0.5px dashed #cbd5e1;font-family:${escHtml(bc.fontName)},Tahoma,Arial,sans-serif;background:#fff;page-break-inside:avoid;">
          ${bc.headerText ? `<div style="font-size:${bc.headerFontSize}pt;font-weight:800;line-height:1.1;max-width:100%;overflow:hidden;white-space:nowrap;">${escHtml(bc.headerText)}</div>` : ""}
          ${
            bc.printTitle
              ? `<div style="font-size:${bc.fontSize}pt;font-weight:700;line-height:1.15;max-width:100%;overflow:hidden;${
                  bc.printTitleOnTwoLines
                    ? "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;"
                    : "white-space:nowrap;text-overflow:ellipsis;"
                }">${escHtml(it.nameAr)}</div>`
              : ""
          }
          ${bc.printCode ? `<div style="width:96%;max-height:${Math.max(8, bc.heightMm * 0.5)}mm;display:flex;align-items:center;justify-content:center;margin:0.5mm 0;">${svg}</div>` : ""}
          ${bc.printPrice ? `<div style="font-size:${bc.priceFontSize}pt;font-weight:900;line-height:1.1;">${displayPrice.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${escHtml(symbol)}</div>` : ""}
        </div>
      `;
      cards.push(cardHtml);
    }
  }

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>طباعة ملصقات الباركود</title>
  <style>
    @page { margin: ${bc.topMarginMm}mm ${bc.leftMarginMm}mm; }
    * { box-sizing: border-box; }
    body { margin: ${bc.topMarginMm}mm ${bc.leftMarginMm}mm; padding: 0; background: #fff; direction: rtl; }
    .grid { display: flex; flex-wrap: wrap; gap: ${bc.twoStickersSpaceMm}mm; width: ${cols === 2 ? `calc(${bc.widthMm * 2}mm + ${bc.twoStickersSpaceMm}mm + 2mm)` : "auto"}; }
    @media print { div[style*="border:0.5px dashed"] { border: none !important; } }
  </style>
</head>
<body><div class="grid">${cards.join("")}</div></body>
</html>`;
}

export function openPrintWindow(html: string) {
  if (typeof window === "undefined") return;
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-9999px";
  iframe.style.top = "-9999px";
  iframe.style.width = "1024px";
  iframe.style.height = "768px";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1500);
    }
  }, 180);
}

export interface PrintPreviewEventDetail {
  html: string;
  title: string;
  autoPrint?: boolean;
}

/** Respects Sahl printOptions: askBeforePrint, previewBeforePrint, copies, template! */
export function triggerSahlPrint(
  doc: PrintableDocumentPayload,
  biz: PrintableBusinessMeta,
  cfgInput?: SahlDesktopConfig | null
) {
  if (typeof window === "undefined") return;
  const cfg = cfgInput || DEFAULT_SAHL_CONFIG;
  const opts = cfg.printOptions;

  if (opts.askBeforePrint) {
    const ok = window.confirm(`هل تريد طباعة ${doc.titleAr} #${doc.docNumber}؟`);
    if (!ok) return;
  }

  const html = buildDocumentHtml(doc, biz, cfg);
  if (opts.previewBeforePrint) {
    const detail: PrintPreviewEventDetail = {
      html,
      title: `${doc.titleAr} #${doc.docNumber} — (${doc.templateIdOverride || cfg.templateDefaults[doc.kind]})`,
    };
    window.dispatchEvent(new CustomEvent("sahl-open-print-preview", { detail }));
  } else {
    openPrintWindow(html);
  }
}

export function triggerSahlBarcodePrint(
  items: PrintableBarcodeItem[],
  biz: PrintableBusinessMeta,
  cfgInput?: SahlDesktopConfig | null
) {
  if (typeof window === "undefined" || items.length === 0) return;
  const cfg = cfgInput || DEFAULT_SAHL_CONFIG;
  const html = buildBarcodeLabelsHtml(items, cfg.barcodeConfig, biz);
  if (cfg.printOptions.previewBeforePrint) {
    window.dispatchEvent(
      new CustomEvent("sahl-open-print-preview", {
        detail: { html, title: `معاينة طباعة الباركود (${items.length} صنف)` } satisfies PrintPreviewEventDetail,
      })
    );
  } else {
    openPrintWindow(html);
  }
}
