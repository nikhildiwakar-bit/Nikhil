import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE } from "./config";
import { Client, db, loginAs, users } from "./helpers";

const PNG_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
let admin: Client;
let player: Client;
let ownId: string;
beforeAll(async () => {
  admin = await loginAs(users.teamAdmin);
  player = await loginAs(users.player);
  ownId = (await player.get("/api/auth/me")).data.playerId;
});
afterAll(() => db.$disconnect());

describe("player photos (stored in the database)", () => {
  it("admin adds, replaces and removes a player's photo", async () => {
    const target = await db.player.findFirstOrThrow({ where: { id: { not: ownId } } });
    const r = await admin.put(`/api/v1/players/${target.id}/photo`, {
      dataUrl: `data:image/png;base64,${PNG_1x1}`,
    });
    expect(r.status).toBe(200);
    expect(r.data.photoUrl).toMatch(/^\/api\/v1\/photos\/[a-z0-9]+$/);
    const img = await fetch(`${BASE}${r.data.photoUrl}`, { headers: { Cookie: admin.cookie! } });
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await img.arrayBuffer()).equals(Buffer.from(PNG_1x1, "base64"))).toBe(true);

    const first = r.data.photoUrl.split("/").pop();
    const again = await admin.put(`/api/v1/players/${target.id}/photo`, {
      dataUrl: `data:image/png;base64,${PNG_1x1}`,
    });
    expect(await db.photo.count({ where: { id: first } })).toBe(0); // old one cleaned up
    expect((await admin.del(`/api/v1/players/${target.id}/photo`)).status).toBe(204);
    expect((await db.player.findUniqueOrThrow({ where: { id: target.id } })).photoUrl).toBeNull();
    expect(await db.photo.count({ where: { id: again.data.photoUrl.split("/").pop() } })).toBe(0);
  });

  it("rejects files that aren't really images", async () => {
    const fake = Buffer.from("<script>alert(1)</script>").toString("base64");
    const r = await admin.put(`/api/v1/players/${ownId}/photo`, {
      dataUrl: `data:image/png;base64,${fake}`,
    });
    expect(r.status).toBe(422);
    expect(
      (
        await admin.put(`/api/v1/players/${ownId}/photo`, {
          dataUrl: "data:image/svg+xml;base64,PHN2Zz4=",
        })
      ).status,
    ).toBe(422);
    expect(
      (await admin.put(`/api/v1/players/${ownId}/photo`, { dataUrl: "https://example.com/x.png" }))
        .status,
    ).toBe(422);
  });

  it("players may change only their own photo", async () => {
    expect(
      (
        await player.put(`/api/v1/players/${ownId}/photo`, {
          dataUrl: `data:image/png;base64,${PNG_1x1}`,
        })
      ).status,
    ).toBe(200);
    const other = await db.player.findFirstOrThrow({ where: { id: { not: ownId } } });
    expect(
      (
        await player.put(`/api/v1/players/${other.id}/photo`, {
          dataUrl: `data:image/png;base64,${PNG_1x1}`,
        })
      ).status,
    ).toBe(403);
    expect((await new Client().get(`/api/v1/photos/whatever`)).status).toBe(401);
  });
});
