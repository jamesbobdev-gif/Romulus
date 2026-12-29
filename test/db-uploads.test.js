/* Uploads to the Agent's two buckets against a real database (db-local.js): the policies and what they call
   (supabase/migrations/20261229_storage_upload_room.sql), asked the way the storage server asks them. */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const local = require('./db-local.js');
const files = require('../agent/worker-files.js');
const skip = local.why || false;

let pg = null;
test.before(() => { if (!skip) pg = local.start(); });
test.after(() => { if (pg) pg.stop(); });

/* The storage server tries the insert as the caller in a transaction it takes back, and only then writes the row as
   itself. up(bucket, folder, n, o) does that n times → how many went up. o: ext, size, age (of the rows), proof */
const UP = `
grant anon to postgres;
create function up(p_bucket text, p_folder text, n int, ext text, size bigint, age interval, headers text) returns int language plpgsql as $$
declare ok int := 0; nm text;
begin
  perform set_config('request.headers', headers, false);
  for i in 1..n loop
    nm := p_folder || '/' || replace(gen_random_uuid()::text, '-', '') || ext;
    begin
      set local role anon; insert into storage.objects (bucket_id, name) values (p_bucket, nm); reset role;
      raise exception 'taken back';
    exception when others then
      reset role;
      if sqlerrm = 'taken back' then
        insert into storage.objects (bucket_id, name, metadata, created_at) values (p_bucket, nm, jsonb_build_object('size', size), now() - age); ok := ok + 1;
      elsif sqlerrm not like '%row-level security%' then raise; end if;
    end;
  end loop;
  return ok;
end $$;`;
const folder = (x) => 'tk_agent_att_' + crypto.createHash('sha256').update('f' + x).digest('hex').slice(0, 40);
function world() {
  const db = pg.db(); db.sql(UP);
  const one = (f, n, o) => { o = Object.assign({ bucket: 'agent-attachments', ext: '.jpg', size: 70000, age: '0' }, o);
    return `up('${o.bucket}', '${f}', ${n}, '${o.ext}', ${o.size}, '${o.age}', ${local.lit(Object.assign({ 'cf-connecting-ip': '203.0.113.9' }, o.proof ? { 'x-romulus-proof': o.proof } : {}))})`; };
  return { db, up: (f, n, o) => Number(db.sql('select ' + one(f, n, o))),
    many: (fs, n, o) => Number(db.sql('select ' + fs.map((f) => one(f, n, o)).join(' + '))),
    // files that were there already
    had: (f, n, o) => { o = Object.assign({ bucket: 'agent-attachments', size: 70000, age: '3 days' }, o);
      db.sql(`insert into storage.objects (bucket_id, name, metadata, created_at) select '${o.bucket}', '${f}/old' || i || '.jpg', '{"size": ${o.size}}', now() - interval '${o.age}' from generate_series(1, ${n}) i`); } };
}

test('a photo with the app’s kind of name goes up, any other name does not', { skip }, () => {
  const w = world();
  assert.strictEqual(w.up(folder(1), 5), 5);
  assert.strictEqual(w.up(folder(1), 1, { ext: '.html' }), 0);
  assert.strictEqual(w.up('photos', 1), 0);
  assert.strictEqual(w.up(folder(1) + '/deeper', 1), 0);
  assert.strictEqual(w.up(folder(1), 1, { bucket: 'other' }), 0);
});

test('one folder: sixty photos an hour, 300 files, 100 MB', { skip }, () => {
  const w = world();
  assert.strictEqual(w.up(folder(1), 80), 60);
  w.db.sql(`update storage.objects set created_at = created_at - interval '61 minutes'`);
  assert.strictEqual(w.up(folder(1), 80), 60, 'and again an hour later');
  w.had(folder(2), 290); assert.strictEqual(w.up(folder(2), 20), 10);
  w.had(folder(3), 24, { size: 4 * 1024 * 1024 }); assert.strictEqual(w.up(folder(3), 20, { size: 4 * 1024 * 1024 }), 1);
  assert.strictEqual(w.up(folder(4), 1), 1, 'others go on');
});

