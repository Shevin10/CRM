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

import { db, auth } from "@/lib/firebase";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import { normalizeProductName } from "@/lib/inventory";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";

type Sample = {
  id: string;
  recipientName: string;
  recipientType: string;
  product: string;
  quantity: number;
  previousStock?: number;
  sentDate: string;
  followUpDate: string;
  contactDetails: string;
  status: string;
  feedback: string;
  inventoryAdjusted?: boolean;
};

type SampleFields = Omit<Sample, "id" | "inventoryAdjusted">;

type InventoryProduct = {
  id: string;
  productName: string;
  currentStock: number;
  unitsSampled: number;
};

const STOCK_DEDUCT_STATUSES = [
  "Sent",
  "Delivered",
  "Follow-up Required",
  "Completed",
];

function shouldDeductStock(
  status: string,
  quantity: number
) {
  return (
    STOCK_DEDUCT_STATUSES.includes(status) &&
    quantity > 0
  );
}

export default function SamplingPage() {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [inventoryProducts, setInventoryProducts] =
    useState<InventoryProduct[]>([]);

  const [recipientName, setRecipientName] = useState("");
  const [recipientType, setRecipientType] =
    useState("Customer");
  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState("");
  const [sentDate, setSentDate] = useState("");
  const [followUpDate, setFollowUpDate] =
    useState("");
  const [contactDetails, setContactDetails] =
    useState("");
  const [status, setStatus] = useState("Planned");
  const [feedback, setFeedback] = useState("");

  const [editingId, setEditingId] =
    useState<string | null>(null);

  // =========================================================
  // LOAD SAMPLING RECORDS
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sampling"),
      (snapshot) => {
        const sampleList = snapshot.docs.map(
          (sampleDoc) => ({
            id: sampleDoc.id,
            ...sampleDoc.data(),
          })
        ) as Sample[];

        setSamples(sampleList);
      },
      (error) => {
        console.error(
          "Error loading samples:",
          error
        );
      }
    );

    return () => unsubscribe();
  }, []);

  // =========================================================
  // LOAD INVENTORY PRODUCTS
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        const products = snapshot.docs
          .map((inventoryDoc) => {
            const data = inventoryDoc.data();

            return {
              id: inventoryDoc.id,
              productName: String(
                data.productName ?? ""
              ),
              currentStock: Number(
                data.currentStock ?? 0
              ),
              unitsSampled: Number(
                data.unitsSampled ?? 0
              ),
            };
          })
          .filter(
            (item) =>
              item.productName.trim() !== ""
          )
          .sort((a, b) =>
            a.productName.localeCompare(
              b.productName
            )
          );

        setInventoryProducts(products);
      },
      (error) => {
        console.error(
          "Error loading inventory:",
          error
        );
      }
    );

    return () => unsubscribe();
  }, []);

  // =========================================================
  // RESET FORM
  // =========================================================

  function resetForm() {
    setRecipientName("");
    setRecipientType("Customer");
    setProduct("");
    setQuantity("");
    setSentDate("");
    setFollowUpDate("");
    setContactDetails("");
    setStatus("Planned");
    setFeedback("");
    setEditingId(null);
  }

  // =========================================================
  // FIND INVENTORY PRODUCT
  // =========================================================

  async function findInventoryProduct(
    productName: string
  ) {
    const inventoryQuery = query(
      collection(db, "inventory"),
      where(
        "productName",
        "==",
        productName.trim()
      ),
      limit(2)
    );

    const snapshot =
      await getDocs(inventoryQuery);

    if (snapshot.empty) {
      throw new Error(
        `Product "${productName}" was not found in Inventory.`
      );
    }

    if (snapshot.size > 1) {
      throw new Error(
        `Multiple inventory records found for "${productName}". Please keep only one inventory record for this product.`
      );
    }

    return snapshot.docs[0].ref;
  }

  function tryFindInventoryProductRef(productName: string) {
    const normalized = normalizeProductName(productName);

    if (!normalized) {
      return null;
    }

    const matches = inventoryProducts.filter(
      (product) =>
        normalizeProductName(product.productName) === normalized
    );

    if (matches.length !== 1) {
      return null;
    }

    return doc(db, "inventory", matches[0].id);
  }

  // =========================================================
  // ADD SAMPLE
  // =========================================================

  async function addSample() {
    const trimmedRecipient =
      recipientName.trim();

    const trimmedProduct =
      product.trim();

    const sampleQuantity =
      Number(quantity);

    if (
      !trimmedRecipient ||
      !trimmedProduct
    ) {
      alert(
        "Recipient name and product are required."
      );
      return;
    }

    if (
      !Number.isFinite(sampleQuantity) ||
      sampleQuantity <= 0
    ) {
      alert(
        "Quantity must be greater than 0."
      );
      return;
    }

    try {
      /*
       * Find the inventory document first.
       * Queries cannot be directly passed to
       * transaction.get().
       */
      const inventoryRef =
        await findInventoryProduct(
          trimmedProduct
        );

      const sampleRef = doc(
        collection(db, "sampling")
      );

      await runTransaction(
        db,
        async (transaction) => {
          const inventorySnapshot =
            await transaction.get(
              inventoryRef
            );

          if (
            !inventorySnapshot.exists()
          ) {
            throw new Error(
              "Inventory product no longer exists."
            );
          }

          const inventoryData =
            inventorySnapshot.data();

          const currentStock = Number(
            inventoryData.currentStock ?? 0
          );

          const adjusted =
            shouldDeductStock(
              status,
              sampleQuantity
            );

          const previousStock = currentStock;

          if (adjusted) {
            applyStockAdjustmentInTransaction(
              transaction,
              inventoryRef,
              inventoryData,
              doc(collection(db, "inventoryMovements")),
              {
                productId: inventorySnapshot.id,
                productName: trimmedProduct,
                quantityChange: -sampleQuantity,
                movementType: "Sampling",
                relatedDocumentId: sampleRef.id,
                relatedCollection: "sampling",
                performedBy:
                  auth.currentUser?.email ??
                  auth.currentUser?.uid ??
                  "",
                unitsSampledDelta: sampleQuantity,
              }
            );
          }

          transaction.set(sampleRef, {
            recipientName:
              trimmedRecipient,

            recipientType,

            product:
              trimmedProduct,

            quantity:
              sampleQuantity,

            previousStock,

            sentDate,

            followUpDate,

            contactDetails:
              contactDetails.trim(),

            status,

            feedback:
              feedback.trim(),

            inventoryAdjusted:
              adjusted,

            createdAt:
              serverTimestamp(),
          });
        }
      );

      resetForm();

      alert(
        "Sampling record added successfully."
      );
    } catch (error) {
      console.error(
        "Error adding sample:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not add sample."
      );
    }
  }

  // =========================================================
  // START EDITING
  // =========================================================

  function startEditing(sample: Sample) {
    setEditingId(sample.id);

    setRecipientName(
      sample.recipientName
    );

    setRecipientType(
      sample.recipientType
    );

    setProduct(sample.product);

    setQuantity(
      String(sample.quantity)
    );

    setSentDate(sample.sentDate);

    setFollowUpDate(
      sample.followUpDate
    );

    setContactDetails(
      sample.contactDetails
    );

    setStatus(sample.status);

    setFeedback(sample.feedback);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // =========================================================
  // UPDATE SAMPLE
  // =========================================================

  async function updateSampleRecord(
    id: string,
    nextData: SampleFields
  ) {
    const sampleRef = doc(db, "sampling", id);

    const newProduct = nextData.product.trim();
    const newQuantity = Number(nextData.quantity);

    if (!newProduct) {
      throw new Error("Product is required.");
    }

    if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
      throw new Error("Quantity must be greater than 0.");
    }

    const newAdjusted = shouldDeductStock(
      nextData.status,
      newQuantity
    );

    // Read the current sample before the transaction.
    const oldSampleSnapshot = await getDoc(sampleRef);

    if (!oldSampleSnapshot.exists()) {
      throw new Error("Sampling record no longer exists.");
    }

    const oldData = oldSampleSnapshot.data();

    const oldProduct = String(oldData.product ?? "").trim();
    const oldQuantity = Number(oldData.quantity ?? 0);

    // Older records may not have inventoryAdjusted.
    const oldAdjusted =
      oldData.inventoryAdjusted !== undefined
        ? oldData.inventoryAdjusted === true
        : shouldDeductStock(
            String(oldData.status ?? ""),
            oldQuantity
          );

    // Find the inventory document(s) before starting the transaction.
    const newInventoryRef = await findInventoryProduct(newProduct);

    let oldInventoryRef: typeof newInventoryRef | null = null;

    if (oldAdjusted && oldQuantity > 0 && oldProduct) {
      oldInventoryRef = await findInventoryProduct(oldProduct);
    }

    await runTransaction(db, async (transaction) => {
      // ALL reads happen before any writes.
      const currentSampleSnapshot = await transaction.get(sampleRef);

      if (!currentSampleSnapshot.exists()) {
        throw new Error("Sampling record no longer exists.");
      }

      const inventoryRefs = new Map<string, typeof newInventoryRef>();

      if (oldInventoryRef) {
        inventoryRefs.set(oldInventoryRef.path, oldInventoryRef);
      }

      if (newAdjusted) {
        inventoryRefs.set(newInventoryRef.path, newInventoryRef);
      }

      const inventorySnapshots = new Map<
        string,
        any
      >();

      for (const [path, ref] of inventoryRefs) {
        const snapshot = await transaction.get(ref);

        if (!snapshot.exists()) {
          throw new Error("An inventory product no longer exists.");
        }

        inventorySnapshots.set(path, snapshot);
      }

      // ---------------------------------------------------
      // CASE 1: NOT DEDUCTED -> DEDUCTED
      // Example: Planned -> Delivered
      // ---------------------------------------------------
      if (!oldAdjusted && newAdjusted) {
        const inventorySnapshot = inventorySnapshots.get(
          newInventoryRef.path
        );

        if (!inventorySnapshot) {
          throw new Error("New inventory product could not be found.");
        }

        const inventoryData = inventorySnapshot.data()!;
        const currentStock = Number(inventoryData.currentStock ?? 0);
        const currentUnitsSampled = Number(
          inventoryData.unitsSampled ?? 0
        );

        if (currentStock < newQuantity) {
          throw new Error(
            `Not enough stock for ${newProduct}. Available stock: ${currentStock}.`
          );
        }

        transaction.update(newInventoryRef, {
          currentStock: currentStock - newQuantity,
          unitsSampled: currentUnitsSampled + newQuantity,
        });
      }

      // ---------------------------------------------------
      // CASE 2: DEDUCTED -> NOT DEDUCTED
      // Example: Delivered -> Cancelled
      // ---------------------------------------------------
      else if (oldAdjusted && !newAdjusted) {
        if (!oldInventoryRef) {
          throw new Error("Original inventory product could not be found.");
        }

        const inventorySnapshot = inventorySnapshots.get(
          oldInventoryRef.path
        );

        if (!inventorySnapshot) {
          throw new Error("Original inventory product could not be found.");
        }

        const inventoryData = inventorySnapshot.data()!;
        const currentStock = Number(inventoryData.currentStock ?? 0);
        const currentUnitsSampled = Number(
          inventoryData.unitsSampled ?? 0
        );

        transaction.update(oldInventoryRef, {
          currentStock: currentStock + oldQuantity,
          unitsSampled: Math.max(
            0,
            currentUnitsSampled - oldQuantity
          ),
        });
      }

      // ---------------------------------------------------
      // CASE 3: DEDUCTED -> DEDUCTED, SAME PRODUCT
      // Example: Delivered -> Completed
      // No change if quantity is unchanged.
      // ---------------------------------------------------
      else if (
        oldAdjusted &&
        newAdjusted &&
        oldProduct === newProduct
      ) {
        const inventorySnapshot = inventorySnapshots.get(
          newInventoryRef.path
        );

        if (!inventorySnapshot) {
          throw new Error("Inventory product could not be found.");
        }

        const inventoryData = inventorySnapshot.data()!;
        const currentStock = Number(inventoryData.currentStock ?? 0);
        const currentUnitsSampled = Number(
          inventoryData.unitsSampled ?? 0
        );

        const quantityDifference = newQuantity - oldQuantity;
        const updatedStock = currentStock - quantityDifference;
        const updatedUnitsSampled =
          currentUnitsSampled + quantityDifference;

        if (updatedStock < 0) {
          throw new Error(
            `Not enough stock for ${newProduct}. Available stock: ${currentStock}.`
          );
        }

        if (updatedUnitsSampled < 0) {
          throw new Error(
            "Sample count cannot become negative."
          );
        }

        // If quantity did not change, this is a no-op for inventory.
        if (quantityDifference !== 0) {
          transaction.update(newInventoryRef, {
            currentStock: updatedStock,
            unitsSampled: updatedUnitsSampled,
          });
        }
      }

      // ---------------------------------------------------
      // CASE 4: DEDUCTED -> DEDUCTED, DIFFERENT PRODUCT
      // Example: Water -> Juice
      // ---------------------------------------------------
      else if (
        oldAdjusted &&
        newAdjusted &&
        oldProduct !== newProduct
      ) {
        if (!oldInventoryRef) {
          throw new Error("Original inventory product could not be found.");
        }

        const oldInventorySnapshot = inventorySnapshots.get(
          oldInventoryRef.path
        );
        const newInventorySnapshot = inventorySnapshots.get(
          newInventoryRef.path
        );

        if (!oldInventorySnapshot || !newInventorySnapshot) {
          throw new Error("Inventory product could not be found.");
        }

        const oldInventoryData = oldInventorySnapshot.data()!;
        const oldStock = Number(oldInventoryData.currentStock ?? 0);
        const oldUnitsSampled = Number(
          oldInventoryData.unitsSampled ?? 0
        );

        const newInventoryData = newInventorySnapshot.data()!;
        const newStock = Number(newInventoryData.currentStock ?? 0);
        const newUnitsSampled = Number(
          newInventoryData.unitsSampled ?? 0
        );

        if (newStock < newQuantity) {
          throw new Error(
            `Not enough stock for ${newProduct}. Available stock: ${newStock}.`
          );
        }

        transaction.update(oldInventoryRef, {
          currentStock: oldStock + oldQuantity,
          unitsSampled: Math.max(
            0,
            oldUnitsSampled - oldQuantity
          ),
        });

        transaction.update(newInventoryRef, {
          currentStock: newStock - newQuantity,
          unitsSampled: newUnitsSampled + newQuantity,
        });
      }

      // ---------------------------------------------------
      // UPDATE SAMPLING RECORD
      // ---------------------------------------------------
      transaction.update(sampleRef, {
        ...nextData,
        quantity: newQuantity,
        inventoryAdjusted: newAdjusted,
        updatedAt: serverTimestamp(),
      });
    });
  }

  // =========================================================
  // SAVE EDIT
  // =========================================================

  async function updateSample() {
    if (!editingId) {
      return;
    }

    const trimmedRecipient =
      recipientName.trim();

    const trimmedProduct =
      product.trim();

    const sampleQuantity =
      Number(quantity);

    if (
      !trimmedRecipient ||
      !trimmedProduct
    ) {
      alert(
        "Recipient name and product are required."
      );
      return;
    }

    if (
      !Number.isFinite(sampleQuantity) ||
      sampleQuantity <= 0
    ) {
      alert(
        "Quantity must be greater than 0."
      );
      return;
    }

    try {
      await updateSampleRecord(
        editingId,
        {
          recipientName:
            trimmedRecipient,

          recipientType,

          product:
            trimmedProduct,

          quantity:
            sampleQuantity,

          sentDate,

          followUpDate,

          contactDetails:
            contactDetails.trim(),

          status,

          feedback:
            feedback.trim(),
        }
      );

      resetForm();

      alert(
        "Sampling record updated successfully."
      );
    } catch (error) {
      console.error(
        "Error updating sample:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not update sample."
      );
    }
  }

  // =========================================================
  // DELETE SAMPLE
  // =========================================================

  async function deleteSample(
    id: string
  ) {
    const confirmed =
      window.confirm(
        "Are you sure you want to delete this sampling record?"
      );

    if (!confirmed) {
      return;
    }

    try {
      const sampleRef = doc(
        db,
        "sampling",
        id
      );

      /*
       * Read the sample first so we know which
       * inventory product needs to be restored.
       */
      const sampleSnapshot =
        await getDocs(
          query(
            collection(db, "sampling"),
            where("__name__", "==", id),
            limit(1)
          )
        );

      if (
        sampleSnapshot.empty
      ) {
        throw new Error(
          "Sampling record no longer exists."
        );
      }

      const sampleData =
        sampleSnapshot.docs[0].data();

      const wasAdjusted =
        sampleData.inventoryAdjusted ===
        true;

      const sampleProduct =
        String(
          sampleData.product ?? ""
        ).trim();

      const sampleQuantity =
        Number(
          sampleData.quantity ?? 0
        );

      const inventoryRef =
        wasAdjusted && sampleQuantity > 0
          ? tryFindInventoryProductRef(sampleProduct)
          : null;

      await runTransaction(
        db,
        async (transaction) => {
          const currentSample =
            await transaction.get(
              sampleRef
            );

          if (
            !currentSample.exists()
          ) {
            throw new Error(
              "Sampling record no longer exists."
            );
          }

          if (inventoryRef) {
            const inventorySnapshot =
              await transaction.get(
                inventoryRef
              );

            if (inventorySnapshot.exists()) {
              const inventoryData =
                inventorySnapshot.data();

              const currentStock =
                Number(
                  inventoryData
                    .currentStock ?? 0
                );

              const currentUnitsSampled =
                Number(
                  inventoryData
                    .unitsSampled ?? 0
                );

              transaction.update(
                inventoryRef,
                {
                  currentStock:
                    currentStock +
                    sampleQuantity,

                  unitsSampled:
                    Math.max(
                      0,
                      currentUnitsSampled -
                        sampleQuantity
                    ),
                }
              );
            }
          }

          transaction.delete(
            sampleRef
          );
        }
      );

      if (
        editingId === id
      ) {
        resetForm();
      }

      alert(
        "Sampling record deleted successfully."
      );
    } catch (error) {
      console.error(
        "Error deleting sample:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not delete sample."
      );
    }
  }

  // =========================================================
  // GOOGLE SHEETS EXPORT
  // =========================================================

  async function handleExport() {
    try {
      await exportToGoogleSheets(
        "Sampling",
        samples
      );

      alert(
        "Sampling data exported to Google Sheets!"
      );
    } catch (error) {
      console.error(
        "Export failed:",
        error
      );

      alert(
        "Could not export sampling data."
      );
    }
  }

  // =========================================================
  // GOOGLE SHEETS IMPORT
  // =========================================================

  async function handleImport() {
    const confirmed =
      window.confirm(
        "Import changes from Google Sheets into Firebase?"
      );

    if (!confirmed) {
      return;
    }

    try {
      const rows =
        await importFromGoogleSheets(
          "Sampling"
        );

      let updated = 0;

      for (const row of rows) {
        if (!row.id) {
          continue;
        }

        await updateSampleRecord(
          String(row.id),
          {
            recipientName:
              String(
                row.recipientName ??
                  ""
              ).trim(),

            recipientType:
              String(
                row.recipientType ??
                  ""
              ),

            product:
              String(
                row.product ?? ""
              ).trim(),

            quantity:
              Number(
                row.quantity ?? 0
              ),

            sentDate:
              String(
                row.sentDate ?? ""
              ),

            followUpDate:
              String(
                row.followUpDate ??
                  ""
              ),

            contactDetails:
              String(
                row.contactDetails ??
                  ""
              ).trim(),

            status:
              String(
                row.status ?? ""
              ),

            feedback:
              String(
                row.feedback ?? ""
              ).trim(),
          }
        );

        updated++;
      }

      alert(
        `${updated} sampling records imported from Google Sheets!`
      );
    } catch (error) {
      console.error(
        "Import failed:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not import sampling data."
      );
    }
  }

  // =========================================================
  // UI
  // =========================================================

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">
            Sampling
          </h1>

          <p className="mt-1 text-gray-500">
            Track product samples and follow-ups.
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

      {/* FORM */}
      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingId
            ? "Edit Sampling Record"
            : "Add Sampling Record"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Recipient Name"
            value={recipientName}
            onChange={(e) =>
              setRecipientName(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={recipientType}
            onChange={(e) =>
              setRecipientType(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Customer">
              Customer
            </option>

            <option value="Influencer">
              Influencer
            </option>

            <option value="Retailer">
              Retailer
            </option>

            <option value="Corporate">
              Corporate
            </option>

            <option value="Event">
              Event
            </option>

            <option value="Other">
              Other
            </option>
          </select>

          {/* PRODUCT */}
          <select
            value={product}
            onChange={(e) =>
              setProduct(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">
              Select Product
            </option>

            {product &&
              !inventoryProducts.some(
                (item) =>
                  item.productName ===
                  product
              ) && (
                <option value={product}>
                  {product}
                </option>
              )}

            {inventoryProducts.map(
              (item) => (
                <option
                  key={item.id}
                  value={
                    item.productName
                  }
                >
                  {item.productName} —{" "}
                  {item.currentStock} in stock
                </option>
              )
            )}
          </select>

          <input
            type="number"
            min="1"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) =>
              setQuantity(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Sent Date
            </label>

            <input
              type="date"
              value={sentDate}
              onChange={(e) =>
                setSentDate(
                  e.target.value
                )
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Follow-up Date
            </label>

            <input
              type="date"
              value={followUpDate}
              onChange={(e) =>
                setFollowUpDate(
                  e.target.value
                )
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <input
            type="text"
            placeholder="Phone / Email"
            value={contactDetails}
            onChange={(e) =>
              setContactDetails(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={status}
            onChange={(e) =>
              setStatus(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Planned">
              Planned
            </option>

            <option value="Sent">
              Sent
            </option>

            <option value="Delivered">
              Delivered
            </option>

            <option value="Follow-up Required">
              Follow-up Required
            </option>

            <option value="Completed">
              Completed
            </option>

            <option value="Cancelled">
              Cancelled
            </option>
          </select>

          <textarea
            placeholder="Feedback / Notes"
            value={feedback}
            onChange={(e) =>
              setFeedback(
                e.target.value
              )
            }
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={
              editingId
                ? updateSample
                : addSample
            }
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId
              ? "Save Changes"
              : "Add Sample"}
          </button>

          {editingId && (
            <button
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* TABLE */}
      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">
            Sampling Records
          </h2>

          <span className="text-sm text-gray-500">
            {samples.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">
                  Recipient
                </th>

                <th className="px-6 py-3">
                  Type
                </th>

                <th className="px-6 py-3">
                  Product
                </th>

                <th className="px-6 py-3">
                  Qty
                </th>

                <th className="px-6 py-3">
                  Previous Stock
                </th>

                <th className="px-6 py-3">
                  Sent
                </th>

                <th className="px-6 py-3">
                  Follow-up
                </th>

                <th className="px-6 py-3">
                  Status
                </th>

                <th className="px-6 py-3">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody>
              {samples.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No sampling records added yet.
                  </td>
                </tr>
              ) : (
                samples.map(
                  (sample) => (
                    <tr
                      key={sample.id}
                      className="border-t border-gray-100"
                    >
                      <td className="px-6 py-4">
                        <div className="font-medium">
                          {
                            sample.recipientName
                          }
                        </div>

                        {sample.contactDetails && (
                          <div className="text-xs text-gray-500">
                            {
                              sample.contactDetails
                            }
                          </div>
                        )}

                        {sample.feedback && (
                          <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                            {
                              sample.feedback
                            }
                          </div>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        {
                          sample.recipientType
                        }
                      </td>

                      <td className="px-6 py-4">
                        {sample.product}
                      </td>

                      <td className="px-6 py-4">
                        {sample.quantity}
                      </td>

                      <td className="px-6 py-4">
                        {sample.previousStock !== undefined
                          ? sample.previousStock
                          : "—"}
                      </td>

                      <td className="whitespace-nowrap px-6 py-4">
                        {
                          sample.sentDate ||
                          "—"
                        }
                      </td>

                      <td className="whitespace-nowrap px-6 py-4">
                        {
                          sample.followUpDate ||
                          "—"
                        }
                      </td>

                      <td className="px-6 py-4">
                        <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                          {sample.status}
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex gap-3">
                          <button
                            onClick={() =>
                              startEditing(
                                sample
                              )
                            }
                            className="text-sm font-medium text-blue-600 hover:text-blue-800"
                          >
                            Edit
                          </button>

                          <button
                            onClick={() =>
                              deleteSample(
                                sample.id
                              )
                            }
                            className="text-sm font-medium text-red-600 hover:text-red-800"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                )
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}