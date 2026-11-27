export const PURCHASE_UNITS = [
  "No Unit",
  "g",
  "kg",
  "ml",
  "L",
  "mg",
  "mm",
  "cm",
  "m",
  "pcs",
  "pack",
  "box",
  "carton",
  "bottle",
  "can",
  "crate",
  "dozen",
] as const;

export type PurchaseUnit = (typeof PURCHASE_UNITS)[number];

export function normalizePurchaseUnit(value: unknown): string {
  const raw = String(value ?? "").trim();

  if (!raw || raw.toLowerCase() === "no unit") {
    return "No Unit";
  }

  const match = PURCHASE_UNITS.find(
    (unit) => unit.toLowerCase() === raw.toLowerCase()
  );

  return match ?? "No Unit";
}

export function formatQuantityWithUnit(
  quantity: number,
  unit?: unknown
): string {
  const normalizedUnit = normalizePurchaseUnit(unit);
  const qty = Number(quantity) || 0;

  if (normalizedUnit === "No Unit") {
    return String(qty);
  }

  return `${qty} ${normalizedUnit}`;
}
