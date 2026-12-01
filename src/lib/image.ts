import { ApiError } from "@/lib/api-client";

const MAX_SIDE = 512;

/** Shrink an image in the browser to ≤512 px (JPEG) before uploading. */
export async function shrinkImage(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !file.type.startsWith("image/")) {
    throw new ApiError("Choose an image file", 422, "BAD_FILE");
  }
  if (file.size > 25 * 1024 * 1024)
    throw new ApiError("Image is too large (max 25 MB)", 413, "TOO_LARGE");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () =>
        reject(
          new ApiError("This image format isn't supported. Try a JPEG or PNG.", 422, "BAD_FILE"),
        );
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}
