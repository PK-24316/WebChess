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
    selectedSq: null,
    pendingPromo: null,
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
  const boardEl = document.getElementById("chessboard");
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
  const drawOfferBanner = document.getElementById("draw-offer-banner");
  const acceptDrawBtn = document.getElementById("accept-draw-btn");
  const declineDrawBtn = document.getElementById("decline-draw-btn");
  const movesList = document.getElementById("moves-list");
  const moveCountLabel = document.getElementById("move-count-label");
  const flipBoardBtn = document.getElementById("flip-board-btn");
  const offerDrawBtn = document.getElementById("offer-draw-btn");
  const resignBtn = document.getElementById("resign-btn");
  const rematchBtn = document.getElementById("rematch-btn");
  const promoModal = document.getElementById("promo-modal");
  const promoGrid = document.getElementById("promo-grid");
  const toastContainer = document.getElementById("toast-container");
  const themeToggle = document.getElementById("theme-toggle");
  const themeIcon = document.getElementById("theme-icon");
  const soundToggle = document.getElementById("sound-toggle");
  const soundIcon = document.getElementById("sound-icon");

  // -------------------------------------------------------------------------
  // Utilities & Sound
  // -------------------------------------------------------------------------
  function showToast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 3200);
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

  // -------------------------------------------------------------------------
  // Theme, Accents & Sound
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
    app.flipped = role === "b";
    app.lastSyncTs = Date.now();
    app.lastMoveCount = room.move_count;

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
  }

  function leaveToLobby() {
    stopTimers();
    app.code = null;
    app.room = null;
    app.selectedSq = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", url.toString());
    gameView.classList.add("hidden");
    lobbyView.classList.remove("hidden");
    lobbyBtn.classList.add("hidden");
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
    app.pollTimer = null;
    app.clockTimer = null;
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
      if (!res.ok) return;
      const data = await res.json();
      const prevCount = app.lastMoveCount;
      const prevJoined = app.room?.white_joined && app.room?.black_joined;
      app.room = data.room;
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;

      if (data.room.move_count !== prevCount) {
        app.selectedSq = null;
        playMoveSound(data.room);
      }
      if (!prevJoined && data.room.white_joined && data.room.black_joined) {
        showToast("Opponent joined! Game on ♟");
      }
      renderAll();
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------
  function renderAll() {
    if (!app.room) return;
    renderBoard();
    renderPlayerBars();
    renderClocks();
    renderSidebar();
  }

  function renderBoard() {
    const room = app.room;
    const state = room.state;
    const legalTargets = app.selectedSq ? room.legal_moves[app.selectedSq] || [] : [];
    const lastMove = state.last_move;

    // Find king square if in check
    let checkSq = null;
    if (state.in_check) {
      const kingCode = `${state.turn}K`;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (state.board[r][c] === kingCode) {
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
        const piece = state.board[r][c];
        const isLight = (r + c) % 2 === 0;
        const sq = document.createElement("div");
        sq.className = `square ${isLight ? "light" : "dark"}`;
        sq.dataset.sq = sqName;

        if (lastMove && (lastMove.from === sqName || lastMove.to === sqName)) {
          sq.classList.add("last-move");
        }
        if (app.selectedSq === sqName) {
          sq.classList.add("selected");
        }
        if (checkSq === sqName) {
          sq.classList.add("in-check");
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

          if (room.can_move && room.legal_moves[sqName]?.length) {
            sq.draggable = true;
            sq.addEventListener("dragstart", (e) => {
              app.selectedSq = sqName;
              e.dataTransfer.setData("text/plain", sqName);
            });
          }
        }

        sq.addEventListener("dragover", (e) => e.preventDefault());
        sq.addEventListener("drop", (e) => {
          e.preventDefault();
          const fromSq = e.dataTransfer.getData("text/plain");
          if (fromSq && fromSq !== sqName) {
            attemptMove(fromSq, sqName);
          }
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
  }

  function renderSidebar() {
    const room = app.room;
    const state = room.state;

    // Room invite box
    roomShareCard.classList.toggle("hidden", room.mode !== "online");
    displayRoomCode.textContent = room.code;
    const roleMap = {
      w: "You are playing as White",
      b: "You are playing as Black",
      spectator: "Spectator Mode",
      both: "Pass & Play (Same Device)",
    };
    roomRoleHint.textContent = roleMap[room.role] || "";

    // Status Banner
    let banner = "";
    if (room.mode === "online" && !(room.white_joined && room.black_joined)) {
      banner = "Waiting for opponent to join — share the room link!";
    } else if (state.status === "active") {
      const turnLabel = state.turn === "w" ? "White" : "Black";
      banner = state.in_check ? `${turnLabel} to move — CHECK!` : `${turnLabel} to move`;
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

    // Draw offer banner
    const incomingDraw =
      room.mode === "online" &&
      state.status === "active" &&
      room.draw_offer_by &&
      room.draw_offer_by !== room.role &&
      room.role !== "spectator";
    drawOfferBanner.classList.toggle("hidden", !incomingDraw);

    // Controls visibility
    const isFinished = state.status !== "active";
    rematchBtn.classList.toggle("hidden", !isFinished || room.role === "spectator");
    resignBtn.classList.toggle("hidden", isFinished || room.role === "spectator");
    offerDrawBtn.classList.toggle("hidden", isFinished || room.role === "spectator" || room.mode === "bot");

    // Move History
    const moves = state.moves || [];
    moveCountLabel.textContent = `${moves.length} move${moves.length === 1 ? "" : "s"}`;
    let html = "";
    for (let i = 0; i < moves.length; i += 2) {
      const num = Math.floor(i / 2) + 1;
      const wSan = moves[i]?.san || "";
      const bSan = moves[i + 1]?.san || "";
      html += `<div class="move-row"><span class="muted">${num}.</span><span>${wSan}</span><span>${bSan}</span></div>`;
    }
    movesList.innerHTML = html || `<div class="muted" style="padding:0.5rem 0;">No moves played yet.</div>`;
    movesList.scrollTop = movesList.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Move Interaction & Pawn Promotion
  // -------------------------------------------------------------------------
  function handleSquareClick(sqName) {
    const room = app.room;
    if (!room || !room.can_move) return;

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
    if (!room || !room.can_move) return;
    const targets = room.legal_moves[fromSq] || [];
    if (!targets.includes(toSq)) return;

    // Check if pawn promotion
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

  async function sendMove(fromSq, toSq, promotion = "Q") {
    app.selectedSq = null;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(app.code)}/move`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: app.token, from: fromSq, to: toSq, promotion }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Invalid move.");
        return;
      }
      app.room = data.room;
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;
      playMoveSound(data.room);
      renderAll();
    } catch {
      showToast("Network error sending move.");
    }
  }

  // -------------------------------------------------------------------------
  // Sidebar Actions
  // -------------------------------------------------------------------------
  copyInviteBtn?.addEventListener("click", async () => {
    const inviteUrl = `${window.location.origin}/?room=${app.code}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      const tmp = document.createElement("textarea");
      tmp.value = inviteUrl;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand("copy");
      tmp.remove();
    }
    showToast(`Copied invite link for room ${app.code}!`);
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
      app.lastSyncTs = Date.now();
      app.lastMoveCount = data.room.move_count;
      showToast("Rematch started!");
      renderAll();
    }
  });

  // Init + Auto-join from ?room=XXXXXX
  initThemeAndAudio();
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get("room");
  if (urlRoom) {
    joinRoom(urlRoom, "Guest");
  }
})();
