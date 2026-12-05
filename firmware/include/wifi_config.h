#pragma once

// Wi-Fi settings for the control page. Defaults run the ESP32-S3 as its own
// access point (AP). To join an existing network (STA) instead, copy
// wifi_secrets.example.h to wifi_secrets.h (git-ignored) and fill it in.

#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#endif

#ifndef DEVICE_HOSTNAME
#define DEVICE_HOSTNAME "esp32-servo"  // also the mDNS name: http://esp32-servo.local
#endif

// Demo access point. The password only keeps casual passers-by off the demo
// network; change it in wifi_secrets.h for anything beyond a bench demo.
#ifndef WIFI_AP_SSID
#define WIFI_AP_SSID "esp32-servo"
#endif
#ifndef WIFI_AP_PASSWORD
#define WIFI_AP_PASSWORD "servo-demo"  // 8-63 characters
#endif
#ifndef WIFI_AP_CHANNEL
#define WIFI_AP_CHANNEL 6
#endif
#define WIFI_AP_IP 192, 168, 4, 1

// If WIFI_STA_SSID is defined, the board tries that network first and falls
// back to the access point when it cannot connect within this time.
#ifndef WIFI_STA_TIMEOUT_MS
#define WIFI_STA_TIMEOUT_MS 20000
#endif
