import { safeRedirect } from "@/lib/safeRedirect";

/**
 * Checkout requires login. A guest who clicks "Place Order" is sent to `/auth?redirect=checkout`; after logging in
 * they return to the page they were on with the cart reopened. The page is remembered here (per tab) and is passed
 * through `safeRedirect` on the way back, so a tampered value can never cause an open redirect.
 */
export const CHECKOUT_REDIRECT = "checkout";
const KEY = "pb_checkout_return";

export function rememberCheckoutReturn(path: string): void {
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // Storage blocked: the shopper simply lands on /shop after login.
  }
}

/** Returns the remembered page (safe, internal) and forgets it; `/shop` if there is none. */
export function takeCheckoutReturn(): string {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: fall through to the default.
  }
  return safeRedirect(raw, "/shop");
}
