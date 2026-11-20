import type { ImgHTMLAttributes } from "react";

/**
 * Loading hints for an `<img>`.
 *
 * - `priority: true` is for the one above-the-fold image that is likely the
 *   Largest Contentful Paint (a page hero). It loads eagerly and asks the
 *   browser to fetch it before other images.
 * - The default is for everything else: the browser defers the download until
 *   the image nears the viewport and decodes it off the main thread.
 *
 * React 18 does not know the camel-cased `fetchPriority` prop and warns about
 * it, so the attribute is emitted in lower case, which React passes through to
 * the DOM unchanged. That is the main reason this lives in a helper.
 */
export function imageLoadingProps(
  options: { priority?: boolean } = {},
): ImgHTMLAttributes<HTMLImageElement> {
  if (options.priority) {
    return {
      loading: "eager",
      decoding: "async",
      fetchpriority: "high",
    } as ImgHTMLAttributes<HTMLImageElement>;
  }
  return { loading: "lazy", decoding: "async" };
}
