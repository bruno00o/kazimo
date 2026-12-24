import { afterAll, describe, expect, test } from "bun:test";
import {
  createServer,
  type Http2Server,
  type Http2ServerRequest,
  type Http2ServerResponse,
} from "node:http2";
import {
  type AddressInfo,
  connect as connectTcp,
  createServer as createTcpServer,
  type Socket,
} from "node:net";
import { deliver, transportFor } from "./apns";
import { createHttp2Client } from "./http2";

const started = new Promise<{ server: Http2Server; port: number; seen: Record<string, string>[] }>(
  (resolve) => {
    const seen: Record<string, string>[] = [];
    const server = createServer((request, response) => {
      seen.push(request.headers as Record<string, string>);
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const body = Buffer.concat(chunks).toString();
        if (request.url === "/3/device/dead") {
          response.writeHead(410, { "content-type": "application/json" });
          response.end('{"reason":"Unregistered"}');
          return;
        }
        response.writeHead(200);
        response.end(body);
      });
    });
    server.listen(0, () => {
      const address = server.address();
      resolve({ server, port: typeof address === "object" && address ? address.port : 0, seen });
    });
  },
);

afterAll(async () => {
  const { server } = await started;
  server.close();
});

describe("createHttp2Client", () => {
  test("posts over http2 and reads the status and body back", async () => {
    const { port } = await started;
    const client = createHttp2Client(`http://localhost:${port}`);
    const response = await client.send(`http://localhost:${port}/3/device/alive`, {
      method: "POST",
      headers: { "apns-topic": "dev.kazimo.family.voip" },
      body: '{"v":1}',
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"v":1}');
    client.close();
  });

  test("carries the apns headers on the stream", async () => {
    const { port, seen } = await started;
    const client = createHttp2Client(`http://localhost:${port}`);
    await client.send(`http://localhost:${port}/3/device/alive`, {
      method: "POST",
      headers: { "apns-push-type": "voip", "apns-priority": "10" },
      body: "{}",
    });
    const headers = seen.at(-1) as Record<string, string>;
    expect(headers["apns-push-type"]).toBe("voip");
    expect(headers[":path"]).toBe("/3/device/alive");
    expect(headers[":method"]).toBe("POST");
    client.close();
  });

  test("surfaces an apns rejection as a status, not an exception", async () => {
    const { port } = await started;
    const client = createHttp2Client(`http://localhost:${port}`);
    const response = await client.send(`http://localhost:${port}/3/device/dead`, {
      method: "POST",
      headers: {},
      body: "{}",
    });
    expect(response.status).toBe(410);
    expect(await response.text()).toBe('{"reason":"Unregistered"}');
    client.close();
  });

  test("reuses one session across pushes", async () => {
    const { port } = await started;
    const client = createHttp2Client(`http://localhost:${port}`);
    const send = () =>
      client.send(`http://localhost:${port}/3/device/alive`, { method: "POST", headers: {}, body: "{}" });
    const [first, second] = await Promise.all([send(), send()]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    client.close();
  });

  test("rejects when the endpoint cannot be reached", async () => {
    const client = createHttp2Client("http://localhost:1");
    expect(
      client.send("http://localhost:1/3/device/alive", { method: "POST", headers: {}, body: "{}" }),
    ).rejects.toThrow();
  });
});

const listening = (server: { listen: (port: number, done: () => void) => unknown }) =>
  new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });

const portOf = (server: { address: () => unknown }): number => (server.address() as AddressInfo).port;

type Answer = (request: Http2ServerRequest, response: Http2ServerResponse) => void;

const appleBehindARouter = async (answer: Answer) => {
  const apple = createServer((request, response) => {
    request.resume();
    request.on("end", () => answer(request, response));
  });
  await listening(apple);
  const lines: { phoneSide: Socket; appleSide: Socket; cut: boolean }[] = [];
  const router = createTcpServer((phoneSide) => {
    const line = { phoneSide, appleSide: connectTcp(portOf(apple)), cut: false };
    lines.push(line);
    phoneSide.on("data", (chunk) => {
      if (!line.cut) line.appleSide.write(chunk);
    });
    line.appleSide.on("data", (chunk) => {
      if (!line.cut) phoneSide.write(chunk);
    });
    phoneSide.on("error", () => {});
    line.appleSide.on("error", () => {});
  });
  await listening(router);
  const origin = `http://127.0.0.1:${portOf(router)}`;
  const client = createHttp2Client(origin);
  return {
    lines,
    push: (path: string, timeoutMs: number) =>
      deliver(client.send, `${origin}${path}`, { method: "POST", headers: {}, body: "{}" }, timeoutMs),
    stop: () => {
      client.close();
      for (const line of lines) {
        line.phoneSide.destroy();
        line.appleSide.destroy();
      }
      router.close();
      apple.close();
    },
  };
};

