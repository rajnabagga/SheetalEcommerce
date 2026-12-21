import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { exportReport, reportCsv } from "./reports-export";

test("report CSV quotes values and neutralizes spreadsheet formulas", () => {
  const csv = reportCsv(["Name", "Value"], [
    ["A,\"B\"\nC", "=1+1"],
    [" \t@SUM(A1)", "-2"],
    ["Normal", "19.99"],
  ]);
  assert.equal(csv, "\uFEFF\"Name\",\"Value\"\r\n\"A,\"\"B\"\"\nC\",\"'=1+1\"\r\n\"' \t@SUM(A1)\",\"'-2\"\r\n\"Normal\",\"19.99\"\r\n");
});

test("Excel export writes values as text, not formulas or rounded numbers", async () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalCreate = URL.createObjectURL;
  let download: Blob | null = null;
  let filename = "";
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: (blob: Blob) => { download = blob; return "blob:test"; } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    body: { appendChild() {} },
    createElement() { return { set download(value: string) { filename = value; }, href: "", click() {}, remove() {} }; },
  } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout() {}, atob, btoa } });
  try {
    await exportReport("excel", "report-test", ["Customer", "Amount"], [["=1+1", "12345678901234.56"]]);
    assert.equal(filename, "report-test.xlsx");
    assert.ok(download);
    const bytes = Buffer.from(await (download as Blob).arrayBuffer());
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
      const content = bytes.subarray(start, start + size);
      files[name] = (method === 8 ? inflateRawSync(content) : content).toString();
      offset += 45 + nameLength + extraLength + commentLength;
    }
    const xml = Object.values(files).join("\n");
    assert.match(xml, /=1\+1/);
    assert.match(xml, /12345678901234\.56/);
    assert.doesNotMatch(xml, /<f[ >]/);
  } finally {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: originalCreate });
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument); else Reflect.deleteProperty(globalThis, "document");
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else Reflect.deleteProperty(globalThis, "window");
  }
});
