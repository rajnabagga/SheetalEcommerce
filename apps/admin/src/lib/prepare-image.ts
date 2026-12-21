export async function prepareImage(
  file: File,
  format: "jpeg" | "png" = "jpeg",
  options?: { fitToLimit?: boolean },
): Promise<string> {
  if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
    throw new Error("Choose an image smaller than 20 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing is unavailable in this browser.");
    let quality = 0.8;
    const render = () => {
      if (format === "jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL(`image/${format}`, quality);
    };
    let image = render();
    while (image.length > 600_000 && format === "jpeg" && options?.fitToLimit) {
      if (quality > 0.5) {
        quality = Math.max(0.5, quality - 0.1);
      } else {
        canvas.width = Math.max(1, Math.floor(canvas.width * 0.75));
        canvas.height = Math.max(1, Math.floor(canvas.height * 0.75));
        quality = 0.8;
      }
      image = render();
    }
    if (image.length > 600_000) {
      throw new Error(
        "The image is too detailed to upload. Please use a smaller image.",
      );
    }
    return image;
  } finally {
    bitmap.close();
  }
}
