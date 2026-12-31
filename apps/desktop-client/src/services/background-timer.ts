/**
 * Starts a repeating timer backed by an inline Web Worker when supported,
 * avoiding aggressive background/minimized main-thread timer throttling
 * in macOS WKWebView and Windows WebView2.
 * Falls back cleanly to `setInterval` if Worker creation is unavailable.
 */
export function startBackgroundInterval(
  callback: () => void,
  intervalMs: number
): () => void {
  if (
    typeof Worker !== "undefined" &&
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function"
  ) {
    try {
      const source = `
        const id = setInterval(() => postMessage(0), ${Math.max(10, Math.floor(intervalMs))});
        onmessage = () => clearInterval(id);
      `;
      const blob = new Blob([source], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = () => callback();
      return () => {
        try {
          worker.postMessage(1);
          worker.terminate();
        } catch {
          // Ignore termination errors during teardown.
        }
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke errors.
        }
      };
    } catch {
      // Fall through to standard timer below.
    }
  }

  const handle = globalThis.setInterval(callback, intervalMs);
  return () => globalThis.clearInterval(handle);
}
