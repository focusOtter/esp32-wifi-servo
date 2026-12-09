#pragma once

// Pin, PWM, and pulse limits shared by every firmware env.
// Keep these values in sync with docs/PLAN.md and hardware/bench-notes.md.

#ifndef SERVO_PIN
#define SERVO_PIN 10
#endif

#define SERVO_PWM_HZ 50
#define SERVO_PWM_BITS 14  // ESP32-C3 LEDC maximum

// Outer guard from PLAN.md. No command, calibration or otherwise, goes past these.
#define SERVO_GUARD_MIN_US 500
#define SERVO_GUARD_MAX_US 2400

#define SERVO_CENTER_US 1500

// Calibrated endpoints mapped to 0 and 180 degrees. These are conservative
// placeholders until the M1 bench sweep measures the real SG92R limits;
// replace them with the values the sweep tool's `show` command prints.
#ifndef SERVO_MIN_US
#define SERVO_MIN_US 1000
#endif
#ifndef SERVO_MAX_US
#define SERVO_MAX_US 2000
#endif
