import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDpopKeyPair, resetDpopKey } from "./dpop";

// jsdom has no IndexedDB: just enough of it for the single key that is stored.
const keys = new Map<string, unknown>();
const request = (result: unknown) => {
  const r = { result, onsuccess: null as null | (() => void) };
  queueMicrotask(() => r.onsuccess?.());
  return r;
};
const store = {
  get: (id: string) => request(keys.get(id)),
  put: (value: unknown, id: string) => request(keys.set(id, value)),
  delete: (id: string) => request(keys.delete(id)),
};

describe("DPoP key pair", () => {
  beforeEach(() => {
    keys.clear();
    vi.stubGlobal("indexedDB", { open: () => request({ transaction: () => ({ objectStore: () => store }), close: () => { } }) });
  });

  it("is generated once for calls that overlap, and kept", async () => {
    const [a, b] = await Promise.all([getDpopKeyPair(), getDpopKeyPair()]);

    expect(a).toBe(b);
    expect(await getDpopKeyPair()).toBe(a);
  });

  it("is replaced after a reset", async () => {
    const first = await getDpopKeyPair();
    await resetDpopKey();

    expect(await getDpopKeyPair()).not.toBe(first);
  });

  it("follows a key that was replaced by another tab", async () => {
    await getDpopKeyPair();
    const other = {};
    keys.set("dpop", other);

    expect(await getDpopKeyPair()).toBe(other);
  });
});
