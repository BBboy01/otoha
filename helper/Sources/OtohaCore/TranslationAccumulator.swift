import Foundation

public struct TranslationAccumulator: Sendable {
    public private(set) var translations: [String?]
    public private(set) var completedCount = 0

    public init(count: Int) throws {
        guard count > 0 else { throw TranslationAccumulatorError.noResults }
        translations = Array(repeating: nil, count: count)
    }

    public var progress: Double {
        Double(completedCount) / Double(translations.count)
    }

    public mutating func record(
        clientIdentifier: String?,
        targetText: String,
        batchRange: Range<Int>
    ) throws {
        guard let clientIdentifier,
              let index = Int(clientIdentifier),
              translations.indices.contains(index),
              batchRange.contains(index) else {
            throw TranslationAccumulatorError.invalidResponse
        }
        if translations[index] == nil { completedCount += 1 }
        translations[index] = targetText
    }

    public func finish() throws -> [String] {
        let values = translations.compactMap { $0 }
        guard values.count == translations.count,
              values.allSatisfy({ !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else {
            throw TranslationAccumulatorError.incompleteTranslation
        }
        return values
    }
}

public enum TranslationAccumulatorError: Error, Equatable, LocalizedError {
    case noResults
    case invalidResponse
    case incompleteTranslation

    public var errorDescription: String? {
        switch self {
        case .noResults: "没有可供翻译的语音内容。"
        case .invalidResponse: "Apple 翻译返回了无法匹配的字幕标识。"
        case .incompleteTranslation: "翻译没有完成所有字幕。"
        }
    }
}

public struct TranslationProgressGate: Sendable {
    private var lastPercent: Int?

    public init() {}

    public mutating func shouldEmit(_ progress: Double) -> Bool {
        guard progress.isFinite else { return false }
        let percent = min(100, max(0, Int(progress * 100)))
        guard percent > 0 || progress >= 1 else { return false }
        guard percent != lastPercent else { return false }
        lastPercent = percent
        return true
    }
}
