"""Persisting games as a document plus what happened to it.

A game used to be stored by writing its whole document once per tick, so a
400-tick game cost megabytes and the history was re-serialized in every row.
Two things make that unnecessary:

- Every random outcome the engine produces is recorded in the action itself
  (the dice, the stolen resource, the drawn card), so re-applying the log
  rebuilds the game exactly -- see :mod:`tests.test_replay`.
- Replay never consults the players, so it does not matter what decided an
  action, or whether that thing could ever be made to decide it again.

So a game is one row holding the document it starts from and the document it
is at now, plus one small row per action. Earlier states are materialized by
replaying the log onto the first document; the current one is read straight
off the second, because that is what nearly every request asks for.

**No migration**: this reads neither the old ``game_states`` table nor
anything written before this change.
"""

import json
import os
from datetime import datetime
from contextlib import contextmanager

from catanatron.game import Game
from catanatron.models.player import Color
from catanatron.registry import REGISTRY
from catanatron.serialization import (
    SCHEMA_VERSION,
    action_record_from_json,
    action_record_to_json,
    state_from_json,
    state_to_json,
)
from catanatron.state_functions import get_state_index
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Integer,
    MetaData,
    String,
    create_engine,
)
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import Session
from flask_sqlalchemy import SQLAlchemy
from flask import abort

# Using approach from: https://stackoverflow.com/questions/41004540/using-sqlalchemy-models-in-and-out-of-flask/41014157
metadata = MetaData()
Base = declarative_base(metadata=metadata)


class StoredGame(Base):
    """A game: where it started, who is playing, and where its rng is now.

    ``base_state`` is a full document, but only one per game -- whatever state
    the game was first saved at, which is normally its first tick. Everything
    after it lives in :class:`StoredAction`.
    """

    __tablename__ = "games"

    uuid = Column(String(64), primary_key=True)
    schema_version = Column(Integer, nullable=False)
    player_specs = Column(String, nullable=False)
    #: How many actions the base document already contains.
    base_index = Column(Integer, nullable=False)
    base_state = Column(String, nullable=False)
    #: How many actions the log holds. The game's current state_index.
    head_index = Column(Integer, nullable=False)
    #: The current state, overwritten on every write. Two reasons to keep it
    #: rather than replay for it: it carries the live random stream, which a
    #: log cannot rebuild (replay consumes no randomness, it re-applies
    #: recorded outcomes), and reading the latest state is what nearly every
    #: request wants, so it should not cost a replay of the whole game.
    head_state = Column(String, nullable=False)


class StoredAction(Base):
    """One entry of a game's log: ``[action, result]`` as JSON.

    The composite key is also the index every read needs, and it is what stops
    two concurrent writers from both appending the same position.
    """

    __tablename__ = "game_actions"

    uuid = Column(String(64), ForeignKey("games.uuid"), primary_key=True)
    index = Column(Integer, primary_key=True)
    payload = Column(String, nullable=False)


class GameAlias(Base):
    """A stable name for a game, e.g. ``current`` -> the most recently started.

    Lets the UI link to ``/games/current`` instead of a uuid.
    """

    __tablename__ = "game_aliases"

    name = Column(String(64), primary_key=True)
    uuid = Column(String(64), ForeignKey("games.uuid"), nullable=False)


CURRENT_GAME_ALIAS = "current"


