import { lazy, type ComponentType } from "react";

// After a deploy, an open tab still references the previous build's chunk
// hashes; navigating then fails to fetch the route chunk. Reload once to pick
// up the new build, and remember that we tried so a real outage can't loop.
export const CHUNK_RELOAD_KEY = "pb:chunk-reload";

const CHUNK_ERROR_PATTERN =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return CHUNK_ERROR_PATTERN.test(error.message);
}

function readFlag(): boolean {
  try {
    return window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === "1";
  } catch {
    return true; // storage blocked: don't risk a reload loop
  }
}

function writeFlag(value: boolean) {
  try {
    if (value) window.sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
    else window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // ignore
  }
}

export function lazyWithRetry<P extends object>(
  factory: () => Promise<{ default: ComponentType<P> }>,
  reload: () => void = () => window.location.reload(),
) {
  return lazy(async () => {
    try {
      const mod = await factory();
      writeFlag(false);
      return mod;
    } catch (error) {
      if (isChunkLoadError(error) && !readFlag()) {
        writeFlag(true);
        reload();
        // The page is reloading; keep Suspense showing the fallback meanwhile.
        return new Promise<{ default: ComponentType<P> }>(() => {});
      }
      throw error;
    }
  });
}
