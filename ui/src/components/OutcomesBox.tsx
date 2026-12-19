import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Button, CircularProgress } from "@mui/material";
import CasinoIcon from "@mui/icons-material/Casino";

import "./OutcomesBox.scss";
import type { Color, GameState } from "../utils/api.types";
import { getOutcomes, type OutcomesBody } from "../utils/apiClient";
import BoardThumbnail from "./BoardThumbnail";

const SIMS = 30;

/**
 * Three typical endings of the current position, from playouts with bots on
 * every seat. Runs once by itself when setup ends; after that, on request,
 * since a run takes a few seconds.
 */
export default function OutcomesBox({ gameState }: { gameState: GameState }) {
  const { gameId } = useParams();
  const [result, setResult] = useState<OutcomesBody | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const autoRan = useRef(false);

  const visible =
    !gameState.is_initial_build_phase && gameState.winning_color === null;

  const run = useCallback(async () => {
    if (!gameId) return;
    setLoading(true);
    setError("");
    try {
      setResult(await getOutcomes(gameId, SIMS));
    } catch (err: any) {
      const status = err?.response?.status;
      setError(
        status === 404
          ? "The server has no outcomes endpoint yet: restart the API server."
          : err?.message ?? "Simulation failed"
      );
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    if (visible && !autoRan.current) {
      autoRan.current = true;
      run();
    }
  }, [visible, run]);

  if (!visible) return null;

  const stale = result !== null && result.state_index !== gameState.state_index;
  return (
    <div className="outcomes-box">
      <div className="outcomes-header">
        <h3>Possible outcomes</h3>
        <Button
          size="small"
          variant="contained"
          onClick={run}
          disabled={loading}
          startIcon={loading ? <CircularProgress size={16} /> : <CasinoIcon />}
        >
          {loading ? "Simulating" : result ? "Re-run" : "Simulate"}
        </Button>
      </div>

      {error && <div className="error-message">{error}</div>}

      {result && (
        <>
          <div className="subtitle">
            Bots on both seats, {result.sims} playouts from turn{" "}
            {result.start_turn}
            {stale && <span className="stale"> · position has moved on</span>}
          </div>
          <div className="win-rates">
            {Object.entries(result.win_rates).map(([color, pct]) => (
              <div key={color} className={`win-rate ${color.toLowerCase()}`}>
                <span className="who">{color === "null" ? "no winner" : color}</span>
                <span className="bar">
                  <span className="fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="pct">{pct}%</span>
              </div>
            ))}
          </div>

          {result.outcomes.map((outcome, i) => (
            <div key={i} className="outcome">
              <div className="outcome-header">
                <span className={`winner ${outcome.winner?.toLowerCase() ?? ""}`}>
                  {outcome.winner ?? "Nobody"} wins
                </span>
                <span className="turns">
                  turn {outcome.num_turns} (+{outcome.num_turns - result.start_turn})
                </span>
              </div>
              <BoardThumbnail
                gameState={gameState}
                buildings={outcome.buildings.map(([id, color, building]) => ({
                  id,
                  color,
                  building,
                }))}
                roads={outcome.roads}
                robber={outcome.robber_coordinate}
                label={`Playout where ${outcome.winner ?? "nobody"} wins`}
              />
              <div className="scores">
                {gameState.colors.map((color: Color) => {
                  const p = outcome.players[color];
                  return (
                    <div key={color} className={`score ${color.toLowerCase()}`}>
                      <b>{p.vps} VP</b> {p.settlements}s {p.cities}c · road{" "}
                      {p.longest_road}
                      {p.knights > 0 && ` · ${p.knights}k`}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
