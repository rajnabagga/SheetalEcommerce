import { ApiRequestError, getAuthData } from "./auth-client";
import type { Analytics, DateRange } from "@/components/admin/dashboard-panels";

type ReportOrder = {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: string;
  grandTotal: string;
  currency: string;
  customerName: string;
  items: {
    productNameSnapshot: string;
    variantNameSnapshot: string | null;
    skuSnapshot: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    cancelledAt: string | null;
  }[];
};
type ReportCustomer = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  createdAt: string;
};
type ReportSheet = { name: string; rows: (string | number)[][] };

function excelAmount(value: string): string | number {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match || match[2].length + 2 > 15) return value;
  const number = Number(value);
  return Number.isFinite(number) && number.toFixed(2) === `${match[1]}${match[2]}.${(match[3] ?? "").padEnd(2, "0")}`
    ? number : value;
}

async function fetchDetails<T>(kind: "orders" | "customers", range: DateRange): Promise<T[]> {
  const rows: T[] = [];
  let after: string | null = null;
  do {
    const query = new URLSearchParams({ ...range, kind });
    if (after) query.set("after", after);
    let page: { rows: T[]; next: string | null };
    try {
      page = await getAuthData(`/dashboard/report-details?${query}`);
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 429) throw error;
      await new Promise((resolve) => setTimeout(resolve, 60_000));
      page = await getAuthData(`/dashboard/report-details?${query}`);
    }
    rows.push(...page.rows);
    if (page.next && page.next === after) throw new Error("Report pagination did not advance.");
    after = page.next;
  } while (after);
  return rows;
}

