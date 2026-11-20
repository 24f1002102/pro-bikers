import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, Suspense } from "react";
import { render, screen } from "@testing-library/react";
import { CHUNK_RELOAD_KEY, isChunkLoadError, lazyWithRetry } from "@/lib/lazyWithRetry";
import { RouteErrorBoundary, RouteFallback } from "@/components/RouteFallback";

const Page = () => <p>page loaded</p>;
const chunkError = () => new TypeError("Failed to fetch dynamically imported module: /assets/Shop-abc.js");

function renderLazy(Lazy: ReturnType<typeof lazyWithRetry>, resetKey = "/a") {
  return render(
    <RouteErrorBoundary resetKey={resetKey}>
      <Suspense fallback={<RouteFallback />}>
        <Lazy />
      </Suspense>
    </RouteErrorBoundary>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isChunkLoadError", () => {
  it("recognises the chunk-fetch errors browsers throw", () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
  });

  it("ignores ordinary errors and non-errors", () => {
    expect(isChunkLoadError(new Error("boom"))).toBe(false);
    expect(isChunkLoadError("Failed to fetch dynamically imported module")).toBe(false);
  });
});

describe("lazyWithRetry", () => {
  it("renders the page once its chunk loads and clears the reload flag", async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
    const Lazy = lazyWithRetry(() => Promise.resolve({ default: Page }));
    renderLazy(Lazy);
    expect(await screen.findByText("page loaded")).toBeInTheDocument();
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
  });

  it("reloads once when a chunk is missing after a deploy", async () => {
    const reload = vi.fn();
    const Lazy = lazyWithRetry(() => Promise.reject(chunkError()), reload);
    renderLazy(Lazy);
    await act(async () => {});
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe("1");
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("does not reload again and shows the error screen if the retry also fails", async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
    const reload = vi.fn();
    const Lazy = lazyWithRetry(() => Promise.reject(chunkError()), reload);
    renderLazy(Lazy);
    expect(await screen.findByRole("alert")).toHaveTextContent("This page couldn't load");
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload for errors that are not chunk failures", async () => {
    const reload = vi.fn();
    const Lazy = lazyWithRetry(() => Promise.reject(new Error("syntax problem")), reload);
    renderLazy(Lazy);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("RouteErrorBoundary", () => {
  it("clears the error when the route changes", async () => {
    const Broken = () => {
      throw new Error("render failure");
    };
    const { rerender } = render(
      <RouteErrorBoundary resetKey="/broken">
        <Broken />
      </RouteErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();

    rerender(
      <RouteErrorBoundary resetKey="/fine">
        <Page />
      </RouteErrorBoundary>,
    );
    expect(screen.getByText("page loaded")).toBeInTheDocument();
  });
});
