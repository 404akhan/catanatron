import { describe, test, expect } from "vitest";
import { bestSettlementPairs } from "./placement";
import type { GameState } from "./api.types";

// A line of nodes 0-1-2-3-4: neighbors can't both be settled.
const tile = (id: number, number: number) =>
  ({ id, type: "RESOURCE_TILE", resource: id === 1 ? "WHEAT" : "ORE", number }) as const;
const empty = (id: number): { id: number; building: string | null; color: string | null } => ({ id, building: null, color: null });
const base = {
  edges: [[0, 1], [1, 2], [2, 3], [3, 4]].map((id) => ({ id })),
  adjacent_tiles: {
    "0": [tile(1, 6)], // 5 pips
    "1": [tile(1, 6), tile(2, 8)], // 10, the best spot
    "2": [tile(2, 8)], // 5
    "3": [tile(2, 8), tile(3, 9)], // 9
    "4": [tile(3, 9)], // 4
  },
};

describe("bestSettlementPairs", () => {
  test("best two non-adjacent spots come first", () => {
    const gameState = {
      ...base,
      nodes: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, empty(i)])),
    } as unknown as GameState;
    const [best] = bestSettlementPairs(gameState, "RED");
    expect(best.nodes.map((n) => n.id)).toEqual([1, 3]);
    expect(best.pips).toEqual(19);
  });

  test("keeps an existing first settlement and respects other buildings", () => {
    const nodes = Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, empty(i)]));
    nodes[1] = { id: 1, building: "SETTLEMENT", color: "RED" };
    nodes[4] = { id: 4, building: "SETTLEMENT", color: "BLUE" };
    const pairs = bestSettlementPairs({ ...base, nodes } as unknown as GameState, "RED");
    // 0 and 2 touch RED's own settlement, 3 touches BLUE's: nothing is left.
    expect(pairs).toEqual([]);
  });
});
