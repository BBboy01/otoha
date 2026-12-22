import Foundation

public struct TranslationGlossary: Sendable {
    public struct Invalid: LocalizedError {
        public var errorDescription: String? { "请检查译文术语表，确保每行都是不重复的「原译文 = 首选译文」。" }
    }
    private let pattern: NSRegularExpression?
    private let terms: [String: String]

    public init(_ text: String) throws {
        guard text.utf16.count <= 8192 else { throw Invalid() }
        var terms = [String: String]()
        for line in text.split(whereSeparator: \.isNewline) {
            if line.trimmingCharacters(in: .whitespaces).isEmpty { continue }
            let parts = line.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
                .map { $0.trimmingCharacters(in: .whitespaces) }
            guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty,
                  terms[parts[0]] == nil, parts[1].utf16.count <= 128 else { throw Invalid() }
            terms[parts[0]] = parts[1]
        }
        self.terms = terms
        let keys = terms.keys.sorted { $0.utf16.count > $1.utf16.count }
        pattern = keys.isEmpty ? nil : try NSRegularExpression(
            pattern: keys.map(NSRegularExpression.escapedPattern(for:)).joined(separator: "|"))
    }

    public func apply(_ text: String) -> String {
        guard let pattern else { return text }
        let original = text as NSString
        let result = NSMutableString(string: text)
        for match in pattern.matches(in: text, range: NSRange(location: 0, length: original.length)).reversed() {
            if let term = terms[original.substring(with: match.range)] {
                result.replaceCharacters(in: match.range, with: term)
            }
        }
        return result as String
    }
}
