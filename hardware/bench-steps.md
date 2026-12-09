# M1 bench steps

Exact steps for the person at the bench. Each step ends with what to send back; put the results in [bench-notes.md](bench-notes.md).

You need: an ESP32-C3 board, the SG92R (step 5 adds the second SG92R), jumpers, a breadboard, Michael's USB battery pack (charged) with a USB-A breakout or a spare USB-A cable to cut (see [wiring.md](wiring.md#getting-5-v-out-of-the-battery-pack)), a USB cable for the board, and a multimeter (required: it checks the pack's polarity before the servo is connected).

## 0. Check the board and battery pack

1. Identify the ESP32-C3 board. Note any name printed on it (for example `SuperMini`, `XIAO`, `ESP32-C3-DevKitM-1`) and the marking on its chip or metal can. Look next to the USB port: if the only chip there is the ESP32-C3 itself, the board uses **built-in USB** (flash env `sweep`). If there is also a small chip marked `CP2102`, `CH340` or `CH343`, the board uses a **USB-to-serial chip** (flash env `sweep_uart`).
2. Find the pin labeled **10** (or **GPIO10** / **IO10** / **D10**) and a pin labeled **GND** on the board's silkscreen.
3. Note the battery pack's make and model, its USB-A output rating (for example "5 V 2.4 A"), and whether it has a low-current or "always on" mode. Note whether you are using a breakout or a cut cable. Then follow [wiring.md, "Getting 5 V out of the battery pack"](wiring.md#getting-5-v-out-of-the-battery-pack) to put the pack's 5 V and GND on the breadboard rails, with the servo not connected. Make the meter polarity check there, then unplug the pack.
4. Note the servo connector's wire colors in order.

**Send back:** board name and chip marking, built-in USB or USB-to-serial chip (and which chip), "10 found: yes/no", the pack details, breakout or cut cable, the rail voltage and its sign (+ rail measured against − rail), and the servo wire colors.

## 1. Wire it

Only after the step 0 meter check passes, and with everything unplugged (pack, board USB, servo), wire the servo and common ground as in [wiring.md](wiring.md). Plug in only the board's USB for now; keep the battery pack unplugged from the breadboard for now.

**Send back:** a photo of the wiring.

## 2. Flash the sweep tool

On the Mac, in Terminal:

```sh
brew install platformio            # or: pip3 install platformio
git clone https://github.com/focusOtter/esp32-wifi-servo.git
cd esp32-wifi-servo/firmware
pio run -e sweep -t upload        # built-in USB boards (step 0)
# pio run -e sweep_uart -t upload # boards with a CP2102 / CH340 / CH343 chip
pio device monitor
```

If the upload can't find the board, hold **BOOT** (may be labeled **B** or **9**), tap **RST** (or **R**), release **BOOT**, and run the upload again. On built-in USB boards the serial port name can change after a reset; if the monitor says the port is gone, quit it with `Ctrl+C` and run `pio device monitor` again. A reset can also print the `[boot]` line before the monitor reconnects, so after any reconnect type `boot` and Enter to print the last reset reason again. After uploading, tap **RST** once with the monitor open.

If nothing prints at all after a reset, you probably flashed the wrong env for the board. Flash the other one (`sweep` or `sweep_uart`) and try again.

You should see a `[boot] reset reason: ...` line, then `ESP32-C3 servo sweep tool. Both servos are at center; servo 1 (pan) is selected.` and the command list. Steps 3 and 4 use servo 1 (pan, GPIO 10). Type `help` and Enter to see it again. `Ctrl+C` quits the monitor.

**Send back:** the first lines printed after reset.

## 3. Find the safe endpoints

1. Connect and turn on the battery pack. The servo moves to center (1500 µs) and should be quiet.
2. Type `step 20`. Press `-` then Enter repeatedly while watching the horn. Stop as soon as the horn stops moving further, or the servo starts buzzing or straining.
3. Back off: press `+` then Enter twice. The servo should be quiet. Type `min`.
4. Type `c` to return to center. Now press `+` then Enter repeatedly the same way until it stops moving further or buzzes.
5. Back off with `-` twice, check it is quiet, and type `max`.
6. Type `sweep 3`. Watch the full sweep three times: no buzzing at the ends, no catching or stalls along the way.
7. Type `show`.

