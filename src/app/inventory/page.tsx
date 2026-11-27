"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  onSnapshot,
  serverTimestamp,
  doc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";
import {
  initializeStockMovementBaseline,
  STOCK_MOVEMENT_COLLECTION,
} from "@/lib/stockMovementTracking";

type Product = {
  id: string;
  productName: string;
  sku: string;
  hsnCode?: string;
  category: string;
  currentStock: number;
  minStock: number;
  unitsSold: number;
  unitsSampled: number;
};

export default function InventoryPage() {
  const [productName, setProductName] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [sku, setSku] = useState("");
  const [hsnCode, setHsnCode] = useState("");
  const [category, setCategory] = useState("");
  const [currentStock, setCurrentStock] = useState("");
  const [minStock, setMinStock] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
  const unsubscribe = onSnapshot(
    collection(db, "inventory"),
    (snapshot) => {
      const productList: Product[] = snapshot.docs.map((doc) => ({
        id: doc.id,
        hsnCode: String(doc.data().hsnCode ?? doc.data().hsn ?? ""),
        ...doc.data(),
      })) as Product[];

      setProducts(productList);
    }
  );

  return () => unsubscribe();
}, []);

  function resetForm() {
    setProductName("");
    setSku("");
    setHsnCode("");
    setCategory("");
    setCurrentStock("");
    setMinStock("");
    setEditingId(null);
  }

  async function addProduct() {
    if (!productName || !sku) {
      alert("Product name and SKU are required.");
      return;
    }

    try {
      const productRef = await addDoc(collection(db, "inventory"), {
        productName: productName.trim(),
        sku: sku.trim(),
        hsnCode: hsnCode.trim(),
        category: category.trim(),
        currentStock: Number(currentStock) || 0,
        minStock: Number(minStock) || 0,
        unitsSold: 0,
        unitsSampled: 0,
        createdAt: serverTimestamp(),
      });

      await initializeStockMovementBaseline({
        productId: productRef.id,
        productName: productName.trim(),
        startingStock: Number(currentStock) || 0,
      });

      alert("Product added successfully!");
      resetForm();
    } catch (error) {
      console.error("Error adding product:", error);
      alert("Could not add product.");
    }
  }

  async function deleteProduct(id: string) {
  const confirmed = window.confirm(
    "Are you sure you want to delete this product?"
  );

  if (!confirmed) return;

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, "inventory", id));
    batch.delete(doc(db, STOCK_MOVEMENT_COLLECTION, id));
    await batch.commit();

    if (editingId === id) {
      resetForm();
    }
  } catch (error) {
    console.error("Error deleting product:", error);
    alert("Could not delete product.");
  }
}

function startEditing(product: Product) {
  setEditingId(product.id);

  setProductName(product.productName);
  setSku(product.sku);
  setHsnCode(product.hsnCode || "");
  setCategory(product.category);
  setCurrentStock(String(product.currentStock));
  setMinStock(String(product.minStock));
}

async function updateProduct() {
  if (!editingId) return;

  try {
    const productRef = doc(db, "inventory", editingId);

    await updateDoc(productRef, {
      productName: productName.trim(),
      sku: sku.trim(),
      hsnCode: hsnCode.trim(),
      category: category.trim(),
      currentStock: Number(currentStock) || 0,
      minStock: Number(minStock) || 0,
      updatedAt: serverTimestamp(),
    });

    setProducts((prev) =>
      prev.map((product) =>
        product.id === editingId
          ? {
              ...product,
              productName: productName.trim(),
              sku: sku.trim(),
              hsnCode: hsnCode.trim(),
              category: category.trim(),
              currentStock: Number(currentStock) || 0,
              minStock: Number(minStock) || 0,
            }
          : product
      )
    );

    resetForm();
    alert("Product updated successfully!");
  } catch (error) {
    console.error("Error updating product:", error);
    alert("Could not update product.");
  }
}

