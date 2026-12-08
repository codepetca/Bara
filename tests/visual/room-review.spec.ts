import { expect, test, type Page } from "@playwright/test";
import type { RoomDisplayDiagnostic } from "../../lib/display-diagnostics";

async function mockDisplayQueries(page: Page, beforeOpen?: () => Promise<void>) {
  const pending = new Map<string, (value: unknown) => void>();
  const version = (querySet: number) => ({ querySet, identity: 0, ts: "AAAAAAAAAAA=" });
  await page.routeWebSocket("**/sync", async (socket) => {
    await beforeOpen?.();
    const answers = new Map<string, unknown>();
    let transitions = Promise.resolve();
    socket.onMessage((message) => {
      const request = JSON.parse(message.toString()) as {
        type: string;
        baseVersion: number;
        newVersion: number;
        modifications: ({ queryId: number } & ({ type: "Add"; udfPath: string; args: unknown[] } | { type: "Remove" }))[];
      };
      if (request.type !== "ModifyQuerySet") return;
      transitions = transitions.then(async () => {
        const modifications = [];
        for (const query of request.modifications) {
          if (query.type === "Remove") {
            modifications.push({ type: "QueryRemoved", queryId: query.queryId });
            continue;
          }
          // A connection refresh can resubscribe to the same room during startup.
          const key = query.udfPath === "rooms:display" ? query.udfPath : JSON.stringify([query.udfPath, query.args]);
          if (!answers.has(key)) {
            const value = await new Promise((resolve) => pending.set(query.udfPath, (answer) => {
              pending.delete(query.udfPath);
              resolve(answer);
            }));
            answers.set(key, value);
          }
          modifications.push({ type: "QueryUpdated", queryId: query.queryId, value: answers.get(key), logLines: [], journal: null });
        }
        socket.send(JSON.stringify({
          type: "Transition",
          startVersion: version(request.baseVersion),
          endVersion: version(request.newVersion),
          modifications,
        }));
      });
    });
  });
  return async (path: string) => {
    await expect.poll(() => pending.has(path), { message: `Waiting for display query ${path}` }).toBe(true);
    return pending.get(path)!;
  };
}

test("a paired display opens Room 223 directly after reloading", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.addInitScript(() => {
    if (location.search === "?seed-display") {
      localStorage.setItem("bara-room-display-credential", "p".repeat(40));
      history.replaceState(null, "", location.pathname);
    }
  });
  const displayQuery = await mockDisplayQueries(page);
  let pairingRequests = 0;
  const progress = page.getByRole("progressbar", { name: "Opening room display" });
  await page.route("**/api/display/pairing", async (route) => {
    pairingRequests++;
    await route.abort();
  });

  for (const start of [() => page.goto("/display?seed-display"), () => page.reload()]) {
    const response = await start();
    const html = await response?.text();
    expect(html).toContain('role="progressbar" aria-label="Opening room display"');
    expect(html).not.toContain("Set up this display");
    await expect(progress).toBeVisible();
    await expect(page.getByText("Opening room display")).toHaveCount(0);
    await expect(progress.locator("div")).toHaveCSS("animation-name", "room-display-progress");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(progress.locator("div")).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const pairing = await displayQuery("displayPairing:status");
    pairing({ state: "paired", roomId: "room-223", deviceLabel: "Purple iPad" });
    const display = await displayQuery("rooms:display");
    await expect(progress).toBeVisible();
    await expect(page.getByText("Check in with your teacher")).toHaveCount(0);

    display({ label: "223", proof: null, nextChangeAt: null, notices: [] });
    await expect(page.getByRole("heading", { name: "223" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Scan to move a class" })).toBeVisible();
    await expect(progress).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Set up this display" })).toHaveCount(0);
  }
  expect(pairingRequests).toBe(0);
});

for (const stall of ["document", "pairing"] as const) {
  test(`the iPad measures a slow ${stall} in its existing recovery report`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("bara-room-display-credential", "p".repeat(40));
      Object.defineProperty(window, "webkit", {
        value: { messageHandlers: { baraDisplayState: { postMessage() {} } } },
      });
    });
    if (stall === "document") {
      await page.route("**/display?timing-test", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 3100));
        await route.continue();
      });
    }
    const displayQuery = await mockDisplayQueries(page);
    const diagnostics: RoomDisplayDiagnostic[] = [];
    await page.route("**/api/display/diagnostics", (route) => {
      diagnostics.push(route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    });
    let documentRequests = 0;
    page.on("request", (request) => {
      if (request.isNavigationRequest() && new URL(request.url()).pathname === "/display") documentRequests++;
    });

    await page.goto("/display?timing-test");
    const pairing = await displayQuery("displayPairing:status");
    if (stall === "pairing") {
      // A real clock preserves WebKit's Navigation Timing entries.
      await page.waitForTimeout(4200);
      await expect(page.getByRole("progressbar")).toBeVisible();
      expect(diagnostics).toHaveLength(0);
    }
    pairing({ state: "paired", roomId: "room-223" });
    (await displayQuery("rooms:display"))({ label: "223", proof: null, nextChangeAt: null, notices: [] });
    await expect(page.getByRole("img", { name: "Scan to move a class" })).toBeVisible();
    await expect.poll(() => diagnostics).toHaveLength(1);
    expect(documentRequests).toBe(1);

    const report = diagnostics[0];
    expect(report).toMatchObject({ event: "display_wait_resolved", surface: "ipad_app", reason: "initial_load" });
    if (report.event !== "display_wait_resolved" || !report.startupTiming) throw new Error("Expected startup timing");
    const timing = report.startupTiming;
    expect(timing).toMatchObject({ appReadyMs: expect.any(Number), socketReadyMs: expect.any(Number), pairingReadyMs: expect.any(Number) });
    if (stall === "document") {
      expect(timing.responseStartMs).toBeGreaterThanOrEqual(3000);
    } else {
      expect((timing.pairingReadyMs ?? 0) - (timing.socketReadyMs ?? 0)).toBeGreaterThanOrEqual(4000);
    }
  });
}

