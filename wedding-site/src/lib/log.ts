import { recordError } from "./store";

/**
 * Technical detail stays in the server logs (and in the admin dashboard);
 * guests only ever see the friendly Spanish copy from the API responses.
 */
export async function logError(scope: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[boda:${scope}] ${message}`);
  try {
    await recordError(`${scope}: ${message}`);
  } catch {
    // Never let bookkeeping break the request.
  }
}
