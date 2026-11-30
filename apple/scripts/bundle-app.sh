#!/bin/sh
# Builds the release executable and assembles a signed apple/build/Nest.app.
# It signs with the local "Nest Local Signing" certificate when the login keychain has
# it, or with "Harness Local Signing", made before the rename to Nest (B43), so the
# Keychain keeps trusting the app across builds (D042); otherwise ad hoc. A release sets
# NEST_SIGNING_IDENTITY to its Developer ID: that certificate or nothing, with a secure
# timestamp, which notarization needs (B156).
set -eu

cd "$(dirname "$0")/.."

swift build -c release --product NestApp
swift build -c release --product NestComputer
bin_path="$(swift build -c release --show-bin-path)"

# Full paths for the app and the icon: actool hands the work to a service that outlives
# the call and reads a relative path from where it last ran, which can be another
# checkout of this repository (B175).
app="$(pwd)/build/Nest.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin_path/NestApp" "$app/Contents/MacOS/Nest"
cp support/Info.plist "$app/Contents/Info.plist"
# A developer build names its checkout, for the line that repairs its service (B130). A
# release names nothing: no path of this machine ships.
if [ -z "${NEST_SIGNING_IDENTITY:-}" ]; then
    plutil -insert NestCheckout -string "$(cd .. && pwd)" "$app/Contents/Info.plist"
fi
# The icon (B95): macOS draws the light or dark tile from the Assets.car compiled out of
# support/AppIcon.icon (CFBundleIconName); the .icns from `make icon` stays the plain icon
# file (CFBundleIconFile) and replaces the one actool writes. actool exits 0 even when it
# fails, so the catalog is checked for.
xcrun actool "$(pwd)/support/AppIcon.icon" --compile "$app/Contents/Resources" --app-icon AppIcon \
    --platform macosx --minimum-deployment-target 15.0 --target-device mac \
    --include-all-app-icons --enable-on-demand-resources NO \
    --output-partial-info-plist /dev/null >/dev/null
test -f "$app/Contents/Resources/Assets.car"
cp support/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
# The release's own installer, which the first-time Set up Nest runs: the same file as the
# terminal line's, sealed by the app's signature.
cp ../release/install.sh "$app/Contents/Resources/install.sh"
plutil -lint "$app/Contents/Info.plist" >/dev/null
# The computer use helper (B150): its own app inside Nest.app, so macOS gives it its own
# Accessibility and Screen Recording entries. It takes the app's version.
helper="$app/Contents/Helpers/Nest Computer.app"
mkdir -p "$helper/Contents/MacOS"
cp "$bin_path/NestComputer" "$helper/Contents/MacOS/NestComputer"
cp support/NestComputer-Info.plist "$helper/Contents/Info.plist"
for key in CFBundleShortVersionString CFBundleVersion; do
    plutil -replace "$key" -string "$(plutil -extract "$key" raw support/Info.plist)" \
        "$helper/Contents/Info.plist"
done
plutil -lint "$helper/Contents/Info.plist" >/dev/null
identities="$(security find-identity -v -p codesigning)"
identity="-"
for name in ${NEST_SIGNING_IDENTITY:+"$NEST_SIGNING_IDENTITY"} "Nest Local Signing" "Harness Local Signing"; do
    if echo "$identities" | grep -q "\"$name\""; then
        identity="$name"
        break
    fi
    if [ -n "${NEST_SIGNING_IDENTITY:-}" ]; then
        echo "The certificate \"$name\" is not in the keychain" >&2
        exit 1
    fi
done
# Every build runs under the hardened runtime, so a developer build meets what a release
# meets. The app's only entitlement is the microphone, for dictation; the helper needs
# none (B156). The helper is signed first, then the app around it (no --deep).
sign() {
    codesign --force --sign "$identity" --options runtime \
        ${NEST_SIGNING_IDENTITY:+--timestamp} "$@"
}
sign "$helper"
sign --entitlements support/Nest.entitlements "$app"

echo "Built $app"
