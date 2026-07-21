#!/usr/bin/env bash
# Tetro Battle launcher.
#
#   ./launch.sh            start the server and open the game
#   ./launch.sh --install  add a clickable entry to the app menu + Desktop
#   ./launch.sh --stop     stop a server started earlier
#
# Double-clicking this file (or the desktop entry it installs) works too: if
# there's no terminal attached it reopens itself inside one so you can read the
# log and stop the server with Ctrl+C.

set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8090}"
URL="http://localhost:${PORT}"
PIDFILE="/tmp/tetro-server-${PORT}.pid"

# --- Colors (only when the output is a terminal) -----------------------------
if [ -t 1 ]; then
  B=$'\e[1m'; DIM=$'\e[2m'; AMBER=$'\e[38;5;214m'; RED=$'\e[31m'; GREEN=$'\e[32m'; R=$'\e[0m'
else
  B=""; DIM=""; AMBER=""; RED=""; GREEN=""; R=""
fi

banner() {
  printf '\n%s' "$AMBER"
  cat <<'ART'
  ▀█▀ █▀▀ ▀█▀ █▀█ █▀█
   █  ██▄  █  █▀▄ █▄█
ART
  printf '%s  %sNeon Arcade — Battle Server%s\n\n' "$R" "$DIM" "$R"
}

die() {
  printf '\n%s✗ %s%s\n' "$RED" "$1" "$R"
  # Keep the window readable when this was launched by a double-click.
  if [ -n "${TETRO_IN_TERM:-}" ]; then
    printf '\n%sPress Enter to close…%s' "$DIM" "$R"; read -r _
  fi
  exit 1
}

# --- Re-launch inside a terminal when double-clicked --------------------------
relaunch_in_terminal() {
  # No graphical session to open a terminal into — stay put.
  [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] || return 0
  export TETRO_IN_TERM=1
  local self="${BASH_SOURCE[0]}"
  for t in x-terminal-emulator gnome-terminal xfce4-terminal konsole kgx alacritty xterm; do
    command -v "$t" >/dev/null 2>&1 || continue
    case "$t" in
      gnome-terminal|kgx) exec "$t" -- bash "$self" ;;
      xfce4-terminal)     exec "$t" --title="Tetro Battle" -x bash "$self" ;;
      *)                  exec "$t" -e bash "$self" ;;
    esac
  done
  # No terminal emulator found — carry on headless.
}

# --- Actions ------------------------------------------------------------------
server_running() {
  curl -fsS -o /dev/null --max-time 2 "${URL}/index.html" 2>/dev/null
}

open_browser() {
  if command -v xdg-open >/dev/null 2>&1; then
    (xdg-open "$URL" >/dev/null 2>&1 &)
  elif command -v open >/dev/null 2>&1; then
    (open "$URL" >/dev/null 2>&1 &)
  fi
}

do_stop() {
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    kill "$(cat "$PIDFILE")" && rm -f "$PIDFILE"
    printf '%s✓ Server stopped.%s\n' "$GREEN" "$R"
  else
    pkill -f "node .*server/index\.js" 2>/dev/null \
      && printf '%s✓ Server stopped.%s\n' "$GREEN" "$R" \
      || printf '%sNo server was running.%s\n' "$DIM" "$R"
    rm -f "$PIDFILE"
  fi
}

do_install() {
  local apps="$HOME/.local/share/applications"
  local desktop_dir; desktop_dir="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  local entry="$apps/tetro-battle.desktop"

  mkdir -p "$apps"
  cat > "$entry" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Tetro Battle
GenericName=Tetris
Comment=Start the Tetro Battle server and play
Exec=bash "$DIR/launch.sh"
Path=$DIR
Icon=$DIR/assets/icon.svg
Terminal=true
Categories=Game;BlocksGame;
Keywords=tetris;tetro;puzzle;multiplayer;
StartupNotify=true
EOF
  chmod +x "$entry"

  if [ -d "$desktop_dir" ]; then
    cp "$entry" "$desktop_dir/tetro-battle.desktop"
    chmod +x "$desktop_dir/tetro-battle.desktop"
    # GNOME/Nautilus refuses to run desktop files it doesn't trust.
    command -v gio >/dev/null 2>&1 && \
      gio set "$desktop_dir/tetro-battle.desktop" metadata::trusted true 2>/dev/null
  fi

  command -v update-desktop-database >/dev/null 2>&1 && \
    update-desktop-database "$apps" 2>/dev/null

  printf '%s✓ Installed.%s\n\n' "$GREEN" "$R"
  printf '  App menu:  search %s"Tetro Battle"%s\n' "$B" "$R"
  [ -d "$desktop_dir" ] && printf '  Desktop:   %sTetro Battle%s icon\n' "$B" "$R"
  printf '\n  %sIf the desktop icon asks permission the first time, choose\n' "$DIM"
  printf '  "Trust and Launch" — that only needs doing once.%s\n\n' "$R"
}

