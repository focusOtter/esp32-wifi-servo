// Wi-Fi servo controller: joins or creates the demo network, serves the
// control page from LittleFS and moves the servo on /ws angle commands.

#include <Arduino.h>
#include <ESPAsyncWebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <WiFi.h>

#include <atomic>

#include "ServoPwm.h"
#include "angle_command.h"
#include "fallback_page.h"
#include "servo_config.h"
#include "wifi_config.h"

namespace {

constexpr servo::PulseLimits kGuard{SERVO_GUARD_MIN_US, SERVO_GUARD_MAX_US};
constexpr servo::PulseLimits kCalibrated{SERVO_MIN_US, SERVO_MAX_US};
constexpr int kNoAngle = -1;

AsyncWebServer server(80);
AsyncWebSocket ws("/ws");
ServoPwm servoOut;
// Written by the AsyncTCP task, applied by loop(): only the latest command
// matters when a slider sends faster than the servo can follow.
std::atomic<int> pendingAngle{kNoAngle};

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
  int angle = kNoAngle;
  const servo::AngleParse result =
      servo::parseAngleCommand(reinterpret_cast<const char *>(data), len, angle);
  if (result != servo::AngleParse::Ok) {
    Serial.printf("[ws] client %u: rejected (%s), servo not moved\n", client->id(),
                  servo::angleParseName(result));
    return;
  }
  pendingAngle.store(angle);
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
  Serial.println("\nESP32-S3 Wi-Fi servo");
  if (!servoOut.begin(SERVO_PIN, SERVO_PWM_HZ, SERVO_PWM_BITS, kGuard, SERVO_CENTER_US)) {
    Serial.println("[servo] PWM setup failed");
  } else {
    Serial.printf("[servo] GPIO %d at center (%d us); 0-180 maps to %d-%d us\n", SERVO_PIN,
                  SERVO_CENTER_US, SERVO_MIN_US, SERVO_MAX_US);
  }
  startWifi();
  startServer();
}

void loop() {
  const int angle = pendingAngle.exchange(kNoAngle);
  if (angle != kNoAngle) {
    servoOut.writeAngle(angle, kCalibrated);
    Serial.printf("[servo] angle %d -> %u us\n", angle, servoOut.pulseUs());
  }
  static uint32_t lastCleanup = 0;
  if (millis() - lastCleanup > 1000) {
    ws.cleanupClients();
    lastCleanup = millis();
  }
  delay(5);
}
