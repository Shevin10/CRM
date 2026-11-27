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

type Influencer = {
  id: string;
  name: string;
  platform: string;
  handle: string;
  followers: number;
  category: string;
  contactDetails: string;
  status: string;
  productSent: string;
  notes: string;
};

export default function InfluencersPage() {
  const [influencers, setInfluencers] = useState<Influencer[]>([]);

  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("Instagram");
  const [handle, setHandle] = useState("");
  const [followers, setFollowers] = useState("");
  const [category, setCategory] = useState("");
  const [contactDetails, setContactDetails] = useState("");
  const [status, setStatus] = useState("Lead");
  const [productSent, setProductSent] = useState("");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "influencers"),
      (snapshot) => {
        const influencerList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Influencer[];

        setInfluencers(influencerList);
      },
      (error) => {
        console.error("Error loading influencers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setName("");
    setPlatform("Instagram");
    setHandle("");
    setFollowers("");
    setCategory("");
    setContactDetails("");
    setStatus("Lead");
    setProductSent("");
    setNotes("");
    setEditingId(null);
  }

  // CREATE
  async function addInfluencer() {
    if (!name.trim()) {
      alert("Influencer name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "influencers"), {
        name: name.trim(),
        platform,
        handle: handle.trim(),
        followers: Number(followers) || 0,
        category: category.trim(),
        contactDetails: contactDetails.trim(),
        status,
        productSent: productSent.trim(),
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding influencer:", error);
      alert("Could not add influencer.");
    }
  }

  // LOAD INTO FORM
  function startEditing(influencer: Influencer) {
    setEditingId(influencer.id);

    setName(influencer.name);
    setPlatform(influencer.platform);
    setHandle(influencer.handle);
    setFollowers(String(influencer.followers));
    setCategory(influencer.category);
    setContactDetails(influencer.contactDetails);
    setStatus(influencer.status);
    setProductSent(influencer.productSent);
    setNotes(influencer.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateInfluencer() {
    if (!editingId) return;

    if (!name.trim()) {
      alert("Influencer name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "influencers", editingId), {
        name: name.trim(),
        platform,
        handle: handle.trim(),
        followers: Number(followers) || 0,
        category: category.trim(),
        contactDetails: contactDetails.trim(),
        status,
        productSent: productSent.trim(),
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating influencer:", error);
      alert("Could not update influencer.");
    }
  }

  // DELETE
  async function deleteInfluencer(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this influencer?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "influencers", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting influencer:", error);
      alert("Could not delete influencer.");
    }
  }

async function handleExport() {
  try {
    await exportToGoogleSheets("Influencers", influencers);
    alert("Influencers exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export influencers.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Influencers");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const influencerRef = doc(db, "influencers", row.id);

      await updateDoc(influencerRef, {
        name: String(row.name ?? ""),
        platform: String(row.platform ?? ""),
        handle: String(row.handle ?? ""),
        followers: Number(row.followers ?? 0),
        category: String(row.category ?? ""),
        contactDetails: String(row.contactDetails ?? ""),
        status: String(row.status ?? ""),
        productSent: String(row.productSent ?? ""),
        notes: String(row.notes ?? ""),
      });

      updated++;
    }

    alert(`${updated} influencers imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import influencers.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">
      Influencer Database
    </h1>

    <p className="mt-1 text-gray-500">
      Track influencer outreach and collaborations.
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
          {editingId ? "Edit Influencer" : "Add Influencer"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Influencer Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Instagram">Instagram</option>
            <option value="YouTube">YouTube</option>
            <option value="LinkedIn">LinkedIn</option>
            <option value="X">X / Twitter</option>
            <option value="Facebook">Facebook</option>
            <option value="Other">Other</option>
          </select>

          <input
            type="text"
            placeholder="@handle"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Follower Count"
            value={followers}
            onChange={(e) => setFollowers(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Category / Niche"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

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
            <option value="Lead">Lead</option>
            <option value="Contacted">Contacted</option>
            <option value="Interested">Interested</option>
            <option value="Product Sent">Product Sent</option>
            <option value="Content Posted">Content Posted</option>
            <option value="Completed">Completed</option>
            <option value="Not Interested">Not Interested</option>
          </select>

          <input
            type="text"
            placeholder="Product Sent"
            value={productSent}
            onChange={(e) => setProductSent(e.target.value)}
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
            onClick={editingId ? updateInfluencer : addInfluencer}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Influencer"}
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
          <h2 className="font-semibold">Influencers</h2>

          <span className="text-sm text-gray-500">
            {influencers.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Influencer</th>
                <th className="px-6 py-3">Platform</th>
                <th className="px-6 py-3">Followers</th>
                <th className="px-6 py-3">Category</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">Product Sent</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {influencers.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No influencers added yet.
                  </td>
                </tr>
              ) : (
                influencers.map((influencer) => (
                  <tr
                    key={influencer.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {influencer.name}
                      </div>

                      {influencer.handle && (
                        <div className="text-xs text-gray-500">
                          {influencer.handle}
                        </div>
                      )}

                      {influencer.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {influencer.notes}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {influencer.platform}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {Number(influencer.followers || 0).toLocaleString("en-IN")}
                    </td>

                    <td className="px-6 py-4">
                      {influencer.category || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {influencer.contactDetails || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {influencer.productSent || "—"}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {influencer.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(influencer)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteInfluencer(influencer.id)}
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