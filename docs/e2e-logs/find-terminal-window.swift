import Cocoa

let needle = CommandLine.arguments.count >= 2 ? CommandLine.arguments[1].lowercased() : ""
let opts = CGWindowListOption(arrayLiteral: .optionOnScreenOnly, .excludeDesktopElements)
guard let info = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else {
    fputs("no window list\n", stderr)
    exit(1)
}

func isTerminalOwner(_ owner: String) -> Bool {
    let lowered = owner.lowercased()
    return owner == "终端" || lowered == "terminal" || lowered.contains("iterm")
}

struct Cand { let wid: Int; let score: Int; let h: Double; let name: String }
var cands: [Cand] = []
for w in info {
    let owner = (w["kCGWindowOwnerName"] as? String) ?? ""
    guard isTerminalOwner(owner), let wid = w["kCGWindowNumber"] as? Int else { continue }
    let name = (w["kCGWindowName"] as? String) ?? ""
    let b = w["kCGWindowBounds"] as? [String: Any]
    let h = (b?["Height"] as? NSNumber)?.doubleValue ?? 0
    if h < 120 { continue }
    var score = 0
    let lower = name.lowercased()
    if !needle.isEmpty && lower.contains(needle) { score += 100 }
    if lower.contains("codex e2e") { score += 50 }
    if lower.contains("cursor-") { score += 20 }
    score += Int(min(h, 2000) / 10)
    cands.append(Cand(wid: wid, score: score, h: h, name: name))
}
cands.sort { $0.score > $1.score }
guard let best = cands.first else {
    fputs("no Terminal window\n", stderr)
    exit(2)
}
FileHandle.standardError.write(Data("picked id=\(best.wid) score=\(best.score) name=\(best.name)\n".utf8))
print(best.wid)
