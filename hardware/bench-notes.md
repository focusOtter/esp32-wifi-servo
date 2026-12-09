# Bench notes

Results from [bench-steps.md](bench-steps.md). Fill in what was measured; leave "pending" until it has been.

## Setup

| Item | Value |
| --- | --- |
| ESP32-C3 board name / chip marking | pending |
| Serial: built-in USB (`sweep`) or USB-to-serial chip (`sweep_uart`) | pending |
| GPIO 10 (pan) confirmed on silkscreen | pending |
| GPIO 3 (tilt, #19) confirmed on silkscreen | pending |
| Servo connector colors (in order) | pending |
| Servo supply (battery pack make / model, output rating) | pending |
| 5 V take-off (USB-A breakout or cut cable) | pending |
| Pack low-current / always-on mode | pending |
| Common ground (board GND to pack GND) | pending |

## Calibration: pan servo, GPIO 10 (issue #2)

| Item | Value |
| --- | --- |
| Safe min pulse (0°) | pending (firmware placeholder 1000 µs) |
| Safe max pulse (180°) | pending (firmware placeholder 2000 µs) |
| Horn travel between min and max | pending |
| Binding or buzzing seen in `sweep 3` | pending |

## Calibration: tilt servo, GPIO 3 (issue #19)

| Item | Value |
| --- | --- |
| Safe min pulse (0°) | pending (firmware placeholder 1000 µs) |
| Safe max pulse (180°) | pending (firmware placeholder 2000 µs) |
| Horn travel between min and max | pending |
| Binding or buzzing seen in `sweep 3` | pending |

After calibration, copy the four `#define` lines from `show` (`SERVO_PAN_MIN_US` / `SERVO_PAN_MAX_US` and `SERVO_TILT_MIN_US` / `SERVO_TILT_MAX_US`) into [`firmware/include/servo_config.h`](../firmware/include/servo_config.h) and into the calibrated-range row of [docs/PLAN.md](../docs/PLAN.md).

## Power stability: pan servo only (issue #3)

| Run | Idle V | Lowest V during stress | Mid-run resets (reason) | Servo stutter / notes |
| --- | --- | --- | --- | --- |
| stress 20 #1 | pending | pending | pending | pending |
| stress 20 #2 | pending | pending | pending | pending |
| stress 20 #3 | pending | pending | pending | pending |

| Pack auto-shutoff | Result |
| --- | --- |
| Shut off during 2-minute idle (after how long) | pending |
| Stays on with low-current mode | pending |

## Power stability: both servos (issue #19)

Pass: no resets and the rail stays at 4.6 V or higher during `stress both 20`.

| Run | Idle V | Lowest V during stress | Mid-run resets (reason) | Servo stutter / notes |
| --- | --- | --- | --- | --- |
| stress both 20 #1 | pending | pending | pending | pending |
| stress both 20 #2 (after any reset) | pending | pending | pending | pending |

| Pack port and capacitor | Result |
| --- | --- |
| Pack USB-A port used (rating) | pending |
| Capacitor (470–1000 µF) needed | pending |

| Pack auto-shutoff, both servos fitted | Result |
| --- | --- |
| Shut off during 2-minute idle (after how long) | pending |
| Stays on with low-current mode | pending |

Follow-up needed: pending
