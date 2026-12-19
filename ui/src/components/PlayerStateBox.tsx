import cn from "classnames";

import "./PlayerStateBox.scss";
import { type Color, type PlayerState } from "../utils/api.types";
import ResourceCards from "./ResourceCards";
import {
  PRODUCING_RESOURCES,
  resourceCardCount,
  type ResourceProduction,
} from "../utils/stateUtils";

function ProductionRow({ production }: { production: ResourceProduction }) {
  const total = PRODUCING_RESOURCES.reduce(
    (sum, r) => sum + production[r].pips,
    0
  );
  return (
    <div
      className="production"
      title="Production: dots on the number tokens this seat collects from, cities counting twice (out of 36 rolls)"
    >
      {PRODUCING_RESOURCES.map((resource) => {
        const { pips, blocked } = production[resource];
        return (
          <div
            key={resource}
            className={cn("pip-chip", `${resource.toLowerCase()}-cards`, {
              empty: pips === 0,
            })}
            title={
              `${resource}: ${pips} pips` +
              (blocked ? ` (${blocked} blocked by the robber)` : "")
            }
          >
            <span>{pips}</span>
            {blocked > 0 && <small className="blocked">-{blocked}</small>}
          </div>
        );
      })}
      <div className="pip-total">
        {total}
        <small>pips</small>
      </div>
    </div>
  );
}

export default function PlayerStateBox({
  playerState,
  playerKey,
  color,
  production,
  discardLimit,
  name,
}: {
  playerState: PlayerState;
  playerKey: string;
  color: Color;
  production?: ResourceProduction;
  discardLimit?: number;
  name?: string;
}) {
  const cards = resourceCardCount(playerState, playerKey);
  // A 7 makes every hand above the limit give up half of it, rounded down.
  const atRisk = discardLimit !== undefined && cards > discardLimit;
  // Seen from another seat, the score with hidden victory-point cards in it
  // is not published; fall back to the public one.
  const actualVps =
    playerState[`${playerKey}_ACTUAL_VICTORY_POINTS`] ??
    playerState[`${playerKey}_VICTORY_POINTS`];
  return (
    <div className={cn("player-state-box foreground", color)}>
      {name && (
        <div className="player-name">
          <span className="color-dot" />
          {name}
          <small>{color}</small>
        </div>
      )}
      <ResourceCards playerState={playerState} playerKey={playerKey} />
      {production && <ProductionRow production={production} />}
      <div className="scores">
        <div
          className={cn("num-cards center-text", { "at-risk": atRisk })}
          title={
            discardLimit === undefined
              ? "Resource cards in hand"
              : atRisk
                ? `Over the limit of ${discardLimit}: a 7 makes this seat discard ${Math.floor(cards / 2)}`
                : `Safe from a 7 up to ${discardLimit} cards`
          }
        >
          <span>
            {cards}
            {discardLimit !== undefined && (
              <span className="limit">/{discardLimit}</span>
            )}
          </span>
          <small>{atRisk ? `-${Math.floor(cards / 2)} on 7` : "cards"}</small>
        </div>
        <div
          className={cn("num-knights center-text", {
            bold: playerState[`${playerKey}_HAS_ARMY`],
          })}
          title="Knights Played"
        >
          <span>{playerState[`${playerKey}_PLAYED_KNIGHT`]}</span>
          <small>knights</small>
        </div>
        <div
          className={cn("num-roads center-text", {
            bold: playerState[`${playerKey}_HAS_ROAD`],
          })}
          title="Longest Road"
        >
          {playerState[`${playerKey}_LONGEST_ROAD_LENGTH`]}
          <small>roads</small>
        </div>
        <div
          className={cn("victory-points center-text", {
            bold: actualVps >= 10,
          })}
          title="Victory Points"
        >
          {actualVps}
          <small>VPs</small>
        </div>
      </div>
    </div>
  );
}
