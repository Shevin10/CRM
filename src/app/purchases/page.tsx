"use client";

import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";

import { db, auth } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import {
  createInventoryProductInTransaction,
  findInventoryProductRef,
  resolveInventoryProduct,
} from "@/lib/purchaseInventory";
import {
  createPurchaseInvoiceFromOrder,
  fetchPartyDetailsForPurchase,
} from "@/lib/orderInvoices";
import { isValidGstin } from "@/lib/invoices";
import {
  formatQuantityWithUnit,
  normalizePurchaseUnit,
  PURCHASE_UNITS,
} from "@/lib/purchaseUnits";

type Supplier = {
  id: string;
  name: string;
};

type Purchase = {
  id: string;
  supplier: string;
  supplierId?: string;
  product: string;
  productId?: string;
  quantity: number;
  rate: number;
  purchaseDate: string;
  status: string;
  notes: string;
  invoiceId?: string;
  inventoryAdjusted?: boolean;
  gstin?: string;
  taxRate?: number;
  unit?: string;
};

const PURCHASE_RECEIVE_STATUS = "Received";

function shouldAddPurchaseStock(status: string, quantity: number) {
  return status === PURCHASE_RECEIVE_STATUS && quantity > 0;
}

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [purchaseSupplierId, setPurchaseSupplierId] = useState("");
  const [purchaseProductName, setPurchaseProductName] = useState("");
  const [purchaseQuantity, setPurchaseQuantity] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseStatus, setPurchaseStatus] = useState("Pending");
  const [purchaseNotes, setPurchaseNotes] = useState("");
  const [purchaseGstin, setPurchaseGstin] = useState("");
  const [purchaseTaxRate, setPurchaseTaxRate] = useState("");
  const [purchaseUnit, setPurchaseUnit] = useState("No Unit");
  const [purchaseInvoiceId, setPurchaseInvoiceId] = useState("");
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(
    null
  );

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "purchases"),
      (snapshot) => {
        const purchaseList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Purchase[];

        setPurchases(purchaseList);
      },
      (error) => {
        console.error("Error loading purchases:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "suppliers"),
      (snapshot) => {
        const supplierList = snapshot.docs.map((document) => ({
          id: document.id,
          name: String(document.data().name ?? ""),
        }));

        setSuppliers(supplierList);
      },
      (error) => {
        console.error("Error loading suppliers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetPurchaseForm() {
    setPurchaseSupplierId("");
    setPurchaseProductName("");
    setPurchaseQuantity("");
    setPurchaseRate("");
    setPurchaseDate("");
    setPurchaseStatus("Pending");
    setPurchaseNotes("");
    setPurchaseGstin("");
    setPurchaseTaxRate("");
    setPurchaseUnit("No Unit");
    setPurchaseInvoiceId("");
    setEditingPurchaseId(null);
  }

  function getSelectedSupplier() {
    return suppliers.find((supplier) => supplier.id === purchaseSupplierId);
  }

  function validateGstFields() {
    const gstin = purchaseGstin.trim();

    if (gstin && !isValidGstin(gstin)) {
      alert("Please enter a valid GSTIN.");
      return false;
    }

    if (purchaseTaxRate.trim()) {
      const taxRate = Number(purchaseTaxRate);

      if (!Number.isFinite(taxRate) || taxRate < 0) {
        alert("GST rate must be zero or greater.");
        return false;
      }
    }

    return true;
  }

  function getPurchaseTaxRateValue() {
    const trimmed = purchaseTaxRate.trim();

    if (!trimmed) {
      return 0;
    }

    return Number(trimmed) || 0;
  }

  async function tryFindInventoryProductRefForPurchase(params: {
    productId?: string;
    productName?: string;
  }) {
    const productId = String(params.productId ?? "").trim();

    if (productId) {
      return doc(db, "inventory", productId);
    }

    const productName = String(params.productName ?? "").trim();

    if (!productName) {
      return null;
    }

    try {
      const inventory = await findInventoryProductRef(productName);

      return inventory?.ref ?? null;
    } catch {
      return null;
    }
  }

  async function addPurchase() {
    const selectedSupplier = getSelectedSupplier();
    const productName = purchaseProductName.trim();
    const quantity = Number(purchaseQuantity);
    const rate = Number(purchaseRate);

    if (!selectedSupplier) {
      alert("Please select a supplier.");
      return;
    }

    if (!productName) {
      alert("Please enter a product name.");
      return;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      alert("Quantity must be greater than 0.");
      return;
    }

    if (!Number.isFinite(rate) || rate < 0) {
      alert("Rate must be zero or greater.");
      return;
    }

    if (!validateGstFields()) {
      return;
    }

    try {
      const resolved = await resolveInventoryProduct(productName);
      const purchaseRef = doc(collection(db, "purchases"));
      const movementRef = doc(collection(db, "inventoryMovements"));
      const addStock = shouldAddPurchaseStock(purchaseStatus, quantity);

      await runTransaction(db, async (transaction) => {
        let inventoryData = resolved.data;

        if (resolved.isNew) {
          inventoryData = createInventoryProductInTransaction(
            transaction,
            resolved.ref,
            productName
          );
        } else {
          const inventorySnapshot = await transaction.get(resolved.ref);

          if (!inventorySnapshot.exists()) {
            throw new Error("Inventory product no longer exists.");
          }

          inventoryData = inventorySnapshot.data() ?? {};
        }

        if (addStock) {
          applyStockAdjustmentInTransaction(
            transaction,
            resolved.ref,
            inventoryData ?? {},
            movementRef,
            {
              productId: resolved.id,
              productName,
              quantityChange: quantity,
              movementType: "Purchase",
              relatedDocumentId: purchaseRef.id,
              relatedCollection: "purchases",
              performedBy:
                auth.currentUser?.email ?? auth.currentUser?.uid ?? "",
            }
          );
        }

        transaction.set(purchaseRef, {
          supplier: selectedSupplier.name,
          supplierId: selectedSupplier.id,
          product: productName,
          productId: resolved.id,
          quantity,
          rate,
          unit: normalizePurchaseUnit(purchaseUnit),
          purchaseDate,
          status: purchaseStatus,
          notes: purchaseNotes.trim(),
          gstin: purchaseGstin.trim(),
          taxRate: getPurchaseTaxRateValue(),
          invoiceId: purchaseInvoiceId.trim(),
          inventoryAdjusted: addStock,
          createdAt: serverTimestamp(),
        });
      });

      resetPurchaseForm();
      alert("Purchase recorded successfully.");
    } catch (error) {
      console.error("Error adding purchase:", error);
      alert(
        error instanceof Error ? error.message : "Could not record purchase."
      );
    }
  }

  function startEditingPurchase(purchase: Purchase) {
    setEditingPurchaseId(purchase.id);
    setPurchaseSupplierId(purchase.supplierId ?? "");
    setPurchaseProductName(purchase.product);
    setPurchaseQuantity(String(purchase.quantity));
    setPurchaseRate(String(purchase.rate));
    setPurchaseDate(purchase.purchaseDate);
    setPurchaseStatus(purchase.status);
    setPurchaseNotes(purchase.notes);
    setPurchaseGstin(purchase.gstin ?? "");
    setPurchaseTaxRate(
      purchase.taxRate !== undefined && purchase.taxRate !== null
        ? String(purchase.taxRate)
        : ""
    );
    setPurchaseUnit(normalizePurchaseUnit(purchase.unit));
    setPurchaseInvoiceId(purchase.invoiceId ?? "");

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function updatePurchaseRecord(id: string) {
    const purchaseRef = doc(db, "purchases", id);
    const newSupplier = getSelectedSupplier();
    const newProductName = purchaseProductName.trim();
    const newQuantity = Number(purchaseQuantity);
    const newRate = Number(purchaseRate);

    if (!newSupplier) {
      throw new Error("Please select a supplier.");
    }

    if (!newProductName) {
      throw new Error("Please enter a product name.");
    }

    if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
      throw new Error("Quantity must be greater than 0.");
    }

    if (!Number.isFinite(newRate) || newRate < 0) {
      throw new Error("Rate must be zero or greater.");
    }

    if (!validateGstFields()) {
      throw new Error("Please correct the GST fields.");
    }

    const newAdjusted = shouldAddPurchaseStock(purchaseStatus, newQuantity);
    const oldPurchaseSnapshot = await getDoc(purchaseRef);

    if (!oldPurchaseSnapshot.exists()) {
      throw new Error("Purchase record no longer exists.");
    }

    const oldData = oldPurchaseSnapshot.data();
    const oldProduct = String(oldData.product ?? "").trim();
    const oldQuantity = Number(oldData.quantity ?? 0);
    const oldAdjusted =
      oldData.inventoryAdjusted !== undefined
        ? oldData.inventoryAdjusted === true
        : shouldAddPurchaseStock(String(oldData.status ?? ""), oldQuantity);

    const newResolved = await resolveInventoryProduct(newProductName);

    let oldInventoryRef = null;

    if (oldAdjusted && oldProduct && oldQuantity > 0) {
      const oldInventory = await findInventoryProductRef(oldProduct);

      if (!oldInventory) {
        throw new Error(`Original product "${oldProduct}" was not found in Inventory.`);
      }

      oldInventoryRef = oldInventory.ref;
    }

    await runTransaction(db, async (transaction) => {
      const currentPurchaseSnapshot = await transaction.get(purchaseRef);

      if (!currentPurchaseSnapshot.exists()) {
        throw new Error("Purchase record no longer exists.");
      }

      let oldInventorySnapshot = null;

      if (oldInventoryRef) {
        oldInventorySnapshot = await transaction.get(oldInventoryRef);

        if (!oldInventorySnapshot.exists()) {
          throw new Error(
            `Old product "${oldProduct}" was not found in Inventory.`
          );
        }
      }

      let newInventoryData = newResolved.data;
      let newInventorySnapshot = null;

      if (!newResolved.isNew) {
        newInventorySnapshot = await transaction.get(newResolved.ref);

        if (!newInventorySnapshot.exists()) {
          throw new Error(
            `Product "${newProductName}" was not found in Inventory.`
          );
        }

        newInventoryData = newInventorySnapshot.data() ?? {};
      }

      if (newResolved.isNew) {
        newInventoryData = createInventoryProductInTransaction(
          transaction,
          newResolved.ref,
          newProductName
        );
      }

      if (!oldAdjusted && newAdjusted) {
        applyStockAdjustmentInTransaction(
          transaction,
          newResolved.ref,
          newInventoryData ?? {},
          doc(collection(db, "inventoryMovements")),
          {
            productId: newResolved.id,
            productName: newProductName,
            quantityChange: newQuantity,
            movementType: "Purchase",
            relatedDocumentId: id,
            relatedCollection: "purchases",
            performedBy:
              auth.currentUser?.email ?? auth.currentUser?.uid ?? "",
          }
        );
      }

      if (oldAdjusted && !newAdjusted) {
        if (!oldInventoryRef || !oldInventorySnapshot) {
          throw new Error("Original inventory product could not be found.");
        }

        const inventoryData = oldInventorySnapshot.data();
        const currentStock = Number(inventoryData?.currentStock ?? 0);

        if (currentStock < oldQuantity) {
          throw new Error(
            `Cannot reverse stock for ${oldProduct}. Current stock: ${currentStock}.`
          );
        }

        transaction.update(oldInventoryRef, {
          currentStock: currentStock - oldQuantity,
        });
      }

      if (
        oldAdjusted &&
        newAdjusted &&
        oldProduct === newProductName
      ) {
        const inventoryData = newInventoryData;
        const currentStock = Number(inventoryData?.currentStock ?? 0);
        const quantityDifference = newQuantity - oldQuantity;
        const updatedStock = currentStock + quantityDifference;

        if (updatedStock < 0) {
          throw new Error(
            `Cannot adjust stock for ${newProductName}. Current stock: ${currentStock}.`
          );
        }

        transaction.update(newResolved.ref, {
          currentStock: updatedStock,
        });
      }

      if (
        oldAdjusted &&
        newAdjusted &&
        oldProduct !== newProductName
      ) {
        if (!oldInventoryRef || !oldInventorySnapshot) {
          throw new Error("Original inventory product could not be found.");
        }

        const oldInventoryData = oldInventorySnapshot.data();
        const oldStock = Number(oldInventoryData?.currentStock ?? 0);

        if (oldStock < oldQuantity) {
          throw new Error(
            `Cannot reverse stock for ${oldProduct}. Current stock: ${oldStock}.`
          );
        }

        transaction.update(oldInventoryRef, {
          currentStock: oldStock - oldQuantity,
        });

        const newStock = Number(newInventoryData?.currentStock ?? 0);

        transaction.update(newResolved.ref, {
          currentStock: newStock + newQuantity,
        });
      }

      transaction.update(purchaseRef, {
        supplier: newSupplier.name,
        supplierId: newSupplier.id,
        product: newProductName,
        productId: newResolved.id,
        quantity: newQuantity,
        rate: newRate,
        unit: normalizePurchaseUnit(purchaseUnit),
        purchaseDate,
        status: purchaseStatus,
        notes: purchaseNotes.trim(),
        gstin: purchaseGstin.trim(),
        taxRate: getPurchaseTaxRateValue(),
        invoiceId: purchaseInvoiceId.trim(),
        inventoryAdjusted: newAdjusted,
        updatedAt: serverTimestamp(),
      });
    });
  }

  async function updatePurchase() {
    if (!editingPurchaseId) {
      return;
    }

    try {
      await updatePurchaseRecord(editingPurchaseId);
      resetPurchaseForm();
      alert("Purchase updated successfully.");
    } catch (error) {
      console.error("Error updating purchase:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Could not update purchase."
      );
    }
  }

  async function deletePurchase(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this purchase?"
    );

    if (!confirmed) return;

    try {
      const purchaseRef = doc(db, "purchases", id);
      const purchaseSnapshot = await getDoc(purchaseRef);

      if (!purchaseSnapshot.exists()) {
        throw new Error("Purchase record no longer exists.");
      }

      const purchaseData = purchaseSnapshot.data();
      const wasAdjusted = purchaseData.inventoryAdjusted === true;
      const product = String(purchaseData.product ?? "").trim();
      const productId = String(purchaseData.productId ?? "");
      const quantity = Number(purchaseData.quantity ?? 0);

      const inventoryRef =
        wasAdjusted && quantity > 0
          ? await tryFindInventoryProductRefForPurchase({
              productId,
              productName: product,
            })
          : null;

      await runTransaction(db, async (transaction) => {
        const currentPurchaseSnapshot = await transaction.get(purchaseRef);

        if (!currentPurchaseSnapshot.exists()) {
          throw new Error("Purchase record no longer exists.");
        }

        if (inventoryRef) {
          const inventorySnapshot = await transaction.get(inventoryRef);

          if (inventorySnapshot.exists()) {
            const inventoryData = inventorySnapshot.data();
            const currentStock = Number(inventoryData.currentStock ?? 0);

            if (currentStock >= quantity) {
              transaction.update(inventoryRef, {
                currentStock: currentStock - quantity,
              });
            }
          }
        }

        transaction.delete(purchaseRef);
      });

      if (editingPurchaseId === id) {
        resetPurchaseForm();
      }

      alert("Purchase deleted successfully.");
    } catch (error) {
      console.error("Error deleting purchase:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Could not delete purchase."
      );
    }
  }

  async function generateInvoiceFromPurchase(purchase: Purchase) {
    if (purchase.invoiceId) {
      alert("This purchase order already has a linked invoice.");
      return;
    }

    if (!purchase.product.trim()) {
      alert("This purchase order is missing a product name.");
      return;
    }

    const rate = Number(purchase.rate ?? 0);

    if (!Number.isFinite(rate) || rate < 0) {
      alert(
        "Please set a valid rate on this purchase order before generating an invoice."
      );
      return;
    }

    const confirmed = window.confirm(
      "Generate a purchase invoice from this order? Inventory will not be adjusted again."
    );

    if (!confirmed) return;

    try {
      const inventoryMatch = await findInventoryProductRef(purchase.product);
      const partyDetails = await fetchPartyDetailsForPurchase(purchase);
      const result = await createPurchaseInvoiceFromOrder({
        purchaseId: purchase.id,
        purchaseDate: purchase.purchaseDate,
        productId: purchase.productId ?? inventoryMatch?.id,
        productName: purchase.product,
        sku: String(inventoryMatch?.data?.sku ?? ""),
        quantity: purchase.quantity,
        rate,
        notes: purchase.notes,
        partyDetails,
        partyGstin: purchase.gstin,
        taxRate: purchase.taxRate ?? 0,
        unit: normalizePurchaseUnit(purchase.unit),
      });

      alert(`Purchase invoice ${result.invoiceNumber} created successfully.`);
    } catch (error) {
      console.error("Error generating purchase invoice:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Could not generate purchase invoice."
      );
    }
  }

  async function handleExport() {
    try {
      await exportToGoogleSheets("Purchases", purchases);
      alert("Purchases exported to Google Sheets!");
    } catch (error) {
      console.error("Export failed:", error);
      alert("Could not export purchases.");
    }
  }

  async function handleImport() {
    const confirmed = window.confirm(
      "Import changes from Google Sheets into Firebase?"
    );

    if (!confirmed) return;

    try {
      const rows = await importFromGoogleSheets("Purchases");

      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;

        const purchaseRef = doc(db, "purchases", row.id);

        const importedGstin = String(row.gstin ?? "");
        const importedTaxRate =
          row.taxRate !== undefined && row.taxRate !== ""
            ? Number(row.taxRate)
            : undefined;

        await updateDoc(purchaseRef, {
          supplier: String(row.supplier ?? ""),
          supplierId: String(row.supplierId ?? ""),
          product: String(row.product ?? ""),
          productId: String(row.productId ?? ""),
          quantity: Number(row.quantity ?? 0),
          rate: Number(row.rate ?? 0),
          purchaseDate: String(row.purchaseDate ?? ""),
          status: String(row.status ?? ""),
          notes: String(row.notes ?? ""),
          gstin: importedGstin,
          ...(importedTaxRate !== undefined && Number.isFinite(importedTaxRate)
            ? { taxRate: importedTaxRate }
            : {}),
          unit: normalizePurchaseUnit(row.unit),
          invoiceId: String(row.invoiceId ?? ""),
        });

        updated++;
      }

      alert(`${updated} purchases imported from Google Sheets!`);
    } catch (error) {
      console.error("Import failed:", error);
      alert("Could not import purchases.");
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Purchase Orders</h1>
          <p className="mt-1 text-gray-500">
            Record purchases from suppliers and receive stock into inventory.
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

      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingPurchaseId ? "Edit Purchase" : "Record Purchase"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <select
            value={purchaseSupplierId}
            onChange={(event) => setPurchaseSupplierId(event.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Select Supplier</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Product Name"
            value={purchaseProductName}
            onChange={(event) => setPurchaseProductName(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="1"
            placeholder="Quantity"
            value={purchaseQuantity}
            onChange={(event) => setPurchaseQuantity(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={purchaseUnit}
            onChange={(event) => setPurchaseUnit(event.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            {PURCHASE_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>

          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
              ₹
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Rate / Cost per unit"
              value={purchaseRate}
              onChange={(event) => setPurchaseRate(event.target.value)}
              className="w-full rounded-lg border border-gray-300 py-2 pl-8 pr-3"
            />
          </div>

          <input
            type="text"
            placeholder="GSTIN (optional)"
            value={purchaseGstin}
            onChange={(event) =>
              setPurchaseGstin(event.target.value.toUpperCase())
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            step="0.01"
            placeholder="GST rate % (optional)"
            value={purchaseTaxRate}
            onChange={(event) => setPurchaseTaxRate(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Purchase Date
            </label>
            <input
              type="date"
              value={purchaseDate}
              onChange={(event) => setPurchaseDate(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <select
            value={purchaseStatus}
            onChange={(event) => setPurchaseStatus(event.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Pending">Pending</option>
            <option value="Received">Received</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <textarea
            placeholder="Purchase Notes"
            value={purchaseNotes}
            onChange={(event) => setPurchaseNotes(event.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingPurchaseId ? updatePurchase : addPurchase}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingPurchaseId ? "Save Changes" : "Record Purchase"}
          </button>

          {editingPurchaseId && (
            <button
              onClick={resetPurchaseForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">Purchase Records</h2>
          <span className="text-sm text-gray-500">
            {purchases.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Supplier</th>
                <th className="px-6 py-3">Product</th>
                <th className="px-6 py-3">Qty</th>
                <th className="px-6 py-3">Rate</th>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {purchases.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No purchases recorded yet.
                  </td>
                </tr>
              ) : (
                purchases.map((purchase) => (
                  <tr key={purchase.id} className="border-t border-gray-100">
                    <td className="px-6 py-4">{purchase.supplier || "—"}</td>
                    <td className="px-6 py-4 font-medium">{purchase.product}</td>
                    <td className="px-6 py-4">
                      {formatQuantityWithUnit(
                        purchase.quantity,
                        purchase.unit
                      )}
                    </td>
                    <td className="px-6 py-4">
                      ₹{Number(purchase.rate || 0).toLocaleString("en-IN")}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      {purchase.purchaseDate || "—"}
                    </td>
                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {purchase.status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        {!purchase.invoiceId && (
                          <button
                            onClick={() => generateInvoiceFromPurchase(purchase)}
                            className="text-sm font-medium text-emerald-600 hover:text-emerald-800"
                          >
                            Generate Invoice
                          </button>
                        )}
                        {purchase.invoiceId && (
                          <span className="text-xs text-gray-500">
                            Invoiced
                          </span>
                        )}
                        <button
                          onClick={() => startEditingPurchase(purchase)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deletePurchase(purchase.id)}
                          className="text-sm font-medium text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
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
