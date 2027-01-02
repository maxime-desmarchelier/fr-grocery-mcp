#!/usr/bin/env bash
# Starts the image over HTTP, as in production (read-only root, no capability), and lists its tools.
set -euo pipefail
image=${1:?usage: smoke-image.sh <image>}
id=$(docker run --detach --read-only --cap-drop ALL --publish 127.0.0.1:18080:8080 \
  --env FR_GROCERY_HTTP_PORT=8080 --env FR_GROCERY_HTTP_HOST=0.0.0.0 "$image")
trap 'docker logs "$id"; docker rm --force "$id" > /dev/null' EXIT
curl --fail --silent --show-error --retry 20 --retry-delay 1 --retry-all-errors http://127.0.0.1:18080/healthz
curl --fail --silent --show-error http://127.0.0.1:18080/mcp \
  --header 'content-type: application/json' --header 'accept: application/json, text/event-stream' \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -q '"add_to_cart"'
echo "Image smoke test passed"
