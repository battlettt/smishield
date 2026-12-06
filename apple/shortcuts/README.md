# Apple Shortcuts, macOS Quick Action, and iOS Messages Setup

Smishield runs completely offline on Apple devices using `SmishieldCore` and the same `docs/model.json` file used by the browser demo and Node CLI. No message text ever leaves your device.

## 1. macOS Quick Action (right-click any text)

Run the installer script from the repository root:

```sh
./apple/macos/install-quick-action.sh
```

This builds the native arm64 `smishield-swift` binary, copies it alongside `docs/model.json` into `~/Library/Application Support/Smishield/`, and registers `Check SMS with Smishield.workflow` in `~/Library/Services/`.

To check any text in Messages, Mail, Safari, or Notes:

1. Highlight the message text.
2. Right-click and choose **Services -> Check SMS with Smishield** (or assign a keyboard shortcut in **System Settings -> Keyboard -> Keyboard Shortcuts -> Services**).
3. A local macOS notification shows the verdict, confidence percentage, and top warning signals.

To remove it later:

```sh
./apple/macos/install-quick-action.sh --uninstall
```

## 2. macOS Apple Shortcut (Share Sheet or Menu Bar)

You can also create a native Shortcut in the macOS **Shortcuts** app so Smishield appears in the Share Sheet, Quick Actions, and Menu Bar:

1. Open **Shortcuts** and create a new shortcut named **Check SMS with Smishield**.
2. In the Shortcut Details inspector, enable **Use as Quick Action**, **Services Menu**, and **Pin in Menu Bar**, and accept **Text** input.
3. Add a **Run Shell Script** action:
   - Shell: `/bin/zsh`
   - Input: `Shortcut Input`
   - Pass Input: `to stdin`
   - Script:
     ```sh
     "$HOME/Library/Application Support/Smishield/smishield-swift" \
       --model "$HOME/Library/Application Support/Smishield/model.json"
     ```
4. Add a **Show Notification** action:
   - Title: `Smishield Verdict`
   - Body: `Shell Script Result`

You can also pass `--quiet` if you want a compact `spam` or `ham` result for branching inside an `If` block.

## 3. iOS Automatic Messages Filtering (`ILMessageFilterExtension`)

iOS lets apps filter SMS and MMS messages from unknown senders completely offline via Apple's `IdentityLookup` framework (`ILMessageFilterExtension`).

To package Smishield into an iOS app target in Xcode:

1. Create a new iOS App project in Xcode (iOS 16.0 or newer).
2. Add the local Swift package at `apple/` (`File -> Add Package Dependencies -> Add Local...`) and link `SmishieldCore`.
3. Add a new target: **File -> New -> Target -> Message Filter Extension**.
4. Replace the generated extension Swift file and `Info.plist` with:
   - `apple/iOSExtension/MessageFilterExtension.swift`
   - `apple/iOSExtension/Info.plist`
5. Link `SmishieldCore` to the Message Filter Extension target and add `docs/model.json` to the extension target's **Copy Bundle Resources** build phase.
6. Build and run on your iPhone, then open **Settings -> Messages -> Unknown & Spam** (or **Settings -> Apps -> Messages -> Unknown & Spam** on iOS 18+) and select **Smishield SMS Filter**.

Because `Info.plist` omits `ILMessageFilterExtensionNetworkURL`, iOS enforces offline-only execution and blocks the extension from making network requests.

## 4. iOS Shortcuts Integration (App Intent / Share Sheet)

Inside the same Xcode host app, you can expose `SmishieldClassifier.classify(_:)` through an `AppIntent` (`AppIntents` framework) that accepts a `String` parameter and returns the formatted verdict and signals. Once installed on iOS, that action automatically appears in the **Shortcuts** app so users can share or paste any suspicious text from Messages, WhatsApp, or email and get a local notification verdict.
