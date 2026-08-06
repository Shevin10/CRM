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

export default function RetailPage() {
  const [retailers, setRetailers] = useState<Retailer[]>([]);

  const [storeName, setStoreName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [location, setLocation] = useState("");
  const [retailerType, setRetailerType] = useState("Supermarket");
  const [status, setStatus] = useState("Lead");
  const [lastContacted, setLastContacted] = useState("");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "retailers"),
      (snapshot) => {
        const retailerList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Retailer[];

        setRetailers(retailerList);
      },
      (error) => {
        console.error("Error loading retailers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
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

  // CREATE
  async function addRetailer() {
    if (!storeName.trim()) {
      alert("Store name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "retailers"), {
        storeName: storeName.trim(),
        contactPerson: contactPerson.trim(),
        phone: phone.trim(),
        email: email.trim(),
        location: location.trim(),
        retailerType,
        status,
        lastContacted,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding retailer:", error);
      alert("Could not add retailer.");
    }
  }

  // LOAD INTO FORM
  function startEditing(retailer: Retailer) {
    setEditingId(retailer.id);

    setStoreName(retailer.storeName);
    setContactPerson(retailer.contactPerson);
    setPhone(retailer.phone);
    setEmail(retailer.email);
    setLocation(retailer.location);
    setRetailerType(retailer.retailerType);
    setStatus(retailer.status);
    setLastContacted(retailer.lastContacted);
    setNotes(retailer.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateRetailer() {
    if (!editingId) return;

    if (!storeName.trim()) {
      alert("Store name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "retailers", editingId), {
        storeName: storeName.trim(),
        contactPerson: contactPerson.trim(),
        phone: phone.trim(),
        email: email.trim(),
        location: location.trim(),
        retailerType,
        status,
        lastContacted,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating retailer:", error);
      alert("Could not update retailer.");
    }
  }

  // DELETE
  async function deleteRetailer(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this retailer?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "retailers", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting retailer:", error);
      alert("Could not delete retailer.");
    }
  }

async function handleExport() {
  try {
    await exportToGoogleSheets("Retailers", retailers);
    alert("Retailers exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export retailers.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Retailers");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const retailerRef = doc(db, "retailers", row.id);

      await updateDoc(retailerRef, {
        storeName: String(row.storeName ?? ""),
        contactPerson: String(row.contactPerson ?? ""),
        phone: String(row.phone ?? ""),
        email: String(row.email ?? ""),
        location: String(row.location ?? ""),
        retailerType: String(row.retailerType ?? ""),
        status: String(row.status ?? ""),
        lastContacted: String(row.lastContacted ?? ""),
        notes: String(row.notes ?? ""),
      });

      updated++;
    }

    alert(`${updated} retailers imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import retailers.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">Retail</h1>

    <p className="mt-1 text-gray-500">
      Manage retailers and store relationships.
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
          {editingId ? "Edit Retailer" : "Add Retailer"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Store / Retailer Name"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Contact Person"
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={retailerType}
            onChange={(e) => setRetailerType(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Supermarket">Supermarket</option>
            <option value="Grocery Store">Grocery Store</option>
            <option value="Organic Store">Organic Store</option>
            <option value="Department Store">Department Store</option>
            <option value="Cafe">Cafe</option>
            <option value="Corporate">Corporate</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Lead">Lead</option>
            <option value="Contacted">Contacted</option>
            <option value="Interested">Interested</option>
            <option value="Negotiating">Negotiating</option>
            <option value="Onboarded">Onboarded</option>
            <option value="Rejected">Rejected</option>
          </select>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Last Contacted
            </label>

            <input
              type="date"
              value={lastContacted}
              onChange={(e) => setLastContacted(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateRetailer : addRetailer}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Retailer"}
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
          <h2 className="font-semibold">Retailers</h2>

          <span className="text-sm text-gray-500">
            {retailers.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Retailer</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">Location</th>
                <th className="px-6 py-3">Type</th>
                <th className="px-6 py-3">Last Contacted</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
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
                retailers.map((retailer) => (
                  <tr
                    key={retailer.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {retailer.storeName}
                      </div>

                      {retailer.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {retailer.notes}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <div>{retailer.contactPerson || "—"}</div>

                      {retailer.phone && (
                        <div className="text-xs text-gray-500">
                          {retailer.phone}
                        </div>
                      )}

                      {retailer.email && (
                        <div className="text-xs text-gray-500">
                          {retailer.email}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {retailer.location || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {retailer.retailerType}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {retailer.lastContacted || "—"}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {retailer.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(retailer)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteRetailer(retailer.id)}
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