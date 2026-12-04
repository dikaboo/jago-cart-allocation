import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { planDueReminders } from "../lib/push-reminders.ts";
import { createVapidAuthorizationHeader, encryptWebPushPayload } from "../lib/web-push.ts";

test("RFC 8292 VAPID JWT & RFC 8291 aes128gcm round-trip", () => {
  // 1. Generate server VAPID keys
  const vapidEcdh = crypto.createECDH("prime256v1");
  const vapidPubRaw = vapidEcdh.generateKeys();
  const vapidPrivRaw = vapidEcdh.getPrivateKey();

  const vapid = {
    publicKey: vapidPubRaw.toString("base64url"),
    privateKey: vapidPrivRaw.toString("base64url"),
    subject: "mailto:admin@jagocoffee.com",
  };

  const authHeader = createVapidAuthorizationHeader("https://fcm.googleapis.com/fcm/send/abc", vapid);
  assert.match(authHeader, /^vapid t=[^,]+, k=/);

  const token = authHeader.slice("vapid t=".length, authHeader.indexOf(", k="));
  const [h64, p64, s64] = token.split(".");
  const payloadJson = JSON.parse(Buffer.from(p64, "base64url").toString("utf8"));
  assert.equal(payloadJson.aud, "https://fcm.googleapis.com");
  assert.equal(payloadJson.sub, "mailto:admin@jagocoffee.com");

  const pubKeyObj = crypto.createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: vapidPubRaw.subarray(1, 33).toString("base64url"),
      y: vapidPubRaw.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  });
  const verified = crypto.verify(
    "sha256",
    Buffer.from(`${h64}.${p64}`),
    { key: pubKeyObj, dsaEncoding: "ieee-p1363" },
    Buffer.from(s64, "base64url"),
  );
  assert.equal(verified, true);

  // 2. Subscriber keys & RFC 8291 encryption/decryption round-trip
  const uaEcdh = crypto.createECDH("prime256v1");
  const uaPublic = uaEcdh.generateKeys();
  const uaAuth = crypto.randomBytes(16);

  const message = JSON.stringify({ title: "Sesi Regular dibuka 5 menit lagi", body: "18.00 WIB" });
  const body = encryptWebPushPayload(
    Buffer.from(message, "utf8"),
    uaPublic.toString("base64url"),
    uaAuth.toString("base64url"),
  );

  // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1) || asPublic(65) || ciphertext+tag
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body[20];
  assert.equal(rs, 4096);
  assert.equal(idlen, 65);

  const asPublic = body.subarray(21, 21 + idlen);
  const encryptedWithTag = body.subarray(21 + idlen);
  const ciphertext = encryptedWithTag.subarray(0, encryptedWithTag.length - 16);
  const tag = encryptedWithTag.subarray(encryptedWithTag.length - 16);

  const sharedSecret = uaEcdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", sharedSecret, uaAuth, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  assert.equal(decrypted[decrypted.length - 1], 0x02);
  assert.equal(decrypted.subarray(0, decrypted.length - 1).toString("utf8"), message);
});

