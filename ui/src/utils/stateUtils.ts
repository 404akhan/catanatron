import type { Color, GameState, ResourceCard } from "./api.types";

/**
 * Check if it's a human player's turn
 * @param gameState
 * @returns True if a human player needs to play
 */
export function isPlayersTurn(gameState: GameState): boolean {
  return !gameState.bot_colors.includes(gameState.current_color);
}

export function playerKey(gameState: GameState, color: Color): string {
  return `P${gameState.colors.indexOf(color)}`;
}

export function getHumanColor(gameState: GameState): Color {
  return gameState.colors.find(
    (color) => !gameState.bot_colors.includes(color)
  ) as Color;
}

export const PRODUCING_RESOURCES: ResourceCard[] = [
  "WOOD",
  "BRICK",
  "SHEEP",
  "WHEAT",
  "ORE",
];

/** Dots on a number token: how many of the 36 dice outcomes roll it. */
export function pips(number: number): number {
  return 6 - Math.abs(7 - number);
}

export type ResourceProduction = Record<
  ResourceCard,
  { pips: number; blocked: number }
>;

/**
 * Pips each resource earns a color: every settlement counts the dots of its
 * tiles once, every city twice. `blocked` is the part sitting on the
 * robber's tile, which produces nothing until the robber moves.
 */
export function resourceProduction(
  gameState: GameState,
  color: Color
): ResourceProduction {
  const robbed = gameState.tiles.find(
    ({ coordinate }) =>
      coordinate.join(",") === gameState.robber_coordinate.join(",")
  )?.tile;
  const robbedId = robbed && "id" in robbed ? robbed.id : null;

  const production = Object.fromEntries(
    PRODUCING_RESOURCES.map((r) => [r, { pips: 0, blocked: 0 }])
  ) as ResourceProduction;
  for (const node of Object.values(gameState.nodes)) {
    if (node.color !== color || node.building === null) continue;
    const multiplier = node.building === "CITY" ? 2 : 1;
    for (const tile of gameState.adjacent_tiles[node.id] ?? []) {
      if (tile.type !== "RESOURCE_TILE") continue;
      const amount = pips(tile.number) * multiplier;
      production[tile.resource].pips += amount;
      if (tile.id === robbedId) production[tile.resource].blocked += amount;
    }
  }
  return production;
}

/** Resource cards in a seat's hand, whether its hand is visible or face down. */
export function resourceCardCount(
  playerState: GameState["player_state"],
  key: string
): number {
  const hidden = playerState[`${key}_NUM_RESOURCES_IN_HAND`];
  if (hidden !== undefined) return hidden;
  return PRODUCING_RESOURCES.reduce(
    (sum, r) => sum + (playerState[`${key}_${r}_IN_HAND`] ?? 0),
    0
  );
}
