import { describe, expect, it } from "vitest";
import type { PublicAtlasPin } from "./model";
import { pickWander } from "./wander";

function makePin(id: string, publicGroupId: string): PublicAtlasPin {
  return {
    id,
    publicGroupId,
    kind: "memory",
    publishedAt: 1,
    displayName: null,
    originalLanguage: "en",
    originalText: `Story ${id}`,
    translations: {},
    spriteUrl: `/sprites/${id}.webp`,
    cardImageUrl: null,
    cardThumbUrl: null,
    cardPalette: null,
    photoUrl: null,
    place: null,
    time: null,
  };
}

describe("pickWander person-first selection", () => {
  it("returns null for an empty pin list", () => {
    expect(pickWander([], new Set())).toBeNull();
  });

  it("handles a single contributor with one or more pins cleanly", () => {
    const pins = [makePin("a1", "g1"), makePin("a2", "g1")];
    const first = pickWander(pins, new Set(), () => 0);
    expect(first?.pin.id).toBe("a1");
    expect(first?.nextSeen).toEqual(["g1"]);

    const second = pickWander(pins, new Set(first!.nextSeen), () => 0.99);
    expect(second?.pin.id).toBe("a2");
    expect(second?.nextSeen).toEqual(["g1"]);
  });

  it("gives every contributor equal weight regardless of how many pins they have", () => {
    const pins = [
      makePin("a1", "prolific"),
      makePin("a2", "prolific"),
      makePin("a3", "prolific"),
      makePin("a4", "prolific"),
      makePin("a5", "prolific"),
      makePin("b1", "single"),
    ];

    // rng=0 picks index 0 ("prolific"), rng=0.51 picks index 1 ("single")
    expect(pickWander(pins, new Set(), () => 0)?.pin.publicGroupId).toBe("prolific");
    expect(pickWander(pins, new Set(), () => 0.51)?.pin.publicGroupId).toBe("single");
  });

  it("visits every contributor once before repeating any contributor", () => {
    const pins = [
      makePin("a1", "gA"),
      makePin("a2", "gA"),
      makePin("b1", "gB"),
      makePin("c1", "gC"),
      makePin("c2", "gC"),
    ];

    let seen = new Set<string>();
    const visited: string[] = [];
    for (let i = 0; i < 3; i++) {
      const result = pickWander(pins, seen, () => 0);
      expect(result).not.toBeNull();
      visited.push(result!.pin.publicGroupId);
      seen = new Set(result!.nextSeen);
    }

    expect(new Set(visited)).toEqual(new Set(["gA", "gB", "gC"]));
    expect(visited).toHaveLength(3);
  });

  it("resets cleanly after exhaustion without immediately repeating the last contributor", () => {
    const pins = [makePin("a1", "gA"), makePin("b1", "gB")];

    const step1 = pickWander(pins, new Set(), () => 0)!;
    expect(step1.pin.publicGroupId).toBe("gA");

    const step2 = pickWander(pins, new Set(step1.nextSeen), () => 0)!;
    expect(step2.pin.publicGroupId).toBe("gB");
    expect(step2.nextSeen).toEqual(["gA", "gB"]);

    // Exhausted: gB was last, so reset must pick gA and restart nextSeen with ["gA"]
    const step3 = pickWander(pins, new Set(step2.nextSeen), () => 0.99)!;
    expect(step3.pin.publicGroupId).toBe("gA");
    expect(step3.nextSeen).toEqual(["gA"]);

    // Next step must now visit gB before repeating gA
    const step4 = pickWander(pins, new Set(step3.nextSeen), () => 0)!;
    expect(step4.pin.publicGroupId).toBe("gB");
    expect(step4.nextSeen).toEqual(["gA", "gB"]);
  });

  it("can select any pin belonging to a multi-pin contributor", () => {
    const pins = [makePin("a1", "gA"), makePin("a2", "gA"), makePin("a3", "gA")];
    const picked = new Set([
      pickWander(pins, new Set(), () => 0)!.pin.id,
      pickWander(pins, new Set(), () => 0.4)!.pin.id,
      pickWander(pins, new Set(), () => 0.9)!.pin.id,
    ]);
    expect(picked).toEqual(new Set(["a1", "a2", "a3"]));
  });
});
