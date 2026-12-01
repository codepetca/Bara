import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const query = vi.fn();
const update = vi.fn();
let connected = true;
let connectionCount = 1;
let connectionRetries = 0;
vi.mock("convex/react", () => ({ useConvex: () => ({}), useQuery: (...args: unknown[]) => query(...args), useConvexConnectionState: () => ({ isWebSocketConnected: connected, connectionCount, connectionRetries }) }));
vi.mock("@/components/use-room-display-update", () => ({ useRoomDisplayUpdate: (options: unknown) => update(options) }));
vi.mock("react-qr-code", () => ({
  default: ({ value, "aria-label": label }: { value: string; "aria-label": string }) => (
    <svg aria-label={label} data-scan-url={value} />
  ),
}));
vi.mock("@/convex/api", () => ({ api: { rooms: { display: "display" } } }));
import { RoomDisplayScreen } from "./room-display-screen";

describe("room display", () => {
  beforeEach(() => { connected = true; connectionCount = 1; connectionRetries = 0; window.location.hash = "paired"; query.mockReturnValue({ label: "Room 220", proof: "proof", nextChangeAt: Date.now() + 60_000, notices: [] }); });
  it("shows the room QR while connected", () => {
    render(<RoomDisplayScreen roomId="room" />);
    expect(screen.getByRole("heading", { name: "Open" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scan to check in")).toHaveAttribute(
      "data-scan-url", `${window.location.origin}/rooms/room/scan?proof=proof`,
    );
  });
  it("replaces one closed Pika QR with a fresh live QR without changing the room", () => {
    const display = { label: "Room 220", nextChangeAt: null, notices: ["Welcome"], pikaOrigin: "https://pika.example" };
    query.mockReturnValue({ ...display, proof: null });
    const { rerender } = render(<RoomDisplayScreen roomId="room" />);
    expect(screen.getByRole("heading", { name: "Closed" })).toBeInTheDocument();
    expect(screen.queryByText("Teachers can scan to move a class.")).not.toBeInTheDocument();
    expect(screen.getByText("Welcome")).toBeInTheDocument();
    expect(screen.getByLabelText("Scan to move a class")).toHaveAttribute(
      "data-scan-url", "https://pika.example/attendance/room/room/scan",
    );
    expect(screen.queryByLabelText("Scan to check in")).not.toBeInTheDocument();

    query.mockReturnValue({ ...display, proof: "new-proof" });
    rerender(<RoomDisplayScreen roomId="room" />);
    expect(screen.getByRole("heading", { name: "Open" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scan to check in")).toHaveAttribute(
      "data-scan-url", "https://pika.example/attendance/room/room/scan?proof=new-proof",
    );
    expect(screen.queryByLabelText("Scan to move a class")).not.toBeInTheDocument();
  });
  it("shows only a room link after the visible proof reaches its cutoff", () => {
    vi.useFakeTimers();
    try {
      const live = { label: "Room 220", proof: "stale", nextChangeAt: Date.now() + 1000, notices: ["Welcome"] };
      query.mockImplementation((_function, args) => args.refresh === 1_000_000 ? live : undefined);
      const { rerender } = render(<RoomDisplayScreen roomId="room" />);
      expect(screen.getByLabelText("Scan to check in")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByRole("heading", { name: "Closed" })).toBeInTheDocument();
      expect(screen.getByLabelText("Scan to move a class")).toHaveAttribute(
        "data-scan-url", `${window.location.origin}/rooms/room/scan`,
      );
      expect(screen.queryByLabelText("Scan to check in")).not.toBeInTheDocument();
      expect(screen.getByText("Welcome")).toBeInTheDocument();

      query.mockReturnValue(null);
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(screen.queryByLabelText("Scan to move a class")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
  it("hides the code when pairing is unavailable", () => {
    query.mockReturnValue(null);
    render(<RoomDisplayScreen roomId="room" />);
    expect(screen.getByText("Check in with your teacher")).toBeInTheDocument();
    expect(screen.queryByLabelText("Scan to move a class")).not.toBeInTheDocument();
  });
  it("keeps the neutral startup screen while the saved room data loads", () => {
    query.mockReturnValue(undefined);
    const { rerender } = render(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
    expect(screen.getByRole("progressbar", { name: "Opening room display" })).not.toHaveAttribute("aria-valuenow");
    expect(screen.queryByText("Opening room display")).not.toBeInTheDocument();
    expect(screen.queryByText("Check in with your teacher")).not.toBeInTheDocument();

    query.mockReturnValue({ label: "223", proof: null, nextChangeAt: null, notices: [] });
    rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
    expect(screen.getByRole("heading", { name: "223" })).toBeInTheDocument();
    expect(screen.getByLabelText("Scan to move a class")).toBeInTheDocument();
  });
  it("keeps the startup bar visible through a brief network delay", () => {
    vi.useFakeTimers();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    query.mockReturnValue(undefined);
    try {
      const { rerender } = render(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      const progress = screen.getByRole("progressbar", { name: "Opening room display" });
      expect(screen.getByRole("status")).toBeEmptyDOMElement();
      expect(screen.queryByText("Check in with your teacher")).not.toBeInTheDocument();

      act(() => vi.advanceTimersByTime(4_999));
      online.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event("online")); });
      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.getByRole("progressbar", { name: "Opening room display" })).toBe(progress);
      expect(screen.getByRole("status")).toBeEmptyDOMElement();

      query.mockReturnValue({ label: "223", proof: null, nextChangeAt: null, notices: [] });
      rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      expect(screen.getByRole("heading", { name: "223" })).toBeInTheDocument();
      expect(screen.getByLabelText("Scan to move a class")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      vi.useRealTimers();
    }
  });
  it("waits for a fresh QR after the paired display reconnects", () => {
    vi.useFakeTimers();
    try {
      const display = { label: "223", proof: "old-proof", nextChangeAt: Date.now() + 60_000, notices: [] };
      query.mockImplementation((_function, args) => args.refresh === 1_000_000 ? display : undefined);
      const { rerender } = render(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      expect(screen.getByLabelText("Scan to check in")).toHaveAttribute("data-scan-url", `${window.location.origin}/rooms/room/scan?proof=old-proof`);

      connected = false;
      connectionRetries = 1;
      rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      act(() => vi.advanceTimersByTime(4_999));
      expect(screen.getByRole("progressbar", { name: "Opening room display" })).toBeInTheDocument();
      const status = screen.getByRole("status");
      expect(status).toBeEmptyDOMElement();
      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole("status")).toBe(status);
      expect(status).toHaveTextContent("Waiting for a connection");
      expect(screen.queryByText("Check in with your teacher")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Scan to check in")).not.toBeInTheDocument();

      connected = true;
      connectionCount = 2;
      connectionRetries = 0;
      rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      expect(screen.getByRole("progressbar", { name: "Opening room display" })).toBeInTheDocument();
      expect(screen.queryByLabelText("Scan to check in")).not.toBeInTheDocument();

      connected = false;
      connectionRetries = 1;
      rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      expect(screen.getByRole("progressbar", { name: "Opening room display" })).toBeInTheDocument();
      expect(status).toBeEmptyDOMElement();

      connected = true;
      connectionCount = 3;
      connectionRetries = 0;
      query.mockReturnValue({ ...display, proof: "fresh-proof" });
      rerender(<RoomDisplayScreen roomId="room" displayCredential="saved" />);
      expect(screen.getByLabelText("Scan to check in")).toHaveAttribute("data-scan-url", `${window.location.origin}/rooms/room/scan?proof=fresh-proof`);
    } finally {
      vi.useRealTimers();
    }
  });
  it("hides the code when disconnected", () => {
    connected = false;
    render(<RoomDisplayScreen roomId="room" />);
    expect(screen.getByText("Check in with your teacher")).toBeInTheDocument();
    expect(screen.queryByLabelText("Scan to check in")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Scan to move a class")).not.toBeInTheDocument();
  });

  it("reports a sustained native display wait after the fresh QR arrives", () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const credential = "a".repeat(40);
    Object.defineProperty(window, "webkit", { configurable: true, value: { messageHandlers: { baraDisplayState: { postMessage: vi.fn() } } } });
    try {
      const room = { label: "223", proof: null, nextChangeAt: null, notices: [] };
      query.mockReturnValue(room);
      const { rerender } = render(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      connected = false;
      rerender(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      act(() => vi.advanceTimersByTime(4000));
      connected = true;
      connectionCount = 2;
      query.mockReturnValue(undefined);
      rerender(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      expect(fetchSpy).not.toHaveBeenCalled();

      query.mockReturnValue({ ...room, proof: "private-qr-proof" });
      rerender(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      expect(screen.getByRole("heading", { name: "Open" })).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith("/api/display/diagnostics", expect.objectContaining({
        method: "POST", headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
        redirect: "error", credentials: "omit", referrerPolicy: "no-referrer",
      }));
      expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
        event: "display_wait_resolved", observedAt: Date.now(), surface: "ipad_app", reason: "live_disconnect", durationMs: 4000, checkInOpen: true,
      });
    } finally {
      Reflect.deleteProperty(window, "webkit");
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("reports an opening once and skips ordinary closed and open refreshes", () => {
    const fetchSpy = vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const credential = "a".repeat(40);
    try {
      const room = { label: "223", proof: null, nextChangeAt: null, notices: [] };
      query.mockReturnValue(room);
      const { rerender } = render(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      expect(fetchSpy).not.toHaveBeenCalled();

      query.mockReturnValue({ ...room, proof: "first-proof" });
      rerender(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      query.mockReturnValue({ ...room, proof: "second-proof" });
      rerender(<RoomDisplayScreen roomId="room" displayCredential={credential} />);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
        event: "display_open", surface: "browser", observedAt: expect.any(Number),
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("allows updates only when the connected room reports no open window", () => {
    const room = { label: "Room 220", proof: null, nextChangeAt: Date.now() + 60_000, notices: [] };
    query.mockReturnValue(room);
    const { rerender } = render(<RoomDisplayScreen roomId="room" version="build-a" />);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ idle: false }));

    query.mockReturnValue({ ...room, nextChangeAt: null });
    rerender(<RoomDisplayScreen roomId="room" version="build-a" />);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ idle: true, version: "build-a" }));

    query.mockReturnValue(undefined);
    rerender(<RoomDisplayScreen roomId="room" version="build-a" />);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ idle: false }));

    query.mockReturnValue({ ...room, nextChangeAt: null });
    connected = false;
    rerender(<RoomDisplayScreen roomId="room" version="build-a" />);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ idle: false }));
  });

  it("reports authoritative display state to the optional native bridge and resets on unmount", () => {
    const postMessage = vi.fn();
    const fetchSpy = vi.spyOn(window, "fetch");
    Object.defineProperty(window, "webkit", { configurable: true, value: { messageHandlers: { baraDisplayState: { postMessage } } } });
    try {
      const room = { label: "Room 220", proof: null, nextChangeAt: null, notices: [] };
      query.mockReturnValue(room);
      const { rerender, unmount } = render(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("closed");
      expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ idle: true }));

      query.mockReturnValue({ ...room, proof: "open" });
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("readable");

      query.mockReturnValue(room);
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("closed");
      query.mockReturnValue(undefined);
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("readable");

      query.mockReturnValue(null);
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("readable");

      query.mockReturnValue(room);
      rerender(<RoomDisplayScreen roomId="room" />);
      connected = false;
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("readable");
      connected = true;
      rerender(<RoomDisplayScreen roomId="room" />);
      expect(postMessage).toHaveBeenLastCalledWith("closed");
      unmount();
      expect(postMessage).toHaveBeenLastCalledWith("readable");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(window, "webkit");
      fetchSpy.mockRestore();
    }
  });
});
