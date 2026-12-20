export type SahlDocTemplateKind =
  | "sale"
  | "sale_return"
  | "quote"
  | "purchase"
  | "purchase_return"
  | "receipt"
  | "payment"
  | "cash_transfer"
  | "stocktake"
  | "transfer"
  | "adjust"
  | "account_statement"
  | "daily_report";

export interface SahlTemplateOption {
  id: string;
  labelAr: string;
  paper: "80mm" | "57mm" | "A4" | "A5";
  style: "standard" | "detailed" | "official" | "colored" | "delivery" | "installment" | "cafe" | "bilingual" | "dotmatrix" | "einvoice";
}

export const SAHL_TEMPLATES: Record<SahlDocTemplateKind, SahlTemplateOption[]> = {
  sale: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm قياسي", paper: "80mm", style: "standard" },
    { id: "0020 - 80mm", labelAr: "0020 - حراري 80mm مفصل (مع الرصيد)", paper: "80mm", style: "detailed" },
    { id: "0030 - 57mm", labelAr: "0030 - حراري صغير 57mm", paper: "57mm", style: "standard" },
    { id: "0040 - A4", labelAr: "0040 - A4 قياسي", paper: "A4", style: "standard" },
    { id: "0050 - A4", labelAr: "0050 - A4 رسمي (جدول كامل)", paper: "A4", style: "official" },
    { id: "0060 - A4", labelAr: "0060 - A4 ملون", paper: "A4", style: "colored" },
    { id: "0070 - A5", labelAr: "0070 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0080 - A4 - Delivery", labelAr: "0080 - A4 إذن تسليم", paper: "A4", style: "delivery" },
    { id: "0090 - A4 - Instal Contract", labelAr: "0090 - A4 عقد تقسيط", paper: "A4", style: "installment" },
    { id: "0100 - 80mm - Cafe1", labelAr: "0100 - 80mm كافيه / مطعم 1", paper: "80mm", style: "cafe" },
    { id: "0110 - 80mm - Cafe2", labelAr: "0110 - 80mm بون تحضير مطبخ", paper: "80mm", style: "cafe" },
    { id: "0120 - A4 - ArEn", labelAr: "0120 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
    { id: "0125 - 80mm - ArEn", labelAr: "0125 - 80mm عربي / إنجليزي", paper: "80mm", style: "bilingual" },
    { id: "0130 - DotMatrix", labelAr: "0130 - DotMatrix طابعة نقطية", paper: "A4", style: "dotmatrix" },
    { id: "0140 - Electronic Invoice", labelAr: "0140 - فاتورة إلكترونية (QR)", paper: "A4", style: "einvoice" },
  ],
  sale_return: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - 80mm", labelAr: "0020 - حراري 80mm مفصل", paper: "80mm", style: "detailed" },
    { id: "0030 - A4", labelAr: "0030 - A4 قياسي", paper: "A4", style: "standard" },
    { id: "0040 - A4", labelAr: "0040 - A4 رسمي", paper: "A4", style: "official" },
    { id: "0050 - A4", labelAr: "0050 - A4 ملون", paper: "A4", style: "colored" },
    { id: "0060 - A5", labelAr: "0060 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0070 - A4 - ArEn", labelAr: "0070 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  quote: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0030 - A4", labelAr: "0030 - A4 قياسي", paper: "A4", style: "standard" },
    { id: "0040 - A4", labelAr: "0040 - A4 رسمي", paper: "A4", style: "official" },
    { id: "0060 - A5", labelAr: "0060 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0070 - A4 - ArEn", labelAr: "0070 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  purchase: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 قياسي", paper: "A4", style: "standard" },
    { id: "0040 - A4", labelAr: "0040 - A4 ملون", paper: "A4", style: "colored" },
    { id: "0050 - A5", labelAr: "0050 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0070 - A4 - ArEn", labelAr: "0070 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
    { id: "0080 - DotMatrix", labelAr: "0080 - DotMatrix", paper: "A4", style: "dotmatrix" },
  ],
  purchase_return: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 قياسي", paper: "A4", style: "standard" },
    { id: "0050 - A5", labelAr: "0050 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0060 - A4 - ArEn", labelAr: "0060 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  receipt: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 سند قبض", paper: "A4", style: "official" },
    { id: "0030 - A4 - ArEn", labelAr: "0030 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  payment: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 سند صرف", paper: "A4", style: "official" },
    { id: "0030 - A4 - ArEn", labelAr: "0030 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  cash_transfer: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 تحويل خزينة", paper: "A4", style: "standard" },
  ],
  stocktake: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 محضر جرد", paper: "A4", style: "official" },
  ],
  transfer: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 إذن تحويل", paper: "A4", style: "official" },
  ],
  adjust: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 محضر تسوية", paper: "A4", style: "official" },
  ],
  account_statement: [
    { id: "0010 - A4", labelAr: "0010 - A4 كشف حساب", paper: "A4", style: "official" },
    { id: "0020 - A5", labelAr: "0020 - A5 نصف صفحة", paper: "A5", style: "standard" },
    { id: "0030 - 80mm", labelAr: "0030 - حراري 80mm", paper: "80mm", style: "standard" },
    { id: "0040 - A4 - ArEn", labelAr: "0040 - A4 عربي / إنجليزي", paper: "A4", style: "bilingual" },
  ],
  daily_report: [
    { id: "0010 - 80mm", labelAr: "0010 - حراري 80mm ملخص اليوم", paper: "80mm", style: "standard" },
    { id: "0020 - A4", labelAr: "0020 - A4 تقرير الحركة اليومية", paper: "A4", style: "official" },
  ],
};

