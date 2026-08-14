export type InventoryProduct = {
  id: string;
  productName: string;
  sku: string;
  category: string;
  currentStock: number;
  minStock: number;
  unitsSold: number;
  unitsSampled: number;
  hsnCode?: string;
  gstRate?: number;
};

export function mapInventoryDoc(
  id: string,
  data: Record<string, unknown>
): InventoryProduct {
  const gstRateVal = data.gstRate !== undefined ? Number(data.gstRate) : (data.taxRate !== undefined ? Number(data.taxRate) : undefined);
  return {
    id,
    productName: String(data.productName ?? ""),
    sku: String(data.sku ?? ""),
    category: String(data.category ?? ""),
    currentStock: Number(data.currentStock ?? 0),
    minStock: Number(data.minStock ?? 0),
    unitsSold: Number(data.unitsSold ?? 0),
    unitsSampled: Number(data.unitsSampled ?? 0),
    hsnCode: String(data.hsnCode ?? data.hsn ?? ""),
    gstRate: Number.isFinite(gstRateVal) ? gstRateVal : undefined,
  };
}

export function normalizeProductName(name: string): string {
  return name.trim().toLowerCase();
}

export function productNamesMatch(
  productNameA: string,
  productNameB: string
): boolean {
  return (
    normalizeProductName(productNameA) === normalizeProductName(productNameB)
  );
}

export function findInventoryProductInList(
  products: InventoryProduct[],
  productName: string
): InventoryProduct {
  const normalized = normalizeProductName(productName);

  if (!normalized) {
    throw new Error("Product name is required.");
  }

  const matches = products.filter(
    (product) => normalizeProductName(product.productName) === normalized
  );

  if (matches.length === 0) {
    throw new Error(
      `Product "${productName.trim()}" was not found in Inventory.`
    );
  }

  if (matches.length > 1) {
    throw new Error(
      `Multiple inventory records found for "${productName.trim()}".`
    );
  }

  return matches[0];
}
