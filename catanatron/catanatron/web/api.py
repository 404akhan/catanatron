import json
import logging
import traceback

from flask import Response, Blueprint, jsonify, abort, request

from catanatron.web.models import (
    CURRENT_GAME_ALIAS,
    get_game_state,
    list_games,
    record_game_created,
    set_game_alias,
    set_player_spec,
    upsert_game_state,
)
from catanatron.serialization import action_from_json, state_to_json, web_view
from catanatron import outcomes
from catanatron.models.player import Color
from catanatron.game import Game
from catanatron.models.map import build_map
from catanatron.players.minimax import AlphaBetaPlayer
from catanatron.registry import REGISTRY, describe, SpecError
from catanatron.web.players import register_web_players
from catanatron.web.mcts_analysis import GameAnalyzer

bp = Blueprint("api", __name__, url_prefix="/api")
VALID_MAP_TEMPLATES = {"BASE", "MINI", "TOURNAMENT"}

register_web_players()


@bp.route("/players", methods=("GET",))
def get_players_endpoint():
    """List the players this server can seat, and the params each accepts."""
    return jsonify([describe(key, REGISTRY[key]) for key in sorted(REGISTRY)])


@bp.route("/games", methods=("POST",))
def post_game_endpoint():
    if not request.is_json or request.json is None or "players" not in request.json:
        abort(400, description="Missing or invalid JSON body: 'players' key required")

    player_keys = request.json["players"]
    if not isinstance(player_keys, list) or not 2 <= len(player_keys) <= 4:
        abort(400, description="'players' must be a list with 2 to 4 entries")

    map_template = request.json.get("map_template", "BASE")
    if map_template not in VALID_MAP_TEMPLATES:
        abort(
            400,
            description="'map_template' must be one of BASE, MINI, or TOURNAMENT",
        )

    discard_limit = request.json.get("discard_limit", 7)
    if not isinstance(discard_limit, int) or not 5 <= discard_limit <= 20:
        abort(400, description="'discard_limit' must be an integer between 5 and 20")

    vps_to_win = request.json.get("vps_to_win", 10)
    if not isinstance(vps_to_win, int) or not 3 <= vps_to_win <= 20:
        abort(400, description="'vps_to_win' must be an integer between 3 and 20")

    friendly_robber = request.json.get("friendly_robber", False)
    if not isinstance(friendly_robber, bool):
        abort(400, description="'friendly_robber' must be a boolean")

    try:
        players = REGISTRY.build_all(player_keys)
    except SpecError as error:
        abort(400, description=str(error))
    catan_map = build_map(map_template)

    game = Game(
        players=players,
        discard_limit=discard_limit,
        friendly_robber=friendly_robber,
        vps_to_win=vps_to_win,
        catan_map=catan_map,
    )
    upsert_game_state(game)
    record_game_created(game.id)
    set_game_alias(CURRENT_GAME_ALIAS, game.id)
    return jsonify({"game_id": game.id})


@bp.route("/games", methods=("GET",))
def list_games_endpoint():
    """Every stored game, newest first, with players, turn count and winner."""
    return jsonify(list_games())


@bp.route("/games/current", methods=("PUT",))
def set_current_game_endpoint():
    """Pin a stored game as "current": body ``{"game_id": "<uuid>"}``."""
    body = request.get_json(silent=True) or {}
    game_id = body.get("game_id")
    if not isinstance(game_id, str) or game_id == CURRENT_GAME_ALIAS:
        abort(400, description="'game_id' must be a stored game's id")
    if get_game_state(game_id) is None:  # aborts 404 for unknown ids
        abort(404)
    set_game_alias(CURRENT_GAME_ALIAS, game_id)
    return jsonify({"game_id": game_id})


@bp.route("/games/<string:game_id>/states/<string:state_index>", methods=("GET",))
def get_game_endpoint(game_id, state_index):
    parsed_state_index = _parse_state_index(state_index)
    game = get_game_state(game_id, parsed_state_index)
    if game is None:
        abort(404, description="Resource not found")

    payload = json.dumps(_view(game))
    return Response(
        response=payload,
        status=200,
        mimetype="application/json",
    )


@bp.route("/games/<string:game_id>/actions", methods=["POST"])
def post_action_endpoint(game_id):
    game = get_game_state(game_id)
    if game is None:
        abort(404, description="Resource not found")

    if game.winning_color() is not None:
        return Response(
            response=json.dumps(_view(game)),
            status=200,
            mimetype="application/json",
        )

    body_is_empty = (not request.data) or request.json is None or request.json == {}
    if game.state.current_player().is_bot:
        game.play_tick()
        upsert_game_state(game)
    elif body_is_empty:
        # A stale "bot, move" request that arrives on a human's turn must not
        # play for the human: leave the game as is and return the state.
        pass
    else:
        action = action_from_json(request.json)
        game.execute(action)
        upsert_game_state(game)

    return Response(
        response=json.dumps(_view(game)),
        status=200,
        mimetype="application/json",
    )


@bp.route("/games/<string:game_id>/players/<string:color>", methods=["PUT"])
def set_player_endpoint(game_id, color):
    """Swap the bot at a seat, mid-game: body ``{"key": "FRUGAL"}``.

    Only bot seats can be swapped, and only for another bot, so a human seat
    is never handed to a bot (or the other way round) by accident.
    """
    try:
        seat = Color[color.upper()]
    except KeyError:
        abort(400, description=f"unknown color {color!r}")
    body = request.get_json(silent=True) or {}
    key = body.get("key")
    if not isinstance(key, str) or not key:
        abort(400, description="'key' must be a player key")
    try:
        player_class = REGISTRY.lookup(key)
    except SpecError as error:
        abort(400, description=str(error))
    if not player_class.IS_BOT:
        abort(400, description=f"{key} is not a bot")

    game = get_game_state(game_id)  # aborts 404 for unknown ids
    current = next((p for p in game.state.players if p.color == seat), None)
    if current is None:
        abort(400, description=f"{seat.value} is not seated in this game")
    if not current.is_bot:
        abort(400, description=f"{seat.value} is a human seat")

    set_player_spec(game_id, seat, {"key": key.upper(), "params": {}})
    return Response(
        response=json.dumps(_view(get_game_state(game_id))),
        status=200,
        mimetype="application/json",
    )


