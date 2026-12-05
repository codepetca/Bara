export function nativeDisplayBridge() {
  if (typeof window === "undefined") return undefined;
  const nativeWindow = window as Window & {
    webkit?: { messageHandlers?: { baraDisplayState?: { postMessage: (message: string) => void } } };
  };
  return nativeWindow.webkit?.messageHandlers?.baraDisplayState;
}
