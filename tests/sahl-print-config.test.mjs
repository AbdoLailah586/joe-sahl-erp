import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SAHL_CONFIG, mergeSahlConfig, SAHL_TEMPLATES } from "../src/lib/sahl-config.ts";
import { buildBarcodeLabelsHtml, buildDocumentHtml } from "../src/lib/sahl-print.ts";

test("mergeSahlConfig preserves nested defaults when partial override is passed", () => {
  const merged = mergeSahlConfig({
    defaultPrinter: "a4_laser",
    printOptions: { ...DEFAULT_SAHL_CONFIG.printOptions, copies: 3, showPrevBalance: false },
    barcodeConfig: { ...DEFAULT_SAHL_CONFIG.barcodeConfig, widthMm: 50, twoStickersHor: true },
  });
  assert.equal(merged.defaultPrinter, "a4_laser");
  assert.equal(merged.printOptions.copies, 3);
  assert.equal(merged.printOptions.showPrevBalance, false);
  assert.equal(merged.printOptions.previewBeforePrint, true);
  assert.equal(merged.barcodeConfig.widthMm, 50);
  assert.equal(merged.barcodeConfig.twoStickersHor, true);
  assert.equal(merged.templateDefaults.sale, "0020 - 80mm");
  assert.ok(SAHL_TEMPLATES.sale.length >= 12);
});

test("buildDocumentHtml honors copies, toggles, bilingual templates, and escapes HTML", () => {
  const cfg = mergeSahlConfig({
    templateDefaults: { ...DEFAULT_SAHL_CONFIG.templateDefaults, sale: "0120 - A4 - ArEn" },
    printOptions: {
      ...DEFAULT_SAHL_CONFIG.printOptions,
      copies: 2,
      showPrevBalance: true,
      showSignatures: true,
      showBarcodeQr: false,
    },
  });
  const html = buildDocumentHtml(
    {
      kind: "sale",
      titleAr: "فاتورة بيع",
      titleEn: "SALE",
      docNumber: 777,
      dateStr: "2026-12-20 10:00",
      accountName: '<script>alert("xss")</script> عميل',
      previousBalance: 100,
      currentBalance: 350,
      lines: [{ name: "كابل <سريع>", quantity: 2, unitPrice: 125, total: 250 }],
      total: 250,
    },
    { businessName: "شركة سهل", currencySymbol: "ج.م", receiptFooter: "شكراً لكم" },
    cfg
  );
  assert.equal((html.match(/class="sahl-copy"/g) || []).length, 2);
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("NET TOTAL / الصافي:"));
  assert.ok(html.includes("Prev Bal / رصيد سابق:"));
  assert.ok(html.includes("0120 - A4 - ArEn"));
});

test("buildBarcodeLabelsHtml applies dimensions, 2-up layout, and tax-inclusive pricing", () => {
  const cfg = mergeSahlConfig({
    barcodeConfig: {
      ...DEFAULT_SAHL_CONFIG.barcodeConfig,
      widthMm: 40,
      heightMm: 20,
      headerText: "JOE-STORE",
      twoStickersHor: true,
      priceIncTax: true,
      defaultCopiesPerItem: 2,
    },
  });
  const html = buildBarcodeLabelsHtml(
    [{ nameAr: "شاحن سريع", barcode: "62210055", itemNumber: 5, defaultSellPrice: 100 }],
    cfg.barcodeConfig,
    { businessName: "JOE-STORE", currencySymbol: "ج.م", taxEnabled: true, defaultTaxRate: 14 }
  );
  assert.ok(html.includes("width:40mm;height:20mm"));
  assert.ok(html.includes("JOE-STORE"));
  assert.ok(html.includes("114"));
  assert.ok(html.includes("<svg"));
});
