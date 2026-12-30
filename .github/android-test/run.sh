#!/usr/bin/env bash
# Installs the app that participants download, opens it, and prints what is on the screen.
set -ux
adb install lexi.apk || exit 1
adb shell monkey -p com.lexi.app -c android.intent.category.LAUNCHER 1
sleep 45
adb shell uiautomator dump /sdcard/ui.xml && adb pull /sdcard/ui.xml ui.xml
echo "TEXT-ON-SCREEN"; grep -oE '(text|hint|content-desc)="[^"]+"' ui.xml | sort -u
adb exec-out screencap -p > login.png
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell input swipe 540 1700 540 300; sleep 4
adb exec-out screencap -p > apps.png
sudo apt-get -qq install -y imagemagick >/dev/null 2>&1
for n in login apps; do
  convert $n.png -resize 360x -quality 60 $n.jpg
  echo "BEGIN-$n"; base64 -w 200 $n.jpg; echo "END-$n"
done
grep -q "Password" ui.xml
