# Firmware

PlatformIO project for the ESP32-C3 (Arduino framework). Run every command from this folder.

| Env | What it is | Command |
| --- | --- | --- |
| `sweep` | M1 serial tool for calibration and power checks | `pio run -e sweep -t upload && pio device monitor` |
| `app` | Wi-Fi controller: serves the control page | see below |
| `sweep_uart`, `app_uart` | Same two, for C3 boards with a CP2102 / CH340 / CH343 USB-to-serial chip (for example the ESP32-C3-DevKitM-1) | replace `sweep` / `app` in the commands |
| `native` | Host unit tests, no board needed | `pio test -e native` |

The default `sweep` and `app` envs send the serial monitor over the C3's built-in USB (SuperMini, XIAO and similar boards). If the monitor prints nothing after a reset, the board probably has a USB-to-serial chip: flash the `_uart` env instead.

Pin, PWM and pulse limits live in [`include/servo_config.h`](include/servo_config.h). Wi-Fi settings live in [`include/wifi_config.h`](include/wifi_config.h).

## Flash the Wi-Fi controller

```sh
pio run -e app -t uploadfs     # control page: repo web/ folder -> LittleFS
pio run -e app -t upload       # firmware
pio device monitor             # 115200 baud; prints the Wi-Fi mode and address
```

`uploadfs` builds the LittleFS image from the repo's [`web/`](../web/) folder. `index.html` there is what `GET /` returns. Until that folder exists or has been uploaded, `/` shows a short "control page not uploaded" page. Re-run `uploadfs` whenever the page changes; the firmware only needs re-uploading when firmware code changes.

## Wi-Fi

### Demo mode: access point (default)

The board creates its own network. Nothing to configure and no internet needed.

| Setting | Value |
| --- | --- |
| Network name | `esp32-servo` |
| Password | `servo-demo` |
| Page address | http://192.168.4.1/ (fixed, same after every reboot) |
| Also works on iPhone and Mac | http://esp32-servo.local/ |

Connect from a phone:

1. Power the board (USB) and wait about 5 seconds.
2. On the phone, open Wi-Fi settings and join `esp32-servo` with password `servo-demo`.
3. If the phone warns that the network has no internet, choose to stay connected. If the page still won't load, turn off mobile data for the test.
4. Open http://192.168.4.1/ in the browser.

After a reboot the network name and address stay the same; the phone rejoins on its own or from Wi-Fi settings.

### Optional: join an existing network (station mode)

1. Copy `include/wifi_secrets.example.h` to `include/wifi_secrets.h`. That file is git-ignored, so credentials never get committed.
2. Uncomment and fill in `WIFI_STA_SSID` and `WIFI_STA_PASSWORD`. Use a 2.4 GHz network; the ESP32-C3 does not support 5 GHz.
3. Run `pio run -e app -t upload` and open the monitor. It prints `STA mode: connected to "...", address http://<ip>/`.
4. Open that address, or http://esp32-servo.local/, from a phone on the same network. For an address that survives reboots, reserve the board's IP in the router's DHCP settings.

Station mode has no access control: anyone on that network can open the page and move the servo (see [Servo control over `/ws`](#servo-control-over-ws)). If the network can't be joined within 20 seconds, the board falls back to the demo access point above and says so on the monitor.

`wifi_secrets.h` can also change the access point's name or password (`WIFI_AP_SSID`, `WIFI_AP_PASSWORD`, 8 to 63 characters).

If the phone can't see or join the network, or keeps dropping it, the board's antenna may be too weak, which is common on small C3 SuperMini boards. Keep the phone within a few metres of the board and away from the battery pack and its leads.

## Servo control over `/ws`

The `app` env opens a WebSocket at `ws://<board address>/ws`. The contract is in [docs/PLAN.md](../docs/PLAN.md). Contract v2 (#20): each text frame is a JSON object with `pan` and/or `tilt`, each an integer from 0 to 180, such as `{"pan":120}`, `{"tilt":45}` or `{"pan":90,"tilt":60}`. The v1 frame `{"angle":90}` still works and means `{"pan":90}`, as long as it isn't combined with `pan` or `tilt`.

- At boot both servos go to 90° (the midpoint of each calibrated range, 1500 µs with the placeholders). Pan (GPIO 10) maps 0–180 onto `SERVO_PAN_MIN_US`–`SERVO_PAN_MAX_US` and tilt (GPIO 3) onto `SERVO_TILT_MIN_US`–`SERVO_TILT_MAX_US` in [`include/servo_config.h`](include/servo_config.h), and the 500–2400 µs guard still applies. `SERVO_PAN_INVERT` / `SERVO_TILT_INVERT` flip an axis that runs backwards after assembly.
- Rejected without moving either servo: anything that is not strict JSON (unquoted keys, single quotes, comments, trailing text), a non-object, no `pan`/`tilt`/`angle`, `angle` combined with `pan` or `tilt`, any axis value that is a non-integer (`"90"`, `90.5`, `true`, `null`) or outside 0–180, frames over 128 bytes, and binary or fragmented frames. One bad axis rejects the whole frame. Each rejection prints a line on the serial monitor, such as `[ws] client 1: rejected (out_of_range), servos not moved`.
- No authentication, by design for this demo. In the default AP mode only devices that know the Wi-Fi password can reach `/ws`. In station mode, **anyone on that network can move the servos**, so only use station mode on a network you trust.
- The firmware sends no reply frames. When commands arrive faster than the loop runs (a dragged slider), only the latest is applied.
- Parsing is covered by host tests in `test/test_axis_command` (v2) and `test/test_angle_command` (v1).

Quick check without the page, from a laptop on the board's network (needs `websocat`):

```sh
echo '{"pan":0,"tilt":180}' | websocat -n1 ws://192.168.4.1/ws   # pan to min, tilt to max
echo '{"angle":90}'          | websocat -n1 ws://192.168.4.1/ws   # v1 frame: pan to center
echo '{"pan":90,"tilt":200}' | websocat -n1 ws://192.168.4.1/ws   # no movement; monitor shows out_of_range
```

Until the calibrated limits from [hardware/bench-notes.md](../hardware/bench-notes.md) are copied into `servo_config.h`, 0 and 180 map to the 1000–2000 µs placeholders on both servos.
