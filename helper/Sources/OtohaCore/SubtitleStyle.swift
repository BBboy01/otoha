import Foundation

public struct SubtitleStyle: Codable, Sendable {
    public enum Weight: String, Codable, Sendable { case regular, medium, bold }
    public enum Position: String, Codable, Sendable { case bottom, top }

    public let font: String
    public let scale: Double
    public let color: String
    public let backgroundOpacity: Int
    public let dimSource: Bool
    public let weight: Weight
    public let position: Position
    public let maxLines: Int

    public init(font: String = "Arial", scale: Double = 1, color: String = "#FFFFFF",
                background: Bool = false, dimSource: Bool = true, backgroundOpacity: Int? = nil,
                weight: Weight = .regular, position: Position = .bottom, maxLines: Int = 0) {
        self.font = font; self.scale = scale; self.color = color
        self.backgroundOpacity = backgroundOpacity ?? (background ? 50 : 0)
        self.dimSource = dimSource
        self.weight = weight; self.position = position; self.maxLines = maxLines
    }

    private enum LegacyKey: String, CodingKey { case background }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        let opacity = try values.decodeIfPresent(Int.self, forKey: .backgroundOpacity)
            ?? (decoder.container(keyedBy: LegacyKey.self).decodeIfPresent(Bool.self, forKey: .background) == true ? 50 : 0)
        self.init(
            font: try values.decode(String.self, forKey: .font),
            scale: try values.decode(Double.self, forKey: .scale),
            color: try values.decode(String.self, forKey: .color),
            dimSource: try values.decode(Bool.self, forKey: .dimSource),
            backgroundOpacity: opacity,
            weight: try values.decodeIfPresent(Weight.self, forKey: .weight) ?? .regular,
            position: try values.decodeIfPresent(Position.self, forKey: .position) ?? .bottom,
            maxLines: try values.decodeIfPresent(Int.self, forKey: .maxLines) ?? 0
        )
    }

    public func validate() throws {
        try ASSWriter.validateFontName(font)
        guard scale.isFinite, (0.5...3).contains(scale) else { throw ASSError.invalidScale }
        guard color.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil else {
            throw ASSError.invalidColor
        }
        guard (0...100).contains(backgroundOpacity) else { throw ASSError.invalidBackgroundOpacity }
        guard (0...3).contains(maxLines) else { throw ASSError.invalidMaxLines }
    }

    public func applying(to content: String, forPlayback: Bool = false) throws -> String {
        try validate()
        let newline = content.contains("\r\n") ? "\r\n" : "\n"
        var lines = content.components(separatedBy: newline)
        var section = "", format: [String] = []
        var wrapStyleLine: Int?
        let rgb = Array(color.dropFirst().uppercased())
        let bgr = String(rgb[4...5] + rgb[2...3] + rgb[0...1])
        let background = backgroundOpacity > 0
        let black = String(format: "&H%02X000000", ((100 - backgroundOpacity) * 255 + 50) / 100)
        var found = Set<String>()
        for (index, line) in lines.enumerated() {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("[") { section = trimmed.lowercased(); continue }
            guard let colon = line.firstIndex(of: ":") else { continue }
            let kind = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            if section == "[script info]", kind == "wrapstyle" { wrapStyleLine = index }
            guard section == "[v4+ styles]" else { continue }
            let body = String(line[line.index(after: colon)...])
            if kind == "format" {
                format = body.components(separatedBy: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
                continue
            }
            guard kind == "style" else { continue }
            var fields = body.components(separatedBy: ",")
            guard fields.count == format.count, Set(format).count == format.count,
                  let nameIndex = format.firstIndex(of: "name") else { throw ASSEditError.invalidDocument }
            let name = fields[nameIndex].trimmingCharacters(in: .whitespaces)
            guard ["OtohaSource", "OtohaTranslation"].contains(name) else { continue }
            let source = name == "OtohaSource"
            let updates = [
                "fontname": font, "fontsize": String(Int(((source ? 38.0 : 34.0) * scale).rounded())),
                "primarycolour": "&H\(source && dimSource ? "50" : "00")\(bgr)",
                "bold": weight == .bold ? "-1" : "0",
                "outlinecolour": background ? black : "&H00000000",
                "backcolour": background ? black : "&H80000000", "borderstyle": background ? "3" : "1",
                "outline": "3.5", "shadow": background ? "0" : "1.5",
                "alignment": position == .top ? "8" : "2",
                "marginv": source == (position == .top) ? "20" : "74",
            ]
            for (key, value) in updates {
                guard let field = format.firstIndex(of: key) else { throw ASSEditError.invalidDocument }
                fields[field] = value
            }
            lines[index] = String(line[...colon]) + fields.joined(separator: ",")
            found.insert(name)
        }
        guard found.count == 2 else { throw ASSEditError.invalidDocument }
        if forPlayback, maxLines > 0 {
            if let wrapStyleLine {
                lines[wrapStyleLine] = "WrapStyle: 2"
            } else if let info = lines.firstIndex(where: { $0.trimmingCharacters(in: .whitespaces).lowercased() == "[script info]" }) {
                lines.insert("WrapStyle: 2", at: info + 1)
            }
        }
        let document = try ASSEditDocument(lines.joined(separator: newline))
        return try document.styledEvents(style: self, forPlayback: forPlayback)
    }
}
