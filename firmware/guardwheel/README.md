# GuardWheel for the BikeGuard dashboard

Use this sketch for the NEO-6M, LED on GPIO 26, button on GPIO 32 and buzzer driver on GPIO 4. Keep a local backup of your previous sketch. The separate bike_guard sketch uses different wiring.

1. In https://bikeguard-e4v5.onrender.com/app/settings add or select the bicycle. Register hardware ID `esp32-new`, or rotate the token if it is already registered. If you already have a different hardware ID on that bicycle, use that exact ID in secrets.h. Rotating stops old firmware using the previous token. Revoke any exposed token at the service that issued it.
2. Copy secrets.h.example to secrets.h in the same folder as guardwheel.ino and roots.h. Enter 2.4 GHz Wi-Fi details, the hardware ID and a new device token starting with bgd_. Never enter the website owner key in the firmware. Never commit secrets.h.
3. In Arduino IDE install esp32 by Espressif Systems (tested build target 2.0.17), Adafruit MPU6050, Adafruit Unified Sensor, Adafruit BusIO, TinyGPSPlus and ArduinoJson 7. Select ESP32 Dev Module and your USB port. Open guardwheel.ino, upload and monitor at 115200 baud.
4. The board starts disarmed. It waits for Wi-Fi and network time before sending HTTPS data. Expect Dashboard HTTP status: 200. If the free service is asleep, open the dashboard and wait for the next attempt. A 401 means the ID and device token pair was rejected. Negative status means a connection, timeout or certificate issue. Use a working network with NTP and current public roots. Do not disable certificate checks.
5. Test outdoors with the GPS antenna facing the sky. Increasing serial character counts with no fix indicate incoming serial data but no fresh position. For zero characters check GPS power, common ground, TX to GPIO 16 and 9600 baud. Try Request fix from Live Map. A sync does not create a satellite lock. Allow time for the first fix.
6. In a controlled setting, test Arm and Disarm and confirm the reported state in Device Status. Keep clear of the buzzer. The button works locally even during a network request.

## Existing connections

| Component | ESP32 GPIO |
| --- | --- |
| MPU6050 SDA / SCL | 21 / 22 |
| NEO-6M TX / RX | 16 / 17 |
| SW-420 digital output | 27 |
| Push button to ground with input pull-up | 32 |
| LED with series resistor | 26 |
| Active-high buzzer transistor or MOSFET control | 4 |

Use 3.3 V compatible signals and common ground. Never connect a 5 V buzzer directly to a GPIO.

This version preserves the previous 0.45 g motion threshold, local LED and ten-second buzzer logic. It reports acceleration in m/s². It does not assume a battery divider, tamper switch or fall detector. The ten most recent unsent motion events are held in RAM. Power loss clears the queue. GPS and motion readings are sent as current snapshots every five seconds while connected. A hotspot or other Wi-Fi internet connection must travel with the bike for live tracking.
