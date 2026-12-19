import type {
  Building,
  Color,
  Direction,
  GameState,
  ResourceCard,
  TileCoordinate,
} from "../utils/api.types";
import { pips } from "../utils/stateUtils";
import { SQRT3 } from "../utils/coordinates";

import "./BoardThumbnail.scss";

const TILE_FILL: Record<ResourceCard | "DESERT", string> = {
  WOOD: "#2e7d32",
  BRICK: "#bf5734",
  SHEEP: "#8bc34a",
  WHEAT: "#f0c440",
  ORE: "#80868f",
  DESERT: "#dec896",
};
export const PLAYER_FILL: Record<Color, string> = {
  RED: "#e53935",
  BLUE: "#1e63ff",
  WHITE: "#f0f0f0",
  ORANGE: "#f38c1e",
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

export type ThumbBuilding = { id: number; color: Color; building: Building };
export type ThumbRoad = [number, number, Color];
export type ThumbPick = { id: number; label: string; color: Color };

/**
 * A small static drawing of the board: tiles from `gameState`, and whatever
 * buildings, roads, robber and marked spots the caller passes in.
 */
export default function BoardThumbnail({
  gameState,
  buildings,
  roads = [],
  robber,
  picks = [],
  label,
}: {
  gameState: GameState;
  buildings: ThumbBuilding[];
  roads?: ThumbRoad[];
  robber?: TileCoordinate;
  picks?: ThumbPick[];
  label: string;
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
      className="board-thumbnail"
      viewBox={`${minX} ${minY} ${width} ${height}`}
      role="img"
      aria-label={label}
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
      {robber &&
        (() => {
          const [x, y] = center(robber);
          return (
            <g className="robber">
              <circle cx={x - 5.2} cy={y - 1.6} r={1.5} />
              <rect x={x - 6.7} y={y - 0.6} width={3} height={3.8} rx={1.2} />
            </g>
          );
        })()}
      {roads.map(([a, b, color]) => {
        const [x1, y1] = nodeXY(a);
        const [x2, y2] = nodeXY(b);
        const sx = x1 + 0.18 * (x2 - x1);
        const sy = y1 + 0.18 * (y2 - y1);
        const ex = x2 + 0.18 * (x1 - x2);
        const ey = y2 + 0.18 * (y1 - y2);
        return (
          <g key={`${a}-${b}`}>
            <line x1={sx} y1={sy} x2={ex} y2={ey} stroke="#111" strokeWidth={2.2} />
            <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={PLAYER_FILL[color]} strokeWidth={1.4} />
          </g>
        );
      })}
      {buildings.map(({ id, color, building }) => {
        const [x, y] = nodeXY(id);
        const k = building === "CITY" ? 3 : 2;
        return (
          <g key={id}>
            <rect
              x={x - k}
              y={y - k}
              width={2 * k}
              height={2 * k}
              rx={building === "CITY" ? 0.6 : 0}
              fill={PLAYER_FILL[color]}
              stroke="#111"
              strokeWidth={0.6}
            />
            {building === "CITY" && <circle cx={x} cy={y} r={1} fill="#fff" />}
          </g>
        );
      })}
      {picks.map(({ id, label: pickLabel, color }) => {
        const [x, y] = nodeXY(id);
        return (
          <g key={id}>
            <circle cx={x} cy={y} r={3.6} fill={PLAYER_FILL[color]} stroke="#fff" strokeWidth={1} />
            <text x={x} y={y + 1.3} className="pick">
              {pickLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The buildings already on the board, in the shape BoardThumbnail takes. */
export function currentBuildings(gameState: GameState): ThumbBuilding[] {
  return Object.values(gameState.nodes)
    .filter((n) => n.building !== null && n.color !== null)
    .map((n) => ({ id: n.id, color: n.color as Color, building: n.building as Building }));
}
