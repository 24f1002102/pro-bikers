import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { imageLoadingProps } from "@/lib/image";

function renderImg(props: ReturnType<typeof imageLoadingProps>) {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(<img src="/x.jpg" alt="" {...props} />);
  });
  const img = container.querySelector("img") as HTMLImageElement;
  return { img, unmount: () => act(() => root.unmount()) };
}

describe("imageLoadingProps", () => {
  it("defaults to lazy loading with async decoding", () => {
    expect(imageLoadingProps()).toEqual({ loading: "lazy", decoding: "async" });
  });

  it("marks a priority image as eager and high fetch priority", () => {
    expect(imageLoadingProps({ priority: true })).toEqual({
      loading: "eager",
      decoding: "async",
      fetchpriority: "high",
    });
  });

  it("renders the attributes on an <img> without React warnings", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const hero = renderImg(imageLoadingProps({ priority: true }));
    expect(hero.img.getAttribute("loading")).toBe("eager");
    expect(hero.img.getAttribute("decoding")).toBe("async");
    expect(hero.img.getAttribute("fetchpriority")).toBe("high");
    hero.unmount();

    const lazy = renderImg(imageLoadingProps());
    expect(lazy.img.getAttribute("loading")).toBe("lazy");
    expect(lazy.img.getAttribute("decoding")).toBe("async");
    expect(lazy.img.hasAttribute("fetchpriority")).toBe(false);
    lazy.unmount();

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
