#pragma once
#include <Preferences.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <mbedtls/sha256.h>

// Device identities and saved networks are separate. Wi-Fi reset never releases ownership.
Preferences prefs;
WebServer portal(80);
DNSServer dns;
String deviceId, deviceToken, pairingCode, setupPassword, setupSSID;
String savedSSID, savedPassword, candidateSSID, candidatePassword;
bool portalOpen=false, testing=false, joined=false, failed=false;
uint32_t openedAt=0, attemptAt=0, joinedAt=0;
const IPAddress gateway(192,168,4,1);

String hexBytes(const uint8_t *data,size_t length){
  static const char alphabet[]="0123456789abcdef";
  String out; out.reserve(length*2);
  for(size_t i=0;i<length;i++){out+=alphabet[data[i]>>4];out+=alphabet[data[i]&15];}
  return out;
}
String digest(const String& input){
  uint8_t out[32];
  mbedtls_sha256_ret((const unsigned char*)input.c_str(),input.length(),out,0);
  return hexBytes(out,sizeof(out));
}
void printLabel(){
  // Read only over a physically connected serial port. Never output the sync credential.
  Serial.printf("BG2:%s:%s:%s:%s\n",deviceId.c_str(),pairingCode.c_str(),
    digest(deviceToken).c_str(),setupPassword.c_str());
}
const char SETUP_PAGE[] PROGMEM=R"html(<!doctype html>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BikeGuard Wi-Fi</title>
<style>
body{font:16px/1.5 system-ui;background:#091221;color:#eefaff;margin:8vh auto;max-width:410px;padding:20px}
b{font:700 15px monospace;letter-spacing:.18em;color:#55e6ec}
p{color:#acbfd2}input,button{box-sizing:border-box;width:100%;padding:14px;font:inherit;border-radius:10px;margin:6px 0 20px;border:1px solid #324056;background:#111f35;color:inherit}
button{background:#55e6ec;color:#071826;font-weight:700}button:disabled{opacity:.5}
</style>
<b>BIKEGUARD</b><h1>Connect your bike</h1>
<p>Use a 2.4 GHz network with internet access. Stay connected to this setup network until the LED flashes three times.</p>
<form id="wifi" method="post" action="/configure">
<label>Network name<input name="ssid" required maxlength="32" autocapitalize="none" spellcheck="false" autocomplete="off"></label>
<label>Wi-Fi password<input type="password" name="password" required minlength="8" maxlength="63" autocomplete="off"></label>
<button>Connect device</button></form><p role="status" id="msg"></p>
<script>
const f=document.querySelector('form'),m=document.querySelector('#msg'),b=f.querySelector('button');
f.onsubmit=async e=>{
 e.preventDefault();b.disabled=true;
 try {
 const r=await fetch('/configure',{method:'POST',headers:{'X-BikeGuard':'setup'},body:new URLSearchParams(new FormData(f))});
 if(!r.ok){m.textContent='Check the network name and password lengths and try again.';b.disabled=false;return}
 m.textContent='Connecting… Watch for three LED flashes.';
 f.reset();
 let ticks=0;
 const timer=setInterval(async()=>{
  if(++ticks>25){clearInterval(timer);m.textContent='If the LED flashed three times, return to BikeGuard. Otherwise reconnect to this setup network and retry.';b.disabled=false;return}
  try{
   const state=await (await fetch('/status',{cache:'no-store'})).text();
   if(state==='ok'||state==='failed'){
    clearInterval(timer);b.disabled=state==='ok';
    m.textContent=state==='ok'?'Wi-Fi connected. Switch back to the internet and open BikeGuard.':'Connection failed. Check the password and use 2.4 GHz. Try again.';
   }
  }catch{}
 },1200);
 }catch{b.disabled=false;m.textContent='Reconnect to the BikeGuard Wi-Fi network and retry.'}
};
</script>)html";

void closePortal(){
  dns.stop();portal.stop();WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA); portalOpen=false;
  candidatePassword="";candidateSSID="";
  if(!joined && savedSSID.length())WiFi.begin(savedSSID.c_str(),savedPassword.c_str());
}
void beginPortal(){
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAPConfig(gateway,gateway,IPAddress(255,255,255,0));
  if(!WiFi.softAP(setupSSID.c_str(),setupPassword.c_str(),1,0,1))return;
  dns.start(53,"*",gateway);
  const char *headers[]={"X-BikeGuard"};
  portal.collectHeaders(headers,1);
  portal.on("/",HTTP_GET,[]{
    portal.sendHeader("Cache-Control","no-store");
    portal.send_P(200,"text/html; charset=utf-8",SETUP_PAGE);
  });
  portal.on("/configure",HTTP_POST,[]{
    // Do not accept LAN requests, cross-site form posts, or requests on an arbitrary host.
    if(portal.client().localIP()!=gateway || portal.hostHeader()!="192.168.4.1" ||
       portal.header("X-BikeGuard")!="setup" || testing || joined){
      portal.send(403,"text/plain","Denied");return;
    }
    String ssid=portal.arg("ssid"),pw=portal.arg("password");
    if(!ssid.length()||ssid.length()>32||pw.length()<8||pw.length()>63){
      portal.send(400,"text/plain","Invalid input");return;
    }
    candidateSSID=ssid;candidatePassword=pw;
    portal.send(202,"text/plain","Connecting");
    WiFi.disconnect(false,false);
    WiFi.begin(candidateSSID.c_str(),candidatePassword.c_str());
    testing=true;failed=false;attemptAt=millis();
  });
  portal.on("/status",HTTP_GET,[]{
    portal.sendHeader("Cache-Control","no-store");
    portal.send(200,"text/plain",joined?"ok":failed?"failed":"waiting");
  });
  portal.onNotFound([]{
    portal.sendHeader("Location","http://192.168.4.1/");
    portal.send(302,"text/plain","");
  });
  portal.begin();portalOpen=true;openedAt=millis();
  Serial.println("Setup Wi-Fi: "+setupSSID+" at 192.168.4.1");
}
void initNetwork(){
  WiFi.persistent(false);WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(false);
  if(!prefs.begin("bgpair",false)){Serial.println("NVS error");return;}
  uint8_t seed[32];
  if(!prefs.isKey("seed")){
    esp_fill_random(seed,sizeof(seed)); // Radio enabled above for hardware entropy.
    if(prefs.putBytes("seed",seed,sizeof(seed))!=sizeof(seed)){Serial.println("NVS full");return;}
  }
  if(prefs.getBytes("seed",seed,sizeof(seed))!=sizeof(seed))return;
  String root=hexBytes(seed,sizeof(seed));
  deviceId="BG2-"+digest("id:"+root).substring(0,16);
  pairingCode=digest("claim:"+root).substring(0,32);
  setupPassword=digest("ap:"+root).substring(0,16);
  setupSSID="BikeGuard-"+deviceId.substring(deviceId.length()-6);
  deviceToken="bgd_"+digest("sync:"+root);
  Serial.println("Device: "+deviceId);
  JsonDocument network;
  if(!deserializeJson(network,prefs.getString("wifi","{}"))){
    savedSSID=network["ssid"]|"";savedPassword=network["pw"]|"";
  }
  bool setupRequested=false;
  uint32_t start=millis();
  while(digitalRead(BUTTON_PIN)==LOW && millis()-start<6000){
    digitalWrite(LED_PIN,(millis()/250)%2);delay(10);
  }
  if(millis()-start>=6000)setupRequested=true;
  digitalWrite(LED_PIN,LOW);
  if(digitalRead(BUTTON_PIN)==LOW)stableButton=lastButtonReading=LOW;
  if(!savedSSID.length()||setupRequested)beginPortal();
  else WiFi.begin(savedSSID.c_str(),savedPassword.c_str());
}
void serviceSetup(){
  static String command;
  while(Serial.available()){
    char ch=Serial.read();
    if(ch=='\n'){
      if(command=="LABEL" && deviceId.length() && portalOpen)printLabel();
      command="";
    }else if(ch!='\r' && command.length()<16)command+=ch;
  }
  if(!portalOpen)return;
  dns.processNextRequest();portal.handleClient();
  uint32_t now=millis();
  if(testing && WiFi.status()==WL_CONNECTED && WiFi.SSID()==candidateSSID && now-attemptAt>500){
    JsonDocument net;net["ssid"]=candidateSSID;net["pw"]=candidatePassword;
    String encoded;serializeJson(net,encoded);
    joined=prefs.putString("wifi",encoded)==encoded.length();
    failed=!joined;testing=false;joinedAt=now;
    if(joined){savedSSID=candidateSSID;savedPassword=candidatePassword;}
    candidatePassword="";
  }
  if(testing && now-attemptAt>20000){
    WiFi.disconnect(false,false);testing=false;failed=true;candidatePassword="";
  }
  if(joined && now-joinedAt<1500)digitalWrite(LED_PIN,((now-joinedAt)/250)%2==0);
  if((joined && now-joinedAt>6000)||(!testing&&!joined&&now-openedAt>900000))closePortal();
}
