/**
 * Player-owned playback clocks.
 *
 * Players that know their real playback position (Sendspin, for example)
 * register a getter here. Consumers that need a tighter position than the
 * queue clock, such as word-level lyrics, read it in their animation loop.
 * The getter runs on every frame, so it must be cheap and side-effect free.
 */

const clocks = new Map<string, () => number | undefined>();

/** Register the clock of a player and return a function that removes it. */
export function registerPlayerClock(
  playerId: string,
  clock: () => number | undefined,
): () => void {
  clocks.set(playerId, clock);
  return () => {
    if (clocks.get(playerId) === clock) clocks.delete(playerId);
  };
}

/** Return the player's current position in seconds, or undefined when unknown. */
export function resolvePlayerClock(
  playerId: string | undefined,
): number | undefined {
  if (!playerId) return undefined;
  return clocks.get(playerId)?.();
}
