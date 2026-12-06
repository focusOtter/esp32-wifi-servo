# ESP32 Wi-Fi Servo

An [Espressif ESP32-C3](https://www.espressif.com/en/products/socs/esp32-c3) serves a web page over Wi-Fi. Open the page on a phone or computer, then use the controls to move two SG92R servos: pan and tilt for a printed eye mechanism. The ESP32 handles both the web page and the servo signal, so no separate web server is needed.

## Parts on hand

- ESP32-C3 development board
- Two SG92R micro servos (pan and tilt)
- Jumper wires
- USB battery pack for servo power (5 V via a USB-A breakout or cut USB cable)

## How it fits together

```mermaid
flowchart LR
    browser["Phone or computer browser"] <-->|HTTP and WebSocket over Wi-Fi| esp["ESP32-C3"]
    esp -->|GPIO 10| pwm["50 Hz PWM signal"]
    pwm --> servo["SG92R pan servo"]
    esp -->|GPIO 3| tilt["SG92R tilt servo"]
    power["USB battery pack (5 V)"] -->|5 V and ground| servo
    power -->|5 V and ground| tilt
    power ---|Common ground| esp
```

## Wiring

See [hardware/wiring.md](hardware/wiring.md) for the full diagram and pin notes. In short:

| Servo lead | Connect to | Notes |
| --- | --- | --- |
| Signal (orange) | ESP32-C3 GPIO 10 (pan) or GPIO 3 (tilt) | 50 Hz PWM output. |
| Power (red) | Battery pack +5 V | Never the ESP32's 3.3 V pin, and never the board's 5V pin. |
| Ground (brown) | Battery pack ground and ESP32-C3 GND | The servo and ESP32 must share a ground reference. |

Power the ESP32-C3 separately over USB. Leave the servo horn unloaded and clear of obstructions for the first movement test.

## Getting started

Firmware is built with [PlatformIO](https://platformio.org/) (Arduino framework on the ESP32-C3).

```sh
cd firmware
pio test -e native                         # host unit tests, no board needed
pio run -e sweep -t upload                 # M1 calibration and power-check tool
                                           # (sweep_uart for boards with a CP2102/CH340 chip)
pio device monitor                         # 115200 baud; type help
```

Follow [hardware/bench-steps.md](hardware/bench-steps.md) to confirm the wiring, measure the servo's safe pulse limits, and check power stability. Results go in [hardware/bench-notes.md](hardware/bench-notes.md).

To use the Wi-Fi controller, flash the `app` env and join the board's `esp32-servo` network, then open http://192.168.4.1/. See [firmware/README.md](firmware/README.md) for the steps and for joining an existing network instead. The servo controls have no login, so in that mode anyone on the same network can move the servo.

## Repository layout

| Path | What's there or planned |
| --- | --- |
| [`firmware/`](firmware/) | PlatformIO project: servo sweep tool (M1), Wi-Fi and page server (M2); see [firmware/README.md](firmware/README.md) |
| `web/` | Planned: browser controls and bundled assets, uploaded to the board's LittleFS as-is (`index.html` is served at `/`) |
| [`hardware/`](hardware/) | Wiring diagram, bench steps, and bench notes |
| [`docs/`](docs/) | Project plan and issue seed |

See the [project plan](docs/PLAN.md) for milestones and interface details. Follow the work in [GitHub Issues](https://github.com/focusOtter/esp32-wifi-servo/issues).