test("H-5m planner follows Regular, Replacement, Daily & custom 18.00 schedule", () => {
  const cycle = {
    id: "cycle-1",
    allocation_date: "2026-12-04",
    status: "REGULAR_OPEN",
    regular_start: "2026-12-03T18:00:00+07:00", // Moved from 20.00 to 18.00 WIB!
    regular_end: "2026-12-03T20:00:00+07:00",
    daily_start: "2026-12-03T20:30:00+07:00",
    daily_end: "2026-12-03T21:30:00+07:00",
  };

  const users = [
    { id: "reg-1", name: "Andi", role: "REGULAR", status: "ACTIVE" },
    { id: "reg-2", name: "Budi (Sudah Pilih)", role: "REGULAR", status: "ACTIVE" },
    { id: "reg-repl", name: "Candra (Replacement)", role: "REGULAR", status: "ACTIVE" },
    { id: "daily-1", name: "Deni", role: "DAILY", status: "ACTIVE" },
    { id: "pending-1", name: "Eka", role: "REGULAR", status: "PENDING" },
    { id: "admin-1", name: "Admin", role: "ADMIN", status: "ACTIVE" },
  ];

  const replacementSessions = [
    {
      id: "repl-1",
      user_id: "reg-repl",
      status: "OPEN",
      replacement_start: "2026-12-03T20:00:00+07:00",
      replacement_end: "2026-12-03T20:30:00+07:00",
    },
  ];

  // 1. At 17:55:30 WIB (4.5m before shifted 18:00 Regular start)
  const atRegOpen = planDueReminders({
    nowMs: Date.parse("2026-12-03T17:55:30+07:00"),
    cycle,
    users,
    allocations: [],
    replacementSessions,
    availableCartCount: 40,
  });
  // Both reg-1 and reg-2 get REGULAR_OPEN_5M (reg-repl is in replacement, pending-1 is pending, daily-1 is daily)
  assert.deepEqual(
    atRegOpen.map((r) => [r.userId, r.kind]),
    [
      ["reg-1", "REGULAR_OPEN_5M"],
      ["reg-2", "REGULAR_OPEN_5M"],
    ],
  );
  assert.match(atRegOpen[0].body, /18\.00 WIB/);

  // 2. At 19:56:00 WIB (4m before Regular close AND 4m before Replacement open!)
  const atTransition = planDueReminders({
    nowMs: Date.parse("2026-12-03T19:56:00+07:00"),
    cycle,
    users,
    allocations: [{ user_id: "reg-2", cart_id: "c-2", status: "ALLOCATED" }],
    replacementSessions,
    availableCartCount: 39,
  });
  // reg-1 hasn't picked -> gets REGULAR_CLOSE_5M; reg-2 already picked -> skipped; reg-repl -> gets REPLACEMENT_OPEN_5M!
  assert.deepEqual(
    atTransition.map((r) => [r.userId, r.kind]),
    [
      ["reg-1", "REGULAR_CLOSE_5M"],
      ["reg-repl", "REPLACEMENT_OPEN_5M"],
    ],
  );

  // 3. At 20:26:00 WIB (4m before Replacement close AND 4m before Daily open!)
  const atDailyOpen = planDueReminders({
    nowMs: Date.parse("2026-12-03T20:26:00+07:00"),
    cycle,
    users,
    allocations: [],
    replacementSessions,
    availableCartCount: 15,
  });
  assert.deepEqual(
    atDailyOpen.map((r) => [r.userId, r.kind]),
    [
      ["reg-repl", "REPLACEMENT_CLOSE_5M"],
      ["daily-1", "DAILY_OPEN_5M"],
    ],
  );

  // 4. At 21:26:00 WIB (4m before Daily close)
  const atDailyClose = planDueReminders({
    nowMs: Date.parse("2026-12-03T21:26:00+07:00"),
    cycle,
    users,
    allocations: [],
    replacementSessions,
    availableCartCount: 5,
  });
  assert.deepEqual(
    atDailyClose.map((r) => [r.userId, r.kind]),
    [["daily-1", "DAILY_CLOSE_5M"]],
  );
});

