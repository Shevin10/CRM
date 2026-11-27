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

type Event = {
  id: string;
  eventName: string;
  eventDate: string;
  location: string;
  cost: number;
  contactPerson: string;
  contactDetails: string;
  status: string;
  notes: string;
};

export default function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);

  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [location, setLocation] = useState("");
  const [cost, setCost] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [contactDetails, setContactDetails] = useState("");
  const [status, setStatus] = useState("Lead");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ EVENTS FROM FIRESTORE
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "events"),
      (snapshot) => {
        const eventList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Event[];

        setEvents(eventList);
      },
      (error) => {
        console.error("Error loading events:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setEventName("");
    setEventDate("");
    setLocation("");
    setCost("");
    setContactPerson("");
    setContactDetails("");
    setStatus("Lead");
    setNotes("");
    setEditingId(null);
  }

  // CREATE
  async function addEvent() {
    if (!eventName.trim() || !eventDate) {
      alert("Event name and date are required.");
      return;
    }

    try {
      await addDoc(collection(db, "events"), {
        eventName: eventName.trim(),
        eventDate,
        location: location.trim(),
        cost: Number(cost) || 0,
        contactPerson: contactPerson.trim(),
        contactDetails: contactDetails.trim(),
        status,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding event:", error);
      alert("Could not add event.");
    }
  }

  // LOAD EVENT INTO FORM
  function startEditing(event: Event) {
    setEditingId(event.id);
    setEventName(event.eventName);
    setEventDate(event.eventDate);
    setLocation(event.location);
    setCost(String(event.cost));
    setContactPerson(event.contactPerson);
    setContactDetails(event.contactDetails);
    setStatus(event.status);
    setNotes(event.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateEvent() {
    if (!editingId) return;

    if (!eventName.trim() || !eventDate) {
      alert("Event name and date are required.");
      return;
    }

    try {
      await updateDoc(doc(db, "events", editingId), {
        eventName: eventName.trim(),
        eventDate,
        location: location.trim(),
        cost: Number(cost) || 0,
        contactPerson: contactPerson.trim(),
        contactDetails: contactDetails.trim(),
        status,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating event:", error);
      alert("Could not update event.");
    }
  }

  // DELETE
  async function deleteEvent(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this event?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "events", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting event:", error);
      alert("Could not delete event.");
    }
  }

  async function handleExport() {
  try {
    await exportToGoogleSheets("Events", events);
    alert("Events exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export events.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Events");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const eventRef = doc(db, "events", row.id);

      await updateDoc(eventRef, {
        eventName: String(row.eventName ?? ""),
        eventDate: String(row.eventDate ?? ""),
        location: String(row.location ?? ""),
        cost: Number(row.cost ?? 0),
        contactPerson: String(row.contactPerson ?? ""),
        contactDetails: String(row.contactDetails ?? ""),
        status: String(row.status ?? ""),
        notes: String(row.notes ?? ""),
      });

      updated++;
    }

    alert(`${updated} events imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import events.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">
      Events
    </h1>

    <p className="mt-1 text-gray-500">
      Track events, opportunities and upcoming activations.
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
      <div className="mt-8 max-w-3xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingId ? "Edit Event" : "Add Event"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Event Name"
            value={eventName}
            onChange={(e) => setEventName(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="date"
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Participation Cost"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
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
            <option value="Applied">Applied</option>
            <option value="Confirmed">Confirmed</option>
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
            onClick={editingId ? updateEvent : addEvent}
            className="rounded-xl bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Event"}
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
          <h2 className="font-semibold">Events</h2>

          <span className="text-sm text-gray-500">
            {events.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-6 py-3">Event</th>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Location</th>
                <th className="px-6 py-3">Cost</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {events.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No events added yet.
                  </td>
                </tr>
              ) : (
                events.map((event) => (
                  <tr
                    key={event.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {event.eventName}
                      </div>

                      {event.notes && (
                        <div className="mt-1 max-w-56 truncate text-xs text-gray-500">
                          {event.notes}
                        </div>
                      )}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {event.eventDate}
                    </td>

                    <td className="px-6 py-4">
                      {event.location || "—"}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      ₹{Number(event.cost || 0).toLocaleString("en-IN")}
                    </td>

                    <td className="px-6 py-4">
                      <div>{event.contactPerson || "—"}</div>

                      {event.contactDetails && (
                        <div className="text-xs text-gray-500">
                          {event.contactDetails}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {event.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(event)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteEvent(event.id)}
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