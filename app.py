import json
import os
import random
import secrets
import string
import time

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request

from chess_engine import (
    apply_move,
    choose_bot_move,
    evaluate_board,
    legal_moves_map,
    new_game_state,
    opp_color,
    state_to_fen,
    state_to_pgn,
)
from db import get_connection, init_db

load_dotenv()

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "pk-24-06-web-chess-secret")

init_db()

CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _generate_room_code(conn) -> str:
    for _ in range(40):
        code = "".join(random.choices(CODE_CHARS, k=6))
        if not conn.execute("SELECT 1 FROM rooms WHERE code = ?", (code,)).fetchone():
            return code
    return secrets.token_hex(3).upper()


def _live_clocks(row, state: dict) -> tuple[int, int, str | None]:
    """Compute live remaining ms for White & Black, plus timeout winner if any."""
    w_ms = int(row["white_time_ms"])
    b_ms = int(row["black_time_ms"])
    tc = int(row["time_control_sec"])
    if tc <= 0 or state.get("status") != "active":
        return w_ms, b_ms, None

    # Clock starts ticking after the first move is played
    last_ts = float(row["last_move_ts"])
    if last_ts <= 0 or len(state.get("moves", [])) == 0:
        return w_ms, b_ms, None

    elapsed_ms = max(0, int((time.time() - last_ts) * 1000))
    if state["turn"] == "w":
        w_ms = max(0, w_ms - elapsed_ms)
        if w_ms == 0:
            return 0, b_ms, "b"
    else:
        b_ms = max(0, b_ms - elapsed_ms)
        if b_ms == 0:
            return w_ms, 0, "w"
    return w_ms, b_ms, None


def _role_for_token(row, token: str) -> str:
    if row["mode"] == "local":
        return "both"
    if token and token == row["white_token"]:
        return "w"
    if token and token == row["black_token"]:
        return "b"
    return "spectator"


def _serialize_room(row, token: str = "") -> dict:
    state = json.loads(row["state_json"])
    w_ms, b_ms, timeout_winner = _live_clocks(row, state)
    if timeout_winner and state.get("status") == "active":
        state["status"] = "timeout"
        state["winner"] = timeout_winner

    role = _role_for_token(row, token)
    can_move = False
    if state["status"] == "active":
        if row["mode"] == "local":
            can_move = True
        elif row["mode"] == "online":
            both_joined = bool(row["white_token"] and row["black_token"])
            can_move = both_joined and role == state["turn"]
        elif row["mode"] == "bot":
            can_move = role == state["turn"]

    eval_cp = evaluate_board(state)
    chat_raw = row["chat_json"] if "chat_json" in row.keys() and row["chat_json"] else "[]"
    try:
        chat = json.loads(chat_raw)
    except Exception:
        chat = []

    return {
        "code": row["code"],
        "mode": row["mode"],
        "bot_difficulty": row["bot_difficulty"],
        "time_control_sec": int(row["time_control_sec"]),
        "increment_sec": int(row["increment_sec"]),
        "white_name": row["white_name"],
        "black_name": row["black_name"],
        "white_joined": bool(row["white_token"]) or row["mode"] != "online",
        "black_joined": bool(row["black_token"]) or row["mode"] != "online",
        "white_time_ms": w_ms,
        "black_time_ms": b_ms,
        "draw_offer_by": row["draw_offer_by"] or "",
        "role": role,
        "can_move": can_move,
        "eval_cp": eval_cp,
        "fen": state.get("fen") or state_to_fen(state),
        "pgn": state_to_pgn(state, row["white_name"], row["black_name"]),
        "opening": state.get("opening") or "Starting Position",
        "chat": chat[-40:],
        "state": state,
        "legal_moves": legal_moves_map(state) if can_move else {},
        "move_count": len(state.get("moves", [])),
    }


