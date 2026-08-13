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

  await drawPdfHeader(doc, {
    documentTitle: title,
    documentMeta: [
      `Invoice No: ${invoice.invoiceNumber}`,
      `Date: ${formatDate(invoice.invoiceDate)}`,
      invoice.dueDate ? `Due: ${formatDate(invoice.dueDate)}` : "",
      `Status: ${invoice.status}`,
    ].filter(Boolean),
  });

  drawSectionTitle(doc, partyLabel, 14, 52);
  let partyEndY = drawInfoBlock(doc, 14, 58, 85, [
    invoice.partyName || "—",
    invoice.partyAddress,
    invoice.partyPhone ? `Phone: ${invoice.partyPhone}` : "",
    invoice.partyEmail ? `Email: ${invoice.partyEmail}` : "",
    invoice.partyGstin ? `GSTIN: ${invoice.partyGstin}` : "",
  ]);

  drawSectionTitle(doc, "Company", 115, 52);
  drawInfoBlock(doc, 115, 58, 80, [
    COMPANY.name,
    COMPANY.tagline,
    COMPANY.address,
    COMPANY.phone ? `Phone: ${COMPANY.phone}` : "",
    COMPANY.email ? `Email: ${COMPANY.email}` : "",
    COMPANY.gstin ? `GSTIN: ${COMPANY.gstin}` : "",
  ]);

  autoTable(doc, {
    ...getStandardTableStyles(),
    startY: Math.max(partyEndY + 8, 95),
    head: [["#", "Description", "SKU", "Qty", "Rate", "Amount"]],
    body: invoice.lineItems.map((item, index) => [
      String(index + 1),
      item.description || "—",
      item.sku || "—",
      invoice.type === "purchase" && item.unit
        ? formatQuantityWithUnit(item.quantity, item.unit)
        : formatNumberForPdf(item.quantity),
      formatCurrencyForPdf(item.rate),
      formatCurrencyForPdf(item.amount),
    ]),
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 22 },
      3: { halign: "right", cellWidth: 16 },
      4: { halign: "right", cellWidth: 28 },
      5: { halign: "right", cellWidth: 32 },
    },
    headStyles: {
      fillColor: [26, 35, 126],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 9,
      cellPadding: 3,
      halign: "left",
    },
    didParseCell(data) {
      if (data.section === "head" && [3, 4, 5].includes(data.column.index)) {
        data.cell.styles.halign = "right";
      }
    },
  });

  const finalY =
    (doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? 120;

  let totalsY = drawTotalsBlock(doc, finalY + 8, [
    { label: "Subtotal", value: formatCurrencyForPdf(invoice.subtotal) },
    {
      label: `Tax (${invoice.taxRate}%)`,
      value: formatCurrencyForPdf(invoice.taxAmount),
    },
    {
      label: "Grand Total",
      value: formatCurrencyForPdf(invoice.total),
      emphasis: true,
    },
  ]);

  if (invoice.notes) {
    totalsY += 6;
    drawSectionTitle(doc, "Notes / Terms", 14, totalsY);
    drawInfoBlock(doc, 14, totalsY + 6, 180, [invoice.notes]);
  }

  totalsY += 18;
  drawSectionTitle(doc, "Payment Information", 14, totalsY);
  drawInfoBlock(doc, 14, totalsY + 6, 180, [
    "Please reference the invoice number on all payments.",
    invoice.dueDate
      ? `Payment due by ${formatDate(invoice.dueDate)}.`
      : "Payment terms as agreed.",
  ]);

  addPageNumbers(doc);
  doc.save(`${invoice.invoiceNumber}.pdf`);
}
