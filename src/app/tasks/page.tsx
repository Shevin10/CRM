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

type Task = {
  id: string;
  title: string;
  assignedTo: string;
  deadline: string;
  priority: string;
  status: string;
  category: string;
  description: string;
};

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);

  const [title, setTitle] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [deadline, setDeadline] = useState("");
  const [priority, setPriority] = useState("Medium");
  const [status, setStatus] = useState("To Do");
  const [category, setCategory] = useState("General");
  const [description, setDescription] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // READ
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "tasks"),
      (snapshot) => {
        const taskList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Task[];

        setTasks(taskList);
      },
      (error) => {
        console.error("Error loading tasks:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setTitle("");
    setAssignedTo("");
    setDeadline("");
    setPriority("Medium");
    setStatus("To Do");
    setCategory("General");
    setDescription("");
    setEditingId(null);
  }

  // CREATE
  async function addTask() {
    if (!title.trim()) {
      alert("Task title is required.");
      return;
    }

    try {
      await addDoc(collection(db, "tasks"), {
        title: title.trim(),
        assignedTo: assignedTo.trim(),
        deadline,
        priority,
        status,
        category,
        description: description.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding task:", error);
      alert("Could not add task.");
    }
  }

  // LOAD TASK INTO FORM
  function startEditing(task: Task) {
    setEditingId(task.id);

    setTitle(task.title);
    setAssignedTo(task.assignedTo);
    setDeadline(task.deadline);
    setPriority(task.priority);
    setStatus(task.status);
    setCategory(task.category);
    setDescription(task.description);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateTask() {
    if (!editingId) return;

    if (!title.trim()) {
      alert("Task title is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "tasks", editingId), {
        title: title.trim(),
        assignedTo: assignedTo.trim(),
        deadline,
        priority,
        status,
        category,
        description: description.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating task:", error);
      alert("Could not update task.");
    }
  }

  // DELETE
  async function deleteTask(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this task?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "tasks", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting task:", error);
      alert("Could not delete task.");
    }
  }

  async function handleExport() {
  try {
    await exportToGoogleSheets("Tasks", tasks);
    alert("Tasks exported to Google Sheets!");
  } catch (error) {
    console.error("Export failed:", error);
    alert("Could not export tasks.");
  }
}

async function handleImport() {
  const confirmed = window.confirm(
    "Import changes from Google Sheets into Firebase?"
  );

  if (!confirmed) return;

  try {
    const rows = await importFromGoogleSheets("Tasks");

    let updated = 0;

    for (const row of rows) {
      if (!row.id) continue;

      const taskRef = doc(db, "tasks", row.id);

      await updateDoc(taskRef, {
        title: String(row.title ?? ""),
        assignedTo: String(row.assignedTo ?? ""),
        deadline: String(row.deadline ?? ""),
        priority: String(row.priority ?? ""),
        status: String(row.status ?? ""),
        category: String(row.category ?? ""),
        description: String(row.description ?? ""),
      });

      updated++;
    }

    alert(`${updated} tasks imported from Google Sheets!`);
  } catch (error) {
    console.error("Import failed:", error);
    alert("Could not import tasks.");
  }
}

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
  <div>
    <h1 className="text-2xl font-bold">
      Team Tasks
    </h1>

    <p className="mt-1 text-gray-500">
      Assign, track and manage team tasks and deadlines.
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
          {editingId ? "Edit Task" : "Add Task"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Task Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Assigned To"
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Deadline
            </label>

            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Low">Low Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="High">High Priority</option>
            <option value="Urgent">Urgent</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="To Do">To Do</option>
            <option value="In Progress">In Progress</option>
            <option value="Blocked">Blocked</option>
            <option value="Completed">Completed</option>
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="General">General</option>
            <option value="Inventory">Inventory</option>
            <option value="Retail">Retail</option>
            <option value="Customers">Customers</option>
            <option value="Influencers">Influencers</option>
            <option value="Sampling">Sampling</option>
            <option value="Marketing">Marketing</option>
            <option value="Events">Events</option>
          </select>

          <textarea
            placeholder="Task Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateTask : addTask}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Task"}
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
          <h2 className="font-semibold">Tasks</h2>

          <span className="text-sm text-gray-500">
            {tasks.length} total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Task</th>
                <th className="px-6 py-3">Assigned To</th>
                <th className="px-6 py-3">Category</th>
                <th className="px-6 py-3">Deadline</th>
                <th className="px-6 py-3">Priority</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {tasks.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No tasks added yet.
                  </td>
                </tr>
              ) : (
                tasks.map((task) => (
                  <tr
                    key={task.id}
                    className="border-t border-gray-100"
                  >
                    <td className="px-6 py-4">
                      <div className="font-medium">
                        {task.title}
                      </div>

                      {task.description && (
                        <div className="mt-1 max-w-56 truncate text-xs text-gray-500">
                          {task.description}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      {task.assignedTo || "—"}
                    </td>

                    <td className="px-6 py-4">
                      {task.category}
                    </td>

                    <td className="whitespace-nowrap px-6 py-4">
                      {task.deadline || "—"}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {task.priority}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                        {task.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex gap-3">
                        <button
                          onClick={() => startEditing(task)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteTask(task.id)}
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