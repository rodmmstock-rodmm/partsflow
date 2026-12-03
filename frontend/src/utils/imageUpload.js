const MAX_EDGE = 1600;
const WEBP_QUALITY = 0.82;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("อ่านรูปภาพไม่สำเร็จ")); };
    image.src = url;
  });
}

/**
 * Compress raster photos in the browser before upload.
 * Animated GIFs are passed through unchanged. HEIC/HEIF are attempted too:
 * browsers that can decode them compress to WebP; unsupported browsers fall
 * back to the original file for the existing server optimizer.
 */
export async function optimizeImageForUpload(file) {
  if (!file || !String(file.type || "").startsWith("image/")) return file;
  if (file.type === "image/gif" || !["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type)) return file;

  try {
    const image = await loadImage(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const baseName = (file.name || "image").replace(/\.[^.]+$/, "") || "image";
    return new File([blob], baseName + ".webp", { type: "image/webp", lastModified: Date.now() });
  } catch {
    // Never block uploads solely because a device/browser cannot decode a format.
    return file;
  }
}
