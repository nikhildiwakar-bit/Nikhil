"use client";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload-client";

/** Upload photos/videos to the gallery (Cloudinary), then register them via the media API. */
export function MediaUpload({ isManager }: { isManager: boolean }) {
  const [caption, setCaption] = useState("");
  const [pending, setPending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const toast = useToast();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length) return toast.error("Choose a photo or video first");
    setPending(true);
    let done = 0;
    try {
      for (const file of files.slice(0, 10)) {
        const up = await uploadFile(file, "media");
        await api("POST", "/api/v1/media", {
          type: up.resourceType === "video" ? "VIDEO" : "PHOTO",
          url: up.url,
          caption: caption || undefined,
        });
        done++;
      }
      toast.success(
        isManager
          ? `Uploaded ${done} item${done === 1 ? "" : "s"}`
          : `Uploaded ${done}; an admin will approve ${done === 1 ? "it" : "them"}`,
      );
      setCaption("");
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (err) {
      toast.error(
        `${done ? `Uploaded ${done}, then: ` : ""}${err instanceof ApiError ? err.message : "Upload failed"}`,
      );
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="media-files">Photos or videos (up to 10)</Label>
        <input
          id="media-files"
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,video/mp4,video/quicktime,video/webm"
          className="text-sm file:mr-3 file:rounded-md file:border file:bg-surface file:px-3 file:py-2 file:text-sm"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="media-caption">Caption</Label>
        <Input
          id="media-caption"
          value={caption}
          maxLength={500}
          onChange={(e) => setCaption(e.target.value)}
        />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" loading={pending}>
          {!pending && <Upload className="h-4 w-4" />} Upload
        </Button>
      </div>
    </form>
  );
}
