import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  REFUSED_CLEANUP_DEADLINE_MS,
  workerRefusalLine,
} from '../quickfurno-whatsapp/production-worker-failure.js';

describe('production worker fatal process boundary', () => {
  it('reports closed stage/class/code only, including missing-column SQLSTATE', () => {
    const error = Object.assign(new Error('must-never-log-private-message'), {
      code: '42703',
      detail: 'must-never-log-private-detail',
      phone: 'private-phone-fixture',
    });
    expect(workerRefusalLine('RUN', error)).toBe(
      'qfj-whatsapp-worker REFUSED stage=RUN errorClass=DB_SQLSTATE errorCode=42703\n',
    );
    expect(
      workerRefusalLine('STARTUP', new Error('turn_spool_support_migration_required')),
    ).toContain('errorCode=SPOOL_0021_REQUIRED');
    expect(workerRefusalLine('STARTUP', new Error('turn_spool_support_schema_invalid'))).toContain(
      'errorCode=SPOOL_SCHEMA_INVALID',
    );
    const hostile = Object.assign(new Error('arbitrary private message'), {
      name: 'untrusted-name',
      code: 'untrusted-code',
    });
    expect(workerRefusalLine('CONFIG', hostile)).toBe(
      'qfj-whatsapp-worker REFUSED stage=CONFIG errorClass=ERROR errorCode=UNCLASSIFIED\n',
    );
    expect(workerRefusalLine('RUN', { code: '42703' })).toBe(
      'qfj-whatsapp-worker REFUSED stage=RUN errorClass=UNKNOWN errorCode=UNCLASSIFIED\n',
    );
  });

  it.each(['settles', 'hangs'] as const)(
    'exits 1 in a real child even when fatal cleanup %s',
    (mode) => {
      // Execute the actual shipped helper without opening sockets or reading credentials.
      const moduleUrl = pathToFileURL(
        fileURLToPath(
          new URL('../quickfurno-whatsapp/production-worker-failure.ts', import.meta.url),
        ),
      ).href;
      const script = [
        'import { finishRefusedWorker, workerRefusalLine } from ' + JSON.stringify(moduleUrl) + ';',
        "process.stderr.write(workerRefusalLine('RUN',Object.assign(new Error('private-detail'),{code:'42703'})));",
        // A surviving process handle reproduces a pool/SDK that keeps Node alive.
        'const handle = setInterval(()=>{},1000);',
        mode === 'hangs'
          ? 'const cleanup=()=>new Promise(()=>{});'
          : 'const cleanup=()=>Promise.resolve();',
        'await finishRefusedWorker(cleanup,()=>process.exit(1));',
        'clearInterval(handle);',
      ].join('\n');
      const child = spawnSync(
        process.execPath,
        ['--experimental-strip-types', '--input-type=module', '-e', script],
        { encoding: 'utf8', timeout: REFUSED_CLEANUP_DEADLINE_MS + 8000, windowsHide: true },
      );
      expect(child.error).toBeUndefined();
      expect(child.status).toBe(1);
      expect(child.signal).toBeNull();
      expect(child.stderr).toContain(
        'qfj-whatsapp-worker REFUSED stage=RUN errorClass=DB_SQLSTATE errorCode=42703',
      );
      expect(child.stderr).not.toContain('private-detail');
      expect(child.stderr).not.toContain('unsettled top-level await');
    },
    20000,
  );
});
