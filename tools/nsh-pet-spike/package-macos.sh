#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "$script_dir/../.." && pwd)
output_dir="$repo_root/local/qa/zp0207/nsh-release"
app_path="$output_dir/Z-Pet NSH Spike.app"
contents_path="$app_path/Contents"

if pgrep -x nsh-pet-spike >/dev/null 2>&1; then
	printf 'Quit the running Z-Pet NSH Spike process before rebuilding.\n' >&2
	exit 1
fi

cd "$script_dir"
MACOSX_DEPLOYMENT_TARGET=14.0 cargo +1.97.0 build --release --locked

rm -rf "$app_path"
mkdir -p "$contents_path/MacOS" "$contents_path/Resources/nsh/assets/@nsh-pet-spike"
cp target/release/nsh-pet-spike "$contents_path/MacOS/nsh-pet-spike"
cp -RL assets/*.webp "$contents_path/Resources/nsh/assets/@nsh-pet-spike/"

cat > "$contents_path/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key>
	<string>en</string>
	<key>CFBundleExecutable</key>
	<string>nsh-pet-spike</string>
	<key>CFBundleIdentifier</key>
	<string>com.qzq.zpet.nsh.spike</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>Z-Pet NSH Spike</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>0.1.0</string>
	<key>CFBundleVersion</key>
	<string>1</string>
	<key>LSMinimumSystemVersion</key>
	<string>14.0</string>
	<key>LSUIElement</key>
	<true/>
	<key>NSHighResolutionCapable</key>
	<true/>
	<key>NSPrincipalClass</key>
	<string>NSApplication</string>
</dict>
</plist>
PLIST

codesign --force --deep --sign - "$app_path"
printf 'Built %s\n' "$app_path"

if [ "${1:-}" = "--launch" ]; then
	open "$app_path"
fi
