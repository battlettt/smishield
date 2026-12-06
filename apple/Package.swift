// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Smishield",
    platforms: [
        .macOS(.v14),
        .iOS(.v16),
    ],
    products: [
        .library(
            name: "SmishieldCore",
            targets: ["SmishieldCore"]
        ),
        .executable(
            name: "smishield-swift",
            targets: ["SmishieldCLI"]
        ),
    ],
    targets: [
        .target(
            name: "SmishieldCore",
            path: "Sources/SmishieldCore"
        ),
        .executableTarget(
            name: "SmishieldCLI",
            dependencies: ["SmishieldCore"],
            path: "Sources/SmishieldCLI"
        ),
        .testTarget(
            name: "SmishieldCoreTests",
            dependencies: ["SmishieldCore"],
            path: "Tests/SmishieldCoreTests"
        ),
    ]
)
