from catanatron.game import Game
from catanatron.models.player import Color, RandomPlayer
from catanatron.outcomes import pick_typical, simulate, win_rates
from catanatron.serialization import state_to_json


def test_pick_typical_splits_by_win_share_and_prefers_median_length():
    results = (
        [{"winner": "RED", "num_turns": t} for t in (50, 60, 70, 80, 90, 100)]
        + [{"winner": "BLUE", "num_turns": t} for t in (40, 75, 200)]
    )
    picked = pick_typical(results, 3)
    assert [r["winner"] for r in picked] == ["RED", "RED", "BLUE"]
    assert {r["num_turns"] for r in picked[:2]} == {70, 80}
    assert picked[2]["num_turns"] == 75


def test_simulate_plays_a_position_after_setup_to_the_end():
    game = Game([RandomPlayer(Color.RED), RandomPlayer(Color.BLUE)], seed=1)
    while game.state.is_initial_build_phase:
        game.play_tick()
    results = simulate(state_to_json(game), sims=2, depth=1, workers=1)
    assert len(results) == 2
    for r in results:
        assert r["winner"] in ("RED", "BLUE")
        assert r["players"][r["winner"]]["vps"] >= 10
        assert r["buildings"] and r["roads"]
    assert sum(win_rates(results).values()) == 100