test("0038_web_push_reminders migration is additive and deduplicates by target_timestamp", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
  `);

  for (const name of ["0001_initial_schema", "0002_auth_rls", "0038_web_push_reminders"]) {
    const sql = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
    await db.exec(sql.replace("create extension if not exists pgcrypto;", ""));
  }

  const userId = crypto.randomUUID();
  const cycleId = crypto.randomUUID();

  await db.query(
    `insert into public.users (id, employee_id, name, role, status) values ($1, '1001', 'Mitra Satu', 'REGULAR', 'ACTIVE')`,
    [userId],
  );
  await db.query(
    `insert into public.allocation_cycles (id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time)
     values ($1, '2026-12-04', 'REGULAR_OPEN', '2026-12-03T18:00:00+07:00', '2026-12-03T20:00:00+07:00', '2026-12-03T20:30:00+07:00', '2026-12-03T21:30:00+07:00', '2026-12-03T21:30:00+07:00')`,
    [cycleId],
  );

  // Deduplicates identical (cycle, user, kind, target_timestamp)
  await db.query(
    `insert into public.push_notification_logs (allocation_cycle_id, user_id, reminder_kind, target_timestamp)
     values ($1, $2, 'REGULAR_OPEN_5M', '2026-12-03T18:00:00+07:00')
     on conflict do nothing`,
    [cycleId, userId],
  );
  await db.query(
    `insert into public.push_notification_logs (allocation_cycle_id, user_id, reminder_kind, target_timestamp)
     values ($1, $2, 'REGULAR_OPEN_5M', '2026-12-03T18:00:00+07:00')
     on conflict do nothing`,
    [cycleId, userId],
  );

  // Allows a new log if Admin shifts schedule to 19:00 WIB!
  await db.query(
    `insert into public.push_notification_logs (allocation_cycle_id, user_id, reminder_kind, target_timestamp)
     values ($1, $2, 'REGULAR_OPEN_5M', '2026-12-03T19:00:00+07:00')
     on conflict do nothing`,
    [cycleId, userId],
  );

  const { rows } = await db.query(
    `select count(*)::int as cnt from public.push_notification_logs where allocation_cycle_id = $1 and user_id = $2`,
    [cycleId, userId],
  );
  assert.equal(rows[0].cnt, 2);
});

test("0039_default_schedule_1800_2130 creates and restores 18:00–21:00 Regular & 21:30–23:00 Daily", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
  `);

  for (const name of [
    "0001_initial_schema",
    "0002_auth_rls",
    "0020_next_operating_day_schedule",
    "0039_default_schedule_1800_2130",
  ]) {
    const sql = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
    await db.exec(sql.replace("create extension if not exists pgcrypto;", ""));
  }

  const adminAuthId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  await db.query("insert into auth.users (id) values ($1)", [adminAuthId]);
  await db.query(
    "insert into public.users (id, employee_id, name, role, status, auth_user_id) values ($1, 'adm1', 'Admin', 'ADMIN', 'ACTIVE', $2)",
    [adminId, adminAuthId],
  );
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [adminAuthId]);

  const { rows: created } = await db.query("select public.ensure_next_allocation_cycle() as id");
  const cycleId = created[0].id;

  const { rows: check1 } = await db.query(
    `select
      to_char(timezone('Asia/Jakarta', regular_start), 'HH24:MI') as reg_start,
      to_char(timezone('Asia/Jakarta', regular_end), 'HH24:MI') as reg_end,
      to_char(timezone('Asia/Jakarta', daily_start), 'HH24:MI') as daily_start,
      to_char(timezone('Asia/Jakarta', daily_end), 'HH24:MI') as daily_end
     from public.allocation_cycles where id = $1`,
    [cycleId],
  );
  assert.deepEqual(check1[0], {
    reg_start: "18:00",
    reg_end: "21:00",
    daily_start: "21:30",
    daily_end: "23:00",
  });

  // Override then RESTORE_NORMAL
  await db.query("select public.set_cycle_override($1, 'OPEN_REGULAR_NOW')", [cycleId]);
  await db.query("select public.set_cycle_override($1, 'RESTORE_NORMAL')", [cycleId]);

  const { rows: check2 } = await db.query(
    `select
      to_char(timezone('Asia/Jakarta', regular_start), 'HH24:MI') as reg_start,
      to_char(timezone('Asia/Jakarta', regular_end), 'HH24:MI') as reg_end,
      to_char(timezone('Asia/Jakarta', daily_start), 'HH24:MI') as daily_start,
      to_char(timezone('Asia/Jakarta', daily_end), 'HH24:MI') as daily_end
     from public.allocation_cycles where id = $1`,
    [cycleId],
  );
  assert.deepEqual(check2[0], {
    reg_start: "18:00",
    reg_end: "21:00",
    daily_start: "21:30",
    daily_end: "23:00",
  });
});

