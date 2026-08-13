"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { FileDown, Plus, Trash2 } from "lucide-react";

import { db, auth } from "@/lib/firebase";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import { mapInventoryDoc, type InventoryProduct } from "@/lib/inventory";
import { downloadInvoicePdf } from "@/lib/invoicePdf";
import {
  calculateInvoiceTotals,
  calculateLineAmount,
  createEmptyLineItem,
  formatCurrency,
  formatDate,
  generateInvoiceNumber,
  normalizeLineItem,
  type Invoice,
  type InvoiceType,
  type LineItem,
} from "@/lib/invoices";

function getTodayDate() {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

function normalizeLineItems(items: LineItem[]): LineItem[] {
  return items.map((item) => normalizeLineItem(item));
}

function buildInvoiceFromForm(
  id: string,
  invoiceNumber: string,
  type: InvoiceType,
  invoiceDate: string,
  dueDate: string,
  partyName: string,
  partyAddress: string,
  partyPhone: string,
  partyEmail: string,
  partyGstin: string,
  lineItems: LineItem[],
  taxRate: number,
  notes: string,
  status: string
): Invoice {
  const normalizedItems = normalizeLineItems(lineItems);
  const totals = calculateInvoiceTotals(normalizedItems, taxRate);

  return {
    id,
    invoiceNumber,
    type,
    invoiceDate,
    dueDate,
    partyName: partyName.trim(),
    partyAddress: partyAddress.trim(),
    partyPhone: partyPhone.trim(),
    partyEmail: partyEmail.trim(),
    partyGstin: partyGstin.trim(),
    lineItems: normalizedItems,
    subtotal: totals.subtotal,
    taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
    notes: notes.trim(),
    status,
  };
}

type InvoicesPageInnerProps = {
  lockedType?: InvoiceType;
  pageTitle?: string;
  pageDescription?: string;
};

export function InvoicesPageInner({
  lockedType,
  pageTitle = "Invoices",
  pageDescription = "Create sales and purchase invoices, then download them as PDF.",
}: InvoicesPageInnerProps = {}) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [inventoryProducts, setInventoryProducts] = useState<
    InventoryProduct[]
  >([]);
  const [filterType, setFilterType] = useState<"all" | InvoiceType>(
    lockedType ?? "all"
  );

  const [type, setType] = useState<InvoiceType>(lockedType ?? "sales");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(getTodayDate());
  const [dueDate, setDueDate] = useState("");
  const [partyName, setPartyName] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyEmail, setPartyEmail] = useState("");
  const [partyGstin, setPartyGstin] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([
    createEmptyLineItem(),
  ]);
  const [taxRate, setTaxRate] = useState("18");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("Draft");
  const [editingId, setEditingId] = useState<string | null>(null);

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

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "invoices"),
      (snapshot) => {
        const invoiceList = snapshot.docs.map((document) => {
          const data = document.data();

          return {
            id: document.id,
            invoiceNumber: String(data.invoiceNumber ?? ""),
            type: (data.type === "purchase" ? "purchase" : "sales") as InvoiceType,
            invoiceDate: String(data.invoiceDate ?? ""),
            dueDate: String(data.dueDate ?? ""),
            partyName: String(data.partyName ?? ""),
            partyAddress: String(data.partyAddress ?? ""),
            partyPhone: String(data.partyPhone ?? ""),
            partyEmail: String(data.partyEmail ?? ""),
            partyGstin: String(data.partyGstin ?? ""),
            lineItems: normalizeLineItems(
              Array.isArray(data.lineItems)
                ? data.lineItems.map((item) =>
                    normalizeLineItem(item as Partial<LineItem>)
                  )
                : []
            ),
            subtotal: Number(data.subtotal ?? 0),
            taxRate: Number(data.taxRate ?? 0),
            taxAmount: Number(data.taxAmount ?? 0),
            total: Number(data.total ?? 0),
            notes: String(data.notes ?? ""),
            status: String(data.status ?? "Draft"),
          } satisfies Invoice;
        });

        invoiceList.sort((a, b) =>
          b.invoiceDate.localeCompare(a.invoiceDate)
        );

        setInvoices(invoiceList);
      },
      (error) => {
        console.error("Error loading invoices:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  const previewTotals = useMemo(
    () => calculateInvoiceTotals(lineItems, Number(taxRate) || 0),
    [lineItems, taxRate]
  );

  const filteredInvoices = useMemo(() => {
    if (filterType === "all") return invoices;
    return invoices.filter((invoice) => invoice.type === filterType);
  }, [filterType, invoices]);

  function resetForm() {
    setType(lockedType ?? "sales");
    setInvoiceNumber("");
    setInvoiceDate(getTodayDate());
    setDueDate("");
    setPartyName("");
    setPartyAddress("");
    setPartyPhone("");
    setPartyEmail("");
    setPartyGstin("");
    setLineItems([createEmptyLineItem()]);
    setTaxRate("18");
    setNotes("");
    setStatus("Draft");
    setEditingId(null);
  }

  function handleTypeChange(nextType: InvoiceType) {
    if (lockedType) return;

    setType(nextType);

    if (!editingId) {
      const count = invoices.filter((invoice) => invoice.type === nextType).length;
      setInvoiceNumber(generateInvoiceNumber(nextType, count));
      setLineItems([createEmptyLineItem()]);
    }
  }

  useEffect(() => {
    if (!editingId && !invoiceNumber) {
      const count = invoices.filter((invoice) => invoice.type === type).length;
      setInvoiceNumber(generateInvoiceNumber(type, count));
    }
  }, [editingId, invoiceNumber, invoices, type]);

  function updateLineItem(
    index: number,
    field: keyof LineItem,
    value: string
  ) {
    setLineItems((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const nextItem = { ...item };

        if (field === "description" || field === "sku") {
          nextItem[field] = value;
        } else if (field === "productId") {
          const product = inventoryProducts.find(
            (inventoryProduct) => inventoryProduct.id === value
          );

          nextItem.productId = value;
          nextItem.description = product?.productName ?? "";
          nextItem.sku = product?.sku ?? "";
        } else {
          const numericValue = Number(value);
          nextItem[field] = Number.isFinite(numericValue) ? numericValue : 0;
          nextItem.amount = calculateLineAmount(
            nextItem.quantity,
            nextItem.rate
          );
        }

        return nextItem;
      })
    );
  }

  function addLineItem() {
    setLineItems((current) => [...current, createEmptyLineItem()]);
  }

  function removeLineItem(index: number) {
    setLineItems((current) => {
      if (current.length === 1) return current;
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  }

  function validateForm() {
    if (!partyName.trim()) {
      alert(
        type === "sales"
          ? "Customer name is required."
          : "Vendor name is required."
      );
      return false;
    }

    if (!invoiceDate) {
      alert("Invoice date is required.");
      return false;
    }

    const validItems = lineItems.filter((item) => {
      if (type === "sales" || type === "purchase") {
        return item.productId && item.quantity > 0;
      }

      return item.description.trim() && item.quantity > 0;
    });

    if (validItems.length === 0) {
      alert("Add at least one line item with a product and quantity.");
      return false;
    }

    return true;
  }

  function getFormInvoice(id = editingId ?? "preview") {
    return buildInvoiceFromForm(
      id,
      invoiceNumber,
      type,
      invoiceDate,
      dueDate,
      partyName,
      partyAddress,
      partyPhone,
      partyEmail,
      partyGstin,
      lineItems,
      Number(taxRate) || 0,
      notes,
      status
    );
  }

  async function saveInvoice() {
    if (!validateForm()) return;

    const invoice = getFormInvoice();
    const validLineItems = invoice.lineItems.filter(
      (item) => item.productId && item.quantity > 0
    );

    const payload = {
      invoiceNumber: invoice.invoiceNumber,
      type: invoice.type,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      partyName: invoice.partyName,
      partyAddress: invoice.partyAddress,
      partyPhone: invoice.partyPhone,
      partyEmail: invoice.partyEmail,
      partyGstin: invoice.partyGstin,
      lineItems: validLineItems,
      subtotal: invoice.subtotal,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      total: invoice.total,
      notes: invoice.notes,
      status: invoice.status,
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, "invoices", editingId), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else if (invoice.type === "sales") {
        const invoiceRef = doc(collection(db, "invoices"));
        const deductions = new Map<
          string,
          { quantity: number; description: string }
        >();

        for (const item of validLineItems) {
          const existing = deductions.get(item.productId);

          if (existing) {
            existing.quantity += item.quantity;
          } else {
            deductions.set(item.productId, {
              quantity: item.quantity,
              description: item.description,
            });
          }
        }

        await runTransaction(db, async (transaction) => {
          for (const [productId, deduction] of deductions) {
            const inventoryRef = doc(db, "inventory", productId);
            const inventorySnapshot = await transaction.get(inventoryRef);

            if (!inventorySnapshot.exists()) {
              throw new Error(
                `Inventory product "${deduction.description}" no longer exists.`
              );
            }

            applyStockAdjustmentInTransaction(
              transaction,
              inventoryRef,
              inventorySnapshot.data() ?? {},
              doc(collection(db, "inventoryMovements")),
              {
                productId,
                productName: deduction.description,
                quantityChange: -deduction.quantity,
                movementType: "Sales Invoice",
                relatedDocumentId: invoiceRef.id,
                relatedCollection: "invoices",
                performedBy:
                  auth.currentUser?.email ?? auth.currentUser?.uid ?? "",
                unitsSoldDelta: deduction.quantity,
              }
            );
          }

          transaction.set(invoiceRef, {
            ...payload,
            inventoryAdjusted: true,
            createdAt: serverTimestamp(),
          });
        });
      } else {
        const invoiceRef = doc(collection(db, "invoices"));
        const additions = validLineItems.filter((item) => item.productId);

        if (additions.length > 0) {
          await runTransaction(db, async (transaction) => {
            for (const item of additions) {
              const inventoryRef = doc(db, "inventory", item.productId);
              const inventorySnapshot = await transaction.get(inventoryRef);

              if (!inventorySnapshot.exists()) {
                throw new Error(
                  `Inventory product "${item.description}" no longer exists.`
                );
              }

              applyStockAdjustmentInTransaction(
                transaction,
                inventoryRef,
                inventorySnapshot.data() ?? {},
                doc(collection(db, "inventoryMovements")),
                {
                  productId: item.productId,
                  productName: item.description,
                  quantityChange: item.quantity,
                  movementType: "Purchase Invoice",
                  relatedDocumentId: invoiceRef.id,
                  relatedCollection: "invoices",
                  performedBy:
                    auth.currentUser?.email ?? auth.currentUser?.uid ?? "",
                }
              );
            }

            transaction.set(invoiceRef, {
              ...payload,
              inventoryAdjusted: true,
              createdAt: serverTimestamp(),
            });
          });
        } else {
          await addDoc(collection(db, "invoices"), {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      }

      resetForm();
    } catch (error) {
      console.error("Error saving invoice:", error);
      alert(
        error instanceof Error ? error.message : "Could not save invoice."
      );
    }
  }

  function startEditing(invoice: Invoice) {
    setEditingId(invoice.id);
    setType(invoice.type);
    setInvoiceNumber(invoice.invoiceNumber);
    setInvoiceDate(invoice.invoiceDate);
    setDueDate(invoice.dueDate);
    setPartyName(invoice.partyName);
    setPartyAddress(invoice.partyAddress);
    setPartyPhone(invoice.partyPhone);
    setPartyEmail(invoice.partyEmail);
    setPartyGstin(invoice.partyGstin);
    setLineItems(
      invoice.lineItems.length > 0
        ? invoice.lineItems
        : [createEmptyLineItem()]
    );
    setTaxRate(String(invoice.taxRate));
    setNotes(invoice.notes);
    setStatus(invoice.status);

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteInvoice(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this invoice?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "invoices", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting invoice:", error);
      alert("Could not delete invoice.");
    }
  }

  async function handlePreviewPdf() {
    if (!validateForm()) return;
    await downloadInvoicePdf(getFormInvoice());
  }

  const partyLabel = type === "sales" ? "Customer" : "Vendor";

  return (
    <div>
      <div>
        <h1 className="text-2xl font-bold">{pageTitle}</h1>
        <p className="mt-1 text-gray-500">{pageDescription}</p>
      </div>

      <div className="mt-8 max-w-5xl rounded-xl border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">
            {editingId ? "Edit Invoice" : "Create Invoice"}
          </h2>

          {!lockedType && (
            <div className="flex rounded-lg border border-gray-200 p-1">
              <button
                type="button"
                onClick={() => handleTypeChange("sales")}
                className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                  type === "sales"
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                Sales Invoice
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange("purchase")}
                className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                  type === "purchase"
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                Purchase Invoice
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <input
            type="text"
            placeholder="Invoice Number"
            value={invoiceNumber}
            onChange={(event) => setInvoiceNumber(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Invoice Date
            </label>
            <input
              type="date"
              value={invoiceDate}
              onChange={(event) => setInvoiceDate(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Due Date
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Draft">Draft</option>
            <option value="Issued">Issued</option>
            <option value="Paid">Paid</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        <div className="mt-6">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
            {partyLabel} Details
          </h3>

          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <input
              type="text"
              placeholder={`${partyLabel} Name`}
              value={partyName}
              onChange={(event) => setPartyName(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
            />

            <textarea
              placeholder={`${partyLabel} Address`}
              value={partyAddress}
              onChange={(event) => setPartyAddress(event.target.value)}
              className="min-h-20 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
            />

            <input
              type="text"
              placeholder="Phone"
              value={partyPhone}
              onChange={(event) => setPartyPhone(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2"
            />

            <input
              type="email"
              placeholder="Email"
              value={partyEmail}
              onChange={(event) => setPartyEmail(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2"
            />

            <input
              type="text"
              placeholder="GSTIN"
              value={partyGstin}
              onChange={(event) => setPartyGstin(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
            />
          </div>
        </div>

        <div className="mt-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
              Line Items
            </h3>

            <button
              type="button"
              onClick={addLineItem}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50"
            >
              <Plus size={16} />
              Add Item
            </button>
          </div>

          <div className="mt-3 space-y-3">
            {lineItems.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-lg border border-gray-200 p-4 md:grid-cols-[2fr_1fr_1fr_1fr_auto]"
              >
                {type === "sales" || type === "purchase" ? (
                  <select
                    value={item.productId}
                    onChange={(event) =>
                      updateLineItem(index, "productId", event.target.value)
                    }
                    className="rounded-lg border border-gray-300 bg-white px-3 py-2"
                  >
                    <option value="">Select Product</option>
                    {item.productId &&
                      !inventoryProducts.some(
                        (product) => product.id === item.productId
                      ) && (
                        <option value={item.productId}>
                          {item.description || "Unknown product"}
                        </option>
                      )}
                    {inventoryProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.productName}
                        {product.sku ? ` (${product.sku})` : ""} —{" "}
                        {product.currentStock} in stock
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Description"
                    value={item.description}
                    onChange={(event) =>
                      updateLineItem(index, "description", event.target.value)
                    }
                    className="rounded-lg border border-gray-300 px-3 py-2"
                  />
                )}

                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="Qty"
                  value={item.quantity || ""}
                  onChange={(event) =>
                    updateLineItem(index, "quantity", event.target.value)
                  }
                  className="rounded-lg border border-gray-300 px-3 py-2"
                />

                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Rate"
                  value={item.rate || ""}
                  onChange={(event) =>
                    updateLineItem(index, "rate", event.target.value)
                  }
                  className="rounded-lg border border-gray-300 px-3 py-2"
                />

                <div className="flex items-center rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium">
                  {formatCurrency(item.amount)}
                </div>

                <button
                  type="button"
                  onClick={() => removeLineItem(index)}
                  disabled={lineItems.length === 1}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Remove line item"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-[1fr_280px]">
          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2"
          />

          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Subtotal</span>
              <span>{formatCurrency(previewTotals.subtotal)}</span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 text-sm text-gray-600">
              <span>Tax (%)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={taxRate}
                onChange={(event) => setTaxRate(event.target.value)}
                className="w-24 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-right"
              />
            </div>

            <div className="mt-3 flex items-center justify-between text-sm text-gray-600">
              <span>Tax Amount</span>
              <span>{formatCurrency(previewTotals.taxAmount)}</span>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-4 text-base font-semibold">
              <span>Total</span>
              <span>{formatCurrency(previewTotals.total)}</span>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={saveInvoice}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Save Invoice"}
          </button>

          <button
            type="button"
            onClick={handlePreviewPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <FileDown size={16} />
            Download PDF
          </button>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">Saved Invoices</h2>

          <div className="flex items-center gap-3">
            {!lockedType ? (
              <select
                value={filterType}
                onChange={(event) =>
                  setFilterType(event.target.value as "all" | InvoiceType)
                }
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                <option value="all">All Types</option>
                <option value="sales">Sales</option>
                <option value="purchase">Purchase</option>
              </select>
            ) : null}

            <span className="text-sm text-gray-500">
              {filteredInvoices.length} total
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Invoice</th>
                <th className="px-6 py-3">Type</th>
                <th className="px-6 py-3">Party</th>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Total</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No invoices created yet.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((invoice) => (
                  <tr
                    key={invoice.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4 font-medium">
                      {invoice.invoiceNumber}
                    </td>

                    <td className="px-6 py-4">
                      <span
                        className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${
                          invoice.type === "sales"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-blue-100 text-blue-700"
                        }`}
                      >
                        {invoice.type === "sales" ? "Sales" : "Purchase"}
                      </span>
                    </td>

                    <td className="px-6 py-4">{invoice.partyName || "—"}</td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {formatDate(invoice.invoiceDate)}
                    </td>

                    <td className="px-6 py-4">
                      {formatCurrency(invoice.total)}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {invoice.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={async () => downloadInvoicePdf(invoice)}
                          className="text-sm font-medium text-indigo-600 hover:text-indigo-800"
                        >
                          PDF
                        </button>

                        <button
                          type="button"
                          onClick={() => startEditing(invoice)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteInvoice(invoice.id)}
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
