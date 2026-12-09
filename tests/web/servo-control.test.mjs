import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it, before, after } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { startMockServer, validateAxisMessage } from "../../tools/mock-server.mjs";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "..", "..", "web");
const app = require("../../web/app.js");

describe("web/app.js angle & /ws v2 protocol helpers", () => {
  it("normalizes and clamps angles to integers in 0..180", () => {
    assert.equal(app.normalizeAngle(0), 0);
    assert.equal(app.normalizeAngle(90), 90);
    assert.equal(app.normalizeAngle(180), 180);
    assert.equal(app.normalizeAngle("45"), 45);
    assert.equal(app.normalizeAngle(45.6), 46);
    assert.equal(app.normalizeAngle(-12), 0);
    assert.equal(app.normalizeAngle(250), 180);
    assert.equal(app.normalizeAngle(null), null);
    assert.equal(app.normalizeAngle(true), null);
    assert.equal(app.normalizeAngle(NaN), null);
    assert.equal(app.normalizeAngle(Infinity), null);
    assert.equal(app.normalizeAngle("abc"), null);
  });

  it("builds valid /ws v2 JSON frames for pan, tilt, and combined commands", () => {
    assert.equal(app.buildAxisFrame({ pan: 120 }), '{"pan":120}');
    assert.equal(app.buildAxisFrame({ tilt: 45 }), '{"tilt":45}');
    assert.equal(app.buildAxisFrame({ pan: 90, tilt: 60 }), '{"pan":90,"tilt":60}');
    assert.equal(app.buildAxisFrame({ pan: 200, tilt: -5 }), '{"pan":180,"tilt":0}');
    assert.throws(() => app.buildAxisFrame({}), RangeError);
    assert.throws(() => app.buildAxisFrame({ pan: "bad" }), RangeError);
    assert.throws(() => app.buildAxisFrame({ tilt: null }), RangeError);
  });

  it("maps 2D pad coordinates to pan (left->right 0..180) and tilt (bottom->top 0..180)", () => {
    const rect = { left: 0, top: 0, width: 240, height: 180 };
    assert.deepEqual(app.padPointToAngles(120, 90, rect), { pan: 90, tilt: 90 });
    assert.deepEqual(app.padPointToAngles(24, 156, rect), { pan: 0, tilt: 0 });
    assert.deepEqual(app.padPointToAngles(216, 24, rect), { pan: 180, tilt: 180 });
    // Clamps outside inset bounds
    assert.deepEqual(app.padPointToAngles(0, 0, rect), { pan: 0, tilt: 180 });
    assert.deepEqual(app.padPointToAngles(240, 180, rect), { pan: 180, tilt: 0 });

    // Letterboxed container (e.g. desktop max-height cap 372x230 vs 4:3 viewBox)
    const letterboxed = { left: 0, top: 0, width: 372, height: 230 };
    const scale = 230 / 180;
    const originX = (372 - 240 * scale) / 2;
    const rightTargetX = originX + 216 * scale;
    const leftTargetX = originX + 24 * scale;
    assert.deepEqual(app.padPointToAngles(rightTargetX, 115, letterboxed), { pan: 180, tilt: 90 });
    assert.deepEqual(app.padPointToAngles(leftTargetX, 115, letterboxed), { pan: 0, tilt: 90 });
  });

  it("derives same-host /ws URL for http and https", () => {
    assert.equal(
      app.buildWebSocketUrl({ protocol: "http:", host: "192.168.4.1" }),
      "ws://192.168.4.1/ws"
    );
    assert.equal(
      app.buildWebSocketUrl({ protocol: "https:", host: "esp32-servo.local:8443" }),
      "wss://esp32-servo.local:8443/ws"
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
  it("throttles rapid 2D drags, merges axes, flushes final target, and deduplicates", () => {
    const sentFrames = [];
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
      }
    });

    controller.connect();
    assert.equal(controller.getState(), "connecting");

    fakeSocket.readyState = 1;
    fakeSocket.onopen();
    assert.equal(controller.getState(), "connected");

    // First input sends immediately
    controller.requestAxes({ pan: 30, tilt: 120 }, { immediate: false });
    assert.deepEqual(sentFrames, ['{"pan":30,"tilt":120}']);

    // Rapid intermediate drags within 50ms coalesce to the latest values
    fakeNow += 10;
    controller.requestAxes({ pan: 45, tilt: 110 }, { immediate: false });
    fakeNow += 10;
    controller.requestAxes({ pan: 60, tilt: 100 }, { immediate: false });
    assert.deepEqual(sentFrames, ['{"pan":30,"tilt":120}']);

    // Advance past throttle window and run scheduled timer
    fakeNow += 40;
    for (const [id, entry] of [...timers.entries()]) {
      if (entry.runAt <= fakeNow) {
        timers.delete(id);
        entry.fn();
      }
    }
    assert.deepEqual(sentFrames, ['{"pan":30,"tilt":120}', '{"pan":60,"tilt":100}']);

    // Single-axis command sends only the changed axis
    fakeNow += 60;
    controller.requestAxes({ tilt: 140 }, { immediate: true });
    assert.deepEqual(sentFrames, [
      '{"pan":30,"tilt":120}',
      '{"pan":60,"tilt":100}',
      '{"tilt":140}'
    ]);

    // Duplicate command is deduplicated unless forced
    controller.requestAxes({ pan: 60, tilt: 140 }, { immediate: true });
    assert.equal(sentFrames.length, 3);

    controller.requestAxes({ pan: 60, tilt: 140 }, { immediate: true, force: true });
    assert.equal(sentFrames.at(-1), '{"pan":60,"tilt":140}');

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
    controller.requestAxes({ pan: 135, tilt: 45 }, { immediate: true });
    assert.equal(statuses.at(-1).sent, false);
    assert.equal(statuses.at(-1).reason, "disconnected");
    assert.deepEqual(controller.getRequestedAngles(), { pan: 135, tilt: 45 });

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

describe("mock /ws v2 server & HTTP contract integration", () => {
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
    assert.match(html, /Requested pan/);
    assert.match(html, /Requested tilt/);
    assert.match(html, /Measured positions: unavailable/);

    const cssRes = await fetch(`${mock.baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get("content-type"), /text\/css/);

    const jsRes = await fetch(`${mock.baseUrl}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type"), /javascript/);
  });

  it("validates /ws v2 pan, tilt, legacy angle alias, and atomic rejections", async () => {
    assert.deepEqual(validateAxisMessage('{"pan":120}'), { valid: true, pan: 120, tilt: null });
    assert.deepEqual(validateAxisMessage('{"tilt":45}'), { valid: true, pan: null, tilt: 45 });
    assert.deepEqual(validateAxisMessage('{"pan":90,"tilt":60}'), { valid: true, pan: 90, tilt: 60 });
    assert.deepEqual(validateAxisMessage('{"angle":30}'), { valid: true, pan: 30, tilt: null });
    assert.deepEqual(validateAxisMessage('{"pan":110,"extra":"ignored"}'), { valid: true, pan: 110, tilt: null });

    // Rejection cases matching firmware/lib/servo_core/src/axis_command.h
    assert.equal(validateAxisMessage('{"angle":90,"pan":90}').reason, "angle_with_pan_or_tilt");
    assert.equal(validateAxisMessage('{"angle":90,"tilt":60}').reason, "angle_with_pan_or_tilt");
    assert.equal(validateAxisMessage('{"pan":90,"tilt":181}').reason, "out_of_range");
    assert.equal(validateAxisMessage('{"pan":null}').reason, "not_integer");
    assert.equal(validateAxisMessage('{"tilt":true}').reason, "not_integer");
    assert.equal(validateAxisMessage('{"pan":45.5}').reason, "not_integer");
    assert.equal(validateAxisMessage("{}").reason, "missing_axis");
    assert.equal(validateAxisMessage("[]").reason, "not_object");
    assert.equal(validateAxisMessage("not-json").reason, "invalid_json");
    assert.equal(validateAxisMessage(`{"pan":90,"pad":"${"a".repeat(120)}"}`).reason, "too_long");

    const ws = new WebSocket(mock.wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });

    ws.send('{"pan":45,"tilt":120}');
    ws.send('{"pan":10,"tilt":999}'); // atomic reject: neither axis changes
    ws.send('{"angle":90,"tilt":60}'); // angle conflict: rejected
    ws.send('{"angle":150}'); // legacy alias -> pan=150, tilt stays 120
    ws.send('{"tilt":30}'); // single-axis tilt -> pan stays 150, tilt=30

    await new Promise((resolve) => setTimeout(resolve, 60));

    const state = mock.getState();
    assert.equal(state.lastPan, 150);
    assert.equal(state.lastTilt, 30);
    assert.equal(state.acceptedCount, 3);
    assert.equal(state.ignoredCount, 2);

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
