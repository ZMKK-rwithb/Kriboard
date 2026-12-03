#!/usr/bin/env bash
# 不用 Gradle，直接 aapt2 + javac + d8 + apksigner 打 APK。
# 每出一版记得把 AndroidManifest.xml 的 versionCode / versionName 一起改，
# 否则覆盖安装后系统里永远显示同一个版本号。
# 注意：aapt2 不认中文路径，所以整个构建在 C:/kb_build 下进行，最后把 apk 拷回来。
set -e

SDK=/d/AndroidBuild/sdk
BT=$SDK/build-tools/34.0.0
JAR=$SDK/platforms/android-34/android.jar
JDK=/d/AndroidBuild/jdk-17.0.21.1+2/bin
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK=/c/kb_build
KS="$HERE/keystore/kriboard.jks"

# d8.bat / apksigner.bat 需要 JAVA_HOME（Windows 风格路径）
export JAVA_HOME='D:\AndroidBuild\jdk-17.0.21.1+2'
export PATH="$JDK:$PATH"

rm -rf "$WORK"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex" "$WORK/assets" "$HERE/keystore"
cp -r "$HERE/res" "$HERE/java" "$HERE/AndroidManifest.xml" "$WORK/"
# 只做远程壳，assets 不打包（页面由 Krita 插件现发）

echo "[1/7] 编译资源"
"$BT/aapt2.exe" compile --dir "$WORK/res" -o "$WORK/res.zip"

echo "[2/7] 链接资源与清单"
"$BT/aapt2.exe" link \
  -o "$WORK/app-unsigned.apk" \
  -I "$JAR" \
  --manifest "$WORK/AndroidManifest.xml" \
  --java "$WORK/gen" \
  --auto-add-overlay \
  -A "$WORK/assets" \
  "$WORK/res.zip"

echo "[3/7] 编译 Java"
"$JDK/javac.exe" -source 8 -target 8 -nowarn -encoding UTF-8 \
  -bootclasspath "$JAR" -classpath "$JAR" \
  -d "$WORK/classes" \
  "$WORK/java/com/kriboard/app/MainActivity.java" \
  "$WORK/gen/com/kriboard/app/R.java"

echo "[4/7] 转 dex"
"$BT/d8.bat" --lib "$JAR" --min-api 21 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class')

echo "[5/7] 塞进 APK"
python - "$WORK/app-unsigned.apk" "$WORK/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
print("   classes.dex 已写入")
PY

echo "[6/7] 对齐"
"$BT/zipalign.exe" -f 4 "$WORK/app-unsigned.apk" "$WORK/app-aligned.apk"

echo "[7/7] 签名"
if [ ! -f "$KS" ]; then
  "$JDK/keytool.exe" -genkeypair -v \
    -keystore "$KS" -alias kriboard -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass kriboard -keypass kriboard \
    -dname "CN=kriboard,OU=dev,O=dev,L=x,S=x,C=CN" > /dev/null 2>&1
fi
"$BT/apksigner.bat" sign \
  --ks "$KS" --ks-pass pass:kriboard --key-pass pass:kriboard \
  --out "$HERE/kriboard.apk" "$WORK/app-aligned.apk"

"$BT/apksigner.bat" verify --print-certs "$HERE/kriboard.apk" 2>&1 | head -4
ls -lh "$HERE/kriboard.apk"
echo "完成: $HERE/kriboard.apk"
