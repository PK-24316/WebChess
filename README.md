# PK-24/06 Web Chess (Multiplayer + Bot + Pass & Play)

A full-stack, Vercel-ready **Multiplayer Web Chess** app built with **Python (Flask)**, **SQLite**, and **JavaScript (ES6+)** by **Pholosho Kwetepane (`PK-24/06`)**.

## Features

- **Online Multiplayer:** Create a room, copy the 6-character code or invite link (`/?room=XXXXXX`), and play White vs Black live via REST polling.
- **Play vs AI Bot:** Built-in pure-Python Alpha-Beta Minimax bot with **Easy**, **Medium**, and **Hard** strengths.
- **Local Pass & Play:** Two players on one device with board flip support.
- **Complete FIDE Chess Rules:** Legal move highlighting, check, checkmate, stalemate, castling (kingside & queenside), en passant, pawn promotion picker, insufficient material & 50-move draw, SAN move history, captured pieces, and live chess clocks.
- **Customizable Themes & Audio:** Light/Dark toggle, 5 FaithTrack accent palettes, and synthesized Web Audio move/capture/check chimes.

## Run Locally

```bash
cd /Users/user/Projects/web-chess
source .venv/bin/activate
python app.py
```

Open `http://127.0.0.1:5055`.
