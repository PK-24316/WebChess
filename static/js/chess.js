(() => {
  const FILES = "abcdefgh";
  const PIECE_GLYPHS = {
    wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙",
    bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟",
  };
  const PIECE_VALUES = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

  const app = {
    code: null,
    token: "",
    role: "w",
    room: null,
    flipped: false,
    autoFlip: localStorage.getItem("chess-autoflip") !== "off",
    selectedSq: null,
    pendingPromo: null,
    premove: null, // { from, to } queued while waiting for opponent/bot
    premoveSelectedSq: null,
    hintSquares: [],
    markedSquares: new Set(),
    replayIndex: null, // null = live position
    recordedFinishKey: "",
    botTimer: null,
    botThinking: false,
    flipTimer: null,
    pollTimer: null,
    clockTimer: null,
    lastSyncTs: 0,
    lastMoveCount: -1,
    soundEnabled: localStorage.getItem("chess-sound") !== "off",
    audioCtx: null,
  };

  // DOM refs
  const lobbyView = document.getElementById("lobby-view");
  const gameView = document.getElementById("game-view");
  const lobbyBtn = document.getElementById("lobby-btn");
  const boardShell = document.getElementById("board-shell");
  const boardEl = document.getElementById("chessboard");
  const evalBarFill = document.getElementById("eval-bar-fill");
  const evalLabel = document.getElementById("eval-label");
  const autoflipCheckbox = document.getElementById("autoflip-checkbox");
  const topPlayerBar = document.getElementById("top-player-bar");
  const bottomPlayerBar = document.getElementById("bottom-player-bar");
  const topColorDot = document.getElementById("top-color-dot");
  const bottomColorDot = document.getElementById("bottom-color-dot");
  const topPlayerName = document.getElementById("top-player-name");
  const bottomPlayerName = document.getElementById("bottom-player-name");
  const topCaptured = document.getElementById("top-captured");
  const bottomCaptured = document.getElementById("bottom-captured");
  const topClock = document.getElementById("top-clock");
  const bottomClock = document.getElementById("bottom-clock");
  const roomShareCard = document.getElementById("room-share-card");
  const displayRoomCode = document.getElementById("display-room-code");
  const roomRoleHint = document.getElementById("room-role-hint");
  const copyInviteBtn = document.getElementById("copy-invite-btn");
  const statusBanner = document.getElementById("game-status-banner");
  const openingNameEl = document.getElementById("opening-name");
  const drawOfferBanner = document.getElementById("draw-offer-banner");
  const acceptDrawBtn = document.getElementById("accept-draw-btn");
  const declineDrawBtn = document.getElementById("decline-draw-btn");
  const movesList = document.getElementById("moves-list");
  const moveCountLabel = document.getElementById("move-count-label");
  const hintBtn = document.getElementById("hint-btn");
  const undoBtn = document.getElementById("undo-btn");
  const flipBoardBtn = document.getElementById("flip-board-btn");
  const offerDrawBtn = document.getElementById("offer-draw-btn");
  const resignBtn = document.getElementById("resign-btn");
  const rematchBtn = document.getElementById("rematch-btn");
  const copyPgnBtn = document.getElementById("copy-pgn-btn");
  const copyFenBtn = document.getElementById("copy-fen-btn");
  const replayStartBtn = document.getElementById("replay-start-btn");
  const replayPrevBtn = document.getElementById("replay-prev-btn");
  const replayNextBtn = document.getElementById("replay-next-btn");
  const replayLiveBtn = document.getElementById("replay-live-btn");
  const chatMessagesEl = document.getElementById("chat-messages");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const promoModal = document.getElementById("promo-modal");
  const promoGrid = document.getElementById("promo-grid");
  const gameoverModal = document.getElementById("gameover-modal");
  const gameoverCloseBtn = document.getElementById("gameover-close-btn");
  const gameoverIcon = document.getElementById("gameover-icon");
  const gameoverTitle = document.getElementById("gameover-title");
  const gameoverReason = document.getElementById("gameover-reason");
  const gameoverMoves = document.getElementById("gameover-moves");
  const gameoverOpening = document.getElementById("gameover-opening");
  const gameoverRematchBtn = document.getElementById("gameover-rematch-btn");
  const gameoverReviewBtn = document.getElementById("gameover-review-btn");
  const gameoverLobbyBtn = document.getElementById("gameover-lobby-btn");
  const toastContainer = document.getElementById("toast-container");
  const themeToggle = document.getElementById("theme-toggle");
  const themeIcon = document.getElementById("theme-icon");
  const soundToggle = document.getElementById("sound-toggle");
  const soundIcon = document.getElementById("sound-icon");
  const statWinsEl = document.getElementById("stat-wins");
  const statDrawsEl = document.getElementById("stat-draws");
  const statLossesEl = document.getElementById("stat-losses");

  // -------------------------------------------------------------------------
  // Utilities, Stats & Sound
  // -------------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const tmp = document.createElement("textarea");
      tmp.value = text;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand("copy");
      tmp.remove();
    }
    showToast(successMsg);
  }

  function loadStats() {
    try {
      const raw = JSON.parse(localStorage.getItem("pk-chess-stats") || "{}");
      return {
        wins: Number(raw.wins || 0),
        draws: Number(raw.draws || 0),
        losses: Number(raw.losses || 0),
      };
    } catch {
      return { wins: 0, draws: 0, losses: 0 };
    }
  }

  function renderStats() {
    const s = loadStats();
    if (statWinsEl) statWinsEl.textContent = String(s.wins);
    if (statDrawsEl) statDrawsEl.textContent = String(s.draws);
    if (statLossesEl) statLossesEl.textContent = String(s.losses);
  }

  function recordMatchResultIfFinished(room) {
    const st = room.state;
    if (st.status === "active") {
      app.recordedFinishKey = "";
      return;
    }
    const key = `${room.code}:${room.move_count}:${st.status}:${st.winner}`;
    if (app.recordedFinishKey === key) return;
    app.recordedFinishKey = key;

    const stats = loadStats();
    if (st.winner === "draw") {
      stats.draws += 1;
    } else if (room.role === "w" || room.role === "b") {
      if (st.winner === room.role) stats.wins += 1;
      else stats.losses += 1;
    } else if (room.role === "both") {
      stats.wins += 1;
    }
    localStorage.setItem("pk-chess-stats", JSON.stringify(stats));
    renderStats();
    openGameOverModal(room);
  }

  function openGameOverModal(room) {
    if (!gameoverModal || !room) return;
    const st = room.state;
    const wName = room.white_name || "White";
    const bName = room.black_name || "Black";

    let icon = "🏆";
    let title = "Game Over";
    let reason = "";

    if (st.winner === "draw") {
      icon = "🤝";
      title = "Game Drawn";
      if (st.status === "stalemate") reason = "By Stalemate";
      else if (st.status === "draw_50") reason = "By 50-Move Rule";
      else if (st.status === "draw_material") reason = "By Insufficient Material";
      else reason = "By Agreement";
    } else {
      const winnerLabel = st.winner === "w" ? `${wName} (White)` : `${bName} (Black)`;
      title = `${winnerLabel} Wins!`;
      if (st.status === "checkmate") {
        icon = "🏆";
        reason = "By Checkmate";
      } else if (st.status === "timeout") {
        icon = "⏱";
        reason = "On Time";
      } else if (st.status === "resigned") {
        icon = "⚑";
        reason = "By Resignation";
      }
    }

    if (gameoverIcon) gameoverIcon.textContent = icon;
    if (gameoverTitle) gameoverTitle.textContent = title;
    if (gameoverReason) gameoverReason.textContent = reason;
    if (gameoverMoves) gameoverMoves.textContent = String(room.move_count || 0);
    if (gameoverOpening) gameoverOpening.textContent = room.opening || "Starting Position";
    gameoverRematchBtn?.classList.toggle("hidden", room.role === "spectator");
    gameoverModal.classList.remove("hidden");
  }

  function closeGameOverModal() {
    gameoverModal?.classList.add("hidden");
  }

  function playTone(freq, duration = 0.08, type = "sine", gainVal = 0.09) {
    if (!app.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!app.audioCtx) app.audioCtx = new Ctx();
      const osc = app.audioCtx.createOscillator();
      const gain = app.audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.value = gainVal;
      osc.connect(gain);
      gain.connect(app.audioCtx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, app.audioCtx.currentTime + duration);
      osc.stop(app.audioCtx.currentTime + duration);
    } catch {}
  }

  function playMoveSound(room) {
    const moves = room.state.moves || [];
    const last = moves[moves.length - 1];
    if (!last) return;
    if (room.state.status !== "active") {
      playTone(523, 0.14, "triangle", 0.1);
      setTimeout(() => playTone(659, 0.22, "triangle", 0.1), 110);
    } else if (room.state.in_check) {
      playTone(740, 0.12, "square", 0.07);
    } else if (last.captured) {
      playTone(260, 0.09, "triangle", 0.12);
    } else {
      playTone(420, 0.06, "sine", 0.08);
    }
  }

  function formatClock(ms, tcSec) {
    if (!tcSec) return "∞";
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function parseTimeSelect(val) {
    const [sec, inc] = String(val || "600:0").split(":").map(Number);
    return { time_control_sec: sec || 0, increment_sec: inc || 0 };
  }

  function applyAutoFlipForRoom(room) {
    if (!app.autoFlip || !room) return;
    if (room.mode === "local") {
      // Auto-flip every turn on same-device multiplayer so active player is at bottom
      app.flipped = room.state.turn === "b";
    } else if (room.mode === "online") {
      // Automatically orient online player to their own color (Black sees Black at bottom)
      if (room.role === "b") app.flipped = true;
      else if (room.role === "w") app.flipped = false;
    } else if (room.mode === "bot") {
      app.flipped = room.role === "b";
    }
  }

  // -------------------------------------------------------------------------
  // Theme, Board Theme, Accents, Auto-Flip & Sound
  // -------------------------------------------------------------------------
  function initThemeAndAudio() {
    const savedTheme = localStorage.getItem("chess-theme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    if (themeIcon) themeIcon.textContent = savedTheme === "dark" ? "☀" : "☾";

    themeToggle?.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("chess-theme", next);
      if (themeIcon) themeIcon.textContent = next === "dark" ? "☀" : "☾";
    });

    const savedAccent = localStorage.getItem("chess-accent") || "violet";
    applyAccent(savedAccent);
    document.querySelectorAll(".accent-swatch").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = btn.dataset.accentChoice || "violet";
        applyAccent(a);
        localStorage.setItem("chess-accent", a);
      });
    });

    const savedBoardTheme = localStorage.getItem("chess-board-theme") || "plum";
    applyBoardTheme(savedBoardTheme);
    document.querySelectorAll(".board-theme-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.dataset.boardThemeChoice || "plum";
        applyBoardTheme(t);
        localStorage.setItem("chess-board-theme", t);
      });
    });

    if (autoflipCheckbox) {
      autoflipCheckbox.checked = app.autoFlip;
      autoflipCheckbox.addEventListener("change", () => {
        app.autoFlip = autoflipCheckbox.checked;
        localStorage.setItem("chess-autoflip", app.autoFlip ? "on" : "off");
        if (app.autoFlip && app.room) {
          applyAutoFlipForRoom(app.room);
          renderAll();
        }
      });
    }

    if (soundIcon) soundIcon.textContent = app.soundEnabled ? "🔊" : "🔇";
    soundToggle?.addEventListener("click", () => {
      app.soundEnabled = !app.soundEnabled;
      localStorage.setItem("chess-sound", app.soundEnabled ? "on" : "off");
      if (soundIcon) soundIcon.textContent = app.soundEnabled ? "🔊" : "🔇";
    });
  }

  function applyAccent(accent) {
    document.documentElement.setAttribute("data-accent", accent);
    document.querySelectorAll(".accent-swatch").forEach((b) => {
      b.classList.toggle("active", b.dataset.accentChoice === accent);
    });
  }

  function applyBoardTheme(theme) {
    if (boardShell) boardShell.setAttribute("data-board-theme", theme);
    document.querySelectorAll(".board-theme-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.boardThemeChoice === theme);
    });
  }

  // -------------------------------------------------------------------------
  // Lobby Tabs & Room Creation / Joining
  // -------------------------------------------------------------------------
  document.querySelectorAll(".mode-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const mode = tab.dataset.mode;
      document.querySelectorAll(".mode-tab").forEach((t) => t.classList.toggle("active", t === tab));
      ["online", "bot", "local"].forEach((m) => {
        document.getElementById(`panel-${m}`)?.classList.toggle("hidden", m !== mode);
      });
    });
  });

  async function createRoom(payload) {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not create room.");
      return;
    }
    enterRoom(data.code, data.token, data.role, data.room);
  }

  async function joinRoom(code, name = "Player 2") {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    const savedToken = localStorage.getItem(`chess-token-${clean}`) || "";
    const res = await fetch(`/api/rooms/${encodeURIComponent(clean)}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, token: savedToken }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Room not found.");
      return;
    }
    enterRoom(data.code, data.token, data.role, data.room);
  }

  function enterRoom(code, token, role, room) {
    app.code = code;
    app.token = token || "";
    app.role = role;
    app.room = room;
    app.selectedSq = null;
    app.premove = null;
    app.premoveSelectedSq = null;
    app.hintSquares = [];
    app.markedSquares.clear();
    app.replayIndex = null;
    app.recordedFinishKey = "";
    app.lastSyncTs = Date.now();
    app.lastMoveCount = room.move_count;
    applyAutoFlipForRoom(room);

    if (token) {
      localStorage.setItem(`chess-token-${code}`, token);
    }

    const url = new URL(window.location.href);
    url.searchParams.set("room", code);
    window.history.replaceState({}, "", url.toString());

    lobbyView.classList.add("hidden");
    gameView.classList.remove("hidden");
    lobbyBtn.classList.remove("hidden");

    renderAll();
    startTimers();
    maybeScheduleBotMove();
  }

  function leaveToLobby() {
    stopTimers();
    app.code = null;
    app.room = null;
    app.selectedSq = null;
    app.replayIndex = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", url.toString());
    gameView.classList.add("hidden");
    lobbyView.classList.remove("hidden");
    lobbyBtn.classList.add("hidden");
    renderStats();
  }

  document.getElementById("create-online-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const tc = parseTimeSelect(document.getElementById("online-time").value);
    createRoom({
      mode: "online",
      name: document.getElementById("online-name").value.trim(),
      color: document.getElementById("online-color").value,
      ...tc,
    });
  });

  document.getElementById("join-room-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = document.getElementById("join-code-input").value.trim();
    const name = document.getElementById("online-name").value.trim() || "Player 2";
    joinRoom(code, name);
  });

  document.getElementById("create-bot-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const tc = parseTimeSelect(document.getElementById("bot-time").value);
    createRoom({
      mode: "bot",
      name: document.getElementById("bot-player-name").value.trim(),
      difficulty: document.getElementById("bot-difficulty").value,
      color: document.getElementById("bot-color").value,
      ...tc,
    });
  });

  document.getElementById("create-local-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const tc = parseTimeSelect(document.getElementById("local-time").value);
    createRoom({
      mode: "local",
      name: document.getElementById("local-white").value.trim(),
      opponent_name: document.getElementById("local-black").value.trim(),
      ...tc,
    });
  });

  lobbyBtn?.addEventListener("click", leaveToLobby);

  // -------------------------------------------------------------------------
  // Polling & Clocks
  // -------------------------------------------------------------------------
  function stopTimers() {
    if (app.pollTimer) clearInterval(app.pollTimer);
    if (app.clockTimer) clearInterval(app.clockTimer);
    if (app.botTimer) clearTimeout(app.botTimer);
    if (app.flipTimer) clearTimeout(app.flipTimer);
    app.pollTimer = null;
    app.clockTimer = null;
    app.botTimer = null;
    app.flipTimer = null;
    app.botThinking = false;
  }

  function animatePieceSlide(fromSq, toSq, pieceCode) {
    return new Promise((resolve) => {
      const fromEl = boardEl?.querySelector(`[data-sq="${fromSq}"]`);
      const toEl = boardEl?.querySelector(`[data-sq="${toSq}"]`);
      if (!fromEl || !toEl || !pieceCode) {
        resolve();
        return;
      }

      const fromRect = fromEl.getBoundingClientRect();
      const toRect = toEl.getBoundingClientRect();
      const origPiece = fromEl.querySelector(".piece");
      if (origPiece) origPiece.style.visibility = "hidden";

      const ghost = document.createElement("div");
      ghost.className = `floating-piece ${pieceCode[0] === "w" ? "white-piece" : "black-piece"}`;
      ghost.textContent = PIECE_GLYPHS[pieceCode] || "";
      ghost.style.left = `${fromRect.left}px`;
      ghost.style.top = `${fromRect.top}px`;
      ghost.style.width = `${fromRect.width}px`;
      ghost.style.height = `${fromRect.height}px`;
      ghost.style.color = pieceCode[0] === "w" ? "#ffffff" : "#17161c";
      ghost.style.textShadow =
        pieceCode[0] === "w"
          ? "0 1px 2px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.9)"
          : "0 1px 1px rgba(255,255,255,0.35)";
      document.body.appendChild(ghost);

      // Trigger smooth slide on next frame
      requestAnimationFrame(() => {
        const dx = toRect.left - fromRect.left;
        const dy = toRect.top - fromRect.top;
        ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      });

      setTimeout(() => {
        ghost.remove();
        resolve();
      }, 230);
    });
  }

  function scheduleDelayedPassAndPlayFlip(room) {
    if (!app.autoFlip || !room || room.mode !== "local" || room.state.status !== "active") return;
    if (app.flipTimer) clearTimeout(app.flipTimer);
    const desiredFlip = room.state.turn === "b";
    if (app.flipped === desiredFlip) return;

    app.flipTimer = setTimeout(() => {
      app.flipTimer = null;
      if (!app.room || app.room.mode !== "local") return;
      boardShell?.classList.add("board-flipping");
      setTimeout(() => {
        app.flipped = desiredFlip;
        renderAll();
        requestAnimationFrame(() => {
          boardShell?.classList.remove("board-flipping");
        });
      }, 150);
    }, 460);
  }

  function isBotTurn(room) {
    if (!room || room.mode !== "bot" || room.state.status !== "active") return false;
    return room.role !== room.state.turn && (room.role === "w" || room.role === "b");
  }

  function maybeScheduleBotMove() {
    if (app.botTimer) {
      clearTimeout(app.botTimer);
      app.botTimer = null;
    }
    if (!isBotTurn(app.room)) {
      app.botThinking = false;
      return;
    }

    app.botThinking = true;
    renderSidebar();

    // Realistic human-like think delay (bot's clock ticks down during this!)
    const diff = app.room.bot_difficulty || "medium";
    const [minMs, maxMs] =
      diff === "easy" ? [750, 1450] : diff === "hard" ? [1200, 2400] : [950, 1900];
    let delay = Math.floor(minMs + Math.random() * (maxMs - minMs));

    // Don't intentionally flag itself if very low on time
    const botColor = app.room.state.turn;
    const botRem = botColor === "w" ? app.room.white_time_ms : app.room.black_time_ms;
    if (app.room.time_control_sec > 0 && botRem > 0) {
      delay = Math.min(delay, Math.max(350, Math.floor(botRem * 0.35)));
    }

    const activeCode = app.code;
    app.botTimer = setTimeout(async () => {
      app.botTimer = null;
      if (app.code !== activeCode || !isBotTurn(app.room)) {
        app.botThinking = false;
        return;
      }
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/bot-move`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: app.token }),
        });
        const data = await res.json();
        if (res.ok && app.code === activeCode) {
          app.room = data.room;
          app.lastSyncTs = Date.now();
          app.lastMoveCount = data.room.move_count;
          app.botThinking = false;
          playMoveSound(data.room);
          recordMatchResultIfFinished(data.room);
          renderAll();
          tryExecutePremove();
        }
      } catch {
        app.botThinking = false;
      }
    }, delay);
  }

  function startTimers() {
    stopTimers();
    if (app.room?.mode === "online") {
      app.pollTimer = setInterval(pollRoom, 850);
    }
    app.clockTimer = setInterval(renderClocks, 250);
  }

  async function pollRoom() {
    if (!app.code) return;
    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(app.code)}?token=${encodeURIComponent(app.token)}`
      );
      if (res.status === 404) {
        showToast("Room expired — returning to Lobby.");
        leaveToLobby();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      const prevCount = app.lastMoveCount;
      const prevJoined = app.room?.white_joined && app.room?.black_joined;
      app.room = data.room;
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;

      if (data.room.move_count !== prevCount) {
        app.selectedSq = null;
        app.premoveSelectedSq = null;
        app.hintSquares = [];
        app.replayIndex = null;
        applyAutoFlipForRoom(data.room);
        playMoveSound(data.room);
      }
      if (!prevJoined && data.room.white_joined && data.room.black_joined) {
        showToast("Opponent joined! Game on ♟");
      }
      recordMatchResultIfFinished(data.room);
      renderAll();
      tryExecutePremove();
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------
  function renderAll() {
    if (!app.room) return;
    renderEvalBar();
    renderBoard();
    renderPlayerBars();
    renderClocks();
    renderSidebar();
    renderChat();
  }

  function renderEvalBar() {
    if (!evalBarFill || !evalLabel || !app.room) return;
    const cp = Number(app.room.eval_cp || 0);
    let whitePct = 50;
    let label = "0.0";
    if (Math.abs(cp) >= 90000) {
      whitePct = cp > 0 ? 98 : 2;
      label = cp > 0 ? "+M" : "-M";
    } else {
      const pawns = cp / 100;
      const clamped = Math.max(-8, Math.min(8, pawns));
      whitePct = Math.round(50 + (clamped / 8) * 45);
      label = `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
    }
    evalBarFill.style.height = `${whitePct}%`;
    evalLabel.textContent = label;
  }

  function activeBoardMatrix() {
    const state = app.room.state;
    const history = state.history_boards || [];
    if (app.replayIndex !== null && history[app.replayIndex]) {
      return history[app.replayIndex];
    }
    return state.board;
  }

  function isViewingLive() {
    return app.replayIndex === null;
  }

  function renderBoard() {
    const room = app.room;
    const state = room.state;
    const board = activeBoardMatrix();
    const live = isViewingLive();
    const legalTargets = live && app.selectedSq ? room.legal_moves[app.selectedSq] || [] : [];
    const lastMove = live
      ? state.last_move
      : app.replayIndex > 0
        ? state.moves[app.replayIndex - 1]
        : null;

    let checkSq = null;
    if (live && state.in_check) {
      const kingCode = `${state.turn}K`;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (board[r][c] === kingCode) {
            checkSq = `${FILES[c]}${8 - r}`;
          }
        }
      }
    }

    const rows = app.flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    const cols = app.flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

    boardEl.innerHTML = "";
    rows.forEach((r, rIdx) => {
      cols.forEach((c, cIdx) => {
        const sqName = `${FILES[c]}${8 - r}`;
        const piece = board[r][c];
        const isLight = (r + c) % 2 === 0;
        const sq = document.createElement("div");
        sq.className = `square ${isLight ? "light" : "dark"}`;
        sq.dataset.sq = sqName;

        if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) {
          sq.classList.add("last-move");
        }
        if (live && (app.selectedSq === sqName || app.premoveSelectedSq === sqName)) {
          sq.classList.add("selected");
        }
        if (live && app.premove && (app.premove.from === sqName || app.premove.to === sqName)) {
          sq.classList.add("premove-sq");
        }
        if (checkSq === sqName) {
          sq.classList.add("in-check");
        }
        if (live && app.hintSquares.includes(sqName)) {
          sq.classList.add("hint-sq");
        }
        if (app.markedSquares.has(sqName)) {
          sq.classList.add("marked-sq");
        }
        if (legalTargets.includes(sqName)) {
          sq.classList.add(piece ? "legal-capture" : "legal-dot");
        }

        if (cIdx === 0) {
          const rk = document.createElement("span");
          rk.className = "coord-rank";
          rk.textContent = String(8 - r);
          sq.appendChild(rk);
        }
        if (rIdx === 7) {
          const fl = document.createElement("span");
          fl.className = "coord-file";
          fl.textContent = FILES[c];
          sq.appendChild(fl);
        }

        if (piece) {
          const pEl = document.createElement("span");
          pEl.className = `piece ${piece[0] === "w" ? "white-piece" : "black-piece"}`;
          pEl.textContent = PIECE_GLYPHS[piece] || "";
          sq.appendChild(pEl);

          const canDragOwn =
            live &&
            ((room.can_move && room.legal_moves[sqName]?.length) ||
              (canPremoveNow() && piece[0] === room.role));

          if (canDragOwn) {
            sq.draggable = true;
            sq.addEventListener("dragstart", (e) => {
              if (room.can_move) app.selectedSq = sqName;
              else app.premoveSelectedSq = sqName;
              e.dataTransfer.setData("text/plain", sqName);
            });
          }
        }

        sq.addEventListener("dragover", (e) => e.preventDefault());
        sq.addEventListener("drop", (e) => {
          e.preventDefault();
          const fromSq = e.dataTransfer.getData("text/plain");
          if (fromSq && fromSq !== sqName) {
            if (room.can_move) {
              attemptMove(fromSq, sqName);
            } else if (canPremoveNow()) {
              queuePremove(fromSq, sqName);
            }
          }
        });

        sq.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          if (app.premove || app.premoveSelectedSq) {
            app.premove = null;
            app.premoveSelectedSq = null;
            showToast("Premove cancelled.");
            renderBoard();
            return;
          }
          if (app.markedSquares.has(sqName)) app.markedSquares.delete(sqName);
          else app.markedSquares.add(sqName);
          renderBoard();
        });

        sq.addEventListener("click", () => handleSquareClick(sqName));
        boardEl.appendChild(sq);
      });
    });
  }

  function materialScore(capturedList) {
    return (capturedList || []).reduce((sum, p) => sum + (PIECE_VALUES[p[1]] || 0), 0);
  }

  function renderPlayerBars() {
    const room = app.room;
    const state = room.state;
    const topColor = app.flipped ? "w" : "b";
    const bottomColor = app.flipped ? "b" : "w";

    const wScore = materialScore(state.captured.w);
    const bScore = materialScore(state.captured.b);

    const setupBar = (color, barEl, dotEl, nameEl, capEl) => {
      dotEl.className = `player-dot ${color === "w" ? "white" : "black"}`;
      nameEl.textContent = color === "w" ? room.white_name : room.black_name;
      barEl.classList.toggle("active-turn", state.status === "active" && state.turn === color);
      const caps = (state.captured[color] || []).map((p) => PIECE_GLYPHS[p] || "").join("");
      const adv = color === "w" ? wScore - bScore : bScore - wScore;
      capEl.textContent = adv > 0 ? `${caps} +${adv}` : caps;
    };

    setupBar(topColor, topPlayerBar, topColorDot, topPlayerName, topCaptured);
    setupBar(bottomColor, bottomPlayerBar, bottomColorDot, bottomPlayerName, bottomCaptured);
  }

  function renderClocks() {
    if (!app.room) return;
    const room = app.room;
    const state = room.state;
    const tc = room.time_control_sec;
    const elapsed =
      tc > 0 && state.status === "active" && room.move_count > 0
        ? Date.now() - app.lastSyncTs
        : 0;

    const wMs = Math.max(0, room.white_time_ms - (state.turn === "w" ? elapsed : 0));
    const bMs = Math.max(0, room.black_time_ms - (state.turn === "b" ? elapsed : 0));

    const topMs = app.flipped ? wMs : bMs;
    const bottomMs = app.flipped ? bMs : wMs;

    topClock.textContent = formatClock(topMs, tc);
    bottomClock.textContent = formatClock(bottomMs, tc);
    topClock.classList.toggle("low-time", tc > 0 && topMs < 30000);
    bottomClock.classList.toggle("low-time", tc > 0 && bottomMs < 30000);

    // If a clock hits 0 locally while active, sync with server immediately to trigger timeout modal
    if (tc > 0 && state.status === "active" && room.move_count > 0 && (wMs === 0 || bMs === 0)) {
      if (!app._timeoutSyncing) {
        app._timeoutSyncing = true;
        pollRoom().finally(() => {
          app._timeoutSyncing = false;
        });
      }
    }
  }

  function renderSidebar() {
    const room = app.room;
    const state = room.state;

    roomShareCard.classList.toggle("hidden", room.mode !== "online");
    displayRoomCode.textContent = room.code;
    const roleMap = {
      w: "You are playing as White",
      b: "You are playing as Black",
      spectator: "Spectator Mode",
      both: "Pass & Play (Auto-Flip Ready)",
    };
    roomRoleHint.textContent = roleMap[room.role] || "";

    let banner = "";
    if (!isViewingLive()) {
      banner = `Reviewing move ${app.replayIndex} of ${room.move_count} (click ⏭ for live)`;
    } else if (room.mode === "online" && !(room.white_joined && room.black_joined)) {
      banner = "Waiting for opponent to join — share the room link!";
    } else if (state.status === "active") {
      if (app.botThinking && isBotTurn(room)) {
        banner = "🤖 PK Bot is thinking...";
      } else {
        const turnLabel = state.turn === "w" ? "White" : "Black";
        banner = state.in_check ? `${turnLabel} to move — CHECK!` : `${turnLabel} to move`;
      }
    } else if (state.status === "checkmate") {
      banner = `Checkmate! ${state.winner === "w" ? "White" : "Black"} wins 🏆`;
    } else if (state.status === "stalemate") {
      banner = "Draw by Stalemate";
    } else if (state.status === "draw_50") {
      banner = "Draw (50-move rule)";
    } else if (state.status === "draw_material") {
      banner = "Draw (Insufficient material)";
    } else if (state.status === "draw_agreed") {
      banner = "Draw by Agreement";
    } else if (state.status === "resigned") {
      banner = `${state.winner === "w" ? "White" : "Black"} wins by Resignation`;
    } else if (state.status === "timeout") {
      banner = `${state.winner === "w" ? "White" : "Black"} wins on Time ⏱`;
    }
    statusBanner.textContent = banner;
    if (openingNameEl) openingNameEl.textContent = `📖 ${room.opening || "Starting Position"}`;

    const incomingDraw =
      room.mode === "online" &&
      state.status === "active" &&
      room.draw_offer_by &&
      room.draw_offer_by !== room.role &&
      room.role !== "spectator";
    drawOfferBanner.classList.toggle("hidden", !incomingDraw);

    const isFinished = state.status !== "active";
    rematchBtn.classList.toggle("hidden", !isFinished || room.role === "spectator");
    resignBtn.classList.toggle("hidden", isFinished || room.role === "spectator");
    offerDrawBtn.classList.toggle("hidden", isFinished || room.role === "spectator" || room.mode === "bot");
    undoBtn.classList.toggle("hidden", room.mode === "online" || room.move_count === 0);
    hintBtn.classList.toggle("hidden", isFinished || !room.can_move);

    // Move History with clickable plies
    const moves = state.moves || [];
    moveCountLabel.textContent = `${moves.length} move${moves.length === 1 ? "" : "s"}`;
    const activePly = app.replayIndex === null ? moves.length : app.replayIndex;
    let html = "";
    for (let i = 0; i < moves.length; i += 2) {
      const num = Math.floor(i / 2) + 1;
      const wPly = i + 1;
      const bPly = i + 2;
      const wSan = moves[i]?.san || "";
      const bSan = moves[i + 1]?.san || "";
      html += `
        <div class="move-row">
          <span class="muted">${num}.</span>
          <span class="move-ply ${activePly === wPly ? "active-ply" : ""}" data-ply="${wPly}">${escapeHtml(wSan)}</span>
          ${bSan ? `<span class="move-ply ${activePly === bPly ? "active-ply" : ""}" data-ply="${bPly}">${escapeHtml(bSan)}</span>` : "<span></span>"}
        </div>
      `;
    }
    movesList.innerHTML = html || `<div class="muted" style="padding:0.5rem 0;">No moves played yet.</div>`;
    if (isViewingLive()) movesList.scrollTop = movesList.scrollHeight;
  }

  function renderChat() {
    if (!chatMessagesEl || !app.room) return;
    const msgs = app.room.chat || [];
    if (!msgs.length) {
      chatMessagesEl.innerHTML = `<div class="muted" style="font-size:0.78rem;">Say hello or tap a quick emote below.</div>`;
      return;
    }
    chatMessagesEl.innerHTML = msgs
      .map(
        (m) => `
      <div class="chat-msg">
        <span class="chat-msg-meta">${escapeHtml(m.sender)} (${escapeHtml(m.ts)}):</span>
        <span>${escapeHtml(m.text)}</span>
      </div>
    `
      )
      .join("");
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Premoves (Online & Bot Mode)
  // -------------------------------------------------------------------------
  function canPremoveNow() {
    const room = app.room;
    if (!room || !isViewingLive()) return false;
    if (room.state.status !== "active") return false;
    if (room.mode === "local") return false;
    if (room.role !== "w" && room.role !== "b") return false;
    if (room.mode === "online" && !(room.white_joined && room.black_joined)) return false;
    return room.state.turn !== room.role;
  }

  function queuePremove(fromSq, toSq) {
    if (!canPremoveNow() || fromSq === toSq) return;
    const fc = FILES.indexOf(fromSq[0]);
    const fr = 8 - Number(fromSq[1]);
    const piece = app.room.state.board[fr]?.[fc];
    if (!piece || piece[0] !== app.room.role) return;
    app.premove = { from: fromSq, to: toSq };
    app.premoveSelectedSq = null;
    showToast(`Premove queued: ${fromSq} → ${toSq} (right-click to cancel)`);
    renderBoard();
  }

  function tryExecutePremove() {
    if (!app.premove || !app.room || !app.room.can_move || !isViewingLive()) return;
    const { from, to } = app.premove;
    app.premove = null;
    app.premoveSelectedSq = null;
    const legalTargets = app.room.legal_moves[from] || [];
    if (legalTargets.includes(to)) {
      sendMove(from, to, "Q");
    } else {
      renderBoard();
    }
  }

  // -------------------------------------------------------------------------
  // Move Interaction & Pawn Promotion
  // -------------------------------------------------------------------------
  function handleSquareClick(sqName) {
    if (app.markedSquares.size) {
      app.markedSquares.clear();
    }
    if (!isViewingLive()) {
      app.replayIndex = null;
      renderAll();
      return;
    }

    const room = app.room;
    if (!room) return;

    // Premove flow when waiting for opponent / bot
    if (!room.can_move) {
      if (canPremoveNow()) {
        const c = FILES.indexOf(sqName[0]);
        const r = 8 - Number(sqName[1]);
        const piece = room.state.board[r]?.[c];
        if (app.premoveSelectedSq) {
          if (app.premoveSelectedSq === sqName) {
            app.premoveSelectedSq = null;
            app.premove = null;
          } else {
            queuePremove(app.premoveSelectedSq, sqName);
            return;
          }
        } else if (piece && piece[0] === room.role) {
          app.premoveSelectedSq = sqName;
        } else {
          app.premove = null;
          app.premoveSelectedSq = null;
        }
      }
      renderBoard();
      return;
    }

    if (app.selectedSq) {
      if (app.selectedSq === sqName) {
        app.selectedSq = null;
        renderBoard();
        return;
      }
      const targets = room.legal_moves[app.selectedSq] || [];
      if (targets.includes(sqName)) {
        attemptMove(app.selectedSq, sqName);
        return;
      }
    }

    if (room.legal_moves[sqName]?.length) {
      app.selectedSq = sqName;
      renderBoard();
    } else {
      app.selectedSq = null;
      renderBoard();
    }
  }

  function attemptMove(fromSq, toSq) {
    const room = app.room;
    if (!room || !room.can_move || !isViewingLive()) return;
    const targets = room.legal_moves[fromSq] || [];
    if (!targets.includes(toSq)) return;

    const fc = FILES.indexOf(fromSq[0]);
    const fr = 8 - Number(fromSq[1]);
    const tr = 8 - Number(toSq[1]);
    const piece = room.state.board[fr][fc];
    if (piece && piece[1] === "P" && (tr === 0 || tr === 7)) {
      openPromotionModal(piece[0], fromSq, toSq);
      return;
    }
    sendMove(fromSq, toSq, "Q");
  }

  function openPromotionModal(color, fromSq, toSq) {
    app.pendingPromo = { fromSq, toSq };
    promoGrid.innerHTML = ["Q", "R", "B", "N"]
      .map(
        (k) =>
          `<button type="button" class="promo-btn" data-promo="${k}">${PIECE_GLYPHS[`${color}${k}`]}</button>`
      )
      .join("");
    promoModal.classList.remove("hidden");
  }

  promoGrid?.addEventListener("click", (e) => {
    const btn = e.target.closest(".promo-btn");
    if (!btn || !app.pendingPromo) return;
    const { fromSq, toSq } = app.pendingPromo;
    app.pendingPromo = null;
    promoModal.classList.add("hidden");
    sendMove(fromSq, toSq, btn.dataset.promo);
  });

  async function restoreRoomOnServer() {
    if (!app.code || !app.room) return false;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: app.token, room: app.room }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function sendMove(fromSq, toSq, promotion = "Q", retried = false) {
    const fc = FILES.indexOf(fromSq[0]);
    const fr = 8 - Number(fromSq[1]);
    const movingPiece = app.room?.state?.board?.[fr]?.[fc] || "";

    app.selectedSq = null;
    app.premove = null;
    app.premoveSelectedSq = null;
    app.hintSquares = [];
    app.replayIndex = null;
    try {
      const [res] = await Promise.all([
        fetch(`/api/rooms/${encodeURIComponent(app.code)}/move`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: app.token, from: fromSq, to: toSq, promotion }),
        }),
        retried ? Promise.resolve() : animatePieceSlide(fromSq, toSq, movingPiece),
      ]);
      if (res.status === 404 && !retried && app.room) {
        const restored = await restoreRoomOnServer();
        if (restored) {
          return sendMove(fromSq, toSq, promotion, true);
        }
        showToast("Room expired — please start a new game.");
        leaveToLobby();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Invalid move.");
        renderBoard();
        return;
      }
      app.room = data.room;
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;
      playMoveSound(data.room);
      recordMatchResultIfFinished(data.room);
      if (data.room.mode === "local") {
        // Render landed piece first, then smoothly flip for the next player
        renderAll();
        scheduleDelayedPassAndPlayFlip(data.room);
      } else {
        applyAutoFlipForRoom(data.room);
        renderAll();
      }
      maybeScheduleBotMove();
    } catch {
      showToast("Network error sending move.");
    }
  }

  // -------------------------------------------------------------------------
  // Replay, Export, Hint, Undo, Chat & Controls
  // -------------------------------------------------------------------------
  function setReplay(idx) {
    if (!app.room) return;
    const total = app.room.move_count;
    if (idx >= total) {
      app.replayIndex = null;
    } else {
      app.replayIndex = Math.max(0, idx);
    }
    app.selectedSq = null;
    renderAll();
  }

  movesList?.addEventListener("click", (e) => {
    const plyEl = e.target.closest(".move-ply");
    if (plyEl) setReplay(Number(plyEl.dataset.ply));
  });

  replayStartBtn?.addEventListener("click", () => setReplay(0));
  replayLiveBtn?.addEventListener("click", () => setReplay(app.room?.move_count || 0));
  replayPrevBtn?.addEventListener("click", () => {
    const cur = app.replayIndex === null ? (app.room?.move_count || 0) : app.replayIndex;
    setReplay(cur - 1);
  });
  replayNextBtn?.addEventListener("click", () => {
    const cur = app.replayIndex === null ? (app.room?.move_count || 0) : app.replayIndex;
    setReplay(cur + 1);
  });

  gameoverCloseBtn?.addEventListener("click", closeGameOverModal);
  gameoverReviewBtn?.addEventListener("click", closeGameOverModal);
  gameoverModal?.addEventListener("click", (e) => {
    if (e.target === gameoverModal) closeGameOverModal();
  });
  gameoverLobbyBtn?.addEventListener("click", () => {
    closeGameOverModal();
    leaveToLobby();
  });
  gameoverRematchBtn?.addEventListener("click", () => {
    closeGameOverModal();
    rematchBtn?.click();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && gameoverModal && !gameoverModal.classList.contains("hidden")) {
      closeGameOverModal();
      return;
    }
    if (!app.room || document.activeElement?.tagName === "INPUT") return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      replayPrevBtn?.click();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      replayNextBtn?.click();
    }
  });

  copyPgnBtn?.addEventListener("click", () => {
    if (app.room?.pgn) copyText(app.room.pgn, "Copied PGN to clipboard!");
  });
  copyFenBtn?.addEventListener("click", () => {
    if (app.room?.fen) copyText(app.room.fen, "Copied FEN to clipboard!");
  });

  hintBtn?.addEventListener("click", async () => {
    if (!app.code) return;
    hintBtn.disabled = true;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/hint`, { method: "POST" });
      const data = await res.json();
      if (res.ok && data.hint) {
        app.replayIndex = null;
        app.hintSquares = [data.hint.from, data.hint.to];
        showToast(`Hint: ${data.hint.from} → ${data.hint.to}`);
        renderBoard();
      }
    } finally {
      hintBtn.disabled = false;
    }
  });

  undoBtn?.addEventListener("click", async () => {
    if (!app.code) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      app.replayIndex = null;
      app.hintSquares = [];
      app.lastMoveCount = data.room.move_count;
      applyAutoFlipForRoom(data.room);
      showToast("Move undone.");
      renderAll();
    }
  });

  async function sendChat(text) {
    if (!app.code || !text.trim()) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token, text: text.trim() }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      renderChat();
    }
  }

  chatForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = chatInput.value;
    if (!val.trim()) return;
    chatInput.value = "";
    sendChat(val);
  });

  document.querySelectorAll(".emote-btn").forEach((btn) => {
    btn.addEventListener("click", () => sendChat(btn.dataset.emote || ""));
  });

  copyInviteBtn?.addEventListener("click", () => {
    const inviteUrl = `${window.location.origin}/?room=${app.code}`;
    copyText(inviteUrl, `Copied invite link for room ${app.code}!`);
  });

  flipBoardBtn?.addEventListener("click", () => {
    app.flipped = !app.flipped;
    renderAll();
  });

  resignBtn?.addEventListener("click", async () => {
    if (!confirm("Resign this game?")) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/resign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      recordMatchResultIfFinished(data.room);
      renderAll();
    }
  });

  offerDrawBtn?.addEventListener("click", async () => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/draw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token, action: "offer" }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      showToast(app.room.mode === "local" ? "Draw agreed." : "Draw offer sent.");
      recordMatchResultIfFinished(data.room);
      renderAll();
    }
  });

  acceptDrawBtn?.addEventListener("click", async () => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/draw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token, action: "accept" }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      recordMatchResultIfFinished(data.room);
      renderAll();
    }
  });

  declineDrawBtn?.addEventListener("click", async () => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/draw`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token, action: "decline" }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      renderAll();
    }
  });

  rematchBtn?.addEventListener("click", async () => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/rematch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: app.token }),
    });
    const data = await res.json();
    if (res.ok) {
      app.room = data.room;
      app.replayIndex = null;
      app.hintSquares = [];
      app.recordedFinishKey = "";
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;
      applyAutoFlipForRoom(data.room);
      showToast("Rematch started!");
      renderAll();
      maybeScheduleBotMove();
    }
  });

  // Init
  initThemeAndAudio();
  renderStats();
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room");
  if (urlRoom) {
    joinRoom(urlRoom, "Guest");
  }
})();
