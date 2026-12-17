import { DatabaseSync } from 'node:sqlite';

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taskLabel TEXT NOT NULL,
      bareOutput TEXT NOT NULL,
      richOutput TEXT NOT NULL,
      observation TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      onWall INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  // Earlier rehearsals did not ask for permission to post to a live wall.
  if (!db.prepare('PRAGMA table_info(entries)').all().some(column => column.name === 'onWall')) {
    db.exec('ALTER TABLE entries ADD COLUMN onWall INTEGER NOT NULL DEFAULT 0');
  }

  const insert = db.prepare(`
    INSERT INTO entries (taskLabel, bareOutput, richOutput, observation, createdAt, onWall)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING id
  `);
  const list = db.prepare(`
    SELECT id, taskLabel, observation, onWall, createdAt, bareOutput != '' AS hasPair
    FROM entries ORDER BY id DESC
  `);
  const count = db.prepare('SELECT count(*) AS total FROM entries');
  const entry = db.prepare('SELECT * FROM entries WHERE id = ?');
  const wall = db.prepare('SELECT id, observation FROM entries WHERE onWall = 1 ORDER BY id DESC');
  const moderate = db.prepare("UPDATE entries SET onWall = ? WHERE id = ? AND observation != ''");
  const remove = db.prepare('DELETE FROM entries WHERE id = ?');
  const reset = db.prepare('DELETE FROM entries');

  return {
    add({ taskLabel, bareOutput, richOutput, observation }, publish) {
      return insert.get(taskLabel, bareOutput, richOutput, observation, new Date().toISOString(),
        Number(Boolean(publish && observation))).id;
    },
    list: () => list.all(),
    count: () => count.get().total,
    entry: id => entry.get(id),
    wall: () => wall.all(),
    moderate: (id, visible) => moderate.run(Number(visible), id).changes > 0,
    remove: id => remove.run(id).changes > 0,
    reset: () => reset.run(),
  };
}