@bp.route("/games/<string:game_id>/outcomes", methods=["GET"])
def outcomes_endpoint(game_id):
    """Play the current position out with bots on every seat.

    Returns how often each color wins and three typical final positions,
    split across winners by win share. Query: ``sims`` (5-100, default 30).
    """
    game = get_game_state(game_id)
    if game is None:
        abort(404, description="Resource not found")
    if game.state.is_initial_build_phase:
        abort(400, description="Outcomes need the initial settlements placed")
    if game.winning_color() is not None:
        abort(400, description="The game is already over")

    sims = request.args.get("sims", default=30, type=int)
    if not 5 <= sims <= 100:
        abort(400, description="'sims' must be between 5 and 100")

    results = outcomes.simulate(state_to_json(game), sims=sims)
    return jsonify(
        {
            "state_index": len(game.state.action_records),
            "start_turn": game.state.num_turns,
            "sims": sims,
            "win_rates": outcomes.win_rates(results),
            "outcomes": outcomes.pick_typical(results, 3),
        }
    )


@bp.route("/stress-test", methods=["GET"])
def stress_test_endpoint():
    params = AlphaBetaPlayer.Params(depth=2, prunning=True)
    players = [AlphaBetaPlayer(color, params) for color in Color]
    game = Game(players=players)
    game.play_tick()
    return Response(
        response=json.dumps(web_view(game)),
        status=200,
        mimetype="application/json",
    )


@bp.route(
    "/games/<string:game_id>/states/<string:state_index>/mcts-analysis", methods=["GET"]
)
def mcts_analysis_endpoint(game_id, state_index):
    """Get MCTS analysis for specific game state."""
    logging.info(f"MCTS analysis request for game {game_id} at state {state_index}")

    # Convert 'latest' to None for consistency with get_game_state
    parsed_state_index = _parse_state_index(state_index)
    try:
        game = get_game_state(game_id, parsed_state_index)
        if game is None:
            logging.error(
                f"Game/state not found: {game_id}/{state_index}"
            )  # Use original state_index for logging
            abort(404, description="Game state not found")

        analyzer = GameAnalyzer(num_simulations=100)
        probabilities = analyzer.analyze_win_probabilities(game)

        logging.info(f"Analysis successful. Probabilities: {probabilities}")
        return Response(
            response=json.dumps(
                {
                    "success": True,
                    "probabilities": probabilities,
                    "state_index": (
                        parsed_state_index
                        if parsed_state_index is not None
                        else len(game.state.action_records)
                    ),
                }
            ),
            status=200,
            mimetype="application/json",
        )

    except Exception as e:
        logging.error(f"Error in MCTS analysis endpoint: {str(e)}")
        logging.error(traceback.format_exc())
        return Response(
            response=json.dumps(
                {"success": False, "error": str(e), "trace": traceback.format_exc()}
            ),
            status=500,
            mimetype="application/json",
        )


def _view(game):
    """The web payload, plus the registry key seated at each color."""
    view = web_view(game, _perspective(game))
    view["player_keys"] = {
        p.color.value: REGISTRY.spec_of(p)["key"] for p in game.state.players
    }
    return view


def _perspective(game):
    """The seat whose eyes to see the table through, from ``?as=RED``.

    Without it the browser gets the spectator's view, which is every hand
    face up. This is a display mode, not a secret: the client picks it.
    """
    color = request.args.get("as")
    if color is None:
        return None
    seated = [c.value for c in game.state.colors]
    if color.upper() not in seated:
        abort(400, description=f"'as' must be one of {', '.join(seated)}")
    return color.upper()


def _parse_state_index(state_index_str: str):
    """Helper function to parse and validate state_index."""
    if state_index_str == "latest":
        return None
    try:
        return int(state_index_str)
    except ValueError:
        abort(
            400,
            description="Invalid state_index format. state_index must be an integer or 'latest'.",
        )


# ===== Debugging Routes
# @app.route(
#     "/games/<string:game_id>/players/<int:player_index>/features", methods=["GET"]
# )
# def get_game_feature_vector(game_id, player_index):
#     game = get_game_state(game_id)
#     if game is None:
#         abort(404, description="Resource not found")

#     return create_sample(game, game.state.colors[player_index])


# @app.route("/games/<string:game_id>/value-function", methods=["GET"])
# def get_game_value_function(game_id):
#     game = get_game_state(game_id)
#     if game is None:
#         abort(404, description="Resource not found")

#     # model = tf.keras.models.load_model("data/models/mcts-rep-a")
#     model2 = tf.keras.models.load_model("data/models/mcts-rep-b")
#     feature_ordering = get_feature_ordering()
#     indices = [feature_ordering.index(f) for f in NUMERIC_FEATURES]
#     data = {}
#     for color in game.state.colors:
#         sample = create_sample_vector(game, color)
#         # scores = model.call(tf.convert_to_tensor([sample]))

#         inputs1 = [create_board_tensor(game, color)]
#         inputs2 = [[float(sample[i]) for i in indices]]
#         scores2 = model2.call(
#             [tf.convert_to_tensor(inputs1), tf.convert_to_tensor(inputs2)]
#         )
#         data[color.value] = float(scores2.numpy()[0][0])

#     return data
