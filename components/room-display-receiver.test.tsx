import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomDisplayReceiver } from "./room-display-receiver";

const { query, roomScreen } = vi.hoisted(() => ({
  query: vi.fn(),
  roomScreen: vi.fn(() => <p>Room display ready</p>),
}));
vi.mock("convex/react", () => ({
  useQuery: query,
  useConvexConnectionState: () => ({ isWebSocketConnected: true, connectionRetries: 0 }),
}));
vi.mock("@/components/room-display-screen", () => ({ RoomDisplayScreen: roomScreen }));
vi.mock("@/components/registered-display-check-in", () => ({ RegisteredDisplayCheckIn: () => null }));

const credentialKey = "bara-room-display-credential";

describe("display receiver diagnostic timing", () => {
  beforeEach(() => {
    localStorage.setItem(credentialKey, "a".repeat(40));
    query.mockReset();
    roomScreen.mockClear();
  });
  afterEach(() => localStorage.removeItem(credentialKey));

  it("includes navigation and pairing lookup for a previously paired display", () => {
    const { rerender } = render(<RoomDisplayReceiver version={null} />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    query.mockReturnValue({ state: "paired", roomId: "room-a" });
    rerender(<RoomDisplayReceiver version={null} />);
    expect(roomScreen).toHaveBeenLastCalledWith(expect.objectContaining({
      roomId: "room-a", startupStartedAt: Math.round(performance.timeOrigin),
    }), undefined);

    query.mockReturnValue({ state: "paired", roomId: "room-b" });
    rerender(<RoomDisplayReceiver version={null} />);
    expect(roomScreen).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: "room-b", startupStartedAt: undefined }), undefined);
  });

  it("leaves deliberate room-assignment time out of startup diagnostics", () => {
    query.mockReturnValue({ state: "registered", deviceLabel: "Display" });
    const { rerender } = render(<RoomDisplayReceiver version={null} />);
    expect(screen.getByText("Waiting for room assignment")).toBeInTheDocument();
    query.mockReturnValue({ state: "paired", roomId: "room-a", deviceLabel: "Display" });
    rerender(<RoomDisplayReceiver version={null} />);
    expect(roomScreen).toHaveBeenLastCalledWith(expect.objectContaining({ roomId: "room-a", startupStartedAt: undefined }), undefined);
  });
});
