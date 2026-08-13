import jsPDF from "jspdf";
import type { UserOptions } from "jspdf-autotable";

export const PDF_COLORS = {
  primary: [26, 35, 126] as [number, number, number],
  accent: [163, 230, 53] as [number, number, number],
  dark: [15, 23, 42] as [number, number, number],
  muted: [100, 116, 139] as [number, number, number],
  border: [226, 232, 240] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
};

export const LOGO_PATH = "/sirik-logo.png";

let cachedLogoDataUrl: string | null = null;

export async function loadLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) {
    return cachedLogoDataUrl;
  }

  try {
    const response = await fetch(LOGO_PATH);

    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();

    cachedLogoDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

export function createBrandedPdf(title: string) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  doc.setProperties({
    title,
    subject: title,
    author: "SIRIK",
  });

  return doc;
}

export async function drawPdfHeader(
  doc: jsPDF,
  options: {
    documentTitle: string;
    documentMeta?: string[];
    pageNumber?: number;
    totalPages?: number;
  }
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const logoDataUrl = await loadLogoDataUrl();

  doc.setFillColor(...PDF_COLORS.white);
  doc.rect(0, 0, pageWidth, 42, "F");

  doc.setDrawColor(...PDF_COLORS.border);
  doc.setLineWidth(0.4);
  doc.line(14, 41.5, pageWidth - 14, 41.5);

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", 14, 10, 34, 22);
  } else {
    doc.setFontSize(18);
    doc.setTextColor(...PDF_COLORS.accent);
    doc.text("SIRIK", 14, 22);
  }

  doc.setFontSize(16);
  doc.setTextColor(...PDF_COLORS.dark);
  doc.text(options.documentTitle, pageWidth - 14, 16, { align: "right" });

  doc.setFontSize(9);
  doc.setTextColor(...PDF_COLORS.muted);

  options.documentMeta?.forEach((line, index) => {
    doc.text(line, pageWidth - 14, 22 + index * 5, { align: "right" });
  });

  if (options.pageNumber && options.totalPages) {
    doc.setFontSize(8);
    doc.text(
      `Page ${options.pageNumber} of ${options.totalPages}`,
      pageWidth - 14,
      38,
      { align: "right" }
    );
  }
}

export function drawSectionTitle(
  doc: jsPDF,
  title: string,
  x: number,
  y: number
) {
  doc.setFontSize(10);
  doc.setTextColor(...PDF_COLORS.primary);
  doc.text(title.toUpperCase(), x, y);
  doc.setDrawColor(...PDF_COLORS.primary);
  doc.setLineWidth(0.3);
  doc.line(x, y + 1.5, x + 28, y + 1.5);
}

export function drawInfoBlock(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  lines: string[]
) {
  doc.setFontSize(9);
  doc.setTextColor(...PDF_COLORS.dark);

  let currentY = y;

  lines.forEach((line) => {
    if (!line) return;

    const wrapped = doc.splitTextToSize(line, width);
    doc.text(wrapped, x, currentY);
    currentY += wrapped.length * 4.5;
  });

  return currentY;
}

export function drawTotalsBlock(
  doc: jsPDF,
  startY: number,
  rows: Array<{ label: string; value: string; emphasis?: boolean }>
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const labelX = pageWidth - 72;
  const valueX = pageWidth - 14;
  let y = startY;

  rows.forEach((row) => {
    doc.setFontSize(row.emphasis ? 11 : 9);
    doc.setTextColor(...(row.emphasis ? PDF_COLORS.dark : PDF_COLORS.muted));
    doc.text(row.label, labelX, y, { align: "right" });
    doc.setTextColor(...PDF_COLORS.dark);
    doc.text(row.value, valueX, y, { align: "right" });
    y += row.emphasis ? 8 : 6;
  });

  return y;
}

export function getStandardTableStyles(): UserOptions {
  return {
    theme: "grid",
    headStyles: {
      fillColor: PDF_COLORS.primary,
      textColor: 255,
      fontStyle: "bold",
      fontSize: 9,
      cellPadding: 3,
    },
    styles: {
      fontSize: 9,
      cellPadding: 3,
      lineColor: PDF_COLORS.border,
      lineWidth: 0.1,
      textColor: PDF_COLORS.dark,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14 },
  };
}

export function addPageNumbers(doc: jsPDF) {
  const totalPages = doc.getNumberOfPages();

  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(
      `Page ${page} of ${totalPages}`,
      doc.internal.pageSize.getWidth() / 2,
      doc.internal.pageSize.getHeight() - 8,
      { align: "center" }
    );
    doc.text(
      "SIRIK",
      14,
      doc.internal.pageSize.getHeight() - 8
    );
  }
}
