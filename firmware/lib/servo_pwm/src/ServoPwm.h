#pragma once

#include <stdint.h>

#include "servo_math.h"

// LEDC output for one hobby servo (normally 50 Hz). Every pulse is clamped to the
// guard range given to begin(), so a bad caller cannot drive past it.
class ServoPwm {
 public:
  // `channel` is the LEDC channel on Arduino-ESP32 2.x (ignored on 3.x): one per servo.
  bool begin(uint8_t pin, uint32_t hz, uint8_t bits, servo::PulseLimits guard, uint16_t startUs,
             uint8_t channel = 0);
  void writePulseUs(uint16_t us);
  void writeAngle(int angle, servo::PulseLimits calibrated);
  uint16_t pulseUs() const { return pulseUs_; }

 private:
  uint8_t pin_ = 0;
  uint8_t bits_ = 0;
  uint8_t channel_ = 0;
  uint32_t periodUs_ = 0;
  servo::PulseLimits guard_{0, 0};
  uint16_t pulseUs_ = 0;
  bool attached_ = false;
};
