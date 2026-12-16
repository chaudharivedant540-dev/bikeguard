# ESP32 setup

1. Install ESP32 board support, Adafruit MPU6050, Adafruit Unified Sensor, Adafruit BusIO, TinyGPSPlus and ArduinoJson 7 in Arduino IDE. Tested for compilation with ESP32 core 2.0.17 and ArduinoJson 7.3.2.
2. Copy secrets.h.example to secrets.h. Fill in Wi-Fi credentials, the registered hardware ID, one-time token and reachable HTTPS sync URL from Settings. Define ROOT_CA with the endpoint's root CA PEM before using real data. Without it the prototype skips server verification, which exposes the token to interception.
3. Select ESP32 Dev Module. Connect MPU6050 SDA/SCL to GPIO 21/22, SW-420 DO to 27, NEO-M8N TX/RX to 16/17 at 9600 baud, arm button and normally closed tamper switch to ground on 14 and 26 respectively, LED to 2, and midpoint of two 100 kΩ battery divider resistors to ADC 34. Use 3.3 V logic, common ground and a regulated board supply. Mount Z vertically and calibrate the divider against a meter.
4. Flash and open Serial Monitor at 115200 baud. The tracker starts disarmed and waits for network time before recording. Confirm GPS outdoors and check device-reported arming after sync.
5. Never commit secrets.h. Rotate the token if exposed.

The 30-reading, 30-fix and 32-event buffers are RAM-only. Power loss clears them and a full buffer overwrites its oldest record. Sampling continues during HTTPS requests. GPS positions older than three seconds are marked invalid. A 1 Hz sample can miss brief vibration pulses. Verify your SW-420 output polarity.
