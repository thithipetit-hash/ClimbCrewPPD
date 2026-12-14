import assert from "node:assert/strict";
import test from "node:test";
import { createChatMessageLoader, startChatPolling } from "../src/lib/chat-message-loader.js";

test("hidden tabs skip initial reads and ticks, visible tabs refresh, cleanup removes listeners", () => {
  let reads = 0;
  let tick;
  let cleared = false;
  const document = new EventTarget();
  document.visibilityState = "hidden";
  const window = {
    setInterval(callback, delay) {
      assert.equal(delay, 5000);
      tick = callback;
      return 123;
    },
    clearInterval(id) {
      assert.equal(id, 123);
      cleared = true;
    },
  };
  const cleanup = startChatPolling(() => { reads++; }, document, window);
  tick();
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(reads, 0);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  tick();
  assert.equal(reads, 2);
  document.visibilityState = "hidden";
  tick();
  assert.equal(reads, 2);
  cleanup();
  assert.equal(cleared, true);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(reads, 2);
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test("concurrent polling shares one request and releases the lock", async () => {
  const first = deferred();
  let calls = 0;
  const load = createChatMessageLoader(() => ++calls === 1 ? first.promise : "next");
  const a = load();
  const b = load();
  await Promise.resolve();
  assert.equal(calls, 1);
  first.resolve("first");
  assert.deepEqual(await Promise.all([a, b]), ["first", "first"]);
  assert.equal(await load(), "next");
  assert.equal(calls, 2);
});

test("a completed mutation requires a fresh read after the pending poll", async () => {
  const first = deferred();
  const second = deferred();
  let calls = 0;
  const load = createChatMessageLoader(() => ++calls === 1 ? first.promise : second.promise);
  const poll = load();
  const mutation = load({ refreshAfterCurrent: true });
  await Promise.resolve();
  assert.equal(calls, 1);
  first.resolve("old");
  assert.equal(await poll, "old");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls, 2);
  second.resolve("new");
  assert.equal(await mutation, "new");
});

test("overlapping refreshes cover every write without publishing superseded data", async () => {
  const reads = Array.from({ length: 3 }, () => ({ started: deferred(), result: deferred() }));
  const published = [];
  let calls = 0;
  const load = createChatMessageLoader(async (_signal, isCurrent) => {
    const read = reads[calls++];
    read.started.resolve();
    const messages = await read.result.promise;
    if (isCurrent()) published.push(messages);
    return messages;
  });

  const poll = load();
  await reads[0].started.promise;
  const firstWrite = load({ refreshAfterCurrent: true });
  const secondWrite = load({ refreshAfterCurrent: true });
  reads[0].result.resolve("before both writes");
  await reads[1].started.promise;
  assert.equal(await poll, "before both writes");
  assert.deepEqual(published, []);
  assert.equal(calls, 2);

  const thirdWrite = load({ refreshAfterCurrent: true });
  const overlappingPoll = load();
  reads[1].result.resolve("after two writes");
  await reads[2].started.promise;
  assert.deepEqual(await Promise.all([firstWrite, secondWrite, overlappingPoll]), Array(3).fill("after two writes"));
  assert.deepEqual(published, []);

  reads[2].result.resolve("after all writes");
  assert.equal(await thirdWrite, "after all writes");
  assert.deepEqual(published, ["after all writes"]);
  assert.equal(calls, 3);
});

test("a failed request releases the lock and allows a forced refresh", async () => {
  const first = deferred();
  let calls = 0;
  const load = createChatMessageLoader(() => ++calls === 1 ? first.promise : "recovered");
  const poll = load();
  const rejected = assert.rejects(poll, /network/);
  const refresh = load({ refreshAfterCurrent: true });
  first.reject(new Error("network"));
  await rejected;
  assert.equal(await refresh, "recovered");
  assert.equal(await load(), "recovered");
  assert.equal(calls, 3);
});

test("a stalled network read is aborted and a mutation can refresh", async () => {
  let calls = 0;
  let firstSignal;
  const load = createChatMessageLoader((signal) => {
    if (++calls > 1) return "fresh";
    firstSignal = signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  }, { timeoutMs: 20 });
  const first = load();
  const failed = assert.rejects(first, { name: "AbortError" });
  const mutation = load({ refreshAfterCurrent: true });
  await failed;
  assert.equal(firstSignal.aborted, true);
  assert.equal(await mutation, "fresh");
  assert.equal(calls, 2);
});
