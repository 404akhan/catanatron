import { useEffect, useState } from "react";
import cn from "classnames";

import {
  listGames,
  pinCurrentGame,
  type GameSummary,
} from "../utils/apiClient";
import { type GameState } from "../utils/api.types";
import "./GamesList.scss";

const PLAYER_LABELS: Record<string, string> = {
  HUMAN: "You",
  CATANATRON: "Catanatron",
  AB: "AlphaBeta",
  FRUGAL: "Frugal",
  TURN: "Turn",
  R: "Random",
  W: "Weighted",
  F: "ValueFn",
  VP: "VictoryPoint",
};

function label(key: string) {
  return PLAYER_LABELS[key] ?? key;
}

function when(createdAt: string | null) {
  if (!createdAt) return "earlier";
  const date = new Date(createdAt);
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M14 3l7 7-2 1-3 3 .5 5L15 20l-4-4-5 5-1-1 5-5-4-4 1.5-1.5 5 .5 3-3z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Every saved game, newest first; each row opens that game, and its pin makes
 * it the game /games/current opens.
 */
export default function GamesList({ gameState }: { gameState: GameState }) {
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [pinning, setPinning] = useState<string | null>(null);

  const pin = async (gameId: string) => {
    setPinning(gameId);
    try {
      await pinCurrentGame(gameId);
      // Open the pinned game at its stable link (a full load re-resolves it).
      window.location.assign("/games/current");
    } catch {
      setPinning(null);
    }
  };
  const viewingId = gameState.game.id;
  const finished = gameState.winning_color;

  useEffect(() => {
    let cancelled = false;
    listGames()
      .then((list) => !cancelled && setGames(list))
      .catch(() => !cancelled && setGames([]));
    return () => {
      cancelled = true;
    };
  }, [viewingId, finished]);

  if (!games || games.length === 0) {
    return null;
  }

  return (
    <div className="games-list">
      <div className="games-list-title">All games</div>
      <div className="games-list-rows">
        {games.map((game) => {
          const score = game.players.map((p) => p.victory_points).join("–");
          return (
            <div
              key={game.game_id}
              className={cn("games-list-row", {
                viewing: game.game_id === viewingId,
                current: game.is_current,
              })}
            >
              <a
                className="games-list-link"
                href={`/games/${game.game_id}`}
                title={game.game_id}
              >
              <div className="matchup">
                {game.players.map((p, i) => (
                  <span key={p.color}>
                    {i > 0 && <span className="vs"> vs </span>}
                    <span className={`player player-${p.color}`}>{label(p.key)}</span>
                  </span>
                ))}
              </div>
              <div className="meta">
                <span>
                  {game.winning_color ? (
                    <>
                      <span className={`player player-${game.winning_color}`}>
                        {game.winning_color}
                      </span>{" "}
                      won {score}
                    </>
                  ) : (
                    `turn ${game.num_turns} · ${score}`
                  )}
                </span>
                <span className="when">
                  {game.is_current ? "current" : when(game.created_at)}
                </span>
              </div>
              </a>
              <button
                type="button"
                className="pin-button"
                disabled={pinning !== null}
                title={
                  game.is_current
                    ? "This is the current game (/games/current)"
                    : "Pin as current game (/games/current)"
                }
                aria-pressed={game.is_current}
                onClick={() => pin(game.game_id)}
              >
                <PinIcon filled={game.is_current} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
