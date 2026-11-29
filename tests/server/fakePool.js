// Helper (not a test file): stands in for the Postgres pool so the data layer
// and controllers run with nothing leaving the process. `state.answer(text,
// params)` returns a result ({ rows }) or throws; every statement is recorded
// in `state.calls`. Transactions go through the same answer (begin/commit too).
import { setPoolForTests } from '../../server/db/postgres.js';

export function installFakePool() {
  const state = { calls: [], answer: () => ({ rows: [] }) };
  const query = async (text, params) => {
    state.calls.push({ text: String(text), params });
    const result = await state.answer(String(text), params);
    return result || { rows: [] };
  };
  setPoolForTests({ query, connect: async () => ({ query, release() {} }) });
  return state;
}

export function removeFakePool() {
  setPoolForTests(null);
}

/** A connection failure, as pg reports it. */
export function outage() {
  throw new Error('connect ECONNREFUSED 127.0.0.1:9');
}
