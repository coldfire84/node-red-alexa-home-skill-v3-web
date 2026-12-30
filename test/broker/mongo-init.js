// Runs once when the test database is created: the broker reads the users
// database with its own user (authenticated against admin, as in
// production), the app and its scripts read and write it.
db.getSiblingDB('admin').createUser({
  user: 'broker',
  pwd: 'broker-test-password',
  roles: [{ role: 'read', db: 'users' }],
});
db.getSiblingDB('users').createUser({
  user: 'app',
  pwd: 'app-test-password',
  roles: [{ role: 'readWrite', db: 'users' }],
});
