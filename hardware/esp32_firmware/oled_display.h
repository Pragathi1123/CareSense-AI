#ifndef CARESENSE_OLED_H
#define CARESENSE_OLED_H

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

class CareSenseOled {
private:
  Adafruit_SSD1306 display;
  bool ready = false;

public:
  CareSenseOled() : display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1) {}

  bool begin() {
    if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
      ready = false;
      return false;
    }
    ready = true;
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(1);
    display.setCursor(0, 16);
    display.println("CareSense AI");
    display.println("Initializing sensors...");
    display.display();
    return true;
  }

  void renderStatus(
    bool wifiConnected,
    int batteryPct,
    bool hrValid,
    float hr,
    float spo2,
    bool tempValid,
    float tempC,
    const char* notice
  ) {
    if (!ready) return;
    display.clearDisplay();

    // Header bar
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print("CareSense");
    display.setCursor(66, 0);
    display.print(wifiConnected ? "WiFi" : "OFF!");
    display.setCursor(98, 0);
    display.print(batteryPct);
    display.print("%");
    display.drawLine(0, 10, 127, 10, SSD1306_WHITE);

    // Heart Rate & SpO2
    display.setCursor(0, 15);
    display.print("HR:   ");
    if (hrValid) { display.print((int)hr); display.println(" BPM"); }
    else { display.println("-- (No Finger)"); }

    display.setCursor(0, 27);
    display.print("SpO2: ");
    if (hrValid) { display.print(spo2, 1); display.println(" %"); }
    else { display.println("-- %"); }

    // Skin Temp
    display.setCursor(0, 39);
    display.print("Temp: ");
    if (tempValid) { display.print(tempC, 1); display.println(" C"); }
    else { display.println("-- C"); }

    // Sensor / Connection notice
    display.drawLine(0, 50, 127, 50, SSD1306_WHITE);
    display.setCursor(0, 54);
    display.print(notice ? notice : "Monitoring active");
    display.display();
  }
};

#endif
