import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDpopProof } from "../security/dpop";
import { requestPost } from "./Requests";

vi.mock("../security/dpop", () => ({ createDpopProof: vi.fn(async () => "proof") }));

const fetchMock = vi.fn(async () => new Response("{}"));
const sentHeaders = () => (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Headers;

describe("requestPost with authentication", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("sends the access token and binds the proof to it", async () => {
    await requestPost("https://api.test/a", "{}", true, "token");

    expect(createDpopProof).toHaveBeenLastCalledWith("POST", "https://api.test/a", "token", undefined);
    expect(sentHeaders().get("Authorization")).toBe("DPoP token");
    expect(sentHeaders().get("DPoP")).toBe("proof");
  });

  it("sends no Authorization header without an access token", async () => {
    await requestPost("https://api.test/a", "{}", true);

    expect(sentHeaders().has("Authorization")).toBe(false);
  });
});
