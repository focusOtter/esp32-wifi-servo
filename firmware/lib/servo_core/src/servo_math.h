#pragma once

#include <stdint.h>

namespace servo {

constexpr int kMinAngle = 0;
constexpr int kMaxAngle = 180;

struct PulseLimits {
  uint16_t minUs;
  uint16_t maxUs;
};

inline uint16_t clampPulseUs(long us, PulseLimits limits) {
  if (us < limits.minUs) return limits.minUs;
  if (us > limits.maxUs) return limits.maxUs;
  return static_cast<uint16_t>(us);
}

// Maps 0..180 degrees linearly onto [minUs, maxUs], rounding to the nearest
// microsecond. Angles outside 0..180 are clamped.
inline uint16_t angleToPulseUs(int angle, PulseLimits limits) {
  if (angle < kMinAngle) angle = kMinAngle;
  if (angle > kMaxAngle) angle = kMaxAngle;
  const uint32_t span = limits.maxUs - limits.minUs;
  return static_cast<uint16_t>(limits.minUs + (span * angle + kMaxAngle / 2) / kMaxAngle);
}

// Converts a pulse width to an LEDC duty value for the given period and
// resolution, rounding to the nearest count.
inline uint32_t pulseUsToDuty(uint16_t us, uint32_t periodUs, uint8_t bits) {
  const uint64_t maxDuty = (1ULL << bits) - 1;
  return static_cast<uint32_t>((us * maxDuty + periodUs / 2) / periodUs);
}

}  // namespace servo
