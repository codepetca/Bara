export function RoomDisplayLoading({ waitingForConnection = false }: { waitingForConnection?: boolean }) {
  return (
    <main className="grid min-h-dvh place-items-center px-5 text-center">
      <p role="status" className="text-text-muted">
        {waitingForConnection ? "Waiting for a connection…" : "Opening room display…"}
      </p>
    </main>
  );
}
