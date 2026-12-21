export function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function reportCsv(columns: string[], rows: string[][]) {
  return "\uFEFF" + [columns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export async function exportReport(format: "csv" | "excel", name: string, columns: string[], rows: string[][]) {
  let blob: Blob;
  if (format === "csv") {
    blob = new Blob([reportCsv(columns, rows)], { type: "text/csv;charset=utf-8" });
  } else {
    if (rows.length + 1 > 1_048_576) throw new Error("The report exceeds Excel's row limit.");
    if ([columns, ...rows].some((row) => row.some((value) => value.length > 32_767))) {
      throw new Error("A report value exceeds Excel's cell length limit.");
    }
    const { default: writeExcelFile } = await import("write-excel-file/browser");
    blob = await writeExcelFile([{ sheet: "Report", data: [columns, ...rows].map((row) =>
      row.map((value) => ({ type: String, value }))) }]).toBlob();
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = `${name}.${format === "csv" ? "csv" : "xlsx"}`;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
