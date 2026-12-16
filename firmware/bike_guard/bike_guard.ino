#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <time.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <TinyGPS++.h>
#include <ArduinoJson.h>
#include "secrets.h"

constexpr int VIB=27, BUTTON=14, TAMPER=26, LED=2, ADC_PIN=34;
Adafruit_MPU6050 imu;
TinyGPSPlus gps;
bool hasIMU=false, armed=false, urgent=true, busy=false;
float baseline=9.81f, voltage=0;
uint32_t lastSample=0,lastFix=0,lastSync=0,lastButton=0,lastAlert[3]={};
uint32_t bootID, eventSeq=0;
String executed;
bool buttonDown=false;
struct Point { double lat,lng; bool valid; };
struct SyncResult { bool ok; char id[40]; char type[16]; };
QueueHandle_t replies;
String outgoing;
template<size_t N> struct Ring {
  JsonDocument slots[N];
  uint32_t first=0, end=0, sent=0;
  JsonDocument& next() {
    if(end-first>=N) ++first;
    JsonDocument &s=slots[end++%N];
    s.clear();
    return s;
  }
  void snapshot(JsonArray arr){
    sent=end;
    for(uint32_t i=first;i<end;i++) arr.add(slots[i%N].template as<JsonObjectConst>());
  }
  void confirm(){if(first<sent)first=sent;}
};
Ring<30> readings, fixes;
Ring<32> events;

