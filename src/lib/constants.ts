import type { UserColumnRule, UserDataScope } from "@/db/schema";

export interface FeatureFlagDef {
  key: string;
  labelAr: string;
  category: "inventory" | "pos" | "accounting" | "analytics" | "sync_security";
  descriptionAr: string;
  defaultEnabled: boolean;
}

export const FEATURE_FLAGS_CATALOG: FeatureFlagDef[] = [
  // المخزون والأصناف
  { key: "multi_warehouse", labelAr: "تعدد المخازن", category: "inventory", descriptionAr: "تفعيل إدارة أكثر من مخزن والتحويل والبيع من مخزن محدد", defaultEnabled: true },
  { key: "multi_unit", labelAr: "وحدات القياس المتعددة", category: "inventory", descriptionAr: "اختيار وحدات قياس للأصناف مثل قطعة / متر / كرتونة", defaultEnabled: true },
  { key: "multi_price_tiers", labelAr: "تعدد أسعار البيع", category: "inventory", descriptionAr: "تفعيل 4+ مستويات أسعار (قطاعي، جملة، نص جملة، خاص) وربطها بالعملاء", defaultEnabled: true },
  { key: "min_sell_price", labelAr: "أقل سعر بيع مسموح", category: "inventory", descriptionAr: "تحديد حد أدنى لسعر البيع في كارت الصنف وتنبيه الكاشير", defaultEnabled: true },
  { key: "item_default_discount", labelAr: "نسبة الخصم التلقائية للأصناف", category: "inventory", descriptionAr: "تطبيق نسبة خصم ثابتة أو جماعية على الأصناف", defaultEnabled: true },
  { key: "allow_negative_stock", labelAr: "السماح بالبيع بالرصيد الصفر/السالب", category: "inventory", descriptionAr: "السماح بإتمام البيع حتى لو رصيد الصنف في المخزن صفر", defaultEnabled: false },
  { key: "barcode_reference_mode", labelAr: "اعتماد الباركود كمرجع موحد", category: "inventory", descriptionAr: "إعطاء الأولوية للباركود في البحث والجرد والربط والمرتجعات", defaultEnabled: true },
  { key: "batch_price_editor", labelAr: "تعديل أسعار البيع الجماعية", category: "inventory", descriptionAr: "تفعيل شاشة تسعير الكتلة بنسبة % أو قيمة مع التقريب والتجاهل عند الصفر", defaultEnabled: true },
  { key: "items_quick_inline_edit", labelAr: "التعديل السريع للمنتجات (الاسم/السعر/الكمية/الباركود)", category: "inventory", descriptionAr: "تعديل كل المنتجات الموجودة مباشرة من الجدول أو الكارت (للأدمن افتراضياً وقابل للفتح من الصلاحيات)", defaultEnabled: true },

  // شاشة البيع والكاشير
  { key: "pos_instant_add", labelAr: "إضافة الصنف بمجرد اختياره", category: "pos", descriptionAr: "تنزيل الصنف في الفاتورة فوراً بكمية 1 عند الضغط أو المسح بالباركود", defaultEnabled: false },
  { key: "pos_duplicate_lines", labelAr: "تكرار نفس الصنف في سطر مستقل", category: "pos", descriptionAr: "إدراج الصنف المكرر في سطر جديد بدلاً من دمج الكمية في سطر واحد", defaultEnabled: false },
  { key: "pos_reference_no", labelAr: "إظهار حقل الرقم المرجعي", category: "pos", descriptionAr: "تفعيل حقل الرقم المرجعي لربط الفاتورة بدفتر فواتير ورقي", defaultEnabled: true },
  { key: "pos_pin_treasury", labelAr: "تثبيت الخزينة الافتراضية", category: "pos", descriptionAr: "حفظ الخزينة المختارة افتراضياً عند فتح كل فاتورة جديدة", defaultEnabled: true },
  { key: "pos_rounding_discount", labelAr: "زر خصم الفكة", category: "pos", descriptionAr: "تفعيل زر خصم الكسور العشرية لأقرب رقم صحيح في الفاتورة", defaultEnabled: true },
  { key: "pos_item_discount", labelAr: "خصم على مستوى الصنف (المزيد)", category: "pos", descriptionAr: "تفعيل عمل خصم بقيمة أو نسبة على كل سطر منفرداً", defaultEnabled: true },
  { key: "pos_invoice_extra", labelAr: "إضافات الفاتورة (مثل التوصيل)", category: "pos", descriptionAr: "تفعيل بند الإضافة على الفاتورة (قيمة أو %) وتوزيعه في التقارير", defaultEnabled: true },
  { key: "pos_credit_sales", labelAr: "البيع الآجل والدفع الجزئي", category: "pos", descriptionAr: "السماح بالبيع على حساب العميل مع إمكانية تحصيل دفعة مقدمة", defaultEnabled: true },
  { key: "pos_live_profit", labelAr: "مربع ربحية الفاتورة المباشرة", category: "pos", descriptionAr: "عرض مؤشر الربح الفوري في شاشة البيع لأصحاب الصلاحية", defaultEnabled: true },
  { key: "offline_pos_mode", labelAr: "وضع العمل الأوفلاين (PWA + مزامنة تلقائية)", category: "pos", descriptionAr: "السماح بالبيع والتشغيل عند انقطاع الإنترنت وحفظ العمليات محلياً ثم رفعها تلقائياً عند العودة", defaultEnabled: true },
  { key: "quotes_and_reservations", labelAr: "عروض الأسعار وحجز البضاعة", category: "pos", descriptionAr: "إنشاء عروض أسعار بدون خصم مخزون + حجز كميات وتحويلها لفواتير بيع", defaultEnabled: true },
  { key: "returns_free_mode", labelAr: "مرتجع حر بدون رقم فاتورة", category: "pos", descriptionAr: "السماح بمرتجع البيع بدون تقييد برقم فاتورة أصلية", defaultEnabled: true },
  { key: "returns_auto_invoice_prompt", labelAr: "نافذة رقم الفاتورة التلقائية في المرتجع", category: "pos", descriptionAr: "إظهار نافذة البحث عن الفاتورة تلقائياً عند فتح شاشة المرتجع", defaultEnabled: true },

  // الحسابات والخزينة والورديات
  { key: "accounts_auto_phone_copy", labelAr: "نسخ الهاتف تلقائياً من اسم الحساب", category: "accounting", descriptionAr: "عند كتابة رقم هاتف في اسم الحساب يُنسخ تلقائياً لحقل الموبايل", defaultEnabled: true },
  { key: "multi_treasury", labelAr: "تعدد الخزائن", category: "accounting", descriptionAr: "إدارة درج النقدية، البطاقات، والمحافظ الإلكترونية بشكل مستقل", defaultEnabled: true },
  { key: "vouchers_module", labelAr: "سندات القبض والصرف والبنود", category: "accounting", descriptionAr: "تفعيل تحصيل الدفعات وصرف المصاريف وإيرادات البنود", defaultEnabled: true },
  { key: "recurring_expenses", labelAr: "المصاريف الشهرية الثابتة التلقائية", category: "accounting", descriptionAr: "توليد بنود المصاريف الثابتة كل شهر تلقائياً (إيجار، عمالة، كهرباء)", defaultEnabled: true },
  { key: "sponsor_shipping_allocation", labelAr: "تحميل تكاليف الشحن والـ Sponsor", category: "accounting", descriptionAr: "ربط مصاريف الشحن والإعلانات الممولة بالأصناف والتقارير", defaultEnabled: true },
  { key: "shifts_management", labelAr: "إدارة الورديات (شيفتك بكذا)", category: "accounting", descriptionAr: "فتح وإغلاق وردية الكاشير وجرد الدرج وتسليم المبيعات", defaultEnabled: true },
  { key: "salesman_scan_commission", labelAr: "عمولات البائعين بالـ Scan", category: "accounting", descriptionAr: "واجهة مسح الباركود للبائع الميداني وحساب العمولات الشهرية", defaultEnabled: true },

  // الذكاء التحليلي والجرد والنواقص
  { key: "cashflow_breakeven", labelAr: "دورة رأس المال ونقطة التعادل", category: "analytics", descriptionAr: "تحليل عمر البضاعة وتغطية تكلفتها ومتى تطلب مرة أخرى", defaultEnabled: true },
  { key: "smart_promo_simulator", labelAr: "محاكي واقتراح العروض الذكي", category: "analytics", descriptionAr: "حساب أرباح وأمان العروض على الكميات المتبقية بدون خسارة", defaultEnabled: true },
  { key: "cogs_monthly_chart", labelAr: "مخطط COGS الشهري المقارن", category: "analytics", descriptionAr: "رسم بياني وجدول شهري لتطور تكلفة البضاعة المباعة قبل وبعد التحميل", defaultEnabled: true },
  { key: "product_decision_profile", labelAr: "صفحة ذكاء المنتج واتخاذ القرار", category: "analytics", descriptionAr: "لوحة تنفيذية موحدة للمنتج تجمع المبيعات والهالك والمرتجع والأسعار", defaultEnabled: true },
  { key: "damage_complaints_tracking", labelAr: "تتبع الإهلاكات والشكاوى بالباركود", category: "analytics", descriptionAr: "حساب نسب التلف والشكاوى لكل صنف ومورد", defaultEnabled: true },
  { key: "missing_items_wishlist", labelAr: "سجل النواقص وطلبات العملاء المفقودة", category: "analytics", descriptionAr: "تسجيل الأصناف غير المتوفرة التي سأل عنها العملاء وتصديرها", defaultEnabled: true },

  // المزامنة والأمان
  { key: "joe_store_realtime_sync", labelAr: "مزامنة مخزون Joe Store اللحظية", category: "sync_security", descriptionAr: "تحديث توفر المنتج وحالته تلقائياً على موقع Joe Store عند كل حركة", defaultEnabled: true },
  { key: "ip_allowlist_global", labelAr: "تفعيل قيد عناوين IP المسموحة", category: "sync_security", descriptionAr: "التحقق من IP الجهاز للمستخدمين المفعل عليهم قيد الشبكة", defaultEnabled: false },
  { key: "auto_backup_snapshots", labelAr: "النسخ الاحتياطي وتصدير اللقطات", category: "sync_security", descriptionAr: "أخذ لقطة احتياطية قبل التعديلات الجماعية وتصدير SQL/JSON/Excel", defaultEnabled: true },
];

