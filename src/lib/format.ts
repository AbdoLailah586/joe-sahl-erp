import type { UserSettingsJson } from "@/db/schema";

const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export function toDigitLocale(str: string, mode: UserSettingsJson["number_format"] = "en"): string {
  if (mode === "ar") {
    return str.replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
  }
  return str;
}

export function formatCurrency(
  value: number | string | null | undefined,
  settings?: Partial<UserSettingsJson>,
  currencySymbol = "ج.م"
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const decimals = settings?.show_currency_decimals ?? true;
  const formatted = decimals
    ? safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : (Number.isInteger(safe)
        ? safe.toLocaleString("en-US")
        : safe.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
  return `${toDigitLocale(formatted, settings?.number_format || "en")} ${currencySymbol}`.trim();
}

export function formatQuantity(
  value: number | string | null | undefined,
  settings?: Partial<UserSettingsJson>
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const decimals = settings?.show_qty_decimals ?? false;
  const formatted = decimals
    ? safe.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })
    : (Number.isInteger(safe)
        ? safe.toLocaleString("en-US")
        : safe.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 3 }));
  return toDigitLocale(formatted, settings?.number_format || "en");
}

export function formatNumber(
  value: number | string | null | undefined,
  settings?: Partial<UserSettingsJson>,
  maxDigits = 2
): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = safe.toLocaleString("en-US", { maximumFractionDigits: maxDigits });
  return toDigitLocale(formatted, settings?.number_format || "en");
}

export function formatDateTimeAr(value: string | Date | null | undefined, settings?: Partial<UserSettingsJson>): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const s = d.toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return toDigitLocale(s, settings?.number_format || "en");
}

export function formatDateOnly(value: string | Date | null | undefined, settings?: Partial<UserSettingsJson>): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const s = d.toISOString().slice(0, 10);
  return toDigitLocale(s, settings?.number_format || "en");
}

const CATEGORY_AR_MAP: Record<string, string> = {
  photography_mics: "مايكات تصوير",
  car_accessories: "إكسسوارات سيارات",
  smart_rings: "خواتم ذكية",
  smart_watches: "ساعات ذكية",
  power_banks: "باور بانك",
  chargers: "شواحن",
  cables: "كابلات",
  headphones: "سماعات",
  earphones: "سماعات أذن",
  speakers: "سبيكر",
  cases: "جرابات",
  covers: "جرابات",
  screen_protectors: "اسكرينات",
  holders: "حوامل",
  stands: "ستاندات",
  memory_cards: "كروت ميموري",
  flash_drives: "فلاشات",
  adapters: "تحويلات ومشتركات",
  straps_bands: "أساور واسترابات ساعات",
  trackers: "أجهزة تتبع ذكية",
  car_chargers: "شواحن سيارات",
  stylus_pens: "أقلام لمس ذكية",
  printers: "طابعات ميني وملصقات",
  smart_cameras: "كاميرات مراقبة ذكية",
  fans_lighting: "مراوح وإضاءة",
  retro_radios: "راديو كلاسيك ريترو",
  incense_burners: "مباخر ذكية وإلكترونية",
  gaming: "جيمنج",
  accessories: "إكسسوارات",
};

/** Maps imported Joe Store English category slugs cleanly to Arabic display names. */
export function formatCategoryLabel(raw: string | null | undefined): string {
  const val = (raw || "").trim();
  if (!val) return "عام";
  const mapped = CATEGORY_AR_MAP[val.toLowerCase()];
  if (mapped) return mapped;
  return val.replace(/_/g, " ");
}
