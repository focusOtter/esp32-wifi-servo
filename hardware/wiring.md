# Bench wiring

Michael's decision: the SG92R runs from a **separate 5 V supply**. The ESP32-S3 runs from USB. The two only share ground. Never power the servo from the ESP32's 3V3 pin, and never connect the external +5 V to the board's 5V pin.

```mermaid
flowchart LR
    usb["Computer USB<br/>(UART / COM port)"] -->|USB power + serial| esp["ESP32-S3 dev board"]
    esp -->|"GPIO 18 → signal (orange)"| servo["SG92R servo"]
    psu["Separate regulated 5 V supply"] -->|"+5 V → power (red)"| servo
    psu -->|"GND → ground (brown)"| servo
    esp ---|"GND ↔ supply GND (common ground)"| psu
```

## Connections

| From | To | Wire | Notes |
| --- | --- | --- | --- |
| ESP32-S3 pin labeled **18** | Servo signal (orange) | Jumper | PWM out, 3.3 V logic, 50 Hz. On the ESP32-S3-DevKitC-1 layout it is J1 pin 11 (between 17 and 8); go by the silkscreen label, not position. |
| Supply **+5 V** | Servo power (red) | Breadboard + rail | Servo only. Nothing else on this rail. |
| Supply **GND** | Servo ground (brown) | Breadboard − rail | |
| ESP32-S3 pin labeled **GND** / **G** | Supply GND (breadboard − rail) | Jumper | Common ground. Without it the signal has no reference and the servo jitters. |
| Computer | ESP32-S3 USB port labeled **COM** / **UART** | USB cable | Powers the board and carries the serial monitor. On two-port boards, the other port (**USB** / **OTG**) does not show the sweep tool's output. |

SG92R lead order on the 3-pin connector: brown (GND), red (+V), orange (signal). Confirm against the actual connector before power-up.

## Rules

- Wire with both the USB cable and the 5 V supply disconnected.
- Leave the servo unloaded for M1. A horn is fine; nothing attached to it, nothing in its path.
- Supply: regulated 5 V, at least 1 A. An SG92R can draw several hundred mA when it starts moving or stalls.
- If the servo rail sags (see [bench-steps.md](bench-steps.md) step 4), add an electrolytic capacitor (100 µF or larger, 10 V or higher) across the servo + and − rails right at the servo, observing polarity.

## Pin choice

GPIO 18 is a plain I/O on the ESP32-S3: not a strapping pin (0, 3, 45, 46), not USB (19, 20), not UART0 (43, 44), and not used by octal flash or PSRAM (26 to 37) on N8R8 / N16R8 modules. It is free for LEDC PWM.
