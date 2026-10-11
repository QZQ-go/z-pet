import ApplicationServices
import AppKit
import CoreGraphics
import Darwin
import Foundation

// This helper is intentionally a short-lived process. Clipboard data and AX
// values stay in memory; the JSON protocol only exposes redacted facts on
// failures, while the successful readback is consumed by the caller in memory.

private let nativeHelperVersion = "zpet-ax-input/2"
private let pollInterval: TimeInterval = 0.05
private let targetTimeout: TimeInterval = 5.0
private let readbackTimeout: TimeInterval = 3.0

private var receivedSignal: Int32 = 0

private func handleSignal(_ signalNumber: Int32) {
    receivedSignal = signalNumber
}

signal(SIGINT, handleSignal)
signal(SIGTERM, handleSignal)

struct PasteboardEntry {
    let type: NSPasteboard.PasteboardType
    let data: Data
}

struct PasteboardItemSnapshot {
    let entries: [PasteboardEntry]
}

struct Response {
    var ok: Bool
    var code: String? = nil
    var message: String? = nil
    var pid: Int32? = nil
    var processPath: String? = nil
    var processStart: Double? = nil
    var driverPath: String? = nil
    var bundleIdentifier: String? = nil
    var applicationName: String? = nil
    var trusted: Bool? = nil
    var eventPost: Bool? = nil
    var helperVersion: String? = nativeHelperVersion
    var windowTitle: String? = nil
    var targetRole: String? = nil
    var targetName: String? = nil
    var readback: String? = nil
    var expectedUnicodeScalars: Int? = nil
    var actualUnicodeScalars: Int? = nil
    var clipboardRestored: Bool? = nil
    var clipboardInterference: Bool? = nil
    var sent: Bool? = nil
}

private func driverPath() -> String? {
    guard let argument = CommandLine.arguments.first else { return nil }
    return URL(fileURLWithPath: argument).standardizedFileURL.resolvingSymlinksInPath().path
}

private func writeJSON(_ response: Response) -> Never {
    var object: [String: Any] = ["ok": response.ok]
    let values: [(String, Any?)] = [
        ("code", response.code), ("message", response.message), ("pid", response.pid),
        ("processPath", response.processPath), ("processStart", response.processStart), ("driverPath", response.driverPath),
        ("bundleIdentifier", response.bundleIdentifier), ("applicationName", response.applicationName),
        ("trusted", response.trusted), ("eventPost", response.eventPost),
        ("helperVersion", response.helperVersion), ("windowTitle", response.windowTitle),
        ("targetRole", response.targetRole), ("targetName", response.targetName),
        ("readback", response.readback), ("expectedUnicodeScalars", response.expectedUnicodeScalars),
        ("actualUnicodeScalars", response.actualUnicodeScalars),
        ("clipboardRestored", response.clipboardRestored),
        ("clipboardInterference", response.clipboardInterference), ("sent", response.sent),
    ]
    for (key, value) in values {
        if let value { object[key] = value }
    }
    if let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
       let line = String(data: data, encoding: .utf8) {
        print(line)
    } else {
        print("{\"ok\":false,\"code\":\"native-helper-encode-failed\"}")
    }
    Foundation.exit(response.ok ? 0 : 1)
}

private func invalidRequest(_ code: String, _ message: String, pid: pid_t? = nil) -> Never {
    writeJSON(Response(ok: false, code: code, message: message, pid: pid, driverPath: driverPath()))
}

private func requestObject() -> [String: Any] {
    guard CommandLine.arguments.count >= 2 else {
        invalidRequest("invalid-request", "A JSON request argument is required.")
    }
    guard let data = CommandLine.arguments[1].data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        invalidRequest("invalid-request", "The request is not a JSON object.")
    }
    return object
}

private func requestString(_ request: [String: Any], _ key: String) -> String {
    guard let value = request[key] as? String, !value.isEmpty else {
        invalidRequest("invalid-request", "Missing request field: \(key).")
    }
    return value
}

private func requestPid(_ request: [String: Any]) -> pid_t {
    guard let value = request["pid"] as? NSNumber else {
        invalidRequest("invalid-pid", "Missing target PID.")
    }
    let pid = value.int32Value
    guard pid > 0 else { invalidRequest("invalid-pid", "Target PID must be positive.") }
    return pid
}

