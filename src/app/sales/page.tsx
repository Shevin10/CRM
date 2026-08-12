"use client";

import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";

import { useUserRole } from "@/hooks/useUserRole";
import { db, auth } from "@/lib/firebase";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import { mapInventoryDoc, type InventoryProduct } from "@/lib/inventory";
import { downloadSalePdf } from "@/lib/salePdf";

type Retailer = {
  id: string;
  storeName: string;
};

type Sale = {
  id: string;
  retailer: string;
  product: string;
  productId?: string;
  quantity: number;
  previousStock?: number;
  saleDate: string;
  status: string;
  notes: string;
  inventoryAdjusted?: boolean;
};

const SALE_DEDUCT_STATUS = "Completed";

function shouldDeductSaleStock(status: string, quantity: number) {
  return status === SALE_DEDUCT_STATUS && quantity > 0;
}

export default function SalesPage() {
  const { canCreateSales, canModifySales, loading: roleLoading } =
    useUserRole();

  const [sales, setSales] = useState<Sale[]>([]);
  const [retailers, setRetailers] = useState<Retailer[]>([]);
  const [inventoryProducts, setInventoryProducts] = useState<
    InventoryProduct[]
  >([]);

  const [saleRetailer, setSaleRetailer] = useState("");
  const [saleProductId, setSaleProductId] = useState("");
  const [saleQuantity, setSaleQuantity] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleStatus, setSaleStatus] = useState("Pending");
  const [saleNotes, setSaleNotes] = useState("");
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sales"),
      (snapshot) => {
        const saleList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Sale[];

        setSales(saleList);
      },
      (error) => {
        console.error("Error loading sales:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "retailers"),
      (snapshot) => {
        const retailerList = snapshot.docs.map((document) => ({
          id: document.id,
          storeName: String(document.data().storeName ?? ""),
        }));

        setRetailers(retailerList);
      },
      (error) => {
        console.error("Error loading retailers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        const productList = snapshot.docs
          .map((document) =>
            mapInventoryDoc(document.id, document.data())
          )
          .filter((product) => product.productName.trim() !== "")
          .sort((a, b) => a.productName.localeCompare(b.productName));

        setInventoryProducts(productList);
      },
      (error) => {
        console.error("Error loading inventory:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  async function findInventoryProduct(productName: string) {
    const inventoryQuery = query(
      collection(db, "inventory"),
      where("productName", "==", productName.trim()),
      limit(2)
    );

    const snapshot = await getDocs(inventoryQuery);

    if (snapshot.empty) {
      throw new Error(
        `Product "${productName}" was not found in Inventory.`
      );
    }

    if (snapshot.size > 1) {
      throw new Error(
        `Multiple inventory records found for "${productName}".`
      );
    }

    return snapshot.docs[0].ref;
  }

  function resetSaleForm() {
    setSaleRetailer("");
    setSaleProductId("");
    setSaleQuantity("");
    setSaleDate("");
    setSaleStatus("Pending");
    setSaleNotes("");
    setEditingSaleId(null);
  }

  function getSelectedProduct() {
    return inventoryProducts.find((product) => product.id === saleProductId);
  }

  async function addSale() {
    if (!canCreateSales) {
      alert("You do not have permission to record sales.");
      return;
    }

    const selectedProduct = getSelectedProduct();
    const quantity = Number(saleQuantity);

    if (!selectedProduct) {
      alert("Please select a product.");
      return;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      alert("Quantity must be greater than 0.");
      return;
    }

    try {
      const inventoryRef = doc(db, "inventory", selectedProduct.id);
      const saleRef = doc(collection(db, "sales"));
      const movementRef = doc(collection(db, "inventoryMovements"));
      const deductStock = shouldDeductSaleStock(saleStatus, quantity);
      let previousStock: number | undefined;

      await runTransaction(db, async (transaction) => {
        const inventorySnapshot = await transaction.get(inventoryRef);

        if (!inventorySnapshot.exists()) {
          throw new Error("Inventory product no longer exists.");
        }

        const inventoryData = inventorySnapshot.data();
        previousStock = Number(inventoryData.currentStock ?? 0);

        if (deductStock) {
          const result = applyStockAdjustmentInTransaction(
            transaction,
            inventoryRef,
            inventoryData,
            movementRef,
            {
              productId: selectedProduct.id,
              productName: selectedProduct.productName,
              quantityChange: -quantity,
              movementType: "Sale",
              relatedDocumentId: saleRef.id,
              relatedCollection: "sales",
              performedBy: auth.currentUser?.email ?? auth.currentUser?.uid ?? "",
              unitsSoldDelta: quantity,
            }
          );
          previousStock = result.previousStock;
        }

        transaction.set(saleRef, {
          retailer: saleRetailer.trim(),
          product: selectedProduct.productName,
          productId: selectedProduct.id,
          quantity,
          previousStock,
          saleDate,
          status: saleStatus,
          notes: saleNotes.trim(),
          inventoryAdjusted: deductStock,
          createdAt: serverTimestamp(),
        });
      });

      resetSaleForm();
      alert("Sale recorded successfully.");
    } catch (error) {
      console.error("Error adding sale:", error);
      alert(
        error instanceof Error ? error.message : "Could not record sale."
      );
    }
  }

  function startEditingSale(sale: Sale) {
    if (!canModifySales) {
      alert("Only admins can edit sales.");
      return;
    }

    setEditingSaleId(sale.id);
    setSaleRetailer(sale.retailer);
    setSaleProductId(sale.productId ?? "");
    setSaleQuantity(String(sale.quantity));
    setSaleDate(sale.saleDate);
    setSaleStatus(sale.status);
    setSaleNotes(sale.notes);

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function updateSaleRecord(id: string) {
    const saleRef = doc(db, "sales", id);
    const newProduct = getSelectedProduct();
    const newQuantity = Number(saleQuantity);

    if (!newProduct) {
      throw new Error("Please select a product.");
    }

    if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
      throw new Error("Quantity must be greater than 0.");
    }

    const newAdjusted = shouldDeductSaleStock(saleStatus, newQuantity);
    const oldSaleSnapshot = await getDoc(saleRef);

    if (!oldSaleSnapshot.exists()) {
      throw new Error("Sale record no longer exists.");
    }

    const oldData = oldSaleSnapshot.data();
    const oldProduct = String(oldData.product ?? "").trim();
    const oldQuantity = Number(oldData.quantity ?? 0);
    const oldAdjusted =
      oldData.inventoryAdjusted !== undefined
        ? oldData.inventoryAdjusted === true
        : shouldDeductSaleStock(String(oldData.status ?? ""), oldQuantity);

    const newInventoryRef = doc(db, "inventory", newProduct.id);

    let oldInventoryRef = null;

    if (oldAdjusted && oldProduct && oldQuantity > 0) {
      oldInventoryRef = await findInventoryProduct(oldProduct);
    }

    await runTransaction(db, async (transaction) => {
      const currentSaleSnapshot = await transaction.get(saleRef);

      if (!currentSaleSnapshot.exists()) {
        throw new Error("Sale record no longer exists.");
      }

      const newInventorySnapshot = await transaction.get(newInventoryRef);

      if (!newInventorySnapshot.exists()) {
        throw new Error(
          `Product "${newProduct.productName}" was not found in Inventory.`
        );
      }

      let oldInventorySnapshot = null;

      if (
        oldInventoryRef &&
        oldInventoryRef.path !== newInventoryRef.path
      ) {
        oldInventorySnapshot = await transaction.get(oldInventoryRef);

        if (!oldInventorySnapshot.exists()) {
          throw new Error(
            `Old product "${oldProduct}" was not found in Inventory.`
          );
        }
      }

      if (!oldAdjusted && newAdjusted) {
        const inventoryData = newInventorySnapshot.data();
        const currentStock = Number(inventoryData.currentStock ?? 0);
        const currentUnitsSold = Number(inventoryData.unitsSold ?? 0);

        if (currentStock < newQuantity) {
          throw new Error(
            `Not enough stock for ${newProduct.productName}. Available stock: ${currentStock}.`
          );
        }

        transaction.update(newInventoryRef, {
          currentStock: currentStock - newQuantity,
          unitsSold: currentUnitsSold + newQuantity,
        });
      }

      if (oldAdjusted && !newAdjusted) {
        if (!oldInventoryRef) {
          throw new Error("Original inventory product could not be found.");
        }

        const inventorySnapshot =
          oldInventorySnapshot ?? newInventorySnapshot;
        const inventoryData = inventorySnapshot.data();
        const currentStock = Number(inventoryData?.currentStock ?? 0);
        const currentUnitsSold = Number(inventoryData?.unitsSold ?? 0);

        transaction.update(oldInventoryRef, {
          currentStock: currentStock + oldQuantity,
          unitsSold: Math.max(0, currentUnitsSold - oldQuantity),
        });
      }

      if (oldAdjusted && newAdjusted && oldProduct === newProduct.productName) {
        const inventoryData = newInventorySnapshot.data();
        const currentStock = Number(inventoryData.currentStock ?? 0);
        const currentUnitsSold = Number(inventoryData.unitsSold ?? 0);
        const quantityDifference = newQuantity - oldQuantity;
        const updatedStock = currentStock - quantityDifference;
        const updatedUnitsSold = currentUnitsSold + quantityDifference;

        if (updatedStock < 0) {
          throw new Error(
            `Not enough stock for ${newProduct.productName}. Available stock: ${currentStock}.`
          );
        }

        if (updatedUnitsSold < 0) {
          throw new Error("Units sold cannot become negative.");
        }

        transaction.update(newInventoryRef, {
          currentStock: updatedStock,
          unitsSold: updatedUnitsSold,
        });
      }

      if (oldAdjusted && newAdjusted && oldProduct !== newProduct.productName) {
        if (!oldInventoryRef) {
          throw new Error("Original inventory product could not be found.");
        }

        const oldInventory =
          oldInventorySnapshot ?? newInventorySnapshot;
        const oldInventoryData = oldInventory.data();
        const oldStock = Number(oldInventoryData?.currentStock ?? 0);
        const oldUnitsSold = Number(oldInventoryData?.unitsSold ?? 0);

        transaction.update(oldInventoryRef, {
          currentStock: oldStock + oldQuantity,
          unitsSold: Math.max(0, oldUnitsSold - oldQuantity),
        });

        const newInventoryData = newInventorySnapshot.data();
        const newStock = Number(newInventoryData.currentStock ?? 0);
        const newUnitsSold = Number(newInventoryData.unitsSold ?? 0);

        if (newStock < newQuantity) {
          throw new Error(
            `Not enough stock for ${newProduct.productName}. Available stock: ${newStock}.`
          );
        }

        transaction.update(newInventoryRef, {
          currentStock: newStock - newQuantity,
          unitsSold: newUnitsSold + newQuantity,
        });
      }

      transaction.update(saleRef, {
        retailer: saleRetailer.trim(),
        product: newProduct.productName,
        productId: newProduct.id,
        quantity: newQuantity,
        saleDate,
        status: saleStatus,
        notes: saleNotes.trim(),
        inventoryAdjusted: newAdjusted,
        updatedAt: serverTimestamp(),
      });
    });
  }

  async function updateSale() {
    if (!editingSaleId || !canModifySales) {
      alert("Only admins can edit sales.");
      return;
    }

    try {
      await updateSaleRecord(editingSaleId);
      resetSaleForm();
      alert("Sale updated successfully.");
    } catch (error) {
      console.error("Error updating sale:", error);
      alert(
        error instanceof Error ? error.message : "Could not update sale."
      );
    }
  }

  async function deleteSale(id: string) {
    if (!canModifySales) {
      alert("Only admins can delete sales.");
      return;
    }

    const confirmed = window.confirm(
      "Are you sure you want to delete this sale?"
    );

    if (!confirmed) return;

    try {
      const saleRef = doc(db, "sales", id);
      const saleSnapshot = await getDoc(saleRef);

      if (!saleSnapshot.exists()) {
        throw new Error("Sale record no longer exists.");
      }

      const saleData = saleSnapshot.data();
      const wasAdjusted = saleData.inventoryAdjusted === true;
      const product = String(saleData.product ?? "").trim();
      const quantity = Number(saleData.quantity ?? 0);

      let inventoryRef = null;

      if (wasAdjusted && product && quantity > 0) {
        inventoryRef = await findInventoryProduct(product);
      }

      await runTransaction(db, async (transaction) => {
        const currentSaleSnapshot = await transaction.get(saleRef);

        if (!currentSaleSnapshot.exists()) {
          throw new Error("Sale record no longer exists.");
        }

        if (inventoryRef) {
          const inventorySnapshot = await transaction.get(inventoryRef);

          if (!inventorySnapshot.exists()) {
            throw new Error(`Product "${product}" was not found in Inventory.`);
          }

          const inventoryData = inventorySnapshot.data();
          const currentStock = Number(inventoryData.currentStock ?? 0);
          const currentUnitsSold = Number(inventoryData.unitsSold ?? 0);

          transaction.update(inventoryRef, {
            currentStock: currentStock + quantity,
            unitsSold: Math.max(0, currentUnitsSold - quantity),
          });
        }

        transaction.delete(saleRef);
      });

      if (editingSaleId === id) {
        resetSaleForm();
      }

      alert("Sale deleted successfully.");
    } catch (error) {
      console.error("Error deleting sale:", error);
      alert(
        error instanceof Error ? error.message : "Could not delete sale."
      );
    }
  }

  return (
    <div>
      <div>
        <h1 className="text-2xl font-bold">Sales</h1>
        <p className="mt-1 text-gray-500">
          Record sales and automatically update inventory.
        </p>
      </div>

      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingSaleId ? "Edit Sale" : "Record Sale"}
        </h2>

        {!roleLoading && !canCreateSales && !editingSaleId && (
          <p className="mt-3 text-sm text-amber-700">
            You do not have permission to record new sales.
          </p>
        )}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <select
            value={saleRetailer}
            onChange={(event) => setSaleRetailer(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Select Retailer</option>
            {retailers.map((retailer) => (
              <option key={retailer.id} value={retailer.storeName}>
                {retailer.storeName}
              </option>
            ))}
          </select>

          <select
            value={saleProductId}
            onChange={(event) => setSaleProductId(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Select Product</option>
            {saleProductId &&
              !inventoryProducts.some((item) => item.id === saleProductId) && (
                <option value={saleProductId}>Saved product</option>
              )}
            {inventoryProducts.map((product) => (
              <option key={product.id} value={product.id}>
                {product.productName} — {product.currentStock} in stock
              </option>
            ))}
          </select>

          <input
            type="number"
            min="1"
            placeholder="Quantity Sold"
            value={saleQuantity}
            onChange={(event) => setSaleQuantity(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Sale Date
            </label>
            <input
              type="date"
              value={saleDate}
              onChange={(event) => setSaleDate(event.target.value)}
              disabled={Boolean(editingSaleId && !canModifySales)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <select
            value={saleStatus}
            onChange={(event) => setSaleStatus(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Pending">Pending</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <textarea
            placeholder="Sale Notes"
            value={saleNotes}
            onChange={(event) => setSaleNotes(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          {(canCreateSales || (editingSaleId && canModifySales)) && (
            <button
              onClick={editingSaleId ? updateSale : addSale}
              className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              {editingSaleId ? "Save Changes" : "Record Sale"}
            </button>
          )}

          {editingSaleId && (
            <button
              onClick={resetSaleForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">Sales Records</h2>
          <span className="text-sm text-gray-500">{sales.length} total</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Retailer</th>
                <th className="px-6 py-3">Product</th>
                <th className="px-6 py-3">Quantity</th>
                <th className="px-6 py-3">Previous Stock</th>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {sales.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No sales recorded yet.
                  </td>
                </tr>
              ) : (
                sales.map((sale) => (
                  <tr key={sale.id} className="border-t border-gray-100">
                    <td className="px-6 py-4">{sale.retailer || "—"}</td>
                    <td className="px-6 py-4 font-medium">{sale.product}</td>
                    <td className="px-6 py-4">{sale.quantity}</td>
                    <td className="px-6 py-4">
                      {sale.previousStock !== undefined
                        ? sale.previousStock
                        : "N/A"}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {sale.saleDate || "—"}
                    </td>
                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {sale.status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => downloadSalePdf(sale)}
                          className="text-sm font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          PDF
                        </button>
                        {canModifySales && (
                          <>
                            <button
                              onClick={() => startEditingSale(sale)}
                              className="text-sm font-medium text-blue-600 hover:text-blue-800"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => deleteSale(sale.id)}
                              className="text-sm font-medium text-red-600 hover:text-red-800"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
