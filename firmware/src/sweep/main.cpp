// M1 bench tool: find safe SG92R pulse endpoints and check power stability.
// Open the serial monitor at 115200 baud and type `help`.

#include <Arduino.h>
#include <esp_system.h>

#include "ServoPwm.h"
#include "servo_config.h"
#include "servo_math.h"

namespace {

constexpr servo::PulseLimits kGuard{SERVO_GUARD_MIN_US, SERVO_GUARD_MAX_US};
constexpr uint16_t kSweepStepUs = 10;
constexpr uint32_t kSweepStepMs = 20;      // ~500 us/s: slow enough to watch for binding
constexpr uint32_t kStressDwellMs = 600;   // time at each endpoint during the stress test

constexpr uint32_t kBootMagic = 0x53525630;  // "SRV0"
RTC_NOINIT_ATTR uint32_t rtcMagic;
RTC_NOINIT_ATTR uint32_t rtcBootsSincePowerOn;
RTC_NOINIT_ATTR uint32_t rtcBrownoutsSincePowerOn;

ServoPwm servoOut;
servo::PulseLimits marked{SERVO_MIN_US, SERVO_MAX_US};
uint16_t stepUs = 10;
String line;

const char *resetReasonName(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON: return "power-on";
    case ESP_RST_EXT: return "external pin";
    case ESP_RST_SW: return "software";
    case ESP_RST_PANIC: return "panic";
    case ESP_RST_INT_WDT: return "interrupt watchdog";
    case ESP_RST_TASK_WDT: return "task watchdog";
    case ESP_RST_WDT: return "other watchdog";
    case ESP_RST_DEEPSLEEP: return "deep sleep";
    case ESP_RST_BROWNOUT: return "BROWNOUT";
    case ESP_RST_SDIO: return "sdio";
    default: return "unknown";
  }
}

esp_reset_reason_t bootReason = ESP_RST_UNKNOWN;

void printBootReport() {
  Serial.printf("\n[boot] reset reason: %s | boots since power-on: %lu | brownouts: %lu\n",
                resetReasonName(bootReason), (unsigned long)rtcBootsSincePowerOn,
                (unsigned long)rtcBrownoutsSincePowerOn);
  if (bootReason == ESP_RST_BROWNOUT) {
    Serial.println("[boot] *** The last reset was a BROWNOUT. Record it in hardware/bench-notes.md. ***");
  }
}

void reportBoot() {
  const esp_reset_reason_t reason = esp_reset_reason();
  bootReason = reason;
  if (reason == ESP_RST_POWERON || rtcMagic != kBootMagic) {
    rtcMagic = kBootMagic;
    rtcBootsSincePowerOn = 0;
    rtcBrownoutsSincePowerOn = 0;
  }
  rtcBootsSincePowerOn++;
  if (reason == ESP_RST_BROWNOUT) rtcBrownoutsSincePowerOn++;
  printBootReport();
}

void printStatus() {
  Serial.printf("pulse %u us | step %u us | min %u us | max %u us | guard %u-%u us | GPIO %d\n",
                servoOut.pulseUs(), stepUs, marked.minUs, marked.maxUs, kGuard.minUs, kGuard.maxUs,
                SERVO_PIN);
}

void printHelp() {
  Serial.println(
      "Commands (press Enter after each):\n"
      "  c          go to center (" + String(SERVO_CENTER_US) + " us)\n"
      "  p <us>     go to a pulse width, e.g. p 1200\n"
      "  + / -      move one step up / down\n"
      "  step <us>  set the step size (1-100)\n"
      "  min / max  mark the current pulse as the safe min / max endpoint\n"
      "  sweep [n]  slow sweep min -> max -> min, n times (default 1)\n"
      "  stress [n] fast min <-> max direction changes, n cycles (default 20)\n"
      "  show       print current values and the servo_config.h lines to copy\n"
      "  boot       print the last reset reason again\n"
      "  help       this list");
}

void moveTo(long us) {
  servoOut.writePulseUs(servo::clampPulseUs(us, kGuard));
  printStatus();
}

// Returns false if the user typed anything other than a line ending, which
// aborts long motions. Line endings are ignored so the Enter that started the
// motion (CR followed by LF) does not stop it.
bool waitOrAbort(uint32_t ms) {
  const uint32_t start = millis();
  while (millis() - start < ms) {
    while (Serial.available()) {
      const int ch = Serial.read();
      if (ch == '\r' || ch == '\n') continue;
      while (Serial.available()) Serial.read();
      return false;
    }
    delay(1);
  }
  return true;
}

void stopAndCenter() {
  Serial.println("stopped; returning to center");
  moveTo(SERVO_CENTER_US);
}

