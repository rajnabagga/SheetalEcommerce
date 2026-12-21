import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TopInfoBannerContent } from "./top-info-banner";

const banner = {
  enabled: true,
  message: "New season has arrived",
  linkLabel: "Explore",
  linkHref: "/products?sort=new",
};

test("the top info banner shows the configured message and link", () => {
  const html = renderToStaticMarkup(<TopInfoBannerContent banner={banner} />);
  assert.match(html, /New season has arrived/);
  assert.match(html, /href="\/products\?sort=new"/);
  assert.match(html, />Explore<\/a>/);
});

test("a disabled top info banner is not rendered", () => {
  assert.equal(
    renderToStaticMarkup(<TopInfoBannerContent banner={{ ...banner, enabled: false }} />),
    "",
  );
});
