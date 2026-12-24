import { type ClientHttp2Session, type ClientHttp2Stream, connect, constants } from "node:http2";
import type { Transport } from "./apns";

export class Http2ResponseError extends Error {}

export interface Http2Client {
  readonly send: Transport;
  readonly close: () => void;
}

interface Connection {
  readonly session: ClientHttp2Session;
  inFlight: number;
  retired: boolean;
  proving: Promise<void> | null;
}

const beforeAbort = (work: Promise<void>, signal: AbortSignal | null): Promise<void> => {
  if (!signal) return work;
  signal.throwIfAborted();
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  return Promise.race([work, aborted]);
};

const destroyOnceDrained = (connection: Connection): void => {
  if (!connection.retired || connection.inFlight > 0 || connection.session.destroyed) return;
  connection.session.destroy();
};

export const createHttp2Client = (origin: string): Http2Client => {
  let current: Connection | null = null;

  const retire = (connection: Connection): void => {
    if (current === connection) current = null;
    connection.retired = true;
    destroyOnceDrained(connection);
  };

  const open = (): Connection => {
    const session = connect(origin);
    const connection: Connection = { session, inFlight: 0, retired: false, proving: null };
    const forget = () => retire(connection);
    session.on("error", forget);
    session.on("close", forget);
    session.on("goaway", forget);
    session.unref();
    current = connection;
    return connection;
  };

  const usable = (): Connection | null =>
    current && !current.session.closed && !current.session.destroyed ? current : null;

  const exchange = (connection: Connection, url: string, init: RequestInit): Promise<Response> =>
    new Promise<Response>((resolve, reject) => {
      const target = new URL(url);
      const signal = init.signal ?? null;
      let request: ClientHttp2Stream | null = null;
      let settled = false;
      let status = 0;
      let body = "";
      const settle = (failure: unknown) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", abort);
        connection.inFlight -= 1;
        if (failure === null) destroyOnceDrained(connection);
        else retire(connection);
        if (status >= 200) resolve(new Response(body, { status }));
        else reject(failure);
      };
      const abort = () => {
        request?.close(constants.NGHTTP2_CANCEL);
        settle(signal?.reason);
      };
      connection.inFlight += 1;
      try {
        request = connection.session.request({
          ...(init.headers as Record<string, string>),
          [constants.HTTP2_HEADER_METHOD]: init.method ?? "POST",
          [constants.HTTP2_HEADER_PATH]: `${target.pathname}${target.search}`,
        });
      } catch (error) {
        settle(error);
        return;
      }
      signal?.addEventListener("abort", abort, { once: true });
      request.setEncoding("utf8");
      request.on("response", (headers) => {
        status = Number(headers[constants.HTTP2_HEADER_STATUS] ?? 0);
      });
      request.on("data", (chunk: string) => {
        body += chunk;
      });
      request.on("error", settle);
      request.on("end", () =>
        settle(
          status < 200
            ? new Http2ResponseError("the push endpoint closed the stream without a status")
            : null,
        ),
      );
      request.end(init.body as string);
    });

  return {
    send: async (url, init) => {
      const signal = init.signal ?? null;
      for (let proving = usable()?.proving; proving; proving = usable()?.proving) {
        await beforeAbort(proving, signal);
      }
      const known = usable();
      if (known) return exchange(known, url, init);
      const opened = open();
      const answer = exchange(opened, url, init);
      const proven = () => {
        opened.proving = null;
      };
      opened.proving = answer.then(proven, proven);
      return answer;
    },
    close: () => {
      current?.session.close();
      current = null;
    },
  };
};
