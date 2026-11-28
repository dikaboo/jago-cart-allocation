import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

// Run the actual SQL functions/triggers in an isolated, in-memory PostgreSQL.
// Only Supabase Auth identity and the Realtime transport are stubbed. No .env,
// remote database, or production credentials are read by this test.
test("replacement windows follow the saved cycle schedule", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const migration = async (name) => {
    const sql = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
    // gen_random_uuid is built into PostgreSQL; PGlite does not need pgcrypto.
    await db.exec(sql.replace("create extension if not exists pgcrypto;", ""));
  };

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create schema realtime;
    create table realtime.test_events (payload jsonb, event text, topic text);
    create function realtime.send(payload jsonb, event text, topic text, private boolean)
    returns void language sql as $$
      insert into realtime.test_events values (payload, event, topic);
    $$;
  `);
  for (const name of [
    "0001_initial_schema", "0002_auth_rls", "0009_admin_custom_cycle_window",
    "0016_email_signup_onboarding", "0020_next_operating_day_schedule",
    "0021_affected_allocations", "0026_replacement_sessions",
    "0027_replacement_window_30_minutes", "0030_replacement_follows_regular_end",
  ]) await migration(name);

  const authIds = {};
  const userIds = {};
  for (const role of ["ADMIN", "REGULAR", "DAILY"]) {
    authIds[role] = randomUUID();
    userIds[role] = randomUUID();
    await db.query("insert into auth.users (id) values ($1)", [authIds[role]]);
    await db.query(`insert into public.users (id, name, role, auth_user_id)
      values ($1, $2::text, $2::text::public.user_role, $3)`, [userIds[role], role, authIds[role]]);
  }
  const sourceCart = randomUUID();
  const targetCart = randomUUID();
  await db.query(`insert into public.carts (id, cart_number, status)
    values ($1, 'BKS-901', 'UNAVAILABLE'), ($2, 'BKS-902', 'ACTIVE')`, [sourceCart, targetCart]);

  const anchor = Date.now();
  const at = (minutes) => new Date(anchor + minutes * 60_000).toISOString();
  const asRole = (role) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [authIds[role] ?? ""]);
  let cycleNumber = 0;
  async function cycle() {
    const id = randomUUID();
    await db.query(`insert into public.allocation_cycles
      (id, allocation_date, regular_start, regular_end, daily_start, daily_end, finalization_time)
      values ($1, date '2100-01-01' + $2::int, $3, $4, $4, $5, $6)`,
    [id, cycleNumber++, at(-60), at(120), at(180), at(240)]);
    return id;
  }
  async function session(cycleId) {
    await asRole("ADMIN");
    const { rows } = await db.query("select public.create_replacement_session($1, $2, $3) as id", [cycleId, userIds.REGULAR, sourceCart]);
    return rows[0].id;
  }
  async function schedule(cycleId, endMinutes, finalMinutes = 180) {
    await asRole("ADMIN");
    await db.query("select public.set_cycle_custom_window($1, $2, $3, $3, $4)",
      [cycleId, at(-60), at(endMinutes), at(finalMinutes)]);
  }
  async function windowFor(id) {
    const { rows } = await db.query(`select replacement_start, replacement_end, status,
      completed_at, replacement_allocation_id from public.replacement_sessions where id = $1`, [id]);
    return rows[0];
  }
  async function expectWindow(id, start, end) {
    const row = await windowFor(id);
    assert.equal(row.replacement_start.toISOString(), at(start));
    assert.equal(row.replacement_end.toISOString(), at(end));
  }
  async function auditCount(id) {
    const { rows } = await db.query(`select count(*)::int as count from public.audit_logs
      where entity_id = $1 and action = 'REPLACEMENT_SESSION_RESCHEDULED'`, [id]);
    return rows[0].count;
  }
  const fix = "0037_sync_replacement_schedule";

  await t.test("migration repairs sessions created before the schedule was changed, once", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await schedule(id, 60);
    await expectWindow(replacement, 120, 150); // Reproduce the reported bug.
    const { rows: before } = await db.query("select * from public.allocation_cycles where id = $1", [id]);
    await asRole(null); // A migration has no signed-in actor.
    await migration(fix);
    await expectWindow(replacement, 60, 90);
    assert.equal(await auditCount(replacement), 1);
    const { rows: after } = await db.query("select * from public.allocation_cycles where id = $1", [id]);
    assert.deepEqual(after, before);
    await migration(fix);
    assert.equal(await auditCount(replacement), 1);
  });

  await t.test("session-first and schedule-first produce the same window", async () => {
    const first = await cycle();
    const firstSession = await session(first);
    await schedule(first, 60);
    const second = await cycle();
    await schedule(second, 60);
    const secondSession = await session(second);
    await expectWindow(firstSession, 60, 90);
    await expectWindow(secondSession, 60, 90);
    await schedule(first, 90);
    await expectWindow(firstSession, 90, 120);
    await expectWindow(secondSession, 60, 90); // Other cycles stay unchanged.
  });

  await t.test("rescheduling records old/new times and broadcasts the update", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await db.exec("truncate realtime.test_events");
    await schedule(id, 30);
    const { rows: audit } = await db.query(`select * from public.audit_logs
      where entity_id = $1 and action = 'REPLACEMENT_SESSION_RESCHEDULED'`, [replacement]);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actor_id, userIds.ADMIN);
    assert.equal(new Date(audit[0].old_value.replacement_start).toISOString(), at(120));
    assert.equal(new Date(audit[0].new_value.replacement_start).toISOString(), at(30));
    const { rows: events } = await db.query(`select * from realtime.test_events
      where event = 'replacement_updated' and payload->>'sessionId' = $1`, [replacement]);
    assert.equal(events.length, 1);
    await schedule(id, 30);
    assert.equal(await auditCount(replacement), 1); // Saving identical times is a no-op.
  });

  await t.test("duration stays at most 30 minutes and follows finalization changes", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await schedule(id, 60, 75);
    await expectWindow(replacement, 60, 75);
    await schedule(id, 60, 180);
    await expectWindow(replacement, 60, 90);
  });

  await t.test("OPEN sessions follow a new window even if the old time has elapsed", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await schedule(id, -40);
    await expectWindow(replacement, -40, -10);
    await schedule(id, 30);
    await expectWindow(replacement, 30, 60);
    assert.equal((await windowFor(replacement)).status, "OPEN");
  });

  await t.test("an already-running OPEN session moves; allocation uses the new times", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await schedule(id, -5);
    await expectWindow(replacement, -5, 25);
    await schedule(id, 20);
    await asRole("REGULAR");
    await assert.rejects(db.query("select * from public.allocate_cart($1, $2)", [id, targetCart]), /REPLACEMENT_WINDOW_CLOSED/);
    await schedule(id, -5);
    await asRole("DAILY");
    await assert.rejects(db.query("select * from public.allocate_cart($1, $2)", [id, targetCart]), /REPLACEMENT_WINDOW_ACTIVE/);
    await asRole("REGULAR");
    const { rows } = await db.query("select * from public.allocate_cart($1, $2)", [id, targetCart]);
    assert.equal(rows[0].allocation_type, "REPLACEMENT");
    const completed = await windowFor(replacement);
    await schedule(id, 50);
    assert.deepEqual(await windowFor(replacement), completed);
    const { rows: allocations } = await db.query("select id from public.allocations where allocation_cycle_id = $1", [id]);
    assert.equal(allocations.length, 1);
    assert.equal(allocations[0].id, rows[0].allocation_id);
  });

  await t.test("COMPLETED, CANCELLED, and EXPIRED sessions keep their history", async () => {
    for (const status of ["COMPLETED", "CANCELLED", "EXPIRED"]) {
      const id = await cycle();
      const replacement = await session(id);
      await db.query("update public.replacement_sessions set status = $2, completed_at = now() where id = $1", [replacement, status]);
      const before = await windowFor(replacement);
      await schedule(id, 60);
      await migration(fix);
      assert.deepEqual(await windowFor(replacement), before);
      assert.equal(await auditCount(replacement), 0);
    }
  });

  await t.test("an existing cart assignment is preserved even if its session is still OPEN", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await db.query(`insert into public.allocations (allocation_cycle_id, cart_id, user_id, allocation_type)
      values ($1, $2, $3, 'REGULAR')`, [id, targetCart, userIds.REGULAR]);
    await schedule(id, 60);
    await expectWindow(replacement, 120, 150);
    assert.equal(await auditCount(replacement), 0);
  });

  await t.test("closing or editing a historical cycle does not reschedule its sessions", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await asRole("ADMIN");
    await db.query("select public.set_cycle_override($1, 'CLOSE_NOW')", [id]);
    await migration(fix);
    await expectWindow(replacement, 120, 150);
    const historical = await cycle();
    const oldSession = await session(historical);
    await db.query(`update public.allocation_cycles set regular_end = $2, finalization_time = $3 where id = $1`, [historical, at(-120), at(-60)]);
    await migration(fix);
    await expectWindow(oldSession, 120, 150);
  });

  await t.test("manual opening and reopening also synchronize the session", async () => {
    const id = await cycle();
    const replacement = await session(id);
    await asRole("ADMIN");
    for (const action of ["OPEN_REGULAR_NOW", "OPEN_DAILY_NOW", "CLOSE_NOW", "OPEN_REGULAR_NOW"]) {
      await db.query("select public.set_cycle_override($1, $2)", [id, action]);
      if (action === "CLOSE_NOW") continue;
      const { rows } = await db.query(`select rs.replacement_start = c.regular_end as aligned,
        rs.replacement_end = least(c.regular_end + interval '30 minutes', c.finalization_time) as capped
        from public.replacement_sessions rs join public.allocation_cycles c on c.id = rs.allocation_cycle_id
        where rs.id = $1`, [replacement]);
      assert.deepEqual(rows[0], { aligned: true, capped: true });
    }
  });

  await t.test("non-admins still cannot reschedule cycles or invoke the trigger function", async () => {
    const id = await cycle();
    await asRole("REGULAR");
    await assert.rejects(db.query("select public.set_cycle_custom_window($1, $2, $3, $3, $4)", [id, at(-60), at(60), at(180)]), /ADMIN_ONLY/);
    const { rows } = await db.query(`select
      has_function_privilege('anon', 'public.sync_replacement_sessions_with_cycle()', 'execute') as anon,
      has_function_privilege('authenticated', 'public.sync_replacement_sessions_with_cycle()', 'execute') as authenticated`);
    assert.deepEqual(rows[0], { anon: false, authenticated: false });
  });
});
