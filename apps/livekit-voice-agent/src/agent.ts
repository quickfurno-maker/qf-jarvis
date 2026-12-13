import { AutoSubscribe, type JobContext, defineAgent } from '@livekit/agents';
import { RoomEvent, type RemoteParticipant } from '@livekit/rtc-node';
import { fileURLToPath } from 'node:url';

export function createVoiceTransport() {
  return defineAgent({
    entry: async (ctx: JobContext) => {
      const operatorIdentity = { current: undefined as string | undefined };
      const operatorLeft = new Promise<void>((resolve) => {
        ctx.room.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
          if (participant.identity === operatorIdentity.current) resolve();
        });
      });

      // LiveKit is transport only. Subscribe to operator microphone audio without
      // instantiating any speech, reasoning, turn-handling, tool, or inference pipeline.
      await ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY);
      const operator = await ctx.waitForParticipant();
      operatorIdentity.current = operator.identity;

      await operatorLeft;
    },
  });
}

// Backward-compatible export name for the existing package boundary.
export const createVoiceAgent = createVoiceTransport;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stderr.write('QFJ_LIVEKIT_VOICE_AGENT_PARKED\n');
  process.exitCode = 1;
}

export default createVoiceTransport();