export async function collectReport(analytics: Analytics, range: DateRange): Promise<ReportSheet[]> {
  const [orders, customers] = await Promise.all([
    analytics.permissions.canViewOrders ? fetchDetails<ReportOrder>("orders", range) : Promise.resolve(null),
    analytics.permissions.canViewCustomers ? fetchDetails<ReportCustomer>("customers", range) : Promise.resolve(null),
  ]);
  const sheets: ReportSheet[] = [
    { name: "Summary", rows: [
      ["Dashboard report", `${range.from} to ${range.to} (inclusive UTC)`],
      ["Metric", "Selected period", "Previous period"],
      ["Order revenue (INR)", excelAmount(analytics.current.revenue), excelAmount(analytics.previous.revenue)],
      ["Total orders", analytics.current.orders, analytics.previous.orders],
      ["New active accounts", analytics.current.users, analytics.previous.users],
      ["Pending orders", analytics.current.pending, analytics.previous.pending],
      ["Active products (current)", analytics.totalProducts],
      ["Low-stock records (current)", analytics.lowStockProducts],
      ["Notes", "Revenue excludes orders currently pending or cancelled. Orders and accounts are grouped by creation date; statuses are current. Inventory is a current snapshot."],
      ["Detail availability", `Orders: ${orders === null ? "orders.read permission required" : "included"}; customers: ${customers === null ? "customers.read permission required" : "included"}.`],
      ["Detail scope", "Orders include all statuses. Customers are active, non-deleted accounts. Records are read while the report is prepared and may change during export."],
      ["Top lists", "Best sellers and reviews are limited to the five shown on the dashboard."],
    ] },
    { name: "Daily trends", rows: [
      ["Date (UTC)", "Revenue (INR)", "Orders", "New active accounts", "Pending orders"],
      ...analytics.series.map((day) => [day.day, excelAmount(day.revenue), day.orders, day.users, day.pending]),
    ] },
    { name: "Best sellers", rows: [
      ["Product", "Units sold", "Item revenue (INR)"],
      ...analytics.topProducts.map((product) => [product.name, product.units, excelAmount(product.revenue)]),
    ] },
  ];
  if (analytics.topReviews !== null) sheets.push({ name: "Top reviews", rows: [
    ["Reviewer", "Product", "Rating", "Title", "Review"],
    ...analytics.topReviews.map((review) => [
      review.reviewerName, review.productName ?? "", review.rating, review.title ?? "", review.body ?? "",
    ]),
  ] });
  if (orders !== null) {
    sheets.push(
      { name: "Orders", rows: [
        ["Order number", "Created (UTC)", "Customer", "Status", "Currency", "Grand total"],
        ...orders.map((order) => [order.orderNumber, order.createdAt, order.customerName, order.status, order.currency, excelAmount(order.grandTotal)]),
      ] },
      { name: "Order items", rows: [
        ["Order number", "Product", "Variant", "SKU", "Quantity", "Unit price", "Line total", "Cancelled at (UTC)"],
        ...orders.flatMap((order) => order.items.map((item) => [
          order.orderNumber, item.productNameSnapshot, item.variantNameSnapshot ?? "", item.skuSnapshot,
          item.quantity, excelAmount(item.unitPrice), excelAmount(item.lineTotal), item.cancelledAt ?? "",
        ])),
      ] },
    );
  }
  if (customers !== null) sheets.push({ name: "Customers", rows: [
    ["Created (UTC)", "First name", "Last name", "Email", "Phone"],
    ...customers.map((customer) => [
      customer.createdAt, customer.firstName ?? "", customer.lastName ?? "", customer.email ?? "", customer.phone ?? "",
    ]),
  ] });
  return sheets;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function excel(sheets: ReportSheet[]): Promise<Blob> {
  for (const sheet of sheets) {
    if (sheet.rows.length > 1_048_576) throw new Error(`${sheet.name} exceeds Excel's row limit.`);
    if (sheet.rows.some((row) => row.some((value) => typeof value === "string" && value.length > 32_767))) {
      throw new Error(`${sheet.name} contains a value exceeding Excel's cell length limit.`);
    }
  }
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  return writeExcelFile(sheets.map((sheet) => ({
    sheet: sheet.name,
    data: sheet.rows.map((row) => row.map((value) =>
      typeof value === "number" ? { type: Number, value } : { type: String, value })),
  }))).toBlob();
}

async function pdf(sheets: ReportSheet[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape", compress: true });
  const canvas = document.createElement("canvas");
  canvas.width = 1754;
  canvas.height = 1240;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser cannot render the PDF report.");
  const ctx = context;
  const margin = 54;
  const bottom = canvas.height - 60;
  const lineHeight = 28;
  const padding = 10;
  const contentWidth = canvas.width - margin * 2;
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  const weights: Record<string, number[]> = {
    Summary: [2.4, 1.3, 1.3],
    "Report notes": [1.4, 4.6],
    "Daily trends": [1.3, 1.5, 1, 1.6, 1.3],
    "Best sellers": [3.2, 1.2, 1.7],
    "Top reviews": [1.3, 1.5, 0.7, 1.8, 4],
    Orders: [1.4, 2, 2, 1.3, 0.8, 1.3],
    "Order items": [1.5, 2, 1.5, 1.2, 0.9, 1, 1, 2.1],
    Customers: [2, 1.3, 1.3, 2.7, 1.4],
  };
  const amountColumns: Record<string, number[]> = {
    "Daily trends": [1],
    "Best sellers": [2],
    Orders: [5],
    "Order items": [5, 6],
  };
  let y = 0;
  let page = 0;
  function startPage() {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#172334";
    ctx.textBaseline = "top";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("Dashboard report", margin, margin);
    ctx.font = "21px sans-serif";
    ctx.fillText(String(sheets[0].rows[0][1]), margin, margin + 43);
    y = margin + 88;
  }
  function finishPage() {
    ctx.font = "18px sans-serif";
    ctx.fillStyle = "#667085";
    ctx.fillText(`Page ${page + 1}`, margin, canvas.height - 36);
    if (page > 0) doc.addPage();
    doc.addImage(canvas.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight());
    page++;
  }
  function wrap(text: string, width: number): string[] {
    const lines: string[] = [];
    let part = "";
    const normalized = text.replace(/\r\n?/g, "\n");
    const characters = segmenter
      ? Array.from(segmenter.segment(normalized), (segment) => segment.segment)
      : Array.from(normalized);
    for (const character of characters) {
      if (character === "\n") {
        lines.push(part);
        part = "";
      } else if (ctx.measureText(part + character).width > width && part) {
        lines.push(part);
        part = character;
      } else {
        part += character;
      }
    }
    lines.push(part);
    return lines;
  }
  function drawCells(lines: string[][], widths: number[], offset: number, count: number, header: boolean, alternate = false) {
    const height = count * lineHeight + padding * 2;
    let x = margin;
    widths.forEach((width, column) => {
      ctx.fillStyle = header ? "#263a52" : alternate ? "#f5f7fa" : "#ffffff";
      ctx.fillRect(x, y, width, height);
      ctx.strokeStyle = "#dce2e9";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, width, height);
      ctx.fillStyle = header ? "#ffffff" : "#172334";
      lines[column].slice(offset, offset + count).forEach((text, index) => {
        ctx.fillText(text, x + padding, y + padding + index * lineHeight);
      });
      x += width;
    });
    y += height;
  }
  async function table(name: string, headings: (string | number)[], rows: (string | number)[][]) {
    const columnWeights = weights[name] ?? headings.map(() => 1);
    const total = columnWeights.reduce((sum, weight) => sum + weight, 0);
    const widths = columnWeights.map((weight) => contentWidth * weight / total);
    ctx.font = "bold 21px sans-serif";
    const headerLines = headings.map((heading, index) => wrap(String(heading), widths[index] - padding * 2));
    const headerHeight = Math.max(...headerLines.map((lines) => lines.length)) * lineHeight + padding * 2;
    const titleHeight = 48;
    function heading(continued: boolean) {
      ctx.font = "bold 25px sans-serif";
      ctx.fillStyle = "#172334";
      ctx.fillText(`${name}${continued ? " (continued)" : ""}`, margin, y);
      y += titleHeight;
      ctx.font = "bold 21px sans-serif";
      drawCells(headerLines, widths, 0, Math.max(...headerLines.map((lines) => lines.length)), true);
      ctx.font = "21px sans-serif";
    }
    function nextPage() {
      finishPage();
      startPage();
      heading(true);
    }
    if (y + titleHeight + headerHeight + lineHeight + padding * 2 > bottom) {
      finishPage();
      startPage();
    }
    heading(false);
    const dataRows = rows.length ? rows : [["No records."]];
    for (const [rowIndex, row] of dataRows.entries()) {
      const lines = headings.map((_, index) => {
        let value = String(row[index] ?? "");
        const isAmount = amountColumns[name]?.includes(index) ||
          (name === "Summary" && row[0] === "Order revenue (INR)" && index > 0);
        const amount = isAmount ? /^(-?\d+)(?:\.(\d{1,2}))?$/.exec(value) : null;
        if (amount) value = `${amount[1]}.${(amount[2] ?? "").padEnd(2, "0")}`;
        return wrap(value, widths[index] - padding * 2);
      });
      const count = Math.max(...lines.map((cell) => cell.length));
      const fullPageCapacity = Math.floor((bottom - (margin + 88 + titleHeight + headerHeight) - padding * 2) / lineHeight);
      let available = Math.floor((bottom - y - padding * 2) / lineHeight);
      if (count <= fullPageCapacity && count > available) {
        nextPage();
        available = fullPageCapacity;
      }
      let offset = 0;
      while (offset < count) {
        if (available < 1) {
          nextPage();
          available = fullPageCapacity;
        }
        const visible = Math.min(count - offset, available);
        drawCells(lines, widths, offset, visible, false, rowIndex % 2 === 1);
        offset += visible;
        available = Math.floor((bottom - y - padding * 2) / lineHeight);
      }
      if (rowIndex % 50 === 49) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    y += 28;
  }
  startPage();
  for (const sheet of sheets) {
    if (sheet.name === "Summary") {
      await table(sheet.name, sheet.rows[1], sheet.rows.slice(2, 8));
      await table("Report notes", ["Detail", "Description"], sheet.rows.slice(8));
    } else {
      await table(sheet.name, sheet.rows[0], sheet.rows.slice(1));
    }
  }
  finishPage();
  return doc.output("blob");
}

export async function exportDashboardReport(
  format: "pdf" | "excel",
  analytics: Analytics,
  range: DateRange,
) {
  const sheets = await collectReport(analytics, range);
  const blob = format === "excel" ? await excel(sheets) : await pdf(sheets);
  download(blob, `dashboard-report-${range.from}-to-${range.to}.${format === "excel" ? "xlsx" : "pdf"}`);
}
