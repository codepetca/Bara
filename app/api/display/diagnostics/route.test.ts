// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const query = vi.hoisted(() => vi.fn());
vi.mock("convex/browser", () => ({ ConvexHttpClient: class { query = query; } }));

const origin = "https://bara.example";
const credential = "secret".repeat(6) + "abcd";
const report = () => ({ event: "display_open", surface: "ipad_app", observedAt: Date.now() });
function request(data: unknown, requestOrigin = origin, authorization = `Bearer ${credential}`) {
  return new Request(`${origin}/api/display/diagnostics`, {
    method: "POST", headers: { origin: requestOrigin, authorization }, body: JSON.stringify(data),
  });
}

describe("room display diagnostics", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://test.convex.cloud");
    query.mockReset().mockResolvedValue({ state: "paired", roomId: "private-room" });
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it("writes an allowlisted report after verifying an active pairing", async () => {
    const data = report();
    expect((await POST(request({ ...data, untrusted: "private-data" }))).status).toBe(204);
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.anything(), { credential });
    expect(console.info).toHaveBeenCalledExactlyOnceWith("[attendance-diagnostics]", expect.any(String));
    expect(JSON.parse(vi.mocked(console.info).mock.calls[0][1])).toEqual({ ...data, receivedAt: expect.any(Number) });
  });

  it("rejects unauthorized, old and oversized reports", async () => {
    expect((await POST(request(report(), "https://other.example"))).status).toBe(403);
    expect((await POST(request(report(), origin, ""))).status).toBe(403);
    expect((await POST(request({ ...report(), observedAt: Date.now() - 2_000_000 }))).status).toBe(400);
    expect((await POST(request({ ...report(), untrusted: "a".repeat(257) }))).status).toBe(400);
    expect(query).not.toHaveBeenCalled();

    query.mockResolvedValue({ state: "unpaired" });
    expect((await POST(request(report()))).status).toBe(403);
    expect(console.info).not.toHaveBeenCalled();
  });
});
