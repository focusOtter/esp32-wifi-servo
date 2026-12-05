# Bench wiring

The SG92R runs from **Michael's USB battery pack**, a separate 5 V supply. The 5 V and GND come off the pack through a USB-A breakout or a cut USB cable. The ESP32-S3 runs from the computer's USB. The pack and the board share ground only. Never power the servo from the ESP32's 3V3 pin, and never connect the pack's +5 V to the board's 5V pin. Nothing needs to be bought.

```mermaid
flowchart LR
    usb["Computer USB<br/>(UART / COM port)"] -->|USB power + serial| esp["ESP32-S3 dev board"]
    esp -->|"GPIO 18 → signal (orange)"| servo["SG92R servo"]
    psu["USB battery pack<br/>(via USB-A breakout or cut cable)"] -->|"+5 V → power (red)"| servo
    psu -->|"GND → ground (brown)"| servo
    esp ---|"GND ↔ pack GND (common ground)"| psu
```

## Connections

| From | To | Wire | Notes |
| --- | --- | --- | --- |
| ESP32-S3 pin labeled **18** | Servo signal (orange) | Jumper | PWM out, 3.3 V logic, 50 Hz. On the ESP32-S3-DevKitC-1 layout it is J1 pin 11 (between 17 and 8); go by the silkscreen label, not position. |
| Pack **+5 V** (breakout `VBUS`/`5V`, or the cut cable's +5 V wire) | Servo power (red) | Breadboard + rail | Servo only. Nothing else on this rail. |
| Pack **GND** (breakout `GND`, or the cut cable's ground wire) | Servo ground (brown) | Breadboard − rail | |
| ESP32-S3 pin labeled **GND** / **G** | Pack GND (breadboard − rail) | Jumper | Common ground. Without it the signal has no reference and the servo jitters. |
| Computer | ESP32-S3 USB port labeled **COM** / **UART** | USB cable | Powers the board and carries the serial monitor. On two-port boards, the other port (**USB** / **OTG**) does not show the sweep tool's output. |

SG92R lead order on the 3-pin connector: brown (GND), red (+V), orange (signal). Confirm against the actual connector before power-up.

## Getting 5 V out of the battery pack

Do this before wiring the servo, with the servo disconnected from the breadboard. Make every connection with the pack **unplugged**; plug it in only for the meter checks below, then unplug it again. A multimeter is required for this. Use the pack's USB-A **output** port, since a USB-C port on a pack can be input-only or may only turn on when a phone negotiates with it.

**Option A: USB-A breakout board**

1. With the breakout unplugged from the pack, wire its `VBUS` (or `5V`) pin to the breadboard + rail and its `GND` pin to the − rail. Leave `D+` and `D−` unconnected.
2. Plug the breakout into the pack and turn the pack on. Set the meter to DC volts, red probe on the + rail and black probe on the − rail. It should read **+4.75 to +5.25 V**. A negative reading means `VBUS` and `GND` are swapped.
3. Unplug the pack. Fix any swap before going on.

**Option B: cut USB cable** (a spare USB-A cable from the cable box)

1. With the cable unplugged, cut off the far end and strip about 3 cm of the outer jacket. Fold back any foil or braided shield and its bare drain wire, twist them together and cover them with tape or heat-shrink.
2. Separate the inner conductors, usually red (+5 V), black (GND), green and white (data). Cover the end of each data wire separately with tape or heat-shrink, so no bare copper shows.
3. Strip about 5 mm from the red and black wires only. Push each into its own breadboard row, away from the rails and from each other, so the two bare ends can't touch.
4. Plug the cable into the pack and turn the pack on. Set the meter to DC volts, red probe on the red wire's row and black probe on the black wire's row. It should read **+4.75 to +5.25 V**. If it reads negative, the colors are swapped: the wire under the black probe is +5 V. If no reading is near 5 V, stop and report what you see; don't guess.
5. Unplug the pack. Mark the +5 V wire with tape, then move the +5 V wire to the + rail and the ground wire to the − rail.
6. Plug the pack in again and check that the + rail reads **+4.75 to +5.25 V** against the − rail. Then unplug the pack.

Only after this check passes, with the pack unplugged, connect the servo and the common ground as in the table above.

## Pack auto-shutoff

Most USB battery packs switch off by themselves when the load stays small, usually under about 50–100 mA for 10–60 s. An SG92R holding still draws only a few mA, so the pack can switch off while the servo is idle. When that happens the servo goes limp and stops responding, the pack's lights go out, and the rail reads 0 V. The ESP32 stays on because it runs from the computer's USB, so the monitor shows **no** `[boot]` line. That is how to tell a pack shutoff from a brownout.

If it happens: press the pack's button to wake it and check the rail is back at about 5 V. If the pack has a low-current or "always on" mode (often a long press or double press of its button), turn it on. Otherwise, wake the pack just before each test and don't leave the servo idle for long between steps.

## Rules

- Wire with both the USB cable and the battery pack disconnected.
- Leave the servo unloaded for M1. A horn is fine; nothing attached to it, nothing in its path.
- Pack output: 5 V USB, at least 1 A (most packs give 2 A or more). An SG92R can draw several hundred mA when it starts moving or stalls.
- If the servo rail sags (see [bench-steps.md](bench-steps.md) step 4), add an electrolytic capacitor (100 µF or larger, 10 V or higher) across the servo + and − rails right at the servo, observing polarity.

## Pin choice

GPIO 18 is a plain I/O on the ESP32-S3: not a strapping pin (0, 3, 45, 46), not USB (19, 20), not UART0 (43, 44), and not used by octal flash or PSRAM (26 to 37) on N8R8 / N16R8 modules. It is free for LEDC PWM.
