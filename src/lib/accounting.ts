export interface InvoiceLineInput {
  itemId: string;
  quantity: number;
  unitPrice: number;
  itemDiscountType: "fixed" | "percent";
  itemDiscountValue: number;
  unitCostSnapshot?: number;
}

export interface InvoiceHeaderCalcInput {
  lines: InvoiceLineInput[];
  discountType: "fixed" | "percent";
  discountValue: number;
  roundingDiscount: number;
  extraChargeType: "fixed" | "percent";
  extraChargeValue: number;
  taxRatePct: number;
}

export interface ComputedInvoiceLine extends InvoiceLineInput {
  lineOrder: number;
  itemDiscountAmount: number;
  lineSubtotal: number;
  allocatedInvoiceDiscount: number;
  allocatedInvoiceExtra: number;
  lineFinal: number;
  unitCostSnapshot: number;
  lineTotalCost: number;
  lineProfit: number;
}

export interface ComputedInvoiceTotals {
  lines: ComputedInvoiceLine[];
  subtotal: number;
  discountAmount: number;
  roundingDiscount: number;
  extraChargeAmount: number;
  taxAmount: number;
  total: number;
  totalCost: number;
  grossProfit: number;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/**
 * Computes Weighted Average Cost after a purchase / positive addition (Video 13).
 * Sales do NOT alter weighted average cost.
 */
export function computeWeightedAvgCost(params: {
  currentQty: number;
  currentAvgCost: number;
  addedQty: number;
  addedNetUnitCost: number;
}): number {
  const { currentQty, currentAvgCost, addedQty, addedNetUnitCost } = params;
  if (addedQty <= 0) return round4(currentAvgCost);
  const safeOldQty = Math.max(0, currentQty);
  const totalQty = safeOldQty + addedQty;
  if (totalQty <= 0) return round4(addedNetUnitCost);
  const oldVal = safeOldQty * Math.max(0, currentAvgCost);
  const newVal = addedQty * Math.max(0, addedNetUnitCost);
  return round4((oldVal + newVal) / totalQty);
}

/**
 * Computes full invoice totals & proportionally allocates invoice-level discount and extra charge
 * across line items, matching Sahl Video 4, 6, 7 reports exactly.
 */
export function computeInvoiceTotals(input: InvoiceHeaderCalcInput): ComputedInvoiceTotals {
  const preLines = input.lines.map((l, idx) => {
    const qty = Math.max(0, Number(l.quantity) || 0);
    const price = Math.max(0, Number(l.unitPrice) || 0);
    const gross = round2(qty * price);
    const rawDisc =
      l.itemDiscountType === "percent"
        ? round2((gross * Math.min(100, Math.max(0, l.itemDiscountValue || 0))) / 100)
        : round2(Math.min(gross, Math.max(0, l.itemDiscountValue || 0)));
    const lineSubtotal = round2(Math.max(0, gross - rawDisc));
    const unitCost = Math.max(0, Number(l.unitCostSnapshot) || 0);
    const lineTotalCost = round2(qty * unitCost);
    return {
      ...l,
      quantity: qty,
      unitPrice: price,
      lineOrder: idx + 1,
      itemDiscountAmount: rawDisc,
      lineSubtotal,
      unitCostSnapshot: unitCost,
      lineTotalCost,
    };
  });

  const subtotal = round2(preLines.reduce((sum, l) => sum + l.lineSubtotal, 0));
  const discountAmount =
    input.discountType === "percent"
      ? round2((subtotal * Math.min(100, Math.max(0, input.discountValue || 0))) / 100)
      : round2(Math.min(subtotal, Math.max(0, input.discountValue || 0)));

  const roundingDiscount = round2(Math.max(0, input.roundingDiscount || 0));
  const totalInvDiscount = round2(Math.min(subtotal, discountAmount + roundingDiscount));

  const extraChargeAmount =
    input.extraChargeType === "percent"
      ? round2((subtotal * Math.max(0, input.extraChargeValue || 0)) / 100)
      : round2(Math.max(0, input.extraChargeValue || 0));

  const preTaxTotal = round2(Math.max(0, subtotal - totalInvDiscount + extraChargeAmount));
  const taxAmount = input.taxRatePct > 0 ? round2((preTaxTotal * input.taxRatePct) / 100) : 0;
  const total = round2(preTaxTotal + taxAmount);

  // Allocate invoice-level discounts and extras proportionally across lines
  let remDisc = totalInvDiscount;
  let remExtra = extraChargeAmount;
  const lines: ComputedInvoiceLine[] = preLines.map((l, idx) => {
    const isLast = idx === preLines.length - 1;
    const share = subtotal > 0 ? l.lineSubtotal / subtotal : 0;
    const allocDisc = isLast ? round2(remDisc) : round2(totalInvDiscount * share);
    const allocExtra = isLast ? round2(remExtra) : round2(extraChargeAmount * share);
    remDisc = round2(remDisc - allocDisc);
    remExtra = round2(remExtra - allocExtra);

    const lineFinal = round2(Math.max(0, l.lineSubtotal - allocDisc + allocExtra));
    const lineProfit = round2(lineFinal - l.lineTotalCost);

    return {
      ...l,
      allocatedInvoiceDiscount: allocDisc,
      allocatedInvoiceExtra: allocExtra,
      lineFinal,
      lineProfit,
    };
  });

  const totalCost = round2(lines.reduce((s, l) => s + l.lineTotalCost, 0));
  const grossProfit = round2(preTaxTotal - totalCost);

  return {
    lines,
    subtotal,
    discountAmount,
    roundingDiscount,
    extraChargeAmount,
    taxAmount,
    total,
    totalCost,
    grossProfit,
  };
}

/**
 * Smart Promotion & Break-Even Simulator (Voice 1):
 * Example: Bought 100 units costing 1000. Sold 20 units returning 1000 -> capital recovered 100%.
 * Calculates projected revenue, margin vs unrecovered capital, and minimum non-loss unit price.
 */
export function simulatePromoOffer(params: {
  totalBatchCost: number;
  revenueAlreadyCollected: number;
  remainingQty: number;
  regularUnitPrice: number;
  proposedDiscountPct: number;
  allocatedOverheadCost?: number;
}) {
  const {
    totalBatchCost,
    revenueAlreadyCollected,
    remainingQty,
    regularUnitPrice,
    proposedDiscountPct,
    allocatedOverheadCost = 0,
  } = params;

  const totalCommitted = round2(totalBatchCost + allocatedOverheadCost);
  const unrecoveredCapital = round2(Math.max(0, totalCommitted - revenueAlreadyCollected));
  const recoveryPct = totalCommitted > 0 ? round2(Math.min(100, (revenueAlreadyCollected / totalCommitted) * 100)) : 100;
  const isBreakEvenReached = revenueAlreadyCollected >= totalCommitted;

  const safeDiscount = Math.min(99, Math.max(0, proposedDiscountPct));
  const promoUnitPrice = round2(regularUnitPrice * (1 - safeDiscount / 100));
  const projectedPromoRevenue = round2(Math.max(0, remainingQty) * promoUnitPrice);
  const netOutcomeAfterPromo = round2(revenueAlreadyCollected + projectedPromoRevenue - totalCommitted);
  const minSafeUnitPrice = remainingQty > 0 ? round2(unrecoveredCapital / remainingQty) : 0;

  return {
    totalCommitted,
    unrecoveredCapital,
    recoveryPct,
    isBreakEvenReached,
    promoUnitPrice,
    projectedPromoRevenue,
    netOutcomeAfterPromo,
    minSafeUnitPrice,
    isLossFree: projectedPromoRevenue >= unrecoveredCapital,
  };
}
