// A real Postgres (PGlite) in the browser with just enough of Supabase's
// surroundings (auth.users, auth.uid(), roles) to run supabase/schema.sql as is.
import { PGlite } from 'https://cdn.jsdelivr.net/npm/@electric-sql/pglite@0.6.3/dist/index.js';

export async function makeDb() {
  const pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    -- Mimic Supabase's older, permissive defaults so the test proves our own revokes work.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    grant usage on schema public to anon, authenticated;
    create publication supabase_realtime;`);
  await pg.exec(await (await fetch('../supabase/schema.sql', { cache: 'no-store' })).text());
  // Run one statement as a signed-in user (or as anon when uid is null).
  const as = (uid, sql, params = []) => pg.transaction(async tx => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid || '']);
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    return tx.query(sql, params);
  });
  const user = async (email, name) => (await pg.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, { name }])).rows[0].id;
  return { pg, as, user };
}
