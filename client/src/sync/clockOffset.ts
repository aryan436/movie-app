export type ClockSample = {
  offset: number;
  roundTrip: number;
};

export function computeClockOffsetSample(input: {
  clientSentAt: number;
  clientReceivedAt: number;
  serverTime: number;
}): ClockSample {
  const roundTrip = Math.max(0, input.clientReceivedAt - input.clientSentAt);
  const offset = input.serverTime - (input.clientSentAt + roundTrip / 2);
  return { offset, roundTrip };
}

export function pickBestOffset(samples: readonly ClockSample[]): number {
  const first = samples[0];
  if (!first) {
    return 0;
  }
  let best = first;
  for (let i = 1; i < samples.length; i += 1) {
    const candidate = samples[i];
    if (candidate && candidate.roundTrip < best.roundTrip) {
      best = candidate;
    }
  }
  return best.offset;
}

export function getServerNow(clientNowMs: number, offsetMs: number): number {
  return clientNowMs + offsetMs;
}

export async function measureClockOffset(
  ping: (clientSentAt: number) => Promise<number>,
  sampleCount: number = 5,
): Promise<number> {
  const samples: ClockSample[] = [];
  for (let i = 0; i < sampleCount; i += 1) {
    const clientSentAt = Date.now();
    const serverTime = await ping(clientSentAt);
    const clientReceivedAt = Date.now();
    samples.push(computeClockOffsetSample({ clientSentAt, clientReceivedAt, serverTime }));
  }
  return pickBestOffset(samples);
}
