/**
 * Shared 3-tier pricing calculation engine (Satuan, Paket Kelipatan & Per Dus).
 * Pure zero-dependency CommonJS module usable by both Node backend and Vite frontend.
 */

function toSafeNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function roundMoney(val) {
  return Math.round((toSafeNumber(val, 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Determine whether a product has valid optional box (per-dus) pricing configured.
 */
function hasBoxPricing(product) {
  if (!product) return false;
  const pcsPerBox = Math.floor(toSafeNumber(product.pcs_per_box, 0));
  const boxPrice = toSafeNumber(product.box_price, 0);
  return pcsPerBox >= 2 && boxPrice > 0;
}

/**
 * Build the ordered tier list for a product:
 * 1. Box / Dus tier (highest priority when valid; overrides any custom package with the same min_qty)
 * 2. Remaining custom package tiers sorted by min_qty descending
 */
function getOrderedTiers(product) {
  if (!product) return [];

  const ordered = [];
  const boxValid = hasBoxPricing(product);
  const pcsPerBox = boxValid ? Math.floor(toSafeNumber(product.pcs_per_box, 0)) : null;
  const boxPrice = boxValid ? roundMoney(toSafeNumber(product.box_price, 0)) : null;

  if (boxValid) {
    ordered.push({
      tier_label: `Dus (${pcsPerBox})`,
      min_qty: pcsPerBox,
      bundle_price: boxPrice,
      isBox: true,
    });
  }

  const rawTiers = Array.isArray(product.price_tiers)
    ? product.price_tiers
    : Array.isArray(product.tiers)
      ? product.tiers
      : [];

  const seenMinQty = new Set();
  if (boxValid) seenMinQty.add(pcsPerBox);

  const customTiers = [];
  for (const t of rawTiers) {
    if (!t) continue;
    const minQty = Math.floor(toSafeNumber(t.min_qty, 0));
    const bundlePrice = toSafeNumber(t.bundle_price, NaN);
    if (minQty < 2 || !Number.isFinite(bundlePrice) || bundlePrice < 0) continue;
    if (seenMinQty.has(minQty)) continue;
    seenMinQty.add(minQty);
    customTiers.push({
      tier_label: String(t.tier_label || `Paket ${minQty}`).trim() || `Paket ${minQty}`,
      min_qty: minQty,
      bundle_price: roundMoney(bundlePrice),
      isBox: false,
    });
  }

  customTiers.sort((a, b) => b.min_qty - a.min_qty);
  return ordered.concat(customTiers);
}

/**
 * Calculate tiered + box pricing for a given quantity in base units (pcs).
 * @param {number} totalQtyPcs
 * @param {object} product - { selling_price, pcs_per_box, box_price, price_tiers }
 * @returns {{
 *   finalSubtotal: number,
 *   normalTotal: number,
 *   discountAmount: number,
 *   pricingNote: string,
 *   breakdown: Array<{ label: string, count: number, unitQty: number, price: number, lineTotal: number, isBox: boolean, isUnit: boolean }>,
 *   boxCount: number,
 *   remainderQty: number
 * }}
 */
function calculateItemPricing(totalQtyPcs, product = {}) {
  const qty = Math.max(0, Math.floor(toSafeNumber(totalQtyPcs, 0)));
  const unitPrice = Math.max(0, roundMoney(toSafeNumber(product.selling_price ?? product.unit_price, 0)));

  if (qty <= 0) {
    return {
      finalSubtotal: 0,
      normalTotal: 0,
      discountAmount: 0,
      pricingNote: '',
      breakdown: [],
      boxCount: 0,
      remainderQty: 0,
    };
  }

  const orderedTiers = getOrderedTiers(product);
  let remaining = qty;
  let boxCount = 0;
  const breakdown = [];

  for (const tier of orderedTiers) {
    const count = Math.floor(remaining / tier.min_qty);
    if (count > 0) {
      const lineTotal = roundMoney(count * tier.bundle_price);
      breakdown.push({
        label: tier.tier_label,
        count,
        unitQty: tier.min_qty,
        price: tier.bundle_price,
        lineTotal,
        isBox: Boolean(tier.isBox),
        isUnit: false,
      });
      if (tier.isBox) boxCount += count;
      remaining = remaining % tier.min_qty;
    }
  }

  if (remaining > 0) {
    const lineTotal = roundMoney(remaining * unitPrice);
    breakdown.push({
      label: 'Satuan',
      count: remaining,
      unitQty: 1,
      price: unitPrice,
      lineTotal,
      isBox: false,
      isUnit: true,
    });
  }

  const finalSubtotal = roundMoney(breakdown.reduce((sum, b) => sum + b.lineTotal, 0));
  const normalTotal = roundMoney(qty * unitPrice);
  const discountAmount = Math.max(0, roundMoney(normalTotal - finalSubtotal));
  const pricingNote = breakdown.map((b) => `${b.count}x ${b.label}`).join(' + ');

  return {
    finalSubtotal,
    normalTotal,
    discountAmount,
    pricingNote,
    breakdown,
    boxCount,
    remainderQty: remaining,
  };
}

module.exports = {
  hasBoxPricing,
  getOrderedTiers,
  calculateItemPricing,
};
