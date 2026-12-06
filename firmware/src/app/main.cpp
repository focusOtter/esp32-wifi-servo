// Wi-Fi servo controller: joins or creates the demo network, serves the
// control page from LittleFS and moves the pan/tilt servos on /ws commands.

#include <Arduino.h>
#include <ESPAsyncWebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <WiFi.h>

#include <atomic>

#include "ServoPwm.h"
#include "axis_command.h"
#include "fallback_page.h"
#include "servo_config.h"
#include "wifi_config.h"

namespace {

constexpr servo::PulseLimits kGuard{SERVO_GUARD_MIN_US, SERVO_GUARD_MAX_US};
constexpr servo::PulseLimits kPanCalibrated{SERVO_PAN_MIN_US, SERVO_PAN_MAX_US};
constexpr servo::PulseLimits kTiltCalibrated{SERVO_TILT_MIN_US, SERVO_TILT_MAX_US};
constexpr int kNoAngle = servo::kAxisUnset;

AsyncWebServer server(80);
AsyncWebSocket ws("/ws");
ServoPwm panServo;
ServoPwm tiltServo;
// Written by the AsyncTCP task, applied by loop(): only the latest value per
// axis matters when a pad or slider sends faster than the servos can follow.
std::atomic<int> pendingPan{kNoAngle};
std::atomic<int> pendingTilt{kNoAngle};

int orient(int angle, bool invert) { return invert ? servo::kMaxAngle - angle : angle; }

void onWsEvent(AsyncWebSocket *, AsyncWebSocketClient *client, AwsEventType type, void *arg,
               uint8_t *data, size_t len) {
  if (type == WS_EVT_CONNECT) {
    Serial.printf("[ws] client %u connected\n", client->id());
    return;
  }
  if (type == WS_EVT_DISCONNECT) {
    Serial.printf("[ws] client %u disconnected\n", client->id());
    return;
  }
  if (type != WS_EVT_DATA) return;
  const auto *info = static_cast<AwsFrameInfo *>(arg);
  // One complete, unfragmented text frame per command; anything else is ignored.
  if (!info->final || info->index != 0 || info->len != len || info->opcode != WS_TEXT) {
    Serial.printf("[ws] client %u: ignored non-text or fragmented frame\n", client->id());
    return;
  }
  servo::AxisCommand cmd;
  const servo::AxisParse result =
      servo::parseAxisCommand(reinterpret_cast<const char *>(data), len, cmd);
  if (result != servo::AxisParse::Ok) {
    Serial.printf("[ws] client %u: rejected (%s), servos not moved\n", client->id(),
                  servo::axisParseName(result));
    return;
  }
  if (cmd.pan != kNoAngle) pendingPan.store(cmd.pan);
  if (cmd.tilt != kNoAngle) pendingTilt.store(cmd.tilt);
}

bool connectStation() {
#ifdef WIFI_STA_SSID
  Serial.printf("[wifi] joining \"%s\"", WIFI_STA_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(DEVICE_HOSTNAME);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_STA_SSID, WIFI_STA_PASSWORD);
  const uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < WIFI_STA_TIMEOUT_MS) {
    delay(500);
    Serial.print('.');
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[wifi] STA mode: connected to \"%s\", address http://%s/\n", WIFI_STA_SSID,
                  WiFi.localIP().toString().c_str());
    return true;
  }
  Serial.println("[wifi] could not join; falling back to the access point");
  WiFi.disconnect(true);
#endif
  return false;
}

void startAccessPoint() {
  const IPAddress ip(WIFI_AP_IP);
  WiFi.mode(WIFI_AP);
  WiFi.softAPConfig(ip, ip, IPAddress(255, 255, 255, 0));
  if (!WiFi.softAP(WIFI_AP_SSID, WIFI_AP_PASSWORD, WIFI_AP_CHANNEL)) {
    Serial.println("[wifi] failed to start the access point (password must be 8-63 characters)");
    return;
  }
  WiFi.softAPsetHostname(DEVICE_HOSTNAME);
  Serial.printf("[wifi] AP mode: network \"%s\", address http://%s/\n", WIFI_AP_SSID,
                WiFi.softAPIP().toString().c_str());
}

void startWifi() {
  if (!connectStation()) startAccessPoint();
  if (MDNS.begin(DEVICE_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[wifi] mDNS: http://%s.local/\n", DEVICE_HOSTNAME);
  }
}

void startServer() {
  const bool fsOk = LittleFS.begin(false);
  const bool hasPage = fsOk && (LittleFS.exists("/index.html") || LittleFS.exists("/index.html.gz"));
  if (hasPage) {
    server.serveStatic("/", LittleFS, "/").setDefaultFile("index.html").setCacheControl("no-cache");
    Serial.println("[http] serving the control page from LittleFS");
  } else {
    server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) {
      request->send(200, "text/html", kFallbackPage);
    });
    Serial.printf("[http] %s; serving the fallback page. Run: pio run -e app -t uploadfs\n",
                  fsOk ? "no index.html in LittleFS" : "LittleFS not mounted");
  }
  ws.onEvent(onWsEvent);
  server.addHandler(&ws);
  server.onNotFound([](AsyncWebServerRequest *request) { request->send(404, "text/plain", "Not found"); });
  server.begin();
}

}  // namespace

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("\nESP32-C3 Wi-Fi servo");
  // Boot at the same pulse a 90 command gives, so center stays put after calibration.
  const uint16_t panCenter = servo::angleToPulseUs(orient(90, SERVO_PAN_INVERT), kPanCalibrated);
  const uint16_t tiltCenter = servo::angleToPulseUs(orient(90, SERVO_TILT_INVERT), kTiltCalibrated);
  if (!panServo.begin(SERVO_PAN_PIN, SERVO_PWM_HZ, SERVO_PWM_BITS, kGuard, panCenter, 0) ||
      !tiltServo.begin(SERVO_TILT_PIN, SERVO_PWM_HZ, SERVO_PWM_BITS, kGuard, tiltCenter, 2)) {
    Serial.println("[servo] PWM setup failed");
  } else {
    Serial.printf("[servo] pan GPIO %d (%d-%d us), tilt GPIO %d (%d-%d us), at 90/90 (%u/%u us)\n",
                  SERVO_PAN_PIN, SERVO_PAN_MIN_US, SERVO_PAN_MAX_US, SERVO_TILT_PIN,
                  SERVO_TILT_MIN_US, SERVO_TILT_MAX_US, panCenter, tiltCenter);
  }
  startWifi();
  startServer();
}

void loop() {
  const int pan = pendingPan.exchange(kNoAngle);
  if (pan != kNoAngle) {
    panServo.writeAngle(orient(pan, SERVO_PAN_INVERT), kPanCalibrated);
    Serial.printf("[servo] pan %d -> %u us\n", pan, panServo.pulseUs());
  }
  const int tilt = pendingTilt.exchange(kNoAngle);
  if (tilt != kNoAngle) {
    tiltServo.writeAngle(orient(tilt, SERVO_TILT_INVERT), kTiltCalibrated);
    Serial.printf("[servo] tilt %d -> %u us\n", tilt, tiltServo.pulseUs());
  }
  static uint32_t lastCleanup = 0;
  if (millis() - lastCleanup > 1000) {
    ws.cleanupClients();
    lastCleanup = millis();
  }
  delay(5);
}