private func normalizedProcessPath(_ app: NSRunningApplication) -> String? {
    app.executableURL?.standardizedFileURL.resolvingSymlinksInPath().path
}

private func processStart(for pid: pid_t) -> Double? {
    var info = proc_bsdinfo()
    let size = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, Int32(MemoryLayout<proc_bsdinfo>.stride))
    guard size == MemoryLayout<proc_bsdinfo>.stride else { return nil }
    return Double(info.pbi_start_tvsec) + Double(info.pbi_start_tvusec) / 1_000_000.0
}

private func axAttribute(_ element: AXUIElement, _ key: CFString) -> AnyObject? {
    var value: CFTypeRef?
    let error = AXUIElementCopyAttributeValue(element, key, &value)
    guard error == .success, let value else { return nil }
    return value as AnyObject
}

private func axString(_ element: AXUIElement, _ key: CFString) -> String? {
    if let value = axAttribute(element, key) as? String { return value }
    if let value = axAttribute(element, key) as? NSAttributedString { return value.string }
    return nil
}

private func axChildren(_ element: AXUIElement) -> [AXUIElement] {
    (axAttribute(element, kAXChildrenAttribute as CFString) as? [AXUIElement]) ?? []
}

private func axRole(_ element: AXUIElement) -> String {
    axString(element, kAXRoleAttribute as CFString) ?? ""
}

private func axName(_ element: AXUIElement) -> String {
    for key in [kAXTitleAttribute, kAXDescriptionAttribute, kAXRoleDescriptionAttribute] {
        if let value = axString(element, key as CFString)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty {
            return value
        }
    }
    return ""
}

private func findDescendants(_ root: AXUIElement, predicate: (AXUIElement) -> Bool, depth: Int = 0, result: inout [AXUIElement]) {
    if depth > 20 { return }
    if predicate(root) { result.append(root) }
    for child in axChildren(root) {
        findDescendants(child, predicate: predicate, depth: depth + 1, result: &result)
    }
}

private func findWindow(_ app: AXUIElement, expectedTitle: String) -> AXUIElement? {
    let windows = axChildren(app).filter { axRole($0) == (kAXWindowRole as String) }
    return windows.first(where: { axName($0) == expectedTitle })
}

private struct TargetControls {
    let window: AXUIElement
    let composer: AXUIElement
    let sendButton: AXUIElement
    let windowTitle: String
    let composerName: String
    let sendName: String
}

private let composerNames: Set<String> = ["输入消息", "Message input", "Chat input", "[text entry area]"]
private let sendNames: Set<String> = ["发送消息", "发送", "Send message", "Send Message", "Send"]

private func findComposerAndSend(_ window: AXUIElement) -> TargetControls? {
    var textAreas: [AXUIElement] = []
    findDescendants(window, predicate: { element in
        let role = axRole(element)
        return role == (kAXTextAreaRole as String) || role == (kAXTextFieldRole as String)
    }, result: &textAreas)
    guard let composer = textAreas.first(where: { composerNames.contains(axName($0)) }) else { return nil }
    var buttons: [AXUIElement] = []
    findDescendants(window, predicate: { axRole($0) == (kAXButtonRole as String) }, result: &buttons)
    guard let sendButton = buttons.first(where: { sendNames.contains(axName($0)) }) else { return nil }
    return TargetControls(window: window, composer: composer, sendButton: sendButton, windowTitle: axName(window), composerName: axName(composer), sendName: axName(sendButton))
}

private func findTarget(_ app: NSRunningApplication, pid: pid_t, expectedPath: String, expectedStart: Double, expectedTitle: String) -> TargetControls? {
    guard !app.isTerminated, app.processIdentifier == pid, normalizedProcessPath(app) == expectedPath,
          let actualStart = processStart(for: pid), abs(actualStart - expectedStart) < 0.001 else { return nil }
    let appElement = AXUIElementCreateApplication(pid)
    guard let window = findWindow(appElement, expectedTitle: expectedTitle) else { return nil }
    return findComposerAndSend(window)
}

