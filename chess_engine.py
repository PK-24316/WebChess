"""Pure-Python FIDE Chess Engine + Alpha-Beta AI Bot (PK-24/06)."""

from __future__ import annotations

import copy
import random
from typing import Any

FILES = "abcdefgh"

PIECE_VALUES = {
    "P": 100,
    "N": 320,
    "B": 330,
    "R": 500,
    "Q": 900,
    "K": 20000,
}

# Simplified piece-square tables (from White's perspective; mirrored for Black)
PST_PAWN = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5, 5, 10, 27, 27, 10, 5, 5],
    [0, 0, 0, 24, 24, 0, 0, 0],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0],
]

PST_KNIGHT = [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20, 0, 0, 0, 0, -20, -40],
    [-30, 0, 12, 16, 16, 12, 0, -30],
    [-30, 5, 16, 22, 22, 16, 5, -30],
    [-30, 0, 16, 22, 22, 16, 0, -30],
    [-30, 5, 12, 16, 16, 12, 5, -30],
    [-40, -20, 0, 5, 5, 0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50],
]

PST_BISHOP = [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 8, 12, 12, 8, 0, -10],
    [-10, 6, 6, 12, 12, 6, 6, -10],
    [-10, 0, 12, 12, 12, 12, 0, -10],
    [-10, 10, 10, 10, 10, 10, 10, -10],
    [-10, 5, 0, 0, 0, 0, 5, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
]

PST_ROOK = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [5, 10, 10, 10, 10, 10, 10, 5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [0, 0, 0, 5, 5, 0, 0, 0],
]

PST_QUEEN = [
    [-20, -10, -10, -5, -5, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 5, 5, 5, 0, -10],
    [-5, 0, 5, 5, 5, 5, 0, -5],
    [0, 0, 5, 5, 5, 5, 0, -5],
    [-10, 5, 5, 5, 5, 5, 0, -10],
    [-10, 0, 5, 0, 0, 0, 0, -10],
    [-20, -10, -10, -5, -5, -10, -10, -20],
]

PST_KING = [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [20, 20, 0, 0, 0, 0, 20, 20],
    [20, 30, 10, 0, 0, 10, 30, 20],
]

PST_MAP = {
    "P": PST_PAWN,
    "N": PST_KNIGHT,
    "B": PST_BISHOP,
    "R": PST_ROOK,
    "Q": PST_QUEEN,
    "K": PST_KING,
}


def rc_to_sq(r: int, c: int) -> str:
    return f"{FILES[c]}{8 - r}"


def sq_to_rc(sq: str) -> tuple[int, int]:
    if not isinstance(sq, str) or len(sq) != 2:
        raise ValueError(f"Invalid square: {sq}")
    c = FILES.find(sq[0].lower())
    r = 8 - int(sq[1])
    if not (0 <= r < 8 and 0 <= c < 8):
        raise ValueError(f"Square out of bounds: {sq}")
    return r, c


def opp_color(color: str) -> str:
    return "b" if color == "w" else "w"


def new_game_state() -> dict[str, Any]:
    board = [
        ["bR", "bN", "bB", "bQ", "bK", "bB", "bN", "bR"],
        ["bP"] * 8,
        [""] * 8,
        [""] * 8,
        [""] * 8,
        [""] * 8,
        ["wP"] * 8,
        ["wR", "wN", "wB", "wQ", "wK", "wB", "wN", "wR"],
    ]
    return {
        "board": board,
        "turn": "w",
        "castling": {"wK": True, "wQ": True, "bK": True, "bQ": True},
        "en_passant": None,
        "halfmove": 0,
        "fullmove": 1,
        "moves": [],
        "captured": {"w": [], "b": []},
        "status": "active",
        "winner": None,
        "in_check": False,
        "last_move": None,
        "opening": "Starting Position",
        "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        "history_boards": [copy.deepcopy(board)],
    }


def find_king(board: list[list[str]], color: str) -> tuple[int, int] | None:
    target = f"{color}K"
    for r in range(8):
        for c in range(8):
            if board[r][c] == target:
                return r, c
    return None


