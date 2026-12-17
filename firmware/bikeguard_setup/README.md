# BikeGuard QR setup

## Prepare each board once

1. Keep the GuardWheel wiring. GPS TX goes to GPIO16 and RX to 17 at 9600 baud. MPU6050 SDA/SCL use 21/22. Vibration uses 27, button 32 to ground, LED 26 and buzzer driver 4.
2. Extract the repository. In Arduino IDE install esp32 by Espressif Systems 2.0.17, ArduinoJson 7.3.2, TinyGPSPlus, Adafruit MPU6050, Adafruit Unified Sensor and Adafruit BusIO. Select ESP32 Dev Module and the USB port.
3. Open bikeguard_setup.ino with both headers in its folder. Upload once. This sketch targets https://bikeguard-e4v5.onrender.com and generates a unique identity in flash. No secrets.h is needed. This creates a new bicycle record. Keep the old record for history.
4. Close Serial Monitor. In desktop Chrome or Edge sign in with the Render owner key at [Settings](https://bikeguard-e4v5.onrender.com/app/settings). Open Factory setup, click Read USB tracker, choose the serial port and print the pairing card. Keep it private. Anyone holding an unused card can claim the bike.
5. If USB access fails, use Serial Monitor at 115200 baud with Newline, send LABEL during setup and paste the BG2: line into the manual factory form. The setup network closes after 15 minutes. Restart an unconfigured board to retry.

## Rider setup

1. Power the tracker. On your phone with internet, scan the first QR with the phone camera or [Add device](https://bikeguard-e4v5.onrender.com/pair). Check which account is signed in before claiming. Create a rider username and password or sign in, then name the bike. Save your credentials securely. There is no automated password recovery.
2. Scan the Wi-Fi QR and stay connected to BikeGuard even if the phone warns of no internet. Open http://192.168.4.1 if needed. Enter the exact name and password of an internet-connected 2.4 GHz Wi-Fi network. For travel, try a separate mobile hotspot.
3. Reconnect your phone to the internet. Check the dashboard for a recent report. Take the GPS outside with a clear sky and allow several minutes for a fix. Location updates require internet access on the bike.
4. To change Wi-Fi, hold the tracker button for six seconds while powering on. Repeat step 2. This preserves ownership.

## Trial limits

The claim QR works once. Deleting a bicycle does not release its code. Ownership transfer requires factory intervention and a new identity. Erasing flash destroys the identity. The prototype does not encrypt NVS. Protect physical access and keep cards, credentials and serial output private. Render free services can sleep and the trial database expires after 30 days. Back up before expiry.
