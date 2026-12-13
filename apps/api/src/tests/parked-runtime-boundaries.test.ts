import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(new URL('../../../../' + path, import.meta.url), 'utf8');

describe('parked runtime boundaries', () => {
  it('keeps standalone Temporal parked and the proactive duties inside the existing worker', () => {
    expect(read('apps/temporal-worker/src/run-temporal-worker.ts')).toContain(
      'QFJ_TEMPORAL_WORKER_PARKED',
    );
    expect(read('apps/temporal-worker/src/run-temporal-worker.ts')).not.toContain('worker.run()');
    expect(read('apps/api/src/quickfurno-whatsapp/production-worker.ts')).toContain(
      'runAosSupervisorShadowCycle',
    );
    expect(read('deploy/quickfurno-worker/Dockerfile')).toContain('--enable-aos-shadow');
    expect(read('compose.yml')).not.toContain('temporal-worker:');
    expect(read('compose.yml')).not.toContain('livekit-voice-agent:');
    expect(read('compose.yml')).not.toContain('proactive-worker:');
  });

  it('refuses non-OpenAI production provider before serving composition', () => {
    const source = read('apps/api/src/bin/run-quickfurno-whatsapp-production-worker.ts');
    expect(source).toContain("config.environment === 'production'");
    expect(source).toContain("config.modelProvider.mode !== 'OPENAI_LUNA_SOL'");
    expect(source.indexOf('production-non-openai-provider-parked')).toBeLessThan(
      source.indexOf('worker = await createQuickFurnoWhatsAppProductionWorker'),
    );
  });
});
