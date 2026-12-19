import type { Color, GameState, ResourceCard } from "./api.types";
import { PRODUCING_RESOURCES, pips } from "./stateUtils";

export type NodeScore = {
  id: number;
  pips: number;
  byResource: Partial<Record<ResourceCard, number>>;
  numbers: number[];
};

export type SettlementPair = {
  nodes: [NodeScore, NodeScore];
  pips: number;
  byResource: Record<ResourceCard, number>;
  /** How many of the five resources the pair touches. */
  variety: number;
};

function neighbors(gameState: GameState): Map<number, Set<number>> {
  const graph = new Map<number, Set<number>>();
  for (const { id: [a, b] } of gameState.edges) {
    if (!graph.has(a)) graph.set(a, new Set());
    if (!graph.has(b)) graph.set(b, new Set());
    graph.get(a)!.add(b);
    graph.get(b)!.add(a);
  }
  return graph;
}

export function scoreNode(gameState: GameState, id: number): NodeScore {
  const byResource: Partial<Record<ResourceCard, number>> = {};
  const numbers: number[] = [];
  let total = 0;
  for (const tile of gameState.adjacent_tiles[id] ?? []) {
    if (tile.type !== "RESOURCE_TILE") continue;
    const p = pips(tile.number);
    byResource[tile.resource] = (byResource[tile.resource] ?? 0) + p;
    numbers.push(tile.number);
    total += p;
  }
  return { id, pips: total, byResource, numbers };
}

/**
 * The best two starting settlements for `color` by pips, best first.
 *
 * Both spots must obey the distance rule against every building already on
 * the board and against each other. If `color` already placed its first
 * settlement, that one is kept and only the second spot is searched.
 * Ties break toward more resource variety.
 */
export function bestSettlementPairs(
  gameState: GameState,
  color: Color,
  limit = 5
): SettlementPair[] {
  const graph = neighbors(gameState);
  const blocked = new Set<number>();
  const own: number[] = [];
  for (const node of Object.values(gameState.nodes)) {
    if (node.building === null) continue;
    blocked.add(node.id);
    graph.get(node.id)?.forEach((n) => blocked.add(n));
    if (node.color === color) own.push(node.id);
  }
  if (own.length >= 2) return [];

  const candidates = Object.keys(gameState.adjacent_tiles)
    .map(Number)
    .filter((id) => !blocked.has(id))
    .map((id) => scoreNode(gameState, id))
    .filter((n) => n.pips > 0)
    .sort((a, b) => b.pips - a.pips);

  // The best pair can only use top spots, so a short list keeps this cheap.
  const firsts = own.length === 1 ? [scoreNode(gameState, own[0])] : candidates.slice(0, 40);
  const seconds = candidates.slice(0, 60);

  const pairs: SettlementPair[] = [];
  for (const a of firsts) {
    for (const b of seconds) {
      if (own.length === 0 && b.id <= a.id) continue;
      if (a.id === b.id || graph.get(a.id)?.has(b.id)) continue;
      const byResource = Object.fromEntries(
        PRODUCING_RESOURCES.map((r) => [
          r,
          (a.byResource[r] ?? 0) + (b.byResource[r] ?? 0),
        ])
      ) as Record<ResourceCard, number>;
      pairs.push({
        nodes: a.pips >= b.pips ? [a, b] : [b, a],
        pips: a.pips + b.pips,
        byResource,
        variety: PRODUCING_RESOURCES.filter((r) => byResource[r] > 0).length,
      });
    }
  }
  pairs.sort((x, y) => y.pips - x.pips || y.variety - x.variety);
  return pairs.slice(0, limit);
}