async function handleExport() {
  try {
    await exportToGoogleSheets("Inventory", products);

    alert("Inventory exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export inventory.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Inventory");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const productRef = doc(db, "inventory", row.id);

      await updateDoc(productRef, {
        productName: String(row.productName ?? ""),
        sku: String(row.sku ?? ""),
        hsnCode: String(row.hsnCode ?? row.hsn ?? ""),
        category: String(row.category ?? ""),
        currentStock: Number(row.currentStock ?? 0),
        minStock: Number(row.minStock ?? 0),
        unitsSold: Number(row.unitsSold ?? 0),
        unitsSampled: Number(row.unitsSampled ?? 0),
        updatedAt: serverTimestamp(),
      });

      updated++;
    }

    alert(`${updated} products imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import from Google Sheets.");
  }
}

  return (
    <div>
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">Inventory</h1>

    <p className="mt-1 text-gray-500">
      Manage products and stock levels.
    </p>
  </div>

  <div className="flex gap-3">
  <button
    onClick={handleImport}
    className="rounded-xl border border-indigo-600 bg-white px-4 py-2 text-sm font-medium text-indigo-600 transition hover:bg-indigo-50"
  >
    Import Changes
  </button>

  <button
    onClick={handleExport}
    className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
  >
    Export to Google Sheets
  </button>
</div>
</div>

      <div className="mt-8 max-w-xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Add Product</h2>

        <div className="mt-5 space-y-4">
          <input
            type="text"
            placeholder="Product Name"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="SKU"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="HSN Code (Optional)"
            value={hsnCode}
            onChange={(e) => setHsnCode(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            placeholder="Current Stock"
            value={currentStock}
            onChange={(e) => setCurrentStock(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            placeholder="Minimum Stock"
            value={minStock}
            onChange={(e) => setMinStock(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />

          <button
            onClick={editingId ? updateProduct : addProduct}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Product"}
          </button>
        </div>
      </div>

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">

  <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
    <h2 className="font-semibold">
      Inventory Database
    </h2>

    <span className="text-sm text-gray-500">
      {products.length} {products.length === 1 ? "item" : "items"}
    </span>
  </div>

  <div className="overflow-x-auto">
    <table className="min-w-full text-sm">
      <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-500">
        <tr>
          <th className="px-6 py-3">Product</th>
          <th className="px-6 py-3">SKU</th>
          <th className="px-6 py-3">HSN Code</th>
          <th className="px-6 py-3">Category</th>
          <th className="px-6 py-3">Stock</th>
          <th className="px-6 py-3">Minimum</th>
          <th className="px-6 py-3">Status</th>
          <th className="px-6 py-3">Actions</th>
        </tr>
      </thead>

      <tbody>
        {products.map((product) => {
          const isLowStock =
            product.currentStock <= product.minStock;

          return (
            <tr
              key={product.id}
              className="border-t border-gray-100"
            >
              <td className="px-6 py-4 font-medium">
                {product.productName}
              </td>

              <td className="px-6 py-4">{product.sku}</td>

              <td className="px-6 py-4">{product.hsnCode || "—"}</td>

              <td className="px-6 py-4">
                {product.category || "—"}
              </td>

              <td className="px-6 py-4">
                {product.currentStock}
              </td>

              <td className="px-6 py-4">
                {product.minStock}
              </td>

              <td className="px-6 py-4">
                <span
                  className={`rounded-full px-2 py-1 text-xs font-medium ${
                    isLowStock
                      ? "bg-red-100 text-red-700"
                      : "bg-green-100 text-green-700"
                  }`}
                >
                  {isLowStock ? "Low Stock" : "In Stock"}
                </span>
              </td>

                <td className="px-6 py-4">
                  <div className="flex gap-3">
                    <button
                      onClick={() => startEditing(product)}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800"
                    >
                      Edit
                    </button>
                
                    <button
                      onClick={() => deleteProduct(product.id)}
                      className="text-sm font-medium text-red-600 hover:text-red-800"
                    >
                      Delete
                    </button>
                  </div>
                </td>                  
              
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
</div>
    </div>
  );
}