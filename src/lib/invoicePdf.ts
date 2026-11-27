import autoTable from "jspdf-autotable";

import {
  COMPANY,
  formatCurrencyForPdf,
  formatDate,
  formatNumberForPdf,
  type Invoice,
} from "@/lib/invoices";
import { formatQuantityWithUnit } from "@/lib/purchaseUnits";
import {
  addPageNumbers,
  createBrandedPdf,
  drawInfoBlock,
  drawPdfHeader,
  drawSectionTitle,
  drawTotalsBlock,
  getStandardTableStyles,
} from "@/lib/pdfDocument";

/**
 * Generates the  sales/purchase invoice PDF.
 *
 * Layout follows the reference  document:
 * -  branded header
 * - Document title + invoice metadata
 * - Bill To / Ship To + Company information
 * - Itemized tax-invoice table
 * - GST/totals block
 * - Notes / Terms
 * - Payment information
 * - Page number footer
 */
export async function downloadInvoicePdf(invoice: Invoice) {
  const doc = createBrandedPdf(`${invoice.invoiceNumber}`);
  const isSales = invoice.type === "sales";

  const title = isSales ? "TAX INVOICE" : "PURCHASE INVOICE";
  const partyLabel = isSales ? "Bill To" : "Vendor";
  const paymentStatus = invoice.paymentStatus || "Unpaid";

  // ------------------------------------------------------------
  // HEADER
  // ------------------------------------------------------------
  await drawPdfHeader(doc, {
    documentTitle: title,
    documentMeta: [
      `Invoice No: ${invoice.invoiceNumber}`,
      `Date: ${formatDate(invoice.invoiceDate)}`,
      invoice.paymentTerms ? `Terms: ${invoice.paymentTerms}` : "",
      invoice.dueDate ? `Due: ${formatDate(invoice.dueDate)}` : "",
      `Status: ${invoice.status}`,
      `Payment: ${paymentStatus}`,
    ].filter(Boolean),
  });

  // ------------------------------------------------------------
  // BILL TO / SHIP TO / COMPANY
  // ------------------------------------------------------------
  drawSectionTitle(doc, partyLabel, 14, 52);

  const partyLines = [
    invoice.partyName || "—",
    invoice.partyAddress || "—",
    invoice.partyPhone ? `Phone: ${invoice.partyPhone}` : "",
    invoice.partyEmail ? `Email: ${invoice.partyEmail}` : "",
    invoice.partyGstin ? `GSTIN: ${invoice.partyGstin}` : "",
  ].filter(Boolean);

  let partyEndY = drawInfoBlock(doc, 14, 58, 82, partyLines);

  // Put shipping information directly below Bill To when available.
  if (isSales && invoice.shippingAddress) {
    const shipStartY = partyEndY + 3;
    drawSectionTitle(doc, "Ship To", 14, shipStartY);
    partyEndY = drawInfoBlock(doc, 14, shipStartY + 6, 82, [
      invoice.shippingAddress,
    ]);
  }

  drawSectionTitle(doc, "Company", 108, 52);

  const companyLines = [
    COMPANY.name,
    COMPANY.tagline,
    COMPANY.address,
    COMPANY.phone ? `Phone: ${COMPANY.phone}` : "",
    COMPANY.email ? `Email: ${COMPANY.email}` : "",
    COMPANY.gstin ? `GSTIN: ${COMPANY.gstin}` : "",
  ].filter(Boolean);

  const companyEndY = drawInfoBlock(doc, 108, 58, 87, companyLines);

  let topSectionEndY = Math.max(partyEndY, companyEndY);

  // ------------------------------------------------------------
  // TRANSPORT / E-WAY BILL
  // ------------------------------------------------------------
  const hasTransport = Boolean(
    invoice.transporterName ||
      invoice.vehicleNumber ||
      invoice.lrNumber ||
      invoice.ewayBillNumber ||
      invoice.transportDate ||
      invoice.destination
  );

  if (hasTransport) {
    topSectionEndY += 7;

    drawSectionTitle(
      doc,
      "Transport & E-Way Bill Details",
      14,
      topSectionEndY
    );

    const transportLines = [
      invoice.transporterName
        ? `Transporter: ${invoice.transporterName}`
        : "",
      invoice.vehicleNumber ? `Vehicle No: ${invoice.vehicleNumber}` : "",
      invoice.lrNumber ? `LR No: ${invoice.lrNumber}` : "",
      invoice.ewayBillNumber
        ? `E-Way Bill: ${invoice.ewayBillNumber}`
        : "",
      invoice.transportDate
        ? `Date: ${formatDate(invoice.transportDate)}`
        : "",
      invoice.destination ? `Destination: ${invoice.destination}` : "",
    ].filter(Boolean);

    topSectionEndY = drawInfoBlock(
      doc,
      14,
      topSectionEndY + 6,
      181,
      [transportLines.join("  |  ")]
    );
  }

  // ------------------------------------------------------------
  // ITEM TABLE
  // ------------------------------------------------------------
  const hasHsn = invoice.lineItems.some((item) => Boolean(item.hsnCode));
  const hasDisc = invoice.lineItems.some(
    (item) => Number(item.discountPercent ?? 0) > 0
  );

  const headRow = ["#", "Description", "SKU"];

  if (hasHsn) headRow.push("HSN");

  headRow.push("Qty", "Rate");

  if (hasDisc) headRow.push("Disc %");

  headRow.push("Amount");

  const body = invoice.lineItems.map((item, index) => {
    const row = [
      String(index + 1),
      item.description || "—",
      item.sku || "—",
    ];

    if (hasHsn) {
      row.push(item.hsnCode || "—");
    }

    row.push(
      invoice.type === "purchase" && item.unit
        ? formatQuantityWithUnit(item.quantity, item.unit)
        : formatNumberForPdf(item.quantity)
    );

    row.push(formatCurrencyForPdf(item.rate));

    if (hasDisc) {
      row.push(
        Number(item.discountPercent ?? 0) > 0
          ? `${item.discountPercent}%`
          : "—"
      );
    }

    row.push(formatCurrencyForPdf(item.amount));

    return row;
  });

  autoTable(doc, {
    ...getStandardTableStyles(),

    // Reference document places the item table after the party details.
    startY: Math.max(topSectionEndY + 10, 96),

    head: [headRow],
    body,

    // dark blue header.
    headStyles: {
      fillColor: [26, 35, 126],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 8.5,
      cellPadding: 3,
      halign: "left",
      valign: "middle",
    },

    bodyStyles: {
      fontSize: 8.5,
      cellPadding: 3,
      valign: "middle",
      textColor: [35, 35, 35],
    },

    alternateRowStyles: {
      fillColor: [246, 248, 252],
    },

    columnStyles: {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: hasDisc ? 43 : 48 },
      2: { cellWidth: 25 },
      ...(hasHsn ? { 3: { cellWidth: 23 } } : {}),
    },

    theme: "grid",

    styles: {
      lineColor: [210, 215, 225],
      lineWidth: 0.25,
    },

    margin: {
      left: 14,
      right: 14,
    },
  });

  const finalY =
    (doc as typeof doc & { lastAutoTable?: { finalY: number } })
      .lastAutoTable?.finalY ?? 120;

  // ------------------------------------------------------------
  // TAX + TOTALS
  // ------------------------------------------------------------
  const totalsItems: Array<{
    label: string;
    value: string;
    emphasis?: boolean;
  }> = [
    {
      label: "Subtotal",
      value: formatCurrencyForPdf(invoice.subtotal),
    },
  ];

  if (invoice.discountAmount && invoice.discountAmount > 0) {
    totalsItems.push({
      label: "Invoice Discount",
      value: `- ${formatCurrencyForPdf(invoice.discountAmount)}`,
    });

    totalsItems.push({
      label: "Taxable Amount",
      value: formatCurrencyForPdf(
        invoice.taxableAmount ??
          (invoice.subtotal - invoice.discountAmount)
      ),
    });
  }

  // Prefer the explicit tax type stored on the invoice.
  if (
    invoice.taxType === "inter" ||
    (invoice.igstAmount !== undefined && invoice.igstAmount > 0)
  ) {
    const rate = invoice.igstRate ?? invoice.taxRate;
    const amount = invoice.igstAmount ?? invoice.taxAmount;

    totalsItems.push({
      label: `IGST (${rate}%)`,
      value: formatCurrencyForPdf(amount),
    });
  } else if (
    invoice.taxType === "intra" ||
    (invoice.cgstAmount !== undefined && invoice.cgstAmount > 0)
  ) {
    const cgstRate = invoice.cgstRate ?? invoice.taxRate / 2;
    const cgstAmount = invoice.cgstAmount ?? invoice.taxAmount / 2;

    const sgstRate = invoice.sgstRate ?? invoice.taxRate / 2;
    const sgstAmount = invoice.sgstAmount ?? invoice.taxAmount / 2;

    totalsItems.push({
      label: `CGST (${cgstRate}%)`,
      value: formatCurrencyForPdf(cgstAmount),
    });

    totalsItems.push({
      label: `SGST (${sgstRate}%)`,
      value: formatCurrencyForPdf(sgstAmount),
    });
  } else {
    totalsItems.push({
      label: `Tax (${invoice.taxRate}%)`,
      value: formatCurrencyForPdf(invoice.taxAmount),
    });
  }

  if (invoice.freightCharges && invoice.freightCharges > 0) {
    totalsItems.push({
      label: "Freight Charges",
      value: formatCurrencyForPdf(invoice.freightCharges),
    });
  }

  if (invoice.handlingCharges && invoice.handlingCharges > 0) {
    totalsItems.push({
      label: "Handling Charges",
      value: formatCurrencyForPdf(invoice.handlingCharges),
    });
  }

  if (invoice.otherCharges && invoice.otherCharges > 0) {
    totalsItems.push({
      label: "Other Charges",
      value: formatCurrencyForPdf(invoice.otherCharges),
    });
  }

  totalsItems.push({
    label: "Grand Total",
    value: formatCurrencyForPdf(invoice.total),
    emphasis: true,
  });

  if (invoice.amountPaid !== undefined && invoice.amountPaid > 0) {
    totalsItems.push({
      label: "Amount Paid",
      value: formatCurrencyForPdf(invoice.amountPaid),
    });

    totalsItems.push({
      label: "Balance Due",
      value: formatCurrencyForPdf(
        invoice.balanceDue ??
          (invoice.total - invoice.amountPaid)
      ),
      emphasis: true,
    });
  }

  let totalsY = drawTotalsBlock(doc, finalY + 8, totalsItems);

  // ------------------------------------------------------------
  // NOTES / TERMS
  // ------------------------------------------------------------
  if (invoice.notes) {
    totalsY += 7;

    drawSectionTitle(doc, "Terms & Conditions / Notes", 14, totalsY);

    const notesEndY = drawInfoBlock(
      doc,
      14,
      totalsY + 6,
      181,
      invoice.notes
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    );

    totalsY = Math.max(totalsY, notesEndY);
  }

  // ------------------------------------------------------------
  // PAYMENT INFORMATION
  // ------------------------------------------------------------
  totalsY += 12;

  drawSectionTitle(
    doc,
    "Payment Information & Bank Details",
    14,
    totalsY
  );

  drawInfoBlock(doc, 14, totalsY + 6, 181, [
    "Please reference the invoice number on all payments.",
    invoice.paymentTerms
      ? `Terms: ${invoice.paymentTerms}.`
      : "Payment terms as agreed.",
    invoice.dueDate
      ? `Payment due by ${formatDate(invoice.dueDate)}.`
      : "",
    COMPANY.phone
      ? `For payment queries, contact ${COMPANY.phone}${
          COMPANY.email ? ` or ${COMPANY.email}` : ""
        }`
      : COMPANY.email
        ? `For payment queries, contact ${COMPANY.email}`
        : "",
  ].filter(Boolean));

  // ------------------------------------------------------------
  // FOOTER
  // ------------------------------------------------------------
  addPageNumbers(doc);

  doc.save(`${invoice.invoiceNumber}.pdf`);
}