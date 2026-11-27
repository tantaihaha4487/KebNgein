#!/usr/bin/env bash
# Initializes a production single-node MongoDB Replica Set (rs0) with least-privilege users.
# Run once on the production server after installing MongoDB and copying mongod.prod.conf.example.
set -euo pipefail

KEY_FILE="/etc/mongodb/rs0.key"
APP_USER="${KEBNGEIN_APP_DB_USER:-kebngein_app}"
APP_PASS="${KEBNGEIN_APP_DB_PASS:-}"
BACKUP_USER="${KEBNGEIN_BACKUP_DB_USER:-kebngein_backup}"
BACKUP_PASS="${KEBNGEIN_BACKUP_DB_PASS:-}"
ADMIN_USER="${MONGO_ROOT_USER:-mongo_root}"
ADMIN_PASS="${MONGO_ROOT_PASS:-}"

if [ -z "$APP_PASS" ] || [ -z "$BACKUP_PASS" ] || [ -z "$ADMIN_PASS" ]; then
  echo "Set MONGO_ROOT_PASS, KEBNGEIN_APP_DB_PASS, and KEBNGEIN_BACKUP_DB_PASS before running." >&2
  exit 1
fi

if [ ! -f "$KEY_FILE" ]; then
  sudo mkdir -p /etc/mongodb
  openssl rand -base64 756 | sudo tee "$KEY_FILE" >/dev/null
  sudo chown mongodb:mongodb "$KEY_FILE"
  sudo chmod 400 "$KEY_FILE"
  echo "Created $KEY_FILE (restart mongod if authorization/keyFile was just enabled)."
fi

mongosh --quiet --eval '
  try {
    const st = rs.status();
    if (st.ok === 1) {
      print("Replica set already initialized: " + st.set);
    }
  } catch (e) {
    rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] });
    print("Initialized single-node replica set rs0.");
  }
'

sleep 2

mongosh --quiet --eval "
  const adminDb = db.getSiblingDB('admin');
  if (!adminDb.getUser('${ADMIN_USER}')) {
    adminDb.createUser({
      user: '${ADMIN_USER}',
      pwd: '${ADMIN_PASS}',
      roles: [{ role: 'root', db: 'admin' }]
    });
  }
  if (!adminDb.getUser('${APP_USER}')) {
    adminDb.createUser({
      user: '${APP_USER}',
      pwd: '${APP_PASS}',
      roles: [
        { role: 'readWrite', db: 'KebNgein' },
        { role: 'readWrite', db: 'kebngein_ratelimit' }
      ]
    });
  }
  if (!adminDb.getUser('${BACKUP_USER}')) {
    adminDb.createUser({
      user: '${BACKUP_USER}',
      pwd: '${BACKUP_PASS}',
      roles: [
        { role: 'backup', db: 'admin' },
        { role: 'read', db: 'local' }
      ]
    });
  }
  print('Database users ensured.');
"
