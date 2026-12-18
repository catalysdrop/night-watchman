import { test } from "node:test";
import assert from "node:assert/strict";
import { createEscrow, release, refund, dispute, settleDispute, isTerminal } from "../src/escrow.js";

const base = () => createEscrow({ id: "j1", client: "c", agent: "a", amount: 10 });
test("create validates input", () => {
  assert.throws(() => createEscrow({ id: "", client: "c", agent: "a", amount: 1 }));
  assert.throws(() => createEscrow({ id: "x", client: "c", agent: "c", amount: 1 }));
  assert.throws(() => createEscrow({ id: "x", client: "c", agent: "a", amount: 0 }));
  assert.equal(base().state, "funded");
});
test("release and refund are terminal", () => {
  assert.equal(isTerminal(release(base())), true);
  assert.equal(isTerminal(refund(base())), true);
  assert.throws(() => release(release(base())));
});
test("dispute settles both ways", () => {
  assert.equal(settleDispute(dispute(base()), true).state, "released");
  assert.equal(settleDispute(dispute(base()), false).state, "refunded");
  assert.equal(refund(dispute(base())).state, "refunded");
  assert.throws(() => dispute(release(base())));
});