test("the iPad retries a stalled WebSocket once and reports both attempts", async ({ page, context }) => {
  await page.addInitScript(() => {
    localStorage.setItem("bara-room-display-credential", "p".repeat(40));
    Object.defineProperty(window, "webkit", {
      value: { messageHandlers: { baraDisplayState: { postMessage() {} } } },
    });

  });
  const handshakes: (() => void)[] = [];
  const displayQuery = await mockDisplayQueries(page, () => new Promise<void>((resolve) => { handshakes.push(resolve); }));
  const diagnostics: RoomDisplayDiagnostic[] = [];
  await page.route("**/api/display/diagnostics", (route) => {
    diagnostics.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  const isDisplayNavigation = (request: import("@playwright/test").Request) =>
    request.isNavigationRequest() && new URL(request.url()).pathname === "/display";
  let navigations = 0;
  page.on("request", (request) => { if (isDisplayNavigation(request)) navigations++; });

  try {
    await page.goto("/display");
    await expect.poll(() => handshakes).toHaveLength(1);
    await context.setOffline(true);
    await page.waitForTimeout(4300);
    expect(navigations).toBe(1);
    const reload = page.waitForRequest(isDisplayNavigation);
    await context.setOffline(false);
    await reload;
    await expect.poll(() => handshakes).toHaveLength(2);
    await page.waitForTimeout(4300);
    expect(navigations).toBe(2);
    expect(diagnostics).toHaveLength(0);

    handshakes[1]();
    (await displayQuery("displayPairing:status"))({ state: "paired", roomId: "room-223" });
    (await displayQuery("rooms:display"))({ label: "223", proof: null, nextChangeAt: null, notices: [] });
    await expect(page.getByRole("img", { name: "Scan to move a class" })).toBeVisible();
    await expect.poll(() => diagnostics).toHaveLength(1);
    const report = diagnostics[0];
    expect(report).toMatchObject({ event: "display_wait_resolved", surface: "ipad_app", reason: "initial_load" });
    if (report.event !== "display_wait_resolved") throw new Error("Expected a wait recovery");
    expect(report.durationMs).toBeGreaterThanOrEqual(8000);
    expect(report.beforeRetry?.appReadyMs).toEqual(expect.any(Number));
    expect(report.beforeRetry?.socketReadyMs).toBeUndefined();
    expect(report.startupTiming?.socketReadyMs).toEqual(expect.any(Number));
  } finally {
    for (const complete of handshakes) complete();
  }
});

test("a display that needs pairing still offers a new code and setup QR", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("bara-room-display-credential", "u".repeat(40));
  });
  const displayQuery = await mockDisplayQueries(page);
  await page.route("**/api/display/pairing", (route) => route.fulfill({ status: 204 }));
  await page.goto("/display");
  await expect(page.getByRole("progressbar", { name: "Opening room display" })).toBeVisible();

  const pairing = await displayQuery("displayPairing:status");
  pairing({ state: "unpaired" });
  await expect(page.getByRole("heading", { name: "Set up this display" })).toBeVisible();
  await page.getByRole("button", { name: "Get a new code" }).click();
  const setup = await displayQuery("displayPairing:status");
  setup({ state: "waiting", code: "ABCD2345", expiresAt: Date.now() + 60_000 });
  await expect(page.getByRole("img", { name: "Display setup QR" })).toBeVisible();
  await expect(page.getByText("ABCD-2345")).toBeVisible();
});