def is_square_attacked(board: list[list[str]], r: int, c: int, by_color: str) -> bool:
    # Pawn attacks
    pawn_dir = 1 if by_color == "w" else -1
    pr = r + pawn_dir
    if 0 <= pr < 8:
        for dc in (-1, 1):
            pc = c + dc
            if 0 <= pc < 8 and board[pr][pc] == f"{by_color}P":
                return True

    # Knight attacks
    for dr, dc in ((-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1)):
        nr, nc = r + dr, c + dc
        if 0 <= nr < 8 and 0 <= nc < 8 and board[nr][nc] == f"{by_color}N":
            return True

    # King attacks
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if dr == 0 and dc == 0:
                continue
            nr, nc = r + dr, c + dc
            if 0 <= nr < 8 and 0 <= nc < 8 and board[nr][nc] == f"{by_color}K":
                return True

    # Orthogonal rays (Rook / Queen)
    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        nr, nc = r + dr, c + dc
        while 0 <= nr < 8 and 0 <= nc < 8:
            piece = board[nr][nc]
            if piece:
                if piece[0] == by_color and piece[1] in ("R", "Q"):
                    return True
                break
            nr += dr
            nc += dc

    # Diagonal rays (Bishop / Queen)
    for dr, dc in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
        nr, nc = r + dr, c + dc
        while 0 <= nr < 8 and 0 <= nc < 8:
            piece = board[nr][nc]
            if piece:
                if piece[0] == by_color and piece[1] in ("B", "Q"):
                    return True
                break
            nr += dr
            nc += dc

    return False


