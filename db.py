import os
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent


def get_db_path() -> Path:
    if os.getenv("VERCEL") == "1":
        db_path = Path("/tmp/web_chess.db")
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return db_path
    rel_path = os.getenv("CHESS_DB", "instance/web_chess.db")
    db_path = Path(rel_path)
    if not db_path.is_absolute():
        db_path = BASE_DIR / db_path
    db_path.parent.mkdir(parents=True, exist_ok=True)
    return db_path


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path())
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS rooms (
                code TEXT PRIMARY KEY,
                mode TEXT NOT NULL DEFAULT 'online',
                bot_difficulty TEXT NOT NULL DEFAULT 'medium',
                time_control_sec INTEGER NOT NULL DEFAULT 600,
                increment_sec INTEGER NOT NULL DEFAULT 0,
                white_name TEXT NOT NULL DEFAULT 'White',
                black_name TEXT NOT NULL DEFAULT 'Black',
                white_token TEXT NOT NULL DEFAULT '',
                black_token TEXT NOT NULL DEFAULT '',
                white_time_ms INTEGER NOT NULL DEFAULT 600000,
                black_time_ms INTEGER NOT NULL DEFAULT 600000,
                last_move_ts REAL NOT NULL DEFAULT 0,
                draw_offer_by TEXT NOT NULL DEFAULT '',
                chat_json TEXT NOT NULL DEFAULT '[]',
                state_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        cols = [c["name"] for c in conn.execute("PRAGMA table_info(rooms)").fetchall()]
        if "chat_json" not in cols:
            conn.execute("ALTER TABLE rooms ADD COLUMN chat_json TEXT NOT NULL DEFAULT '[]'")
        conn.commit()
