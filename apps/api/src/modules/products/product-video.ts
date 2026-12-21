import { z } from "zod";

export const MAX_VIDEO_BYTES = 6 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_VIDEO_BYTES / 3) * 4;

export const videoUploadSchema = z.object({
  color: z.string().trim().min(1).max(255),
  filename: z.string().trim().min(1).max(255),
  mimeType: z.enum(["video/mp4", "video/webm"]),
  content: z.string().max(MAX_BASE64_LENGTH),
}).superRefine((video, context) => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(video.content)) {
    context.addIssue({ code: "custom", path: ["content"], message: "Invalid video encoding." });
    return;
  }
  const bytes = Buffer.from(video.content, "base64");
  const validHeader = video.mimeType === "video/mp4"
    ? bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp"
    : bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (!bytes.length || bytes.length > MAX_VIDEO_BYTES || !validHeader || bytes.toString("base64") !== video.content) {
    context.addIssue({ code: "custom", path: ["content"], message: "Choose a valid MP4 or WebM video up to 6 MB." });
  }
}).transform(({ content, ...metadata }) => ({
  ...metadata,
  content: Buffer.from(content, "base64"),
}));

export function videoRange(header: string | undefined, size: number) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return false;
  const suffix = !match[1] ? Number(match[2]) : null;
  const start = suffix !== null ? Math.max(0, size - suffix) : Number(match[1]);
  const end = suffix !== null || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]));
  if (
    !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
    (suffix !== null && (!Number.isSafeInteger(suffix) || suffix <= 0)) ||
    start >= size || start > end
  ) return false;
  return { start, end };
}
