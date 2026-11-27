"use client";

import { useEffect, useMemo, useState } from "react";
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

type Expense = {
  id: string;
  description: string;
  category: string;
  amount: number;
  date: string;
  notes: string;
};

const CATEGORIES = [
  "Marketing",
  "Events",
  "Operations",
  "Travel",
  "Packaging",
  "Inventory",
  "Salary",
  "Utilities",
  "Rent",
  "Miscellaneous",
];

function getCurrentMonth() {
  const now = new Date();

  return `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, "0")}`;
}

export default function ExpensesPage() {
  // =========================================================
  // DATA
  // =========================================================

  const [expenses, setExpenses] =
    useState<Expense[]>([]);

  // =========================================================
  // FORM
  // =========================================================

  const [description, setDescription] =
    useState("");

  const [category, setCategory] =
    useState("Marketing");

  const [amount, setAmount] =
    useState("");

  const [date, setDate] =
    useState("");

  const [notes, setNotes] =
    useState("");

  const [editingId, setEditingId] =
    useState<string | null>(null);

  // =========================================================
  // MONTH FILTER
  // =========================================================

  const [selectedMonth, setSelectedMonth] =
    useState(getCurrentMonth());

  // =========================================================
  // LOAD EXPENSES
  // =========================================================

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "expenses"),
      (snapshot) => {
        const expenseList =
          snapshot.docs.map((document) => {
            const data =
              document.data();

            return {
              id: document.id,

              description:
                String(
                  data.description ?? ""
                ),

              category:
                String(
                  data.category ??
                    "Miscellaneous"
                ),

              amount:
                Number(
                  data.amount ?? 0
                ),

              date:
                String(
                  data.date ?? ""
                ),

              notes:
                String(
                  data.notes ?? ""
                ),
            };
          });

        expenseList.sort((a, b) =>
          b.date.localeCompare(a.date)
        );

        setExpenses(expenseList);
      },
      (error) => {
        console.error(
          "Error loading expenses:",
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
    setDescription("");
    setCategory("Marketing");
    setAmount("");
    setDate("");
    setNotes("");
    setEditingId(null);
  }

  // =========================================================
  // ADD EXPENSE
  // =========================================================

  async function addExpense() {
    const trimmedDescription =
      description.trim();

    const numericAmount =
      Number(amount);

    if (!trimmedDescription) {
      alert(
        "Expense description is required."
      );
      return;
    }

    if (
      !Number.isFinite(
        numericAmount
      ) ||
      numericAmount <= 0
    ) {
      alert(
        "Amount must be greater than 0."
      );
      return;
    }

    if (!date) {
      alert(
        "Please select an expense date."
      );
      return;
    }

    try {
      await addDoc(
        collection(db, "expenses"),
        {
          description:
            trimmedDescription,

          category,

          amount:
            numericAmount,

          date,

          notes:
            notes.trim(),

          createdAt:
            serverTimestamp(),
        }
      );

      resetForm();

      alert(
        "Expense added successfully."
      );
    } catch (error) {
      console.error(
        "Error adding expense:",
        error
      );

      alert(
        "Could not add expense."
      );
    }
  }

  // =========================================================
  // START EDITING
  // =========================================================

  function startEditing(
    expense: Expense
  ) {
    setEditingId(
      expense.id
    );

    setDescription(
      expense.description
    );

    setCategory(
      expense.category
    );

    setAmount(
      String(expense.amount)
    );

    setDate(
      expense.date
    );

    setNotes(
      expense.notes
    );

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // =========================================================
  // UPDATE EXPENSE
  // =========================================================

  async function updateExpense() {
    if (!editingId) {
      return;
    }

    const trimmedDescription =
      description.trim();

    const numericAmount =
      Number(amount);

    if (!trimmedDescription) {
      alert(
        "Expense description is required."
      );
      return;
    }

    if (
      !Number.isFinite(
        numericAmount
      ) ||
      numericAmount <= 0
    ) {
      alert(
        "Amount must be greater than 0."
      );
      return;
    }

    if (!date) {
      alert(
        "Please select an expense date."
      );
      return;
    }

    try {
      await updateDoc(
        doc(
          db,
          "expenses",
          editingId
        ),
        {
          description:
            trimmedDescription,

          category,

          amount:
            numericAmount,

          date,

          notes:
            notes.trim(),

          updatedAt:
            serverTimestamp(),
        }
      );

      resetForm();

      alert(
        "Expense updated successfully."
      );
    } catch (error) {
      console.error(
        "Error updating expense:",
        error
      );

      alert(
        "Could not update expense."
      );
    }
  }

  // =========================================================
  // DELETE EXPENSE
  // =========================================================

  async function deleteExpense(
    id: string
  ) {
    const confirmed =
      window.confirm(
        "Are you sure you want to delete this expense?"
      );

    if (!confirmed) {
      return;
    }

    try {
      await deleteDoc(
        doc(
          db,
          "expenses",
          id
        )
      );

      if (
        editingId === id
      ) {
        resetForm();
      }

      alert(
        "Expense deleted successfully."
      );
    } catch (error) {
      console.error(
        "Error deleting expense:",
        error
      );

      alert(
        "Could not delete expense."
      );
    }
  }

  // =========================================================
  // MONTHLY EXPENSES
  // =========================================================

  const monthlyExpenses =
    useMemo(() => {
      return expenses.filter(
        (expense) =>
          expense.date.startsWith(
            selectedMonth
          )
      );
    }, [
      expenses,
      selectedMonth,
    ]);

  // =========================================================
  // CATEGORY TOTALS
  // =========================================================

  const categoryTotals =
    useMemo(() => {
      const totals: Record<
        string,
        number
      > = {};

      monthlyExpenses.forEach(
        (expense) => {
          totals[
            expense.category
          ] =
            (totals[
              expense.category
            ] ?? 0) +
            expense.amount;
        }
      );

      return Object.entries(
        totals
      ).sort(
        (a, b) =>
          b[1] - a[1]
      );
    }, [monthlyExpenses]);

  // =========================================================
  // TOTAL
  // =========================================================

  const totalMonthlyExpense =
    useMemo(() => {
      return monthlyExpenses.reduce(
        (total, expense) =>
          total + expense.amount,
        0
      );
    }, [monthlyExpenses]);

  // =========================================================
  // PIE CHART
  // =========================================================

  const pieSegments =
    useMemo(() => {
      if (
        totalMonthlyExpense === 0
      ) {
        return [];
      }

      let currentAngle = 0;

      return categoryTotals.map(
        ([category, value]) => {
          const percentage =
            (value /
              totalMonthlyExpense) *
            100;

          const start =
            currentAngle;

          currentAngle +=
            percentage * 3.6;

          return {
            category,
            value,
            percentage,
            start,
            end: currentAngle,
          };
        }
      );
    }, [
      categoryTotals,
      totalMonthlyExpense,
    ]);

  const pieGradient =
    pieSegments.length > 0
      ? `conic-gradient(${pieSegments
          .map(
            (segment, index) =>
              `${getChartColor(index)} ${segment.start}deg ${segment.end}deg`
          )
          .join(", ")})`
      : "conic-gradient(#e5e7eb 0deg 360deg)";

  // =========================================================
  // GOOGLE SHEETS
  // =========================================================

  async function handleExport() {
    try {
      await exportToGoogleSheets("Expenses", expenses);
      alert("Expenses exported to Google Sheets!");
    } catch (error) {
      console.error("Export failed:", error);
      alert("Could not export expenses.");
    }
  }

  async function handleImport() {
    const confirmed = window.confirm(
      "Import changes from Google Sheets into Firebase?"
    );

    if (!confirmed) return;

    try {
      const rows = await importFromGoogleSheets("Expenses");

      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;

        const expenseRef = doc(db, "expenses", row.id);

        await updateDoc(expenseRef, {
          description: String(row.description ?? ""),
          category: String(row.category ?? "Miscellaneous"),
          amount: Number(row.amount ?? 0),
          date: String(row.date ?? ""),
          notes: String(row.notes ?? ""),
        });

        updated++;
      }

      alert(`${updated} expenses imported from Google Sheets!`);
    } catch (error) {
      console.error("Import failed:", error);
      alert("Could not import expenses.");
    }
  }

  // =========================================================
  // RENDER
  // =========================================================

  return (
    <div>
      {/* =====================================================
          HEADER
          ===================================================== */}

      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">
            Expenses
          </h1>

          <p className="mt-1 text-gray-500">
            Track business expenses and
            view monthly spending.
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

      {/* =====================================================
          FORM
          ===================================================== */}

      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingId
            ? "Edit Expense"
            : "Add Expense"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {/* DESCRIPTION */}

          <input
            type="text"
            placeholder="Expense Description"
            value={description}
            onChange={(e) =>
              setDescription(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          {/* CATEGORY */}

          <select
            value={category}
            onChange={(e) =>
              setCategory(
                e.target.value
              )
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            {CATEGORIES.map(
              (item) => (
                <option
                  key={item}
                  value={item}
                >
                  {item}
                </option>
              )
            )}
          </select>

          {/* AMOUNT */}

          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
              ₹
            </span>

            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Amount"
              value={amount}
              onChange={(e) =>
                setAmount(
                  e.target.value
                )
              }
              className="w-full rounded-lg border border-gray-300 py-2 pl-8 pr-3"
            />
          </div>

          {/* DATE */}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Expense Date
            </label>

            <input
              type="date"
              value={date}
              onChange={(e) =>
                setDate(
                  e.target.value
                )
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </div>

          {/* NOTES */}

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
                ? updateExpense
                : addExpense
            }
            className="rounded-lg bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId
              ? "Save Changes"
              : "Add Expense"}
          </button>

          {editingId && (
            <button
              onClick={
                resetForm
              }
              className="rounded-lg border border-gray-300 px-5 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* =====================================================
          MONTHLY ANALYTICS
          ===================================================== */}

      <div className="mt-10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-xl font-bold">
              Monthly Expense Breakdown
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              See where the money was
              spent during the selected
              month.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Select Month
            </label>

            <input
              type="month"
              value={
                selectedMonth
              }
              onChange={(e) =>
                setSelectedMonth(
                  e.target.value
                )
              }
              className="rounded-lg border border-gray-300 bg-white px-3 py-2"
            />
          </div>
        </div>

        {/* ===================================================
            TOTAL
            =================================================== */}

        <div className="mt-5 rounded-xl border border-gray-200 bg-white p-6">
          <p className="text-sm text-gray-500">
            Total Expenses
          </p>

          <p className="mt-1 text-3xl font-bold">
            ₹
            {totalMonthlyExpense.toLocaleString(
              "en-IN"
            )}
          </p>
        </div>

        {/* ===================================================
            CHART
            =================================================== */}

        <div className="mt-5">
          {/* PIE */}

          <div className="rounded-xl border border-gray-200 bg-white p-6">
            <h3 className="font-semibold">
              Expense Distribution
            </h3>

            {totalMonthlyExpense ===
            0 ? (
              <div className="flex min-h-80 items-center justify-center text-center text-gray-500">
                No expenses recorded
                for this month.
              </div>
            ) : (
              <div className="mt-6 flex min-h-80 flex-col items-center justify-center gap-6 sm:flex-row">
                <div
                  className="h-64 w-64 shrink-0 rounded-full"
                  style={{
                    background:
                      pieGradient,
                  }}
                >
                  <div className="m-auto mt-16 flex h-32 w-32 items-center justify-center rounded-full bg-white text-center shadow-sm">
                    <div>
                      <p className="text-xs text-gray-500">
                        Total
                      </p>

                      <p className="mt-1 text-sm font-bold">
                        ₹
                        {totalMonthlyExpense.toLocaleString(
                          "en-IN"
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="w-full space-y-3">
                  {pieSegments.map(
                    (
                      segment,
                      index
                    ) => (
                      <div
                        key={
                          segment.category
                        }
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{
                              background:
                                getChartColor(
                                  index
                                ),
                            }}
                          />

                          <span>
                            {
                              segment.category
                            }
                          </span>
                        </div>

                        <div className="text-right">
                          <span className="font-medium">
                            ₹
                            {segment.value.toLocaleString(
                              "en-IN"
                            )}
                          </span>

                          <span className="ml-2 text-xs text-gray-500">
                            (
                            {segment.percentage.toFixed(
                              1
                            )}
                            %)
                          </span>
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =====================================================
          EXPENSE TABLE
          ===================================================== */}

      <div className="mt-10 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">
            Expense Records
          </h2>

          <span className="text-sm text-gray-500">
            {monthlyExpenses.length}{" "}
            this month
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">
                  Expense
                </th>

                <th className="px-6 py-3">
                  Category
                </th>

                <th className="px-6 py-3">
                  Amount
                </th>

                <th className="px-6 py-3">
                  Date
                </th>

                <th className="px-6 py-3">
                  Notes
                </th>

                <th className="px-6 py-3">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody>
              {monthlyExpenses.length ===
              0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-10 text-center text-gray-500"
                  >
                    No expenses recorded
                    for this month.
                  </td>
                </tr>
              ) : (
                monthlyExpenses.map(
                  (expense) => (
                    <tr
                      key={
                        expense.id
                      }
                      className="border-t border-gray-100"
                    >
                      <td className="px-6 py-4 font-medium">
                        {
                          expense.description
                        }
                      </td>

                      <td className="px-6 py-4">
                        {
                          expense.category
                        }
                      </td>

                      <td className="px-6 py-4 font-medium">
                        ₹
                        {expense.amount.toLocaleString(
                          "en-IN"
                        )}
                      </td>

                      <td className="whitespace-nowrap px-6 py-4">
                        {
                          expense.date
                        }
                      </td>

                      <td className="max-w-48 truncate px-6 py-4 text-gray-500">
                        {
                          expense.notes ||
                          "—"
                        }
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex gap-3">
                          <button
                            onClick={() =>
                              startEditing(
                                expense
                              )
                            }
                            className="text-sm font-medium text-blue-600 hover:text-blue-800"
                          >
                            Edit
                          </button>

                          <button
                            onClick={() =>
                              deleteExpense(
                                expense.id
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

// ===========================================================
// CHART COLORS
// ===========================================================

function getChartColor(
  index: number
) {
  const colors = [
    "#4f46e5",
    "#059669",
    "#f59e0b",
    "#dc2626",
    "#7c3aed",
    "#0891b2",
    "#db2777",
    "#65a30d",
    "#ea580c",
    "#475569",
  ];

  return colors[
    index % colors.length
  ];
}