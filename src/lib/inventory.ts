export type InventoryProduct = {
  id: string;
  productName: string;
  sku: string;
  category: string;
  currentStock: number;
  minStock: number;
  unitsSold: number;
  unitsSampled: number;
};

export function mapInventoryDoc(
  id: string,
  data: Record<string, unknown>
): InventoryProduct {
  return {
    id,
    productName: String(data.productName ?? ""),
    sku: String(data.sku ?? ""),
    category: String(data.category ?? ""),
    currentStock: Number(data.currentStock ?? 0),
    minStock: Number(data.minStock ?? 0),
    unitsSold: Number(data.unitsSold ?? 0),
    unitsSampled: Number(data.unitsSampled ?? 0),
  };
}
