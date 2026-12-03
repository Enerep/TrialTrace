import { describe, expect, it } from "vitest";
import { UpstreamError, withDeadline } from "./http";

const after = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("withDeadline", () => {
  it("returns the value when the upstream answers in time", async () => {
    await expect(withDeadline(after(5, "ok"), 200, "ChEMBL")).resolves.toBe("ok");
  });

  it("gives up with a named UpstreamError when the upstream is too slow", async () => {
    const err = await withDeadline(after(200, "late"), 10, "ChEMBL").catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err.message).toBe("ChEMBL: no response within 0.01s");
  });

  it("passes upstream failures through unchanged", async () => {
    const boom = new UpstreamError("ChEMBL", "HTTP 500");
    await expect(withDeadline(Promise.reject(boom), 200, "ChEMBL")).rejects.toBe(boom);
  });
});
