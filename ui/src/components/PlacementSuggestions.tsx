import { useMemo } from "react";

import "./PlacementSuggestions.scss";
import type {
  Color,
  Direction,
  GameState,
  ResourceCard,
  TileCoordinate,
} from "../utils/api.types";
import { bestSettlementPairs, type SettlementPair } from "../utils/placement";
import { PRODUCING_RESOURCES, pips } from "../utils/stateUtils";
import { SQRT3 } from "../utils/coordinates";

const TILE_FILL: Record<ResourceCard | "DESERT", string> = {
  WOOD: "#2e7d32",
  BRICK: "#bf5734",
  SHEEP: "#8bc34a",
  WHEAT: "#f0c440",
  ORE: "#80868f",
  DESERT: "#dec896",
};
const PLAYER_FILL: Record<Color, string> = {
  RED: "#e53935",
  BLUE: "#1e63ff",
  WHITE: "#f0f0f0",
  ORANGE: "#f38c1e",
};
const SHORT: Record<ResourceCard, string> = {
  WOOD: "Wo",
  BRICK: "Br",
  SHEEP: "Sh",
  WHEAT: "Wh",
  ORE: "Or",
};

const SIZE = 10; // hex radius in SVG units

function center([x, , z]: TileCoordinate): [number, number] {
  return [SIZE * (SQRT3 * x + (SQRT3 / 2) * z), SIZE * 1.5 * z];
}

const NODE_DELTA: Partial<Record<Direction, [number, number]>> = {
  NORTH: [0, -SIZE],
  NORTHEAST: [(SQRT3 * SIZE) / 2, -SIZE / 2],
  SOUTHEAST: [(SQRT3 * SIZE) / 2, SIZE / 2],
  SOUTH: [0, SIZE],
  SOUTHWEST: [-(SQRT3 * SIZE) / 2, SIZE / 2],
  NORTHWEST: [-(SQRT3 * SIZE) / 2, -SIZE / 2],
};

function hexPoints([cx, cy]: [number, number]) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((60 * i - 30) * Math.PI) / 180;
    return `${cx + SIZE * Math.cos(a)},${cy + SIZE * Math.sin(a)}`;
  }).join(" ");
}

function MiniBoard({
  gameState,
  pair,
  color,
}: {
  gameState: GameState;
  pair: SettlementPair;
  color: Color;
}) {
  const nodeXY = (id: number): [number, number] => {
    const node = gameState.nodes[id];
    const [cx, cy] = center(node.tile_coordinate);
    const [dx, dy] = NODE_DELTA[node.direction] ?? [0, 0];
    return [cx + dx, cy + dy];
  };
  const land = gameState.tiles.filter(
    ({ tile }) => tile.type === "RESOURCE_TILE" || tile.type === "DESERT"
  );
  const xs = land.map(({ coordinate }) => center(coordinate)[0]);
  const ys = land.map(({ coordinate }) => center(coordinate)[1]);
  const pad = SIZE * 1.2;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const width = Math.max(...xs) + pad - minX;
  const height = Math.max(...ys) + pad - minY;

  return (
    <svg
      className="mini-board"
      viewBox={`${minX} ${minY} ${width} ${height}`}
      role="img"
      aria-label={`Settle on ${pair.nodes.map((n) => n.numbers.join("-")).join(" and ")}`}
    >
      {land.map(({ coordinate, tile }) => {
        const c = center(coordinate);
        const fill =
          tile.type === "RESOURCE_TILE" ? TILE_FILL[tile.resource] : TILE_FILL.DESERT;
        return (
          <g key={coordinate.join(",")}>
            <polygon points={hexPoints(c)} fill={fill} stroke="#f5ecd6" strokeWidth={0.8} />
            {tile.type === "RESOURCE_TILE" && (
              <>
                <circle cx={c[0]} cy={c[1]} r={3.6} fill="#faf0d7" />
                <text
                  x={c[0]}
                  y={c[1] + 1.4}
                  className={pips(tile.number) === 5 ? "num hot" : "num"}
                >
                  {tile.number}
                </text>
              </>
            )}
          </g>
        );
      })}
      {Object.values(gameState.nodes)
        .filter((n) => n.building !== null && n.color !== null)
        .map((n) => {
          const [x, y] = nodeXY(n.id);
          return (
            <rect
              key={n.id}
              x={x - 2}
              y={y - 2}
              width={4}
              height={4}
              fill={PLAYER_FILL[n.color as Color]}
              stroke="#111"
              strokeWidth={0.6}
            />
          );
        })}
      {pair.nodes.map((n, i) => {
        const [x, y] = nodeXY(n.id);
        return (
          <g key={n.id}>
            <circle cx={x} cy={y} r={3.6} fill={PLAYER_FILL[color]} stroke="#fff" strokeWidth={1} />
            <text x={x} y={y + 1.3} className="pick">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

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
          <MiniBoard gameState={gameState} pair={pair} color={color} />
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
