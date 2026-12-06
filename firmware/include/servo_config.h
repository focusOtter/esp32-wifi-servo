#pragma once

// Pin, PWM, and pulse limits shared by every firmware env.
// Keep these values in sync with docs/PLAN.md and hardware/bench-notes.md.

// Pan (left/right) is the original M1 servo; tilt (up/down) is the second SG92R.
#ifndef SERVO_PAN_PIN
#define SERVO_PAN_PIN 10
#endif
#ifndef SERVO_TILT_PIN
#define SERVO_TILT_PIN 3
#endif
#define SERVO_PIN SERVO_PAN_PIN

#define SERVO_PWM_HZ 50
#define SERVO_PWM_BITS 14  // ESP32-C3 LEDC maximum

// Outer guard from PLAN.md. No command, calibration or otherwise, goes past these.
#define SERVO_GUARD_MIN_US 500
#define SERVO_GUARD_MAX_US 2400

#define SERVO_CENTER_US 1500

// Calibrated endpoints mapped to 0 and 180 degrees. These are conservative
// placeholders until the M1 bench sweep measures the real SG92R limits;
// replace them with the values the sweep tool's `show` command prints.
#ifndef SERVO_PAN_MIN_US
#define SERVO_PAN_MIN_US 1000
#endif
#ifndef SERVO_PAN_MAX_US
#define SERVO_PAN_MAX_US 2000
#endif
#ifndef SERVO_TILT_MIN_US
#define SERVO_TILT_MIN_US 1000
#endif
#ifndef SERVO_TILT_MAX_US
#define SERVO_TILT_MAX_US 2000
#endif
#define SERVO_MIN_US SERVO_PAN_MIN_US
#define SERVO_MAX_US SERVO_PAN_MAX_US

// Set to 1 after assembly if an axis runs backwards, so the page's contract holds:
// pan 0 -> 180 is left -> right and tilt 0 -> 180 is down -> up, 90/90 centered.
#ifndef SERVO_PAN_INVERT
#define SERVO_PAN_INVERT 0
#endif
#ifndef SERVO_TILT_INVERT
#define SERVO_TILT_INVERT 0
#endif
