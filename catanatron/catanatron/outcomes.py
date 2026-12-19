"""Play a position out many times with bots on every seat, and pick typical endings.

Every seat is replaced by AlphaBeta, each playout gets its own dice, and the
development deck is reshuffled per playout because nobody at the table knows
its order. The bots read the true state, hands included.
"""

import random
import statistics
from collections import Counter
from concurrent.futures import ProcessPoolExecutor

from catanatron.models.enums import CITY, SETTLEMENT
from catanatron.models.player import Color
from catanatron.players.minimax import AlphaBetaPlayer
from catanatron.serialization import state_from_json
from catanatron.state_functions import (
    get_longest_road_length,
    get_played_dev_cards,
    player_key,
)


def build_game(doc, depth=2, seed=0):
    """A fresh copy of the position in `doc`, every seat a bot, its own dice."""
    params = AlphaBetaPlayer.Params(depth=depth, prunning=True)
    players = [AlphaBetaPlayer(Color[c], params) for c in doc["colors"]]
    game = state_from_json(doc, players)
    rng = random.Random(seed)
    game.random = rng
    game.state.random = rng
    rng.shuffle(game.state.development_listdeck)
    return game


def final_position(game):
    """What a board thumbnail and a score line need from a finished game."""
    state = game.state
    winner = game.winning_color()
    players = {}
    for color in state.colors:
        key = player_key(state, color)
        buildings = state.buildings_by_color[color]
        players[color.value] = {
            "vps": state.player_state[f"{key}_ACTUAL_VICTORY_POINTS"],
            "settlements": len(buildings[SETTLEMENT]),
            "cities": len(buildings[CITY]),
            "longest_road": get_longest_road_length(state, color),
            "knights": get_played_dev_cards(state, color, "KNIGHT"),
        }
    return {
        "winner": winner.value if winner else None,
        "num_turns": state.num_turns,
        "players": players,
        "buildings": [
            [node_id, color.value, kind]
            for node_id, (color, kind) in state.board.buildings.items()
        ],
        "roads": [
            [a, b, color.value]
            for (a, b), color in state.board.roads.items()
            if a < b
        ],
        "robber_coordinate": list(state.board.robber_coordinate),
    }


def playout(doc, seed, depth=2):
    game = build_game(doc, depth, seed)
    game.play()
    return final_position(game)


def simulate(doc, sims=30, depth=2, seed=0, workers=None):
    """Run `sims` playouts of `doc` across processes; returns final positions."""
    seeds = [seed + i for i in range(sims)]
    if workers == 1:
        return [playout(doc, s, depth) for s in seeds]
    with ProcessPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(playout, [doc] * sims, seeds, [depth] * sims))


def win_rates(results):
    """Percent of playouts each color won (None for games that hit the turn limit)."""
    wins = Counter(r["winner"] for r in results)
    return {w: round(100 * n / len(results)) for w, n in wins.most_common()}


def pick_typical(results, k=3, key=lambda r: (r["winner"], r["num_turns"])):
    """k results split across winners by win share, each near its winner's
    median game length. `key` maps a result to (winner, num_turns)."""
    groups = {}
    for r in results:
        groups.setdefault(key(r)[0], []).append(r)
    n = len(results)
    quota = {w: k * len(rs) // n for w, rs in groups.items()}
    by_remainder = sorted(groups, key=lambda w: -(k * len(groups[w]) / n - quota[w]))
    for w in by_remainder[: k - sum(quota.values())]:
        quota[w] += 1
    picked = []
    for w, rs in sorted(groups.items(), key=lambda kv: -len(kv[1])):
        med = statistics.median([key(r)[1] for r in rs])
        picked += sorted(rs, key=lambda r: abs(key(r)[1] - med))[: quota[w]]
    return picked