export interface PageDef {
  key: string;
  labelAr: string;
  href: string;
  tabs?: { key: string; labelAr: string }[];
}

export const SYSTEM_PAGES: PageDef[] = [
  { key: "dashboard", labelAr: "الرئيسية ولوحة التحكم", href: "/", tabs: [
    { key: "kpis", labelAr: "بطاقات المؤشرات السريعة" },
    { key: "quick_ribbon", labelAr: "أيقونات سهل السريعة" },
    { key: "alerts", labelAr: "التنبيهات والمزامنة" },
  ]},
  { key: "pos", labelAr: "شاشة البيع (الكاشير)", href: "/pos", tabs: [
    { key: "billing", labelAr: "إدخال الفواتير" },
    { key: "profit_widget", labelAr: "مربع ربحية الفاتورة" },
    { key: "settings_bar", labelAr: "إعدادات شاشة البيع" },
  ]},
  { key: "quotes", labelAr: "عروض الأسعار والحجز", href: "/quotes" },
  { key: "purchases", labelAr: "فواتير المشتريات", href: "/purchases" },
  { key: "returns", labelAr: "مرتجعات البيع والشراء", href: "/returns" },
  { key: "items", labelAr: "البضاعة والأصناف", href: "/items", tabs: [
    { key: "grid", labelAr: "جدول البضاعة" },
    { key: "cost_columns", labelAr: "أعمدة التكلفة والمتوسط" },
    { key: "valuation", labelAr: "تقرير بضاعة المخزن" },
  ]},
  { key: "item_intel", labelAr: "ذكاء المنتج وحركة الصنف", href: "/items/[id]", tabs: [
    { key: "decision", labelAr: "بطاقة القرار والتحليل" },
    { key: "cashflow", labelAr: "الكاش فلو ومحاكي العروض" },
    { key: "ledger", labelAr: "كشف حركة الصنف" },
    { key: "damage_history", labelAr: "الإهلاك وتاريخ الأسعار" },
  ]},
  { key: "pricing", labelAr: "تعديل الأسعار الجماعية", href: "/pricing" },
  { key: "stocktake", labelAr: "جرد المخزن والتسويات", href: "/stocktake", tabs: [
    { key: "stocktake", labelAr: "جرد المخزن" },
    { key: "adjustments", labelAr: "تسوية المخزن والتلفيات" },
    { key: "complaints", labelAr: "سجل الشكاوى والإهلاك" },
  ]},
  { key: "accounts", labelAr: "الحسابات وكشوف الحساب", href: "/accounts", tabs: [
    { key: "customers", labelAr: "العملاء" },
    { key: "suppliers", labelAr: "الموردون" },
    { key: "statement", labelAr: "كشف الحساب التفصيلي" },
  ]},
  { key: "treasury", labelAr: "الخزينة والقبض والصرف", href: "/treasury", tabs: [
    { key: "summary", labelAr: "ملخص الخزائن" },
    { key: "transactions", labelAr: "حركات الخزينة" },
    { key: "vouchers", labelAr: "سندات القبض والصرف" },
    { key: "recurring", labelAr: "المصاريف الثابتة والسبونسر" },
  ]},
  { key: "invoices", labelAr: "مركز الفواتير", href: "/invoices" },
  { key: "reports", labelAr: "التقارير المالية و COGS", href: "/reports", tabs: [
    { key: "daily", labelAr: "تقرير الحركة اليومية" },
    { key: "sales_analysis", labelAr: "تحليل المبيعات" },
    { key: "inventory_value", labelAr: "تقييم بضاعة المخزن" },
    { key: "pnl", labelAr: "الأرباح والخسائر" },
    { key: "cashflow_cogs", labelAr: "الكاش فلو و COGS" },
  ]},
  { key: "sales_scan", labelAr: "البائعين بالـ Scan والشيفتات", href: "/sales-scan", tabs: [
    { key: "scan", labelAr: "تسجيل بيع بالـ Scan" },
    { key: "commissions", labelAr: "تقرير العمولات" },
    { key: "shifts", labelAr: "إدارة الشيفتات" },
  ]},
  { key: "missing_items", labelAr: "سجل النواقص وطلبات العملاء", href: "/missing-items" },
  { key: "sync", labelAr: "مزامنة Joe Store والنسخ الاحتياطي", href: "/sync" },
  { key: "settings", labelAr: "الإعدادات والميزات والصلاحيات", href: "/settings", tabs: [
    { key: "user_prefs", labelAr: "إعدادات المستخدم" },
    { key: "business", labelAr: "إعدادات النشاط والضرائب" },
    { key: "flags", labelAr: "تفعيل وإلغاء الميزات" },
    { key: "rbac", labelAr: "المستخدمين والصلاحيات الخماسية" },
  ]},
];

