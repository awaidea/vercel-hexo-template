#!/usr/bin/env bash
# NekoLog / scripts/dev-server.sh
# 测试/演示用的应用实例管理：干净数据目录 + 端口隔离，只按 PID 文件管理进程。
#   scripts/dev-server.sh start [port]   启动（默认 3000，数据在 .testrun/）
#   scripts/dev-server.sh stop           停止
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
PORT="${2:-${PORT:-3000}}"
RUN="$ROOT/.testrun"
PID="$RUN/server.pid"
mkdir -p "$RUN"
case "${1:-start}" in
  stop)
    [ -f "$PID" ] && kill "$(cat "$PID")" 2>/dev/null
    sleep 1
    rm -f "$PID"
    echo "stopped"
    ;;
  restart)
    "$0" stop "$PORT"
    sleep 1
    "$0" start "$PORT"
    ;;
  start)
    [ -f "$PID" ] && kill "$(cat "$PID")" 2>/dev/null
    sleep 1
    [ "${NEKOLOG_NEON:-0}" = "1" ] || rm -rf "$RUN/data" "$RUN/config.json"
    cd "$ROOT" || exit 1
    if [ "${NEKOLOG_NEON:-0}" = "1" ] && [ -f "$ROOT/.env.local" ]; then
      set -a; . "$ROOT/.env.local"; set +a
      echo "使用 .env.local 的数据库（$(node -e "const m=/@([^:/]+)/.exec(process.env.NEKOLOG_DB_URL||'');console.log(m?m[1].split('.')[0]:'?')")…）"
    else
      export NEKOLOG_DB_URL="$RUN/data/nekolog.db" NEKOLOG_DB_DIALECT=sqlite
    fi
    PORT="$PORT" NEKOLOG_DATA="${NEKOLOG_DATA:-$RUN/data}" NEKOLOG_CONFIG="$RUN/config.json" \
      setsid node --no-warnings ./server.js > "$RUN/server.log" 2>&1 < /dev/null &
    echo $! > "$PID"
    sleep 2
    code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/setup" || echo offline)
    echo "port=$PORT pid=$(cat "$PID") /setup=$code"
    ;;
  logs)
    tail -n 40 "$RUN/server.log"
    ;;
  *)
    echo "用法: scripts/dev-server.sh start|stop|restart|logs [port]" >&2
    exit 2
    ;;
esac
