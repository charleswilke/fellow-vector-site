import { DatabaseSync } from 'node:sqlite';

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA secure_delete = ON;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rounds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reactions (
      roundId INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
      voter TEXT NOT NULL,
      picks TEXT NOT NULL,
      PRIMARY KEY (roundId, voter)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      taskLabel TEXT NOT NULL,
      bareOutput TEXT NOT NULL,
      richOutput TEXT NOT NULL,
      observation TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      roundId INTEGER,
      onWall INTEGER NOT NULL DEFAULT 0
    ) STRICT;
  `);
  // Earlier rehearsals did not ask for permission to post to a live wall.
  if (!db.prepare('PRAGMA table_info(entries)').all().some(column => column.name === 'onWall')) {
    db.exec('ALTER TABLE entries ADD COLUMN onWall INTEGER NOT NULL DEFAULT 0');
  }

  if (!db.prepare('PRAGMA table_info(entries)').all().some(column => column.name === 'roundId')) {
    db.exec('ALTER TABLE entries ADD COLUMN roundId INTEGER');
  }

  const launch = db.prepare('INSERT INTO rounds (question) VALUES (?) RETURNING id');
  const rounds = db.prepare('SELECT * FROM rounds ORDER BY id DESC');
  const round = db.prepare('SELECT * FROM rounds WHERE id = ?');
  const vote = db.prepare(`
    INSERT INTO reactions (roundId, voter, picks) VALUES (?, ?, ?)
    ON CONFLICT (roundId, voter) DO UPDATE SET picks = excluded.picks
  `);
  const previous = db.prepare('SELECT picks FROM reactions WHERE roundId = ? AND voter = ?');
  const responses = db.prepare('SELECT COUNT(*) AS total FROM reactions WHERE roundId = ?');
  const counts = db.prepare(`
    SELECT value, COUNT(*) AS n FROM reactions, json_each(reactions.picks)
    WHERE roundId = ? GROUP BY value
  `);
  function results({ id, question }) {
    const parsed = JSON.parse(question);
    const totals = parsed.choices.map(() => 0);
    for (const { value, n } of counts.all(id)) totals[value] = n;
    return { id, ...parsed, total: responses.get(id).total, counts: totals };
  }

  const insert = db.prepare(`
    INSERT INTO entries (taskLabel, bareOutput, richOutput, observation, createdAt, onWall, roundId)
    VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id
  `);
  const list = db.prepare(`
    SELECT id, taskLabel, observation, onWall, roundId, createdAt, bareOutput != '' AS hasPair
    FROM entries ORDER BY id DESC
  `);
  const count = db.prepare('SELECT count(*) AS total FROM entries');
  const entry = db.prepare('SELECT * FROM entries WHERE id = ?');
  const wall = db.prepare('SELECT id, observation FROM entries WHERE onWall = 1 ORDER BY id DESC');
  const roundWall = db.prepare('SELECT id, observation FROM entries WHERE onWall = 1 AND roundId = ? ORDER BY id DESC');
  const moderate = db.prepare("UPDATE entries SET onWall = ? WHERE id = ? AND observation != ''");
  const remove = db.prepare('DELETE FROM entries WHERE id = ?');

  return {
    launch: question => launch.get(JSON.stringify(question)).id,
    rounds: () => rounds.all().map(results),
    results: id => {
      const row = round.get(id);
      return row ? results(row) : null;
    },
    vote: (id, voter, picks) => vote.run(id, voter, JSON.stringify(picks)),
    picks: (id, voter) => JSON.parse(previous.get(id, voter)?.picks ?? 'null'),
    add({ taskLabel, bareOutput, richOutput, observation }, publish, roundId = null) {
      return insert.get(taskLabel, bareOutput, richOutput, observation, new Date().toISOString(),
        Number(Boolean(publish && observation)), roundId).id;
    },
    list: () => list.all(),
    count: () => count.get().total,
    entry: id => entry.get(id),
    wall: id => id ? roundWall.all(id) : wall.all(),
    moderate: (id, visible) => moderate.run(Number(visible), id).changes > 0,
    remove: id => remove.run(id).changes > 0,
    reset: () => db.exec('BEGIN; DELETE FROM entries; DELETE FROM rounds; COMMIT;'),
  };
}
