#!/bin/sh
set -e

SERVER_PID=

forward_signal() {
  signal=$1
  echo "docker-entrypoint: forwarding $signal to node" >&2

  if [ -n "$SERVER_PID" ]; then
    kill -"$signal" "$SERVER_PID" 2>/dev/null || true
    set +e
    wait "$SERVER_PID"
    status=$?
    exit "$status"
  fi

  exit 0
}

trap 'forward_signal TERM' TERM
trap 'forward_signal INT' INT

echo "docker-entrypoint: writing public runtime configuration..."
node ./write-runtime-config.js

echo "docker-entrypoint: starting Next.js server..."
node server.js &
SERVER_PID=$!

# Wait for server to be ready
echo "⏳ Waiting for server to be ready..."
MAX_RETRIES=30
RETRY_COUNT=0

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
  if curl -f -s -m 2 "http://localhost:3000/health" > /dev/null 2>&1; then
    echo "✅ Server is ready!"
    break
  fi
  RETRY_COUNT=$((RETRY_COUNT + 1))
  echo "  Attempt $RETRY_COUNT/$MAX_RETRIES..."
  sleep 1
done

if [ $RETRY_COUNT -eq $MAX_RETRIES ]; then
  echo "⚠️ Server did not become ready in time; terminating node" >&2
  kill -TERM "$SERVER_PID" 2>/dev/null || true
  set +e
  wait "$SERVER_PID"
  exit 1
else
  # Initialize ISR cache if NOTION_DATASOURCE_ID is available
  if [ -n "$NOTION_DATASOURCE_ID" ]; then
    echo "🔧 NOTION_DATASOURCE_ID found, initializing ISR cache..."

    INIT_URL="http://localhost:3000/api/init"

    # Retry init call a few times
    INIT_RETRIES=6
    INIT_COUNT=0
    INIT_DELAY=5

    while [ $INIT_COUNT -lt $INIT_RETRIES ]; do
      if ! INIT_RESPONSE=$(curl -s --connect-timeout 2 --max-time 900 -w "\n%{http_code}" \
        -H "Authorization: Bearer ${REVALIDATE_SECRET}" \
        -H "X-Forwarded-Proto: http" \
        "$INIT_URL" 2>&1); then
        :
      fi
      HTTP_CODE=$(echo "$INIT_RESPONSE" | tail -n 1)
      BODY=$(echo "$INIT_RESPONSE" | head -n -1)

      if [ "$HTTP_CODE" = "200" ]; then
        echo "✅ ISR cache initialized successfully"
        echo "$BODY"
        break
      else
        INIT_COUNT=$((INIT_COUNT + 1))
        echo "⚠️ Init attempt $INIT_COUNT failed (HTTP $HTTP_CODE)"
        if [ $INIT_COUNT -lt $INIT_RETRIES ]; then
          sleep "$INIT_DELAY"
          INIT_DELAY=$((INIT_DELAY * 2))
        fi
      fi
    done

    if [ $INIT_COUNT -eq $INIT_RETRIES ]; then
      echo "❌ Failed to initialize ISR cache after $INIT_RETRIES attempts"
    fi
  else
    echo "ℹ️ NOTION_DATASOURCE_ID not set, skipping ISR cache initialization"
  fi
fi

echo "🎯 Server is running. Waiting for requests..."

# Wait for the server process without set -e discarding its status.
set +e
wait "$SERVER_PID"
exit $?