// Wi-Fi servo controller: joins or creates the demo network and serves the
// control page from LittleFS.

#include <Arduino.h>
#include <ESPAsyncWebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <WiFi.h>

#include "fallback_page.h"
#include "wifi_config.h"

namespace {

AsyncWebServer server(80);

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
  server.onNotFound([](AsyncWebServerRequest *request) { request->send(404, "text/plain", "Not found"); });
  server.begin();
}

}  // namespace

void setup() {
  Serial.begin(115200);
  delay(1500);
  Serial.println("\nESP32-S3 Wi-Fi servo");
  startWifi();
  startServer();
}

void loop() { delay(1000); }
