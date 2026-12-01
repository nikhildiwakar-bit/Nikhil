"use client";
import { Camera, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { shrinkImage } from "@/lib/image";

/** Add, change or remove a player's photo (admins for anyone; players for themselves). */
export function PhotoUpload({ playerId, hasPhoto }: { playerId: string; hasPhoto: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"up" | "rm" | null>(null);
  const router = useRouter();
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Choose a photo"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setPending("up");
          try {
            await api("PUT", `/api/v1/players/${playerId}/photo`, {
              dataUrl: await shrinkImage(file),
            });
            toast.success("Photo saved");
            router.refresh();
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't save the photo");
          } finally {
            setPending(null);
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        loading={pending === "up"}
        onClick={() => ref.current?.click()}
      >
        {pending !== "up" && <Camera className="h-4 w-4" />}{" "}
        {hasPhoto ? "Change photo" : "Add photo"}
      </Button>
      {hasPhoto && (
        <Button
          variant="ghost"
          size="sm"
          loading={pending === "rm"}
          onClick={async () => {
            if (!window.confirm("Remove this photo?")) return;
            setPending("rm");
            try {
              await api("DELETE", `/api/v1/players/${playerId}/photo`);
              toast.success("Photo removed");
              router.refresh();
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : "Couldn't remove the photo");
            } finally {
              setPending(null);
            }
          }}
        >
          {pending !== "rm" && <Trash2 className="h-4 w-4" />} Remove
        </Button>
      )}
    </div>
  );
}