export const DOC_TEMPLATE_LABELS: Record<SahlDocTemplateKind, string> = {
  sale: "فاتورة المبيعات",
  sale_return: "مرتجع المبيعات",
  quote: "عرض أسعار",
  purchase: "فاتورة المشتريات",
  purchase_return: "مرتجع المشتريات",
  receipt: "سند قبض",
  payment: "سند صرف",
  cash_transfer: "تحويل بين الخزائن",
  stocktake: "جرد مخزن",
  transfer: "تحويل لمخزن",
  adjust: "تسوية مخزن",
  account_statement: "كشف حساب",
  daily_report: "الحركة اليومية",
};

export const DEFAULT_PRINTER_PROFILES = [
  { id: "thermal_80", labelAr: "طابعة حرارية 80mm (POS-80)" },
  { id: "thermal_57", labelAr: "طابعة حرارية 57mm (POS-58)" },
  { id: "a4_laser", labelAr: "طابعة عادية A4 / PDF" },
  { id: "a5_half", labelAr: "طابعة نصف صفحة A5" },
  { id: "barcode_zebra", labelAr: "طابعة باركود حرارية (Xprinter / Zebra)" },
  { id: "ask_always", labelAr: "إظهار نافذة اختيار الطابعة دائماً" },
] as const;

export interface SahlPrintOptions {
  previewBeforePrint: boolean;
  autoPrintOnSave: boolean;
  askBeforePrint: boolean;
  copies: number;
  showLogo: boolean;
  showBusinessInfo: boolean;
  showPrevBalance: boolean;
  showBarcodeQr: boolean;
  showCashierName: boolean;
  showTimestamp: boolean;
  showItemCode: boolean;
  showUnitColumn: boolean;
  priceIncludesTax: boolean;
  showSignatures: boolean;
  directPrintAfterConfirm: boolean;
}

export interface SahlBarcodeConfig {
  topMarginMm: number;
  leftMarginMm: number;
  widthMm: number;
  heightMm: number;
  fontName: string;
  fontSize: number;
  headerFontSize: number;
  priceFontSize: number;
  codeFontSize: number;
  printTitle: boolean;
  printTitleOnTwoLines: boolean;
  printPrice: boolean;
  printCode: boolean;
  codeKind: "CODE128" | "CODE39" | "EAN13";
  twoStickersHor: boolean;
  twoStickersVert: boolean;
  twoStickersSpaceMm: number;
  printerName: string;
  headerText: string;
  priceTierId: string;
  priceIncTax: boolean;
  defaultCopiesPerItem: number;
}

export interface SahlTouchPanelConfig {
  itemWidth: number;
  itemHeight: number;
  sorting: "id" | "name" | "price";
  placement: "horizontal" | "vertical";
  panelHeight: number;
  panelWidth: number;
}

export interface SahlInquiryFieldsConfig {
  showQty: boolean;
  showPrice1: boolean;
  showPrice2: boolean;
  showPrice3: boolean;
  showPrice4: boolean;
}