test('a rush of new folders stops, and people who were here keep room', { skip }, () => {
  const w = world(), mine = folder('mine');
  assert.match(w.db.sql(`select new_folders_day from public.upload_limits where bucket = 'agent-attachments'`), /200/);
  w.db.sql(`update public.upload_limits set new_folders_day = 40`);
  w.had(mine, 20);
  // forty new folders in a day, whatever each holds
  assert.strictEqual(w.many(Array.from({ length: 60 }, (_, i) => folder('n' + i)), 1), 40);
  // 150 an hour between all new ones
  assert.strictEqual(w.many(Array.from({ length: 40 }, (_, i) => folder('n' + i)), 20), 110);
  assert.strictEqual(w.up(mine, 30), 30);
  // the space: new folders reach half of it
  const v = world(); v.had(folder('mine'), 20);
  v.db.sql(`insert into storage.objects (bucket_id, name, metadata) select 'agent-attachments', '${folder('big')}/' || i || '.jpg', '{"size": 5242880}' from generate_series(1, 103) i;
    update storage.objects set created_at = now() - interval '2 hours' where name like '%/_.jpg' or name like '%/__.jpg' or name like '%/___.jpg'`);
  assert.strictEqual(v.up(folder('another'), 1), 0);
  assert.strictEqual(v.up(folder('mine'), 1), 1);
  v.db.sql(`insert into storage.objects (bucket_id, name, metadata, created_at) select 'agent-attachments', '${folder('big2')}/' || i || '.jpg', '{"size": 5242880}', now() - interval '2 days' from generate_series(1, 103) i`);
  assert.strictEqual(v.up(folder('mine'), 1), 0, 'the whole bucket is full: nobody');
});

test('the downloads bucket still asks for the folder’s own proof, and takes the mini PC’s first hundred', { skip }, () => {
  const w = world(), key = 'tk_agent_' + 'k'.repeat(40), f = files.folderFor(key), o = { bucket: 'agent-files', ext: '.bin', proof: files.proofFor(key) };
  assert.strictEqual(w.up(f, 1, { bucket: 'agent-files', ext: '.bin' }), 0);
  assert.strictEqual(w.up(folder(9), 1, o), 0, 'the proof opens its own folder only');
  assert.strictEqual(w.up(f, 1, Object.assign({}, o, { ext: '.svg' })), 0);
  assert.strictEqual(w.up(f, 100, o), 100);
  assert.strictEqual(w.up(f, 100, o), 20);
  // its own files are still its own to list and remove, and nobody else's
  const as = (proof) => `select set_config('request.headers', '{"x-romulus-proof":"${proof}"}', false); set role anon;`;
  assert.strictEqual(w.db.sql(as(o.proof) + `select count(*) from storage.objects`).split('\n').pop(), '120');
  assert.strictEqual(w.db.sql(as('0'.repeat(64)) + `with d as (delete from storage.objects returning 1) select count(*) from d`).split('\n').pop(), '0');
  assert.strictEqual(w.db.sql(as(o.proof) + `with d as (delete from storage.objects returning 1) select count(*) from d`).split('\n').pop(), '120');
});

test('the numbers are in a table the app cannot reach, and stay when the file runs again', { skip }, async () => {
  const w = world();
  w.db.sql(`update upload_limits set folder_hour = 3 where bucket = 'agent-attachments'`);
  assert.strictEqual(w.up(folder(1), 5), 3);
  pg.again(w.db, '20261229_storage_upload_room.sql');
  assert.strictEqual(w.up(folder(2), 5), 3);
  assert.throws(() => w.db.sql(`set role anon; select * from upload_limits`), /permission denied/);
  await assert.rejects(w.db.rpc('upload_room', { p_bucket: 'agent-files', p_name: 'x/y' }, { role: 'anon' }), /permission denied/);
});

test('a full bucket is still a quick look', { skip }, () => {
  const w = world();
  w.db.sql(`insert into storage.objects (bucket_id, name, metadata, created_at) select 'agent-attachments', 'tk_agent_att_' || md5((i % 400)::text) || 'aaaaaaaa/' || i || '.jpg', '{"size": 1000}', now() - interval '3 days' from generate_series(1, 19000) i; analyze storage.objects;`);
  const plan = w.db.sql(`explain select count(*) from storage.objects o where o.bucket_id = 'agent-attachments' and o.name collate "C" >= '${folder(1)}/' and o.name collate "C" < '${folder(1)}0'`);
  assert.match(plan, /Index Cond: .*name/, plan);
  const ms = Number(w.db.sql(`do $$ declare t timestamptz := clock_timestamp(); begin
      for i in 1..20 loop perform upload_room('agent-attachments', 'tk_agent_att_' || md5('1') || 'aaaaaaaa/x.jpg'); end loop;
      perform set_config('t.ms', (extract(epoch from clock_timestamp() - t) * 50)::text, false); end $$;
    select current_setting('t.ms')`));
  assert.ok(ms < 250, ms + ' ms each');
});
