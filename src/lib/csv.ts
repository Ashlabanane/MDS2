export type CsvColumn<T> = { header: string; value: (row: T) => string | number | boolean | null | undefined };

function formatCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (typeof value === "boolean") text = value ? "oui" : "non";
  else if (typeof value === "number") text = Number.isFinite(value) ? String(Math.round(value * 1000) / 1000).replace(".", ",") : "";
  else text = value;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV au format Excel français : séparateur « ; », virgule décimale, BOM UTF-8. */
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => formatCell(c.header)).join(";")];
  for (const row of rows) lines.push(columns.map((c) => formatCell(c.value(row))).join(";"));
  return "﻿" + lines.join("\r\n");
}

export function downloadText(filename: string, content: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
