#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPLE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${APPLE_DIR}/.." && pwd)"

APP_SUPPORT_DIR="${HOME}/Library/Application Support/Smishield"
BIN_DEST="${APP_SUPPORT_DIR}/smishield-swift"
MODEL_DEST="${APP_SUPPORT_DIR}/model.json"
WORKFLOW_NAME="Check SMS with Smishield.workflow"
WORKFLOW_DIR="${HOME}/Library/Services/${WORKFLOW_NAME}"

usage() {
  cat <<EOF
Usage: $(basename "$0") [--uninstall]

Builds the native Swift binary (smishield-swift), installs it alongside
docs/model.json in "${APP_SUPPORT_DIR}", and registers a macOS Quick Action
at "${WORKFLOW_DIR}".

After installation, highlight any SMS text in Messages, Mail, Safari, or Notes,
right-click -> Services -> "Check SMS with Smishield" to get an offline
local notification verdict.
EOF
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi

if [[ "${1:-}" == "--uninstall" ]]; then
  rm -rf "${WORKFLOW_DIR}" "${APP_SUPPORT_DIR}"
  echo "Removed Quick Action and installed Smishield files."
  exit 0
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: macOS Quick Action installation requires macOS." >&2
  exit 1
fi

if ! command -v swift >/dev/null 2>&1; then
  echo "Error: Swift toolchain not found. Install Xcode or Command Line Tools." >&2
  exit 1
fi

echo "Building release smishield-swift binary..."
(cd "${APPLE_DIR}" && swift build -c release --product smishield-swift)

BUILT_BIN="${APPLE_DIR}/.build/release/smishield-swift"
MODEL_SRC="${REPO_ROOT}/docs/model.json"

if [[ ! -x "${BUILT_BIN}" ]]; then
  echo "Error: expected binary at ${BUILT_BIN}" >&2
  exit 1
fi
if [[ ! -f "${MODEL_SRC}" ]]; then
  echo "Error: expected model file at ${MODEL_SRC}" >&2
  exit 1
fi

mkdir -p "${APP_SUPPORT_DIR}" "${WORKFLOW_DIR}/Contents"
cp "${BUILT_BIN}" "${BIN_DEST}"
chmod +x "${BIN_DEST}"
cp "${MODEL_SRC}" "${MODEL_DEST}"

cat > "${WORKFLOW_DIR}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSServices</key>
	<array>
		<dict>
			<key>NSMenuItem</key>
			<dict>
				<key>default</key>
				<string>Check SMS with Smishield</string>
			</dict>
			<key>NSMessage</key>
			<string>runWorkflowAsService</string>
			<key>NSSendTypes</key>
			<array>
				<string>public.utf8-plain-text</string>
			</array>
		</dict>
	</array>
</dict>
</plist>
PLIST

cat > "${WORKFLOW_DIR}/Contents/document.wflow" <<'WFLOW'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AMApplicationBuild</key>
	<string>523</string>
	<key>AMApplicationVersion</key>
	<string>2.10</string>
	<key>AMDocumentVersion</key>
	<string>2</string>
	<key>actions</key>
	<array>
		<dict>
			<key>action</key>
			<dict>
				<key>AMAccepts</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Optional</key>
					<true/>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>AMActionVersion</key>
				<string>2.0.3</string>
				<key>AMApplication</key>
				<array>
					<string>Automator</string>
				</array>
				<key>AMParameterProperties</key>
				<dict>
					<key>COMMAND_STRING</key>
					<dict/>
					<key>CheckedForUserDefaultShell</key>
					<dict/>
					<key>inputMethod</key>
					<dict/>
					<key>shell</key>
					<dict/>
					<key>source</key>
					<dict/>
				</dict>
				<key>AMProvides</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>ActionBundlePath</key>
				<string>/System/Library/Automator/Run Shell Script.action</string>
				<key>ActionName</key>
				<string>Run Shell Script</string>
				<key>ActionParameters</key>
				<dict>
					<key>COMMAND_STRING</key>
					<string>BIN="$HOME/Library/Application Support/Smishield/smishield-swift"
MODEL="$HOME/Library/Application Support/Smishield/model.json"
INPUT="$(cat)"
if [ -z "$INPUT" ]; then
  exit 0
fi
OUTPUT="$(printf '%s' "$INPUT" | "$BIN" --model "$MODEL")"
TITLE="$(printf '%s\n' "$OUTPUT" | head -n 1)"
BODY="$(printf '%s\n' "$OUTPUT" | sed -n '2p')"
export SMISHIELD_TITLE="Smishield: $TITLE"
export SMISHIELD_BODY="$BODY"
/usr/bin/osascript -e 'display notification (system attribute "SMISHIELD_BODY") with title (system attribute "SMISHIELD_TITLE")'</string>
					<key>CheckedForUserDefaultShell</key>
					<true/>
					<key>inputMethod</key>
					<integer>0</integer>
					<key>shell</key>
					<string>/bin/zsh</string>
					<key>source</key>
					<string></string>
				</dict>
				<key>BundleIdentifier</key>
				<string>com.apple.RunShellScript</string>
				<key>CFBundleVersion</key>
				<string>2.0.3</string>
				<key>CanShowSelectedItemsWhenRun</key>
				<false/>
				<key>CanShowWhenRun</key>
				<true/>
				<key>Category</key>
				<array>
					<string>AMCategoryUtilities</string>
				</array>
				<key>Class Name</key>
				<string>RunShellScriptAction</string>
				<key>InputUUID</key>
				<string>9A658742-1F0F-41A5-8E88-1E9B4C2594C1</string>
				<key>Keywords</key>
				<array>
					<string>Shell</string>
					<string>Script</string>
					<string>Command</string>
					<string>Run</string>
					<string>Unix</string>
				</array>
				<key>OutputUUID</key>
				<string>8C48B229-9A84-4962-B33A-7715D5D603DF</string>
				<key>UUID</key>
				<string>E7B33D2D-983C-4C32-A23F-F44C80C82E9A</string>
				<key>UnlocalizedApplications</key>
				<array>
					<string>Automator</string>
				</array>
			</dict>
		</dict>
	</array>
	<key>connectors</key>
	<dict/>
	<key>workflowMetaData</key>
	<dict>
		<key>applicationBundleIDsByPath</key>
		<dict/>
		<key>applicationPaths</key>
		<array/>
		<key>inputTypeIdentifier</key>
		<string>com.apple.Automator.text</string>
		<key>outputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>presentationMode</key>
		<integer>11</integer>
		<key>processesInput</key>
		<integer>0</integer>
		<key>serviceInputTypeIdentifier</key>
		<string>com.apple.Automator.text</string>
		<key>serviceOutputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>serviceProcessesInput</key>
		<integer>0</integer>
		<key>systemImageName</key>
		<string>NSActionTemplate</string>
		<key>useAutomaticInputType</key>
		<integer>0</integer>
		<key>workflowTypeIdentifier</key>
		<string>com.apple.Automator.servicesMenu</string>
	</dict>
</dict>
</plist>
WFLOW

echo "Installed smishield-swift to: ${BIN_DEST}"
echo "Installed model.json to:      ${MODEL_DEST}"
echo "Installed Quick Action to:    ${WORKFLOW_DIR}"
echo ""
echo "How to use:"
echo "  1. Select any message text in Messages, Mail, Safari, or Notes."
echo "  2. Right-click -> Services -> Check SMS with Smishield."
echo "  3. An offline macOS notification displays the verdict and main signals."