export const ACTION_PERMISSIONS_CATALOG = [
  { key: "pos.create", labelAr: "إنشاء فاتورة بيع", type: "boolean" as const },
  { key: "pos.edit", labelAr: "تعديل فاتورة بيع بعد الحفظ", type: "boolean" as const },
  { key: "pos.delete", labelAr: "حذف فاتورة بيع", type: "boolean" as const },
  { key: "pos.change_price", labelAr: "تعديل سعر البيع يدوياً في الفاتورة", type: "boolean" as const },
  { key: "pos.max_discount_pct", labelAr: "الحد الأقصى لنسبة الخصم %", type: "number" as const },
  { key: "pos.allow_credit", labelAr: "السماح بالبيع الآجل", type: "boolean" as const },
  { key: "pos.allow_negative_stock", labelAr: "البيع برصيد صفر أو سالب", type: "boolean" as const },
  { key: "pos.view_profit", labelAr: "رؤية ربحية الفاتورة المباشرة", type: "boolean" as const },
  { key: "items.create", labelAr: "إضافة صنف جديد", type: "boolean" as const },
  { key: "items.edit", labelAr: "تعديل بيانات الصنف العامة (التصنيف/الوحدة/الوصف)", type: "boolean" as const },
  { key: "items.edit_price", labelAr: "تعديل سعر البيع للمنتجات الموجودة (للأدمن افتراضياً)", type: "boolean" as const },
  { key: "items.edit_name", labelAr: "تعديل اسم الصنف للمنتجات الموجودة (للأدمن افتراضياً)", type: "boolean" as const },
  { key: "items.edit_quantity", labelAr: "تعديل كمية المنتج مباشرة (للأدمن افتراضياً)", type: "boolean" as const },
  { key: "items.edit_barcode", labelAr: "تعديل باركود وكود المنتج (للأدمن افتراضياً)", type: "boolean" as const },
  { key: "items.delete", labelAr: "حذف صنف", type: "boolean" as const },
  { key: "items.view_cost", labelAr: "رؤية سعر الشراء والمتوسط والأرباح", type: "boolean" as const },
  { key: "items.print_barcode", labelAr: "طباعة ملصقات الباركود", type: "boolean" as const },
  { key: "items.batch_price", labelAr: "تعديل أسعار البيع الجماعي", type: "boolean" as const },
  { key: "purchases.create", labelAr: "تسجيل فواتير شراء", type: "boolean" as const },
  { key: "purchases.delete", labelAr: "حذف فاتورة شراء", type: "boolean" as const },
  { key: "returns.create", labelAr: "تسجيل مرتجعات بيع/شراء", type: "boolean" as const },
  { key: "quotes.create", labelAr: "إنشاء عروض أسعار", type: "boolean" as const },
  { key: "quotes.cancel_reserve", labelAr: "إلغاء حجز بضاعة", type: "boolean" as const },
  { key: "stocktake.approve", labelAr: "اعتماد جرد وتسوية مخزن", type: "boolean" as const },
  { key: "accounts.create_edit", labelAr: "إضافة وتعديل العملاء والموردين", type: "boolean" as const },
  { key: "treasury.voucher", labelAr: "إنشاء سندات قبض وصرف", type: "boolean" as const },
  { key: "shifts.manage", labelAr: "فتح وإغلاق الوردية (الشيفت)", type: "boolean" as const },
  { key: "scans.create", labelAr: "تسجيل بيع بائع بالـ Scan", type: "boolean" as const },
  { key: "missing.create_export", labelAr: "إضافة وتصدير النواقص", type: "boolean" as const },
  { key: "invoices.export", labelAr: "تصدير التقارير والفواتير Excel/PDF", type: "boolean" as const },
  { key: "sync.manage", labelAr: "تشغيل مزامنة واستيراد Joe Store", type: "boolean" as const },
  { key: "backup.manage", labelAr: "أخذ واسترجاع نسخ احتياطية", type: "boolean" as const },
  { key: "settings.manage", labelAr: "تعديل إعدادات النظام والصلاحيات والميزات", type: "boolean" as const },
];