String timestamp(){
  time_t now=time(nullptr);
  struct tm utc;
  gmtime_r(&now,&utc);
  char buf[25];
  strftime(buf,sizeof(buf),"%Y-%m-%dT%H:%M:%SZ",&utc);
  return String(buf);
}
Point currentPoint(){
  bool fresh=gps.location.isValid() && gps.location.age()<3000;
  return {gps.location.lat(),gps.location.lng(),fresh};
}
float magnitude(const sensors_event_t& a){
  auto v=a.acceleration;
  return sqrtf(v.x*v.x+v.y*v.y+v.z*v.z);
}
void arm(bool on){
  if(armed==on)return;
  armed=on;
  urgent=true;
  if(armed && hasIMU){
    sensors_event_t a,g,t;
    imu.getEvent(&a,&g,&t);
    baseline=magnitude(a);
  }
}
void capture(){
  auto &f=fixes.next();
  Point p=currentPoint();
  f["recorded_at"]=timestamp();
  f["is_valid"]=p.valid;
  if(p.valid){
    f["latitude"]=p.lat; f["longitude"]=p.lng;
    if(gps.speed.isValid()&&gps.speed.age()<3000) f["speed_kmh"]=gps.speed.kmph();
    if(gps.altitude.isValid()&&gps.altitude.age()<3000) f["altitude"]=gps.altitude.meters();
    if(gps.hdop.isValid()&&gps.hdop.age()<3000) f["hdop"]=gps.hdop.hdop();
    if(gps.satellites.isValid()&&gps.satellites.age()<3000&&gps.satellites.value()<=99) f["satellites"]=gps.satellites.value();
  }
}
void alert(int index,const char *type,const char *reason){
  if(!armed || (lastAlert[index] && millis()-lastAlert[index]<5000))return;
  lastAlert[index]=millis();
  auto &e=events.next();
  e["client_event_id"]=String(bootID,HEX)+"-"+String(++eventSeq);
  e["event_type"]=type; e["recorded_at"]=timestamp(); e["description"]=reason;
  Point p=currentPoint();
  if(p.valid){e["latitude"]=p.lat;e["longitude"]=p.lng;}
  urgent=true;
}
void sample(){
  voltage=analogReadMilliVolts(ADC_PIN)*0.002f;
  bool vibration=digitalRead(VIB)==HIGH, motion=vibration;
  auto &r=readings.next();
  r["recorded_at"]=timestamp(); r["battery_voltage"]=voltage;
  r["vibration_detected"]=vibration;
  if(hasIMU){
    sensors_event_t a,g,t;
    imu.getEvent(&a,&g,&t);
    r["accel_x"]=a.acceleration.x;r["accel_y"]=a.acceleration.y;r["accel_z"]=a.acceleration.z;
    r["gyro_x"]=g.gyro.x;r["gyro_y"]=g.gyro.y;r["gyro_z"]=g.gyro.z;
    motion|=fabsf(magnitude(a)-baseline)>2.5f;
    if(fabsf(a.acceleration.z)/9.81f<0.5f)alert(1,"FALL_DETECTED","Bike tilted or fallen");
  }
  if(motion)alert(0,"MOTION_DETECTED","Motion or vibration detected");
  if(digitalRead(TAMPER)==HIGH)alert(2,"TAMPER_TRIGGERED","Tamper switch open");
}
// HTTPS runs separately so sampling, serial GPS and local controls keep working.
void transmit(void*){
  SyncResult result={};
  {
    WiFiClientSecure client;
#ifdef ROOT_CA
    client.setCACert(ROOT_CA);
#else
    // Prototype only. Pin the server's root CA in secrets.h for production.
    client.setInsecure();
#endif
    HTTPClient http;
    http.setTimeout(8000);
    if(http.begin(client,SYNC_URL)){
      http.addHeader("Authorization",String("Bearer ")+DEVICE_TOKEN);
      http.addHeader("Content-Type","application/json");
      int status=http.POST((uint8_t*)outgoing.c_str(),outgoing.length());
      Serial.printf("Sync status %d\n",status);
      if(status==200){
        JsonDocument reply;
        if(!deserializeJson(reply,http.getString()) && reply["ok"]==true){
          result.ok=true;
          strlcpy(result.id,reply["command"]["id"]|"",sizeof(result.id));
          strlcpy(result.type,reply["command"]["type"]|"",sizeof(result.type));
        }
      }
      http.end();
    }
  }
  xQueueSend(replies,&result,portMAX_DELAY);
  vTaskDelete(nullptr);
}
void startSync(){
  lastSync=millis(); urgent=false;
  {
    JsonDocument body;
    body["device_id"]=DEVICE_ID;body["firmware_version"]="1.0.0";
    body["armed"]=armed;body["battery_voltage"]=voltage;
    if(executed.length())body["executed_command_ids"].to<JsonArray>().add(executed);
    readings.snapshot(body["readings"].to<JsonArray>());
    fixes.snapshot(body["gps"].to<JsonArray>());
    events.snapshot(body["events"].to<JsonArray>());
    if(body.overflowed())return;
    outgoing="";
    if(serializeJson(body,outgoing)!=measureJson(body))return;
  }
  busy=xTaskCreate(transmit,"https",12288,nullptr,1,nullptr)==pdPASS;
}
void setup(){
  Serial.begin(115200);
  pinMode(BUTTON,INPUT_PULLUP);pinMode(TAMPER,INPUT_PULLUP);
  pinMode(VIB,INPUT);pinMode(LED,OUTPUT);
  Wire.begin(21,22);hasIMU=imu.begin();
  if(!hasIMU)Serial.println("MPU6050 unavailable");
  Serial2.begin(9600,SERIAL_8N1,16,17);
  replies=xQueueCreate(1,sizeof(SyncResult));
  WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID,WIFI_PASSWORD);
  bootID=esp_random();
  configTime(0,0,"pool.ntp.org","time.google.com");
}
void loop(){
  while(Serial2.available())gps.encode(Serial2.read());
  uint32_t now=millis();
  bool pressed=digitalRead(BUTTON)==LOW;
  if(pressed&&!buttonDown&&now-lastButton>=600){arm(!armed);lastButton=now;}
  buttonDown=pressed;
  bool connected=WiFi.status()==WL_CONNECTED;
  digitalWrite(LED,connected?armed:(now/250)%2);
  if(time(nullptr)<1700000000){delay(5);return;}
  if(!lastSample||now-lastSample>=1000){lastSample=now;sample();}
  if(!lastFix||now-lastFix>=5000){lastFix=now;capture();}
  SyncResult result;
  if(busy&&xQueueReceive(replies,&result,0)){
    busy=false;
    if(result.ok){
      readings.confirm();fixes.confirm();events.confirm();
      executed=result.id;
      if(!strcmp(result.type,"ARM"))arm(true);
      if(!strcmp(result.type,"DISARM"))arm(false);
      if(!strcmp(result.type,"LOCATE_NOW")){capture();urgent=true;}
    }
  }
  if(!busy&&connected&&(urgent||now-lastSync>=(armed?10000UL:30000UL)))startSync();
  delay(5);
}
