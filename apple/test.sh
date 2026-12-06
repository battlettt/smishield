#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

# Build the CLI executable first so CLI integration tests can execute it.
swift build --product smishield-swift

DEV_DIR="$(xcode-select -p 2>/dev/null || true)"
CLT_FRAMEWORKS="/Library/Developer/CommandLineTools/Library/Developer/Frameworks"
CLT_USRLIB="/Library/Developer/CommandLineTools/Library/Developer/usr/lib"

if [[ "${DEV_DIR}" == "/Library/Developer/CommandLineTools" && -d "${CLT_FRAMEWORKS}/Testing.framework" ]]; then
  swift test \
    --enable-swift-testing \
    --disable-xctest \
    -Xswiftc -F -Xswiftc "${CLT_FRAMEWORKS}" \
    -Xlinker -F -Xlinker "${CLT_FRAMEWORKS}" \
    -Xlinker -rpath -Xlinker "${CLT_FRAMEWORKS}" \
    -Xlinker -rpath -Xlinker "${CLT_USRLIB}"
else
  swift test
fi
