# Bench notes

Results from [bench-steps.md](bench-steps.md). Fill in what was measured; leave "pending" until it has been.

## Setup

| Item | Value |
| --- | --- |
| Board / module marking | pending |
| USB port used for serial | pending |
| GPIO 18 confirmed on silkscreen | pending |
| Servo connector colors (in order) | pending |
| Servo supply | pending |
| Common ground (board GND to supply GND) | pending |

## Calibration (issue #2)

| Item | Value |
| --- | --- |
| Safe min pulse (0°) | pending (firmware placeholder 1000 µs) |
| Safe max pulse (180°) | pending (firmware placeholder 2000 µs) |
| Horn travel between min and max | pending |
| Binding or buzzing seen in `sweep 3` | pending |

After calibration, copy the min and max into `SERVO_MIN_US` / `SERVO_MAX_US` in [`firmware/include/servo_config.h`](../firmware/include/servo_config.h) and into the servo row of [docs/PLAN.md](../docs/PLAN.md).

## Power stability (issue #3)

| Run | Idle V | Lowest V during stress | Mid-run resets (reason) | Servo stutter / notes |
| --- | --- | --- | --- | --- |
| stress 20 #1 | pending | pending | pending | pending |
| stress 20 #2 | pending | pending | pending | pending |
| stress 20 #3 | pending | pending | pending | pending |

Follow-up needed: pending
