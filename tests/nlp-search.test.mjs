import test from "node:test";
import assert from "node:assert/strict";
import {
  searchErpItems,
  smartErpTextMatches,
  convertArToEnLayout,
  convertEnToArLayout,
  minEditDistance,
} from "../src/lib/nlp-search/index.ts";

const sampleErpItems = [
  {
    id: "itm-1",
    itemNumber: 101,
    code: "ORA-630",
    barcode: "200100000630",
    nameAr: "سماعة أذن لاسلكية أورايمو SpaceBuds",
    nameEn: "Oraimo SpaceBuds Wireless Earbuds",
    categoryId: "cat-audio",
    categoryName: "صوتيات وسماعات",
    defaultSellPrice: 1200,
    quantity: 10,
    isActive: true,
  },
  {
    id: "itm-2",
    itemNumber: 102,
    code: "ANK-25",
    barcode: "200100000025",
    nameAr: "شاحن أنكر 25 واط سريع",
    nameEn: "Anker 25W Fast Charger",
    categoryId: "cat-chargers",
    categoryName: "شواحن",
    defaultSellPrice: 450,
    quantity: 6,
    isActive: true,
  },
  {
    id: "itm-3",
    itemNumber: 103,
    code: "JR-CBL",
    barcode: "200100000999",
    nameAr: "كابل شحن جوي روم Type-C",
    nameEn: "Joyroom Type-C Charging Cable",
    categoryId: "cat-cables",
    categoryName: "كابلات",
    defaultSellPrice: 180,
    quantity: 25,
    isActive: true,
  },
  {
    id: "itm-4",
    itemNumber: 104,
    code: "CASE-15",
    barcode: "200100000115",
    nameAr: "جراب حماية شفاف ايفون 15",
    nameEn: "Clear iPhone 15 Case",
    categoryId: "cat-cases",
    categoryName: "جرابات",
    defaultSellPrice: 150,
    quantity: 12,
    isActive: true,
  },
];

test("ERP NLP engine recovers wrong Arabic/English keyboard layout", () => {
  assert.equal(convertArToEnLayout("خقش"), "ora");
  assert.equal(convertArToEnLayout("خقشهةخ"), "oraimo");
  assert.equal(convertEnToArLayout("ahpk"), "شاحن");

  assert.equal(searchErpItems(sampleErpItems, "خقشهةخ").results[0]?.item.id, "itm-1");
  assert.equal(searchErpItems(sampleErpItems, "خقش").results[0]?.item.id, "itm-1");
  assert.equal(searchErpItems(sampleErpItems, "خقهةخ").results[0]?.item.id, "itm-1");
  assert.equal(searchErpItems(sampleErpItems, "ahpk").results[0]?.item.id, "itm-2");
  assert.equal(searchErpItems(sampleErpItems, "ؤشلامث").results[0]?.item.id, "itm-3");
  assert.equal(searchErpItems(sampleErpItems, "شاحن شىنثق").results[0]?.item.id, "itm-2");
});

test("ERP NLP engine preserves exact barcode/code/itemNumber priority & handles typos/synonyms", () => {
  assert.equal(searchErpItems(sampleErpItems, "200100000999").results[0]?.item.id, "itm-3");
  assert.equal(searchErpItems(sampleErpItems, "ORA-630").results[0]?.item.id, "itm-1");
  assert.equal(searchErpItems(sampleErpItems, "104").results[0]?.item.id, "itm-4");
  assert.equal(searchErpItems(sampleErpItems, "orimo earbuds").results[0]?.item.id, "itm-1");
  assert.equal(searchErpItems(sampleErpItems, "اسكرينه").total_hits, 0);
  assert.equal(searchErpItems(sampleErpItems, "كفر ايفون 15").results[0]?.item.id, "itm-4");
  assert.equal(minEditDistance("intention", "execution", 1, 1, 2, false).distance, 8);
});

test("smartErpTextMatches supports Arabic hamza variants and wrong layout on accounts/invoices", () => {
  assert.equal(smartErpTextMatches("احمد", "105 أحمد حسن 01001234567"), true);
  assert.equal(smartErpTextMatches("slhum", "فاتورة سماعة"), true);
});
