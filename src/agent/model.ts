import { google } from "@ai-sdk/google";
import { APICallError, RetryError, wrapLanguageModel, type LanguageModel } from "ai";

type Model = Exclude<LanguageModel, string>;

export const MODEL_ID = process.env.GENIE_MODEL ?? "gemini-3.5-flash-lite";
// Tried in this order if the main model fails. Each has its own quota, so one running out does not stop the chat.
const BACKUP_IDS = ["gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.6-flash"];
const START_WITHIN_MS = 8_000;
const REST_MS = 60_000;

/** Models that just failed, and until when to skip them. One reply calls the model several times and should wait for a stuck one only once. */
const resting = new Map<string, number>();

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
        const askBackup = async () => {
          try {
            return await (backup as typeof model).doStream(params);
          } catch (error) {
            resting.delete(model.modelId); // nothing else works either, so the next try starts from the top
            throw error;
          }
        };
        if ((resting.get(model.modelId) ?? 0) > Date.now()) return askBackup();

        const tooSlow = new AbortController();
        const timer = setTimeout(() => tooSlow.abort(new Error("The model took too long to start")), startWithinMs);
        try {
          const signals = [tooSlow.signal, params.abortSignal].filter((s) => s !== undefined);
          return await model.doStream({ ...params, abortSignal: AbortSignal.any(signals) });
        } catch (error) {
          clearTimeout(timer);
          if (params.abortSignal?.aborted) throw error; // the user left; do not ask another model
          console.warn(`${model.modelId} failed, using ${(backup as { modelId: string }).modelId}:`, (error as Error).message);
          resting.set(model.modelId, Date.now() + REST_MS);
          return await askBackup();
        } finally {
          clearTimeout(timer);
        }
      },
    },
  });
}

/** What to tell the user when no model could answer. A used-up quota is named, so it is not mistaken for a broken app. */
export function explainFailure(error: unknown): string {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) && cause.statusCode === 429
    ? "Genie runs on Google Gemini, which has reached its request limit for the moment. Please try again in a minute. Your cart is saved, and you can still order from the Restaurants page."
    : "Genie could not finish that reply. Your cart is saved, so please try again.";
}

export const genieModel = (): Model => [MODEL_ID, ...BACKUP_IDS].map((id): Model => google(id)).reduceRight((backup, main) => withFallback(main, backup));