If a step goes wrong, type `c` to go back to center, or unplug the battery pack.

**Send back:** the output of `show` (the two `SERVO_PAN_` `#define` lines) and roughly how many degrees the horn travels between min and max.

## 4. Power stability

1. Set the multimeter to DC volts and probe the servo's red and brown wires at the breadboard. Use MIN/MAX mode if it has one.
2. Type `c` so the servo sits idle at center, then note the voltage.
3. Type `stress 20`. The servo jumps between min and max 20 times.
4. Watch the multimeter for the lowest reading during the jumps, and watch the monitor: every cycle should print `cycle N/20 ok`. A `[boot]` line in the middle means the board reset. On a built-in USB board a reset can instead drop the monitor (port gone, or output stops); reconnect and type `boot` to see the reason. Write down its reset reason (`BROWNOUT` is the one that matters).
5. If the board reset, it has forgotten the endpoints from step 3 and is back on the 1000–2000 µs placeholders. Restore them before running anything else: type `p <min µs>` then `min`, then `p <max µs>` then `max`, using the two numbers from your step 3 `show` output. Type `show` and check both `SERVO_PAN_` `#define` lines match.
6. Run `stress 20` two more times. Repeat step 5 after any reset.
7. Auto-shutoff check: type `c` and leave the servo idle for 2 minutes without typing anything. Watch the pack's lights and the multimeter. Then type `+` and Enter, then `-` and Enter. If the servo doesn't move, the rail reads 0 V, and no `[boot]` line appeared, the pack has switched itself off (see [wiring.md](wiring.md#pack-auto-shutoff)). Note roughly how long it took, wake the pack, and turn on its low-current mode if it has one. Then repeat this step once.

**Send back:** idle voltage, lowest voltage during stress, whether any `[boot]` line appeared mid-run and its reason, whether the servo ever twitched or stalled or the pack's lights flickered, and whether the pack shut off during step 7 (after how long, and whether low-current mode fixed it).

Pass: no resets, the servo rail stays at 4.6 V or higher, and the pack stays on through a 2-minute idle, in low-current mode if needed. A pack shutoff on its own is not a brownout. If it can't be avoided, note it, and wake the pack before each test. The capacitor is only for voltage sag under load: if the rail drops below 4.6 V or the servo stutters during `stress 20` (steps 3–6), unplug the pack, add the capacitor described in [wiring.md](wiring.md), and repeat steps 1–6. A pack that turns off while idle is handled in step 7, not with the capacitor.

## 5. Second servo (tilt, #19)

1. Unplug the battery pack and the board's USB. Find the pin labeled **3** (or **GPIO3** / **IO3**, **D1** on a XIAO). Wire the second SG92R as in [wiring.md](wiring.md): signal to **3**, red to the + rail, brown to the − rail, the same rails as the first servo.
2. Plug in the board's USB, open the monitor, then plug in the pack. Both servos go to center.
3. Type `servo 2`. Repeat step 3 (endpoints) for this servo: `step 20`, `-` until it stops or buzzes, back off twice, `min`, `c`, `+` until it stops or buzzes, back off twice, `max`, `sweep 3`.
4. Type `servo 1` and restore the pan endpoints from step 3 (`p <min>` `min`, `p <max>` `max`). Type `show`: it prints four `#define` lines.
5. With the meter on the rails as in step 4.1, type `stress both 20`. Both servos jump at the same moment. Note the lowest voltage and any `[boot]` line. After a reset, restore both servos' endpoints (`servo 1`, then `servo 2`, as in step 4.5) and run it once more.
6. Type `c`, then `servo 2` and `c`, and repeat the 2-minute idle check from step 4.7 with both servos fitted.

Record the results in the second-servo sections of [bench-notes.md](bench-notes.md).

**Send back:** "3 found: yes/no", the four `#define` lines from `show`, the lowest voltage during `stress both 20`, any `[boot]` line and its reason, and whether the pack shut off during the idle check.

Pass: the same as step 4. If `stress both` drops the rail below 4.6 V or resets the board, move to the pack's highest-rated port, add the capacitor from [wiring.md](wiring.md), and repeat step 5.5.
