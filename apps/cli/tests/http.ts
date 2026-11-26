import { type IncomingMessage, request } from "node:http";
import { createConnection } from "node:net";

export function readHttpResponse(incoming: IncomingMessage) {
  return new Promise<Response>((resolve, reject) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    incoming.on("end", () => {
      const headers = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        const name = incoming.rawHeaders[index];
        const value = incoming.rawHeaders[index + 1];
        if (name && value) {
          headers.append(name, value);
        }
      }
      resolve(
        new Response(Buffer.concat(chunks), {
          status: incoming.statusCode ?? 500,
          headers,
        }),
      );
    });
    incoming.on("error", reject);
  });
}

// Node's fetch deliberately rewrites Host. Use the wire interface for authority tests.
export function httpRequest(
  url: string,
  options: { method?: string; headers?: HeadersInit; body?: string } = {},
) {
  return new Promise<Response>((resolve, reject) => {
    const outgoing = request(
      url,
      {
        method: options.method ?? "GET",
        headers: Object.fromEntries(new Headers(options.headers)),
      },
      (incoming) => {
        readHttpResponse(incoming).then(resolve, reject);
      },
    );
    outgoing.on("error", reject);
    outgoing.end(options.body);
  });
}

export function rawHttpRequest(
  port: number,
  target: string,
  headers: string[],
) {
  return new Promise<string>((resolve, reject) => {
    const socket = createConnection(port, "127.0.0.1");
    const chunks: Buffer[] = [];
    socket.setTimeout(5_000, () => {
      socket.destroy();
      reject(new Error("Wire request timed out"));
    });
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("error", reject);
    socket.on("end", () => resolve(Buffer.concat(chunks).toString()));
    socket.on("connect", () => {
      socket.end(
        `GET ${target} HTTP/1.1\r\n${headers.join("\r\n")}\r\nConnection: close\r\n\r\n`,
      );
    });
  });
}
