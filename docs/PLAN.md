# ESP32 Wi-Fi Servo: Project Plan

- **Project tag:** `app-esp32-servo`
- **[Google Drive](https://drive.google.com/) asset folder:** [ESP32 Wifi Servo](https://drive.google.com/drive/folders/1naTI-DJv9lud_G4mJ6JoXdsOD-gNTCEa)
- **Task tracking:** [GitHub Issues](https://github.com/focusOtter/esp32-wifi-servo/issues)
- **Project board:** Todo → Doing → Review → Done

## Goals

- Run an SG92R servo from the parts already on hand.
- Keep the control page and servo firmware on the ESP32-C3. A phone or computer on the device's Wi-Fi network should be able to move the servo without a cloud service or separate server.
- Document the wiring and setup so someone else can repeat the demo.

## Scope

**In:** Two SG92R servos (pan and tilt for the printed [Eye robot mechanism](https://makerworld.com/en/models/1777078-eye-robot-mechanism), #16), an ESP32-C3, Michael's USB battery pack as the separate 5 V servo supply with common ground, local Wi-Fi, an ESP32-hosted page with a slider and presets, and a bench check for movement and power stability.

**Out:** Remote internet control, a mobile app, actuators beyond the two eye servos, closed-loop position feedback, and a custom enclosure or PCB.

## Milestones

| Milestone | Exit criteria |
| --- | --- |
| M1 — Wiring and servo sweep | Wiring is documented and checked. The servo sweeps between measured safe settings without binding or resetting the board. |
| M2 — Wi-Fi and served page | A phone joins the demo network and loads the page directly from the ESP32-C3. Setup instructions identify the Wi-Fi mode and device address. |
| M3 — Live control | The slider and preset buttons send valid targets over WebSocket. Invalid messages do not cause movement, and the firmware enforces the calibrated limits. |
| M4 — Polish and demo | Phone QA and power results are recorded, the README takes a newcomer from wiring to first movement, and photos and a short demo clip are available. |

## Interfaces

| Boundary | Proposed contract |
| --- | --- |
| Browser → ESP32 HTTP | `GET /` serves the control page and its local assets from the device. The page does not require an internet connection. |
| Browser → ESP32 WebSocket | Same host, path `/ws`. **v2 (#20):** each text frame is a JSON object with `pan` and/or `tilt`, each an integer in the inclusive 0–180 range: `{"pan":120}`, `{"tilt":45}`, `{"pan":90,"tilt":60}`. Pan 0 → 180 is left → right, tilt 0 → 180 is down → up, and 90/90 is centered. The v1 frame `{"angle":N}` still works and means `{"pan":N}`, but only on its own: `angle` together with `pan` or `tilt` is rejected. A frame with any invalid axis value, no axis, malformed JSON or over 128 bytes is rejected whole, and neither servo moves. Unknown keys are ignored. The page shows the requested angles rather than claiming measured servo positions. |
| Firmware → servo signal | Pan on GPIO 10, tilt on GPIO 3 (#19), after verifying the board pinout. PWM is 50 Hz (20 ms period). Treat 500–2400 µs as a proposed outer range, not as tested endpoints. Start near 1500 µs, establish a safe range on the unloaded servo, and map 0–180 to those calibrated limits, separately for each servo. An axis that runs backwards after assembly is flipped with `SERVO_PAN_INVERT` / `SERVO_TILT_INVERT` in `servo_config.h`, not in the page. |
| Supply → servo and ESP32 | The USB battery pack (5 V via USB-A breakout or cut USB cable) feeds only servo power, for both servos from the same rails. The ESP32 uses computer USB power; tie the pack ground, servo ground, and ESP32 ground together. Check for rail sag, ESP32 brownout resets during direction changes, and the pack auto-shutting off at low idle draw. |

## Responsibilities

| Role | Owns |
| --- | --- |
| Electronics | Wiring, PWM calibration, power checks, Wi-Fi, device web server, and WebSocket handling. |
| Product Engineer | The served control page, slider and presets, and browser-side WebSocket integration. |
| QA | Repeatable phone tests, invalid-input checks, and results from bench testing. |
| Writer | First-run instructions, wiring photos, and demo clip. |

## Hardware facts

| Item | Value | Status |
| --- | --- | --- |
| Firmware toolchain | PlatformIO, `espressif32@6.9.0` (Arduino-ESP32 2.0.17), board `esp32-c3-devkitm-1`, DIO flash, 4 MB layout; env `sweep` for boards with built-in USB serial, `sweep_uart` for boards with a USB-to-serial chip | Chosen (board moved from ESP32-S3 to ESP32-C3 per Michael) |
| Servo signal pins | Pan GPIO 10 (LEDC channel 0), tilt GPIO 3 (LEDC channel 2); 50 Hz, 14-bit duty | Neither is strapping/USB/UART/flash on ESP32-C3; board silkscreen checks pending (#1, #19) |
| Servo pulse guard | 500–2400 µs; firmware never outputs outside it | Set in `firmware/include/servo_config.h` |
| Servo calibrated ranges (0°–180°) | Pan and tilt each 1000–2000 µs placeholder (`SERVO_PAN_*`, `SERVO_TILT_*`) | Bench calibration pending (#2, #19) |
| Wi-Fi (demo) | AP mode by default: SSID `esp32-servo`, password `servo-demo`, page at `http://192.168.4.1/` (fixed) and `http://esp32-servo.local/`. Optional STA via git-ignored `firmware/include/wifi_secrets.h`, falling back to AP | Chosen (#4) |
| Page hosting | Files in `web/` go into the LittleFS image as-is (`pio run -e app -t uploadfs`); `GET /` serves `web/index.html`, `.gz` variants are served when present; LittleFS partition is about 1.4 MB (4 MB default layout) | Chosen (#5) |
| `/ws` handling | Both servos boot at 90/90 (midpoint of each calibrated range); each valid axis value → that servo's calibrated range; invalid commands logged on serial and ignored; no reply frames; latest value wins per axis. No auth (accepted for the demo): in STA mode anyone on that network can move the servo; the AP is WPA2-protected | Implemented (#6, v2 in #20) |
| Servo power | Michael's USB battery pack (5 V USB-A output, ≥1 A; use its highest-rated port, 2 A or more if it has one, with two servos) via USB-A breakout or cut USB cable, servos only; ESP32 on computer USB; pack GND tied to ESP32 GND. Nothing to buy: Michael has both SG92Rs. Packs may auto-shut-off at the servos' low idle draw | Decided; rail sag and auto-shutoff checks pending (#3, two-servo check #19) |

Wiring: [hardware/wiring.md](../hardware/wiring.md). Bench steps: [hardware/bench-steps.md](../hardware/bench-steps.md).

The device-hosted HTTP and WebSocket contracts should stay the same whether the ESP32 runs as an access point (AP) or joins an existing network as a station (STA).
