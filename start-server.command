#!/bin/bash

set -u

cd "$(dirname "$0")" || exit 1

url="http://127.0.0.1:8000"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 was not found. Install Python 3 and try again."
  read -r -p "Press Return to close this window..."
  exit 1
fi

python3 -m http.server 8000 --bind 127.0.0.1 &
server_pid=$!

cleanup() {
  if kill -0 "$server_pid" >/dev/null 2>&1; then
    kill "$server_pid" >/dev/null 2>&1 || true
  fi
  wait "$server_pid" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ready=false
for attempt in {1..40}; do
  if ! kill -0 "$server_pid" >/dev/null 2>&1; then
    echo "Could not start the server. Port 8000 may already be in use."
    read -r -p "Press Return to close this window..."
    exit 1
  fi
  if curl --fail --silent "$url" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 0.25
done

if [[ "$ready" != true ]]; then
  echo "The local server did not become ready in time."
  read -r -p "Press Return to close this window..."
  exit 1
fi

if ! open -a Safari "$url"; then
  echo "Server is running at $url, but Safari could not be opened."
fi

echo "PMP Mock Test is running at $url"
echo "Keep this Terminal window open. Press Control+C to stop the server."
wait "$server_pid"