const accept: Answer = (_request, response) => {
  response.writeHead(200);
  response.end();
};

describe("a connection that dies", () => {
  test("without a word, is left behind and the push goes through on a new one", async () => {
    const { lines, push, stop } = await appleBehindARouter(accept);
    expect((await push("/warm", 1000)).ok).toBe(true);
    for (const line of lines) line.cut = true;
    expect((await push("/ring", 100)).ok).toBe(true);
    expect((await push("/next", 100)).ok).toBe(true);
    expect(lines.length).toBe(2);
    stop();
  });

  test("without a word, loses none of the pushes that were waiting on it", async () => {
    const { lines, push, stop } = await appleBehindARouter(accept);
    await push("/warm", 1000);
    for (const line of lines) line.cut = true;
    const waiting = await Promise.all(
      [0, 10, 50, 90].map(async (delay) => {
        await Bun.sleep(delay);
        return push(`/ring-${delay}`, 100);
      }),
    );
    expect(waiting.map((outcome) => outcome.ok)).toEqual([true, true, true, true]);
    expect(lines.length).toBe(2);
    stop();
  });

  test("with a reset in the middle of a push, is replaced at once", async () => {
    const { lines, push, stop } = await appleBehindARouter(accept);
    await push("/warm", 1000);
    for (const line of lines) line.cut = true;
    setTimeout(() => lines[0]?.phoneSide.resetAndDestroy(), 20);
    const startedAt = performance.now();
    expect((await push("/ring", 1000)).ok).toBe(true);
    expect(performance.now() - startedAt).toBeLessThan(500);
    stop();
  });
});

describe("pushes that share a connection", () => {
  test("a silent one does not cut its neighbour short", async () => {
    const seen: string[] = [];
    const { push, stop } = await appleBehindARouter((request, response) => {
      seen.push(request.url);
      if (request.url === "/silent") return;
      setTimeout(() => accept(request, response), request.url === "/slow" ? 90 : 0);
    });
    await push("/warm", 1000);
    const silent = push("/silent", 100);
    await Bun.sleep(50);
    expect((await push("/slow", 100)).ok).toBe(true);
    expect((await silent).ok).toBe(false);
    expect(seen.filter((path) => path === "/slow").length).toBe(1);
    stop();
  });

  test("the first one goes alone, as apple refuses the others until it knows the sender", async () => {
    let open = 0;
    let trusted = false;
    let early = 0;
    const { lines, push, stop } = await appleBehindARouter((request, response) => {
      open += 1;
      if (!trusted && open > 1) early += 1;
      setTimeout(() => {
        trusted = true;
        accept(request, response);
      }, 20);
    });
    const outcomes = await Promise.all(["/a", "/b", "/c"].map((path) => push(path, 1000)));
    expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, true, true]);
    expect(early).toBe(0);
    expect(lines.length).toBe(1);
    stop();
  });
});

describe("transportFor", () => {
  test("falls back to fetch for a plain http stand in", async () => {
    const stand = Bun.serve({ port: 0, fetch: async (request) => new Response(await request.text()) });
    const send = transportFor(`http://localhost:${stand.port}`);
    const response = await send(`http://localhost:${stand.port}/3/device/alive`, {
      method: "POST",
      headers: {},
      body: "{}",
    });
    expect(await response.text()).toBe("{}");
    await stand.stop();
  });

  test("speaks http2 to an apns host, which plain fetch cannot", async () => {
    const { port } = await started;
    const overHttp2 = createHttp2Client(`http://localhost:${port}`);
    const response = await overHttp2.send(`http://localhost:${port}/3/device/alive`, {
      method: "POST",
      headers: {},
      body: "{}",
    });
    expect(response.status).toBe(200);
    overHttp2.close();
    expect(
      fetch(`http://localhost:${port}/3/device/alive`, { method: "POST", body: "{}" }),
    ).rejects.toThrow();
  });
});
