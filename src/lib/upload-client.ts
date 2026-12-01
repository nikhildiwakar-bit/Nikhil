import { ApiError, api } from "@/lib/api-client";

type Signed = {
  allowed_formats: string;
  folder: string;
  timestamp: number;
  signature: string;
  apiKey: string;
  uploadUrl: string;
  maxBytes: number;
};

/** Uploads one file straight to Cloudinary with a server-issued signature. */
export async function uploadFile(file: File, purpose: "media" | "avatar", playerId?: string) {
  const s = await api<Signed>("POST", "/api/v1/uploads/sign", { purpose, playerId });
  if (file.size > s.maxBytes) {
    throw new ApiError(
      `File is too large (max ${Math.round(s.maxBytes / 1024 / 1024)} MB)`,
      413,
      "TOO_LARGE",
    );
  }
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", s.apiKey);
  form.append("timestamp", String(s.timestamp));
  form.append("signature", s.signature);
  form.append("folder", s.folder);
  form.append("allowed_formats", s.allowed_formats);
  let res: Response;
  try {
    res = await fetch(s.uploadUrl, { method: "POST", body: form });
  } catch {
    throw new ApiError("Upload failed. Check your connection.", 0, "NETWORK_ERROR");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.secure_url) {
    throw new ApiError(json?.error?.message ?? "Upload was rejected", res.status, "UPLOAD_FAILED");
  }
  return { url: json.secure_url as string, resourceType: json.resource_type as "image" | "video" };
}