private func waitForTarget(_ app: NSRunningApplication, pid: pid_t, expectedPath: String, expectedStart: Double, expectedTitle: String) -> (TargetControls?, Bool) {
    let deadline = Date().addingTimeInterval(targetTimeout)
    while Date() < deadline {
        if receivedSignal != 0 { return (nil, true) }
        if let target = findTarget(app, pid: pid, expectedPath: expectedPath, expectedStart: expectedStart, expectedTitle: expectedTitle) { return (target, false) }
        Thread.sleep(forTimeInterval: pollInterval)
    }
    return (nil, false)
}

private func frontmostPid() -> pid_t? {
    NSWorkspace.shared.frontmostApplication?.processIdentifier
}

private func isFocused(_ element: AXUIElement) -> Bool {
    (axAttribute(element, kAXFocusedAttribute as CFString) as? Bool) == true
}

private func targetOwnsFocus(_ target: TargetControls, pid: pid_t) -> Bool {
    frontmostPid() == pid && isFocused(target.composer)
}

private func activateAndFocus(_ app: NSRunningApplication, target: TargetControls, pid: pid_t) -> Bool {
    guard app.activate(options: [.activateAllWindows]) else { return false }
    guard AXUIElementSetAttributeValue(target.composer, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success else { return false }
    let deadline = Date().addingTimeInterval(1.0)
    while Date() < deadline {
        if receivedSignal != 0 { return false }
        if targetOwnsFocus(target, pid: pid) { return true }
        Thread.sleep(forTimeInterval: pollInterval)
    }
    return false
}

private func readValue(_ element: AXUIElement) -> String {
    axString(element, kAXValueAttribute as CFString) ?? ""
}

private func pasteboardSnapshot(_ pasteboard: NSPasteboard) -> [PasteboardItemSnapshot]? {
    guard let items = pasteboard.pasteboardItems else { return [] }
    var snapshot: [PasteboardItemSnapshot] = []
    for item in items {
        var entries: [PasteboardEntry] = []
        for type in item.types {
            guard let data = item.data(forType: type) else { return nil }
            entries.append(PasteboardEntry(type: type, data: data))
        }
        snapshot.append(PasteboardItemSnapshot(entries: entries))
    }
    return snapshot
}

private func restorePasteboard(_ pasteboard: NSPasteboard, _ snapshot: [PasteboardItemSnapshot]) -> Bool {
    pasteboard.clearContents()
    if snapshot.isEmpty { return true }
    let items = snapshot.map { item in
        let pasteboardItem = NSPasteboardItem()
        for entry in item.entries { pasteboardItem.setData(entry.data, forType: entry.type) }
        return pasteboardItem
    }
    return pasteboard.writeObjects(items)
}

private func postPaste() -> Bool {
    guard let source = CGEventSource(stateID: .hidSystemState),
          let down = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: true),
          let up = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: false) else { return false }
    down.flags = .maskCommand
    up.flags = .maskCommand
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    return true
}

private func appResponse(_ app: NSRunningApplication, pid: pid_t, processPath: String, trusted: Bool? = nil, eventPost: Bool? = nil) -> Response {
    Response(ok: true, pid: pid, processPath: processPath, processStart: processStart(for: pid), driverPath: driverPath(), bundleIdentifier: app.bundleIdentifier, applicationName: app.localizedName, trusted: trusted, eventPost: eventPost)
}

private func preflight(_ request: [String: Any]) -> Response {
    let pid = requestPid(request)
    guard let app = NSRunningApplication(processIdentifier: pid) else { return Response(ok: false, code: "target-exited", message: "The target process does not exist.", pid: pid, driverPath: driverPath()) }
    guard let processPath = normalizedProcessPath(app) else { return Response(ok: false, code: "target-path-missing", message: "The target executable path could not be resolved.", pid: pid, driverPath: driverPath()) }
    let trusted = AXIsProcessTrusted()
    let eventPost = CGPreflightPostEventAccess()
    var response = appResponse(app, pid: pid, processPath: processPath, trusted: trusted, eventPost: eventPost)
    if !trusted {
        response.ok = false; response.code = "accessibility-permission"; response.message = "macOS Accessibility permission is required for this stable helper identity."
    } else if !eventPost {
        response.ok = false; response.code = "event-post-permission"; response.message = "macOS event-post permission is required for native paste."
    }
    return response
}

