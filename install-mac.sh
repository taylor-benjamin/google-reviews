#!/bin/bash
# Sets up Review Reply Helper on a Mac, with automatic updates from GitHub.
#
# Run this in Terminal:
#   curl -fsSL https://raw.githubusercontent.com/taylor-benjamin/google-reviews/main/install-mac.sh | bash
#
# Safe to run again: it updates what's already there.
set -euo pipefail

REPO="https://github.com/taylor-benjamin/google-reviews.git"
DIR="$HOME/Documents/review-reply-helper"
AGENTS="$HOME/Library/LaunchAgents"
LOG="$HOME/Library/Logs/review-reply-helper-update.log"
MODEL="llama3.1"

step() { printf '\n==> %s\n' "$1"; }

# Replace a background job: unload the old one if any, then load the new one.
load_agent() {
  launchctl unload "$1" 2>/dev/null || true
  launchctl load "$1"
}

# 1. git comes with Apple's command line tools.
if ! xcode-select -p >/dev/null 2>&1; then
  step "Apple's command line tools are needed (they include git)."
  echo "A window will open: click Install, wait for it to finish, then run this script again."
  xcode-select --install 2>/dev/null || true
  exit 1
fi

# 2. Ollama runs the AI model on this Mac.
if [ ! -d /Applications/Ollama.app ] && ! command -v ollama >/dev/null 2>&1; then
  step "Ollama isn't installed yet."
  echo "Download it from https://ollama.com/download, drag it into Applications, open it once,"
  echo "then run this script again."
  open "https://ollama.com/download" 2>/dev/null || true
  exit 1
fi
OLLAMA="$(command -v ollama 2>/dev/null || echo /Applications/Ollama.app/Contents/Resources/ollama)"

# 3. The extension itself.
if [ -d "$DIR/.git" ]; then
  step "Updating the extension in $DIR"
  git -C "$DIR" fetch -q origin
  git -C "$DIR" reset -q --hard origin/main
else
  step "Downloading the extension to $DIR"
  git clone -q "$REPO" "$DIR"
fi

mkdir -p "$AGENTS" "$(dirname "$LOG")"

# 4. Let the extension talk to Ollama, now and after every restart.
step "Letting the extension talk to Ollama"
cat > "$AGENTS/ollama.origins.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>ollama.origins</string>
  <key>ProgramArguments</key><array>
    <string>launchctl</string><string>setenv</string>
    <string>OLLAMA_ORIGINS</string><string>chrome-extension://*</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict></plist>
EOF
load_agent "$AGENTS/ollama.origins.plist"
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"

# 5. Check GitHub for a new version every 4 hours (and at login). The extension
#    reloads itself when a new version arrives and it isn't in use.
step "Turning on automatic updates"
cat > "$AGENTS/review-reply-helper.update.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>review-reply-helper.update</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>-c</string>
    <string>cd "$DIR" &amp;&amp; /usr/bin/git fetch -q origin &amp;&amp; /usr/bin/git reset -q --hard origin/main &amp;&amp; date</string>
  </array>
  <key>StartInterval</key><integer>14400</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
EOF
load_agent "$AGENTS/review-reply-helper.update.plist"

# 6. Restart Ollama so it picks up the setting, and wait for it.
step "Restarting Ollama"
osascript -e 'quit app "Ollama"' 2>/dev/null || true
sleep 2
open -a Ollama
for _ in $(seq 1 30); do
  curl -s http://localhost:11434/api/tags >/dev/null 2>&1 && break
  sleep 1
done

# 7. The AI model: about 5 GB, downloaded once.
step "Downloading the AI model ($MODEL, about 5 GB; only the first time)"
"$OLLAMA" pull "$MODEL"

step "Almost done. One last step in Chrome:"
cat <<EOF
  1. Go to chrome://extensions (paste it into the address bar).
  2. Turn on Developer mode (top right).
  3. Click "Load unpacked" and choose this folder:
       $DIR
     (A Finder window with it is opening now.)

  From now on it updates itself. Don't move or delete that folder.
EOF
open "$DIR" 2>/dev/null || true
