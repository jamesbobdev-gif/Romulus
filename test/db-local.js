/* A throwaway PostgreSQL for the db-*.test.js files: supabase/setup.sql and the migrations loaded the way the live
   project got them, over a small stand-in for what Supabase itself provides (roles, storage, realtime, the clock).
   It listens on a socket in its own folder only and is gone when the tests end. Without PostgreSQL's programs on the
   computer (they are on CI's Linux) `why` says so and the tests are skipped.
     ROMULUS_PG_DIR     the folder to work in (a new one under the system's temporary folder otherwise)
     ROMULUS_DB_EXTRA   SQL to load after the older migrations: a running project's own function definitions, when
                        they are ahead of the repository */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');

const BIN = (() => {
  if (process.platform !== 'linux') return '';
  let vs = []; try { vs = fs.readdirSync('/usr/lib/postgresql'); } catch { /* none here */ }
  return vs.map(Number).filter((v) => v >= 15).sort((a, b) => b - a).map((v) => `/usr/lib/postgresql/${v}/bin`).find((d) => fs.existsSync(d + '/initdb')) || '';
})();
// PostgreSQL refuses to run as root: there, its own user runs it
const WHO = (() => {
  if (!BIN || process.getuid() !== 0) return {};
  const id = (f) => Number(spawnSync('id', [f, 'postgres'], { encoding: 'utf8' }).stdout);
  return id('-u') ? { uid: id('-u'), gid: id('-g') } : null;
})();
const why = !BIN ? 'no PostgreSQL 15 or newer here' : !WHO ? 'running as root with no postgres user' : '';

const SUPABASE = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; create schema storage; create schema realtime; create schema net; create schema cron;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
create unique index bucketid_objname on storage.objects (bucket_id, name);
create index idx_objects_bucket_id_name on storage.objects (bucket_id, name collate "C");
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
grant usage on schema storage, public to anon, authenticated, service_role; grant all on storage.objects to anon, authenticated, service_role;
-- as on Supabase: what is made in public is open to the API's roles until it is taken back
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$ select $$;
create table realtime.messages (id bigint, topic text); alter table realtime.messages enable row level security;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as $$ select 1::bigint $$;
create table cron.job (jobid bigint, jobname text, schedule text, command text);
create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;
create function cron.unschedule(bigint) returns boolean language sql as $$ select true $$;
create publication supabase_realtime;
`;
const files = () => fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
const migration = (f) => fs.readFileSync(path.join(MIGRATIONS, f), 'utf8').replace(/^create extension if not exists pg_(net|cron);/gm, '');

const lit = (v) => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v)
  : Array.isArray(v) ? 'array[' + v.map(lit).join(',') + ']::text[]'
  : "'" + (typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''") + "'";

/* → {db(name, o), stop()}. db makes a fresh database; o.upTo leaves out migrations from that name on.
   db → {sql(text) → the last statement's rows as text lines, json(select) → one value, rpc(fn, args, o)} */
function start() {
  const dir = fs.mkdtempSync(path.join(process.env.ROMULUS_PG_DIR || os.tmpdir(), 'pg-'));
  if (WHO.uid) fs.chownSync(dir, WHO.uid, WHO.gid);
  const opt = Object.assign({ cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { PGOPTIONS: '-c client_min_messages=error' }) }, WHO);
  const must = (r, what) => { if (r.status !== 0) throw new Error(what + ': ' + String(r.stderr || r.error || r.stdout).slice(0, 2000)); return r; };
  must(spawnSync(BIN + '/initdb', ['-D', dir + '/data', '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C.UTF-8', '-N'], opt), 'initdb');
  must(spawnSync(BIN + '/pg_ctl', ['-D', dir + '/data', '-w', '-l', dir + '/log', '-o', `-c listen_addresses='' -k ${dir} -p 54329 -c fsync=off -c max_connections=60`, 'start'], Object.assign({ stdio: 'ignore' }, opt)), 'pg_ctl start');
  const args = (name, extra) => ['-h', dir, '-p', '54329', '-U', 'postgres', '-d', name, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', ...(extra || [])];
  const run = (name, text) => must(spawnSync(BIN + '/psql', args(name), Object.assign({ input: text, maxBuffer: 1 << 26 }, opt)), 'sql').stdout.trim();
  const runLater = (name, text) => new Promise((ok, no) => {
    const p = spawn(BIN + '/psql', args(name), Object.assign({}, opt)); let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('close', (c) => c === 0 ? ok(out.trim()) : no(new Error('sql: ' + err.slice(0, 2000))));
    p.stdin.end(text);
  });
  const made = new Set(['postgres']);
  const base = (upTo) => { // one per set of migrations, copied for each test
    const name = 'base_' + (upTo || 'all').replace(/\W/g, '_');
    if (made.has(name)) return name;
    run('postgres', `create database ${name}`); made.add(name);
    const extra = process.env.ROMULUS_DB_EXTRA ? fs.readFileSync(process.env.ROMULUS_DB_EXTRA, 'utf8') : '';
    const first = '20261229', want = files().filter((f) => !upTo || f < upTo);
    const roles = made.has('roles') ? SUPABASE.replace(/^create role.*$/m, '') : SUPABASE; made.add('roles');
    run(name, [roles, fs.readFileSync(path.join(ROOT, 'supabase', 'setup.sql'), 'utf8'), ...want.filter((f) => f < first).map(migration), extra,
      ...want.filter((f) => f >= first).map(migration)].join('\n;\n'));
    return name;
  };
  let n = 0;
  return {
    db(o) {
      const name = 'test_' + (++n); run('postgres', `create database ${name} template ${base(o && o.upTo)}`);
      const d = {
        sql: (text) => run(name, text),
        sqlLater: (text) => runLater(name, text),
        json: (select) => { const s = run(name, select); return s ? JSON.parse(s) : null; },
        // a call the way the API makes it: named arguments, a role, the request's headers
        async rpc(fn, a, opt2) {
          const role = (opt2 && opt2.role) || 'service_role', headers = (opt2 && opt2.headers) || {};
          const s = await runLater(name, `\\o /dev/null\nselect set_config('request.headers', ${lit(headers)}, false), set_config('request.jwt.claims', ${lit({ role })}, false);\nset role ${role};\n\\o\n` +
            `select coalesce(json_agg(x), '[]') from (select r from public.${fn}(${Object.keys(a).map((k) => k + ' => ' + lit(a[k])).join(', ')}) r) x;`);
          const rows = JSON.parse(s).map((x) => x.r);
          return opt2 && opt2.rows ? rows : rows[0];
        },
      };
      return d;
    },
    again: (d, f) => d.sql(migration(f)),
    stop() {
      spawnSync(BIN + '/pg_ctl', ['-D', dir + '/data', '-m', 'immediate', 'stop'], opt);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

module.exports = { why, start, lit };