private func permissions(prompt: Bool) -> Response {
    var trusted = AXIsProcessTrusted()
    if prompt && !trusted {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        trusted = AXIsProcessTrustedWithOptions(options)
    }
    var eventPost = CGPreflightPostEventAccess()
    if prompt && trusted && !eventPost { eventPost = CGRequestPostEventAccess() }
    return Response(ok: true, code: trusted && eventPost ? "permissions-granted" : "permissions-pending", driverPath: driverPath(), trusted: trusted, eventPost: eventPost)
}

private func performPasteAndSend(_ request: [String: Any], pid: pid_t, app: NSRunningApplication, expectedPath: String, expectedStart: Double) -> Response {
    let expectedTitle = request["windowTitle"] as? String ?? ""
    let expectedText = requestString(request, "text")
    let pasteboard = NSPasteboard.general
    let beforeChangeCount = pasteboard.changeCount
    var response = appResponse(app, pid: pid, processPath: expectedPath)
    guard let snapshot = pasteboardSnapshot(pasteboard) else {
        response.ok = false
        response.code = "clipboard-snapshot-failed"
        response.message = "The existing clipboard contains data that cannot be captured safely."
        return response
    }
    var ownedPasteboardChangeCount: Int?
    defer {
        let changed = if let ownedPasteboardChangeCount { pasteboard.changeCount != ownedPasteboardChangeCount } else { pasteboard.changeCount != beforeChangeCount }
        response.clipboardInterference = changed
        if !changed { response.clipboardRestored = restorePasteboard(pasteboard, snapshot) } else {
            // The external clipboard owner wins; never overwrite a newer item.
            response.clipboardRestored = false
        }
        if changed && response.ok {
            response.ok = false; response.code = "clipboard-interference"; response.message = "The clipboard changed during native input; the external clipboard was preserved."
        } else if response.clipboardRestored == false && response.ok {
            response.ok = false; response.code = "clipboard-restore-failed"; response.message = "The original clipboard contents could not be restored."
        }
        if receivedSignal != 0 && response.ok {
            response.ok = false; response.code = "interrupted"; response.message = "Native input was interrupted before cleanup completed."
        }
    }
    if receivedSignal != 0 { response.ok = false; response.code = "interrupted"; response.message = "Native input was interrupted before clipboard mutation."; return response }
    let (initialTarget, interrupted) = waitForTarget(app, pid: pid, expectedPath: expectedPath, expectedStart: expectedStart, expectedTitle: expectedTitle)
    guard let initialTarget else {
        response.ok = false; response.code = interrupted ? "interrupted" : "target-control-timeout"; response.message = interrupted ? "Native input was interrupted while locating the chat controls." : "The chat window or named controls did not become available before the timeout."; return response
    }
    response.windowTitle = initialTarget.windowTitle; response.targetRole = axRole(initialTarget.composer); response.targetName = initialTarget.composerName
    guard pasteboard.changeCount == beforeChangeCount else { response.ok = false; response.code = "clipboard-interference"; response.message = "The clipboard changed before native input started."; return response }
    guard activateAndFocus(app, target: initialTarget, pid: pid) else { response.ok = false; response.code = receivedSignal == 0 ? "target-focus-lost" : "interrupted"; response.message = receivedSignal == 0 ? "The target app did not retain foreground composer focus." : "Native input was interrupted while focusing the composer."; return response }
    pasteboard.clearContents()
    guard pasteboard.setString(expectedText, forType: .string) else { response.ok = false; response.code = "clipboard-write-failed"; response.message = "The test text could not be placed on the pasteboard."; return response }
    ownedPasteboardChangeCount = pasteboard.changeCount
    if receivedSignal != 0 { response.ok = false; response.code = "interrupted"; response.message = "Native input was interrupted before the paste event."; return response }
    guard targetOwnsFocus(initialTarget, pid: pid) else { response.ok = false; response.code = "target-focus-lost"; response.message = "The target app lost focus before the native paste event."; return response }
    guard postPaste() else { response.ok = false; response.code = "paste-event-failed"; response.message = "The native paste event could not be posted."; return response }
    let readbackDeadline = Date().addingTimeInterval(readbackTimeout)
    var readback = ""
    var matched = false
    var sawTarget = false
    while Date() < readbackDeadline {
        if receivedSignal != 0 { response.ok = false; response.code = "interrupted"; response.message = "Native input was interrupted while reading the composer."; return response }
        guard frontmostPid() == pid else {
            response.ok = false; response.code = "target-focus-lost"; response.message = "The target app lost foreground focus before readback completed."; return response
        }
        guard let refreshed = findTarget(app, pid: pid, expectedPath: expectedPath, expectedStart: expectedStart, expectedTitle: expectedTitle) else {
            Thread.sleep(forTimeInterval: pollInterval)
            continue
        }
        sawTarget = true
        guard targetOwnsFocus(refreshed, pid: pid) else { response.ok = false; response.code = "target-focus-lost"; response.message = "The target app lost foreground focus before readback completed."; return response }
        readback = readValue(refreshed.composer)
        if readback == expectedText { matched = true; break }
        Thread.sleep(forTimeInterval: pollInterval)
    }
    response.readback = readback; response.expectedUnicodeScalars = expectedText.unicodeScalars.count; response.actualUnicodeScalars = readback.unicodeScalars.count
    guard sawTarget else { response.ok = false; response.code = "target-control-timeout"; response.message = "The named controls did not return before readback timed out."; return response }
    guard matched else { response.ok = false; response.code = "input-mismatch"; response.message = "The AX composer value differs from the expected Unicode text."; return response }
    if receivedSignal != 0 { response.ok = false; response.code = "interrupted"; response.message = "Native input was interrupted before send."; return response }
    guard let finalTarget = findTarget(app, pid: pid, expectedPath: expectedPath, expectedStart: expectedStart, expectedTitle: expectedTitle), targetOwnsFocus(finalTarget, pid: pid), AXUIElementPerformAction(finalTarget.sendButton, kAXPressAction as CFString) == .success else { response.ok = false; response.code = receivedSignal == 0 ? "send-click-failed" : "interrupted"; response.message = receivedSignal == 0 ? "The named send button could not be pressed through Accessibility." : "Native input was interrupted before send."; return response }
    response.ok = true; response.sent = true; return response
}

