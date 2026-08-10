"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";

type Retailer = {
  id: string;
  storeName: string;
  contactPerson: string;
  phone: string;
  email: string;
  location: string;
  retailerType: string;
  status: string;
  lastContacted: string;
  notes: string;
};

type Sale = {
  id: string;
  retailer: string;
  product: string;
  quantity: number;
  saleDate: string;
  status: string;
  notes: string;
  inventoryAdjusted?: boolean;
};

type InventoryProduct = {
  id: string;
  productName: string;
  currentStock: number;
  unitsSold: number;
};

const SALE_DEDUCT_STATUS = "Completed";

function shouldDeductSaleStock(
  status: string,
  quantity: number
) {
  return (
    status === SALE_DEDUCT_STATUS &&
    quantity > 0
  );
}

export default function RetailPage() {
  // =========================================================
  // RETAILERS
  // =========================================================

  const [retailers, setRetailers] =
    useState<Retailer[]>([]);

  const [storeName, setStoreName] =
    useState("");

  const [contactPerson, setContactPerson] =
    useState("");

  const [phone, setPhone] =
    useState("");

  const [email, setEmail] =
    useState("");

  const [location, setLocation] =
    useState("");

  const [retailerType, setRetailerType] =
    useState("Supermarket");

  const [status, setStatus] =
    useState("Lead");

  const [lastContacted, setLastContacted] =
    useState("");

  const [notes, setNotes] =
    useState("");

  const [editingId, setEditingId] =
    useState<string | null>(null);

  // =========================================================
  // SALES
  // =========================================================

  const [sales, setSales] =
    useState<Sale[]>([]);

  const [inventoryProducts, setInventoryProducts] =
    useState<InventoryProduct[]>([]);

  const [saleRetailer, setSaleRetailer] =
    useState("");

  const [saleProduct, setSaleProduct] =
    useState("");

  const [saleQuantity, setSaleQuantity] =
    useState("");

  const [saleDate, setSaleDate] =
    useState("");

  const [saleStatus, setSaleStatus] =
    useState("Pending");

  const [saleNotes, setSaleNotes] =
    useState("");

  const [editingSaleId, setEditingSaleId] =
    useState<string | null>(null);

  // =========================================================
  // LOAD RETAILERS
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "retailers"),
      (snapshot) => {
        const retailerList =
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })) as Retailer[];

        setRetailers(retailerList);
      },
      (error) => {
        console.error(
          "Error loading retailers:",
          error
        );
      }
    );

    return () => unsubscribe();
  }, []);

  // =========================================================
  // LOAD SALES
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sales"),
      (snapshot) => {
        const saleList =
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })) as Sale[];

        setSales(saleList);
      },
      (error) => {
        console.error(
          "Error loading sales:",
          error
        );
      }
    );

    return () => unsubscribe();
  }, []);

  // =========================================================
  // LOAD INVENTORY
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        const productList =
          snapshot.docs
            .map((document) => {
              const data =
                document.data();

              return {
                id: document.id,

                productName: String(
                  data.productName ?? ""
                ),

                currentStock: Number(
                  data.currentStock ?? 0
                ),

                unitsSold: Number(
                  data.unitsSold ?? 0
                ),
              };
            })
            .filter(
              (product) =>
                product.productName.trim() !== ""
            )
            .sort((a, b) =>
              a.productName.localeCompare(
                b.productName
              )
            );

        setInventoryProducts(
          productList
        );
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
  // RESET RETAILER FORM
  // =========================================================

  function resetRetailerForm() {
    setStoreName("");
    setContactPerson("");
    setPhone("");
    setEmail("");
    setLocation("");
    setRetailerType("Supermarket");
    setStatus("Lead");
    setLastContacted("");
    setNotes("");
    setEditingId(null);
  }

  // =========================================================
  // ADD RETAILER
  // =========================================================

  async function addRetailer() {
    if (!storeName.trim()) {
      alert("Store name is required.");
      return;
    }

    try {
      await addDoc(
        collection(db, "retailers"),
        {
          storeName:
            storeName.trim(),

          contactPerson:
            contactPerson.trim(),

          phone:
            phone.trim(),

          email:
            email.trim(),

          location:
            location.trim(),

          retailerType,

          status,

          lastContacted,

          notes:
            notes.trim(),

          createdAt:
            serverTimestamp(),
        }
      );

      resetRetailerForm();
    } catch (error) {
      console.error(
        "Error adding retailer:",
        error
      );

      alert(
        "Could not add retailer."
      );
    }
  }

  // =========================================================
  // EDIT RETAILER
  // =========================================================

  function startEditingRetailer(
    retailer: Retailer
  ) {
    setEditingId(retailer.id);

    setStoreName(
      retailer.storeName
    );

    setContactPerson(
      retailer.contactPerson
    );

    setPhone(
      retailer.phone
    );

    setEmail(
      retailer.email
    );

    setLocation(
      retailer.location
    );

    setRetailerType(
      retailer.retailerType
    );

    setStatus(
      retailer.status
    );

    setLastContacted(
      retailer.lastContacted
    );

    setNotes(
      retailer.notes
    );

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // =========================================================
  // UPDATE RETAILER
  // =========================================================

  async function updateRetailer() {
    if (!editingId) return;

    if (!storeName.trim()) {
      alert("Store name is required.");
      return;
    }

    try {
      await updateDoc(
        doc(
          db,
          "retailers",
          editingId
        ),
        {
          storeName:
            storeName.trim(),

          contactPerson:
            contactPerson.trim(),

          phone:
            phone.trim(),

          email:
            email.trim(),

          location:
            location.trim(),

          retailerType,

          status,

          lastContacted,

          notes:
            notes.trim(),

          updatedAt:
            serverTimestamp(),
        }
      );

      resetRetailerForm();
    } catch (error) {
      console.error(
        "Error updating retailer:",
        error
      );

      alert(
        "Could not update retailer."
      );
    }
  }

  // =========================================================
  // DELETE RETAILER
  // =========================================================

  async function deleteRetailer(
    id: string
  ) {
    const confirmed =
      window.confirm(
        "Are you sure you want to delete this retailer?"
      );

    if (!confirmed) return;

    try {
      await deleteDoc(
        doc(
          db,
          "retailers",
          id
        )
      );

      if (editingId === id) {
        resetRetailerForm();
      }
    } catch (error) {
      console.error(
        "Error deleting retailer:",
        error
      );

      alert(
        "Could not delete retailer."
      );
    }
  }

  // =========================================================
  // RETAILER EXPORT
  // =========================================================

  async function handleRetailerExport() {
    try {
      await exportToGoogleSheets(
        "Retailers",
        retailers
      );

      alert(
        "Retailers exported to Google Sheets!"
      );
    } catch (error) {
      console.error(
        "Export failed:",
        error
      );

      alert(
        "Could not export retailers."
      );
    }
  }

  // =========================================================
  // RETAILER IMPORT
  // =========================================================

  async function handleRetailerImport() {
    const confirmed =
      window.confirm(
        "Import changes from Google Sheets into Firebase?"
      );

    if (!confirmed) return;

    try {
      const rows =
        await importFromGoogleSheets(
          "Retailers"
        );

      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;

        const retailerRef =
          doc(
            db,
            "retailers",
            row.id
          );

        await updateDoc(
          retailerRef,
          {
            storeName:
              String(
                row.storeName ?? ""
              ),

            contactPerson:
              String(
                row.contactPerson ??
                  ""
              ),

            phone:
              String(
                row.phone ?? ""
              ),

            email:
              String(
                row.email ?? ""
              ),

            location:
              String(
                row.location ?? ""
              ),

            retailerType:
              String(
                row.retailerType ??
                  ""
              ),

            status:
              String(
                row.status ?? ""
              ),

            lastContacted:
              String(
                row.lastContacted ??
                  ""
              ),

            notes:
              String(
                row.notes ?? ""
              ),
          }
        );

        updated++;
      }

      alert(
        `${updated} retailers imported from Google Sheets!`
      );
    } catch (error) {
      console.error(
        "Import failed:",
        error
      );

      alert(
        "Could not import retailers."
      );
    }
  }

  // =========================================================
  // FIND INVENTORY PRODUCT
  // =========================================================

  async function findInventoryProduct(
    productName: string
  ) {
    const inventoryQuery =
      query(
        collection(db, "inventory"),
        where(
          "productName",
          "==",
          productName.trim()
        ),
        limit(2)
      );

    const snapshot =
      await getDocs(
        inventoryQuery
      );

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

  // =========================================================
  // RESET SALE FORM
  // =========================================================

  function resetSaleForm() {
    setSaleRetailer("");
    setSaleProduct("");
    setSaleQuantity("");
    setSaleDate("");
    setSaleStatus("Pending");
    setSaleNotes("");
    setEditingSaleId(null);
  }

  // =========================================================
  // ADD SALE
  // =========================================================

  async function addSale() {
    const trimmedProduct =
      saleProduct.trim();

    const quantity =
      Number(saleQuantity);

    if (!trimmedProduct) {
      alert(
        "Please select a product."
      );
      return;
    }

    if (
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      alert(
        "Quantity must be greater than 0."
      );
      return;
    }

    try {
      const inventoryRef =
        await findInventoryProduct(
          trimmedProduct
        );

      const saleRef =
        doc(
          collection(db, "sales")
        );

      const deductStock =
        shouldDeductSaleStock(
          saleStatus,
          quantity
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

          const currentStock =
            Number(
              inventoryData.currentStock ??
                0
            );

          const currentUnitsSold =
            Number(
              inventoryData.unitsSold ??
                0
            );

          if (
            deductStock &&
            currentStock < quantity
          ) {
            throw new Error(
              `Not enough stock for ${trimmedProduct}. Available stock: ${currentStock}.`
            );
          }

          transaction.set(
            saleRef,
            {
              retailer:
                saleRetailer.trim(),

              product:
                trimmedProduct,

              quantity,

              saleDate,

              status:
                saleStatus,

              notes:
                saleNotes.trim(),

              inventoryAdjusted:
                deductStock,

              createdAt:
                serverTimestamp(),
            }
          );

          if (deductStock) {
            transaction.update(
              inventoryRef,
              {
                currentStock:
                  currentStock -
                  quantity,

                unitsSold:
                  currentUnitsSold +
                  quantity,
              }
            );
          }
        }
      );

      resetSaleForm();

      alert(
        "Sale recorded successfully."
      );
    } catch (error) {
      console.error(
        "Error adding sale:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not record sale."
      );
    }
  }

  // =========================================================
  // START EDITING SALE
  // =========================================================

  function startEditingSale(
    sale: Sale
  ) {
    setEditingSaleId(
      sale.id
    );

    setSaleRetailer(
      sale.retailer
    );

    setSaleProduct(
      sale.product
    );

    setSaleQuantity(
      String(sale.quantity)
    );

    setSaleDate(
      sale.saleDate
    );

    setSaleStatus(
      sale.status
    );

    setSaleNotes(
      sale.notes
    );

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // =========================================================
  // UPDATE SALE
  // =========================================================

  async function updateSaleRecord(
    id: string
  ) {
    const saleRef =
      doc(
        db,
        "sales",
        id
      );

    const newProduct =
      saleProduct.trim();

    const newQuantity =
      Number(saleQuantity);

    if (!newProduct) {
      throw new Error(
        "Please select a product."
      );
    }

    if (
      !Number.isFinite(newQuantity) ||
      newQuantity <= 0
    ) {
      throw new Error(
        "Quantity must be greater than 0."
      );
    }

    const newAdjusted =
      shouldDeductSaleStock(
        saleStatus,
        newQuantity
      );

    const oldSaleSnapshot =
      await getDoc(saleRef);

    if (
      !oldSaleSnapshot.exists()
    ) {
      throw new Error(
        "Sale record no longer exists."
      );
    }

    const oldData =
      oldSaleSnapshot.data();

    const oldProduct =
      String(
        oldData.product ?? ""
      ).trim();

    const oldQuantity =
      Number(
        oldData.quantity ?? 0
      );

    const oldAdjusted =
      oldData.inventoryAdjusted !==
      undefined
        ? oldData.inventoryAdjusted ===
          true
        : shouldDeductSaleStock(
            String(
              oldData.status ?? ""
            ),
            oldQuantity
          );

    const newInventoryRef =
      await findInventoryProduct(
        newProduct
      );

    let oldInventoryRef = null;

    if (
      oldAdjusted &&
      oldProduct &&
      oldQuantity > 0
    ) {
      oldInventoryRef =
        await findInventoryProduct(
          oldProduct
        );
    }

    await runTransaction(
      db,
      async (transaction) => {
        const currentSaleSnapshot =
          await transaction.get(
            saleRef
          );

        if (
          !currentSaleSnapshot.exists()
        ) {
          throw new Error(
            "Sale record no longer exists."
          );
        }

        const newInventorySnapshot =
          await transaction.get(
            newInventoryRef
          );

        if (
          !newInventorySnapshot.exists()
        ) {
          throw new Error(
            `Product "${newProduct}" was not found in Inventory.`
          );
        }

        let oldInventorySnapshot =
          null;

        if (
          oldInventoryRef &&
          oldInventoryRef.path !==
            newInventoryRef.path
        ) {
          oldInventorySnapshot =
            await transaction.get(
              oldInventoryRef
            );

          if (
            !oldInventorySnapshot.exists()
          ) {
            throw new Error(
              `Old product "${oldProduct}" was not found in Inventory.`
            );
          }
        }

        // ---------------------------------------------------
        // NOT DEDUCTED → DEDUCTED
        // Example:
        // Pending → Completed
        // ---------------------------------------------------

        if (
          !oldAdjusted &&
          newAdjusted
        ) {
          const inventoryData =
            newInventorySnapshot.data();

          const currentStock =
            Number(
              inventoryData.currentStock ??
                0
            );

          const currentUnitsSold =
            Number(
              inventoryData.unitsSold ??
                0
            );

          if (
            currentStock <
            newQuantity
          ) {
            throw new Error(
              `Not enough stock for ${newProduct}. Available stock: ${currentStock}.`
            );
          }

          transaction.update(
            newInventoryRef,
            {
              currentStock:
                currentStock -
                newQuantity,

              unitsSold:
                currentUnitsSold +
                newQuantity,
            }
          );
        }

        // ---------------------------------------------------
        // DEDUCTED → NOT DEDUCTED
        // Example:
        // Completed → Cancelled
        // ---------------------------------------------------

        if (
          oldAdjusted &&
          !newAdjusted
        ) {
          if (!oldInventoryRef) {
            throw new Error(
              "Original inventory product could not be found."
            );
          }

          const inventorySnapshot =
            oldInventorySnapshot ??
            newInventorySnapshot;

          const inventoryData =
            inventorySnapshot.data();

          const currentStock =
            Number(
              inventoryData.currentStock ??
                0
            );

          const currentUnitsSold =
            Number(
              inventoryData.unitsSold ??
                0
            );

          transaction.update(
            oldInventoryRef,
            {
              currentStock:
                currentStock +
                oldQuantity,

              unitsSold:
                Math.max(
                  0,
                  currentUnitsSold -
                    oldQuantity
                ),
            }
          );
        }

        // ---------------------------------------------------
        // DEDUCTED → DEDUCTED
        // SAME PRODUCT
        // Example:
        // Completed 10 → Completed 15
        // ---------------------------------------------------

        if (
          oldAdjusted &&
          newAdjusted &&
          oldProduct === newProduct
        ) {
          const inventoryData =
            newInventorySnapshot.data();

          const currentStock =
            Number(
              inventoryData.currentStock ??
                0
            );

          const currentUnitsSold =
            Number(
              inventoryData.unitsSold ??
                0
            );

          const quantityDifference =
            newQuantity -
            oldQuantity;

          const updatedStock =
            currentStock -
            quantityDifference;

          const updatedUnitsSold =
            currentUnitsSold +
            quantityDifference;

          if (
            updatedStock < 0
          ) {
            throw new Error(
              `Not enough stock for ${newProduct}. Available stock: ${currentStock}.`
            );
          }

          if (
            updatedUnitsSold < 0
          ) {
            throw new Error(
              "Units sold cannot become negative."
            );
          }

          transaction.update(
            newInventoryRef,
            {
              currentStock:
                updatedStock,

              unitsSold:
                updatedUnitsSold,
            }
          );
        }

        // ---------------------------------------------------
        // DEDUCTED → DEDUCTED
        // DIFFERENT PRODUCT
        // ---------------------------------------------------

        if (
          oldAdjusted &&
          newAdjusted &&
          oldProduct !== newProduct
        ) {
          if (!oldInventoryRef) {
            throw new Error(
              "Original inventory product could not be found."
            );
          }

          const oldInventory =
            oldInventorySnapshot ??
            newInventorySnapshot;

          const oldInventoryData =
            oldInventory.data();

          const oldStock =
            Number(
              oldInventoryData
                .currentStock ?? 0
            );

          const oldUnitsSold =
            Number(
              oldInventoryData
                .unitsSold ?? 0
            );

          // Restore old product
          transaction.update(
            oldInventoryRef,
            {
              currentStock:
                oldStock +
                oldQuantity,

              unitsSold:
                Math.max(
                  0,
                  oldUnitsSold -
                    oldQuantity
                ),
            }
          );

          // Deduct new product
          const newInventoryData =
            newInventorySnapshot.data();

          const newStock =
            Number(
              newInventoryData
                .currentStock ?? 0
            );

          const newUnitsSold =
            Number(
              newInventoryData
                .unitsSold ?? 0
            );

          if (
            newStock <
            newQuantity
          ) {
            throw new Error(
              `Not enough stock for ${newProduct}. Available stock: ${newStock}.`
            );
          }

          transaction.update(
            newInventoryRef,
            {
              currentStock:
                newStock -
                newQuantity,

              unitsSold:
                newUnitsSold +
                newQuantity,
            }
          );
        }

        // ---------------------------------------------------
        // UPDATE SALE RECORD
        // ---------------------------------------------------

        transaction.update(
          saleRef,
          {
            retailer:
              saleRetailer.trim(),

            product:
              newProduct,

            quantity:
              newQuantity,

            saleDate,

            status:
              saleStatus,

            notes:
              saleNotes.trim(),

            inventoryAdjusted:
              newAdjusted,

            updatedAt:
              serverTimestamp(),
          }
        );
      }
    );
  }

  // =========================================================
  // SAVE SALE EDIT
  // =========================================================

  async function updateSale() {
    if (!editingSaleId) {
      return;
    }

    try {
      await updateSaleRecord(
        editingSaleId
      );

      resetSaleForm();

      alert(
        "Sale updated successfully."
      );
    } catch (error) {
      console.error(
        "Error updating sale:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not update sale."
      );
    }
  }

  // =========================================================
  // DELETE SALE
  // =========================================================

  async function deleteSale(
    id: string
  ) {
    const confirmed =
      window.confirm(
        "Are you sure you want to delete this sale?"
      );

    if (!confirmed) {
      return;
    }

    try {
      const saleRef =
        doc(
          db,
          "sales",
          id
        );

      const saleSnapshot =
        await getDoc(saleRef);

      if (
        !saleSnapshot.exists()
      ) {
        throw new Error(
          "Sale record no longer exists."
        );
      }

      const saleData =
        saleSnapshot.data();

      const wasAdjusted =
        saleData.inventoryAdjusted ===
        true;

      const product =
        String(
          saleData.product ?? ""
        ).trim();

      const quantity =
        Number(
          saleData.quantity ?? 0
        );

      let inventoryRef = null;

      if (
        wasAdjusted &&
        product &&
        quantity > 0
      ) {
        inventoryRef =
          await findInventoryProduct(
            product
          );
      }

      await runTransaction(
        db,
        async (transaction) => {
          const currentSaleSnapshot =
            await transaction.get(
              saleRef
            );

          if (
            !currentSaleSnapshot.exists()
          ) {
            throw new Error(
              "Sale record no longer exists."
            );
          }

          if (inventoryRef) {
            const inventorySnapshot =
              await transaction.get(
                inventoryRef
              );

            if (
              !inventorySnapshot.exists()
            ) {
              throw new Error(
                `Product "${product}" was not found in Inventory.`
              );
            }

            const inventoryData =
              inventorySnapshot.data();

            const currentStock =
              Number(
                inventoryData
                  .currentStock ?? 0
              );

            const currentUnitsSold =
              Number(
                inventoryData
                  .unitsSold ?? 0
              );

            transaction.update(
              inventoryRef,
              {
                currentStock:
                  currentStock +
                  quantity,

                unitsSold:
                  Math.max(
                    0,
                    currentUnitsSold -
                      quantity
                  ),
              }
            );
          }

          transaction.delete(
            saleRef
          );
        }
      );

      if (
        editingSaleId === id
      ) {
        resetSaleForm();
      }

      alert(
        "Sale deleted successfully."
      );
    } catch (error) {
      console.error(
        "Error deleting sale:",
        error
      );

      alert(
        error instanceof Error
          ? error.message
          : "Could not delete sale."
      );
    }
  }

  // =========================================================
  // UI
  // =========================================================

  return (
    <div>
      {/* =====================================================
          RETAIL HEADER
          ===================================================== */}

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">
            Retail
          </h1>

          <p className="mt-1 text-gray-500">
            Manage retailers, store
            relationships and sales.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={
              handleRetailerImport
            }
            className="rounded-xl border border-indigo-600 bg-white px-4 py-2 text-sm font-medium text-indigo-600 transition hover:bg-indigo-50"
          >
            Import Changes
          </button>

          <button
            onClick={
              handleRetailerExport
            }
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
          >
            Export to Google Sheets
          </button>
        </div>
      </div>

      {/* =====================================================
          ADD / EDIT RETAILER
          ===================================================== */}

      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingId
            ? "Edit Retailer"
            : "Add Retailer"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Store / Retailer Name"
            value={storeName}
            onChange={(e) =>
              setStoreName(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Contact Person"
            value={contactPerson}
            onChange={(e) =>
              setContactPerson(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(e) =>
              setPhone(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) =>
              setEmail(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Location"
            value={location}
            onChange={(e) =>
              setLocation(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={retailerType}
            onChange={(e) =>
              setRetailerType(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Supermarket">
              Supermarket
            </option>

            <option value="Grocery Store">
              Grocery Store
            </option>

            <option value="Organic Store">
              Organic Store
            </option>

            <option value="Department Store">
              Department Store
            </option>

            <option value="Cafe">
              Cafe
            </option>

            <option value="Corporate">
              Corporate
            </option>

            <option value="Other">
              Other
            </option>
          </select>

          <select
            value={status}
            onChange={(e) =>
              setStatus(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Lead">
              Lead
            </option>

            <option value="Contacted">
              Contacted
            </option>

            <option value="Interested">
              Interested
            </option>

            <option value="Negotiating">
              Negotiating
            </option>

            <option value="Onboarded">
              Onboarded
            </option>

            <option value="Rejected">
              Rejected
            </option>
          </select>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Last Contacted
            </label>

            <input
              type="date"
              value={
                lastContacted
              }
              onChange={(e) =>
                setLastContacted(
                  e.target.value
                )
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(e) =>
              setNotes(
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
                ? updateRetailer
                : addRetailer
            }
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId
              ? "Save Changes"
              : "Add Retailer"}
          </button>

          {editingId && (
            <button
              onClick={
                resetRetailerForm
              }
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* =====================================================
          RETAILER TABLE
          ===================================================== */}

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">
            Retailers
          </h2>

          <span className="text-sm text-gray-500">
            {retailers.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">
                  Retailer
                </th>

                <th className="px-6 py-3">
                  Contact
                </th>

                <th className="px-6 py-3">
                  Location
                </th>

                <th className="px-6 py-3">
                  Type
                </th>

                <th className="px-6 py-3">
                  Last Contacted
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
              {retailers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No retailers added yet.
                  </td>
                </tr>
              ) : (
                retailers.map(
                  (retailer) => (
                    <tr
                      key={retailer.id}
                      className="border-t border-gray-100"
                    >
                      <td className="px-6 py-4">
                        <div className="font-medium">
                          {
                            retailer.storeName
                          }
                        </div>

                        {retailer.notes && (
                          <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                            {
                              retailer.notes
                            }
                          </div>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        <div>
                          {
                            retailer.contactPerson ||
                            "—"
                          }
                        </div>

                        {retailer.phone && (
                          <div className="text-xs text-gray-500">
                            {
                              retailer.phone
                            }
                          </div>
                        )}

                        {retailer.email && (
                          <div className="text-xs text-gray-500">
                            {
                              retailer.email
                            }
                          </div>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        {
                          retailer.location ||
                          "—"
                        }
                      </td>

                      <td className="px-6 py-4">
                        {
                          retailer.retailerType
                        }
                      </td>

                      <td className="whitespace-nowrap px-6 py-4">
                        {
                          retailer.lastContacted ||
                          "—"
                        }
                      </td>

                      <td className="px-6 py-4">
                        <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                          {
                            retailer.status
                          }
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex gap-3">
                          <button
                            onClick={() =>
                              startEditingRetailer(
                                retailer
                              )
                            }
                            className="text-sm font-medium text-blue-600 hover:text-blue-800"
                          >
                            Edit
                          </button>

                          <button
                            onClick={() =>
                              deleteRetailer(
                                retailer.id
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

      {/* =====================================================
          SALES SECTION
          ===================================================== */}

      <div className="mt-12">
        <div>
          <h2 className="text-2xl font-bold">
            Sales
          </h2>

          <p className="mt-1 text-gray-500">
            Record sales and automatically
            update inventory.
          </p>
        </div>

        {/* SALE FORM */}

        <div className="mt-6 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
          <h3 className="text-lg font-semibold">
            {editingSaleId
              ? "Edit Sale"
              : "Record Sale"}
          </h3>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {/* RETAILER */}

            <select
              value={saleRetailer}
              onChange={(e) =>
                setSaleRetailer(
                  e.target.value
                )
              }
              className="rounded-lg border border-gray-300 bg-white px-3 py-2"
            >
              <option value="">
                Select Retailer
              </option>

              {retailers.map(
                (retailer) => (
                  <option
                    key={retailer.id}
                    value={
                      retailer.storeName
                    }
                  >
                    {
                      retailer.storeName
                    }
                  </option>
                )
              )}
            </select>

            {/* PRODUCT */}

            <select
              value={saleProduct}
              onChange={(e) =>
                setSaleProduct(
                  e.target.value
                )
              }
              className="rounded-lg border border-gray-300 bg-white px-3 py-2"
            >
              <option value="">
                Select Product
              </option>

              {inventoryProducts.map(
                (product) => (
                  <option
                    key={product.id}
                    value={
                      product.productName
                    }
                  >
                    {
                      product.productName
                    }{" "}
                    —{" "}
                    {
                      product.currentStock
                    }{" "}
                    in stock
                  </option>
                )
              )}
            </select>

            {/* QUANTITY */}

            <input
              type="number"
              min="1"
              placeholder="Quantity Sold"
              value={saleQuantity}
              onChange={(e) =>
                setSaleQuantity(
                  e.target.value
                )
              }
              className="rounded-lg border border-gray-300 px-3 py-2"
            />

            {/* DATE */}

            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                Sale Date
              </label>

              <input
                type="date"
                value={saleDate}
                onChange={(e) =>
                  setSaleDate(
                    e.target.value
                  )
                }
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
            </div>

            {/* STATUS */}

            <select
              value={saleStatus}
              onChange={(e) =>
                setSaleStatus(
                  e.target.value
                )
              }
              className="rounded-lg border border-gray-300 bg-white px-3 py-2"
            >
              <option value="Pending">
                Pending
              </option>

              <option value="Completed">
                Completed
              </option>

              <option value="Cancelled">
                Cancelled
              </option>
            </select>

            {/* NOTES */}

            <textarea
              placeholder="Sale Notes"
              value={saleNotes}
              onChange={(e) =>
                setSaleNotes(
                  e.target.value
                )
              }
              className="min-h-24 rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <div className="mt-5 flex gap-3">
            <button
              onClick={
                editingSaleId
                  ? updateSale
                  : addSale
              }
              className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              {editingSaleId
                ? "Save Changes"
                : "Record Sale"}
            </button>

            {editingSaleId && (
              <button
                onClick={
                  resetSaleForm
                }
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        {/* SALES TABLE */}

        <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
            <h3 className="font-semibold">
              Sales Records
            </h3>

            <span className="text-sm text-gray-500">
              {sales.length} total
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-6 py-3">
                    Retailer
                  </th>

                  <th className="px-6 py-3">
                    Product
                  </th>

                  <th className="px-6 py-3">
                    Quantity
                  </th>

                  <th className="px-6 py-3">
                    Date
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
                {sales.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-6 py-10 text-center text-gray-500"
                    >
                      No sales recorded yet.
                    </td>
                  </tr>
                ) : (
                  sales.map(
                    (sale) => (
                      <tr
                        key={sale.id}
                        className="border-t border-gray-100"
                      >
                        <td className="px-6 py-4">
                          {
                            sale.retailer ||
                            "—"
                          }
                        </td>

                        <td className="px-6 py-4 font-medium">
                          {
                            sale.product
                          }
                        </td>

                        <td className="px-6 py-4">
                          {
                            sale.quantity
                          }
                        </td>

                        <td className="whitespace-nowrap px-6 py-4">
                          {
                            sale.saleDate ||
                            "—"
                          }
                        </td>

                        <td className="px-6 py-4">
                          <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                            {
                              sale.status
                            }
                          </span>
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex gap-3">
                            <button
                              onClick={() =>
                                startEditingSale(
                                  sale
                                )
                              }
                              className="text-sm font-medium text-blue-600 hover:text-blue-800"
                            >
                              Edit
                            </button>

                            <button
                              onClick={() =>
                                deleteSale(
                                  sale.id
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
    </div>
  );
}