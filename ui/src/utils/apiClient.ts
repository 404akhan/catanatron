import axios from "axios";

import { API_URL } from "../configuration";
import type { Color, GameAction, GameState } from "./api.types";

/** A registry key, e.g. "CATANATRON" or "AB". The server decides what exists. */
export type PlayerKey = string;

/** One settable parameter, as published by GET /api/players. */
export type PlayerParam = {
  name: string;
  type: "int" | "float" | "str" | "bool";
  default: number | string | boolean | null;
  /** Only present when the param declares a fixed set of values. */
  choices?: Array<string | number>;
  help: string;
};

export type PlayerEntry = {
  key: PlayerKey;
  name: string;
  description: string;
  is_bot: boolean;
  source: string;
  params: PlayerParam[];
};

export type MapTemplate = "BASE" | "MINI" | "TOURNAMENT";
export type StateIndex = number | `${number}` | "latest";

type CreateGameOptions = {
  players: PlayerKey[];
  mapTemplate: MapTemplate;
  vpsToWin: number;
  discardLimit: number;
  friendlyRobber: boolean;
};

/** The players this server can seat. Replaces a hardcoded list in the UI. */
export type GameSummary = {
  game_id: string;
  created_at: string | null;
  num_turns: number;
  vps_to_win: number;
  players: { color: Color; key: string; victory_points: number }[];
  winning_color: Color | null;
  is_current: boolean;
};

/** Point the "current" alias at a stored game. */
export async function pinCurrentGame(gameId: string) {
  await axios.put(API_URL + "/api/games/current", { game_id: gameId });
  pinnedCurrentGameId = null;
}

/** Every saved game, newest first. */
export async function listGames(): Promise<GameSummary[]> {
  const response = await axios.get<GameSummary[]>(API_URL + "/api/games");
  return response.data;
}

/** Seat a different bot at ``color``, mid-game. Returns the new state. */
export async function setPlayer(gameId: string, color: Color, key: PlayerKey) {
  const response = await axios.put<GameState>(
    `${API_URL}/api/games/${resolveGameId(gameId)}/players/${color}`,
    { key },
    { params: viewParams() }
  );
  return response.data;
}

export async function getPlayers(): Promise<PlayerEntry[]> {
  const response = await axios.get<PlayerEntry[]>(API_URL + "/api/players");
  return response.data;
}

export async function createGame({
  players,
  mapTemplate,
  vpsToWin,
  discardLimit,
  friendlyRobber,
}: CreateGameOptions) {
  const response = await axios.post(API_URL + "/api/games", {
    players,
    map_template: mapTemplate,
    vps_to_win: vpsToWin,
    discard_limit: discardLimit,
    friendly_robber: friendlyRobber,
  });
  // A fresh game becomes "current": forget the game an earlier page pinned.
  pinnedCurrentGameId = null;
  return response.data.game_id;
}

/**
 * "current" is a server alias for the most recently started game. A page that
 * opened /games/current pins whichever game it first loaded, so a game started
 * elsewhere (another tab, a script) cannot swap the board out from under a
 * player mid-game. Reloading the page re-resolves the alias.
 */
const CURRENT_GAME = "current";
let pinnedCurrentGameId: string | null = null;

function resolveGameId(gameId: string) {
  return gameId === CURRENT_GAME && pinnedCurrentGameId
    ? pinnedCurrentGameId
    : gameId;
}

/**
 * Whose eyes the server renders state through. A seat sees the other hands as
 * counts rather than cards; null watches as a spectator, every hand face up.
 *
 * It lives here rather than as an argument because every request carries it,
 * and a call site that forgot would silently show the whole table again.
 */
let perspective: Color | null = null;

export function setPerspective(color: Color | null) {
  perspective = color;
}

function viewParams() {
  return perspective ? { as: perspective } : {};
}

export async function getState(
  gameId: string,
  stateIndex: StateIndex = "latest"
): Promise<GameState> {
  const response = await axios.get(
    `${API_URL}/api/games/${resolveGameId(gameId)}/states/${stateIndex}`,
    { params: viewParams() }
  );
  if (gameId === CURRENT_GAME && !pinnedCurrentGameId) {
    pinnedCurrentGameId = response.data.game.id;
  }
  return response.data;
}

/** action=undefined means bot action */
export async function postAction(gameId: string, action?: GameAction) {
  const response = await axios.post<GameState>(
    `${API_URL}/api/games/${resolveGameId(gameId)}/actions`,
    action,
    { params: viewParams() }
  );
  return response.data;
}

export type MCTSProbabilities = {
  [K in Color]: number;
};

type MCTSSuccessBody = {
  success: true;
  probabilities: MCTSProbabilities;
  state_index: number;
};
type MCTSErrorBody = {
  success: false;
  error: string;
  trace: string;
};

export async function getMctsAnalysis(
  gameId: string,
  stateIndex: StateIndex = "latest"
) {
  try {
    console.log("Getting MCTS analysis for:", {
      gameId,
      stateIndex,
      url: `${API_URL}/api/games/${resolveGameId(gameId)}/states/${stateIndex}/mcts-analysis`,
    });

    if (!gameId) {
      throw new Error("No gameId provided to getMctsAnalysis");
    }

    const response = await axios.get<MCTSSuccessBody | MCTSErrorBody>(
      `${API_URL}/api/games/${resolveGameId(gameId)}/states/${stateIndex}/mcts-analysis`
    );

    console.log("MCTS analysis response:", response.data);
    return response.data;
  } catch (error: any) {
    // AxiosResponse<MCTSErrorBody>
    console.error("MCTS analysis error:", {
      message: error.message,
      status: error.response?.status,
      data: error.response?.data,
      stack: error.stack,
    });
    throw error;
  }
}

/** One finished playout, as GET /api/games/<id>/outcomes returns it. */
export type Outcome = {
  winner: Color | null;
  num_turns: number;
  players: Record<
    string,
    {
      vps: number;
      settlements: number;
      cities: number;
      longest_road: number;
      knights: number;
    }
  >;
  /** [node_id, color, "SETTLEMENT" | "CITY"] */
  buildings: [number, Color, "SETTLEMENT" | "CITY"][];
  /** [node_a, node_b, color] */
  roads: [number, number, Color][];
  robber_coordinate: [number, number, number];
};

export type OutcomesBody = {
  state_index: number;
  start_turn: number;
  sims: number;
  /** Percent of playouts each color won; key "null" for turn-limit games. */
  win_rates: Record<string, number>;
  /** Three typical endings, split across winners by win share. */
  outcomes: Outcome[];
};

/** Plays the current position out with bots on every seat. Takes seconds. */
export async function getOutcomes(gameId: string, sims = 30) {
  const response = await axios.get<OutcomesBody>(
    `${API_URL}/api/games/${resolveGameId(gameId)}/outcomes`,
    { params: { sims } }
  );
  return response.data;
}
