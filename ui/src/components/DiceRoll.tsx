import { useEffect, useRef, useState } from "react";
import cn from "classnames";

import { type Color, type GameState } from "../utils/api.types";
import "./DiceRoll.scss";

const ROLL_MS = 700;
const TICK_MS = 70;

// Pip positions on a 3x3 grid (cells 0..8, row-major).
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

type Roll = { color: Color; dice: [number, number]; index: number };

function lastRoll(gameState: GameState): Roll | null {
  const records = gameState.action_records;
  for (let i = records.length - 1; i >= 0; i--) {
    const [action, result] = records[i];
    if (action[1] === "ROLL") {
      return {
        color: action[0],
        dice: result as [number, number],
        index: i,
      };
    }
  }
  return null;
}

function Die({ value, rolling }: { value: number; rolling: boolean }) {
  return (
    <div className={cn("die", { rolling })}>
      {Array.from({ length: 9 }, (_, cell) => (
        <span
          key={cell}
          className={cn("pip", { on: PIPS[value].includes(cell) })}
        />
      ))}
    </div>
  );
}

const randomFace = () => 1 + Math.floor(Math.random() * 6);

/** Shows the latest roll; tumbles the dice whenever a new roll arrives. */
export default function DiceRoll({ gameState }: { gameState: GameState }) {
  const roll = lastRoll(gameState);
  const seenIndex = useRef<number | null>(null);
  const [faces, setFaces] = useState<[number, number] | null>(null);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (!roll) {
      return;
    }
    const isFirstSight = seenIndex.current === null;
    if (roll.index === seenIndex.current) {
      return;
    }
    seenIndex.current = roll.index;

    if (isFirstSight) {
      // Opening a game mid-way: show the last roll without animating.
      setFaces(roll.dice);
      return;
    }

    setRolling(true);
    const tumble = setInterval(
      () => setFaces([randomFace(), randomFace()]),
      TICK_MS
    );
    const settle = setTimeout(() => {
      clearInterval(tumble);
      setFaces(roll.dice);
      setRolling(false);
    }, ROLL_MS);
    return () => {
      clearInterval(tumble);
      clearTimeout(settle);
    };
  }, [roll?.index]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!roll || !faces) {
    return null;
  }

  const total = roll.dice[0] + roll.dice[1];
  return (
    <div className={cn("dice-roll", roll.color)} aria-live="polite">
      <div className="dice">
        <Die value={faces[0]} rolling={rolling} />
        <Die value={faces[1]} rolling={rolling} />
      </div>
      <div className={cn("dice-label", { hidden: rolling })}>
        {roll.color} rolled <strong className={cn({ hot: total === 7 })}>{total}</strong>
      </div>
    </div>
  );
}
