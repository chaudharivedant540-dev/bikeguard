
/*
  GUARDWHEEL - ESP32 BICYCLE ANTI-THEFT SYSTEM
  Board: ESP32 Dev Module

  Components:
  - MPU6050 accelerometer/gyroscope
  - NEO-6M GPS
  - SW-420 vibration sensor
  - Push button
  - LED
  - 5V buzzer using transistor/MOSFET driver

  Required libraries:
  Adafruit MPU6050
  Adafruit Unified Sensor
  TinyGPSPlus
  ArduinoJson v7

  BikeGuard adapter for the original GuardWheel wiring.
  Fill in secrets.h locally. Do not commit your credentials.
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <TinyGPS++.h>
#include <ArduinoJson.h>
#include <time.h>

// ========== CONFIGURATION ==========

#include "secrets.h"
#include "roots.h"
const char* API_URL = "https://bikeguard-e4v5.onrender.com/api/public/device/sync";
const char* FIRMWARE_VERSION = "1.1.0";

// ========== GPIO PINS ==========

const int SDA_PIN = 21;
const int SCL_PIN = 22;

const int GPS_RX_PIN = 16;
const int GPS_TX_PIN = 17;

const int VIBRATION_PIN = 27;
const int BUTTON_PIN = 32;
const int LED_PIN = 26;
const int BUZZER_PIN = 4;

// Buzzer is driven through a transistor/MOSFET.
const int BUZZER_ON = HIGH;

// ========== TIMING / THRESHOLDS ==========

const unsigned long SYNC_INTERVAL = 5000;
const unsigned long WIFI_RETRY_INTERVAL = 10000;
const unsigned long BUTTON_DEBOUNCE = 45;
const unsigned long ALARM_DURATION = 10000;
const unsigned long EVENT_COOLDOWN = 5000;

// Non-blocking LED patterns
const unsigned long ARMED_LED_INTERVAL = 2000; // one slow flash every 2 seconds
const unsigned long ALARM_LED_INTERVAL = 150;  // rapid flash during alarm

const float MOTION_THRESHOLD_G = 0.45;

// ========== OBJECTS ==========

Adafruit_MPU6050 mpu;
TinyGPSPlus gps;
HardwareSerial GPSSerial(2);

// ========== STATE ==========

bool mpuAvailable = false;
bool armed = false;
bool alarmActive = false;
bool vibrationDetected = false;

unsigned long lastSync = 0;
bool syncSoon = true;
bool busy = false;
String payload;
struct Reply { bool ok; int status; char id[40]; char action[24]; };
QueueHandle_t replies;
unsigned long eventMillis[10];
uint32_t nextEvent = 0, firstEvent = 0, sentThrough = 0;
unsigned long lastWiFiAttempt = 0;
unsigned long alarmStarted = 0;
unsigned long lastEvent = 0;
unsigned long buttonChanged = 0;
unsigned long lastLedToggle = 0;
bool ledState = false;

int lastButtonReading = HIGH;
int stableButton = HIGH;

float ax = 0;
float ay = 0;
float az = 0;

float gx = 0;
float gy = 0;
float gz = 0;

// Small RAM queues for events and command acknowledgements.
String pendingEvents[10];
int pendingEventCount = 0;

String executedIds[10];
int executedCount = 0;

// ========== HELPERS ==========

String createEventId() {
  return String((uint32_t)ESP.getEfuseMac(), HEX)
         + "-" + String(millis(), HEX)
         + "-" + String(random(0x7fffffff), HEX);
}

String timestampUTC(time_t t = time(nullptr)) {
  struct tm utc;
  gmtime_r(&t, &utc);
  char buffer[25];
  strftime(buffer, sizeof(buffer), "%Y-%m-%dT%H:%M:%SZ", &utc);
  return String(buffer);
}

void setAlarm(bool on) {
  alarmActive = on;

  digitalWrite(
    BUZZER_PIN,
    on ? BUZZER_ON : !BUZZER_ON
  );

  if (on) {
    alarmStarted = millis();
  }

  // LED is controlled separately by updateStatusLED().
  // This keeps LED status patterns independent of the buzzer.
}

void updateStatusLED() {
  const unsigned long now = millis();

  // Disarmed: LED stays off.
  if (!armed) {
    ledState = false;
    digitalWrite(LED_PIN, LOW);
    return;
  }

  // Alarm: fast blink. Armed without alarm: short slow status flash.
  const unsigned long interval = alarmActive
    ? ALARM_LED_INTERVAL
    : ARMED_LED_INTERVAL;

  if (now - lastLedToggle >= interval) {
    lastLedToggle = now;
    ledState = !ledState;
    digitalWrite(LED_PIN, ledState ? HIGH : LOW);
  }
}

// ========== EVENT MANAGEMENT ==========

void addEvent(
  const char* type,
  const String& description
) {
  if (pendingEventCount >= 10) {
    for (int i = 1; i < pendingEventCount; i++) {
      pendingEvents[i - 1] = pendingEvents[i];
      eventMillis[i - 1] = eventMillis[i];
    }

    pendingEventCount--;
    ++firstEvent;
  }

  JsonDocument eventDoc;

  eventDoc["client_event_id"] = createEventId();
  eventDoc["event_type"] = type;
  if (time(nullptr) > 1700000000) eventDoc["recorded_at"] = timestampUTC();
  eventDoc["description"] = description;

  if (gps.location.isValid() &&
      gps.location.age() < 5000) {
    eventDoc["latitude"] = gps.location.lat();
    eventDoc["longitude"] = gps.location.lng();
  }

  String serialized;

  serializeJson(eventDoc, serialized);

  eventMillis[pendingEventCount] = millis();
  pendingEvents[pendingEventCount++] = serialized;
  ++nextEvent;
  syncSoon = true;
}

// ========== DASHBOARD COMMANDS ==========

bool alreadyExecuted(const String& id) {
  for (int i = 0; i < executedCount; i++) {
    if (executedIds[i] == id) {
      return true;
    }
  }

  return false;
}

void rememberExecuted(const String& id) {
  if (!id.length() || alreadyExecuted(id)) {
    return;
  }

  if (executedCount >= 10) {
    for (int i = 1; i < executedCount; i++) {
      executedIds[i - 1] = executedIds[i];
    }

    executedCount--;
  }

  executedIds[executedCount++] = id;
}

void executeCommand(String id, String action) {
  action.trim();
  action.toUpperCase();

  if (!id.length() || alreadyExecuted(id)) {
    return;
  }

  if (action == "ARM") {
    armed = true;
    setAlarm(false);

    Serial.println("Dashboard command: ARM");
  }
  else if (action == "DISARM") {
    armed = false;
    setAlarm(false);

    Serial.println("Dashboard command: DISARM");
  }
  else if (action == "LOCATE_NOW" || action == "PING") {
    Serial.println("Dashboard command: " + action);
  }
  else {
    Serial.println("Unknown dashboard command: " + action);
    return;
  }

  rememberExecuted(id);
  syncSoon = true;
}

// Only this worker touches the HTTPS client. Keep the alarm, button and GPS
// responsive even when Render is waking up. The payload is immutable in flight.
void postSnapshot(void*) {
  Reply result = {};
  {
    WiFiClientSecure client;
    client.setCACert(ROOTS);
    HTTPClient http;
    http.setTimeout(60000);
    if (http.begin(client, API_URL)) {
      http.addHeader("Content-Type", "application/json");
      http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
      result.status = http.POST((uint8_t*)payload.c_str(), payload.length());
      if (result.status == 200) {
        JsonDocument response;
        if (!deserializeJson(response, http.getString()) && response["ok"] == true) {
          result.ok = true;
          strlcpy(result.id, response["command"]["id"] | "", sizeof(result.id));
          strlcpy(result.action, response["command"]["type"] | "", sizeof(result.action));
        }
      }
      http.end();
    }
  }
  xQueueSend(replies, &result, portMAX_DELAY);
  vTaskDelete(nullptr);
}

void finishSync() {
  Reply reply;
  if (!busy || !xQueueReceive(replies, &reply, 0)) return;
  busy = false;
  Serial.printf("Dashboard HTTP status: %d\n", reply.status);
  if (!reply.ok) {
    if (reply.status == 401) Serial.println("Check hardware ID and BikeGuard device token.");
    else if (reply.status <= 0) Serial.println("Check Internet, server availability and TLS certificates.");
    else Serial.println("Sync not confirmed. Events retained.");
    return;
  }
  // Discard only acknowledged events. The queue may have wrapped during POST.
  while (pendingEventCount && firstEvent < sentThrough) {
    for (int i=1; i<pendingEventCount; ++i) {
      pendingEvents[i-1] = pendingEvents[i];
      eventMillis[i-1] = eventMillis[i];
    }
    --pendingEventCount;
    ++firstEvent;
  }
  executedCount = 0;
  if (reply.id[0]) executeCommand(reply.id, reply.action);
}

// ========== WIFI ==========

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  if (millis() - lastWiFiAttempt <
      WIFI_RETRY_INTERVAL) {
    return;
  }

  lastWiFiAttempt = millis();

  Serial.println("Connecting to Wi-Fi...");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

// ========== SENSOR READING ==========

void readSensors() {
  // Read all available GPS serial characters.
  while (GPSSerial.available()) {
    gps.encode(GPSSerial.read());
  }

  vibrationDetected =
    digitalRead(VIBRATION_PIN) == HIGH;

  bool motion = vibrationDetected;

  if (mpuAvailable) {
    sensors_event_t acceleration;
    sensors_event_t gyro;
    sensors_event_t temperature;

    mpu.getEvent(
      &acceleration,
      &gyro,
      &temperature
    );

    // Convert m/s^2 to G.
    ax = acceleration.acceleration.x / 9.80665;
    ay = acceleration.acceleration.y / 9.80665;
    az = acceleration.acceleration.z / 9.80665;

    // Convert radians/second to degrees/second.
    gx = gyro.gyro.x * 57.2957795;
    gy = gyro.gyro.y * 57.2957795;
    gz = gyro.gyro.z * 57.2957795;

    float magnitude = sqrt(
      ax * ax + ay * ay + az * az
    );

    if (fabs(magnitude - 1.0) >
        MOTION_THRESHOLD_G) {
      motion = true;
    }
  }

  if (armed &&
      motion &&
      millis() - lastEvent > EVENT_COOLDOWN) {

    if (vibrationDetected) {
      addEvent(
        "MOTION_DETECTED",
        "SW-420 vibration detected"
      );
    }
    else {
      addEvent(
        "MOTION_DETECTED",
        "MPU6050 acceleration change detected"
      );
    }

    setAlarm(true);
    lastEvent = millis();

    Serial.println("Motion detected! Alarm activated.");
  }
}

// ========== LOCAL BUTTON ==========

void handleButton() {
  int reading = digitalRead(BUTTON_PIN);

  if (reading != lastButtonReading) {
    buttonChanged = millis();
    lastButtonReading = reading;
  }

  if (millis() - buttonChanged > BUTTON_DEBOUNCE &&
      reading != stableButton) {

    stableButton = reading;

    if (stableButton == LOW) {
      armed = !armed;
      syncSoon = true;

      setAlarm(false);

      Serial.print("System is now ");
      Serial.println(armed ? "ARMED" : "DISARMED");
    }
  }
}

// ========== DASHBOARD SYNC ==========

void syncDashboard() {
  if (!strlen(DEVICE_TOKEN) || !strncmp(DEVICE_TOKEN, "bgd_REPLACE", 11)) {
    Serial.println("Set your BikeGuard device token in secrets.h.");
    return;
  }
  if (time(nullptr) < 1700000000) {
    Serial.println("Waiting for network time before HTTPS");
    return;
  }
  JsonDocument doc;

  doc["device_id"] = DEVICE_ID;
  doc["armed"] = armed;
  doc["firmware_version"] = FIRMWARE_VERSION;

  // GPS data.
  JsonArray gpsArray = doc["gps"].to<JsonArray>();
  JsonObject gpsItem = gpsArray.add<JsonObject>();

  bool gpsValid =
    gps.location.isValid() &&
    gps.location.age() < 5000;

  gpsItem["is_valid"] = gpsValid;
  Serial.printf("GPS: %s, satellites: %lu, serial characters: %lu\n",
     gpsValid ? "fix" : "no fix", (unsigned long)gps.satellites.value(),
     (unsigned long)gps.charsProcessed());

  if (gpsValid) {
    gpsItem["latitude"] = gps.location.lat();
    gpsItem["longitude"] = gps.location.lng();
  }

  if (gpsValid && gps.speed.isValid() && gps.speed.age() < 5000) {
    gpsItem["speed_kmh"] = gps.speed.kmph();
  }

  if (gpsValid && gps.satellites.isValid() && gps.satellites.age() < 5000 && gps.satellites.value() <= 99) {
    gpsItem["satellites"] = gps.satellites.value();
  }

  if (gpsValid && gps.altitude.isValid() && gps.altitude.age() < 5000) {
    gpsItem["altitude"] = gps.altitude.meters();
  }

  if (gpsValid && gps.hdop.isValid() && gps.hdop.age() < 5000) {
    gpsItem["hdop"] = gps.hdop.hdop();
  }

  gpsItem["recorded_at"] = timestampUTC(time(nullptr) - (gpsValid ? gps.location.age()/1000 : 0));

  // Sensor readings.
  JsonArray readings =
    doc["readings"].to<JsonArray>();

  JsonObject reading = readings.add<JsonObject>();

  // Keep the local motion threshold in g and publish SI units to BikeGuard.
  if (mpuAvailable) {
    reading["accel_x"] = ax * 9.80665f;
    reading["accel_y"] = ay * 9.80665f;
    reading["accel_z"] = az * 9.80665f;
    reading["gyro_x"] = gx / 57.2957795f;
    reading["gyro_y"] = gy / 57.2957795f;
    reading["gyro_z"] = gz / 57.2957795f;
  }
  reading["recorded_at"] = timestampUTC();
  reading["vibration_detected"] =
    vibrationDetected;

  // Pending events.
  JsonArray events =
    doc["events"].to<JsonArray>();

  for (int i = 0; i < pendingEventCount; i++) {
    JsonDocument eventDoc;

    if (deserializeJson(
          eventDoc,
          pendingEvents[i]
        ) == DeserializationError::Ok) {

      if (eventDoc["recorded_at"].isNull())
        eventDoc["recorded_at"] = timestampUTC(time(nullptr) - (millis()-eventMillis[i])/1000);
      events.add(eventDoc.as<JsonObject>());
    }
  }

  // Command acknowledgements.
  JsonArray acknowledgements =
    doc["executed_command_ids"].to<JsonArray>();

  for (int i = 0; i < executedCount; i++) {
    acknowledgements.add(executedIds[i]);
  }

  if (doc.overflowed()) return;
  payload = "";
  if (serializeJson(doc, payload) != measureJson(doc)) return;
  sentThrough = nextEvent;
  busy = xTaskCreate(postSnapshot,"bike-https",12288,nullptr,1,nullptr) == pdPASS;
  if (!busy) Serial.println("Unable to allocate HTTPS task");
}

// ========== SETUP ==========

void setup() {
  Serial.begin(115200);
  replies = xQueueCreate(1, sizeof(Reply));
  delay(300);

  pinMode(VIBRATION_PIN, INPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);

  setAlarm(false);

  randomSeed(
    (uint32_t)ESP.getEfuseMac() ^ micros()
  );

  // MPU6050 I2C.
  Wire.begin(SDA_PIN, SCL_PIN);

  if (mpu.begin()) {
    mpuAvailable = true;

    mpu.setAccelerometerRange(
      MPU6050_RANGE_8_G
    );

    mpu.setGyroRange(
      MPU6050_RANGE_500_DEG
    );

    mpu.setFilterBandwidth(
      MPU6050_BAND_21_HZ
    );

    Serial.println("MPU6050 initialized.");
  }
  else {
    Serial.println(
      "WARNING: MPU6050 not detected."
    );
  }

  // GPS UART.
  GPSSerial.begin(
    9600,
    SERIAL_8N1,
    GPS_RX_PIN,
    GPS_TX_PIN
  );

  // Wi-Fi and network time.
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  lastWiFiAttempt = millis();

  configTime(
    0,
    0,
    "pool.ntp.org",
    "time.nist.gov"
  );

  Serial.println("GuardWheel started.");
  Serial.println(
    "Press the button to toggle ARM/DISARM."
  );
  Serial.println("LED: off=disarmed, slow flash=armed, fast flash=alarm.");
}

// ========== MAIN LOOP ==========

void loop() {
  readSensors();
  handleButton();

  if (alarmActive &&
      millis() - alarmStarted >= ALARM_DURATION) {
    setAlarm(false);
  }

  updateStatusLED();
  connectWiFi();

  finishSync();
  if (replies && !busy && WiFi.status() == WL_CONNECTED &&
      (syncSoon || millis() - lastSync >= SYNC_INTERVAL)) {
    lastSync = millis();
    syncSoon = false;
    syncDashboard();
  }
  delay(10);
}
