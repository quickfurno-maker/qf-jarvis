/** Use the same native abort-deadline primitive as the reviewed signed Core HTTP caller.
 * The listener also bounds a port that ignores cancellation; its late result is discarded.
 * No new explicit timer arm, retry, or scheduling authority.
 */
export async function runWithinDeadline<T>(
  clock: () => number,
  deadline: number,
  maxMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const remaining = deadline - clock();
  if (
    !Number.isSafeInteger(remaining) ||
    remaining <= 0 ||
    remaining > maxMs ||
    !Number.isSafeInteger(maxMs) ||
    maxMs < 1 ||
    maxMs > 15000
  )
    throw new Error('deadline-refused');
  const controller = new AbortController();
  const signal = AbortSignal.any([AbortSignal.timeout(remaining), controller.signal]);
  let onAbort: (() => void) | undefined;
  try {
    const expired = new Promise<never>((_, reject) => {
      onAbort = () => {
        reject(new Error('deadline-exceeded'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const result = await Promise.race([
      expired,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return operation(signal);
      }),
    ]);
    if (signal.aborted || clock() >= deadline) throw new Error('deadline-exceeded');
    return result;
  } finally {
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
    controller.abort();
  }
}
