import { describe, expect, it, vi } from 'vitest';
import { runWithinDeadline } from '../core-tools-v1-client/deadline.js';

describe('shared native abort deadline', () => {
  it('refuses expired or out-of-budget calls before entering the port', async () => {
    const operation = vi.fn(() => Promise.resolve('unexpected'));
    await expect(runWithinDeadline(() => 100, 100, 8000, operation)).rejects.toThrow(
      'deadline-refused',
    );
    await expect(runWithinDeadline(() => 100, 8101, 8000, operation)).rejects.toThrow(
      'deadline-refused',
    );
    expect(operation).not.toHaveBeenCalled();
  });
  it('discards a result delivered after the absolute deadline', async () => {
    let now = 100;
    await expect(
      runWithinDeadline(
        () => now,
        200,
        8000,
        () => {
          now = 200;
          return Promise.resolve('late');
        },
      ),
    ).rejects.toThrow('deadline-exceeded');
  });
  it('settles even when a port ignores cancellation, without allowing a late result', async () => {
    let observed: AbortSignal | undefined;
    await expect(
      runWithinDeadline(Date.now, Date.now() + 25, 8000, (signal) => {
        observed = signal;
        return new Promise<string>(() => {
          /* intentionally unresponsive */
        });
      }),
    ).rejects.toThrow('deadline-exceeded');
    expect(observed?.aborted).toBe(true);
  });
  it('releases the cancellation scope on successful and failed operations', async () => {
    const seen: AbortSignal[] = [];
    await expect(
      runWithinDeadline(Date.now, Date.now() + 1000, 8000, (signal) => {
        seen.push(signal);
        return Promise.resolve('ok');
      }),
    ).resolves.toBe('ok');
    await expect(
      runWithinDeadline(Date.now, Date.now() + 1000, 8000, (signal) => {
        seen.push(signal);
        return Promise.reject(new Error('port-failed'));
      }),
    ).rejects.toThrow('port-failed');
    expect(seen.every((signal) => signal.aborted)).toBe(true);
  });
});
