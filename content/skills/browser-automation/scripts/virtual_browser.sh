#!/bin/sh
# A browser with a window on a virtual display, shown as a web page (noVNC) that a person opens from their own
# browser: to sign in with their own hands, to watch, or to take over one step. Part of the browser-automation skill
# (references/virtual-browser.md). It runs on a machine that has the programs, and as the entry of the image built
# from virtual_browser.Dockerfile.
#
#   virtual_browser.sh check                  what this machine has for it, and what is missing
#   virtual_browser.sh open --profile DIR [--url URL] [--bind ADDRESS] [--port N] [--size WxH] [--no-browser]
#                                             stays in the foreground: start it as a job that outlives the call.
#                                             --no-browser shows the display alone, for a browser a script puts on it
#   virtual_browser.sh close                  the browser ended cleanly, the port and the password gone
#   virtual_browser.sh run COMMAND...         a command on the virtual display: the open one, or one of its own
#
# The page is bound to 127.0.0.1 unless --bind names another address of this machine. The password is made for one
# opening, printed once, and read by the VNC server from a file it deletes.
set -eu

STATE="${VIRTUAL_BROWSER_STATE:-/tmp/virtual-browser-$(id -u)}"

have() { command -v "$1" >/dev/null 2>&1; }
alive() { [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }
die() { echo "virtual_browser: $*" >&2; exit 2; }

novnc_dir() {
  for dir in /usr/share/novnc /usr/share/webapps/novnc /usr/share/noVNC /usr/local/share/novnc; do
    [ -f "$dir/vnc.html" ] && { echo "$dir"; return 0; }
  done
  return 1
}

# The Chromium with a window: the one named, Playwright's own (the newest it installed), or the system's.
chrome_bin() {
  [ -n "${VIRTUAL_BROWSER_CHROME:-}" ] && { echo "$VIRTUAL_BROWSER_CHROME"; return 0; }
  for root in "${PLAYWRIGHT_BROWSERS_PATH:-}" "${HOME:-/nonexistent}/.cache/ms-playwright" /ms-playwright; do
    [ -d "$root" ] || continue
    found=$(ls -d "$root"/chromium-[0-9]*/chrome-linux*/chrome 2>/dev/null | sort -t- -k2 -n | tail -1)
    [ -n "$found" ] && { echo "$found"; return 0; }
  done
  for name in chromium-browser chromium google-chrome; do
    have "$name" && { command -v "$name"; return 0; }
  done
  return 1
}

# A profile is used by the user that owns its folder. In the image that is the user docker is told to run as: left out,
# it runs as root, the profile's files are root's on the machine, and the agent's own user can no longer read them.
as_owner() {
  folder=$1
  if [ -n "${VIRTUAL_BROWSER_IMAGE:-}" ] && [ "$(id -u)" = 0 ]; then
    die 'started as root in the image, and the profile would be root'"'"'s on this machine: add --user "$(id -u):$(id -g)" to the docker run line, with the profile'"'"'s folder made first (mkdir -p)'
  fi
  [ -e "$folder" ] || return 0
  owner=$(stat -c %u "$folder" 2>/dev/null || echo "")
  if [ -n "$owner" ] && [ "$owner" != "$(id -u)" ]; then
    die "the profile folder belongs to user $owner and this runs as user $(id -u): run it as the folder's owner (in the image, --user \"\$(id -u):\$(id -g)\" on the docker run line)"
  fi
}

free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
port_taken() { python3 -c 'import socket, sys; s = socket.socket(); s.settimeout(2); sys.exit(0 if s.connect_ex((sys.argv[1], int(sys.argv[2]))) == 0 else 1)' "$1" "$2"; }

# A display only this user's programs can open: a cookie of its own, no TCP, and the first free number from 99.
start_display() {
  dir=$1 size=$2
  n=99
  while [ -e "/tmp/.X11-unix/X$n" ] || [ -e "/tmp/.X$n-lock" ]; do n=$((n + 1)); done
  cookie=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
  xauth -f "$dir/xauth" add ":$n" . "$cookie" >/dev/null 2>&1
  # The server writes its number to that file once it takes connections: a socket that exists is not yet one that answers.
  Xvfb ":$n" -displayfd 3 -screen 0 "${size}x24" -nolisten tcp -auth "$dir/xauth" >"$dir/xvfb.log" 2>&1 3>"$dir/ready" &
  echo $! >"$dir/xvfb.pid"
  tries=0
  while [ ! -s "$dir/ready" ]; do
    tries=$((tries + 1))
    [ "$tries" -gt 100 ] && { cat "$dir/xvfb.log" >&2; die "the virtual display did not start"; }
    sleep 0.1
  done
  echo ":$n" >"$dir/display"
}

check() {
  missing="" browser=""
  for program in Xvfb xauth fluxbox x11vnc websockify python3; do
    if have "$program"; then echo "$program: $(command -v "$program")"; else echo "$program: MISSING"; missing="$missing $(echo "$program" | tr X x)"; fi
  done
  if dir=$(novnc_dir); then echo "noVNC: $dir"; else echo "noVNC: MISSING"; missing="$missing novnc"; fi
  if chrome=$(chrome_bin); then
    # There and able to start are two things: a browser on a bare system stops at the first library it does not find.
    if said=$("$chrome" --version 2>&1); then echo "a Chromium with a window: $chrome"; else echo "a Chromium with a window: $chrome DOES NOT START: $said"; browser="its libraries"; fi
  else
    echo "a Chromium with a window: MISSING"; browser="the browser"
  fi
  if have docker; then
    if docker info >/dev/null 2>&1; then echo "docker: usable by this user"; else echo "docker: installed, not usable by this user"; fi
  else
    echo "docker: not installed"
  fi
  avail=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null || true)
  [ -n "$avail" ] && echo "avail_mb $avail"
  if [ -z "$missing" ] && [ -z "$browser" ]; then echo "READY: this machine can open one from its own programs"; return 0; fi
  echo "NOT READY from this machine's own programs"
  [ -n "$missing" ] && echo "system packages to install:$missing"
  [ "$browser" = "the browser" ] && echo "the browser to install, in the browser folder: npx playwright-cli install-browser chromium"
  [ "$browser" = "its libraries" ] && echo "the browser's libraries to install, system packages, in the browser folder: npx playwright-cli install-browser chromium --with-deps"
  return 1
}

