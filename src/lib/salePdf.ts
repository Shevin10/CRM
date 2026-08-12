import autoTable from "jspdf-autotable";

import { COMPANY, formatDate } from "@/lib/invoices";
import {
  addPageNumbers,
  createBrandedPdf,
  drawInfoBlock,
  drawPdfHeader,
  drawSectionTitle,
  getStandardTableStyles,
} from "@/lib/pdfDocument";

export type SalePdfRecord = {
  invoiceNumber?: string;
  retailer: string;
  product: string;
  productId?: string;
  quantity: number;
  previousStock?: number;
  saleDate: string;
  status: string;
  notes: string;
};

export async function downloadSalePdf(sale: SalePdfRecord) {
  const doc = createBrandedPdf("Sales Record - SIRIK");
  const documentId = sale.invoiceNumber ?? `${sale.product}-${sale.saleDate}`;

  await drawPdfHeader(doc, {
    documentTitle: "SALES RECORD",
    documentMeta: [
      `Reference: ${documentId}`,
      `Date: ${formatDate(sale.saleDate)}`,
      `Status: ${sale.status}`,
    ],
  });

  drawSectionTitle(doc, "Sale Details", 14, 52);
  drawInfoBlock(doc, 14, 58, 180, [
    `Retailer: ${sale.retailer || "—"}`,
    `Product: ${sale.product}`,
    sale.productId ? `Product ID: ${sale.productId}` : "",
    `Quantity Sold: ${sale.quantity}`,
    sale.previousStock !== undefined
      ? `Previous Stock: ${sale.previousStock}`
      : "Previous Stock: N/A",
    sale.notes ? `Notes: ${sale.notes}` : "",
  ]);

  autoTable(doc, {
    ...getStandardTableStyles(),
    startY: 95,
    head: [["Product", "Qty Sold", "Previous Stock", "Retailer", "Date", "Status"]],
    body: [
      [
        sale.product,
        String(sale.quantity),
        sale.previousStock !== undefined ? String(sale.previousStock) : "N/A",
        sale.retailer || "—",
        formatDate(sale.saleDate),
        sale.status,
      ],
    ],
  });

  drawSectionTitle(doc, "Company", 14, 130);
  drawInfoBlock(doc, 14, 136, 180, [
    COMPANY.name,
    COMPANY.tagline,
    COMPANY.address,
  ]);

  addPageNumbers(doc);
  doc.save(`sale-${documentId.replace(/[^a-zA-Z0-9-_]/g, "-")}.pdf`);
}
