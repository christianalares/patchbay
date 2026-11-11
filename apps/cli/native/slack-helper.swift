import AppKit
import CoreServices

struct Runner: Decodable {
    let node: String
    let entry: String
}

final class SlackLogin: NSObject, NSApplicationDelegate {
    private var child: Process?

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSAppleEventManager.shared().setEventHandler(
            self, andSelector: #selector(openURL(_:reply:)),
            forEventClass: AEEventClass(kInternetEventClass), andEventID: AEEventID(kAEGetURL))
    }

    @objc func openURL(_ event: NSAppleEventDescriptor, reply: NSAppleEventDescriptor) {
        guard child == nil,
              let link = event.paramDescriptor(forKeyword: keyDirectObject)?.stringValue,
              let resources = Bundle.main.resourceURL else { return }
        do {
            let data = try Data(contentsOf: resources.appendingPathComponent("runner.json"))
            let runner = try JSONDecoder().decode(Runner.self, from: data)
            let process = Process()
            process.executableURL = URL(fileURLWithPath: runner.node)
            process.arguments = [runner.entry, "slack", "connect", "--handoff-url", link]
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            process.terminationHandler = { result in
                DispatchQueue.main.async {
                    if result.terminationStatus != 0 {
                        let alert = NSAlert()
                        alert.messageText = "Slack sign-in could not finish"
                        alert.informativeText = "Return to Patchbay to check the setup attempt. If the installation changed, install the local Slack helper again."
                        alert.runModal()
                    }
                    NSApp.terminate(nil)
                }
            }
            child = process
            try process.run()
        } catch {
            let alert = NSAlert()
            alert.messageText = "Reinstall the Patchbay Slack helper"
            alert.informativeText = "The local Patchbay runtime could not start. Install the helper from the current release."
            alert.runModal()
            NSApp.terminate(nil)
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        if child?.isRunning == true { child?.terminate() }
    }
}

@main
struct Main {
    static func main() {
        if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--register" {
            let url = URL(fileURLWithPath: CommandLine.arguments[2])
            guard LSRegisterURL(url as CFURL, true) == noErr,
                  LSSetDefaultHandlerForURLScheme("patchbay-slack" as CFString, "io.patchbay.slack-helper" as CFString) == noErr else { exit(1) }
            return
        }
        let app = NSApplication.shared
        let delegate = SlackLogin()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        withExtendedLifetime(delegate) { app.run() }
    }
}
