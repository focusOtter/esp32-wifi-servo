#include "ServoPwm.h"

#include <Arduino.h>

namespace {
constexpr uint8_t kLedcChannel = 0;  // Arduino-ESP32 2.x only
}

bool ServoPwm::begin(uint8_t pin, uint32_t hz, uint8_t bits, servo::PulseLimits guard,
                     uint16_t startUs) {
  pin_ = pin;
  bits_ = bits;
  periodUs_ = 1000000UL / hz;
  guard_ = guard;
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  attached_ = ledcAttach(pin_, hz, bits);
#else
  attached_ = ledcSetup(kLedcChannel, hz, bits) != 0;
  if (attached_) ledcAttachPin(pin_, kLedcChannel);
#endif
  if (attached_) writePulseUs(startUs);
  return attached_;
}

void ServoPwm::writePulseUs(uint16_t us) {
  if (!attached_) return;
  pulseUs_ = servo::clampPulseUs(us, guard_);
  const uint32_t duty = servo::pulseUsToDuty(pulseUs_, periodUs_, bits_);
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(pin_, duty);
#else
  ledcWrite(kLedcChannel, duty);
#endif
}

void ServoPwm::writeAngle(int angle, servo::PulseLimits calibrated) {
  writePulseUs(servo::angleToPulseUs(angle, calibrated));
}
