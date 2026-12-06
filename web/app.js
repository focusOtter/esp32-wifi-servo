(function (globalScope) {
  "use strict";

  var MIN_ANGLE = 0;
  var MAX_ANGLE = 180;
  var DEFAULT_ANGLE = 90;
  var SEND_INTERVAL_MS = 50;
  var INITIAL_RETRY_MS = 1000;
  var MAX_RETRY_MS = 8000;

  function normalizeAngle(value) {
    var num = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(num)) {
      return null;
    }
    var rounded = Math.round(num);
    if (rounded < MIN_ANGLE) return MIN_ANGLE;
    if (rounded > MAX_ANGLE) return MAX_ANGLE;
    return rounded;
  }

  function buildAngleFrame(value) {
    var angle = normalizeAngle(value);
    if (angle === null) {
      throw new RangeError("Angle must be a finite number");
    }
    return JSON.stringify({ angle: angle });
  }

  function buildWebSocketUrl(loc) {
    var protocol = loc && loc.protocol === "https:" ? "wss:" : "ws:";
    var host = loc && loc.host ? loc.host : "localhost";
    return protocol + "//" + host + "/ws";
  }

  function describeArcPath(angle) {
    var clamped = normalizeAngle(angle);
    if (clamped === null) clamped = DEFAULT_ANGLE;
    var cx = 130;
    var cy = 132;
    var r = 96;
    var startX = cx - r;
    var startY = cy;
    if (clamped <= 0) {
      return "M " + startX + " " + startY + " A " + r + " " + r + " 0 0 1 " + startX + " " + startY;
    }
    var rad = (Math.PI * (180 - clamped)) / 180;
    var endX = (cx + r * Math.cos(rad)).toFixed(2);
    var endY = (cy - r * Math.sin(rad)).toFixed(2);
    return "M " + startX + " " + startY + " A " + r + " " + r + " 0 0 1 " + endX + " " + endY;
  }

  function nextRetryDelay(currentMs) {
    if (!currentMs || currentMs < INITIAL_RETRY_MS) return INITIAL_RETRY_MS;
    return Math.min(currentMs * 2, MAX_RETRY_MS);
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

    var requestedAngle = DEFAULT_ANGLE;
    var lastSentAngle = null;
    var lastSendTime = 0;
    var pendingAngle = null;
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
      pendingAngle = null;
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

    function sendNow(angle, force) {
      if (!isOpen()) {
        onCommandStatus({
          sent: false,
          angle: angle,
          frame: null,
          reason: "disconnected"
        });
        return false;
      }
      if (!force && lastSentAngle === angle) {
        return false;
      }
      var frame = buildAngleFrame(angle);
      try {
        socket.send(frame);
        lastSentAngle = angle;
        lastSendTime = now();
        onCommandStatus({
          sent: true,
          angle: angle,
          frame: frame,
          reason: "sent"
        });
        return true;
      } catch (_err) {
        onCommandStatus({
          sent: false,
          angle: angle,
          frame: null,
          reason: "error"
        });
        return false;
      }
    }

    function requestAngle(rawAngle, opts) {
      var angle = normalizeAngle(rawAngle);
      if (angle === null) return null;
      requestedAngle = angle;
      var immediate = Boolean(opts && opts.immediate);
      var force = Boolean(opts && opts.force);

      if (!isOpen()) {
        clearThrottleTimer();
        onCommandStatus({
          sent: false,
          angle: angle,
          frame: null,
          reason: "disconnected"
        });
        return angle;
      }

      if (immediate) {
        clearThrottleTimer();
        sendNow(angle, force);
        return angle;
      }

      var elapsed = now() - lastSendTime;
      if (elapsed >= sendIntervalMs) {
        clearThrottleTimer();
        sendNow(angle, force);
      } else {
        pendingAngle = angle;
        if (throttleTimer === null) {
          throttleTimer = setTimer(function () {
            throttleTimer = null;
            if (pendingAngle !== null) {
              var next = pendingAngle;
              pendingAngle = null;
              sendNow(next, false);
            }
          }, sendIntervalMs - elapsed);
        }
      }
      return angle;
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
        lastSentAngle = null;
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
        // Firmware contract is Browser -> ESP32 angle commands; ignore unsolicited frames.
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
      requestAngle: requestAngle,
      dispose: dispose,
      getState: function () { return state; },
      getRequestedAngle: function () { return requestedAngle; }
    };
  }

  function initBrowserApp() {
    var panel = document.getElementById("app");
    if (!panel) return;

    var statusText = document.getElementById("status-text");
    var disconnectBanner = document.getElementById("disconnect-banner");
    var disconnectDetail = document.getElementById("disconnect-detail");
    var reconnectBtn = document.getElementById("reconnect-btn");
    var angleReadout = document.getElementById("angle-readout");
    var slider = document.getElementById("angle-slider");
    var stepDown = document.getElementById("step-down");
    var stepUp = document.getElementById("step-up");
    var hornGroup = document.getElementById("horn-group");
    var dialFill = document.getElementById("dial-fill");
    var presetButtons = Array.prototype.slice.call(document.querySelectorAll(".preset-btn"));
    var wsEndpoint = document.getElementById("ws-endpoint");
    var lastCommand = document.getElementById("last-command");

    var wsUrl = buildWebSocketUrl(window.location);
    wsEndpoint.textContent = "/ws";
    wsEndpoint.title = wsUrl;

    function renderAngle(angle) {
      var clamped = normalizeAngle(angle);
      if (clamped === null) return;
      angleReadout.textContent = clamped + "°";
      slider.value = String(clamped);
      slider.style.setProperty("--slider-pct", ((clamped / MAX_ANGLE) * 100).toFixed(2) + "%");
      hornGroup.setAttribute("transform", "rotate(" + (clamped - 90) + " 130 132)");
      dialFill.setAttribute("d", describeArcPath(clamped));

      presetButtons.forEach(function (btn) {
        var isMatch = Number(btn.getAttribute("data-angle")) === clamped;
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
            ? "Retrying /ws in " + info.retrySeconds + "s. Commands will not move the servo."
            : "Commands will not move the servo until /ws reconnects.";
          disconnectBanner.hidden = false;
        }
      },
      onCommandStatus: function (status) {
        if (status.sent) {
          lastCommand.textContent = "Sent " + status.frame;
        } else if (status.reason === "disconnected") {
          lastCommand.textContent = "Not sent (" + status.angle + "°) — socket disconnected";
        } else {
          lastCommand.textContent = "Send failed — check connection";
        }
      }
    });

    slider.addEventListener("input", function () {
      var angle = normalizeAngle(slider.value);
      if (angle === null) return;
      renderAngle(angle);
      controller.requestAngle(angle, { immediate: false });
    });

    slider.addEventListener("change", function () {
      var angle = normalizeAngle(slider.value);
      if (angle === null) return;
      renderAngle(angle);
      controller.requestAngle(angle, { immediate: true });
    });

    presetButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var angle = normalizeAngle(btn.getAttribute("data-angle"));
        if (angle === null) return;
        renderAngle(angle);
        controller.requestAngle(angle, { immediate: true, force: true });
      });
    });

    stepDown.addEventListener("click", function () {
      var next = normalizeAngle(controller.getRequestedAngle() - 1);
      renderAngle(next);
      controller.requestAngle(next, { immediate: true });
    });

    stepUp.addEventListener("click", function () {
      var next = normalizeAngle(controller.getRequestedAngle() + 1);
      renderAngle(next);
      controller.requestAngle(next, { immediate: true });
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

    renderAngle(DEFAULT_ANGLE);
    controller.connect();
  }

  var api = {
    MIN_ANGLE: MIN_ANGLE,
    MAX_ANGLE: MAX_ANGLE,
    DEFAULT_ANGLE: DEFAULT_ANGLE,
    normalizeAngle: normalizeAngle,
    buildAngleFrame: buildAngleFrame,
    buildWebSocketUrl: buildWebSocketUrl,
    describeArcPath: describeArcPath,
    nextRetryDelay: nextRetryDelay,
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