let request = requestObject()
let command = requestString(request, "command")
if command == "permissions" { writeJSON(permissions(prompt: request["prompt"] as? Bool == true)) }
if command == "preflight" { writeJSON(preflight(request)) }
guard command == "pasteAndSend" else { invalidRequest("unsupported-command", "Unsupported native helper command: \(command).") }
let targetPid = requestPid(request)
let expectedPath = request["processPath"] as? String
guard let expectedPath, !expectedPath.isEmpty else { invalidRequest("target-path-missing", "A preflight executable path is required before native input.", pid: targetPid) }
guard let expectedStart = (request["processStart"] as? NSNumber)?.doubleValue else { invalidRequest("target-identity-missing", "A preflight process identity is required before native input.", pid: targetPid) }
guard let targetApp = NSRunningApplication(processIdentifier: targetPid) else { invalidRequest("target-exited", "The target process does not exist.", pid: targetPid) }
guard let actualPath = normalizedProcessPath(targetApp), actualPath == expectedPath,
      let actualStart = processStart(for: targetPid), abs(actualStart - expectedStart) < 0.001 else { writeJSON(Response(ok: false, code: "target-identity-changed", message: "The target PID no longer points to the preflight process identity.", pid: targetPid, processPath: normalizedProcessPath(targetApp), processStart: processStart(for: targetPid), driverPath: driverPath())) }
guard AXIsProcessTrusted() else { writeJSON(Response(ok: false, code: "accessibility-permission", message: "macOS Accessibility permission is required for this stable helper identity.", pid: targetPid, processPath: actualPath, driverPath: driverPath(), trusted: false, eventPost: CGPreflightPostEventAccess())) }
guard CGPreflightPostEventAccess() else { writeJSON(Response(ok: false, code: "event-post-permission", message: "macOS event-post permission is required for native paste.", pid: targetPid, processPath: actualPath, driverPath: driverPath(), trusted: true, eventPost: false)) }
writeJSON(performPasteAndSend(request, pid: targetPid, app: targetApp, expectedPath: expectedPath, expectedStart: expectedStart))
