import { DatabaseSync } from 'node:sqlite';

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA secure_delete = ON;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taskLabel TEXT NOT NULL,
      bareOutput TEXT NOT NULL,
      richOutput TEXT NOT NULL,
      observation TEXT NOT NULL,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS projector (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      entryId INTEGER REFERENCES entries(id) ON DELETE SET NULL
    ) STRICT;
    INSERT OR IGNORE INTO projector (id) VALUES (1);
    UPDATE projector SET entryId = NULL;
  `);

  const insert = db.prepare(`
    INSERT INTO entries (taskLabel, bareOutput, richOutput, observation, createdAt)
    VALUES (?, ?, ?, ?, ?) RETURNING id
  `);
  const list = db.prepare('SELECT id, taskLabel, createdAt FROM entries ORDER BY id DESC');
  const entry = db.prepare('SELECT * FROM entries WHERE id = ?');
  const displayed = db.prepare('SELECT entryId FROM projector WHERE id = 1');
  const projected = db.prepare(`
    SELECT taskLabel, bareOutput, richOutput
    FROM projector JOIN entries ON entries.id = projector.entryId
    WHERE projector.id = 1
  `);
  const show = db.prepare(`
    UPDATE projector SET entryId = ? WHERE id = 1
    AND (? IS NULL OR EXISTS (SELECT 1 FROM entries WHERE id = ?))
  `);
  const remove = db.prepare('DELETE FROM entries WHERE id = ?');
  const reset = db.prepare('DELETE FROM entries');

  return {
    add({ taskLabel, bareOutput, richOutput, observation }) {
      return insert.get(taskLabel, bareOutput, richOutput, observation, new Date().toISOString()).id;
    },
    list: () => list.all(),
    entry: id => entry.get(id),
    displayedId: () => displayed.get().entryId,
    projected: () => projected.get() ?? null,
    show: id => show.run(id, id, id).changes > 0,
    remove: id => remove.run(id).changes > 0,
    reset: () => reset.run(),
  };
}
