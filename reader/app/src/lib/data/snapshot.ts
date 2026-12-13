import { projectShadowCounterCss } from "../../../../web/content.mjs";
import { renderSnapshotElement } from "../../../../web/conversations.mjs";
import type { MessageClient, SourceCaptureView } from "../../messages.ts";
import { isWebKitGtkRuntime } from "./runtime.ts";

export async function loadSnapshot(
  capture: SourceCaptureView,
  client: Pick<MessageClient, "snapshotResource">,
  signal: AbortSignal,
): Promise<HTMLElement> {
  signal.throwIfAborted();
  const urls: string[] = [];
  const release = () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  };
  signal.addEventListener("abort", release, { once: true });
  try {
    const snapshot = await renderSnapshotElement(capture, client, async (
      resource: Awaited<ReturnType<MessageClient["snapshotResource"]>>,
    ) => {
      signal.throwIfAborted();
      const url = URL.createObjectURL(new Blob([Uint8Array.from(resource.bytes)], { type: resource.mediaType }));
      urls.push(url);
      return url;
    }, isWebKitGtkRuntime() ? projectShadowCounterCss : undefined);
    signal.throwIfAborted();
    return snapshot;
  } catch (error) {
    signal.removeEventListener("abort", release);
    release();
    throw error;
  }
}
