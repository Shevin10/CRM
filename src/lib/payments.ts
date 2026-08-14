import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import { computePaymentStatus, type PaymentStatusType } from "@/lib/invoices";

export type PaymentMethod =
  | "Cash"
  | "Bank Transfer"
  | "UPI"
  | "Cheque"
  | "Other";

export type PaymentRecord = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  notes: string;
  createdAt?: string;
};

export async function recordInvoicePayment(params: {
  invoiceId: string;
  amount: number;
  paymentDate: string;
  paymentMethod: PaymentMethod;
  notes?: string;
}) {
  const paymentAmount = Number(params.amount) || 0;

  if (paymentAmount <= 0) {
    throw new Error("Payment amount must be greater than 0.");
  }

  const invoiceRef = doc(db, "invoices", params.invoiceId);

  await runTransaction(db, async (transaction) => {
    const invoiceSnap = await transaction.get(invoiceRef);

    if (!invoiceSnap.exists()) {
      throw new Error("Invoice not found.");
    }

    const invoiceData = invoiceSnap.data() || {};
    const invoiceTotal = Number(invoiceData.total ?? 0);
    const previousPaid = Number(invoiceData.amountPaid ?? 0);
    const currentBalance = Math.max(0, invoiceTotal - previousPaid);

    if (paymentAmount > currentBalance + 0.01) {
      throw new Error(
        `Payment amount (₹${paymentAmount}) cannot exceed balance due (₹${currentBalance}).`
      );
    }

    const newAmountPaid = Math.round((previousPaid + paymentAmount) * 100) / 100;
    const newBalanceDue = Math.max(0, Math.round((invoiceTotal - newAmountPaid) * 100) / 100);
    const dueDate = String(invoiceData.dueDate ?? "");
    const workflowStatus = String(invoiceData.status ?? "Draft");

    const newPaymentStatus = computePaymentStatus(
      newBalanceDue,
      newAmountPaid,
      dueDate,
      workflowStatus
    );

    const paymentRef = doc(collection(db, "payments"));

    transaction.set(paymentRef, {
      invoiceId: params.invoiceId,
      invoiceNumber: String(invoiceData.invoiceNumber ?? ""),
      partyName: String(invoiceData.partyName ?? ""),
      amount: paymentAmount,
      paymentDate: params.paymentDate,
      paymentMethod: params.paymentMethod,
      notes: (params.notes || "").trim(),
      createdAt: serverTimestamp(),
    });

    const existingActivities = Array.isArray(invoiceData.activities)
      ? invoiceData.activities
      : [];

    const newActivity = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      action: `Payment Recorded (₹${paymentAmount})`,
      performedBy: "User",
      details: `Paid via ${params.paymentMethod}${params.notes ? ` (${params.notes})` : ""}`,
    };

    transaction.update(invoiceRef, {
      amountPaid: newAmountPaid,
      balanceDue: newBalanceDue,
      paymentStatus: newPaymentStatus,
      activities: [newActivity, ...existingActivities],
      updatedAt: serverTimestamp(),
    });
  });
}

export async function fetchPaymentsForInvoice(
  invoiceId: string
): Promise<PaymentRecord[]> {
  const q = query(
    collection(db, "payments"),
    where("invoiceId", "==", invoiceId)
  );

  const snapshot = await getDocs(q);

  const list = snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      invoiceId: String(data.invoiceId ?? ""),
      invoiceNumber: String(data.invoiceNumber ?? ""),
      partyName: String(data.partyName ?? ""),
      amount: Number(data.amount ?? 0),
      paymentDate: String(data.paymentDate ?? ""),
      paymentMethod: (data.paymentMethod || "Bank Transfer") as PaymentMethod,
      notes: String(data.notes ?? ""),
    } satisfies PaymentRecord;
  });

  list.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  return list;
}

export async function fetchAllPayments(): Promise<PaymentRecord[]> {
  const snapshot = await getDocs(collection(db, "payments"));

  const list = snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      invoiceId: String(data.invoiceId ?? ""),
      invoiceNumber: String(data.invoiceNumber ?? ""),
      partyName: String(data.partyName ?? ""),
      amount: Number(data.amount ?? 0),
      paymentDate: String(data.paymentDate ?? ""),
      paymentMethod: (data.paymentMethod || "Bank Transfer") as PaymentMethod,
      notes: String(data.notes ?? ""),
    } satisfies PaymentRecord;
  });

  list.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  return list;
}