# --- Argument handling ---------------------------------------------------------
case "${1:-}" in
  --install|-i) banner; do_install; exit 0 ;;
  --stop|-s)    do_stop; exit 0 ;;
  --help|-h)
    banner
    printf '  %s./launch.sh%s            start the server and open the game\n' "$B" "$R"
    printf '  %s./launch.sh --install%s  add it to the app menu and Desktop\n' "$B" "$R"
    printf '  %s./launch.sh --stop%s     stop a running server\n\n' "$B" "$R"
    printf '  %sPORT=9000 ./launch.sh%s  use a different port\n\n' "$DIM" "$R"
    exit 0 ;;
esac

# Only a double-click has neither stdin nor stdout on a terminal; redirecting
# output alone (./launch.sh > log) must not trigger a terminal window.
if [ ! -t 0 ] && [ ! -t 1 ] && [ -z "${TETRO_IN_TERM:-}" ]; then
  relaunch_in_terminal
fi

# --- Preflight ------------------------------------------------------------------
banner

command -v node >/dev/null 2>&1 || die \
"Node.js isn't installed.

  Install it with:  sudo apt install nodejs npm
  or from:          https://nodejs.org"

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge 18 ] 2>/dev/null || die \
"Node.js 18 or newer is required (found $(node -v 2>/dev/null || echo none))."

[ -f "$DIR/server/index.js" ] || die "Can't find server/index.js next to this script."

# Already up? Just open it.
if server_running; then
  printf '  %sServer already running.%s\n\n' "$GREEN" "$R"
  printf '  Play at  %s%s%s\n\n' "$B" "$URL" "$R"
  open_browser
  printf '  %sStop it with:  ./launch.sh --stop%s\n\n' "$DIM" "$R"
  [ -n "${TETRO_IN_TERM:-}" ] && { printf '%sPress Enter to close…%s' "$DIM" "$R"; read -r _; }
  exit 0
fi

# Dependencies (ws) — installed once, on first run.
if [ ! -d "$DIR/server/node_modules" ]; then
  printf '  %sFirst run: installing the server dependency…%s\n\n' "$DIM" "$R"
  command -v npm >/dev/null 2>&1 || die \
"npm isn't installed.

  Install it with:  sudo apt install npm"
  ( cd "$DIR/server" && npm install --no-audit --no-fund ) || die "npm install failed."
  printf '\n'
fi

# --- Run --------------------------------------------------------------------------
cleanup() {
  printf '\n  %sShutting down…%s\n' "$DIM" "$R"
  [ -n "${SERVER_PID:-}" ] && kill "$SERVER_PID" 2>/dev/null
  rm -f "$PIDFILE"
  exit 0
}
trap cleanup INT TERM

PORT="$PORT" node "$DIR/server/index.js" &
SERVER_PID=$!
echo "$SERVER_PID" > "$PIDFILE"

# Wait for it to accept connections before opening the browser.
for _ in $(seq 1 40); do
  server_running && break
  kill -0 "$SERVER_PID" 2>/dev/null || die "The server exited during startup (is port $PORT taken?)."
  sleep 0.25
done

server_running || die "The server didn't come up on port $PORT."

printf '  %s✓ Ready%s   %s%s%s\n\n' "$GREEN" "$R" "$B" "$URL" "$R"
printf '  %sSolo:%s    click Solo Game\n' "$B" "$R"
printf '  %sBattle:%s  open this URL in a second window, both press Ready Up\n\n' "$B" "$R"
printf '  %sCtrl+C to stop the server.%s\n\n' "$DIM" "$R"

open_browser
wait "$SERVER_PID"