export interface ColumnDefMeta {
  key: string;
  labelAr: string;
  isCostSensitive?: boolean;
  defaultVisible: boolean;
}

export const SCREEN_COLUMNS_CATALOG: Record<string, ColumnDefMeta[]> = {
  items: [
    { key: "itemNumber", labelAr: "رقم الصنف", defaultVisible: true },
    { key: "code", labelAr: "الكود", defaultVisible: false },
    { key: "barcode", labelAr: "الباركود", defaultVisible: true },
    { key: "nameAr", labelAr: "اسم الصنف", defaultVisible: true },
    { key: "categoryName", labelAr: "التصنيف", defaultVisible: true },
    { key: "unitName", labelAr: "الوحدة", defaultVisible: true },
    { key: "quantity", labelAr: "الكمية المتاحة", defaultVisible: true },
    { key: "reservedQuantity", labelAr: "كمية الحجز", defaultVisible: false },
    { key: "defaultSellPrice", labelAr: "سعر البيع (قطاعي)", defaultVisible: true },
    { key: "wholesalePrice", labelAr: "سعر الجملة", isCostSensitive: false, defaultVisible: false },
    { key: "minSellPrice", labelAr: "أقل سعر بيع", defaultVisible: false },
    { key: "weightedAvgCost", labelAr: "متوسط سعر الشراء", isCostSensitive: true, defaultVisible: true },
    { key: "lastPurchasePrice", labelAr: "آخر سعر شراء", isCostSensitive: true, defaultVisible: false },
    { key: "lastPurchaseNetPrice", labelAr: "آخر شراء صافي", isCostSensitive: true, defaultVisible: false },
    { key: "expectedProfit", labelAr: "الربح التوقعي للوحدة", isCostSensitive: true, defaultVisible: false },
    { key: "joeStoreStatus", labelAr: "حالة Joe Store", defaultVisible: true },
  ],
  pos: [
    { key: "barcode", labelAr: "الباركود", defaultVisible: false },
    { key: "nameAr", labelAr: "اسم الصنف", defaultVisible: true },
    { key: "unitName", labelAr: "الوحدة", defaultVisible: true },
    { key: "availableQty", labelAr: "المتاح", defaultVisible: true },
    { key: "quantity", labelAr: "الكمية", defaultVisible: true },
    { key: "unitPrice", labelAr: "سعر البيع", defaultVisible: true },
    { key: "itemDiscount", labelAr: "الخصم", defaultVisible: false },
    { key: "lineSubtotal", labelAr: "الإجمالي", defaultVisible: true },
    { key: "lineFinal", labelAr: "النهائي", defaultVisible: true },
    { key: "unitCost", labelAr: "التكلفة", isCostSensitive: true, defaultVisible: false },
    { key: "lineProfit", labelAr: "الربح", isCostSensitive: true, defaultVisible: false },
  ],
  invoices: [
    { key: "invoiceNumber", labelAr: "رقم الفاتورة", defaultVisible: true },
    { key: "referenceNo", labelAr: "المرجع", defaultVisible: false },
    { key: "invoiceDate", labelAr: "التاريخ والوقت", defaultVisible: true },
    { key: "invoiceType", labelAr: "النوع", defaultVisible: true },
    { key: "accountName", labelAr: "الحساب", defaultVisible: true },
    { key: "paymentMode", labelAr: "السداد", defaultVisible: true },
    { key: "treasuryName", labelAr: "الخزينة", defaultVisible: false },
    { key: "subtotal", labelAr: "الإجمالي قبل الخصم", defaultVisible: true },
    { key: "discountAmount", labelAr: "الخصم", defaultVisible: true },
    { key: "extraChargeAmount", labelAr: "الإضافة", defaultVisible: true },
    { key: "total", labelAr: "النهائي", defaultVisible: true },
    { key: "totalCost", labelAr: "إجمالي التكلفة", isCostSensitive: true, defaultVisible: true },
    { key: "grossProfit", labelAr: "الربح", isCostSensitive: true, defaultVisible: true },
    { key: "cashierName", labelAr: "المستخدم", defaultVisible: false },
  ],
  accounts: [
    { key: "accountNumber", labelAr: "رقم الحساب", defaultVisible: true },
    { key: "code", labelAr: "الكود", defaultVisible: false },
    { key: "name", labelAr: "اسم الحساب", defaultVisible: true },
    { key: "accountType", labelAr: "الطبيعة", defaultVisible: true },
    { key: "classification", labelAr: "التصنيف", defaultVisible: true },
    { key: "phone", labelAr: "الموبايل", defaultVisible: true },
    { key: "address1", labelAr: "العنوان", defaultVisible: false },
    { key: "taxNumber", labelAr: "الرقم الضريبي", defaultVisible: false },
    { key: "currentBalance", labelAr: "الرصيد الحالي", defaultVisible: true },
  ],
};

