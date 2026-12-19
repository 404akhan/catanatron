import { describe, test, expect } from "vitest";
import {
  getHumanColor,
  isPlayersTurn,
  playerKey,
  resourceCardCount,
  resourceProduction,
} from "./stateUtils";
import { type GameState } from "./api.types";

describe("isPlayersTurn", () => {
  test("isTrue", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE"],
      colors: ["BLUE", "RED"],
      current_color: "RED",
    };
    expect(isPlayersTurn(gameState as GameState)).toBeTruthy();
  });
  test("isFalse", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE"],
      colors: ["BLUE", "RED"],
      current_color: "BLUE",
    };
    expect(isPlayersTurn(gameState as GameState)).toBeFalsy();
  });
});

describe("playerKey", () => {
  test("valid color", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE"],
      colors: ["BLUE", "RED"],
      current_color: "BLUE",
    };
    expect(playerKey(gameState as GameState, "RED")).toBe("P1");
  });
  test("bot color", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE"],
      colors: ["BLUE", "RED"],
      current_color: "BLUE",
    };
    expect(playerKey(gameState as GameState, "BLUE")).toBe("P0");
  });
});

describe("getHumanColor", () => {
  test("single human", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE"],
      colors: ["BLUE", "RED"],
      current_color: "BLUE",
    };
    expect(getHumanColor(gameState as GameState)).toBe("RED");
  });
  test("only bots", () => {
    const gameState: Partial<GameState> = {
      bot_colors: ["BLUE", "RED"],
      colors: ["BLUE", "RED"],
      current_color: "BLUE",
    };
    expect(getHumanColor(gameState as GameState)).toBeUndefined();
  });
});

describe("resourceProduction", () => {
  const tile = (id: number, resource: "WHEAT" | "ORE", number: number) =>
    ({ id, type: "RESOURCE_TILE", resource, number }) as const;
  const gameState = {
    tiles: [
      { coordinate: [0, 0, 0], tile: tile(1, "WHEAT", 6) },
      { coordinate: [1, -1, 0], tile: tile(2, "ORE", 8) },
    ],
    robber_coordinate: [1, -1, 0],
    nodes: {
      "0": { id: 0, building: "SETTLEMENT", color: "RED" },
      "1": { id: 1, building: "CITY", color: "RED" },
      "2": { id: 2, building: "SETTLEMENT", color: "BLUE" },
    },
    adjacent_tiles: {
      "0": [tile(1, "WHEAT", 6), { id: 9, type: "DESERT" }],
      "1": [tile(1, "WHEAT", 6), tile(2, "ORE", 8)],
      "2": [tile(2, "ORE", 8)],
    },
  } as unknown as GameState;

  test("settlements count once, cities twice, robber tile is blocked", () => {
    const red = resourceProduction(gameState, "RED");
    expect(red.WHEAT).toEqual({ pips: 15, blocked: 0 });
    expect(red.ORE).toEqual({ pips: 10, blocked: 10 });
    expect(red.WOOD).toEqual({ pips: 0, blocked: 0 });
    expect(resourceProduction(gameState, "BLUE").ORE.pips).toEqual(5);
  });
});

describe("resourceCardCount", () => {
  test("sums a visible hand", () => {
    const state = { P0_WOOD_IN_HAND: 2, P0_ORE_IN_HAND: 3, P0_WHEAT_IN_HAND: 0, P0_SHEEP_IN_HAND: 1, P0_BRICK_IN_HAND: 0 };
    expect(resourceCardCount(state as unknown as GameState["player_state"], "P0")).toEqual(6);
  });
  test("reads a face-down hand", () => {
    const state = { P1_NUM_RESOURCES_IN_HAND: 9 };
    expect(resourceCardCount(state as unknown as GameState["player_state"], "P1")).toEqual(9);
  });
});