export interface SahlDesktopConfig {
  defaultPrinter: (typeof DEFAULT_PRINTER_PROFILES)[number]["id"];
  printOptions: SahlPrintOptions;
  barcodeConfig: SahlBarcodeConfig;
  templateDefaults: Record<SahlDocTemplateKind, string>;
  touchPanel: SahlTouchPanelConfig;
  inquiryFields: SahlInquiryFieldsConfig;
  voucherCloseAfterSave: boolean;
  voucherNewAfterSave: boolean;
  showItemMoreInfoInSearch: boolean;
  eInvoiceEnabled: boolean;
  homeTheme: "woven" | "light" | "cyan" | "purple";
  wallpaperUrl: string;
  customLogoDataUrl: string;
  recordsLimit: number;
}

export const DEFAULT_SAHL_CONFIG: SahlDesktopConfig = {
  defaultPrinter: "thermal_80",
  printOptions: {
    previewBeforePrint: true,
    autoPrintOnSave: false,
    askBeforePrint: false,
    copies: 1,
    showLogo: true,
    showBusinessInfo: true,
    showPrevBalance: true,
    showBarcodeQr: true,
    showCashierName: true,
    showTimestamp: true,
    showItemCode: false,
    showUnitColumn: true,
    priceIncludesTax: true,
    showSignatures: true,
    directPrintAfterConfirm: true,
  },
  barcodeConfig: {
    topMarginMm: 0,
    leftMarginMm: 0,
    widthMm: 38,
    heightMm: 25,
    fontName: "Tahoma",
    fontSize: 8,
    headerFontSize: 8,
    priceFontSize: 9,
    codeFontSize: 7,
    printTitle: true,
    printTitleOnTwoLines: false,
    printPrice: true,
    printCode: true,
    codeKind: "CODE128",
    twoStickersHor: false,
    twoStickersVert: false,
    twoStickersSpaceMm: 2,
    printerName: "Barcode Printer",
    headerText: "",
    priceTierId: "tier-retail",
    priceIncTax: true,
    defaultCopiesPerItem: 1,
  },
  templateDefaults: {
    sale: "0020 - 80mm",
    sale_return: "0010 - 80mm",
    quote: "0010 - 80mm",
    purchase: "0020 - A4",
    purchase_return: "0020 - A4",
    receipt: "0010 - 80mm",
    payment: "0010 - 80mm",
    cash_transfer: "0010 - 80mm",
    stocktake: "0020 - A4",
    transfer: "0020 - A4",
    adjust: "0020 - A4",
    account_statement: "0010 - A4",
    daily_report: "0010 - 80mm",
  },
  touchPanel: {
    itemWidth: 160,
    itemHeight: 50,
    sorting: "id",
    placement: "horizontal",
    panelHeight: 135,
    panelWidth: 340,
  },
  inquiryFields: {
    showQty: true,
    showPrice1: true,
    showPrice2: true,
    showPrice3: true,
    showPrice4: true,
  },
  voucherCloseAfterSave: false,
  voucherNewAfterSave: true,
  showItemMoreInfoInSearch: false,
  eInvoiceEnabled: false,
  homeTheme: "woven",
  wallpaperUrl: "",
  customLogoDataUrl: "",
  recordsLimit: 0,
};

export function mergeSahlConfig(raw?: Partial<SahlDesktopConfig> | null): SahlDesktopConfig {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    ...DEFAULT_SAHL_CONFIG,
    ...src,
    printOptions: {
      ...DEFAULT_SAHL_CONFIG.printOptions,
      ...(src.printOptions || {}),
    },
    barcodeConfig: {
      ...DEFAULT_SAHL_CONFIG.barcodeConfig,
      ...(src.barcodeConfig || {}),
    },
    templateDefaults: {
      ...DEFAULT_SAHL_CONFIG.templateDefaults,
      ...(src.templateDefaults || {}),
    },
    touchPanel: {
      ...DEFAULT_SAHL_CONFIG.touchPanel,
      ...(src.touchPanel || {}),
    },
    inquiryFields: {
      ...DEFAULT_SAHL_CONFIG.inquiryFields,
      ...(src.inquiryFields || {}),
    },
  };
}