test("room display keeps one QR while idle and hides it when disconnected", async ({ page }) => {
  await page.goto("/visual-test/room-review?state=empty");
  await expect(page.getByRole("heading", { name: "Open" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Scan to check in" })).toBeVisible();
  await page.goto("/visual-test/room-review?state=disconnected");
  await expect(page.getByText("Check in with your teacher")).toBeVisible();
  await expect(page.getByRole("img", { name: "Scan to check in" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Scan to move a class" })).toHaveCount(0);
  await page.goto("/visual-test/room-review?state=idle");
  await expect(page.getByRole("heading", { name: "Closed" })).toBeVisible();
  await expect(page.getByText("Teachers can scan to move a class.")).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Scan to move a class" })).toBeVisible();
  await expect(page.getByText("Welcome to class")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Scan to check in" })).toHaveCount(0);
});

test("the room QR stays vertically centered on an iPad", async ({ page }) => {
  const viewport = { width: 1024, height: 680 };
  await page.setViewportSize(viewport);
  await page.goto("/visual-test/room-review");
  const open = page.getByRole("img", { name: "Scan to check in" });
  await expect(open).toBeVisible();
  const liveBounds = await open.boundingBox();
  expect(liveBounds!.y + liveBounds!.height / 2).toBeCloseTo(viewport.height / 2, 0);
  expect(liveBounds!.height).toBeGreaterThan(460);
  await page.goto("/visual-test/room-review?state=idle");
  const closed = page.getByRole("img", { name: "Scan to move a class" });
  await expect(closed).toBeVisible();
  expect(await closed.boundingBox()).toEqual(liveBounds);

  const label = page.getByText("iPad 220");
  await expect(label).toBeVisible();
  const labelBounds = await label.boundingBox();
  const titleBounds = await page.getByRole("heading", { name: "Room 220" }).boundingBox();
  expect(labelBounds!.x).toBe(titleBounds!.x);
  expect(viewport.height - (labelBounds!.y + labelBounds!.height)).toBeCloseTo(titleBounds!.y, 0);
});

test("the room QR uses the available width in iPad portrait", async ({ page }) => {
  const viewport = { width: 768, height: 936 };
  await page.setViewportSize(viewport);
  await page.goto("/visual-test/room-review?state=empty");
  const code = page.getByRole("img", { name: "Scan to check in" });
  await expect(code).toBeVisible();
  const bounds = await code.boundingBox();
  expect(bounds!.width).toBeGreaterThan(620);
  expect(bounds!.y + bounds!.height / 2).toBeCloseTo(viewport.height / 2, 0);
});

for (const { viewport, longLabel } of [
  { viewport: { width: 1024, height: 680 }, longLabel: "Accelerated Chemistry Lab 220" },
  { viewport: { width: 768, height: 936 }, longLabel: "Health and Physical Education Multipurpose Classroom" },
]) {
  test(`Room 223 headings fit above the closed QR at ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/visual-test/room-review?state=idle-empty");
    const room = page.getByRole("heading", { name: "223" });
    const status = page.getByRole("heading", { name: "Closed" });
    const qr = page.getByRole("img", { name: "Scan to move a class" });

    await expect(room).toBeVisible();
    await expect(status).toBeVisible();
    expect(await room.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(50);
    expect(await status.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(30);
    const [roomBounds, statusBounds, qrBounds] = await Promise.all([room.boundingBox(), status.boundingBox(), qr.boundingBox()]);
    expect(Math.max(roomBounds!.y + roomBounds!.height, statusBounds!.y + statusBounds!.height)).toBeLessThan(qrBounds!.y);
    expect(qrBounds!.height).toBeGreaterThan(460);
    expect(qrBounds!.y + qrBounds!.height / 2).toBeCloseTo(viewport.height / 2, 0);
    expect(await page.locator("main").evaluate((element) => element.scrollHeight)).toBe(viewport.height);
  });

  test(`long room names preserve the centered QR at ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/visual-test/room-review?state=idle-empty&label=${encodeURIComponent(longLabel)}`);
    await expect(page.getByRole("heading", { name: longLabel })).toBeVisible();
    const qr = page.getByRole("img", { name: "Scan to move a class" });
    await expect(qr).toBeInViewport();
    const bounds = (await qr.boundingBox())!;
    expect(bounds.y + bounds.height / 2).toBeCloseTo(viewport.height / 2, 0);
    expect(await page.locator("main").evaluate((element) => element.scrollHeight)).toBe(viewport.height);
  });
}

test("an idle room display can reload itself for a new build", async ({ page, request }) => {
  const versionResponse = await request.get("/api/display/version");
  expect(versionResponse.ok()).toBe(true);
  expect(versionResponse.headers()["cache-control"]).toContain("no-store");
  expect(await versionResponse.json()).toHaveProperty("version");

  await page.clock.install();
  let versionChecks = 0;
  await page.route("**/api/display/version", async (route) => {
    versionChecks += 1;
    await route.fulfill({ json: { version: "fixture-new" } });
  });
  await page.goto("/visual-test/room-review?state=update#display");
  const displayUrl = page.url();
  const pairingKey = "bara-room-display-credential";
  await page.evaluate((key) => localStorage.setItem(key, "fixture-credential"), pairingKey);
  await expect(page.getByText("Check-in is open")).toBeVisible();
  await page.clock.fastForward(15 * 60_000);
  expect(versionChecks).toBe(0);

  await page.getByRole("button", { name: "Close check-in" }).click();
  await expect(page.getByText("Check-in is closed")).toBeVisible();
  const reload = page.waitForEvent("framenavigated", { predicate: (frame) => frame === page.mainFrame() });
  await page.clock.fastForward(15 * 60_000);
  await reload;
  await expect(page.getByText("Check-in is open")).toBeVisible();
  expect(page.url()).toBe(displayUrl);
  expect(await page.evaluate((key) => localStorage.getItem(key), pairingKey)).toBe("fixture-credential");
  expect(versionChecks).toBe(1);
});

test("a dual-role user chooses student check-in and sees each outcome", async ({ page }) => {
  await page.goto("/visual-test/room-review?state=scan");
  await expect(page.getByRole("button", { name: "Manage room" })).toBeVisible();
  await page.getByRole("button", { name: "Check in as student" }).click();
  await expect(page.getByText("Class A: Checked in")).toBeVisible();
  await expect(page.getByText("Class B: Please ask your teacher")).toBeVisible();
});

for (const { device, viewport } of [
  { device: "phone", viewport: { width: 390, height: 844 } },
  { device: "laptop", viewport: { width: 1366, height: 768 } },
]) {
  test(`students see one QR recovery page on a ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const path of ["/visual-test/room-review?state=invalid-scan", "/visual-test/check-in?state=invalid"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "This QR code didn’t work" })).toBeInViewport();
      await expect(page.getByText(/Scan the current classroom QR code/)).toBeInViewport();
      await expect(page.locator("main").getByRole("button")).toHaveCount(0);
    }
    await page.goto("/visual-test/room-review?state=closed-scan");
    await expect(page.getByRole("heading", { name: "Check-in is closed" })).toBeInViewport();
    await expect(page.getByText("Scan the classroom QR code again when check-in opens.")).toBeInViewport();
  });
}
