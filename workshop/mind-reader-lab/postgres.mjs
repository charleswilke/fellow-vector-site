import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Pool } from '@neondatabase/serverless';

const digest = token => createHash('sha256').update(token).digest('hex');
const schemas = { production: 'lab_production', preview: 'lab_preview', development: 'lab_development' };

export function database(connectionString, environment) {
  const schema = schemas[environment];
  if (!Object.hasOwn(schemas, environment) || !connectionString) throw new Error('Lab database configuration missing');
  const pool = new Pool({ connectionString, max: 8, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
  pool.on('error', () => console.warn('Lab connection closed.'));
  let ready;

  async function initialize() {
    // Serialize first-use setup across concurrent cold starts.
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [schema]);
      await db.query(`
        CREATE SCHEMA IF NOT EXISTS ${schema};
        SET LOCAL search_path TO ${schema};
        CREATE TABLE IF NOT EXISTS session (id int PRIMARY KEY, state jsonb NOT NULL);
        INSERT INTO session VALUES (1, '{}') ON CONFLICT DO NOTHING;
        CREATE TABLE IF NOT EXISTS guests (id text PRIMARY KEY, room text NOT NULL, seen timestamptz NOT NULL);
        CREATE TABLE IF NOT EXISTS rounds (id serial PRIMARY KEY, question jsonb NOT NULL);
        CREATE TABLE IF NOT EXISTS votes (
          round_id int REFERENCES rounds ON DELETE CASCADE, voter text, picks int[] NOT NULL,
          PRIMARY KEY(round_id, voter)
        );
        CREATE TABLE IF NOT EXISTS entries (
          id serial PRIMARY KEY, "taskLabel" text NOT NULL, "bareOutput" text NOT NULL,
          "richOutput" text NOT NULL, observation text NOT NULL, "createdAt" timestamptz DEFAULT now(),
          "roundId" int REFERENCES rounds, "onWall" boolean NOT NULL
        );
      `);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }

  async function transaction(mode, run) {
    ready ??= initialize().catch(error => { ready = null; throw error; });
    await ready;
    const db = await pool.connect();
    try {
      await db.query(`BEGIN; SET LOCAL search_path TO ${schema}; SET LOCAL statement_timeout = '6s'`);
      // Votes share a lock, so closing or switching polls cannot race a late submission.
      const lock = mode === 'control' ? 'FOR UPDATE' : mode === 'submit' ? 'FOR SHARE' : '';
      const { rows: [row] } = await db.query('SELECT state FROM session WHERE id = 1 ' + lock);
      const before = mode === 'control' ? structuredClone(row.state) : null;
      const next = await run(postgresStore(db), row.state);
      if (mode === 'control' && !isDeepStrictEqual(JSON.parse(JSON.stringify(next)), before)) {
        await db.query('UPDATE session SET state = $1 WHERE id = 1', [next]);
      }
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }
  return { transaction, close: () => pool.end() };
}

function postgresStore(db) {
  const rows = async (sql, params) => (await db.query(sql, params)).rows;
  const one = async (sql, params) => (await rows(sql, params))[0];
  const changed = async (sql, params) => (await db.query(sql, params)).rowCount > 0;
  async function results(id = null) {
    const data = await rows(`
      SELECT r.id, r.question, count(v.voter)::int total,
        coalesce(json_agg(v.picks) FILTER (WHERE v.voter IS NOT NULL), '[]') ballots
      FROM rounds r LEFT JOIN votes v ON r.id = v.round_id
      WHERE ($1::int IS NULL OR r.id = $1) GROUP BY r.id ORDER BY r.id DESC
    `, [id]);
    return data.map(({ id, question, total, ballots }) => {
      const counts = question.choices.map(() => 0);
      for (const picks of ballots) for (const pick of picks) counts[pick]++;
      return { id, ...question, total, counts };
    });
  }
  return {
    register: (room, pass) => db.query('INSERT INTO guests VALUES ($1, $2, now())', [digest(pass), room]),
    async present(room, pass) {
      const result = await one(`
        WITH heartbeat AS (
          UPDATE guests SET seen = now() WHERE id = $1 AND room = $2 AND seen < now() - interval '7 seconds'
        )
        SELECT true AS member FROM guests WHERE id = $1 AND room = $2
      `, [digest(pass), room]);
      return Boolean(result);
    },
    connected: async room => (await one("SELECT count(*)::int n FROM guests WHERE room = $1 AND seen > now() - interval '20 seconds'", [room])).n,
    pruneGuests: room => db.query('DELETE FROM guests WHERE room IS DISTINCT FROM $1', [room]),
    launch: async question => (await one('INSERT INTO rounds(question) VALUES ($1) RETURNING id', [question])).id,
    rounds: () => results(),
    results: async id => (await results(id))[0],
    vote: (id, voter, picks) => db.query(`
      INSERT INTO votes VALUES ($1, $2, $3) ON CONFLICT (round_id, voter) DO UPDATE SET picks = excluded.picks
    `, [id, voter, picks]),
    picks: async (id, voter) => (await one('SELECT picks FROM votes WHERE round_id = $1 AND voter = $2', [id, voter]))?.picks ?? null,
    async add({ taskLabel, bareOutput, richOutput, observation }, publish, roundId = null) {
      return (await one(`
        INSERT INTO entries ("taskLabel", "bareOutput", "richOutput", observation, "onWall", "roundId")
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
      `, [taskLabel, bareOutput, richOutput, observation, Boolean(publish && observation), roundId])).id;
    },
    list: () => rows(`SELECT id, "taskLabel", observation, "onWall", "roundId", "createdAt",
      "bareOutput" != '' AS "hasPair" FROM entries ORDER BY id DESC`),
    entry: id => one('SELECT * FROM entries WHERE id = $1', [id]),
    count: async () => (await one('SELECT count(*)::int n FROM entries')).n,
    wall: id => rows('SELECT id, observation FROM entries WHERE "onWall" AND ($1::int IS NULL OR "roundId" = $1) ORDER BY id DESC', [id]),
    moderate: (id, visible) => changed(`UPDATE entries SET "onWall" = $2 WHERE id = $1 AND observation != ''`, [id, visible]),
    remove: id => changed('DELETE FROM entries WHERE id = $1', [id]),
    reset: () => db.query('DELETE FROM entries; DELETE FROM rounds; DELETE FROM guests;'),
  };
}
