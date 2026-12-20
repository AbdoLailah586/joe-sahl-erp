/** Universal Bilingual NLP Search Engine for Joe Sahl ERP (Lectures 1-8 + Bidirectional Keyboard Layout Recovery). */

export * from './schema';
export * from './preprocessing';
export * from './bilingualLexicon';
export * from './keyboardLayout';
export * from './editDistance';
export * from './intentParser';
export * from './layer1Bilingual';
export * from './cooccurrenceLsa';
export * from './classifier';
export * from './engine';

import { getOrBuildSearchEngine, type SearchOptions, type StoreSearchEngine } from './engine';
import { recoverKeyboardLayoutQuery } from './keyboardLayout';
import { normalizeText } from './preprocessing';
import type { CatalogProduct, SearchResponse } from './schema';

export interface SearchableErpItem {
  id: string;
  itemNumber?: number | string | null;
  code?: string | null;
  barcode?: string | null;
  nameAr: string;
  nameEn?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  brand?: string | null;
  specsText?: string | null;
  defaultSellPrice?: number | string | null;
  defaultDiscountPct?: number | string | null;
  quantity?: number | string | null;
  isActive?: boolean;
  joeStoreProductId?: string | null;
}

export function erpItemToCatalog(it: SearchableErpItem): CatalogProduct {
  const price = Number(it.defaultSellPrice ?? 0);
  const disc = Number(it.defaultDiscountPct ?? 0);
  const qty = Number(it.quantity ?? 0);
  const codes: string[] = [it.id];
  if (it.itemNumber !== null && it.itemNumber !== undefined && it.itemNumber !== '') {
    codes.push(String(it.itemNumber));
  }
  if (it.code) codes.push(it.code);
  if (it.barcode) codes.push(it.barcode);
  if (it.joeStoreProductId) codes.push(it.joeStoreProductId);

  return {
    id: it.id,
    item_type: 'product',
    name_raw: it.nameAr || it.nameEn || it.id,
    name_ar: it.nameAr || '',
    name_en: it.nameEn || '',
    category_id: it.categoryId || 'general',
    category_ar: it.categoryName || '',
    brand: it.brand || '',
    description_ar: it.specsText || '',
    description_en: '',
    codes,
    attributes: {
      item_number: it.itemNumber ?? '',
      code: it.code || '',
      barcode: it.barcode || '',
      specs: it.specsText || '',
    },
    price: Number.isFinite(price) ? price : 0,
    is_on_offer: disc > 0,
    discount_percent: Number.isFinite(disc) ? disc : 0,
    in_stock: it.isActive !== false && qty > 0,
    stock: Number.isFinite(qty) ? qty : 0,
  };
}

function buildItemsSignature(items: SearchableErpItem[]): string {
  const len = items.length;
  if (len === 0) return '0';
  const f = items[0];
  const m = items[Math.floor(len / 2)];
  const l = items[len - 1];
  return `${len}:${f?.id}:${f?.nameAr}:${f?.barcode}:${m?.id}:${m?.nameAr}:${l?.id}:${l?.nameAr}:${l?.barcode}`;
}

export function getErpSearchEngine<T extends SearchableErpItem>(items: T[]): StoreSearchEngine<T> {
  return getOrBuildSearchEngine<T>(
    'joe-sahl-erp',
    items,
    buildItemsSignature(items),
    erpItemToCatalog,
  );
}

/**
 * Smart NLP item search tuned for ERP POS / items table / stocktake / pricing / sales-scan:
 * - Bidirectional Arabic <-> English keyboard layout recovery ('خقشهةخ', 'خقش', '[vhf', 'slhum', ...)
 * - Exact barcode / itemNumber / code / SKU match guaranteed #1
 * - Arabic/English normalization, bilingual synonym bridge, MED DP spell correction, TF-IDF + char n-grams + co-occurrence + ML category boost
 * - Intent price/offer hard filters disabled by default so ERP item names with numbers/words always stay searchable
 */
export function searchErpItems<T extends SearchableErpItem>(
  items: T[],
  query: string,
  options: SearchOptions = {},
): SearchResponse<T> {
  const engine = getErpSearchEngine(items);
  return engine.search(query, {
    adminMode: true,
    disableIntentFilters: true,
    ...options,
  });
}

/**
 * Smart normalization + keyboard-layout-aware matcher for ERP accounts, invoices, treasury logs, and short lists.
 */
export function buildTextVocabContext(texts: string[]): {
  vocabCounts: Map<string, number>;
  titleCatVocab: Set<string>;
} {
  const vocabCounts = new Map<string, number>();
  const titleCatVocab = new Set<string>();
  for (const t of texts) {
    for (const w of normalizeText(t).split(/\s+/)) {
      if (!w) continue;
      vocabCounts.set(w, (vocabCounts.get(w) || 0) + 1);
      titleCatVocab.add(w);
    }
  }
  return { vocabCounts, titleCatVocab };
}

export function smartErpTextMatches(
  query: string,
  text: string,
  vocabCtx?: { vocabCounts: Map<string, number>; titleCatVocab: Set<string> },
): boolean {
  const rawQ = (query || '').trim();
  if (!rawQ) return true;
  const hayNorm = normalizeText(text);
  const qNorm = normalizeText(rawQ);
  if (qNorm && hayNorm.includes(qNorm)) return true;

  const ctx = vocabCtx ?? buildTextVocabContext([text]);
  const { query: recovered } = recoverKeyboardLayoutQuery(rawQ, {
    vocabCounts: ctx.vocabCounts,
    titleCatVocab: ctx.titleCatVocab,
  });
  const recNorm = normalizeText(recovered);
  if (recNorm && hayNorm.includes(recNorm)) return true;

  const recTokens = recNorm.split(/\s+/).filter(Boolean);
  return recTokens.length > 0 && recTokens.every((t) => hayNorm.includes(t));
}
