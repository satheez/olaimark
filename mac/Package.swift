// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Olaimark",
    platforms: [.macOS(.v14)],
    targets: [
        // Reading and writing the notes folder. Foundation only, with tests.
        .target(name: "OlaimarkCore", path: "Sources/OlaimarkCore"),
        // The Mac app: a window around the shared interface in web/dist.
        .executableTarget(name: "Olaimark", dependencies: ["OlaimarkCore"], path: "Sources/Olaimark"),
        // Checks locking and saving on this Mac. The build script runs it before installing.
        .executableTarget(name: "OlaimarkCheck", dependencies: ["OlaimarkCore"], path: "Sources/OlaimarkCheck"),
        .testTarget(name: "OlaimarkCoreTests", dependencies: ["OlaimarkCore"], path: "Tests/OlaimarkCoreTests"),
    ]
)