class GameCreated(Base):
    """When a game was started, so games can be listed newest first."""

    __tablename__ = "game_created"

    uuid = Column(String(64), ForeignKey("games.uuid"), primary_key=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


db = SQLAlchemy(metadata=metadata)


def set_game_alias(name: str, game_id: str, session_param=None):
    session = session_param or db.session
    alias = session.get(GameAlias, name)
    if alias is None:
        session.add(GameAlias(name=name, uuid=game_id))
    else:
        alias.uuid = game_id
    session.commit()


def record_game_created(game_id: str, session_param=None):
    session = session_param or db.session
    if session.get(GameCreated, game_id) is None:
        session.add(GameCreated(uuid=game_id, created_at=datetime.utcnow()))
        session.commit()


def list_games(session_param=None) -> list[dict]:
    """Summaries of every stored game, newest first.

    Games saved before ``game_created`` existed have no start time; they sort
    after the dated ones.
    """
    session = session_param or db.session
    current = session.get(GameAlias, CURRENT_GAME_ALIAS)
    current_id = current.uuid if current is not None else None
    rows = (
        session.query(StoredGame, GameCreated.created_at)
        .outerjoin(GameCreated, GameCreated.uuid == StoredGame.uuid)
        .all()
    )
    summaries = []
    for stored, created_at in rows:
        document = json.loads(stored.head_state)
        specs = json.loads(stored.player_specs)
        vps_to_win = document["game"]["vps_to_win"]
        players = []
        for i, (color, spec) in enumerate(zip(document["colors"], specs)):
            players.append(
                {
                    "color": color,
                    "key": spec["key"],
                    "victory_points": document["player_state"].get(
                        f"P{i}_ACTUAL_VICTORY_POINTS", 0
                    ),
                }
            )
        winner = next(
            (p["color"] for p in players if p["victory_points"] >= vps_to_win),
            None,
        )
        summaries.append(
            {
                "game_id": stored.uuid,
                "created_at": created_at.isoformat() + "Z" if created_at else None,
                "num_turns": document["num_turns"],
                "vps_to_win": vps_to_win,
                "players": players,
                "winning_color": winner,
                "is_current": stored.uuid == current_id,
            }
        )
    # Undated games keep storage order, which is insertion order; reversing it
    # first makes them newest-first too (the sort is stable).
    summaries.reverse()
    summaries.sort(key=lambda g: g["created_at"] or "", reverse=True)
    return summaries


def set_player_spec(game_id: str, color: Color, spec: dict, session_param=None):
    """Seat a different player at ``color`` from now on. Returns the stored row.

    Players are rebuilt from ``player_specs`` on every request, so this takes
    effect on the very next action. The game's state and log are untouched.
    """
    session = session_param or db.session
    stored = session.get(StoredGame, resolve_game_id(game_id, session))
    if stored is None:
        abort(404)
    colors = json.loads(stored.head_state)["colors"]
    if color.value not in colors:
        abort(400, description=f"{color.value} is not seated in this game")
    specs = json.loads(stored.player_specs)
    specs[colors.index(color.value)] = spec
    stored.player_specs = json.dumps(specs)
    session.commit()
    return stored


def resolve_game_id(game_id: str, session_param=None) -> str:
    """Map an alias (like ``current``) to its game's uuid; uuids pass through."""
    session = session_param or db.session
    alias = session.get(GameAlias, game_id)
    return alias.uuid if alias is not None else game_id


@contextmanager
def database_session():
    """Can use like:
    with database_session() as session:
        games = session.query(StoredGame).all()
    """
    database_url = os.environ.get(
        "DATABASE_URL",
        "postgresql://catanatron:victorypoint@127.0.0.1:5432/catanatron_db",
    )
    engine = create_engine(database_url)
    session = Session(engine)
    try:
        yield session
    finally:
        session.expunge_all()
        session.close()


def upsert_game_state(game: Game, session_param=None):
    """Save a game: create its row the first time, then append what is new."""
    session = session_param or db.session
    head = get_state_index(game.state)
    document = json.dumps(state_to_json(game))
    stored = session.get(StoredGame, game.id)

    if stored is None:
        stored = StoredGame(
            uuid=game.id,
            schema_version=SCHEMA_VERSION,
            player_specs=json.dumps(
                [REGISTRY.spec_of(player) for player in game.state.players]
            ),
            base_index=head,
            base_state=document,
            head_index=head,
            head_state=document,
        )
        session.add(stored)

    for index in range(stored.head_index, head):
        record = game.state.action_records[index]
        session.add(
            StoredAction(
                uuid=game.id,
                index=index,
                payload=json.dumps(action_record_to_json(record)),
            )
        )

    stored.head_index = head
    stored.head_state = document
    session.commit()
    return stored


def get_game_state(game_id, state_index=None) -> Game | None:
    """Materialize a game at ``state_index``, or at its latest state.

    Only the latest state carries the live random stream, because only it can
    be played on. An earlier state is replayed exactly, but it inherits the
    stream the game had at its base, so treat it as read-only.
    """
    session = db.session
    stored = session.get(StoredGame, resolve_game_id(game_id, session))
    if stored is None:
        abort(404)
    if stored.schema_version != SCHEMA_VERSION:
        # There is no migration: a game written by an older document shape
        # cannot be rebuilt by this one.
        abort(410, description=f"game was stored by schema v{stored.schema_version}")

    target = stored.head_index if state_index is None else state_index
    if not stored.base_index <= target <= stored.head_index:
        abort(404)

    at_head = target == stored.head_index
    document = json.loads(stored.head_state if at_head else stored.base_state)

    specs = json.loads(stored.player_specs)
    colors = [Color[c] for c in document["colors"]]
    players = [REGISTRY.build(spec, color) for spec, color in zip(specs, colors)]
    game = state_from_json(document, players)
    if at_head:
        return game

    log = (
        session.query(StoredAction)
        .filter(
            StoredAction.uuid == stored.uuid,
            StoredAction.index >= stored.base_index,
            StoredAction.index < target,
        )
        .order_by(StoredAction.index)
        .all()
    )
    session.commit()
    if len(log) != target - stored.base_index:
        # Replaying a hole would silently produce a state the game never had.
        abort(500, description=f"game {game_id} is missing actions before {target}")

    for entry in log:
        record = action_record_from_json(json.loads(entry.payload))
        game.execute(record.action, validate_action=False, action_record=record)
    return game
