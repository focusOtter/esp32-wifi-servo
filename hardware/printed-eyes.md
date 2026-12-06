# Printable servo-eye candidates

Shortlist for Michael's SG92R servo project. The [SG92R](https://towerpro.com.tw/product/sg92r-7/) is TowerPro's SG90 successor in the same nominal 9 g micro-servo envelope and uses the standard JR/Futaba-style connector and horns, so designs made for SG90s or generic 9 g servos are the right fit class. Because clone dimensions vary slightly, print the servo-mount part first and test-fit the SG92R before printing a full multi-plate mechanism.

## Recommendation

Start with **Eye robot mechanism** for the first phone-controlled build: it is small, quick to print, uses common 9 g servo hardware, and needs only two servos. One SG92R can drive one axis while a second matching 9 g servo drives the other. There is no compelling one-servo eye mechanism in this search: one servo can only move one axis or one eyelid, while believable eye motion needs at least pan and tilt.

| Candidate | Source | Servos / motion | Print and assembly | Why choose it |
| --- | --- | --- | --- | --- |
| [Eye robot mechanism](https://makerworld.com/en/models/1777078-eye-robot-mechanism) | MakerWorld | 2 × 9 g servos | About 2.4 h, 2 plates; uses the screws included with the servos; assembly video linked | Best first build: simple, documented, low material use. |
| [2-axis mechanical eye](https://makerworld.com/en/models/1851927-2-axis-mechanical-eye) | MakerWorld | 2 × SG90 servos; yaw and pitch | STLs are in the linked [servo-eye repository](https://github.com/positron48/servo-eye); assembly is less documented than the other options | Closest software match: its firmware already serves a phone-friendly web UI for yaw/pitch, though it targets ESP8266 rather than ESP32-C3. |
| [Animatronic Eyes, Compact, With Arduino](https://makerworld.com/en/models/1217039-animatronic-eyes-compact-with-arduino) | MakerWorld | 3 × MG90s or SG90-class servos; eye motion plus eyelid linkage | About 3.7 h; mostly snap-together, no supports except a brim on the eyeball; calibration and motion code linked | Best polished compact mechanism when eyelids matter; author says any Arduino/ESP32 can control it. |
| [Fully Printed Animatronic Eyes](https://cults3d.com/en/3d-model/gadget/fully-printed-animatronic-eyes) | Cults3D | 2 × common 9 g micro servos; horizontal/vertical movement | Printed joints reduce hardware, but the model calls for supports and careful tolerance cleanup | Best Cults3D option when minimizing screws and specialty hardware. |
| [Dasaki Compact Animatronic Eyes](https://cults3d.com/en/3d-model/gadget/dasaki-compact-animatronic-eyes) | Cults3D | Micro hobby servos; pan/tilt, about ±45° each axis | 0.15 mm layers, solid infill, M3 screws/washers; assembly PDF included | Compact robot-head option with a cavity for an LED PCB. |
| [Animatronic Eye Mechanism ε3.2](https://makerworld.com/en/models/1184807-animatronic-eye-mechanism-e3-2) | MakerWorld | 6 × SG90/MG90s-class servos; two-eye motion and eyelids | About 19.4 h, 5 plates; many small parts and support removal; detailed assembly guide | Best realism, but too large a jump for the first one-servo project. |

## Practical notes

- The planned firmware currently drives one servo. For a two-axis eye, add a second PWM output and extend the WebSocket contract from one `angle` to separate pan/tilt targets.
- Use Michael's SG92R for the first axis and buy or salvage a second SG90/SG92R-class servo rather than mixing a much larger servo into these mounts.
- Do not power multiple servos from the ESP32. Keep them on the separate 5 V pack with common ground; two or more moving servos make the pack's current rating and auto-shutoff behavior more important.
- If eyelids are optional, skip them initially: eyelid mechanisms are the main reason the compact animatronic designs jump from two to three or more servos.
