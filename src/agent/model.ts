import { google } from "@ai-sdk/google";
import { wrapLanguageModel, type LanguageModel } from "ai";

type Model = Exclude<LanguageModel, string>;

export const MODEL_ID = process.env.GENIE_MODEL ?? "gemini-3.5-flash-lite";
// Tried in this order if the main model fails. Each has its own quota, so one running out does not stop the chat.
const BACKUP_IDS = ["gemini-3.1-flash-lite", "gemini-3.6-flash"];
const START_WITHIN_MS = 15_000;

/**
 * Uses `backup` when `main` refuses or does not start answering in time. Models do get overloaded: during
 * development one Gemini model returned 503 and another never replied. Once an answer has started we stay
 * with it, so the user never sees two half answers.
 */
export function withFallback(main: Model, backup: Model, startWithinMs = START_WITHIN_MS): Model {
  return wrapLanguageModel({
    model: main as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ params, model }) => {
        const tooSlow = new AbortController();
        const timer = setTimeout(() => tooSlow.abort(new Error("The model took too long to start")), startWithinMs);
        try {
          const signals = [tooSlow.signal, params.abortSignal].filter((s) => s !== undefined);
          return await model.doStream({ ...params, abortSignal: AbortSignal.any(signals) });
        } catch (error) {
          if (params.abortSignal?.aborted) throw error; // the user left; do not ask another model
          console.warn(`${model.modelId} failed, using ${(backup as { modelId: string }).modelId}:`, (error as Error).message);
          return (backup as typeof model).doStream(params);
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}

export const genieModel = (): Model => [MODEL_ID, ...BACKUP_IDS].map((id): Model => google(id)).reduceRight((backup, main) => withFallback(main, backup));
