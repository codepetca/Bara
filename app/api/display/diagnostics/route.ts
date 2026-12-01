import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/api";
import { parseRoomDisplayDiagnostic } from "@/lib/display-diagnostics";
import { displayCredentialPattern } from "@/lib/display-pairing";

const maxBodyBytes = 256;
const response = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

async function readBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(maxBodyBytes);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(new TextDecoder().decode(buffer.subarray(0, length)));
      if (length + value.length > maxBodyBytes) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      buffer.set(value, length);
      length += value.length;
    }
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return response(403);
  const authorization = request.headers.get("authorization");
  const credential = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!displayCredentialPattern.test(credential)) return response(403);

  const receivedAt = Date.now();
  const diagnostic = parseRoomDisplayDiagnostic(await readBody(request), receivedAt);
  if (!diagnostic) return response(400);
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) return response(503);
  try {
    const client = new ConvexHttpClient(url, {
      logger: false,
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5000), cache: "no-store" }),
    });
    const pairing = await client.query(api.displayPairing.status, { credential });
    if (pairing.state !== "paired") return response(403);
    console.info("[attendance-diagnostics]", JSON.stringify({ ...diagnostic, receivedAt }));
    return response(204);
  } catch {
    return response(503);
  }
}