// Accepts only a non-empty run of digits, so a typo like "p l200" is rejected
// instead of becoming 0.
bool parseNumber(const String &text, long &out) {
  if (text.isEmpty() || text.length() > 6) return false;
  for (size_t i = 0; i < text.length(); i++) {
    if (!isDigit(text[i])) return false;
  }
  out = text.toInt();
  return true;
}

bool rampTo(uint16_t target) {
  uint16_t us = servoOut.pulseUs();
  while (us != target) {
    if (us < target) us = (target - us > kSweepStepUs) ? us + kSweepStepUs : target;
    else us = (us - target > kSweepStepUs) ? us - kSweepStepUs : target;
    servoOut.writePulseUs(us);
    if (!waitOrAbort(kSweepStepMs)) return false;
  }
  return true;
}

void sweep(long cycles) {
  if (marked.minUs >= marked.maxUs) {
    Serial.println("min must be below max");
    return;
  }
  Serial.printf("sweeping %u <-> %u us, %ld cycle(s); type anything + Enter to stop and center\n", marked.minUs,
                marked.maxUs, cycles);
  for (long i = 1; i <= cycles; i++) {
    if (!rampTo(marked.minUs) || !rampTo(marked.maxUs) || !rampTo(marked.minUs)) {
      stopAndCenter();
      return;
    }
    Serial.printf("  cycle %ld/%ld done\n", i, cycles);
  }
  printStatus();
}

void stress(long cycles) {
  if (marked.minUs >= marked.maxUs) {
    Serial.println("min must be below max");
    return;
  }
  Serial.printf("stress: jumping %u <-> %u us, %ld cycle(s), %lu ms dwell; anything + Enter stops and centers\n",
                marked.minUs, marked.maxUs, cycles, (unsigned long)kStressDwellMs);
  const uint32_t start = millis();
  for (long i = 1; i <= cycles; i++) {
    servoOut.writePulseUs(marked.maxUs);
    if (!waitOrAbort(kStressDwellMs)) { stopAndCenter(); return; }
    servoOut.writePulseUs(marked.minUs);
    if (!waitOrAbort(kStressDwellMs)) { stopAndCenter(); return; }
    Serial.printf("  cycle %ld/%ld ok, %lu ms\n", i, cycles, (unsigned long)(millis() - start));
  }
  Serial.println("stress done with no reset. A brownout would have rebooted the board and printed [boot].");
  moveTo(SERVO_CENTER_US);
}

void show() {
  printStatus();
  Serial.printf("Paste into firmware/include/servo_config.h:\n"
                "#define SERVO_MIN_US %u\n#define SERVO_MAX_US %u\n",
                marked.minUs, marked.maxUs);
}

void handle(String cmd) {
  cmd.trim();
  if (cmd.isEmpty()) return;
  const int space = cmd.indexOf(' ');
  const String verb = space < 0 ? cmd : cmd.substring(0, space);
  const String arg = space < 0 ? "" : cmd.substring(space + 1);

  long n = 0;
  if (verb == "c") moveTo(SERVO_CENTER_US);
  else if (verb == "p" && parseNumber(arg, n)) moveTo(n);
  else if (verb == "+") moveTo((long)servoOut.pulseUs() + stepUs);
  else if (verb == "-") moveTo((long)servoOut.pulseUs() - stepUs);
  else if (verb == "step" && parseNumber(arg, n) && n >= 1 && n <= 100) { stepUs = n; printStatus(); }
  else if (verb == "min") { marked.minUs = servoOut.pulseUs(); printStatus(); }
  else if (verb == "max") { marked.maxUs = servoOut.pulseUs(); printStatus(); }
  else if (verb == "sweep" && arg.isEmpty()) sweep(1);
  else if (verb == "sweep" && parseNumber(arg, n) && n >= 1) sweep(n);
  else if (verb == "stress" && arg.isEmpty()) stress(20);
  else if (verb == "stress" && parseNumber(arg, n) && n >= 1) stress(n);
  else if (verb == "show") show();
  else if (verb == "boot") printBootReport();
  else if (verb == "help" || verb == "?") printHelp();
  else Serial.println("not understood; nothing moved. Type help");
}

}  // namespace

void setup() {
  Serial.begin(115200);
  delay(1500);  // give the USB serial monitor time to attach
  reportBoot();
  if (!servoOut.begin(SERVO_PIN, SERVO_PWM_HZ, SERVO_PWM_BITS, kGuard, SERVO_CENTER_US)) {
    Serial.println("[error] LEDC setup failed; servo output is off");
  }
  Serial.println("ESP32-C3 servo sweep tool. Servo is at center.");
  printStatus();
  printHelp();
  Serial.print("> ");
}

void loop() {
  while (Serial.available()) {
    const char ch = Serial.read();
    if (ch == '\r' || ch == '\n') {
      if (line.length()) {
        Serial.println();
        handle(line);
        line = "";
        Serial.print("> ");
      }
    } else if (line.length() < 32) {
      line += ch;
      Serial.print(ch);
    }
  }
}
