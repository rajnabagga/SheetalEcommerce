import { readFile } from "node:fs/promises";
import { HttpError } from "./http-error.js";

export function escapeEmailHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function brandedEmail(input: {
  title: string;
  eyebrow?: string;
  bodyHtml: string;
  signature?: boolean;
}) {
  let logo: Buffer;
  try {
    logo = await readFile(new URL("../../assets/newsletter-logo.png", import.meta.url));
  } catch {
    throw new HttpError(503, "EMAIL_TEMPLATE_UNAVAILABLE", "The email template logo could not be loaded.");
  }
  const title = escapeEmailHtml(input.title);
  const eyebrow = input.eyebrow
    ? `<p style="margin:0 0 16px;color:#987837;font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;">${escapeEmailHtml(input.eyebrow)}</p>`
    : "";
  const signature = input.signature
    ? '<p style="margin:32px 0 0;color:#17352a;font-size:15px;line-height:1.6;">With love,<br><strong>Studio By Sheetal</strong></p>'
    : "";
  return {
    html: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background-color:#f5f1e8;font-family:Arial,Helvetica,sans-serif;color:#17352a;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f5f1e8;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;background-color:#ffffff;">
        <tr><td align="center" style="background-color:#17352a;padding:32px 20px;">
          <img src="cid:sheetal-newsletter-logo" width="180" alt="Studio By Sheetal" style="display:block;width:180px;max-width:100%;height:auto;border:0;">
        </td></tr>
        <tr><td align="center" style="padding:44px 28px;">
          ${eyebrow}
          <h1 style="margin:0 0 20px;color:#17352a;font-family:Georgia,serif;font-size:32px;font-weight:normal;line-height:1.2;">${title}</h1>
          ${input.bodyHtml}
          ${signature}
        </td></tr>
        <tr><td align="center" style="background-color:#17352a;padding:20px;color:#e2d38c;font-size:12px;line-height:1.5;">Studio By Sheetal</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    inlineImages: [{ filename: "sheetal-logo.png", content: logo, contentId: "sheetal-newsletter-logo" }],
  };
}

export function emailTextHtml(text: string) {
  return `<p style="margin:0;color:#46544c;font-size:16px;line-height:1.7;">${escapeEmailHtml(text).replace(/\r\n|\r|\n/g, "<br>")}</p>`;
}

export function emailActionHtml(label: string, url: string) {
  return `<p style="margin:28px 0 0;"><a href="${escapeEmailHtml(url)}" style="display:inline-block;background-color:#17352a;color:#ffffff;padding:14px 24px;text-decoration:none;font-size:14px;font-weight:bold;">${escapeEmailHtml(label)}</a></p>`;
}
