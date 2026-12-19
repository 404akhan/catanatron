import { useMemo } from "react";

import "./PlacementSuggestions.scss";
import type { GameState, ResourceCard } from "../utils/api.types";
import { bestSettlementPairs } from "../utils/placement";
import { PRODUCING_RESOURCES } from "../utils/stateUtils";
import BoardThumbnail, { currentBuildings } from "./BoardThumbnail";

const SHORT: Record<ResourceCard, string> = {
  WOOD: "Wo",
  BRICK: "Br",
  SHEEP: "Sh",
  WHEAT: "Wh",
  ORE: "Or",
};

export default function PlacementSuggestions({
  gameState,
}: {
  gameState: GameState;
}) {
  const color = gameState.current_color;
  const pairs = useMemo(
    () =>
      gameState.is_initial_build_phase
        ? bestSettlementPairs(gameState, color, 3)
        : [],
    [gameState, color]
  );
  if (pairs.length === 0) return null;

  return (
    <div className="placement-suggestions">
      <h3>Best starting spots</h3>
      <div className="subtitle">
        for <span className={color.toLowerCase()}>{color}</span>, by pips
      </div>
      {pairs.map((pair, rank) => (
        <div key={pair.nodes.map((n) => n.id).join("-")} className="suggestion">
          <div className="suggestion-header">
            <span className="rank">#{rank + 1}</span>
            <span className="spots">
              {pair.nodes.map((n) => n.numbers.join("-")).join("  +  ")}
            </span>
            <span className="total">{pair.pips} pips</span>
          </div>
          <BoardThumbnail
            gameState={gameState}
            buildings={currentBuildings(gameState)}
            picks={pair.nodes.map((n, i) => ({ id: n.id, label: `${i + 1}`, color }))}
            label={`Settle on ${pair.nodes.map((n) => n.numbers.join("-")).join(" and ")}`}
          />
          <div className="resources">
            {PRODUCING_RESOURCES.filter((r) => pair.byResource[r] > 0).map((r) => (
              <span key={r} className={`chip ${r.toLowerCase()}`}>
                {SHORT[r]} {pair.byResource[r]}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
