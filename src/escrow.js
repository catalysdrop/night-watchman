// Sample escrow module: the kind of code Night Watchman guards overnight.
// Deterministic state machine, no I/O, fully unit-tested.
export const EscrowState = Object.freeze({
  FUNDED: "funded",
  RELEASED: "released",
  REFUNDED: "refunded",
  DISPUTED: "disputed",
});

export function createEscrow({ id, client, agent, amount }) {
  if (!id || !client || !agent) throw new Error("id, client and agent are required");
  if (client === agent) throw new Error("client and agent must differ");
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("amount must be positive");
  return { id, client, agent, amount, state: EscrowState.FUNDED, history: ["funded"] };
}

function transition(escrow, from, to, label) {
  if (!from.includes(escrow.state)) {
    throw new Error(`cannot ${label} an escrow in state ${escrow.state}`);
  }
  return { ...escrow, state: to, history: [...escrow.history, label] };
}

export const release = (e) => transition(e, [EscrowState.FUNDED], EscrowState.RELEASED, "released");
export const refund = (e) => transition(e, [EscrowState.FUNDED, EscrowState.DISPUTED], EscrowState.REFUNDED, "refunded");
export const dispute = (e) => transition(e, [EscrowState.FUNDED], EscrowState.DISPUTED, "disputed");
export const settleDispute = (e, toAgent) =>
  transition(e, [EscrowState.DISPUTED], toAgent ? EscrowState.RELEASED : EscrowState.REFUNDED, toAgent ? "released" : "refunded");
export const isTerminal = (e) => e.state === EscrowState.RELEASED || e.state === EscrowState.REFUNDED;
