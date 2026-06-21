
class FakeDB {
  constructor() { this._cmd = new Proxy({}, { get: (_, k) => ({}) }); }
  get cmd() { return this._cmd; }
  collection() {
    return {
      where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }), get: async () => ({ data: [] }) }),
      doc: () => ({ get: async () => ({ data: null }), update: async () => ({ }), add: async () => ({ }), remove: async () => ({ }), set: async () => ({ }) }),
      add: async () => ({ }),
      limit: () => ({ get: async () => ({ data: [] }) }),
      get: async () => ({ data: [] })
    };
  }
}
module.exports = {
  init: () => {},
  DYNAMIC_CURRENT_ENV: "mock",
  database: () => new FakeDB(),
  callFunction: async () => ({ result: { ok: false, error: { code: "MOCK", message: "noop" } } })
};