def _no_cache(payload: dict, status: int = 200):
    resp = jsonify(payload)
    resp.status_code = status
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/rooms", methods=["POST"])
def api_create_room():
    data = request.get_json(silent=True) or {}
    mode = (data.get("mode") or "online").strip().lower()
    if mode not in ("online", "bot", "local"):
        mode = "online"

    player_name = (data.get("name") or "Player 1").strip()[:28] or "Player 1"
    color_pref = (data.get("color") or "w").strip().lower()
    if color_pref == "random":
        color_pref = random.choice(["w", "b"])
    if color_pref not in ("w", "b"):
        color_pref = "w"

    bot_difficulty = (data.get("difficulty") or "medium").strip().lower()
    if bot_difficulty not in ("easy", "medium", "hard"):
        bot_difficulty = "medium"

    tc_sec = int(data.get("time_control_sec", 600))
    inc_sec = int(data.get("increment_sec", 0))
    if tc_sec not in (0, 180, 300, 600, 900):
        tc_sec = 600
    if inc_sec not in (0, 2, 3, 5):
        inc_sec = 0

    token = secrets.token_urlsafe(18)
    state = new_game_state()
    now = time.time()

    white_name, black_name = "Waiting for player...", "Waiting for player..."
    white_token, black_token = "", ""
    role = color_pref

    if mode == "online":
        if color_pref == "w":
            white_name, white_token = player_name, token
        else:
            black_name, black_token = player_name, token
    elif mode == "bot":
        bot_label = f"PK Bot ({bot_difficulty.capitalize()})"
        if color_pref == "w":
            white_name, white_token = player_name, token
            black_name, black_token = bot_label, "BOT"
        else:
            black_name, black_token = player_name, token
            white_name, white_token = bot_label, "BOT"
    else:  # local pass & play
        white_name = player_name
        black_name = (data.get("opponent_name") or "Player 2").strip()[:28] or "Player 2"
        white_token = token
        black_token = token
        role = "both"

    init_ms = tc_sec * 1000
    last_ts = now if len(state["moves"]) > 0 else 0.0

    with get_connection() as conn:
        code = _generate_room_code(conn)
        conn.execute(
            """
            INSERT INTO rooms (
                code, mode, bot_difficulty, time_control_sec, increment_sec,
                white_name, black_name, white_token, black_token,
                white_time_ms, black_time_ms, last_move_ts,
                draw_offer_by, state_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
            """,
            (
                code,
                mode,
                bot_difficulty,
                tc_sec,
                inc_sec,
                white_name,
                black_name,
                white_token,
                black_token,
                init_ms,
                init_ms,
                last_ts,
                json.dumps(state),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache(
        {
            "code": code,
            "role": role,
            "token": token,
            "room": _serialize_room(row, token),
        },
        201,
    )


@app.route("/api/rooms/<code>/join", methods=["POST"])
def api_join_room(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    player_name = (data.get("name") or "Player 2").strip()[:28] or "Player 2"
    existing_token = (data.get("token") or "").strip()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found. Check the 6-character code."}, 404)

        # Reconnect if token already owns a seat
        if existing_token and existing_token in (row["white_token"], row["black_token"]):
            role = _role_for_token(row, existing_token)
            return _no_cache(
                {
                    "code": code,
                    "role": role,
                    "token": existing_token,
                    "room": _serialize_room(row, existing_token),
                }
            )

        if row["mode"] != "online":
            return _no_cache(
                {
                    "code": code,
                    "role": "spectator",
                    "token": "",
                    "room": _serialize_room(row, ""),
                }
            )

        new_token = secrets.token_urlsafe(18)
        now = time.time()
        if not row["white_token"]:
            conn.execute(
                "UPDATE rooms SET white_name = ?, white_token = ?, updated_at = ? WHERE code = ?",
                (player_name, new_token, now, code),
            )
            conn.commit()
            role = "w"
        elif not row["black_token"]:
            conn.execute(
                "UPDATE rooms SET black_name = ?, black_token = ?, updated_at = ? WHERE code = ?",
                (player_name, new_token, now, code),
            )
            conn.commit()
            role = "b"
        else:
            new_token = ""
            role = "spectator"

        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache(
        {
            "code": code,
            "role": role,
            "token": new_token,
            "room": _serialize_room(updated, new_token),
        }
    )


@app.route("/api/rooms/<code>", methods=["GET"])
def api_get_room(code: str):
    code = code.strip().upper()
    token = (request.args.get("token") or "").strip()
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)

        state = json.loads(row["state_json"])
        w_ms, b_ms, timeout_winner = _live_clocks(row, state)
        if timeout_winner and state.get("status") == "active":
            state["status"] = "timeout"
            state["winner"] = timeout_winner
            conn.execute(
                "UPDATE rooms SET white_time_ms = ?, black_time_ms = ?, state_json = ?, updated_at = ? WHERE code = ?",
                (w_ms, b_ms, json.dumps(state), time.time(), code),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(row, token)})


@app.route("/api/rooms/<code>/restore", methods=["POST"])
def api_restore_room(code: str):
    """Rehydrate a room if a serverless container cold-started or local DB was reset."""
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    room_snap = data.get("room") or {}
    token = (data.get("token") or "").strip()
    state = room_snap.get("state")
    if not isinstance(state, dict) or "board" not in state:
        return _no_cache({"error": "Invalid room snapshot."}, 400)

    now = time.time()
    mode = room_snap.get("mode") or "local"
    role = room_snap.get("role") or "w"
    white_token = token if role in ("w", "both") else ("BOT" if mode == "bot" else "")
    black_token = token if role in ("b", "both") else ("BOT" if mode == "bot" else "")

    with get_connection() as conn:
        exists = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not exists:
            conn.execute(
                """
                INSERT INTO rooms (
                    code, mode, bot_difficulty, time_control_sec, increment_sec,
                    white_name, black_name, white_token, black_token,
                    white_time_ms, black_time_ms, last_move_ts,
                    draw_offer_by, chat_json, state_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)
                """,
                (
                    code,
                    mode,
                    room_snap.get("bot_difficulty") or "medium",
                    int(room_snap.get("time_control_sec") or 0),
                    int(room_snap.get("increment_sec") or 0),
                    room_snap.get("white_name") or "White",
                    room_snap.get("black_name") or "Black",
                    white_token,
                    black_token,
                    int(room_snap.get("white_time_ms") or 0),
                    int(room_snap.get("black_time_ms") or 0),
                    now,
                    json.dumps(room_snap.get("chat") or []),
                    json.dumps(state),
                    now,
                ),
            )
            conn.commit()
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(row, token)})