stop_all() {
  trap '' TERM INT HUP
  chrome=$(cat "$STATE/chrome.pid" 2>/dev/null || true)
  # Every window on the display is closed the way a person closes one, and a browser then leaves by itself with the
  # login written out. Ended by a signal it went down in under a second, and a sign-in made seconds before was not
  # in its cookie file. A browser a script or the CLI put on this display is closed the same way.
  [ -f "$STATE/display" ] && DISPLAY=$(cat "$STATE/display") XAUTHORITY="$STATE/xauth" fluxbox-remote CloseAllWindows >/dev/null 2>&1 || true
  if alive "$chrome"; then
    tries=0
    while alive "$chrome" && [ "$tries" -lt 30 ]; do tries=$((tries + 1)); sleep 0.5; done
    if alive "$chrome"; then
      kill -TERM "$chrome" 2>/dev/null || true
      tries=0
      while alive "$chrome" && [ "$tries" -lt 20 ]; do tries=$((tries + 1)); sleep 0.5; done
    fi
    alive "$chrome" && kill -KILL "$chrome" 2>/dev/null || true
    # A browser ended by a signal leaves its lock in the profile, and the next one to open it takes it for a browser
    # still running. This one is gone, so its lock goes too.
    profile=$(cat "$STATE/profile" 2>/dev/null || true)
    [ -n "$profile" ] && rm -f "$profile/SingletonLock" "$profile/SingletonCookie" "$profile/SingletonSocket"
  fi
  for part in web vnc wm xvfb; do
    pid=$(cat "$STATE/$part.pid" 2>/dev/null || true)
    alive "$pid" && kill -TERM "$pid" 2>/dev/null || true
  done
  rm -rf "$STATE"
}

