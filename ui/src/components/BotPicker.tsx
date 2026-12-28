import { useContext, useEffect, useState } from "react";

import { store } from "../store";
import ACTIONS from "../actions";
import { getPlayers, setPlayer } from "../utils/apiClient";
import { type Color, type GameState } from "../utils/api.types";
import "./BotPicker.scss";

/** The bots offered in the game, strongest search last. */
const BOT_CHOICES: { key: string; label: string; help: string }[] = [
  {
    key: "CATANATRON",
    label: "Catanatron",
    help: "AlphaBeta, depth 2, catanatron's base value function",
  },
  {
    key: "FRUGAL",
    label: "Frugal",
    help: "AlphaBeta, depth 2, frugal value function (no wasted roads)",
  },
  {
    key: "TURN",
    label: "Turn",
    help: "Searches whole turns, frugal value function",
  },
];

let availableKeys: Promise<Set<string>> | null = null;
function fetchAvailableKeys() {
  availableKeys ??= getPlayers()
    .then((players) => new Set(players.filter((p) => p.is_bot).map((p) => p.key)))
    .catch(() => {
      availableKeys = null;
      return new Set<string>();
    });
  return availableKeys;
}

/** Choose which bot plays a seat; takes effect on the bot's next move. */
export default function BotPicker({
  gameState,
  color,
}: {
  gameState: GameState;
  color: Color;
}) {
  const { dispatch } = useContext(store);
  const [available, setAvailable] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAvailableKeys().then(setAvailable);
  }, []);

  const current = gameState.player_keys?.[color];
  if (!current || !available) return null;

  const choices = BOT_CHOICES.filter((c) => available.has(c.key));
  if (!choices.some((c) => c.key === current)) {
    choices.push({ key: current, label: current, help: "" });
  }
  const finished = gameState.winning_color !== null;

  async function onChange(key: string) {
    setSaving(true);
    setError(null);
    try {
      const next = await setPlayer(gameState.game.id, color, key);
      dispatch({ type: ACTIONS.SET_GAME_STATE, data: next });
    } catch {
      setError("Could not switch bot");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bot-picker">
      <label>
        <span>Bot</span>
        <select
          value={current}
          disabled={saving || finished}
          onChange={(e) => onChange(e.target.value)}
          title={choices.find((c) => c.key === current)?.help}
        >
          {choices.map((c) => (
            <option key={c.key} value={c.key} title={c.help}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {error && <span className="bot-picker-error">{error}</span>}
    </div>
  );
}
