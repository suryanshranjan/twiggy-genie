import { google } from "@ai-sdk/google";
import { wrapLanguageModel } from "ai";

let nextSlot = 0;

/**
 * The real model, with requests spread out to stay under the rate limit. All cases share one queue.
 * waited() returns the milliseconds spent queueing, so that they can be left out of the reply times.
 */
export function pacedModel(modelId: string, requestsPerMinute: number) {
  let waitedMs = 0;
  const model = wrapLanguageModel({
    model: google(modelId),
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream }) => {
        const now = Date.now();
        const slot = Math.max(now, nextSlot);
        nextSlot = slot + 60_000 / requestsPerMinute;
        waitedMs += slot - now;
        await new Promise((resolve) => setTimeout(resolve, slot - now));
        return doStream();
      },
    },
  });
  return { model, waited: () => waitedMs };
}
