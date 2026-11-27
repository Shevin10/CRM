export async function exportToGoogleSheets(
  sheetName: string,
  rows: unknown[]
) {
  const url = process.env.NEXT_PUBLIC_GOOGLE_SHEETS_URL;

  if (!url) {
    throw new Error("Google Sheets URL is not configured.");
  }

  await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
    },
    body: JSON.stringify({
      sheetName,
      rows,
    }),
  });
}

export async function importFromGoogleSheets(sheetName: string) {
  const url = process.env.NEXT_PUBLIC_GOOGLE_SHEETS_URL;

  if (!url) {
    throw new Error("Google Sheets URL is not configured.");
  }

  const response = await fetch(
    `${url}?sheetName=${encodeURIComponent(sheetName)}`
  );

  if (!response.ok) {
    throw new Error("Could not read Google Sheets data.");
  }

  const data = await response.json();

  if (!data.success) {
    throw new Error(data.message || "Import failed.");
  }

  return data.rows;
}