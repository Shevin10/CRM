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

type MarketingActivity = {
  id: string;
  activity: string;
  platform: string;
  campaign: string;
  dueDate: string;
  assignedTo: string;
  budget: number;
  status: string;
  notes: string;
};

export default function MarketingPage() {
  const [activities, setActivities] = useState<MarketingActivity[]>([]);

  const [activity, setActivity] = useState("");
  const [platform, setPlatform] = useState("Instagram");
  const [campaign, setCampaign] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [budget, setBudget] = useState("");
  const [status, setStatus] = useState("Planned");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "marketing"),
      (snapshot) => {
        const activityList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as MarketingActivity[];

        setActivities(activityList);
      },
      (error) => {
        console.error("Error loading marketing activities:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setActivity("");
    setPlatform("Instagram");
    setCampaign("");
    setDueDate("");
    setAssignedTo("");
    setBudget("");
    setStatus("Planned");
    setNotes("");
    setEditingId(null);
  }

  // CREATE
  async function addActivity() {
    if (!activity.trim()) {
      alert("Activity name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "marketing"), {
        activity: activity.trim(),
        platform,
        campaign: campaign.trim(),
        dueDate,
        assignedTo: assignedTo.trim(),
        budget: Number(budget) || 0,
        status,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding marketing activity:", error);
      alert("Could not add marketing activity.");
    }
  }

  // LOAD INTO FORM
  function startEditing(item: MarketingActivity) {
    setEditingId(item.id);

    setActivity(item.activity);
    setPlatform(item.platform);
    setCampaign(item.campaign);
    setDueDate(item.dueDate);
    setAssignedTo(item.assignedTo);
    setBudget(String(item.budget));
    setStatus(item.status);
    setNotes(item.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateActivity() {
    if (!editingId) return;

    if (!activity.trim()) {
      alert("Activity name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "marketing", editingId), {
        activity: activity.trim(),
        platform,
        campaign: campaign.trim(),
        dueDate,
        assignedTo: assignedTo.trim(),
        budget: Number(budget) || 0,
        status,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating marketing activity:", error);
      alert("Could not update marketing activity.");
    }
  }

  // DELETE
  async function deleteActivity(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this marketing activity?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "marketing", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting marketing activity:", error);
      alert("Could not delete marketing activity.");
    }
  }

  async function handleExport() {
  try {
    await exportToGoogleSheets("Marketing", activities);
    alert("Marketing data exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export marketing data.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Marketing");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const marketingRef = doc(db, "marketing", row.id);

      await updateDoc(marketingRef, {
        activity: String(row.activity ?? ""),
        platform: String(row.platform ?? ""),
        campaign: String(row.campaign ?? ""),
        dueDate: String(row.dueDate ?? ""),
        assignedTo: String(row.assignedTo ?? ""),
        budget: Number(row.budget ?? 0),
        status: String(row.status ?? ""),
        notes: String(row.notes ?? ""),
      });

      updated++;
    }

    alert(`${updated} marketing activities imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import marketing data.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">
      Marketing
    </h1>

    <p className="mt-1 text-gray-500">
      Plan and track marketing activities and campaigns.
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
          {editingId ? "Edit Marketing Activity" : "Add Marketing Activity"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Activity"
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Instagram">Instagram</option>
            <option value="Facebook">Facebook</option>
            <option value="YouTube">YouTube</option>
            <option value="LinkedIn">LinkedIn</option>
            <option value="Website">Website</option>
            <option value="Email">Email</option>
            <option value="Offline">Offline</option>
            <option value="Multiple">Multiple Platforms</option>
            <option value="Other">Other</option>
          </select>

          <input
            type="text"
            placeholder="Campaign Name"
            value={campaign}
            onChange={(e) => setCampaign(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Due Date
            </label>

            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <input
            type="text"
            placeholder="Assigned To"
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Budget"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Planned">Planned</option>
            <option value="In Progress">In Progress</option>
            <option value="Ready">Ready</option>
            <option value="Published">Published</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateActivity : addActivity}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Activity"}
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
          <h2 className="font-semibold">Marketing Activities</h2>

          <span className="text-sm text-gray-500">
            {activities.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Activity</th>
                <th className="px-6 py-3">Platform</th>
                <th className="px-6 py-3">Campaign</th>
                <th className="px-6 py-3">Due Date</th>
                <th className="px-6 py-3">Assigned To</th>
                <th className="px-6 py-3">Budget</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {activities.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No marketing activities added yet.
                  </td>
                </tr>
              ) : (
                activities.map((item) => (
                  <tr
                    key={item.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {item.activity}
                      </div>

                      {item.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {item.notes}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {item.platform}
                    </td>

                    <td className="px-6 py-4">
                      {item.campaign || "—"}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {item.dueDate || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {item.assignedTo || "—"}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      ₹{Number(item.budget || 0).toLocaleString("en-IN")}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {item.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(item)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteActivity(item.id)}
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