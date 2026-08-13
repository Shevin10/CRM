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

import { useUserRole } from "@/hooks/useUserRole";
import { db, auth } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import {
  findInventoryProductInList,
  mapInventoryDoc,
  productNamesMatch,
  type InventoryProduct,
} from "@/lib/inventory";
import { isValidGstin } from "@/lib/invoices";
import { downloadSalePdf } from "@/lib/salePdf";
import {
  createSalesInvoiceFromOrder,
  fetchPartyDetailsForSale,
} from "@/lib/orderInvoices";
import {
  computeCustomerTotalsUpdates,
  readCustomerTotalsSnapshots,
  saleDataToPartyState,
  writeCustomerTotalsUpdates,
  type SalePartyState,
} from "@/lib/salePartyTotals";

type Retailer = {
  id: string;
  storeName: string;
};

type Customer = {
  id: string;
  name: string;
};

type Sale = {
  id: string;
  retailer: string;
  customer?: string;
  partyType?: "customer" | "retailer";
  partyId?: string;
  product: string;
  productId?: string;
  quantity: number;
  rate?: number;
  previousStock?: number;
  saleDate: string;
  status: string;
  notes: string;
  inventoryAdjusted?: boolean;
  invoiceId?: string;
  gstin?: string;
  taxRate?: number;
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
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [inventoryProducts, setInventoryProducts] = useState<
    InventoryProduct[]
  >([]);

  const [partyType, setPartyType] = useState<"customer" | "retailer">(
    "retailer"
  );
  const [partyId, setPartyId] = useState("");
  const [saleProductId, setSaleProductId] = useState("");
  const [saleQuantity, setSaleQuantity] = useState("");
  const [saleRate, setSaleRate] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleStatus, setSaleStatus] = useState("Pending");
  const [saleNotes, setSaleNotes] = useState("");
  const [saleGstin, setSaleGstin] = useState("");
  const [saleTaxRate, setSaleTaxRate] = useState("");
  const [saleInvoiceId, setSaleInvoiceId] = useState("");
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
      collection(db, "customers"),
      (snapshot) => {
        const customerList = snapshot.docs.map((document) => ({
          id: document.id,
          name: String(document.data().name ?? ""),
        }));

        setCustomers(customerList);
      },
      (error) => {
        console.error("Error loading customers:", error);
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

  function findInventoryProduct(productName: string) {
    const product = findInventoryProductInList(
      inventoryProducts,
      productName
    );

    return doc(db, "inventory", product.id);
  }

  function tryFindInventoryProductRef(params: {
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
      return findInventoryProduct(productName);
    } catch {
      return null;
    }
  }

  function resolveSaleProduct(sale: Sale): InventoryProduct | null {
    if (sale.productId) {
      const byId = inventoryProducts.find(
        (product) => product.id === sale.productId
      );

      if (byId) {
        return byId;
      }
    }

    if (!sale.product.trim()) {
      return null;
    }

    try {
      return findInventoryProductInList(inventoryProducts, sale.product);
    } catch {
      return null;
    }
  }

  function validateGstFields() {
    const gstin = saleGstin.trim();

    if (gstin && !isValidGstin(gstin)) {
      alert("Please enter a valid GSTIN.");
      return false;
    }

    if (saleTaxRate.trim()) {
      const taxRate = Number(saleTaxRate);

      if (!Number.isFinite(taxRate) || taxRate < 0) {
        alert("GST rate must be zero or greater.");
        return false;
      }
    }

    return true;
  }

  function getSaleTaxRateValue() {
    const trimmed = saleTaxRate.trim();

    if (!trimmed) {
      return 0;
    }

    return Number(trimmed) || 0;
  }

  function buildPartyStateFromForm(
    quantity: number,
    rate: number
  ): SalePartyState {
    return {
      partyType,
      partyId,
      status: saleStatus,
      quantity,
      rate,
      taxRate: getSaleTaxRateValue(),
    };
  }

  function resetSaleForm() {
    setPartyType("retailer");
    setPartyId("");
    setSaleProductId("");
    setSaleQuantity("");
    setSaleRate("");
    setSaleDate("");
    setSaleStatus("Pending");
    setSaleNotes("");
    setSaleGstin("");
    setSaleTaxRate("");
    setSaleInvoiceId("");
    setEditingSaleId(null);
  }

  function getSelectedPartyName() {
    if (partyType === "customer") {
      return customers.find((customer) => customer.id === partyId)?.name ?? "";
    }

    return retailers.find((retailer) => retailer.id === partyId)?.storeName ?? "";
  }

  function getSalePartyLabel(sale: Sale) {
    return sale.customer || sale.retailer || "—";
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
    const selectedPartyName = getSelectedPartyName();
    const quantity = Number(saleQuantity);
    const rate = Number(saleRate);

    if (!partyId || !selectedPartyName) {
      alert(
        partyType === "customer"
          ? "Please select a customer."
          : "Please select a retailer."
      );
      return;
    }

    if (!selectedProduct) {
      alert("Please select a product.");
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
      const inventoryRef = doc(db, "inventory", selectedProduct.id);
      const saleRef = doc(collection(db, "sales"));
      const movementRef = doc(collection(db, "inventoryMovements"));
      const deductStock = shouldDeductSaleStock(saleStatus, quantity);
      const customerUpdates = computeCustomerTotalsUpdates(
        {},
        buildPartyStateFromForm(quantity, rate)
      );
      let previousStock: number | undefined;

      await runTransaction(db, async (transaction) => {
        const inventorySnapshot = await transaction.get(inventoryRef);
        const { customerRefs, snapshots } =
          customerUpdates.size > 0
            ? await readCustomerTotalsSnapshots(transaction, customerUpdates)
            : {
                customerRefs: new Map(),
                snapshots: new Map(),
              };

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

        writeCustomerTotalsUpdates(
          transaction,
          customerRefs,
          snapshots,
          customerUpdates
        );

        transaction.set(saleRef, {
          partyType,
          partyId,
          customer: partyType === "customer" ? selectedPartyName : "",
          retailer: partyType === "retailer" ? selectedPartyName : "",
          product: selectedProduct.productName,
          productId: selectedProduct.id,
          quantity,
          rate,
          previousStock,
          saleDate,
          status: saleStatus,
          notes: saleNotes.trim(),
          gstin: saleGstin.trim(),
          taxRate: getSaleTaxRateValue(),
          invoiceId: saleInvoiceId.trim(),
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
    setPartyType(sale.partyType ?? (sale.customer ? "customer" : "retailer"));
    setPartyId(sale.partyId ?? "");
    setSaleProductId(sale.productId ?? "");
    setSaleQuantity(String(sale.quantity));
    setSaleRate(String(sale.rate ?? ""));
    setSaleDate(sale.saleDate);
    setSaleStatus(sale.status);
    setSaleNotes(sale.notes);
    setSaleGstin(sale.gstin ?? "");
    setSaleTaxRate(
      sale.taxRate !== undefined && sale.taxRate !== null
        ? String(sale.taxRate)
        : ""
    );
    setSaleInvoiceId(sale.invoiceId ?? "");

    if (!sale.productId && sale.product) {
      try {
        const matchedProduct = findInventoryProductInList(
          inventoryProducts,
          sale.product
        );
        setSaleProductId(matchedProduct.id);
      } catch {
        // Keep existing product selection state.
      }
    }

    if (!sale.partyId) {
      if (sale.customer) {
        const matchedCustomer = customers.find(
          (customer) => customer.name === sale.customer
        );
        if (matchedCustomer) setPartyId(matchedCustomer.id);
      } else if (sale.retailer) {
        const matchedRetailer = retailers.find(
          (retailer) => retailer.storeName === sale.retailer
        );
        if (matchedRetailer) setPartyId(matchedRetailer.id);
      }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function updateSaleRecord(id: string) {
    const saleRef = doc(db, "sales", id);
    const newProduct = getSelectedProduct();
    const selectedPartyName = getSelectedPartyName();
    const newQuantity = Number(saleQuantity);
    const newRate = Number(saleRate);

    if (!partyId || !selectedPartyName) {
      throw new Error(
        partyType === "customer"
          ? "Please select a customer."
          : "Please select a retailer."
      );
    }

    if (!newProduct) {
      throw new Error("Please select a product.");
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

    if (oldAdjusted && oldQuantity > 0) {
      const oldProductId = String(oldData.productId ?? "");

      if (oldProductId) {
        oldInventoryRef = doc(db, "inventory", oldProductId);
      } else if (oldProduct) {
        oldInventoryRef = findInventoryProduct(oldProduct);
      }
    }

    await runTransaction(db, async (transaction) => {
      const currentSaleSnapshot = await transaction.get(saleRef);

      if (!currentSaleSnapshot.exists()) {
        throw new Error("Sale record no longer exists.");
      }

      const newInventorySnapshot = await transaction.get(newInventoryRef);
      const customerUpdates = computeCustomerTotalsUpdates(
        saleDataToPartyState(oldData),
        buildPartyStateFromForm(newQuantity, newRate)
      );
      const { customerRefs, snapshots } =
        customerUpdates.size > 0
          ? await readCustomerTotalsSnapshots(transaction, customerUpdates)
          : {
              customerRefs: new Map(),
              snapshots: new Map(),
            };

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

      if (
        oldAdjusted &&
        newAdjusted &&
        productNamesMatch(oldProduct, newProduct.productName)
      ) {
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

      if (
        oldAdjusted &&
        newAdjusted &&
        !productNamesMatch(oldProduct, newProduct.productName)
      ) {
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

      writeCustomerTotalsUpdates(
        transaction,
        customerRefs,
        snapshots,
        customerUpdates
      );

      transaction.update(saleRef, {
        partyType,
        partyId,
        customer: partyType === "customer" ? selectedPartyName : "",
        retailer: partyType === "retailer" ? selectedPartyName : "",
        product: newProduct.productName,
        productId: newProduct.id,
        quantity: newQuantity,
        rate: newRate,
        saleDate,
        status: saleStatus,
        notes: saleNotes.trim(),
        gstin: saleGstin.trim(),
        taxRate: getSaleTaxRateValue(),
        invoiceId: saleInvoiceId.trim(),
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
      const productId = String(saleData.productId ?? "");
      const quantity = Number(saleData.quantity ?? 0);

      const inventoryRef =
        wasAdjusted && quantity > 0
          ? tryFindInventoryProductRef({ productId, productName: product })
          : null;
      const customerUpdates = computeCustomerTotalsUpdates(
        saleDataToPartyState(saleData),
        {}
      );

      await runTransaction(db, async (transaction) => {
        const currentSaleSnapshot = await transaction.get(saleRef);
        const { customerRefs, snapshots } =
          customerUpdates.size > 0
            ? await readCustomerTotalsSnapshots(transaction, customerUpdates)
            : {
                customerRefs: new Map(),
                snapshots: new Map(),
              };

        if (!currentSaleSnapshot.exists()) {
          throw new Error("Sale record no longer exists.");
        }

        if (inventoryRef) {
          const inventorySnapshot = await transaction.get(inventoryRef);

          if (inventorySnapshot.exists()) {
            const inventoryData = inventorySnapshot.data();
            const currentStock = Number(inventoryData.currentStock ?? 0);
            const currentUnitsSold = Number(inventoryData.unitsSold ?? 0);

            transaction.update(inventoryRef, {
              currentStock: currentStock + quantity,
              unitsSold: Math.max(0, currentUnitsSold - quantity),
            });
          }
        }

        writeCustomerTotalsUpdates(
          transaction,
          customerRefs,
          snapshots,
          customerUpdates
        );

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

  async function generateInvoiceFromSale(sale: Sale) {
    if (sale.invoiceId) {
      alert("This sales order already has a linked invoice.");
      return;
    }

    const matchedProduct = resolveSaleProduct(sale);

    if (!matchedProduct) {
      alert("This sales order is missing a linked product.");
      return;
    }

    const rate = Number(sale.rate ?? 0);

    if (!Number.isFinite(rate) || rate < 0) {
      alert("Please set a valid rate on this sales order before generating an invoice.");
      return;
    }

    const confirmed = window.confirm(
      "Generate a sales invoice from this order? Inventory will not be adjusted again."
    );

    if (!confirmed) return;

    try {
      const partyDetails = await fetchPartyDetailsForSale(sale);
      const result = await createSalesInvoiceFromOrder({
        saleId: sale.id,
        saleDate: sale.saleDate,
        productId: matchedProduct.id,
        productName: matchedProduct.productName,
        sku: matchedProduct.sku,
        quantity: sale.quantity,
        rate,
        notes: sale.notes,
        partyDetails,
        partyGstin: sale.gstin,
        taxRate: sale.taxRate ?? 0,
      });

      alert(`Sales invoice ${result.invoiceNumber} created successfully.`);
    } catch (error) {
      console.error("Error generating sales invoice:", error);
      alert(
        error instanceof Error
          ? error.message
          : "Could not generate sales invoice."
      );
    }
  }

  async function handleExport() {
    try {
      await exportToGoogleSheets("Sales", sales);
      alert("Sales exported to Google Sheets!");
    } catch (error) {
      console.error("Export failed:", error);
      alert("Could not export sales.");
    }
  }

  async function handleImport() {
    const confirmed = window.confirm(
      "Import changes from Google Sheets into Firebase?"
    );

    if (!confirmed) return;

    try {
      const rows = await importFromGoogleSheets("Sales");

      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;

        const saleRef = doc(db, "sales", row.id);
        const importedProductName = String(row.product ?? "");
        let productId = String(row.productId ?? "");
        let canonicalProductName = importedProductName;

        if (importedProductName) {
          try {
            const matchedProduct = findInventoryProductInList(
              inventoryProducts,
              importedProductName
            );
            productId = matchedProduct.id;
            canonicalProductName = matchedProduct.productName;
          } catch {
            // Keep imported values when no inventory match exists.
          }
        }

        const importedGstin = String(row.gstin ?? "");
        const importedTaxRate =
          row.taxRate !== undefined && row.taxRate !== ""
            ? Number(row.taxRate)
            : undefined;

        await updateDoc(saleRef, {
          partyType: String(row.partyType ?? "retailer"),
          partyId: String(row.partyId ?? ""),
          customer: String(row.customer ?? ""),
          retailer: String(row.retailer ?? ""),
          product: canonicalProductName,
          productId,
          quantity: Number(row.quantity ?? 0),
          rate: Number(row.rate ?? 0),
          saleDate: String(row.saleDate ?? ""),
          status: String(row.status ?? ""),
          notes: String(row.notes ?? ""),
          gstin: importedGstin,
          ...(importedTaxRate !== undefined && Number.isFinite(importedTaxRate)
            ? { taxRate: importedTaxRate }
            : {}),
          invoiceId: String(row.invoiceId ?? ""),
        });

        updated++;
      }

      alert(`${updated} sales imported from Google Sheets!`);
    } catch (error) {
      console.error("Import failed:", error);
      alert("Could not import sales.");
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Sales Orders</h1>
          <p className="mt-1 text-gray-500">
            Record sales to customers or retailers and automatically update
            inventory.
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
          {editingSaleId ? "Edit Sale" : "Record Sale"}
        </h2>

        {!roleLoading && !canCreateSales && !editingSaleId && (
          <p className="mt-3 text-sm text-amber-700">
            You do not have permission to record new sales.
          </p>
        )}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <select
            value={partyType}
            onChange={(event) => {
              setPartyType(event.target.value as "customer" | "retailer");
              setPartyId("");
            }}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="customer">Customer</option>
            <option value="retailer">Retailer</option>
          </select>

          <select
            value={partyId}
            onChange={(event) => setPartyId(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">
              {partyType === "customer" ? "Select Customer" : "Select Retailer"}
            </option>
            {partyType === "customer"
              ? customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))
              : retailers.map((retailer) => (
                  <option key={retailer.id} value={retailer.id}>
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

          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
              ₹
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Rate per unit"
              value={saleRate}
              onChange={(event) => setSaleRate(event.target.value)}
              disabled={Boolean(editingSaleId && !canModifySales)}
              className="w-full rounded-lg border border-gray-300 py-2 pl-8 pr-3"
            />
          </div>

          <input
            type="text"
            placeholder="GSTIN (optional)"
            value={saleGstin}
            onChange={(event) => setSaleGstin(event.target.value.toUpperCase())}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            step="0.01"
            placeholder="GST rate % (optional)"
            value={saleTaxRate}
            onChange={(event) => setSaleTaxRate(event.target.value)}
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

          <input
            type="text"
            placeholder="Linked Sales Invoice ID (optional)"
            value={saleInvoiceId}
            onChange={(event) => setSaleInvoiceId(event.target.value)}
            disabled={Boolean(editingSaleId && !canModifySales)}
            className="rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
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
                <th className="px-6 py-3">Customer / Retailer</th>
                <th className="px-6 py-3">Product</th>
                <th className="px-6 py-3">Quantity</th>
                <th className="px-6 py-3">Rate</th>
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
                    colSpan={8}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No sales recorded yet.
                  </td>
                </tr>
              ) : (
                sales.map((sale) => (
                  <tr key={sale.id} className="border-t border-gray-100">
                    <td className="px-6 py-4">{getSalePartyLabel(sale)}</td>
                    <td className="px-6 py-4 font-medium">{sale.product}</td>
                    <td className="px-6 py-4">{sale.quantity}</td>
                    <td className="px-6 py-4">
                      ₹{Number(sale.rate ?? 0).toLocaleString("en-IN")}
                    </td>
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
                        {!sale.invoiceId && (
                          <button
                            onClick={() => generateInvoiceFromSale(sale)}
                            className="text-sm font-medium text-emerald-600 hover:text-emerald-800"
                          >
                            Generate Invoice
                          </button>
                        )}
                        {sale.invoiceId && (
                          <span className="text-xs text-gray-500">
                            Invoiced
                          </span>
                        )}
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
