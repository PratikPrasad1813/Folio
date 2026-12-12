import assert from "node:assert/strict";
import test from "node:test";
import {
  clampSyncTimestamp,
  continuationCursor,
  finishedCursor,
  isPermanentSyncFailure,
  MAX_FUTURE_SKEW_MS,
  PermanentSyncError,
  PULL_COMMIT_WINDOW_MS,
  sqlState,
} from "./sync-safety";

test("a timestamp from a fast clock is capped a few minutes ahead", () => {
  const now = new Date("2026-12-11T10:00:00.000Z");
  const dayAhead = new Date("2026-12-12T10:00:00.000Z");
  assert.equal(clampSyncTimestamp(dayAhead, now).getTime(), now.getTime() + MAX_FUTURE_SKEW_MS);
});

test("normal and past timestamps are left alone", () => {
  const now = new Date("2026-12-11T10:00:00.000Z");
  const past = new Date("2026-12-10T09:00:00.000Z");
  const soon = new Date("2026-12-11T10:02:00.000Z");
  assert.equal(clampSyncTimestamp(past, now), past);
  assert.equal(clampSyncTimestamp(soon, now), soon);
});

test("sqlState finds the code on the error or on its cause", () => {
  assert.equal(sqlState({ code: "23503" }), "23503");
  assert.equal(sqlState({ message: "wrapped", cause: { code: "40P01" } }), "40P01");
  assert.equal(sqlState(new Error("plain")), null);
  assert.equal(sqlState({ code: "ECONNRESET" }), null);
  assert.equal(sqlState(null), null);
});

test("only bad-data and constraint errors are permanent", () => {
  assert.equal(isPermanentSyncFailure({ cause: { code: "23503" } }), true); // foreign key
  assert.equal(isPermanentSyncFailure({ code: "23505" }), true); // unique
  assert.equal(isPermanentSyncFailure({ code: "22P02" }), true); // bad text for a type
  assert.equal(isPermanentSyncFailure(new PermanentSyncError("no payload")), true);
});

test("deadlocks, timeouts and lost connections are retried, never rejected", () => {
  assert.equal(isPermanentSyncFailure({ code: "40P01" }), false); // deadlock
  assert.equal(isPermanentSyncFailure({ cause: { code: "55P03" } }), false); // lock timeout
  assert.equal(isPermanentSyncFailure({ code: "57014" }), false); // statement timeout
  assert.equal(isPermanentSyncFailure({ code: "57P01" }), false); // server restart
  assert.equal(isPermanentSyncFailure({ code: "ECONNRESET" }), false);
  assert.equal(isPermanentSyncFailure(new Error("something odd")), false);
});

test("a cut-short pull resumes just before its last row", () => {
  const last = new Date("2026-12-11T10:00:00.500Z");
  assert.equal(continuationCursor(last), "2026-12-11T10:00:00.499Z");
});

test("a finished pull hands back a cursor slightly in the past", () => {
  const now = new Date("2026-12-11T10:00:30.000Z");
  assert.equal(new Date(finishedCursor(now)).getTime(), now.getTime() - PULL_COMMIT_WINDOW_MS);
});
