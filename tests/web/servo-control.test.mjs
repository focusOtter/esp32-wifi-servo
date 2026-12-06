import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { startMockServer, validateAngleMessage } from "../../tools/mock-server.mjs";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "..", "..", "web");
const app = require("../../web/app.js");

describe("web/app.js angle & protocol helpers", () => {
  it("normalizes and clamps angles to integers in 0..180", () => {
    assert.equal(app.normalizeAngle(0), 0);
    assert.equal(app.normalizeAngle(90), 90);
    assert.equal(app.normalizeAngle(180), 180);
    assert.equal(app.normalizeAngle("45"), 45);
    assert.equal(app.normalizeAngle(45.6), 46);
    assert.equal(app.normalizeAngle(-12), 0);
    assert.equal(app.normalizeAngle(250), 180);
    assert.equal(app.normalizeAngle(NaN), null);
    assert.equal(app.normalizeAngle(Infinity), null);
    assert.equal(app.normalizeAngle("abc"), null);
  });

  it("builds valid JSON angle frames matching docs/PLAN.md", () => {
    assert.equal(app.buildAngleFrame(90), '{"angle":90}');
    assert.equal(app.buildAngleFrame(0), '{"angle":0}');
    assert.equal(app.buildAngleFrame(180), '{"angle":180}');
    assert.equal(app.buildAngleFrame(200), '{"angle":180}');
    assert.throws(() => app.buildAngleFrame("bad"), RangeError);
  });

  it("derives same-host /ws URL for http and https", () => {
    assert.equal(
      app.buildWebSocketUrl({ protocol: "http:", host: "192.168.4.1" }),
      "ws://192.168.4.1/ws"
    );
    assert.equal(
      app.buildWebSocketUrl({ protocol: "https:", host: "servo.local:8443" }),
      "wss://servo.local:8443/ws"
    );
  });

  it("backs off reconnect delays and caps at 8000ms", () => {
    assert.equal(app.nextRetryDelay(1000), 2000);
    assert.equal(app.nextRetryDelay(2000), 4000);
    assert.equal(app.nextRetryDelay(4000), 8000);
    assert.equal(app.nextRetryDelay(8000), 8000);
  });
});

describe("web/app.js controller throttling & disconnect handling", () => {
  it("throttles rapid slider drags and flushes the final angle", () => {
    const sentFrames = [];
    const states = [];
    const timers = new Map();
    let nextTimerId = 1;
    let fakeNow = 1000;
    let fakeSocket = null;

    const controller = app.createServoController({
      wsUrl: "ws://192.168.4.1/ws",
      sendIntervalMs: 50,
      now: () => fakeNow,
      setTimer: (fn, delay) => {
        const id = nextTimerId++;
        timers.set(id, { fn, runAt: fakeNow + delay });
        return id;
      },
      clearTimer: (id) => timers.delete(id),
      createSocket: () => {
        fakeSocket = {
          readyState: 0,
          send: (frame) => sentFrames.push(frame),
          close: () => {
            fakeSocket.readyState = 3;
          }
        };
        return fakeSocket;
      },
      onStateChange: (s) => states.push(s.state)
    });

    controller.connect();
    assert.equal(controller.getState(), "connecting");

    fakeSocket.readyState = 1;
    fakeSocket.onopen();
    assert.equal(controller.getState(), "connected");

    // First input sends immediately
    controller.requestAngle(10, { immediate: false });
    assert.deepEqual(sentFrames, ['{"angle":10}']);

    // Rapid intermediate drags within 50ms coalesce to the latest angle
    fakeNow += 10;
    controller.requestAngle(20, { immediate: false });
    fakeNow += 10;
    controller.requestAngle(35, { immediate: false });
    assert.deepEqual(sentFrames, ['{"angle":10}']);

    // Advance past throttle window and run scheduled timer
    fakeNow += 40;
    for (const [id, entry] of [...timers.entries()]) {
      if (entry.runAt <= fakeNow) {
        timers.delete(id);
        entry.fn();
      }
    }
    assert.deepEqual(sentFrames, ['{"angle":10}', '{"angle":35}']);

    // Duplicate angle is deduplicated unless forced
    controller.requestAngle(35, { immediate: true });
    assert.deepEqual(sentFrames, ['{"angle":10}', '{"angle":35}']);

    controller.requestAngle(35, { immediate: true, force: true });
    assert.deepEqual(sentFrames, ['{"angle":10}', '{"angle":35}', '{"angle":35}']);

    controller.dispose();
  });

  it("reports disconnected state and never pretends commands were sent while offline", () => {
    const statuses = [];
    let fakeSocket = null;

    const controller = app.createServoController({
      wsUrl: "ws://192.168.4.1/ws",
      setTimer: () => 1,
      clearTimer: () => {},
      createSocket: () => {
        fakeSocket = {
          readyState: 0,
          send: () => {
            throw new Error("should not send while disconnected");
          },
          close: () => {}
        };
        return fakeSocket;
      },
      onCommandStatus: (status) => statuses.push(status)
    });

    controller.connect();
    fakeSocket.readyState = 3;
    fakeSocket.onclose();

    assert.equal(controller.getState(), "disconnected");
    controller.requestAngle(135, { immediate: true });
    assert.equal(statuses.at(-1).sent, false);
    assert.equal(statuses.at(-1).reason, "disconnected");
    assert.equal(controller.getRequestedAngle(), 135);

    controller.dispose();
  });
});

