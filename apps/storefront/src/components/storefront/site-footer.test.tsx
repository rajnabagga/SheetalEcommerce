import assert from "node:assert/strict";
import { test } from "node:test";
import { withRequiredLegalLinks } from "./site-footer";

test("required legal links are added without duplicating visible configured links", () => {
  const links = withRequiredLegalLinks([
    { label: "Privacy", href: "/privacy-policy" },
    { label: "Hidden deletion link", href: "/data-deletion", hidden: true },
    { label: "Returns", href: "/returns" },
  ]);
  assert.equal(links.filter((link) => link.href === "/privacy-policy" && !link.hidden).length, 1);
  assert.equal(links.filter((link) => link.href === "/data-deletion" && !link.hidden).length, 1);
  assert.ok(links.some((link) => link.href === "/returns"));
});
