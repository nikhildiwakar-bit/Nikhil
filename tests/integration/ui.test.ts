import { chromium, devices, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE, PASSWORD } from "./config";
import { db, uniq, users } from "./helpers";

const SHOTS = process.env.UI_SCREENSHOTS_DIR;

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser?.close();
  await db.$disconnect();
});

async function newPage(
  opts: Parameters<Browser["newContext"]>[0] = {},
): Promise<[BrowserContext, Page, string[]]> {
  const ctx = await browser.newContext({
    baseURL: BASE,
    extraHTTPHeaders: {
      "X-Forwarded-For": `172.16.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    },
    ...opts,
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return [ctx, page, errors];
}

async function login(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const shot = (page: Page, name: string) =>
  SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : Promise.resolve();

describe("browser: authentication UI", () => {
  it("sends anonymous visitors to login and back to where they were going", async () => {
    const [ctx, page] = await newPage();
    await page.goto("/matches");
    await expect.poll(() => page.url()).toContain("/login?next=%2Fmatches");
    await shot(page, "login");
    await page.getByLabel("E-mail").fill(users.teamAdmin);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/matches");
    await expect(page.getByRole("heading", { name: "Matches" })).toBeTruthy();
    await ctx.close();
  });

  it("shows a clear error for wrong credentials", async () => {
    const [ctx, page] = await newPage();
    await login(page, users.superAdmin, "definitely-wrong-1");
    await page.getByText("Incorrect e-mail or password").waitFor();
    expect(page.url()).toContain("/login");
    await ctx.close();
  });

  it("admin lands on a dashboard showing real database figures", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      deviceScaleFactor: 2,
    });
    await login(page, users.superAdmin);
    await page.waitForURL("**/dashboard");
    const total = await db.player.count({ where: { team: { name: "JUMBISH" } } });
    const card = page.locator("main").getByText("Players", { exact: true }).locator("xpath=../..");
    await expect.poll(() => card.innerText()).toContain(String(total));
    await page.getByText("Upcoming training").waitFor();
    await shot(page, "dashboard-admin-dark");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("player lands on their profile, sees no admin navigation, and is blocked from admin pages", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    });
    await login(page, users.player);
    await page.waitForURL("**/me");
    await page.getByRole("heading", { name: "My profile" }).waitFor();
    await page.getByText("Demo Player 1", { exact: true }).first().waitFor();
    const nav = page.getByRole("navigation", { name: "Main" });
    expect(await nav.getByRole("link", { name: "Users" }).count()).toBe(0);
    expect(await nav.getByRole("link", { name: "Players" }).count()).toBe(0);
    await shot(page, "me-player-light");
    await page.goto("/users");
    await page.getByText("You don't have access to this page").waitFor({ timeout: 10_000 });
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("logout ends the session", async () => {
    const [ctx, page] = await newPage({ viewport: { width: 1280, height: 800 } });
    await login(page, users.coach);
    await page.waitForURL("**/training");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL("**/login");
    await page.goto("/dashboard");
    await expect.poll(() => page.url()).toContain("/login");
    await ctx.close();
  });
});

describe("browser: forms talk to the real API", () => {
  it("posting an announcement shows success feedback and the new item", async () => {
    const [ctx, page] = await newPage({ viewport: { width: 1280, height: 900 } });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/announcements");
    const title = `UI announcement ${uniq()}`;
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Message").fill("Posted from the browser test.");
    await page.getByRole("button", { name: "Post" }).click();
    await page.getByText("Announcement posted. The team has been notified.").waitFor();
    await page.getByRole("heading", { name: title }).waitFor();
    expect(await db.announcement.count({ where: { title } })).toBe(1);
    await ctx.close();
  });

  it("shows server-side validation errors inline", async () => {
    const [ctx, page] = await newPage({ viewport: { width: 1280, height: 900 } });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/players/new");
    await page.getByLabel("Full name").fill("Bad Email");
    // Passes the browser's e-mail check but fails the server's stricter validation.
    await page.getByLabel("E-mail", { exact: true }).fill("someone@localhost");
    await page.getByRole("button", { name: "Add player" }).click();
    await page.getByText("Enter a valid e-mail").waitFor();
    await page.getByText("Please check the highlighted fields").waitFor();
    await shot(page, "player-form-validation");
    await ctx.close();
  });

  it("coach records attendance through the UI", async () => {
    const [ctx, page] = await newPage({ viewport: { width: 1280, height: 900 } });
    await login(page, users.coach);
    await page.waitForURL("**/training");
    await page.goto("/training?when=past");
    await page.locator("a[href^='/training/c']").first().click();
    await page.getByRole("button", { name: "Mark rest present" }).click();
    await page.getByRole("button", { name: "Save attendance" }).click();
    await page.getByText(/Attendance saved for \d+ players/).waitFor();
    await ctx.close();
  });
});

describe("browser: Phase 4 management", () => {
  it("imports a pasted roster with preview", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
    });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/players/import");
    const tag = uniq();
    await page
      .getByLabel("Paste your roster")
      .fill(`Paste One ${tag} (M) #41\nPaste Two ${tag} (M)#41\nBroken ${tag} #400`);
    await page.getByText("Jersey must be 0–99").waitFor();
    expect(await page.getByRole("button", { name: /Import 2 players/ }).isDisabled()).toBe(true);
    await shot(page, "import-preview");
    await page
      .getByLabel("Paste your roster")
      .fill(`Paste One ${tag} (M) #41\nPaste Two ${tag} (M)#41`);
    await page.getByRole("button", { name: "Import 2 players" }).click();
    await page.getByText("Imported 2 players").waitFor();
    await page.waitForURL("**/players");
    expect(
      await db.player.count({
        where: { fullName: { contains: tag }, gender: "MALE", jerseyNumber: 41 },
      }),
    ).toBe(2);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("player updates their own contact details", async () => {
    const [ctx, page] = await newPage({ viewport: { width: 1280, height: 900 } });
    await login(page, users.player);
    await page.waitForURL("**/me");
    await page.getByLabel("Emergency contact").fill("Mother, +91 90000 33333");
    await page.getByRole("button", { name: "Save details" }).click();
    await page.getByText("Your details were updated").waitFor();
    const p = await db.player.findFirstOrThrow({ where: { user: { email: users.player } } });
    expect(p.emergencyContact).toBe("Mother, +91 90000 33333");
    await ctx.close();
  });
});

describe("browser: Phase 5 training", () => {
  it("player RSVPs from the training list", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.player);
    await page.waitForURL("**/me");
    await page.goto("/training");
    const group = page.getByRole("radiogroup", { name: "Are you coming?" }).first();
    await group.getByRole("radio", { name: "Going" }).click();
    await page.getByText("RSVP saved").waitFor();
    await expect
      .poll(() => group.getByRole("radio", { name: "Going" }).getAttribute("aria-checked"))
      .toBe("true");
    await shot(page, "training-rsvp-player");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("coach sees the attendance report", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.coach);
    await page.waitForURL("**/training");
    expect(await page.getByRole("link", { name: "Attendance report" }).getAttribute("href")).toBe(
      "/training/report",
    );
    await page.goto("/training/report");
    await page.getByText("Team attendance").waitFor();
    await shot(page, "attendance-report");
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

describe("browser: Phases 6–7", () => {
  it("coach runs live scoring from the match page", async () => {
    const m = await db.match.create({
      data: {
        teamId: (await db.team.findFirstOrThrow({ where: { name: "JUMBISH" } })).id,
        opponentName: `UI Live ${uniq()}`,
        location: "Field 6",
        startsAt: new Date(Date.now() + 3600_000),
      },
    });
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.coach);
    await page.waitForURL("**/training");
    await page.goto(`/matches/${m.id}`);
    await page.getByRole("button", { name: "Start match" }).click();
    await page.getByText("Match started").waitFor();
    await page.getByRole("button", { name: "Point for JUMBISH" }).click();
    await page.getByRole("button", { name: "Point for JUMBISH" }).click();
    await page.getByRole("button", { name: `Point for ${m.opponentName}` }).click();
    await expect
      .poll(async () => {
        const x = await db.match.findUniqueOrThrow({ where: { id: m.id } });
        return [x.ourScore, x.theirScore, x.status];
      })
      .toEqual([2, 1, "LIVE"]);
    await shot(page, "live-scoring");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("analytics charts render", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/analytics");
    await page.getByText("Training attendance, last 12 weeks").waitFor();
    await page.getByText(/Won \d+ of the last \d+/).waitFor();
    await shot(page, "analytics-charts");
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

describe("browser: performance statistics", () => {
  it("coach tracks a point and a goal on the sideline tracker", async () => {
    const team = await db.team.findFirstOrThrow({ where: { name: "JUMBISH" } });
    const m = await db.match.create({
      data: {
        teamId: team.id,
        opponentName: `Tracker ${uniq()}`,
        location: "Field 2",
        startsAt: new Date(Date.now() + 3600_000),
      },
    });
    const [ctx, page, errors] = await newPage({ ...devices["iPhone 13"], colorScheme: "dark" });
    await login(page, users.coach);
    await page.waitForURL("**/training");
    await page.goto(`/matches/${m.id}/track`);
    await page
      .getByRole("button", { name: /Demo Player 1$/ })
      .first()
      .click();
    await page
      .getByRole("button", { name: /Demo Player 2$/ })
      .first()
      .click();
    await page.getByRole("button", { name: "We scored" }).click();
    await page.getByText("JUMBISH scored · O line of 2", { exact: true }).waitFor();
    await page.getByRole("radio", { name: /Demo$/ }).first().click();
    await page.getByRole("button", { name: "Goal" }).click();
    await page.getByText("Goal · Demo Player 1", { exact: true }).waitFor();
    await expect
      .poll(async () => (await db.match.findUniqueOrThrow({ where: { id: m.id } })).ourScore)
      .toBe(1);
    await shot(page, "stat-tracker-mobile");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("statistics page lists every player with export", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/stats");
    await page.getByRole("heading", { name: "Performance statistics" }).waitFor();
    await page.getByRole("link", { name: "Export CSV" }).waitFor();
    expect(await page.locator("tbody tr").count()).toBeGreaterThanOrEqual(14);
    await shot(page, "performance-stats");
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

describe("browser: logo and player photos", () => {
  it("shows the JUMBISH logo and lets an admin add a player photo", async () => {
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    const logo = page.locator('aside img[alt="JUMBISH"]');
    await logo.waitFor();
    expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    const p = await db.player.findFirstOrThrow({ where: { fullName: "Demo Player 5" } });
    await page.goto(`/players/${p.id}`);
    // Let the page hydrate so the file input's handler is attached.
    await page.waitForLoadState("networkidle");
    await page.locator('input[type="file"][aria-label="Choose a photo"]').setInputFiles({
      name: "me.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await page.getByText("Photo saved").waitFor();
    await page.getByRole("button", { name: "Change photo" }).waitFor();
    expect((await db.player.findUniqueOrThrow({ where: { id: p.id } })).photoUrl).toMatch(
      /^\/api\/v1\/photos\//,
    );
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

describe("browser: ground banner and add-player photo", () => {
  it("paints our team in one end zone and the opponent in the other", async () => {
    const team = await db.team.findFirstOrThrow({ where: { name: "JUMBISH" } });
    const opp = `Rivals ${uniq()}`;
    await db.match.create({
      data: {
        teamId: team.id,
        opponentName: opp,
        location: "F1",
        startsAt: new Date(Date.now() + 1000),
      },
    });
    const [ctx, page, errors] = await newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    const field = page.getByRole("img", { name: /versus/ });
    await field.waitFor();
    const texts = await field.locator("text").evaluateAll((els) => els.map((e) => e.textContent));
    expect(texts[0]).toBe("JUMBISH");
    expect(texts[1]).toBe(opp.toUpperCase());
    expect(await page.getByText("Next up").count()).toBe(0);
    await shot(page, "ground-banner");
    expect(errors).toEqual([]);
    await ctx.close();
  });

  it("adds a player with a photo chosen on the form", async () => {
    const [ctx, page, errors] = await newPage({ viewport: { width: 1280, height: 900 } });
    await login(page, users.teamAdmin);
    await page.waitForURL("**/dashboard");
    await page.goto("/players/new");
    await page.waitForLoadState("networkidle");
    expect(await page.getByText("Photo URL").count()).toBe(0);
    const name = `Photo Player ${uniq()}`;
    await page.getByLabel("Full name").fill(name);
    await page.locator("input#f-photo").setInputFiles({
      name: "p.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await page.getByAltText("Chosen photo").waitFor();
    await page.getByRole("button", { name: "Add player" }).click();
    await page.waitForURL(/\/players\/c/);
    await expect
      .poll(async () => (await db.player.findFirstOrThrow({ where: { fullName: name } })).photoUrl)
      .toMatch(/^\/api\/v1\/photos\//);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

describe("browser: responsive layout", () => {
  it("works on a phone: no horizontal scroll, bottom nav, drawer navigation", async () => {
    const [ctx, page, errors] = await newPage({ ...devices["iPhone 13"], colorScheme: "dark" });
    await login(page, users.superAdmin);
    await page.waitForURL("**/dashboard");
    await page.getByText("Upcoming matches").first().waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("navigation", { name: "Quick" }).isVisible()).resolves.toBe(true);
    await shot(page, "mobile-dashboard-dark");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page
      .getByRole("dialog", { name: "Navigation" })
      .getByRole("link", { name: "Tournaments" })
      .click();
    await page.waitForURL("**/tournaments");
    for (const path of ["/players", "/matches", "/users", "/analytics"]) {
      await page.goto(path);
      await page.locator("h1").first().waitFor();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        path,
      ).toBeLessThanOrEqual(0);
    }
    await shot(page, "mobile-analytics-dark");
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