open() {
  profile="" url="about:blank" bind="127.0.0.1" port="6080" size="1366x900" browser=1
  while [ $# -gt 0 ]; do
    case "$1" in
      --profile) profile=$2; shift 2 ;;
      --url) url=$2; shift 2 ;;
      --bind) bind=$2; shift 2 ;;
      --port) port=$2; shift 2 ;;
      --size) size=$2; shift 2 ;;
      --no-browser) browser=0; shift ;;
      *) die "open: unknown argument $1" ;;
    esac
  done
  case "$bind" in
    0.0.0.0 | :: | "" | "*") die "--bind $bind would put a live login on every network this machine is on: name one address of this machine" ;;
  esac
  case "$profile" in
    /*) ;;
    "") [ "$browser" = 0 ] || die "open needs --profile with the full path of one account's profile folder" ;;
    *) die "--profile takes the full path of one account's profile folder" ;;
  esac
  [ -n "$profile" ] && as_owner "$profile"
  if [ "$browser" = 1 ]; then chrome=$(chrome_bin) || die "no Chromium with a window here: see what check says"; fi
  for program in Xvfb xauth fluxbox fluxbox-remote x11vnc websockify python3; do have "$program" || die "$program is missing: see what check says"; done
  novnc=$(novnc_dir) || die "noVNC's files are missing: see what check says"
  [ -f "$STATE/main.pid" ] && alive "$(cat "$STATE/main.pid")" && die "one is open already (close it first): $STATE"
  port_taken "$bind" "$port" && die "something already answers on $bind:$port: name another with --port"

  umask 077
  rm -rf "$STATE"
  mkdir -p "$STATE"
  [ -O "$STATE" ] || die "$STATE is another user's"
  echo $$ >"$STATE/main.pid"
  trap 'stop_all; exit 0' TERM INT HUP

  start_display "$STATE" "$size"
  DISPLAY=$(cat "$STATE/display")
  XAUTHORITY="$STATE/xauth"
  export DISPLAY XAUTHORITY
  # The window manager takes one command from this display's own programs: the close at the end. No bar of its own.
  # Its settings are in a folder that is there before it starts: given a file alone, it writes its defaults over it.
  mkdir -p "$STATE/.fluxbox"
  printf '%s\n' 'session.screen0.allowRemoteActions: true' 'session.screen0.toolbar.visible: false' >"$STATE/.fluxbox/init"
  HOME="$STATE" fluxbox >"$STATE/wm.log" 2>&1 &
  echo $! >"$STATE/wm.pid"

  password=$(head -c 6 /dev/urandom | base64 | tr '+/' 'pq')
  printf '%s\n' "$password" >"$STATE/passwd"
  vnc=$(free_port)
  # Both of its ports named: left to itself the server also listens on 5900 over IPv6.
  x11vnc -display "$DISPLAY" -auth "$XAUTHORITY" -passwdfile "rm:$STATE/passwd" -rfbport "$vnc" -rfbportv6 "$vnc" -localhost -forever -shared -norc -quiet >"$STATE/vnc.log" 2>&1 &
  echo $! >"$STATE/vnc.pid"
  websockify --web "$novnc" "$bind:$port" "127.0.0.1:$vnc" >"$STATE/web.log" 2>&1 &
  web=$!
  echo "$web" >"$STATE/web.pid"
  echo "$bind $port" >"$STATE/address"

  if [ -n "$profile" ] && [ ! -e "$profile/Default/Preferences" ]; then
    # A new profile does not offer to keep the password typed into it: what is kept here is the login, never the password.
    mkdir -p "$profile/Default"
    printf '%s\n' '{"credentials_enable_service":false,"profile":{"password_manager_enabled":false}}' >"$profile/Default/Preferences"
  fi
  if [ "$browser" = 1 ]; then
    echo "$profile" >"$STATE/profile"
    # One browser on a profile at a time: two would write over each other. A headless one leaves no lock in the
    # profile, so the processes are asked. With none holding it, a lock left by a browser that was killed (a machine
    # that restarted) is cleared: the next browser would take it for one still running.
    for line in /proc/[0-9]*/cmdline; do
      if cat "$line" 2>/dev/null | tr '\0' '\n' | grep -qxF -- "--user-data-dir=$profile"; then
        holder=${line#/proc/}
        stop_all
        die "a browser already has this profile open (process ${holder%/cmdline}): close it first, one browser on a profile at a time"
      fi
    done
    rm -f "$profile/SingletonLock" "$profile/SingletonCookie" "$profile/SingletonSocket"
    # --password-store=basic and --no-sandbox are what a script's Playwright starts this profile with later: a login
    # made under another store would not be read there.
    "$chrome" --user-data-dir="$profile" --no-first-run --no-default-browser-check --password-store=basic --no-sandbox \
      --start-maximized "$url" >"$STATE/chrome.log" 2>&1 &
    echo $! >"$STATE/chrome.pid"
    sleep 2
    alive "$(cat "$STATE/chrome.pid")" || { tail -5 "$STATE/chrome.log" >&2; stop_all; die "the browser did not stay up: see what check says"; }
  fi

  tries=0
  until port_taken "$bind" "$port"; do
    tries=$((tries + 1))
    if ! alive "$web" || [ "$tries" -gt 50 ]; then cat "$STATE/web.log" "$STATE/vnc.log" >&2; stop_all; die "the page did not come up on $bind:$port"; fi
    sleep 0.2
  done
  alive "$(cat "$STATE/vnc.pid")" || { cat "$STATE/vnc.log" >&2; stop_all; die "the VNC server did not start"; }

  echo "OPEN http://$bind:$port/vnc.html?autoconnect=1&resize=scale"
  echo "PASSWORD $password"
  echo "It answers on $bind only. When the person is done, three things in that turn (references/virtual-browser.md, step 6): close it, prove the port is gone, keep how to come back."
  [ "$bind" = 127.0.0.1 ] && echo "From another computer the person first runs: ssh -N -L $port:127.0.0.1:$port <their user>@$(hostname 2>/dev/null || echo '<this machine>')"
  # A wait a signal can end: the shell runs its trap only between commands.
  while alive "$web"; do
    sleep 1 &
    wait $! || true
  done
  stop_all
}