test("0040_regular_home_carts_and_swaps locks home carts, swaps 1-day atomically, and detaches on resign", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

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
    "0001_initial_schema",
    "0002_auth_rls",
    "0016_email_signup_onboarding",
    "0020_next_operating_day_schedule",
    "0021_affected_allocations",
    "0026_replacement_sessions",
    "0027_replacement_window_30_minutes",
    "0030_replacement_follows_regular_end",
    "0040_regular_home_carts_and_swaps",
  ]) {
    const sql = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
    await db.exec(sql.replace("create extension if not exists pgcrypto;", ""));
  }

  const mkUser = async (name, role) => {
    const authId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    await db.query("insert into auth.users (id) values ($1)", [authId]);
    await db.query(
      "insert into public.users (id, employee_id, name, role, status, auth_user_id) values ($1, $2, $3, $4, 'ACTIVE', $5)",
      [userId, name.toLowerCase(), name, role, authId],
    );
    return { authId, userId };
  };

  const asAuth = (authId) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [authId]);

  const admin = await mkUser("Admin", "ADMIN");
  const andi = await mkUser("Andi", "REGULAR");
  const budi = await mkUser("Budi", "REGULAR");
  const candra = await mkUser("Candra", "REGULAR");
  const deniDaily = await mkUser("Deni", "DAILY");

  const cart17 = crypto.randomUUID();
  const cart42 = crypto.randomUUID();
  const cart99 = crypto.randomUUID();
  await db.query(
    "insert into public.carts (id, cart_number, status) values ($1, 'BKS-017', 'ACTIVE'), ($2, 'BKS-042', 'ACTIVE'), ($3, 'BKS-099', 'ACTIVE')",
    [cart17, cart42, cart99],
  );

  // 1. Admin assigns home carts: Andi -> BKS-017, Budi -> BKS-042, Candra -> BKS-099
  await asAuth(admin.authId);
  await db.query("select * from public.admin_set_cart_holder($1, $2)", [cart17, andi.userId]);
  await db.query("select * from public.admin_set_cart_holder($1, $2)", [cart42, budi.userId]);
  await db.query("select * from public.admin_set_cart_holder($1, $2)", [cart99, candra.userId]);

  // Create an active Regular window right now
  const now = Date.now();
  const at = (mins) => new Date(now + mins * 60_000).toISOString();
  const cycleId = crypto.randomUUID();
  await db.query(
    `insert into public.allocation_cycles (id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time)
     values ($1, '2099-05-01', 'REGULAR_OPEN', $2, $3, $4, $5, $6)`,
    [cycleId, at(-30), at(60), at(90), at(180), at(900)],
  );

  // 2. Andi CANNOT accidentally click Budi's BKS-042 during Regular window!
  await asAuth(andi.authId);
  await assert.rejects(
    db.query("select * from public.allocate_cart($1, $2)", [cycleId, cart42]),
    /NOT_ASSIGNED_HOME_CART/,
  );

  // Andi CAN confirm his own home cart BKS-017
  const { rows: andiConfirm } = await db.query("select * from public.allocate_cart($1, $2)", [cycleId, cart17]);
  assert.equal(andiConfirm[0].cart_number, "BKS-017");

  // 3. Andi requests a 1-day mutual swap with Budi's BKS-042 (even before Budi confirmed BKS-042!)
  const { rows: swapCreated } = await db.query(
    "select public.create_cart_swap_request($1, $2, 'Tukar rute sehari') as id",
    [cycleId, cart42],
  );
  const swapId = swapCreated[0].id;

  // Andi cannot approve his own swap request
  await assert.rejects(
    db.query("select * from public.respond_cart_swap_request($1, 'ACCEPT')", [swapId]),
    /ONLY_TARGET_CAN_RESPOND/,
  );

  // Budi accepts -> atomic 1-day swap!
  await asAuth(budi.authId);
  const { rows: accepted } = await db.query("select * from public.respond_cart_swap_request($1, 'ACCEPT')", [swapId]);
  assert.equal(accepted[0].new_status, "ACCEPTED");

  const { rows: todayAllocs } = await db.query(
    `select user_id, cart_id from public.allocations
     where allocation_cycle_id = $1 and affected_at is null order by user_id`,
    [cycleId],
  );
  const allocMap = new Map(todayAllocs.map((r) => [r.user_id, r.cart_id]));
  assert.equal(allocMap.get(andi.userId), cart42); // Andi got BKS-042 today!
  assert.equal(allocMap.get(budi.userId), cart17); // Budi got BKS-017 today!

  // Permanent home carts remain intact for tomorrow!
  const { rows: holders } = await db.query("select id, assigned_user_id from public.carts where id in ($1, $2)", [
    cart17,
    cart42,
  ]);
  const holderMap = new Map(holders.map((r) => [r.id, r.assigned_user_id]));
  assert.equal(holderMap.get(cart17), andi.userId);
  assert.equal(holderMap.get(cart42), budi.userId);

  // 4. Test ACCEPT_LEND (Borrow cart from off-duty Regular owner):
  // Suppose on a new cycle, Budi (BKS-042) borrows Candra's BKS-099 because Candra is off tomorrow!
  const cycle2 = crypto.randomUUID();
  await db.query(
    `insert into public.allocation_cycles (id, allocation_date, status, regular_start, regular_end, daily_start, daily_end, finalization_time)
     values ($1, '2099-05-02', 'REGULAR_OPEN', $2, $3, $4, $5, $6)`,
    [cycle2, at(-30), at(60), at(90), at(180), at(900)],
  );

  // Even if Budi confirmed BKS-042 first, then asked Candra for BKS-099:
  await asAuth(budi.authId);
  await db.query("select * from public.allocate_cart($1, $2)", [cycle2, cart42]);
  const { rows: lendReq } = await db.query(
    "select public.create_cart_swap_request($1, $2, 'Pinjam cart ya, katanya besok libur') as id",
    [cycle2, cart99],
  );

  // Candra approves with ACCEPT_LEND (Candra is off-duty!)
  await asAuth(candra.authId);
  const { rows: lendRes } = await db.query(
    "select * from public.respond_cart_swap_request($1, 'ACCEPT_LEND')",
    [lendReq[0].id],
  );
  assert.equal(lendRes[0].new_status, "ACCEPTED_LEND");

  // Budi now holds BKS-099, Candra has NO allocation, AND Budi's BKS-042 is now FREE for Daily!
  const { rows: cycle2Allocs } = await db.query(
    "select user_id, cart_id from public.allocations where allocation_cycle_id = $1 and affected_at is null",
    [cycle2],
  );
  assert.deepEqual(cycle2Allocs, [{ user_id: budi.userId, cart_id: cart99 }]);

  // Move cycle2 into Daily window -> Daily rider Deni CAN now pick Budi's vacated BKS-042!
  await db.query(
    "update public.allocation_cycles set regular_start = $2, regular_end = $3, daily_start = $4, daily_end = $5, status = 'DAILY_OPEN' where id = $1",
    [cycle2, at(-180), at(-60), at(-15), at(60)],
  );
  await asAuth(deniDaily.authId);
  const { rows: dailyPickVacated } = await db.query("select * from public.allocate_cart($1, $2)", [cycle2, cart42]);
  assert.equal(dailyPickVacated[0].cart_number, "BKS-042");

  // 5. Resign handling: deactivating Andi automatically detaches BKS-017 so a new Regular rider can take over!
  await db.query("update public.users set status = 'INACTIVE' where id = $1", [andi.userId]);
  const { rows: afterResign } = await db.query("select assigned_user_id from public.carts where id = $1", [cart17]);
  assert.equal(afterResign[0].assigned_user_id, null);
});
