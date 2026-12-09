#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WEB_DIR = path.resolve(__dirname, "..", "web");
const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_AXIS_COMMAND_BYTES = 128;
const MAX_WS_PAYLOAD_BYTES = 4096;
const MAX_WS_BUFFER_BYTES = MAX_WS_PAYLOAD_BYTES + 14;

export function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host === host;
  } catch {
    return false;
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8"
};

function parseAxisInt(value) {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return { ok: false, reason: "not_integer" };
  }
  if (value < 0 || value > 180) {
    return { ok: false, reason: "out_of_range" };
  }
  return { ok: true, value };
}

// Mirrors firmware/lib/servo_core/src/axis_command.h (/ws contract v2).
export function validateAxisMessage(rawText) {
  if (Buffer.byteLength(rawText, "utf8") > MAX_AXIS_COMMAND_BYTES) {
    return { valid: false, reason: "too_long" };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, reason: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { valid: false, reason: "not_object" };
  }

  const hasAngle = Object.prototype.hasOwnProperty.call(parsed, "angle");
  const hasPan = Object.prototype.hasOwnProperty.call(parsed, "pan");
  const hasTilt = Object.prototype.hasOwnProperty.call(parsed, "tilt");

  if (hasAngle && (hasPan || hasTilt)) {
    return { valid: false, reason: "angle_with_pan_or_tilt" };
  }
  if (!hasAngle && !hasPan && !hasTilt) {
    return { valid: false, reason: "missing_axis" };
  }

  let pan = null;
  let tilt = null;

  if (hasAngle || hasPan) {
    const rawPan = hasAngle ? parsed.angle : parsed.pan;
    const res = parseAxisInt(rawPan);
    if (!res.ok) return { valid: false, reason: res.reason };
    pan = res.value;
  }

  if (hasTilt) {
    const res = parseAxisInt(parsed.tilt);
    if (!res.ok) return { valid: false, reason: res.reason };
    tilt = res.value;
  }

  return { valid: true, pan, tilt };
}

function encodeWsFrame(opcode, payload = Buffer.alloc(0)) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payload]);
}

function createFrameDecoder(onFrame, onOversized) {
  let buffer = Buffer.alloc(0);

  return function push(chunk) {
    if (buffer.length + chunk.length > MAX_WS_BUFFER_BYTES) {
      buffer = Buffer.alloc(0);
      if (onOversized) onOversized();
      return;
    }
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const byte0 = buffer[0];
      const byte1 = buffer[1];
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let payloadLen = byte1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
          buffer = Buffer.alloc(0);
          if (onOversized) onOversized();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
        buffer = Buffer.alloc(0);
        if (onOversized) onOversized();
        return;
      }

      const maskLen = masked ? 4 : 0;
      const frameEnd = offset + maskLen + payloadLen;
      if (buffer.length < frameEnd) return;

      const payload = Buffer.alloc(payloadLen);
      if (masked) {
        const maskKey = buffer.subarray(offset, offset + 4);
        const data = buffer.subarray(offset + 4, frameEnd);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = data[i] ^ maskKey[i % 4];
        }
      } else {
        buffer.copy(payload, 0, offset, frameEnd);
      }

      buffer = buffer.subarray(frameEnd);
      onFrame(opcode, payload);
    }
  };
}

export function startMockServer(options = {}) {
  const port = options.port ?? Number(process.env.PORT || 8080);
  const host = options.host ?? "127.0.0.1";
  const webDir = options.webDir ?? DEFAULT_WEB_DIR;
  const silent = Boolean(options.silent);

  const clients = new Set();
  const state = {
    lastPan: null,
    lastTilt: null,
    acceptedCount: 0,
    ignoredCount: 0,
    history: []
  };

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (urlPath === "/_mock/state" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ connectedClients: clients.size, ...state }));
      return;
    }

    if (urlPath === "/_mock/disconnect" && req.method === "POST") {
      if (!isAllowedOrigin(req)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Forbidden");
        return;
      }
      for (const sock of clients) {
        try {
          sock.end(encodeWsFrame(0x8));
          setTimeout(() => sock.destroy(), 100).unref();
        } catch {
          sock.destroy();
        }
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ disconnected: true }));
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const resolved = path.resolve(webDir, relPath);
    if (!resolved.startsWith(path.resolve(webDir) + path.sep) && resolved !== path.resolve(webDir)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    fs.readFile(resolved, (err, content) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-cache"
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(content);
      }
    });
  });

  server.on("upgrade", (req, socket) => {
    const urlPath = (req.url || "/").split("?")[0];
    const wsKey = req.headers["sec-websocket-key"];
    if (urlPath !== "/ws" || !wsKey) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (!isAllowedOrigin(req)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const accept = crypto.createHash("sha1").update(wsKey + WS_MAGIC).digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    clients.add(socket);
    if (!silent) {
      console.log(`[ws] client connected (active: ${clients.size})`);
    }

    const decode = createFrameDecoder((opcode, payload) => {
      if (opcode === 0x1) {
        const text = payload.toString("utf8");
        const result = validateAxisMessage(text);
        if (result.valid) {
          if (result.pan !== null) state.lastPan = result.pan;
          if (result.tilt !== null) state.lastTilt = result.tilt;
          state.acceptedCount += 1;
          const entry = { at: Date.now() };
          if (result.pan !== null) entry.pan = result.pan;
          if (result.tilt !== null) entry.tilt = result.tilt;
          state.history.push(entry);
          if (state.history.length > 50) state.history.shift();
          if (!silent) {
            console.log(`[ws] accepted ${text}`);
          }
        } else {
          state.ignoredCount += 1;
          if (!silent) {
            console.log(`[ws] ignored frame (${result.reason}): ${text}`);
          }
        }
      } else if (opcode === 0x8) {
        try {
          socket.write(encodeWsFrame(0x8));
        } catch {
          // ignore
        }
        socket.end();
      } else if (opcode === 0x9) {
        try {
          socket.write(encodeWsFrame(0xa, payload));
        } catch {
          // ignore
        }
      }
    }, () => {
      socket.off("data", decode);
      const closePayload = Buffer.alloc(2);
      closePayload.writeUInt16BE(1009, 0);
      try {
        socket.end(encodeWsFrame(0x8, closePayload));
        setTimeout(() => socket.destroy(), 100).unref();
      } catch {
        socket.destroy();
      }
    });

    socket.on("data", decode);
    socket.on("close", () => {
      clients.delete(socket);
      if (!silent) {
        console.log(`[ws] client disconnected (active: ${clients.size})`);
      }
    });
    socket.on("error", () => {
      clients.delete(socket);
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      const baseUrl = `http://${host}:${actualPort}`;
      if (!silent) {
        console.log(`Mock ESP32 /ws v2 server listening at ${baseUrl} (WebSocket: ws://${host}:${actualPort}/ws)`);
      }
      resolve({
        server,
        port: actualPort,
        baseUrl,
        wsUrl: `ws://${host}:${actualPort}/ws`,
        getState: () => ({ connectedClients: clients.size, ...state }),
        disconnectAll: () => {
          for (const sock of clients) {
            try {
              sock.end(encodeWsFrame(0x8));
              setTimeout(() => sock.destroy(), 100).unref();
            } catch {
              sock.destroy();
            }
          }
        },
        close: () =>
          new Promise((res) => {
            for (const sock of clients) {
              sock.destroy();
            }
            clients.clear();
            server.close(() => res());
          })
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portArgIndex = process.argv.indexOf("--port");
  const port = portArgIndex !== -1 ? Number(process.argv[portArgIndex + 1]) : undefined;
  startMockServer({ port }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
