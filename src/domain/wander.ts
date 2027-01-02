import type { PublicAtlasPin } from "./model";

export type WanderPick = {
  pin: PublicAtlasPin;
  nextSeen: string[];
};

function pickIndex(length: number, rng: () => number): number {
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(1 - Number.EPSILON, Math.max(0, raw)) : 0;
  return Math.floor(clamped * length);
}

/**
 * Even-handed, person-first wander: chooses an unseen contributor (publicGroupId)
 * at random, then one of that contributor's pins. Once every contributor in the
 * pool has been visited, resets while avoiding an immediate back-to-back repeat
 * when more than one contributor is present.
 */
export function pickWander(
  pins: PublicAtlasPin[],
  seenGroups: ReadonlySet<string>,
  rng: () => number = Math.random,
): WanderPick | null {
  if (pins.length === 0) return null;

  const groups = new Map<string, PublicAtlasPin[]>();
  for (const pin of pins) {
    const list = groups.get(pin.publicGroupId);
    if (list) list.push(pin);
    else groups.set(pin.publicGroupId, [pin]);
  }

  const allGroups = Array.from(groups.keys());
  const unseen = allGroups.filter((group) => !seenGroups.has(group));

  if (unseen.length > 0) {
    const chosenGroup = unseen[pickIndex(unseen.length, rng)];
    const groupPins = groups.get(chosenGroup)!;
    const pin = groupPins[pickIndex(groupPins.length, rng)];
    const nextSeen = [...Array.from(seenGroups), chosenGroup];
    return { pin, nextSeen };
  }

  const seenOrder = Array.from(seenGroups);
  const lastGroup = seenOrder.length > 0 ? seenOrder[seenOrder.length - 1] : null;
  const resetPool =
    allGroups.length > 1 && lastGroup && groups.has(lastGroup)
      ? allGroups.filter((group) => group !== lastGroup)
      : allGroups;

  const chosenGroup = resetPool[pickIndex(resetPool.length, rng)];
  const groupPins = groups.get(chosenGroup)!;
  const pin = groupPins[pickIndex(groupPins.length, rng)];
  return { pin, nextSeen: [chosenGroup] };
}
