import { route } from "@/server/api";
import { getPhoto } from "@/server/services/photos";

export const GET = route<{ id: string }>(async (actor, { params }) => {
  const p = await getPhoto(actor, params.id);
  return new Response(new Uint8Array(p.data), {
    headers: {
      "Content-Type": p.mime,
      // Each upload gets a new id, so a photo URL never changes content.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
