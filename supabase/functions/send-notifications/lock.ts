/**
 * Pure, Deno-free helper: run `fn` only if the scheduler lock can be acquired, and always release it afterwards.
 * `acquire`/`release` are the acquire_scheduler_lock / release_scheduler_lock RPCs (index.ts); tested with fakes in
 * src/test/notifications/lock.test.ts. A release failure is swallowed on purpose: the lease expires by itself.
 */
export type ExclusiveResult<T> = { ran: true; value: T } | { ran: false };

export async function runExclusive<T>(
  deps: { acquire: () => Promise<boolean>; release: () => Promise<unknown> },
  fn: () => Promise<T>
): Promise<ExclusiveResult<T>> {
  if (!(await deps.acquire())) return { ran: false };
  try {
    return { ran: true, value: await fn() };
  } finally {
    await deps.release().then(() => {}, () => {});
  }
}
