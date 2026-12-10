import SwiftUI

/// Where something came from in the browser: "mail.google.com · Email style · Message Body".
/// Click opens the page; hovering shows its title.
struct WebSourceChip: View {
    let source: WebSource
    /// Site only, for tight spots like note cards.
    var compact = false
    @LocalState private var hover = false
    @ObservedObject private var icons = SiteIcons.shared

    var body: some View {
        Button { if let u = source.link { NSWorkspace.shared.open(u) } } label: {
            HStack(spacing: 6) {
                siteIcon
                Text(compact ? source.site : Self.label(source)).lineLimit(1).truncationMode(.middle)
                if !compact, source.usedContext == true { Icon("sparkle", 11).help("The page was used for context") }
            }
            .font(Theme.sans(12, .medium)).foregroundStyle(hover ? Theme.ink : Theme.muted)
            // The icon's square edge reads as closer than the text's side bearing: one point less on its side.
            .padding(.leading, 6).padding(.trailing, 8).frame(height: 22)
            .background(RoundedRectangle(cornerRadius: Theme.Radius.xs).fill(Theme.button))
        }
        .buttonStyle(.press).pointer().onHover { hover = $0 }
        .help(source.title.isEmpty ? source.url : "\(source.title)\n\(source.url)")
        .fixedSize()
    }

    /// The site's own icon when Rattle has one, else the globe; both in the same 14pt box so the text lines up.
    @ViewBuilder private var siteIcon: some View {
        if let image = icons.icon(for: source.url) {
            Image(nsImage: image).resizable().interpolation(.high).aspectRatio(contentMode: .fit)
                .frame(width: 14, height: 14).clipShape(RoundedRectangle(cornerRadius: 3))
        } else {
            Icon("globe", 13).frame(width: 14, height: 14)
        }
    }

    static func label(_ s: WebSource) -> String {
        var bits = [s.site]
        if let st = s.styleTitle { bits.append("\(st) style") }
        if let f = s.field?.trimmingCharacters(in: .whitespaces), !f.isEmpty { bits.append(f) }
        return bits.joined(separator: " · ")
    }
}

extension Meeting {
    /// The call app a browser-recorded meeting came from, as a web source.
    var webSource: WebSource? {
        guard let s = sourceURL, let host = URL(string: s)?.host?.lowercased() else { return nil }
        return WebSource(url: s, title: title, site: Self.platform(host: host) ?? host)
    }

    static func platform(host: String) -> String? {
        if host == "meet.google.com" { return "Google Meet" }
        if host == "zoom.us" || host.hasSuffix(".zoom.us") { return "Zoom" }
        if host.hasPrefix("teams.") && (host.hasSuffix("microsoft.com") || host.hasSuffix("live.com")) { return "Microsoft Teams" }
        return nil
    }
}
