import Cocoa
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

guard CommandLine.arguments.count >= 2 else {
    fputs("usage: capture-front-terminal.swift <out.png> [title-substring]\n", stderr)
    exit(1)
}

let dest = CommandLine.arguments[1]
let needle = CommandLine.arguments.count >= 3 ? CommandLine.arguments[2].lowercased() : ""

let opts = CGWindowListOption(arrayLiteral: .optionOnScreenOnly, .excludeDesktopElements)
guard let info = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else {
    fputs("no window list\n", stderr)
    exit(2)
}

let terminals = info.filter { ($0["kCGWindowOwnerName"] as? String) == "Terminal" }
var chosen: [String: Any]?
if !needle.isEmpty {
    chosen = terminals.first { (($0["kCGWindowName"] as? String) ?? "").lowercased().contains(needle) }
}
if chosen == nil {
    chosen = terminals.first
}
guard let win = chosen, let wid = win["kCGWindowNumber"] as? Int else {
    fputs("no Terminal window\n", stderr)
    exit(3)
}

guard let image = CGWindowListCreateImage(
    .null,
    CGWindowListOption.optionIncludingWindow,
    CGWindowID(wid),
    [.boundsIgnoreFraming, .bestResolution]
) else {
    fputs("CGWindowListCreateImage failed for \(wid)\n", stderr)
    exit(4)
}

let url = URL(fileURLWithPath: dest) as CFURL
guard let destination = CGImageDestinationCreateWithURL(url, UTType.png.identifier as CFString, 1, nil) else {
    fputs("destination create failed\n", stderr)
    exit(5)
}
CGImageDestinationAddImage(destination, image, nil)
guard CGImageDestinationFinalize(destination) else {
    fputs("finalize failed\n", stderr)
    exit(6)
}
print("wrote \(dest) window=\(wid)")