def _pseudo_moves_for_piece(
    board: list[list[str]],
    r: int,
    c: int,
    castling: dict[str, bool],
    en_passant: list[int] | None,
) -> list[tuple[int, int]]:
    piece = board[r][c]
    if not piece:
        return []
    color, kind = piece[0], piece[1]
    enemy = opp_color(color)
    moves: list[tuple[int, int]] = []

    if kind == "P":
        step = -1 if color == "w" else 1
        start_row = 6 if color == "w" else 1
        nr = r + step
        if 0 <= nr < 8 and not board[nr][c]:
            moves.append((nr, c))
            nr2 = r + 2 * step
            if r == start_row and not board[nr2][c]:
                moves.append((nr2, c))
        for dc in (-1, 1):
            nc = c + dc
            if 0 <= nr < 8 and 0 <= nc < 8:
                if board[nr][nc] and board[nr][nc][0] == enemy:
                    moves.append((nr, nc))
                elif en_passant and en_passant[0] == nr and en_passant[1] == nc:
                    moves.append((nr, nc))

    elif kind == "N":
        for dr, dc in ((-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < 8 and 0 <= nc < 8 and (not board[nr][nc] or board[nr][nc][0] == enemy):
                moves.append((nr, nc))

    elif kind in ("B", "R", "Q"):
        dirs = []
        if kind in ("B", "Q"):
            dirs.extend([(-1, -1), (-1, 1), (1, -1), (1, 1)])
        if kind in ("R", "Q"):
            dirs.extend([(-1, 0), (1, 0), (0, -1), (0, 1)])
        for dr, dc in dirs:
            nr, nc = r + dr, c + dc
            while 0 <= nr < 8 and 0 <= nc < 8:
                target = board[nr][nc]
                if not target:
                    moves.append((nr, nc))
                else:
                    if target[0] == enemy:
                        moves.append((nr, nc))
                    break
                nr += dr
                nc += dc

    elif kind == "K":
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                nr, nc = r + dr, c + dc
                if 0 <= nr < 8 and 0 <= nc < 8 and (not board[nr][nc] or board[nr][nc][0] == enemy):
                    moves.append((nr, nc))

        # Castling
        home_row = 7 if color == "w" else 0
        if r == home_row and c == 4 and not is_square_attacked(board, home_row, 4, enemy):
            if (
                castling.get(f"{color}K")
                and not board[home_row][5]
                and not board[home_row][6]
                and board[home_row][7] == f"{color}R"
                and not is_square_attacked(board, home_row, 5, enemy)
                and not is_square_attacked(board, home_row, 6, enemy)
            ):
                moves.append((home_row, 6))
            if (
                castling.get(f"{color}Q")
                and not board[home_row][1]
                and not board[home_row][2]
                and not board[home_row][3]
                and board[home_row][0] == f"{color}R"
                and not is_square_attacked(board, home_row, 3, enemy)
                and not is_square_attacked(board, home_row, 2, enemy)
            ):
                moves.append((home_row, 2))

    return moves


def _simulate_move_board(
    board: list[list[str]],
    fr: int,
    fc: int,
    tr: int,
    tc: int,
    en_passant: list[int] | None,
    promotion: str = "Q",
) -> list[list[str]]:
    nb = [row[:] for row in board]
    piece = nb[fr][fc]
    color, kind = piece[0], piece[1]
    nb[fr][fc] = ""

    # En passant capture
    if kind == "P" and en_passant and tr == en_passant[0] and tc == en_passant[1] and not nb[tr][tc]:
        nb[fr][tc] = ""

    # Castling rook shift
    if kind == "K" and abs(tc - fc) == 2:
        if tc == 6:
            nb[fr][5] = nb[fr][7]
            nb[fr][7] = ""
        elif tc == 2:
            nb[fr][3] = nb[fr][0]
            nb[fr][0] = ""

    # Promotion
    if kind == "P" and (tr == 0 or tr == 7):
        promo = promotion.upper() if promotion and promotion.upper() in ("Q", "R", "B", "N") else "Q"
        nb[tr][tc] = f"{color}{promo}"
    else:
        nb[tr][tc] = piece

    return nb


def legal_moves_for_color(state: dict[str, Any], color: str) -> list[dict[str, Any]]:
    board = state["board"]
    castling = state["castling"]
    ep = state["en_passant"]
    enemy = opp_color(color)
    legal: list[dict[str, Any]] = []

    for r in range(8):
        for c in range(8):
            piece = board[r][c]
            if not piece or piece[0] != color:
                continue
            for tr, tc in _pseudo_moves_for_piece(board, r, c, castling, ep):
                nb = _simulate_move_board(board, r, c, tr, tc, ep)
                king_pos = find_king(nb, color)
                if king_pos and not is_square_attacked(nb, king_pos[0], king_pos[1], enemy):
                    is_promo = piece[1] == "P" and (tr == 0 or tr == 7)
                    legal.append(
                        {
                            "from": rc_to_sq(r, c),
                            "to": rc_to_sq(tr, tc),
                            "promotion_required": is_promo,
                        }
                    )
    return legal


def legal_moves_map(state: dict[str, Any]) -> dict[str, list[str]]:
    if state.get("status") != "active":
        return {}
    mapping: dict[str, list[str]] = {}
    for m in legal_moves_for_color(state, state["turn"]):
        mapping.setdefault(m["from"], []).append(m["to"])
    return mapping


def _is_insufficient_material(board: list[list[str]]) -> bool:
    pieces = []
    for r in range(8):
        for c in range(8):
            p = board[r][c]
            if p and p[1] != "K":
                pieces.append((p[1], (r + c) % 2))
    if not pieces:
        return True
    if len(pieces) == 1 and pieces[0][0] in ("N", "B"):
        return True
    if len(pieces) == 2 and all(k == "B" for k, _ in pieces) and pieces[0][1] == pieces[1][1]:
        return True
    return False


def apply_move(
    state: dict[str, Any], from_sq: str, to_sq: str, promotion: str = "Q"
) -> dict[str, Any]:
    if state.get("status") != "active":
        raise ValueError("Game is already finished.")

    fr, fc = sq_to_rc(from_sq)
    tr, tc = sq_to_rc(to_sq)
    color = state["turn"]
    piece = state["board"][fr][fc]
    if not piece or piece[0] != color:
        raise ValueError("No movable piece on source square.")

    all_legal = legal_moves_for_color(state, color)
    matching = [m for m in all_legal if m["from"] == from_sq and m["to"] == to_sq]
    if not matching:
        raise ValueError(f"Illegal move: {from_sq} -> {to_sq}")

    ns = copy.deepcopy(state)
    board = ns["board"]
    ep = ns["en_passant"]
    kind = piece[1]
    promo = ""
    is_castle = kind == "K" and abs(tc - fc) == 2
    is_ep = kind == "P" and ep and tr == ep[0] and tc == ep[1] and not board[tr][tc]

    captured_piece = board[tr][tc]
    if is_ep:
        captured_piece = board[fr][tc]

    # Disambiguation for SAN notation
    disambig = ""
    if kind not in ("P", "K"):
        others = [
            m["from"]
            for m in all_legal
            if m["to"] == to_sq
            and m["from"] != from_sq
            and board[sq_to_rc(m["from"])[0]][sq_to_rc(m["from"])[1]] == piece
        ]
        if others:
            same_file = any(o[0] == from_sq[0] for o in others)
            same_rank = any(o[1] == from_sq[1] for o in others)
            if not same_file:
                disambig = from_sq[0]
            elif not same_rank:
                disambig = from_sq[1]
            else:
                disambig = from_sq

    if kind == "P" and (tr == 0 or tr == 7):
        promo = promotion.upper() if promotion and promotion.upper() in ("Q", "R", "B", "N") else "Q"

    # Execute on board
    ns["board"] = _simulate_move_board(board, fr, fc, tr, tc, ep, promo or "Q")

    # Update castling rights
    if kind == "K":
        ns["castling"][f"{color}K"] = False
        ns["castling"][f"{color}Q"] = False
    if kind == "R":
        if from_sq == "a1":
            ns["castling"]["wQ"] = False
        elif from_sq == "h1":
            ns["castling"]["wK"] = False
        elif from_sq == "a8":
            ns["castling"]["bQ"] = False
        elif from_sq == "h8":
            ns["castling"]["bK"] = False
    if to_sq == "a1":
        ns["castling"]["wQ"] = False
    elif to_sq == "h1":
        ns["castling"]["wK"] = False
    elif to_sq == "a8":
        ns["castling"]["bQ"] = False
    elif to_sq == "h8":
        ns["castling"]["bK"] = False

    # Update en passant square
    if kind == "P" and abs(tr - fr) == 2:
        ns["en_passant"] = [(fr + tr) // 2, fc]
    else:
        ns["en_passant"] = None

    # Update captured & counters
    if captured_piece:
        ns["captured"][color].append(captured_piece)
    ns["halfmove"] = 0 if (kind == "P" or captured_piece) else ns["halfmove"] + 1
    if color == "b":
        ns["fullmove"] += 1

    next_turn = opp_color(color)
    ns["turn"] = next_turn
    ns["last_move"] = {"from": from_sq, "to": to_sq}

    # Check / Checkmate / Stalemate / Draw detection
    king_pos = find_king(ns["board"], next_turn)
    in_check = bool(king_pos and is_square_attacked(ns["board"], king_pos[0], king_pos[1], color))
    ns["in_check"] = in_check
    next_moves = legal_moves_for_color(ns, next_turn)

    suffix = ""
    if not next_moves:
        if in_check:
            ns["status"] = "checkmate"
            ns["winner"] = color
            suffix = "#"
        else:
            ns["status"] = "stalemate"
            ns["winner"] = "draw"
    elif ns["halfmove"] >= 100:
        ns["status"] = "draw_50"
        ns["winner"] = "draw"
    elif _is_insufficient_material(ns["board"]):
        ns["status"] = "draw_material"
        ns["winner"] = "draw"
    elif in_check:
        suffix = "+"

    # Build SAN string
    if is_castle:
        san = ("O-O" if tc == 6 else "O-O-O") + suffix
    else:
        capture_mark = "x" if captured_piece else ""
        if kind == "P":
            prefix = f"{from_sq[0]}x" if captured_piece else ""
            promo_str = f"={promo}" if promo else ""
            san = f"{prefix}{to_sq}{promo_str}{suffix}"
        else:
            san = f"{kind}{disambig}{capture_mark}{to_sq}{suffix}"

    ns["moves"].append(
        {
            "from": from_sq,
            "to": to_sq,
            "san": san,
            "piece": piece,
            "captured": captured_piece or "",
            "promotion": promo,
            "is_castle": is_castle,
            "is_en_passant": bool(is_ep),
        }
    )
    ns["fen"] = state_to_fen(ns)
    ns["opening"] = detect_opening(ns["moves"])
    ns.setdefault("history_boards", []).append(copy.deepcopy(ns["board"]))
    return ns


# ---------------------------------------------------------------------------
# FEN, PGN & Opening Name Detector
# ---------------------------------------------------------------------------

OPENING_BOOK: list[tuple[tuple[str, ...], str]] = [
    (("e4", "e5", "Nf3", "Nc6", "Bb5"), "Ruy Lopez"),
    (("e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"), "Italian Game (Giuoco Piano)"),
    (("e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"), "Two Knights Defense"),
    (("e4", "e5", "Nf3", "Nc6", "Bc4"), "Italian Game"),
    (("e4", "e5", "Nf3", "Nc6", "d4"), "Scotch Game"),
    (("e4", "e5", "Nf3", "Nf6"), "Petrov's Defense"),
    (("e4", "e5", "f4"), "King's Gambit"),
    (("e4", "e5", "Qh5"), "Wayward Queen Attack"),
    (("e4", "e5", "Nc3"), "Vienna Game"),
    (("e4", "e5"), "King's Pawn Game"),
    (("e4", "c5", "Nf3", "d6", "d4"), "Sicilian Defense (Open)"),
    (("e4", "c5", "Nf3", "Nc6"), "Sicilian Defense"),
    (("e4", "c5"), "Sicilian Defense"),
    (("e4", "e6"), "French Defense"),
    (("e4", "c6"), "Caro-Kann Defense"),
    (("e4", "d5"), "Scandinavian Defense"),
    (("e4", "d6"), "Pirc Defense"),
    (("d4", "d5", "c4", "e6"), "Queen's Gambit Declined"),
    (("d4", "d5", "c4", "dxc4"), "Queen's Gambit Accepted"),
    (("d4", "d5", "c4", "c6"), "Slav Defense"),
    (("d4", "d5", "c4"), "Queen's Gambit"),
    (("d4", "d5", "Bf4"), "London System"),
    (("d4", "Nf6", "c4", "g6"), "King's Indian Defense"),
    (("d4", "Nf6", "Bf4"), "London System"),
    (("d4", "Nf6", "c4", "e6"), "Indian Defense"),
    (("d4", "d5"), "Queen's Pawn Game"),
    (("c4",), "English Opening"),
    (("Nf3",), "Réti Opening"),
    (("e4",), "King's Pawn Opening"),
    (("d4",), "Queen's Pawn Opening"),
]


def detect_opening(moves: list[dict[str, Any]]) -> str:
    if not moves:
        return "Starting Position"
    sans = tuple(m.get("san", "").rstrip("+#") for m in moves[:8])
    for seq, name in OPENING_BOOK:
        if len(sans) >= len(seq) and sans[: len(seq)] == seq:
            return name
    return "Custom Position"


def state_to_fen(state: dict[str, Any]) -> str:
    rows = []
    for r in range(8):
        empty = 0
        row_str = ""
        for c in range(8):
            p = state["board"][r][c]
            if not p:
                empty += 1
            else:
                if empty:
                    row_str += str(empty)
                    empty = 0
                ch = p[1].upper() if p[0] == "w" else p[1].lower()
                row_str += ch
        if empty:
            row_str += str(empty)
        rows.append(row_str)

    castling = state.get("castling", {})
    c_str = ""
    if castling.get("wK"): c_str += "K"
    if castling.get("wQ"): c_str += "Q"
    if castling.get("bK"): c_str += "k"
    if castling.get("bQ"): c_str += "q"
    if not c_str:
        c_str = "-"

    ep = state.get("en_passant")
    ep_str = rc_to_sq(ep[0], ep[1]) if ep else "-"
    return f"{'/'.join(rows)} {state['turn']} {c_str} {ep_str} {state.get('halfmove', 0)} {state.get('fullmove', 1)}"


def state_to_pgn(state: dict[str, Any], white_name: str = "White", black_name: str = "Black") -> str:
    result = "*"
    if state.get("winner") == "w":
        result = "1-0"
    elif state.get("winner") == "b":
        result = "0-1"
    elif state.get("winner") == "draw":
        result = "1/2-1/2"

    header = [
        '[Event "PK-24/06 Web Chess"]',
        f'[White "{white_name}"]',
        f'[Black "{black_name}"]',
        f'[Opening "{state.get("opening", "Custom Position")}"]',
        f'[Result "{result}"]',
        "",
    ]
    moves = state.get("moves", [])
    tokens = []
    for i in range(0, len(moves), 2):
        num = i // 2 + 1
        w_san = moves[i]["san"]
        b_san = moves[i + 1]["san"] if i + 1 < len(moves) else ""
        tokens.append(f"{num}. {w_san}" + (f" {b_san}" if b_san else ""))
    tokens.append(result)
    return "\n".join(header) + " ".join(tokens)


# ---------------------------------------------------------------------------
# Alpha-Beta Minimax Chess AI Bot
# ---------------------------------------------------------------------------


def evaluate_board(state: dict[str, Any]) -> int:
    """Positive favors White, negative favors Black."""
    if state["status"] == "checkmate":
        return 99999 if state["winner"] == "w" else -99999
    if state["status"] in ("stalemate", "draw_50", "draw_material"):
        return 0

    score = 0
    board = state["board"]
    for r in range(8):
        for c in range(8):
            p = board[r][c]
            if not p:
                continue
            color, kind = p[0], p[1]
            val = PIECE_VALUES[kind]
            pst = PST_MAP[kind][r][c] if color == "w" else PST_MAP[kind][7 - r][c]
            score += (val + pst) if color == "w" else -(val + pst)
    return score


def _move_order_score(state: dict[str, Any], move: dict[str, Any]) -> int:
    tr, tc = sq_to_rc(move["to"])
    victim = state["board"][tr][tc]
    score = 0
    if victim:
        fr, fc = sq_to_rc(move["from"])
        attacker = state["board"][fr][fc]
        score += 10 * PIECE_VALUES[victim[1]] - PIECE_VALUES[attacker[1]]
    if move.get("promotion_required"):
        score += 800
    return score


def _minimax(
    state: dict[str, Any], depth: int, alpha: int, beta: int, maximizing: bool
) -> int:
    if depth == 0 or state["status"] != "active":
        return evaluate_board(state)

    moves = legal_moves_for_color(state, state["turn"])
    moves.sort(key=lambda m: _move_order_score(state, m), reverse=True)

    if maximizing:
        best = -1000000
        for m in moves:
            child = apply_move(state, m["from"], m["to"], "Q")
            val = _minimax(child, depth - 1, alpha, beta, False)
            if val > best:
                best = val
            if best > alpha:
                alpha = best
            if beta <= alpha:
                break
        return best
    else:
        best = 1000000
        for m in moves:
            child = apply_move(state, m["from"], m["to"], "Q")
            val = _minimax(child, depth - 1, alpha, beta, True)
            if val < best:
                best = val
            if best < beta:
                beta = best
            if beta <= alpha:
                break
        return best


def choose_bot_move(state: dict[str, Any], difficulty: str = "medium") -> dict[str, Any] | None:
    if state.get("status") != "active":
        return None
    moves = legal_moves_for_color(state, state["turn"])
    if not moves:
        return None

    diff = (difficulty or "medium").lower()
    if diff == "easy":
        captures = [m for m in moves if state["board"][sq_to_rc(m["to"])[0]][sq_to_rc(m["to"])[1]]]
        if captures and random.random() < 0.65:
            return random.choice(captures)
        return random.choice(moves)

    depth = 2 if diff == "medium" else 3
    maximizing = state["turn"] == "w"
    moves.sort(key=lambda m: _move_order_score(state, m), reverse=True)

    best_score = -1000000 if maximizing else 1000000
    best_moves: list[dict[str, Any]] = []
    alpha, beta = -1000000, 1000000

    for m in moves:
        child = apply_move(state, m["from"], m["to"], "Q")
        val = _minimax(child, depth - 1, alpha, beta, not maximizing)
        if maximizing:
            if val > best_score:
                best_score = val
                best_moves = [m]
            elif val == best_score:
                best_moves.append(m)
            alpha = max(alpha, best_score)
        else:
            if val < best_score:
                best_score = val
                best_moves = [m]
            elif val == best_score:
                best_moves.append(m)
            beta = min(beta, best_score)

    return random.choice(best_moves) if best_moves else moves[0]