close_it() {
  [ -f "$STATE/main.pid" ] || { echo "CLOSED: none was open"; return 0; }
  main=$(cat "$STATE/main.pid")
  address=$(cat "$STATE/address" 2>/dev/null || echo "127.0.0.1 6080")
  kill -TERM "$main" 2>/dev/null || true
  tries=0
  while alive "$main" && [ "$tries" -lt 60 ]; do tries=$((tries + 1)); sleep 0.5; done
  # The one that opened it is gone without tidying (killed, or a machine that restarted): tidy for it.
  [ -d "$STATE" ] && stop_all
  # shellcheck disable=SC2086
  if port_taken $address; then echo "STILL OPEN: something answers on $(echo "$address" | tr ' ' :)"; return 1; fi
  echo "CLOSED: nothing answers on $(echo "$address" | tr ' ' :), and its password is dead"
}

run() {
  [ $# -gt 0 ] || die "run needs a command"
  [ -n "${BROWSER_PROFILE:-}" ] && as_owner "$BROWSER_PROFILE"
  if [ -f "$STATE/display" ] && alive "$(cat "$STATE/main.pid" 2>/dev/null)"; then
    DISPLAY=$(cat "$STATE/display")
    XAUTHORITY="$STATE/xauth"
    export DISPLAY XAUTHORITY
    exec "$@"
  fi
  for program in Xvfb xauth; do have "$program" || die "$program is missing: see what check says"; done
  umask 077
  own=$(mktemp -d "${TMPDIR:-/tmp}/virtual-display.XXXXXX")
  start_display "$own" "1366x900"
  DISPLAY=$(cat "$own/display")
  XAUTHORITY="$own/xauth"
  export DISPLAY XAUTHORITY
  status=0
  "$@" || status=$?
  kill -TERM "$(cat "$own/xvfb.pid")" 2>/dev/null || true
  rm -rf "$own"
  exit "$status"
}

case "${1:-}" in
  check) check ;;
  open) shift; open "$@" ;;
  close) close_it ;;
  run) shift; run "$@" ;;
  *) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
