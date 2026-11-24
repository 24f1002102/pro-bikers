/**
 * Reads a request body as UTF-8 text while enforcing a byte limit DURING the read (audit L3): the stream is cancelled
 * as soon as the limit is passed, so a large or endless body is never buffered in full, whatever Content-Length says.
 * Pure and Deno-free (Web Streams only); tested by src/test/notifications/webhookBody.test.ts.
 */
export async function readBodyWithLimit(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
