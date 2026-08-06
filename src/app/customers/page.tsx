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

type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  source: string;
  totalOrders: number;
  totalSpent: number;
  status: string;
  notes: string;
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [source, setSource] = useState("");
  const [totalOrders, setTotalOrders] = useState("");
  const [totalSpent, setTotalSpent] = useState("");
  const [status, setStatus] = useState("Active");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "customers"),
      (snapshot) => {
        const customerList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Customer[];

        setCustomers(customerList);
      },
      (error) => {
        console.error("Error loading customers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setName("");
    setPhone("");
    setEmail("");
    setCity("");
    setSource("");
    setTotalOrders("");
    setTotalSpent("");
    setStatus("Active");
    setNotes("");
    setEditingId(null);
  }

  // CREATE
  async function addCustomer() {
    if (!name.trim()) {
      alert("Customer name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "customers"), {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        city: city.trim(),
        source: source.trim(),
        totalOrders: Number(totalOrders) || 0,
        totalSpent: Number(totalSpent) || 0,
        status,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding customer:", error);
      alert("Could not add customer.");
    }
  }

  // LOAD CUSTOMER INTO FORM
  function startEditing(customer: Customer) {
    setEditingId(customer.id);

    setName(customer.name);
    setPhone(customer.phone);
    setEmail(customer.email);
    setCity(customer.city);
    setSource(customer.source);
    setTotalOrders(String(customer.totalOrders));
    setTotalSpent(String(customer.totalSpent));
    setStatus(customer.status);
    setNotes(customer.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateCustomer() {
    if (!editingId) return;

    if (!name.trim()) {
      alert("Customer name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "customers", editingId), {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        city: city.trim(),
        source: source.trim(),
        totalOrders: Number(totalOrders) || 0,
        totalSpent: Number(totalSpent) || 0,
        status,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating customer:", error);
      alert("Could not update customer.");
    }
  }

  // DELETE
  async function deleteCustomer(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this customer?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "customers", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting customer:", error);
      alert("Could not delete customer.");
    }
  }

async function handleExport() {
  try {
    await exportToGoogleSheets("Customers", customers);
    alert("Customers exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export customers.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Customers");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const customerRef = doc(db, "customers", row.id);

      await updateDoc(customerRef, {
        // exact customer fields go here
      });

      updated++;
    }

    alert(`${updated} customers imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import customers.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">Customers</h1>

    <p className="mt-1 text-gray-500">
      Manage customer information.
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
          {editingId ? "Edit Customer" : "Add Customer"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Customer Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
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
            placeholder="City"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Customer Source</option>
            <option value="Website">Website</option>
            <option value="Instagram">Instagram</option>
            <option value="Retail Store">Retail Store</option>
            <option value="Event">Event</option>
            <option value="Referral">Referral</option>
            <option value="Sampling">Sampling</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Active">Active</option>
            <option value="New">New</option>
            <option value="Repeat Customer">Repeat Customer</option>
            <option value="Inactive">Inactive</option>
          </select>

          <input
            type="number"
            min="0"
            placeholder="Total Orders"
            value={totalOrders}
            onChange={(e) => setTotalOrders(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Total Spent"
            value={totalSpent}
            onChange={(e) => setTotalSpent(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateCustomer : addCustomer}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Customer"}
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
          <h2 className="font-semibold">Customers</h2>

          <span className="text-sm text-gray-500">
            {customers.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Customer</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">City</th>
                <th className="px-6 py-3">Source</th>
                <th className="px-6 py-3">Orders</th>
                <th className="px-6 py-3">Spent</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {customers.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No customers added yet.
                  </td>
                </tr>
              ) : (
                customers.map((customer) => (
                  <tr
                    key={customer.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {customer.name}
                      </div>

                      {customer.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {customer.notes}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <div>{customer.phone || "—"}</div>

                      {customer.email && (
                        <div className="text-xs text-gray-500">
                          {customer.email}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {customer.city || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {customer.source || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {customer.totalOrders || 0}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      ₹{Number(customer.totalSpent || 0).toLocaleString("en-IN")}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {customer.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(customer)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteCustomer(customer.id)}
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