#!/usr/bin/env bash
# Idempotent Replica Set (rs0) & least-privilege user initializer for Docker Compose.
set -euo pipefail

MONGO_HOST="${MONGO_HOST:-127.0.0.1}"
REPLICA_MEMBER_HOST="${REPLICA_MEMBER_HOST:-mongo:27017}"
MONGO_PORT="${MONGO_PORT:-27017}"
ROOT_USER="${MONGO_ROOT_USER:?MONGO_ROOT_USER must be set}"
ROOT_PASS="${MONGO_ROOT_PASS:?MONGO_ROOT_PASS must be set}"
APP_USER="${KEBNGEIN_APP_DB_USER:-kebngein_app}"
APP_PASS="${KEBNGEIN_APP_DB_PASS:?KEBNGEIN_APP_DB_PASS must be set}"
BACKUP_USER="${KEBNGEIN_BACKUP_DB_USER:-kebngein_backup}"
BACKUP_PASS="${KEBNGEIN_BACKUP_DB_PASS:?KEBNGEIN_BACKUP_DB_PASS must be set}"

wait_for_mongo() {
  until mongosh "mongodb://${MONGO_HOST}:${MONGO_PORT}/admin" --quiet --eval "db.runCommand({ ping: 1 }).ok" >/dev/null 2>&1; do
    echo "Waiting for ${MONGO_HOST}:${MONGO_PORT}..."
    sleep 2
  done
}

wait_for_mongo

# Attempt authenticated check first (re-runs after initial setup)
if mongosh "mongodb://${ROOT_USER}:${ROOT_PASS}@${MONGO_HOST}:${MONGO_PORT}/admin?directConnection=true&authSource=admin" --quiet --eval "rs.status().ok" >/dev/null 2>&1; then
  echo "Replica set rs0 and root authentication already configured."
else
  # Localhost-exception path on first boot before admin user exists
  mongosh "mongodb://${MONGO_HOST}:${MONGO_PORT}/admin" --quiet --eval "
    try {
      const st = rs.status();
      if (st.ok === 1) print('rs0 already initialized');
    } catch (e) {
      rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '${REPLICA_MEMBER_HOST}' }] });
      print('Initialized rs0');
    }
  "

  # Wait for primary election
  until mongosh "mongodb://${MONGO_HOST}:${MONGO_PORT}/admin" --quiet --eval "db.hello().isWritablePrimary" 2>/dev/null | grep -q "true"; do
    echo "Waiting for rs0 primary..."
    sleep 2
  done

  # MongoDB's localhost exception allows createUser directly, NOT usersInfo (getUser).
  mongosh "mongodb://${MONGO_HOST}:${MONGO_PORT}/admin" --quiet --eval "
    const adminDb = db.getSiblingDB('admin');
    try {
      adminDb.createUser({
        user: '${ROOT_USER}',
        pwd: '${ROOT_PASS}',
        roles: [{ role: 'root', db: 'admin' }]
      });
      print('Created root user');
    } catch (e) {
      if (e.code !== 51003) throw e;
      print('Root user already exists');
    }
  "
fi

# Ensure application & backup users via authenticated root session
mongosh "mongodb://${ROOT_USER}:${ROOT_PASS}@${MONGO_HOST}:${MONGO_PORT}/admin?directConnection=true&authSource=admin" --quiet --eval "
  const adminDb = db.getSiblingDB('admin');
  if (!adminDb.getUser('${APP_USER}')) {
    adminDb.createUser({
      user: '${APP_USER}',
      pwd: '${APP_PASS}',
      roles: [
        { role: 'readWrite', db: 'KebNgein' },
        { role: 'readWrite', db: 'kebngein_ratelimit' }
      ]
    });
    print('Created app user ${APP_USER}');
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
    print('Created backup user ${BACKUP_USER}');
  }
"

echo "MongoDB rs0 initialization complete."