@app.route("/api/rooms/<code>/move", methods=["POST"])
def api_make_move(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()
    from_sq = (data.get("from") or "").strip().lower()
    to_sq = (data.get("to") or "").strip().lower()
    promotion = (data.get("promotion") or "Q").strip().upper()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)

        state = json.loads(row["state_json"])
        if state.get("status") != "active":
            return _no_cache({"error": "This game has already ended."}, 400)

        role = _role_for_token(row, token)
        if row["mode"] == "online":
            if not (row["white_token"] and row["black_token"]):
                return _no_cache({"error": "Waiting for your opponent to join."}, 400)
            if role != state["turn"]:
                return _no_cache({"error": "It is not your turn."}, 403)
        elif row["mode"] == "bot":
            if role != state["turn"]:
                return _no_cache({"error": "It is not your turn."}, 403)

        # Update clock before applying move
        w_ms, b_ms, timeout_winner = _live_clocks(row, state)
        if timeout_winner:
            state["status"] = "timeout"
            state["winner"] = timeout_winner
            conn.execute(
                "UPDATE rooms SET white_time_ms = ?, black_time_ms = ?, state_json = ?, updated_at = ? WHERE code = ?",
                (w_ms, b_ms, json.dumps(state), time.time(), code),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
            return _no_cache({"room": _serialize_room(updated, token)})

        mover_color = state["turn"]
        try:
            state = apply_move(state, from_sq, to_sq, promotion)
        except ValueError as exc:
            return _no_cache({"error": str(exc)}, 400)

        inc_ms = int(row["increment_sec"]) * 1000
        if int(row["time_control_sec"]) > 0 and len(state["moves"]) > 1:
            if mover_color == "w":
                w_ms += inc_ms
            else:
                b_ms += inc_ms

        now = time.time()

        conn.execute(
            """
            UPDATE rooms
            SET white_time_ms = ?, black_time_ms = ?, last_move_ts = ?,
                draw_offer_by = '', state_json = ?, updated_at = ?
            WHERE code = ?
            """,
            (w_ms, b_ms, now, json.dumps(state), now, code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/bot-move", methods=["POST"])
def api_bot_move(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)
        if row["mode"] != "bot":
            return _no_cache({"error": "Not a bot game."}, 400)

        state = json.loads(row["state_json"])
        if state.get("status") != "active":
            return _no_cache({"room": _serialize_room(row, token)})

        bot_color = "w" if row["white_token"] == "BOT" else "b"
        if state["turn"] != bot_color:
            return _no_cache({"room": _serialize_room(row, token)})

        # Deduct the bot's real elapsed thinking time from its clock
        w_ms, b_ms, timeout_winner = _live_clocks(row, state)
        if timeout_winner:
            state["status"] = "timeout"
            state["winner"] = timeout_winner
            conn.execute(
                "UPDATE rooms SET white_time_ms = ?, black_time_ms = ?, state_json = ?, updated_at = ? WHERE code = ?",
                (w_ms, b_ms, json.dumps(state), time.time(), code),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
            return _no_cache({"room": _serialize_room(updated, token)})

        bot_move = choose_bot_move(state, row["bot_difficulty"])
        if bot_move:
            state = apply_move(state, bot_move["from"], bot_move["to"], "Q")

        # Also deduct engine compute time + apply increment fairly
        inc_ms = int(row["increment_sec"]) * 1000
        if int(row["time_control_sec"]) > 0 and len(state["moves"]) > 1:
            if bot_color == "w":
                w_ms += inc_ms
            else:
                b_ms += inc_ms

        now = time.time()
        conn.execute(
            """
            UPDATE rooms
            SET white_time_ms = ?, black_time_ms = ?, last_move_ts = ?,
                draw_offer_by = '', state_json = ?, updated_at = ?
            WHERE code = ?
            """,
            (w_ms, b_ms, now, json.dumps(state), now, code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/resign", methods=["POST"])
def api_resign(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)

        state = json.loads(row["state_json"])
        if state.get("status") != "active":
            return _no_cache({"room": _serialize_room(row, token)})

        role = _role_for_token(row, token)
        if role == "spectator":
            return _no_cache({"error": "Spectators cannot resign."}, 403)

        loser = state["turn"] if role == "both" else role
        state["status"] = "resigned"
        state["winner"] = opp_color(loser)
        conn.execute(
            "UPDATE rooms SET draw_offer_by = '', state_json = ?, updated_at = ? WHERE code = ?",
            (json.dumps(state), time.time(), code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/draw", methods=["POST"])
def api_draw(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()
    action = (data.get("action") or "offer").strip().lower()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)
        state = json.loads(row["state_json"])
        if state.get("status") != "active":
            return _no_cache({"room": _serialize_room(row, token)})

        role = _role_for_token(row, token)
        if role == "spectator":
            return _no_cache({"error": "Spectators cannot offer draws."}, 403)

        if row["mode"] == "local" or action == "accept":
            if row["mode"] == "local" or (row["draw_offer_by"] and row["draw_offer_by"] != role):
                state["status"] = "draw_agreed"
                state["winner"] = "draw"
                conn.execute(
                    "UPDATE rooms SET draw_offer_by = '', state_json = ?, updated_at = ? WHERE code = ?",
                    (json.dumps(state), time.time(), code),
                )
        elif action == "decline":
            conn.execute(
                "UPDATE rooms SET draw_offer_by = '', updated_at = ? WHERE code = ?",
                (time.time(), code),
            )
        else:
            conn.execute(
                "UPDATE rooms SET draw_offer_by = ?, updated_at = ? WHERE code = ?",
                (role, time.time(), code),
            )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/rematch", methods=["POST"])
def api_rematch(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)
        role = _role_for_token(row, token)
        if role == "spectator":
            return _no_cache({"error": "Only players can start a rematch."}, 403)

        state = new_game_state()
        init_ms = int(row["time_control_sec"]) * 1000
        now = time.time()

        conn.execute(
            """
            UPDATE rooms
            SET white_time_ms = ?, black_time_ms = ?, last_move_ts = 0,
                draw_offer_by = '', state_json = ?, updated_at = ?
            WHERE code = ?
            """,
            (init_ms, init_ms, json.dumps(state), now, code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/hint", methods=["POST"])
def api_hint(code: str):
    code = code.strip().upper()
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)
        state = json.loads(row["state_json"])
        if state.get("status") != "active":
            return _no_cache({"error": "Game is finished."}, 400)
        bm = choose_bot_move(state, "medium")
        if not bm:
            return _no_cache({"error": "No legal moves."}, 400)
    return _no_cache({"hint": {"from": bm["from"], "to": bm["to"]}})


@app.route("/api/rooms/<code>/undo", methods=["POST"])
def api_undo(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)
        if row["mode"] == "online":
            return _no_cache({"error": "Undo is only available in Bot and Pass & Play modes."}, 400)

        state = json.loads(row["state_json"])
        moves = state.get("moves", [])
        if not moves:
            return _no_cache({"room": _serialize_room(row, token)})

        # In Bot mode, pop 2 plies (bot reply + player's move) when possible
        steps_back = 2 if (row["mode"] == "bot" and len(moves) >= 2) else 1
        target_moves = moves[:-steps_back]

        rebuilt = new_game_state()
        for m in target_moves:
            rebuilt = apply_move(rebuilt, m["from"], m["to"], m.get("promotion") or "Q")

        conn.execute(
            "UPDATE rooms SET state_json = ?, draw_offer_by = '', updated_at = ? WHERE code = ?",
            (json.dumps(rebuilt), time.time(), code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


@app.route("/api/rooms/<code>/chat", methods=["POST"])
def api_chat(code: str):
    code = code.strip().upper()
    data = request.get_json(silent=True) or {}
    token = (data.get("token") or "").strip()
    text = (data.get("text") or "").strip()[:180]
    if not text:
        return _no_cache({"error": "Message cannot be empty."}, 400)

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()
        if not row:
            return _no_cache({"error": "Room not found."}, 404)

        role = _role_for_token(row, token)
        if role == "w":
            sender = row["white_name"]
        elif role == "b":
            sender = row["black_name"]
        elif role == "both":
            sender = "Table"
        else:
            sender = "Spectator"

        chat = json.loads(row["chat_json"] or "[]")
        chat.append(
            {
                "sender": sender,
                "role": role,
                "text": text,
                "ts": time.strftime("%H:%M"),
            }
        )
        chat = chat[-50:]
        conn.execute(
            "UPDATE rooms SET chat_json = ?, updated_at = ? WHERE code = ?",
            (json.dumps(chat), time.time(), code),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM rooms WHERE code = ?", (code,)).fetchone()

    return _no_cache({"room": _serialize_room(updated, token)})


if __name__ == "__main__":
    app.run(debug=True, port=5055)
