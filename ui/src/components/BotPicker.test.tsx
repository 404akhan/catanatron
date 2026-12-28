import { useContext } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { StateProvider, store } from "../store";
import { getPlayers, setPlayer } from "../utils/apiClient";
import { makeGameState } from "../test/fixtures";
import BotPicker from "./BotPicker";

vi.mock("../utils/apiClient", () => ({
  getPlayers: vi.fn().mockResolvedValue([
    { key: "CATANATRON", is_bot: true },
    { key: "FRUGAL", is_bot: true },
    { key: "TURN", is_bot: true },
    { key: "HUMAN", is_bot: false },
  ]),
  setPlayer: vi.fn(),
}));

afterEach(cleanup);

function SeatedKey() {
  const { state } = useContext(store);
  return <div data-testid="seated">{state.gameState?.player_keys?.BLUE}</div>;
}

test("lists the three bots and switches the seat", async () => {
  const gameState = makeGameState({
    bot_colors: ["BLUE"],
    player_keys: { RED: "HUMAN", BLUE: "CATANATRON" },
  });
  vi.mocked(setPlayer).mockResolvedValue({
    ...gameState,
    player_keys: { RED: "HUMAN", BLUE: "FRUGAL" },
  });

  render(
    <StateProvider>
      <BotPicker gameState={gameState} color="BLUE" />
      <SeatedKey />
    </StateProvider>
  );

  const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
  expect(getPlayers).toHaveBeenCalled();
  expect(select.value).toBe("CATANATRON");
  expect([...select.options].map((o) => o.value)).toEqual([
    "CATANATRON",
    "FRUGAL",
    "TURN",
  ]);

  await act(async () => {
    fireEvent.change(select, { target: { value: "FRUGAL" } });
  });
  expect(setPlayer).toHaveBeenCalledWith(gameState.game.id, "BLUE", "FRUGAL");
  expect(screen.getByTestId("seated").textContent).toBe("FRUGAL");
});
