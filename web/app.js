(function (globalScope) {
  "use strict";

  var MIN_ANGLE = 0;
  var MAX_ANGLE = 180;
  var DEFAULT_ANGLE = 90;
  var SEND_INTERVAL_MS = 50;
  var INITIAL_RETRY_MS = 1000;
  var MAX_RETRY_MS = 8000;
  var PAD_VIEW_W = 240;
  var PAD_VIEW_H = 180;
  var PAD_INSET = 24;

  function normalizeAngle(value) {
    if (value === null || value === undefined || typeof value === "boolean") {
      return null;
    }
    var num = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(num)) {
      return null;
    }
    var rounded = Math.round(num);
    if (rounded < MIN_ANGLE) return MIN_ANGLE;
    if (rounded > MAX_ANGLE) return MAX_ANGLE;
    return rounded;
  }

  function buildAxisFrame(axes) {
    if (!axes || typeof axes !== "object") {
      throw new RangeError("Axis command must be an object");
    }
    var payload = {};
    var hasAxis = false;

    if (axes.pan !== undefined) {
      var pan = normalizeAngle(axes.pan);
      if (pan === null) {
        throw new RangeError("Pan angle must be a finite number");
      }
      payload.pan = pan;
      hasAxis = true;
    }

    if (axes.tilt !== undefined) {
      var tilt = normalizeAngle(axes.tilt);
      if (tilt === null) {
        throw new RangeError("Tilt angle must be a finite number");
      }
      payload.tilt = tilt;
      hasAxis = true;
    }

    if (!hasAxis) {
      throw new RangeError("Axis command requires pan and/or tilt");
    }
    return JSON.stringify(payload);
  }

  function buildWebSocketUrl(loc) {
    var protocol = loc && loc.protocol === "https:" ? "wss:" : "ws:";
    var host = loc && loc.host ? loc.host : "localhost";
    return protocol + "//" + host + "/ws";
  }

  function nextRetryDelay(currentMs) {
    if (!currentMs || currentMs < INITIAL_RETRY_MS) return INITIAL_RETRY_MS;
    return Math.min(currentMs * 2, MAX_RETRY_MS);
  }

  function clamp01(v) {
    if (v < 0) return 0;
    if (v > 1) return 1;
    return v;
  }

  // Maps a client point inside the pad rect to pan (0..180, left..right) and tilt (0..180, bottom..top).
  function padPointToAngles(clientX, clientY, rect) {
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { pan: DEFAULT_ANGLE, tilt: DEFAULT_ANGLE };
    }
    // Match SVG preserveAspectRatio="xMidYMid meet" for the 240x180 viewBox.
    var scale = Math.min(rect.width / PAD_VIEW_W, rect.height / PAD_VIEW_H);
    var drawnW = PAD_VIEW_W * scale;
    var drawnH = PAD_VIEW_H * scale;
    var originX = rect.left + (rect.width - drawnW) / 2;
    var originY = rect.top + (rect.height - drawnH) / 2;

    var svgX = (clientX - originX) / scale;
    var svgY = (clientY - originY) / scale;

    var nx = clamp01((svgX - PAD_INSET) / (PAD_VIEW_W - PAD_INSET * 2));
    var ny = clamp01((svgY - PAD_INSET) / (PAD_VIEW_H - PAD_INSET * 2));

    return {
      pan: normalizeAngle(nx * MAX_ANGLE),
      tilt: normalizeAngle((1 - ny) * MAX_ANGLE)
    };
  }

  function anglesToPadSvg(pan, tilt) {
    var p = normalizeAngle(pan);
    var t = normalizeAngle(tilt);
    if (p === null) p = DEFAULT_ANGLE;
    if (t === null) t = DEFAULT_ANGLE;
    var x = PAD_INSET + (p / MAX_ANGLE) * (PAD_VIEW_W - PAD_INSET * 2);
    var y = PAD_INSET + (1 - t / MAX_ANGLE) * (PAD_VIEW_H - PAD_INSET * 2);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  }

  function createServoController(options) {
    var wsUrl = options.wsUrl;
    var createSocket = options.createSocket || function (url) { return new WebSocket(url); };
    var setTimer = options.setTimer || setTimeout;
    var clearTimer = options.clearTimer || clearTimeout;
    var now = options.now || function () { return Date.now(); };
    var sendIntervalMs = typeof options.sendIntervalMs === "number" ? options.sendIntervalMs : SEND_INTERVAL_MS;
    var onStateChange = options.onStateChange || function () {};
    var onCommandStatus = options.onCommandStatus || function () {};

    var socket = null;
    var state = "connecting";
    var retryDelayMs = INITIAL_RETRY_MS;
    var reconnectTimer = null;
    var countdownTimer = null;
    var reconnectAt = 0;

    var requestedPan = DEFAULT_ANGLE;
    var requestedTilt = DEFAULT_ANGLE;
    var lastSentPan = null;
    var lastSentTilt = null;
    var lastSendTime = 0;
    var pendingAxes = null;
    var throttleTimer = null;
    var disposed = false;

    function isOpen() {
      return Boolean(socket && socket.readyState === 1);
    }

    function clearReconnectTimers() {
      if (reconnectTimer !== null) {
        clearTimer(reconnectTimer);
        reconnectTimer = null;
      }
      if (countdownTimer !== null) {
        clearTimer(countdownTimer);
        countdownTimer = null;
      }
      reconnectAt = 0;
    }

    function clearThrottleTimer() {
      if (throttleTimer !== null) {
        clearTimer(throttleTimer);
        throttleTimer = null;
      }
      pendingAxes = null;
    }

    function emitState(detail) {
      onStateChange({
        state: state,
        detail: detail || "",
        retrySeconds: reconnectAt ? Math.max(1, Math.ceil((reconnectAt - now()) / 1000)) : 0
      });
    }

    function scheduleReconnect() {
      if (disposed) return;
      clearReconnectTimers();
      var waitMs = retryDelayMs;
      retryDelayMs = nextRetryDelay(retryDelayMs);
      reconnectAt = now() + waitMs;
      emitState();

      reconnectTimer = setTimer(function () {
        reconnectTimer = null;
        connect();
      }, waitMs);

      function tickCountdown() {
        if (disposed || state !== "disconnected" || !reconnectAt) return;
        emitState();
        if (reconnectAt - now() > 1000) {
          countdownTimer = setTimer(tickCountdown, 1000);
        }
      }

      if (waitMs > 1000) {
        countdownTimer = setTimer(tickCountdown, 1000);
      }
    }

    function sendNow(axes, force) {
      var payload = {};
      if (axes.pan !== undefined && (force || lastSentPan !== axes.pan)) {
        payload.pan = axes.pan;
      }
      if (axes.tilt !== undefined && (force || lastSentTilt !== axes.tilt)) {
        payload.tilt = axes.tilt;
      }

      if (payload.pan === undefined && payload.tilt === undefined) {
        return false;
      }

      if (!isOpen()) {
        onCommandStatus({
          sent: false,
          pan: axes.pan !== undefined ? axes.pan : requestedPan,
          tilt: axes.tilt !== undefined ? axes.tilt : requestedTilt,
          axes: axes,
          frame: null,
          reason: "disconnected"
        });
        return false;
      }

      var frame = buildAxisFrame(payload);
      try {
        socket.send(frame);
        if (payload.pan !== undefined) lastSentPan = payload.pan;
        if (payload.tilt !== undefined) lastSentTilt = payload.tilt;
        lastSendTime = now();
        onCommandStatus({
          sent: true,
          pan: requestedPan,
          tilt: requestedTilt,
          axes: payload,
          frame: frame,
          reason: "sent"
        });
        return true;
      } catch (_err) {
        onCommandStatus({
          sent: false,
          pan: requestedPan,
          tilt: requestedTilt,
          axes: payload,
          frame: null,
          reason: "error"
        });
        return false;
      }
    }

    function requestAxes(rawAxes, opts) {
      if (!rawAxes || typeof rawAxes !== "object") return null;
      var normalized = {};
      var hasAxis = false;

      if (rawAxes.pan !== undefined) {
        var pan = normalizeAngle(rawAxes.pan);
        if (pan === null) return null;
        normalized.pan = pan;
        requestedPan = pan;
        hasAxis = true;
      }

      if (rawAxes.tilt !== undefined) {
        var tilt = normalizeAngle(rawAxes.tilt);
        if (tilt === null) return null;
        normalized.tilt = tilt;
        requestedTilt = tilt;
        hasAxis = true;
      }

      if (!hasAxis) return null;

      var immediate = Boolean(opts && opts.immediate);
      var force = Boolean(opts && opts.force);

      if (!isOpen()) {
        clearThrottleTimer();
        onCommandStatus({
          sent: false,
          pan: requestedPan,
          tilt: requestedTilt,
          axes: normalized,
          frame: null,
          reason: "disconnected"
        });
        return normalized;
      }

      if (immediate) {
        var toSend = pendingAxes ? Object.assign({}, pendingAxes, normalized) : normalized;
        clearThrottleTimer();
        sendNow(toSend, force);
        return normalized;
      }

      var elapsed = now() - lastSendTime;
      if (elapsed >= sendIntervalMs) {
        clearThrottleTimer();
        sendNow(normalized, force);
      } else {
        pendingAxes = pendingAxes ? Object.assign({}, pendingAxes, normalized) : normalized;
        if (throttleTimer === null) {
          throttleTimer = setTimer(function () {
            throttleTimer = null;
            if (pendingAxes !== null) {
              var next = pendingAxes;
              pendingAxes = null;
              sendNow(next, false);
            }
          }, sendIntervalMs - elapsed);
        }
      }
      return normalized;
    }

    function connect() {
      if (disposed) return;
      clearReconnectTimers();

      if (socket) {
        try {
          socket.onopen = null;
          socket.onclose = null;
          socket.onerror = null;
          socket.onmessage = null;
          if (socket.readyState === 0 || socket.readyState === 1) {
            socket.close();
          }
        } catch (_err) {
          // Ignore close errors on stale socket
        }
        socket = null;
      }

      state = "connecting";
      emitState();

      var ws;
      try {
        ws = createSocket(wsUrl);
      } catch (_err) {
        state = "disconnected";
        scheduleReconnect();
        return;
      }

      socket = ws;

      ws.onopen = function () {
        if (socket !== ws || disposed) return;
        clearReconnectTimers();
        retryDelayMs = INITIAL_RETRY_MS;
        lastSentPan = null;
        lastSentTilt = null;
        state = "connected";
        emitState();
      };

      ws.onclose = function () {
        if (socket !== ws || disposed) return;
        socket = null;
        clearThrottleTimer();
        state = "disconnected";
        scheduleReconnect();
      };

      ws.onerror = function () {
        // onclose always follows in standard WebSocket implementations
      };

      ws.onmessage = function () {
        // Firmware contract is Browser -> ESP32 pan/tilt commands; ignore unsolicited frames.
      };
    }

    function reconnectNow() {
      retryDelayMs = INITIAL_RETRY_MS;
      connect();
    }

    function dispose() {
      disposed = true;
      clearReconnectTimers();
      clearThrottleTimer();
      if (socket) {
        try {
          socket.onopen = null;
          socket.onclose = null;
          socket.onerror = null;
          socket.onmessage = null;
          socket.close();
        } catch (_err) {
          // Ignore
        }
        socket = null;
      }
    }

    return {
      connect: connect,
      reconnectNow: reconnectNow,
      requestAxes: requestAxes,
      dispose: dispose,
      getState: function () { return state; },
      getRequestedAngles: function () {
        return { pan: requestedPan, tilt: requestedTilt };
      }
    };
  }

  function initBrowserApp() {
    var panel = document.getElementById("app");
    if (!panel) return;

    var statusText = document.getElementById("status-text");
    var disconnectBanner = document.getElementById("disconnect-banner");
    var disconnectDetail = document.getElementById("disconnect-detail");
    var reconnectBtn = document.getElementById("reconnect-btn");
    var aimPad = document.getElementById("aim-pad");
    var reticle = document.getElementById("reticle");
    var reticleRay = document.getElementById("reticle-ray");
    var panReadout = document.getElementById("pan-readout");
    var tiltReadout = document.getElementById("tilt-readout");
    var panSlider = document.getElementById("pan-slider");
    var tiltSlider = document.getElementById("tilt-slider");
    var panDown = document.getElementById("pan-down");
    var panUp = document.getElementById("pan-up");
    var tiltDown = document.getElementById("tilt-down");
    var tiltUp = document.getElementById("tilt-up");
    var presetButtons = Array.prototype.slice.call(document.querySelectorAll(".preset-btn"));
    var wsEndpoint = document.getElementById("ws-endpoint");
    var lastCommand = document.getElementById("last-command");

    var wsUrl = buildWebSocketUrl(window.location);
    wsEndpoint.textContent = "/ws";
    wsEndpoint.title = wsUrl;

    function renderAngles(pan, tilt) {
      var p = normalizeAngle(pan);
      var t = normalizeAngle(tilt);
      if (p === null || t === null) return;

      panReadout.textContent = p + "°";
      tiltReadout.textContent = t + "°";

      panSlider.value = String(p);
      panSlider.style.setProperty("--slider-pct", ((p / MAX_ANGLE) * 100).toFixed(2) + "%");
      tiltSlider.value = String(t);
      tiltSlider.style.setProperty("--slider-pct", ((t / MAX_ANGLE) * 100).toFixed(2) + "%");

      var pos = anglesToPadSvg(p, t);
      reticle.setAttribute("transform", "translate(" + pos.x + " " + pos.y + ")");
      reticleRay.setAttribute("x2", String(pos.x));
      reticleRay.setAttribute("y2", String(pos.y));

      presetButtons.forEach(function (btn) {
        var matchPan = Number(btn.getAttribute("data-pan")) === p;
        var matchTilt = Number(btn.getAttribute("data-tilt")) === t;
        var isMatch = matchPan && matchTilt;
        btn.classList.toggle("is-active", isMatch);
        btn.setAttribute("aria-pressed", isMatch ? "true" : "false");
      });
    }

    var controller = createServoController({
      wsUrl: wsUrl,
      onStateChange: function (info) {
        panel.setAttribute("data-connection", info.state);
        if (info.state === "connected") {
          statusText.textContent = "Connected";
          disconnectBanner.hidden = true;
        } else if (info.state === "connecting") {
          statusText.textContent = "Connecting…";
          disconnectBanner.hidden = true;
        } else {
          statusText.textContent = "Disconnected";
          disconnectDetail.textContent = info.retrySeconds > 0
            ? "Retrying /ws in " + info.retrySeconds + "s. Commands will not move the servos."
            : "Commands will not move the servos until /ws reconnects.";
          disconnectBanner.hidden = false;
        }
      },
      onCommandStatus: function (status) {
        if (status.sent) {
          lastCommand.textContent = "Sent " + status.frame;
        } else if (status.reason === "disconnected") {
          lastCommand.textContent = "Not sent (" + status.pan + "°/" + status.tilt + "°) — disconnected";
        } else {
          lastCommand.textContent = "Send failed — check connection";
        }
      }
    });

    // 2D touch/mouse aim pad
    var activePointerId = null;

    function updateFromPointer(ev, immediate) {
      var rect = aimPad.getBoundingClientRect();
      var target = padPointToAngles(ev.clientX, ev.clientY, rect);
      renderAngles(target.pan, target.tilt);
      controller.requestAxes(target, { immediate: immediate });
    }

    aimPad.addEventListener("pointerdown", function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      activePointerId = ev.pointerId;
      aimPad.classList.add("is-dragging");
      if (aimPad.setPointerCapture) {
        try {
          aimPad.setPointerCapture(ev.pointerId);
        } catch (_err) {
          // Ignore synthetic events without active pointer
        }
      }
      updateFromPointer(ev, false);
    });

    aimPad.addEventListener("pointermove", function (ev) {
      if (activePointerId !== ev.pointerId) return;
      updateFromPointer(ev, false);
    });

    function finishPadDrag(ev) {
      if (activePointerId !== ev.pointerId) return;
      activePointerId = null;
      aimPad.classList.remove("is-dragging");
      updateFromPointer(ev, true);
    }

    aimPad.addEventListener("pointerup", finishPadDrag);
    aimPad.addEventListener("pointercancel", function (ev) {
      if (activePointerId !== ev.pointerId) return;
      activePointerId = null;
      aimPad.classList.remove("is-dragging");
    });

    aimPad.addEventListener("keydown", function (ev) {
      var step = ev.shiftKey ? 10 : 5;
      var cur = controller.getRequestedAngles();
      var next = null;
      if (ev.key === "ArrowLeft") next = { pan: normalizeAngle(cur.pan - step) };
      else if (ev.key === "ArrowRight") next = { pan: normalizeAngle(cur.pan + step) };
      else if (ev.key === "ArrowUp") next = { tilt: normalizeAngle(cur.tilt + step) };
      else if (ev.key === "ArrowDown") next = { tilt: normalizeAngle(cur.tilt - step) };
      else if (ev.key === "Home") next = { pan: DEFAULT_ANGLE, tilt: DEFAULT_ANGLE };
      if (!next) return;
      ev.preventDefault();
      renderAngles(
        next.pan !== undefined ? next.pan : cur.pan,
        next.tilt !== undefined ? next.tilt : cur.tilt
      );
      controller.requestAxes(next, { immediate: true });
    });

    // Pan slider & nudges (single-axis frames)
    panSlider.addEventListener("input", function () {
      var pan = normalizeAngle(panSlider.value);
      if (pan === null) return;
      renderAngles(pan, controller.getRequestedAngles().tilt);
      controller.requestAxes({ pan: pan }, { immediate: false });
    });

    panSlider.addEventListener("change", function () {
      var pan = normalizeAngle(panSlider.value);
      if (pan === null) return;
      renderAngles(pan, controller.getRequestedAngles().tilt);
      controller.requestAxes({ pan: pan }, { immediate: true });
    });

    panDown.addEventListener("click", function () {
      var cur = controller.getRequestedAngles();
      var nextPan = normalizeAngle(cur.pan - 1);
      renderAngles(nextPan, cur.tilt);
      controller.requestAxes({ pan: nextPan }, { immediate: true });
    });

    panUp.addEventListener("click", function () {
      var cur = controller.getRequestedAngles();
      var nextPan = normalizeAngle(cur.pan + 1);
      renderAngles(nextPan, cur.tilt);
      controller.requestAxes({ pan: nextPan }, { immediate: true });
    });

    // Tilt slider & nudges (single-axis frames)
    tiltSlider.addEventListener("input", function () {
      var tilt = normalizeAngle(tiltSlider.value);
      if (tilt === null) return;
      renderAngles(controller.getRequestedAngles().pan, tilt);
      controller.requestAxes({ tilt: tilt }, { immediate: false });
    });

    tiltSlider.addEventListener("change", function () {
      var tilt = normalizeAngle(tiltSlider.value);
      if (tilt === null) return;
      renderAngles(controller.getRequestedAngles().pan, tilt);
      controller.requestAxes({ tilt: tilt }, { immediate: true });
    });

    tiltDown.addEventListener("click", function () {
      var cur = controller.getRequestedAngles();
      var nextTilt = normalizeAngle(cur.tilt - 1);
      renderAngles(cur.pan, nextTilt);
      controller.requestAxes({ tilt: nextTilt }, { immediate: true });
    });

    tiltUp.addEventListener("click", function () {
      var cur = controller.getRequestedAngles();
      var nextTilt = normalizeAngle(cur.tilt + 1);
      renderAngles(cur.pan, nextTilt);
      controller.requestAxes({ tilt: nextTilt }, { immediate: true });
    });

    // Gaze presets (combined pan + tilt frames, force-sent)
    presetButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var pan = normalizeAngle(btn.getAttribute("data-pan"));
        var tilt = normalizeAngle(btn.getAttribute("data-tilt"));
        if (pan === null || tilt === null) return;
        renderAngles(pan, tilt);
        controller.requestAxes({ pan: pan, tilt: tilt }, { immediate: true, force: true });
      });
    });

    reconnectBtn.addEventListener("click", function () {
      controller.reconnectNow();
    });

    window.addEventListener("online", function () {
      if (controller.getState() === "disconnected") {
        controller.reconnectNow();
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && controller.getState() === "disconnected") {
        controller.reconnectNow();
      }
    });

    renderAngles(DEFAULT_ANGLE, DEFAULT_ANGLE);
    controller.connect();
  }

  var api = {
    MIN_ANGLE: MIN_ANGLE,
    MAX_ANGLE: MAX_ANGLE,
    DEFAULT_ANGLE: DEFAULT_ANGLE,
    normalizeAngle: normalizeAngle,
    buildAxisFrame: buildAxisFrame,
    buildWebSocketUrl: buildWebSocketUrl,
    nextRetryDelay: nextRetryDelay,
    padPointToAngles: padPointToAngles,
    anglesToPadSvg: anglesToPadSvg,
    createServoController: createServoController
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    globalScope.ServoControl = api;
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initBrowserApp);
      } else {
        initBrowserApp();
      }
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
