import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import type { Analytics } from "../components/admin/dashboard-panels";
import { collectReport, exportDashboardReport } from "./dashboard-report";

const analytics: Analytics = {
  current: { revenue: "19.99", orders: 1, users: 1, pending: 0 },
  previous: { revenue: "0", orders: 0, users: 0, pending: 0 },
  series: [{ day: "2026-01-01", revenue: "19.99", orders: 1, users: 1, pending: 0 }],
  totalProducts: 3, lowStockProducts: 2, recentOrders: [], newUsers: [],
  topProducts: [], topReviews: null,
  permissions: { canViewOrders: true, canViewCustomers: true, canViewProducts: true },
};
const range = { from: "2026-01-01", to: "2026-01-01" };

function unzipTextFiles(bytes: Buffer) {
  const files: Record<string, string> = {};
  for (let offset = 0; offset < bytes.length - 46; offset++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) continue;
    const method = bytes.readUInt16LE(offset + 10);
    const size = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString();
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const contents = bytes.subarray(start, start + size);
    files[name] = (method === 8 ? inflateRawSync(contents) : contents).toString();
    offset += 45 + nameLength + extraLength + commentLength;
  }
  return files;
}

test("dashboard reports fetch all pages and generate real PDF and safe Excel files", async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalCreateObjectURL = URL.createObjectURL;
  const requests: string[] = [];
  const downloads: Blob[] = [];
  const names: string[] = [];
  const rendered: { text: string; x: number; y: number; page: number }[] = [];
  const cells: { x: number; y: number; width: number; height: number; page: number }[] = [];
  const longName = "कुर्ता".repeat(300);
  let page = 0;
  Object.defineProperty(globalThis, "fetch", { configurable: true, value: async (input: string) => {
    const url = new URL(input);
    requests.push(url.search);
    assert.equal(url.searchParams.get("from"), range.from);
    assert.equal(url.searchParams.get("to"), range.to);
    const isOrders = url.searchParams.get("kind") === "orders";
    const after = url.searchParams.get("after");
    const rows = isOrders ? (after ? [] : [{
      id: "00000000-0000-4000-8000-000000000001", orderNumber: "ORD-1",
      createdAt: "2026-01-01T10:00:00.000Z", customerName: "=HYPERLINK(\"bad\")",
      status: "PROCESSING", currency: "INR", grandTotal: "19.99",
      items: [{ productNameSnapshot: longName, variantNameSnapshot: null, skuSnapshot: "SKU",
        quantity: 1, unitPrice: "19.90", lineTotal: "19.99", cancelledAt: null }],
    }]) : [{ id: "customer", firstName: "A", lastName: "B", email: null, phone: null, createdAt: "2026-01-01T00:00:00.000Z" }];
    return new Response(JSON.stringify({ data: { rows, next: isOrders && !after ? "00000000-0000-4000-8000-000000000001" : null } }), { status: 200 });
  } });
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: (blob: Blob) => { downloads.push(blob); return "blob:test"; } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    body: { appendChild() {} },
    createElement(tag: string) {
      if (tag === "canvas") return {
        width: 0, height: 0,
        getContext: () => ({
          fillStyle: "", font: "", fillRect() {},
          strokeRect(x: number, y: number, width: number, height: number) { cells.push({ x, y, width, height, page }); },
          fillText(text: string, x: number, y: number) { rendered.push({ text, x, y, page }); },
          measureText(text: string) { return { width: text.length * 10 }; },
        }),
        toDataURL: () => {
          page++;
          return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==";
        },
      };
      return { set download(name: string) { names.push(name); }, href: "", click() {}, remove() {} };
    },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout() {}, atob, btoa } });
  try {
    const sheets = await collectReport(analytics, range);
    assert.deepEqual(sheets.map((sheet) => sheet.name), ["Summary", "Daily trends", "Best sellers", "Orders", "Order items", "Customers"]);
    assert.equal(requests.length, 3);
    assert.equal(sheets.find((sheet) => sheet.name === "Order items")?.rows[1][1], longName);
    const limited = await collectReport({ ...analytics, permissions: { ...analytics.permissions, canViewOrders: false, canViewCustomers: false } }, range);
    assert.equal(requests.length, 3);
    assert.equal(limited.some((sheet) => sheet.name === "Orders" || sheet.name === "Customers"), false);
    assert.equal(limited[0].rows[2][1], 19.99);
    const largeAmount = await collectReport({
      ...analytics, current: { ...analytics.current, revenue: "12345678901234.56" },
      permissions: { ...analytics.permissions, canViewOrders: false, canViewCustomers: false },
    }, range);
    assert.equal(largeAmount[0].rows[2][1], "12345678901234.56");
    await exportDashboardReport("excel", analytics, range);
    assert.deepEqual(names, ["dashboard-report-2026-01-01-to-2026-01-01.xlsx"]);
    const workbook = Buffer.from(await downloads[0].arrayBuffer());
    assert.equal(workbook.subarray(0, 2).toString(), "PK");
    const files = unzipTextFiles(workbook);
    const xml = Object.values(files).join("\n");
    assert.match(xml, /19\.99/);
    assert.match(xml, /कुर्ता/);
    assert.match(xml, /=HYPERLINK/);
    assert.doesNotMatch(xml, /<f[ >]/);
    await exportDashboardReport("pdf", analytics, range);
    assert.equal(names[1], "dashboard-report-2026-01-01-to-2026-01-01.pdf");
    const pdf = Buffer.from(await downloads[1].arrayBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    const mediaBox = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(pdf.toString("latin1"));
    assert.ok(mediaBox && Number(mediaBox[1]) > Number(mediaBox[2]));
    const productLines = rendered.filter(({ text }) => text && Array.from(text).every((character) => longName.includes(character)));
    assert.equal(productLines.map(({ text }) => text).join(""), longName);
    assert.ok(new Set(productLines.map((line) => line.page)).size > 1);
    assert.ok(rendered.filter(({ text }) => text === "Product").length > 2);
    assert.ok(rendered.some(({ text }) => text === "19.90"));
    for (const line of productLines) {
      assert.ok(cells.some((cell) => cell.page === line.page && line.x >= cell.x && line.y >= cell.y &&
        line.x + line.text.length * 10 <= cell.x + cell.width && line.y + 28 <= cell.y + cell.height));
    }
  } finally {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
