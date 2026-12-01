"use client";
import { Camera } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload-client";

/** Change a player's photo: admins for any player, players for themselves. */
export function PhotoUpload({ playerId, self }: { playerId: string; self: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Choose a photo"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setPending(true);
          try {
            const { url } = await uploadFile(file, "avatar", playerId);
            await api("PATCH", self ? "/api/v1/me/profile" : `/api/v1/players/${playerId}`, {
              photoUrl: url,
            });
            toast.success("Photo updated");
            router.refresh();
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Couldn't update the photo");
          } finally {
            setPending(false);
            e.target.value = "";
          }
        }}
      />
      <Button variant="outline" size="sm" loading={pending} onClick={() => ref.current?.click()}>
        {!pending && <Camera className="h-4 w-4" />} Change photo
      </Button>
    </>
  );
}
