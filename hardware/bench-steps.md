# M1 bench steps

Exact steps for the person at the bench. Each step ends with what to send back; put the results in [bench-notes.md](bench-notes.md).

You need: the ESP32-S3 board, the SG92R, jumpers, a breadboard, a regulated 5 V supply with leads you can put on a breadboard, a USB cable for the board, and a multimeter if you have one.

## 0. Check the board and supply

1. Read the module marking on the ESP32-S3 board's metal can (for example `ESP32-S3-WROOM-1 N16R8`) and note how many USB ports the board has and their labels.
2. Find the pin labeled **18** and a pin labeled **GND** on the board's silkscreen.
3. Pick the 5 V supply for the servo and note what it is (for example "5 V 2 A USB adapter with breakout").
4. Note the servo connector's wire colors in order.

**Send back:** module marking, USB port labels, "18 found: yes/no", the supply, and the servo wire colors.

## 1. Wire it

With everything unplugged, wire it as in [wiring.md](wiring.md). Plug in only the board's USB (COM / UART port) for now; keep the 5 V supply off.

**Send back:** a photo of the wiring.

## 2. Flash the sweep tool

On the Mac, in Terminal:

```sh
brew install platformio            # or: pip3 install platformio
git clone https://github.com/focusOtter/esp32-wifi-servo.git
cd esp32-wifi-servo/firmware
pio run -e sweep -t upload
pio device monitor
```

If the upload can't find the board, hold **BOOT**, tap **RST**, release **BOOT**, and run the upload again. After uploading, tap **RST** once with the monitor open.

You should see a `[boot] reset reason: ...` line, then `ESP32-S3 servo sweep tool. Servo is at center.` and the command list. Type `help` and Enter to see it again. `Ctrl+C` quits the monitor.

**Send back:** the first lines printed after reset.

## 3. Find the safe endpoints

1. Turn on the 5 V supply. The servo moves to center (1500 µs) and should be quiet.
2. Type `step 20`. Press `-` then Enter repeatedly while watching the horn. Stop as soon as the horn stops moving further, or the servo starts buzzing or straining.
3. Back off: press `+` then Enter twice. The servo should be quiet. Type `min`.
4. Type `c` to return to center. Now press `+` then Enter repeatedly the same way until it stops moving further or buzzes.
5. Back off with `-` twice, check it is quiet, and type `max`.
6. Type `sweep 3`. Watch the full sweep three times: no buzzing at the ends, no catching or stalls along the way.
7. Type `show`.

If a step goes wrong, type `c` to go back to center, or switch off the 5 V supply.

**Send back:** the output of `show` (the two `#define` lines) and roughly how many degrees the horn travels between min and max.

## 4. Power stability

1. If you have a multimeter, set it to DC volts and probe the servo's red and brown wires at the breadboard. Use MIN/MAX mode if it has one.
2. Type `c` so the servo sits idle at center, then note the voltage.
3. Type `stress 20`. The servo jumps between min and max 20 times.
4. Watch the multimeter for the lowest reading during the jumps, and watch the monitor: every cycle should print `cycle N/20 ok`. A `[boot]` line in the middle means the board reset. Write down its reset reason (`BROWNOUT` is the one that matters).
5. If the board reset, it has forgotten the endpoints from step 3 and is back on the 1000–2000 µs placeholders. Restore them before running anything else: type `p <min µs>` then `min`, then `p <max µs>` then `max`, using the two numbers from your step 3 `show` output. Type `show` and check both `#define` lines match.
6. Run `stress 20` two more times. Repeat step 5 after any reset.

**Send back:** idle voltage, lowest voltage during stress, whether any `[boot]` line appeared mid-run and its reason, and whether the servo ever twitched, stalled, or the supply's light flickered.

Pass: no resets, and the servo rail stays at 4.5 V or higher. If the rail drops below 4.5 V or the servo stutters, add the capacitor described in [wiring.md](wiring.md) and repeat step 4.