describe("web/ offline flash assets", () => {
  it("contains only self-contained local files with zero external CDN URLs", () => {
    const files = fs.readdirSync(webDir).sort();
    assert.deepEqual(files, ["app.js", "index.html", "styles.css"]);

    for (const file of files) {
      const content = fs.readFileSync(path.join(webDir, file), "utf8");
      assert.doesNotMatch(
        content,
        /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i,
        `${file} must not reference external internet/CDN URLs`
      );
    }
  });
});

describe("mock /ws server & HTTP contract integration", () => {
  let mock;

  before(async () => {
    mock = await startMockServer({ port: 0, silent: true });
  });

  after(async () => {
    if (mock) await mock.close();
  });

  it("serves GET / and local assets with proper content types", async () => {
    const htmlRes = await fetch(`${mock.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type"), /text\/html/);
    const html = await htmlRes.text();
    assert.match(html, /Requested angle/);
    assert.match(html, /Measured position: unavailable/);

    const cssRes = await fetch(`${mock.baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get("content-type"), /text\/css/);

    const jsRes = await fetch(`${mock.baseUrl}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type"), /javascript/);
  });

  it("accepts valid angle commands and ignores malformed or out-of-range frames", async () => {
    assert.deepEqual(validateAngleMessage('{"angle":90}'), { valid: true, angle: 90 });
    assert.equal(validateAngleMessage('{"angle":-1}').valid, false);
    assert.equal(validateAngleMessage('{"angle":181}').valid, false);
    assert.equal(validateAngleMessage('{"angle":45.5}').valid, false);
    assert.equal(validateAngleMessage("not-json").valid, false);

    const ws = new WebSocket(mock.wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    ws.send('{"angle":45}');
    ws.send('{"angle":999}');
    ws.send('{"angle":12.5}');
    ws.send("broken json");
    ws.send('{"angle":135}');

    await new Promise((resolve) => setTimeout(resolve, 60));

    const state = mock.getState();
    assert.equal(state.lastAngle, 135);
    assert.equal(state.acceptedCount, 2);
    assert.equal(state.ignoredCount, 3);

    ws.close();
  });

  it("rejects cross-origin POST /_mock/disconnect and /ws upgrades", async () => {
    const res = await fetch(`${mock.baseUrl}/_mock/disconnect`, {
      method: "POST",
      headers: { Origin: "https://evil.example" }
    });
    assert.equal(res.status, 403);

    const net = await import("node:net");
    const upgradeStatus = await new Promise((resolve, reject) => {
      const sock = net.connect(mock.port, "127.0.0.1", () => {
        sock.write(
          `GET /ws HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${mock.port}\r\n` +
          `Origin: https://evil.example\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let head = "";
      sock.on("data", (chunk) => {
        head += chunk.toString("utf8");
        if (head.includes("\r\n")) {
          sock.destroy();
          resolve(head.split("\r\n")[0]);
        }
      });
      sock.on("error", reject);
    });
    assert.match(upgradeStatus, /403 Forbidden/);
  });

  it("closes WebSocket with 1009 on oversized frames", async () => {
    const ws = new WebSocket(mock.wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    const closeEvent = new Promise((resolve) => {
      ws.addEventListener("close", (ev) => resolve(ev.code), { once: true });
    });

    ws.send("x".repeat(8192));
    const code = await closeEvent;
    assert.equal(code, 1009);
  });
});
