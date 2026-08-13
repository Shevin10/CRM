"use client";

import { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";

type Supplier = {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  status: string;
  notes: string;
};

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [status, setStatus] = useState("Active");
  const [notes, setNotes] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "suppliers"),
      (snapshot) => {
        const supplierList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Supplier[];

        setSuppliers(supplierList);
      },
      (error) => {
        console.error("Error loading suppliers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setName("");
    setContactPerson("");
    setPhone("");
    setEmail("");
    setAddress("");
    setGstin("");
    setStatus("Active");
    setNotes("");
    setEditingId(null);
  }

  async function addSupplier() {
    if (!name.trim()) {
      alert("Supplier name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "suppliers"), {
        name: name.trim(),
        contactPerson: contactPerson.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        gstin: gstin.trim(),
        status,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding supplier:", error);
      alert("Could not add supplier.");
    }
  }

  function startEditing(supplier: Supplier) {
    setEditingId(supplier.id);
    setName(supplier.name);
    setContactPerson(supplier.contactPerson);
    setPhone(supplier.phone);
    setEmail(supplier.email);
    setAddress(supplier.address);
    setGstin(supplier.gstin);
    setStatus(supplier.status);
    setNotes(supplier.notes);

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function updateSupplier() {
    if (!editingId) return;

    if (!name.trim()) {
      alert("Supplier name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "suppliers", editingId), {
        name: name.trim(),
        contactPerson: contactPerson.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        gstin: gstin.trim(),
        status,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating supplier:", error);
      alert("Could not update supplier.");
    }
  }

  async function deleteSupplier(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this supplier?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "suppliers", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting supplier:", error);
      alert("Could not delete supplier.");
    }
  }

  async function handleExport() {
    try {
      await exportToGoogleSheets("Suppliers", suppliers);
      alert("Suppliers exported to Google Sheets!");
    } catch (error) {
      console.error("Export failed:", error);
      alert("Could not export suppliers.");
    }
  }

  async function handleImport() {
    const confirmed = window.confirm(
      "Import changes from Google Sheets into Firebase?"
    );

    if (!confirmed) return;

    try {
      const rows = await importFromGoogleSheets("Suppliers");

      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;

        const supplierRef = doc(db, "suppliers", row.id);

        await updateDoc(supplierRef, {
          name: String(row.name ?? ""),
          contactPerson: String(row.contactPerson ?? ""),
          phone: String(row.phone ?? ""),
          email: String(row.email ?? ""),
          address: String(row.address ?? ""),
          gstin: String(row.gstin ?? ""),
          status: String(row.status ?? "Active"),
          notes: String(row.notes ?? ""),
        });

        updated++;
      }

      alert(`${updated} suppliers imported from Google Sheets!`);
    } catch (error) {
      console.error("Import failed:", error);
      alert("Could not import suppliers.");
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Suppliers</h1>
          <p className="mt-1 text-gray-500">
            Manage vendor and supplier information for purchases.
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
          {editingId ? "Edit Supplier" : "Add Supplier"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Supplier Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Contact Person"
            value={contactPerson}
            onChange={(event) => setContactPerson(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />

          <input
            type="text"
            placeholder="GSTIN"
            value={gstin}
            onChange={(event) => setGstin(event.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Lead">Lead</option>
          </select>

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateSupplier : addSupplier}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Supplier"}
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

      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">Suppliers</h2>
          <span className="text-sm text-gray-500">
            {suppliers.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Supplier</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">Address</th>
                <th className="px-6 py-3">GSTIN</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {suppliers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No suppliers added yet.
                  </td>
                </tr>
              ) : (
                suppliers.map((supplier) => (
                  <tr key={supplier.id} className="border-t border-gray-100">
                    <td className="px-6 py-4">
                      <div className="font-medium">{supplier.name}</div>
                      {supplier.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {supplier.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div>{supplier.contactPerson || "—"}</div>
                      <div className="text-xs text-gray-500">
                        {supplier.phone || supplier.email || "—"}
                      </div>
                    </td>
                    <td className="px-6 py-4">{supplier.address || "—"}</td>
                    <td className="px-6 py-4">{supplier.gstin || "—"}</td>
                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {supplier.status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(supplier)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deleteSupplier(supplier.id)}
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
