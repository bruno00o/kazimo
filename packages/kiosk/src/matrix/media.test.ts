import { afterEach, describe, expect, jest, spyOn, test } from "bun:test";
import type { MatrixClient } from "matrix-js-sdk";
import { plainMediaUrl } from "./media";

const client = {
  mxcUrlToHttp: (mxc: string) => mxc.replace("mxc://", "https://example.org/media/"),
  getAccessToken: () => "none",
} as unknown as MatrixClient;

const serve = (answer: (init: RequestInit) => Promise<Response>) =>
  spyOn(globalThis, "fetch").mockImplementation(((_input: unknown, init: RequestInit) =>
    answer(init)) as unknown as typeof fetch);

describe("a media that does not come", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("a network cut gives nothing instead of an error, and the next try works", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    const fetched = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await plainMediaUrl(client, "mxc://example.org/cut")).toBeNull();
    fetched.mockRestore();
    serve(async () => new Response("photo"));
    expect(await plainMediaUrl(client, "mxc://example.org/cut")).toStartWith("blob:");
  });

  test("a body cut halfway gives nothing either", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    serve(async () => {
      const body = new ReadableStream({ start: (stream) => stream.error(new Error("reset")) });
      return new Response(body);
    });
    expect(await plainMediaUrl(client, "mxc://example.org/half")).toBeNull();
  });

  test("a download has a time limit", async () => {
    let signal: AbortSignal | null | undefined;
    serve(async (init) => {
      signal = init.signal;
      return new Response("photo");
    });
    await plainMediaUrl(client, "mxc://example.org/slow");
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});
