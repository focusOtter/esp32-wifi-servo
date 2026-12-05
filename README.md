# ESP32 Wi-Fi Servo

An [Espressif ESP32-S3](https://www.espressif.com/en/products/socs/esp32-s3) serves a web page over Wi-Fi. Open the page on a phone or computer, then use a slider or angle preset buttons to move an SG92R servo. The ESP32 handles both the web page and the servo signal, so no separate web server is needed.

## Parts on hand

- ESP32-S3 development board
- SG92R micro servo
- Jumper wires
- Separate regulated 5 V supply for the servo

## How it fits together

```mermaid
flowchart LR
    browser["Phone or computer browser"] <-->|HTTP and WebSocket over Wi-Fi| esp["ESP32-S3"]
    esp -->|GPIO 18| pwm["50 Hz PWM signal"]
    pwm --> servo["SG92R servo"]
    power["Separate 5 V supply"] -->|5 V and ground| servo
    power ---|Common ground| esp
```

## Proposed wiring

Disconnect both power sources before wiring. Check the ESP32-S3 board's pinout to confirm GPIO 18 is exposed and unused. Verify the servo lead colors against the connector documentation before connecting it.

| Servo lead | Connect to | Notes |
| --- | --- | --- |
| Signal (typically orange) | ESP32-S3 GPIO 18 | Proposed PWM output. |
| Power (typically red) | External supply +5 V | Do not power the servo from the ESP32's 3.3 V pin or tie the external +5 V to a USB-powered board's supply rail. |
| Ground (typically brown) | External supply ground and ESP32-S3 GND | The servo and ESP32 must share a ground reference. |

Power the ESP32-S3 separately over USB. Leave the servo horn unloaded and clear of obstructions for the first movement test.

## Getting started

This repository is in planning. There is no firmware to flash or web page to open yet. The first milestone confirms the board pinout and tests a limited servo sweep before networking is added. Once firmware and networking are ready, this section will list how to flash the board, connect to it, and test the controls.

## Repository layout

| Path | What's there or planned |
| --- | --- |
| `firmware/` | Planned: ESP32-S3 servo control, networking, and web server |
| `web/` | Planned: browser controls and bundled assets |
| `hardware/` | Planned: wiring diagram and bench notes |
| [`docs/`](docs/) | Project plan and issue seed |

See the [project plan](docs/PLAN.md) for milestones and interface details. Follow the work in [GitHub Issues](https://github.com/focusOtter/esp32-wifi-servo/issues).
