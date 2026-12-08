// @vitest-environment node
// The real migration in a real Postgres: what a stranger, a locked-out person and the owner can do.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { beforeAll, expect, test } from 'vitest'

let db: PGlite
const [OWNER, ALI, VELI] = ['1', '2', '3'].map((n) => `${n.repeat(8)}-0000-4000-8000-000000000000`)
const DEV = '99999999-0000-4000-8000-000000000000'

const as = async <T = any>(who: string | null, sql: string, args: unknown[] = []): Promise<T> => {
  await db.exec(`reset role; select set_config('test.uid', '${who ?? ''}', false); set role ${who ? 'authenticated' : 'anon'};`)
  try { return Object.values((await db.query<any>(sql, args)).rows[0] ?? {})[0] as T } finally { await db.exec('reset role') }
}
const hello = (who: string, kind = 'web') => as(who, 'select iris_hello($1, $2)', [DEV, kind])
const admin = (what: string, p: unknown = {}, who = OWNER) => as(who, 'select iris_admin($1, $2)', [what, JSON.stringify(p)])
const push = (who: string, name: string, body: string | null, base = 0) => as(who, 'select iris_push($1, $2, $3)', [name, body, base])

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema public, auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant all on functions to anon, authenticated;
    insert into auth.users values ('${OWNER}', 'o@x.y'), ('${ALI}', 'ali@x.y'), ('${VELI}', 'veli@x.y');`)
  await db.exec(readFileSync('supabase/migrations/20261208000000_iris.sql', 'utf8'))
  await db.exec(`insert into iris_admins values ('${OWNER}')`)
}, 60_000)

test('nothing can be reached without the functions', async () => {
  for (const t of ['admins', 'config', 'people', 'devices', 'codes', 'data', 'usage', 'news', 'inbox', 'log'])
    for (const who of [null, ALI, OWNER]) await expect(as(who, `select * from iris_${t}`), t).rejects.toThrow(/permission denied/)
  await expect(as(null, 'select iris_hello($1, $2)', [DEV, 'web'])).rejects.toThrow(/permission denied/)
  await expect(as(ALI, 'select iris_count($1)', ['ai'])).rejects.toThrow(/permission denied/)
})

test('a new person waits; the owner lets them in and shuts them out again', async () => {
  expect((await hello(ALI)).state).toBe('waiting')
  for (const f of [() => push(ALI, 'memory', '[]'), () => as(ALI, 'select iris_pull(0)'), () => as(ALI, 'select iris_get($1)', ['memory']), () => as(ALI, 'select iris_use($1)', ['ai'])]) await expect(f()).rejects.toThrow('locked')
  await admin('set', { ids: [ALI], state: 'in' })
  expect((await hello(ALI)).state).toBe('in')
  expect((await push(ALI, 'memory', '[1]')).rev).toBeGreaterThan(0)
  await admin('set', { ids: [ALI], state: 'blocked' })
  expect((await hello(ALI)).state).toBe('blocked')
  await expect(push(ALI, 'memory', '[]')).rejects.toThrow('locked')
  await admin('set', { ids: [ALI], state: 'in' })
})

test('only the owner is the owner', async () => {
  await hello(OWNER)
  expect((await hello(OWNER)).admin).toBe(true)
  for (const w of ['home', 'people', 'set', 'config', 'code', 'wipe']) await expect(admin(w, { ids: [ALI], state: 'in' }, ALI)).rejects.toThrow('not-admin')
  await expect(admin('set', { ids: [OWNER], state: 'blocked' })).rejects.toThrow()
  for (const w of ['home', 'people', 'codes', 'news', 'inbox', 'log']) expect(await admin(w, { q: 'a_%', errors: true })).toBeTruthy()
  expect((await admin('person', { id: ALI })).email).toBe('ali@x.y')
  // Never what they keep.
  expect(JSON.stringify([await admin('person', { id: ALI }), await admin('home')])).not.toContain('"body":"[')
})

test('a code opens the door as often as it says', async () => {
  const { codes } = await admin('code', { uses: 1, days: 3, count: 2, note: 'okul' })
  expect(codes[0]).toMatch(/^[A-Z2-9]{10}$/)
  expect(codes[0]).not.toBe(codes[1])
  await hello(VELI)
  expect(await as(VELI, 'select iris_enter($1)', ['YANLIS'])).toBe(false)
  expect(await as(VELI, 'select iris_enter($1)', [codes[0].toLowerCase().replace(/(.{5})/, '$1-')])).toBe(true)
  expect((await hello(VELI)).state).toBe('in')
  await admin('set', { ids: [VELI], state: 'waiting' })
  expect(await as(VELI, 'select iris_enter($1)', [codes[0]])).toBe(false)
  for (let i = 0; i < 5; i++) await as(VELI, 'select iris_enter($1)', ['X'])
  await expect(as(VELI, 'select iris_enter($1)', [codes[1]])).rejects.toThrow('too-many')
})

test('what two devices keep: the slower one hears about it, others see nothing', async () => {
  const first = await push(ALI, 'tasks', '["a"]')
  const second = await push(ALI, 'tasks', '["b"]', first.rev)
  expect(await push(ALI, 'tasks', '["c"]', first.rev)).toEqual({ rev: second.rev, body: '["b"]', late: true })
  await admin('set', { ids: [VELI], state: 'in' })
  expect(await as(VELI, 'select iris_get($1)', ['tasks'])).toBeNull()
  expect(await as(VELI, 'select count(*) from iris_pull(0)')).toBe(0)
  await push(ALI, 'image-1', 'data:')
  expect(await as(ALI, "select string_agg(name, ',' order by name) from iris_pull(0)")).toBe('memory,tasks')
  await expect(push(ALI, '../x', '1')).rejects.toThrow()
  await as(ALI, 'select iris_wipe()')
  expect(await as(ALI, 'select count(*) from iris_pull(0)')).toBe(0)
})

test('the shared key has a limit, and the doors can be closed', async () => {
  await admin('set', { ids: [ALI], daily: 2 })
  const use = async () => (await as(ALI, 'select iris_use($1)', ['ai'])).ok
  expect([await use(), await use(), await use()]).toEqual([true, true, false])
  await admin('config', { shared: false })
  expect((await as(ALI, 'select iris_use($1)', ['ai'])).why).toBe('no-key')
  await admin('config', { app: false })
  expect([(await hello(ALI, 'app')).state, (await hello(ALI, 'web')).state, (await hello(OWNER, 'app')).state]).toEqual(['closed', 'in', 'in'])
  await admin('config', { mode: 'closed', app: true })
  await expect(push(ALI, 'x', '1')).rejects.toThrow('locked')
  await admin('config', { mode: 'open' })
  await admin('set', { ids: [VELI], state: 'waiting' })
  expect((await hello(VELI)).state).toBe('in')
})

test('news, feedback and the log', async () => {
  await admin('tell', { title: 'Merhaba', body: 'x' })
  expect((await hello(ALI)).news[0].title).toBe('Merhaba')
  await as(ALI, 'select iris_say($1, $2)', ['idea', 'şunu ekle'])
  for (let i = 0; i < 2; i++) await as(ALI, 'select iris_say($1, $2)', ['error', 'boom'])
  const [item] = await admin('inbox')
  await admin('answer', { id: item.id, answer: 'tamam', state: 'done' })
  expect((await hello(ALI)).answers[0].answer).toBe('tamam')
  expect((await admin('inbox', { errors: true }))[0].times).toBe(2)
  expect((await admin('log')).map((l: any) => l.what)).toContain('answer')
})
