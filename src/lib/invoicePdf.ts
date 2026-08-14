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

export async function downloadInvoicePdf(invoice: Invoice) {
  const doc = createBrandedPdf(`${invoice.invoiceNumber} - SIRIK`);
  const isSales = invoice.type === "sales";
  const title = isSales ? "TAX INVOICE" : "PURCHASE INVOICE";
  const partyLabel = isSales ? "Bill To" : "Vendor";

  const paymentStatus = invoice.paymentStatus || "Unpaid";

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

  drawSectionTitle(doc, partyLabel, 14, 52);
  let partyEndY = drawInfoBlock(doc, 14, 58, 85, [
    invoice.partyName || "—",
    invoice.partyAddress,
    invoice.shippingAddress ? `Ship To: ${invoice.shippingAddress}` : "",
    invoice.partyPhone ? `Phone: ${invoice.partyPhone}` : "",
    invoice.partyEmail ? `Email: ${invoice.partyEmail}` : "",
    invoice.partyGstin ? `GSTIN: ${invoice.partyGstin}` : "",
  ]);

  drawSectionTitle(doc, "Company", 115, 52);
  let companyEndY = drawInfoBlock(doc, 115, 58, 80, [
    COMPANY.name,
    COMPANY.tagline,
    COMPANY.address,
    COMPANY.phone ? `Phone: ${COMPANY.phone}` : "",
    COMPANY.email ? `Email: ${COMPANY.email}` : "",
    COMPANY.gstin ? `GSTIN: ${COMPANY.gstin}` : "",
  ]);

  let topSectionEndY = Math.max(partyEndY, companyEndY);

  // Optional Transport / E-Way Bill Details
  const hasTransport =
    invoice.transporterName ||
    invoice.vehicleNumber ||
    invoice.lrNumber ||
    invoice.ewayBillNumber ||
    invoice.transportDate ||
    invoice.destination;

  if (hasTransport) {
    topSectionEndY += 6;
    drawSectionTitle(doc, "Transport & E-Way Bill Details", 14, topSectionEndY);
    topSectionEndY = drawInfoBlock(doc, 14, topSectionEndY + 6, 180, [
      [
        invoice.transporterName ? `Transporter: ${invoice.transporterName}` : "",
        invoice.vehicleNumber ? `Vehicle No: ${invoice.vehicleNumber}` : "",
        invoice.lrNumber ? `LR No: ${invoice.lrNumber}` : "",
        invoice.ewayBillNumber ? `E-Way Bill: ${invoice.ewayBillNumber}` : "",
        invoice.transportDate ? `Date: ${formatDate(invoice.transportDate)}` : "",
        invoice.destination ? `Destination: ${invoice.destination}` : "",
      ]
        .filter(Boolean)
        .join(" | "),
    ]);
  }

  const hasHsn = invoice.lineItems.some((item) => Boolean(item.hsnCode));
  const hasDisc = invoice.lineItems.some((item) => Boolean(item.discountPercent));

  const headRow = ["#", "Description", "SKU"];
  if (hasHsn) headRow.push("HSN");
  headRow.push("Qty", "Rate");
  if (hasDisc) headRow.push("Disc %");
  headRow.push("Amount");

  autoTable(doc, {
    ...getStandardTableStyles(),
    startY: Math.max(topSectionEndY + 8, 95),
    head: [headRow],
    body: invoice.lineItems.map((item, index) => {
      const row = [
        String(index + 1),
        item.description || "—",
        item.sku || "—",
      ];
      if (hasHsn) row.push(item.hsnCode || "—");
      row.push(
        invoice.type === "purchase" && item.unit
          ? formatQuantityWithUnit(item.quantity, item.unit)
          : formatNumberForPdf(item.quantity),
        formatCurrencyForPdf(item.rate)
      );
      if (hasDisc) row.push(item.discountPercent ? `${item.discountPercent}%` : "—");
      row.push(formatCurrencyForPdf(item.amount));
      return row;
    }),
    headStyles: {
      fillColor: [26, 35, 126],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 9,
      cellPadding: 3,
      halign: "left",
    },
  });

  const finalY =
    (doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 120;

  const totalsItems: Array<{ label: string; value: string; emphasis?: boolean }> = [
    { label: "Subtotal", value: formatCurrencyForPdf(invoice.subtotal) },
  ];

  if (invoice.discountAmount && invoice.discountAmount > 0) {
    totalsItems.push({
      label: "Invoice Discount",
      value: `- ${formatCurrencyForPdf(invoice.discountAmount)}`,
    });
    totalsItems.push({
      label: "Taxable Amount",
      value: formatCurrencyForPdf(invoice.taxableAmount ?? (invoice.subtotal - invoice.discountAmount)),
    });
  }

  if (invoice.taxType === "inter" || (invoice.igstAmount && invoice.igstAmount > 0)) {
    const rate = invoice.igstRate ?? invoice.taxRate;
    const amt = invoice.igstAmount ?? invoice.taxAmount;
    totalsItems.push({
      label: `IGST (${rate}%)`,
      value: formatCurrencyForPdf(amt),
    });
  } else if (invoice.taxType === "intra" || (invoice.cgstAmount && invoice.cgstAmount > 0)) {
    const cgstR = invoice.cgstRate ?? invoice.taxRate / 2;
    const cgstA = invoice.cgstAmount ?? invoice.taxAmount / 2;
    const sgstR = invoice.sgstRate ?? invoice.taxRate / 2;
    const sgstA = invoice.sgstAmount ?? invoice.taxAmount / 2;
    totalsItems.push({
      label: `CGST (${cgstR}%)`,
      value: formatCurrencyForPdf(cgstA),
    });
    totalsItems.push({
      label: `SGST (${sgstR}%)`,
      value: formatCurrencyForPdf(sgstA),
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
      value: formatCurrencyForPdf(invoice.balanceDue ?? (invoice.total - invoice.amountPaid)),
      emphasis: true,
    });
  }

  let totalsY = drawTotalsBlock(doc, finalY + 8, totalsItems);

  if (invoice.notes) {
    totalsY += 6;
    drawSectionTitle(doc, "Notes / Terms", 14, totalsY);
    drawInfoBlock(doc, 14, totalsY + 6, 180, [invoice.notes]);
  }

  totalsY += 18;
  drawSectionTitle(doc, "Payment Information & Bank Details", 14, totalsY);
  drawInfoBlock(doc, 14, totalsY + 6, 180, [
    "Please reference the invoice number on all payments.",
    invoice.paymentTerms ? `Terms: ${invoice.paymentTerms}.` : "",
    invoice.dueDate
      ? `Payment due by ${formatDate(invoice.dueDate)}.`
      : "Payment terms as agreed.",
    COMPANY.phone ? `For payment queries, contact ${COMPANY.phone} or ${COMPANY.email}` : "",
  ].filter(Boolean));

  addPageNumbers(doc);
  doc.save(`${invoice.invoiceNumber}.pdf`);
}
