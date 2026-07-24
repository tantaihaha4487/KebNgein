#!/usr/bin/env bash
# Starts a rootless local MongoDB 7.0 instance for KebNgein development.
#
# Why not the system `mongod` (apt package, systemd service)?
# This machine's kernel is too new for MongoDB 8.0.x's vendored tcmalloc —
# mongod 8.0 refuses to start with a fatal "Linux kernel versions 6.19 and
# newer has a known incompatibility" error (MongoDB SERVER-121912). MongoDB
# 7.0 predates the affected tcmalloc version and is unaffected, so this
# script runs a self-contained MongoDB 7.0 community binary from your home
# directory instead — no root/apt required, no conflict with the (disabled-
# by-fate, not by us) system mongod.service.
#
# Data lives in ~/.local/share/kebngein-mongodb — separate from any system
# MongoDB install, so nothing here touches /var/lib/mongodb.

set -euo pipefail

MONGO_BIN="$HOME/.local/opt/mongodb-7.0/bin/mongod"
DATA_DIR="$HOME/.local/share/kebngein-mongodb/data"
LOG_DIR="$HOME/.local/share/kebngein-mongodb/log"

if [ ! -x "$MONGO_BIN" ]; then
  echo "mongod not found at $MONGO_BIN"
  echo "Download it first:"
  echo "  mkdir -p ~/.local/opt && cd ~/.local/opt"
  echo "  curl -sSL -o mongodb-7.0.39.tgz https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2204-7.0.39.tgz"
  echo "  tar xzf mongodb-7.0.39.tgz && mv mongodb-linux-x86_64-ubuntu2204-7.0.39 mongodb-7.0"
  exit 1
fi

mkdir -p "$DATA_DIR" "$LOG_DIR"

if (echo > /dev/tcp/127.0.0.1/27017) 2>/dev/null; then
  echo "Something is already listening on 127.0.0.1:27017 — assuming MongoDB is already up."
  exit 0
fi

"$MONGO_BIN" \
  --dbpath "$DATA_DIR" \
  --logpath "$LOG_DIR/mongod.log" \
  --port 27017 \
  --bind_ip 127.0.0.1 \
  --fork

echo "MongoDB 7.0 started on 127.0.0.1:27017 (log: $LOG_DIR/mongod.log)"