export interface RoleTemplatePreset {
  key: string;
  labelAr: string;
  allowedPages: string[];
  allowedTabs: Record<string, string[]>;
  columnRules: Record<string, UserColumnRule>;
  actionPermissions: Record<string, boolean | number>;
  dataScope: UserDataScope;
}

export const ROLE_PRESETS: Record<string, RoleTemplatePreset> = {
  full_admin: {
    key: "full_admin",
    labelAr: "مدير نظام كامل (Full Admin)",
    allowedPages: SYSTEM_PAGES.map((p) => p.key),
    allowedTabs: Object.fromEntries(SYSTEM_PAGES.filter((p) => p.tabs).map((p) => [p.key, p.tabs!.map((t) => t.key)])),
    columnRules: {},
    actionPermissions: Object.fromEntries(
      ACTION_PERMISSIONS_CATALOG.map((a) => [a.key, a.type === "number" ? 100 : true])
    ),
    dataScope: {
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: false,
      own_shift_only: false,
      scan_only_mode: false,
      enforce_ip_allowlist: false,
    },
  },
  cashier: {
    key: "cashier",
    labelAr: "كاشير مكتب (مبيعات فقط بدون تكلفة)",
    allowedPages: ["dashboard", "pos", "quotes", "returns", "items", "accounts", "missing_items", "sales_scan", "invoices", "settings"],
    allowedTabs: {
      dashboard: ["kpis", "quick_ribbon"],
      pos: ["billing", "settings_bar"],
      items: ["grid"],
      accounts: ["customers"],
      sales_scan: ["shifts"],
      settings: ["user_prefs"],
    },
    columnRules: {
      items: { hidden: ["weightedAvgCost", "lastPurchasePrice", "lastPurchaseNetPrice", "expectedProfit", "wholesalePrice"], readonly: ["defaultSellPrice"] },
      pos: { hidden: ["unitCost", "lineProfit"], readonly: ["unitPrice"] },
      invoices: { hidden: ["totalCost", "grossProfit"], readonly: [] },
    },
    actionPermissions: {
      "pos.create": true,
      "pos.edit": false,
      "pos.delete": false,
      "pos.change_price": false,
      "pos.max_discount_pct": 10,
      "pos.allow_credit": false,
      "pos.allow_negative_stock": false,
      "pos.view_profit": false,
      "items.create": false,
      "items.edit": false,
      "items.edit_price": false,
      "items.edit_name": false,
      "items.edit_quantity": false,
      "items.edit_barcode": false,
      "items.delete": false,
      "items.view_cost": false,
      "items.print_barcode": true,
      "items.batch_price": false,
      "purchases.create": false,
      "purchases.delete": false,
      "returns.create": true,
      "quotes.create": true,
      "quotes.cancel_reserve": false,
      "stocktake.approve": false,
      "accounts.create_edit": true,
      "treasury.voucher": false,
      "shifts.manage": true,
      "scans.create": false,
      "missing.create_export": true,
      "invoices.export": false,
      "sync.manage": false,
      "backup.manage": false,
      "settings.manage": false,
    },
    dataScope: {
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: true,
      own_shift_only: true,
      scan_only_mode: false,
      enforce_ip_allowlist: false,
    },
  },
  salesman_scan: {
    key: "salesman_scan",
    labelAr: "بائع محل (Scan & كوميشن فقط)",
    allowedPages: ["dashboard", "sales_scan", "items", "missing_items", "settings"],
    allowedTabs: {
      dashboard: ["quick_ribbon"],
      sales_scan: ["scan", "commissions"],
      items: ["grid"],
      settings: ["user_prefs"],
    },
    columnRules: {
      items: { hidden: ["weightedAvgCost", "lastPurchasePrice", "lastPurchaseNetPrice", "expectedProfit", "wholesalePrice", "minSellPrice"], readonly: ["defaultSellPrice"] },
    },
    actionPermissions: {
      "pos.create": false,
      "items.edit_price": false,
      "items.edit_name": false,
      "items.edit_quantity": false,
      "items.edit_barcode": false,
      "items.view_cost": false,
      "scans.create": true,
      "missing.create_export": true,
    },
    dataScope: {
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: true,
      own_shift_only: true,
      scan_only_mode: true,
      enforce_ip_allowlist: false,
    },
  },
  accountant: {
    key: "accountant",
    labelAr: "محاسب ومحلل مالي",
    allowedPages: ["dashboard", "items", "item_intel", "pricing", "purchases", "returns", "stocktake", "accounts", "treasury", "invoices", "reports", "missing_items", "sync", "settings"],
    allowedTabs: {
      dashboard: ["kpis", "quick_ribbon", "alerts"],
      items: ["grid", "cost_columns", "valuation"],
      item_intel: ["decision", "cashflow", "ledger", "damage_history"],
      accounts: ["customers", "suppliers", "statement"],
      treasury: ["summary", "transactions", "vouchers", "recurring"],
      reports: ["daily", "sales_analysis", "inventory_value", "pnl", "cashflow_cogs"],
      settings: ["user_prefs"],
    },
    columnRules: {},
    actionPermissions: {
      "pos.create": true,
      "pos.edit": true,
      "pos.delete": false,
      "pos.change_price": true,
      "pos.max_discount_pct": 25,
      "pos.allow_credit": true,
      "pos.view_profit": true,
      "items.create": true,
      "items.edit": true,
      "items.edit_price": false,
      "items.edit_name": false,
      "items.edit_quantity": false,
      "items.edit_barcode": false,
      "items.delete": false,
      "items.view_cost": true,
      "items.print_barcode": true,
      "items.batch_price": true,
      "purchases.create": true,
      "purchases.delete": false,
      "returns.create": true,
      "quotes.create": true,
      "stocktake.approve": true,
      "accounts.create_edit": true,
      "treasury.voucher": true,
      "shifts.manage": true,
      "missing.create_export": true,
      "invoices.export": true,
      "sync.manage": true,
      "backup.manage": true,
      "settings.manage": false,
    },
    dataScope: {
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: false,
      own_shift_only: false,
      scan_only_mode: false,
      enforce_ip_allowlist: false,
    },
  },
  warehouse: {
    key: "warehouse",
    labelAr: "أمين مخزن وجرد ومشتريات",
    allowedPages: ["dashboard", "items", "purchases", "stocktake", "missing_items", "settings"],
    allowedTabs: {
      dashboard: ["quick_ribbon", "alerts"],
      items: ["grid"],
      stocktake: ["stocktake", "adjustments", "complaints"],
      settings: ["user_prefs"],
    },
    columnRules: {
      items: { hidden: ["expectedProfit"], readonly: [] },
    },
    actionPermissions: {
      "items.create": true,
      "items.edit": true,
      "items.edit_price": false,
      "items.edit_name": false,
      "items.edit_quantity": false,
      "items.edit_barcode": false,
      "items.view_cost": false,
      "items.print_barcode": true,
      "purchases.create": true,
      "stocktake.approve": true,
      "missing.create_export": true,
      "invoices.export": true,
    },
    dataScope: {
      warehouse_ids: "all",
      treasury_ids: "all",
      category_ids: "all",
      today_invoices_only: false,
      own_shift_only: false,
      scan_only_mode: false,
      enforce_ip_allowlist: false,
    },
  },
};
