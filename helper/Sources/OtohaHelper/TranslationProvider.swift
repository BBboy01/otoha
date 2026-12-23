import Foundation
import OtohaCore
import Translation

@MainActor
struct TranslationProvider {
    func prepare(using session: TranslationSessionHandle) async throws {
        do {
            try await session.value.prepareTranslation()
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw TranslationProviderError.failed(error.localizedDescription)
        }
    }

    func translate(
        _ cues: [TranscribedCue],
        using session: TranslationSessionHandle,
        configuration: JobConfiguration? = nil,
        cancellationFileURL: URL?,
        emit: @escaping @Sendable (HelperEvent) -> Void
    ) async throws -> [String] {
        var translated = try TranslationAccumulator(count: cues.count)
        var progressGate = TranslationProgressGate()
        let batchSize = 64
        var checkpoint = configuration.map { TranslationCheckpoint(configuration: $0, cues: cues) }
        if let checkpoint {
            for (index, text) in checkpoint.translations.enumerated() {
                guard let text else { continue }
                try translated.record(clientIdentifier: String(index), targetText: text, batchRange: cues.indices)
            }
            if translated.completedCount > 0, progressGate.shouldEmit(translated.progress) {
                emit(.phase(.translating, message: "已复用 \(translated.completedCount) 句译文", progress: translated.progress))
            }
        }

        do {
            for start in stride(from: 0, to: cues.count, by: batchSize) {
                if let cancellationFileURL { try checkCancellation(cancellationFileURL) }
                let end = min(start + batchSize, cues.count)
                let requests = (start..<end).filter { translated.translations[$0] == nil }.map { index in
                    TranslationSession.Request(sourceText: cues[index].source, clientIdentifier: String(index))
                }
                if requests.isEmpty { continue }
                for try await response in session.value.translate(batch: requests) {
                    if let cancellationFileURL { try checkCancellation(cancellationFileURL) }
                    try translated.record(
                        clientIdentifier: response.clientIdentifier,
                        targetText: response.targetText,
                        batchRange: start..<end
                    )
                    if progressGate.shouldEmit(translated.progress) {
                        emit(.phase(.translating, message: "正在翻译字幕", progress: translated.progress))
                    }
                }
                try? checkpoint?.save(translated.translations)
            }
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw TranslationProviderError.failed(error.localizedDescription)
        }

        return try translated.finish()
    }

    private func checkCancellation(_ url: URL) throws {
        if FileManager.default.fileExists(atPath: url.path) { throw CancellationError() }
    }
}

enum TranslationProviderError: Error, LocalizedError {
    case failed(String)

    var errorDescription: String? {
        switch self {
        case let .failed(reason): "Apple 翻译失败：\(reason)"
        }
    }
}

final class TranslationSessionHandle: @unchecked Sendable {
    let value: TranslationSession

    init(_ value: TranslationSession) {
        self.value = value
    }
}
