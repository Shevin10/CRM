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

type Sample = {
  id: string;
  recipientName: string;
  recipientType: string;
  product: string;
  quantity: number;
  sentDate: string;
  followUpDate: string;
  contactDetails: string;
  status: string;
  feedback: string;
};

export default function SamplingPage() {
  const [samples, setSamples] = useState<Sample[]>([]);

  const [recipientName, setRecipientName] = useState("");
  const [recipientType, setRecipientType] = useState("Customer");
  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState("");
  const [sentDate, setSentDate] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [contactDetails, setContactDetails] = useState("");
  const [status, setStatus] = useState("Planned");
  const [feedback, setFeedback] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sampling"),
      (snapshot) => {
        const sampleList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Sample[];

        setSamples(sampleList);
      },
      (error) => {
        console.error("Error loading samples:", error);
      }
    );

    return () => unsubscribe();
  }, []);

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

  // CREATE
  async function addSample() {
    if (!recipientName.trim() || !product.trim()) {
      alert("Recipient name and product are required.");
      return;
    }

    try {
      await addDoc(collection(db, "sampling"), {
        recipientName: recipientName.trim(),
        recipientType,
        product: product.trim(),
        quantity: Number(quantity) || 0,
        sentDate,
        followUpDate,
        contactDetails: contactDetails.trim(),
        status,
        feedback: feedback.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding sample:", error);
      alert("Could not add sample.");
    }
  }

  // LOAD SAMPLE INTO FORM
  function startEditing(sample: Sample) {
    setEditingId(sample.id);

    setRecipientName(sample.recipientName);
    setRecipientType(sample.recipientType);
    setProduct(sample.product);
    setQuantity(String(sample.quantity));
    setSentDate(sample.sentDate);
    setFollowUpDate(sample.followUpDate);
    setContactDetails(sample.contactDetails);
    setStatus(sample.status);
    setFeedback(sample.feedback);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateSample() {
    if (!editingId) return;

    if (!recipientName.trim() || !product.trim()) {
      alert("Recipient name and product are required.");
      return;
    }

    try {
      await updateDoc(doc(db, "sampling", editingId), {
        recipientName: recipientName.trim(),
        recipientType,
        product: product.trim(),
        quantity: Number(quantity) || 0,
        sentDate,
        followUpDate,
        contactDetails: contactDetails.trim(),
        status,
        feedback: feedback.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating sample:", error);
      alert("Could not update sample.");
    }
  }

  // DELETE
  async function deleteSample(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this sampling record?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "sampling", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting sample:", error);
      alert("Could not delete sample.");
    }
  }

  async function handleExport() {
  try {
    await exportToGoogleSheets("Sampling", samples);
    alert("Sampling data exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export sampling data.");
  }
} 

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Sampling");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const sampleRef = doc(db, "sampling", row.id);

      await updateDoc(sampleRef, {
        recipientName: String(row.recipientName ?? ""),
        recipientType: String(row.recipientType ?? ""),
        product: String(row.product ?? ""),
        quantity: Number(row.quantity ?? 0),
        sentDate: String(row.sentDate ?? ""),
        followUpDate: String(row.followUpDate ?? ""),
        contactDetails: String(row.contactDetails ?? ""),
        status: String(row.status ?? ""),
        feedback: String(row.feedback ?? ""),
      });

      updated++;
    }

    alert(`${updated} sampling records imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import sampling data.");
  }
}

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
          {editingId ? "Edit Sampling Record" : "Add Sampling Record"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Recipient Name"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={recipientType}
            onChange={(e) => setRecipientType(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Customer">Customer</option>
            <option value="Influencer">Influencer</option>
            <option value="Retailer">Retailer</option>
            <option value="Corporate">Corporate</option>
            <option value="Event">Event</option>
            <option value="Other">Other</option>
          </select>

          <input
            type="text"
            placeholder="Product"
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Sent Date
            </label>

            <input
              type="date"
              value={sentDate}
              onChange={(e) => setSentDate(e.target.value)}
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
              onChange={(e) => setFollowUpDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <input
            type="text"
            placeholder="Phone / Email"
            value={contactDetails}
            onChange={(e) => setContactDetails(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Planned">Planned</option>
            <option value="Sent">Sent</option>
            <option value="Delivered">Delivered</option>
            <option value="Follow-up Required">Follow-up Required</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <textarea
            placeholder="Feedback / Notes"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateSample : addSample}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Sample"}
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
          <h2 className="font-semibold">Sampling Records</h2>

          <span className="text-sm text-gray-500">
            {samples.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Recipient</th>
                <th className="px-6 py-3">Type</th>
                <th className="px-6 py-3">Product</th>
                <th className="px-6 py-3">Qty</th>
                <th className="px-6 py-3">Sent</th>
                <th className="px-6 py-3">Follow-up</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {samples.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No sampling records added yet.
                  </td>
                </tr>
              ) : (
                samples.map((sample) => (
                  <tr
                    key={sample.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {sample.recipientName}
                      </div>

                      {sample.contactDetails && (
                        <div className="text-xs text-gray-500">
                          {sample.contactDetails}
                        </div>
                      )}

                      {sample.feedback && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {sample.feedback}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {sample.recipientType}
                    </td>

                    <td className="px-6 py-4">
                      {sample.product}
                    </td>

                    <td className="px-6 py-4">
                      {sample.quantity}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {sample.sentDate || "—"}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {sample.followUpDate || "—"}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {sample.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(sample)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteSample(sample.id)}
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