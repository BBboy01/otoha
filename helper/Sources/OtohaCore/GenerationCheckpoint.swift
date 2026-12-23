import CryptoKit
import Foundation

private func checkpointKey(_ fields: [String]) -> String {
    SHA256.hash(data: Data(fields.joined(separator: "\0").utf8))
        .map { String(format: "%02x", $0) }.joined()
}

struct TranscriptionMediaSnapshot: Equatable, Sendable {
    private let path: String
    private let size: Int?
    private let modified: Date?
    private let identifier: String

    init(_ url: URL) throws {
        path = url.path
        let values = try url.resourceValues(
            forKeys: [.fileSizeKey, .contentModificationDateKey, .fileResourceIdentifierKey])
        size = values.fileSize
        modified = values.contentModificationDate
        identifier = String(describing: values.fileResourceIdentifier)
    }

    func validate() throws {
        guard try Self(URL(fileURLWithPath: path)) == self else { throw JobConfigurationError.mediaNotReadable }
    }
}

public struct SpeechCheckpoint: Sendable {
    private let cache: TranscriptionCache
    private let key: String
    private let media: TranscriptionMediaSnapshot
    public let prefix: [TranscribedCue]
    public let resumeTime: Double

    init(cache: TranscriptionCache, mediaKey: String, media: TranscriptionMediaSnapshot, force: Bool) {
        self.cache = cache
        self.media = media
        key = checkpointKey(["speech-v1", mediaKey])
        if !force, let partial = cache.load(key: key), let last = partial.cues.last,
           partial.sourceTimeOffset == last.end, last.end > 0,
           partial.cues.allSatisfy({ $0.start >= 0 && $0.end <= last.end }) {
            prefix = partial.cues
            resumeTime = last.end
        } else {
            prefix = []
            resumeTime = 0
        }
    }

    public func validateMedia() throws {
        try media.validate()
    }

    public func save(_ cues: [TranscribedCue]) throws {
        guard let last = cues.last else { return }
        try validateMedia()
        try cache.save(.init(cues: cues, sourceTimeOffset: last.end), key: key)
    }
}

public struct TranslationCheckpoint: Sendable {
    private struct Entry: Codable {
        let key: String
        let cues: [TranscribedCue]
        let translations: [String?]
    }

    private let cache: TranscriptionCache
    private let key: String
    private let cues: [TranscribedCue]
    public private(set) var translations: [String?]

    public init(configuration: JobConfiguration, cues: [TranscribedCue]) {
        self.cues = cues
        cache = TranscriptionCache(directory: configuration.outputDirectory.deletingLastPathComponent()
            .appendingPathComponent(".TranscriptionCache", isDirectory: true))
        key = checkpointKey(["translation-v1", configuration.mediaURL.standardizedFileURL.path,
            String(configuration.audioStreamIndex), configuration.sourceLanguage, configuration.targetLanguage,
            configuration.inputSubtitleURL?.path ?? ""])
        translations = Array(repeating: nil, count: cues.count)
        guard !configuration.forceTranscription, let data = cache.read(key: key),
              let entry = try? JSONDecoder().decode(Entry.self, from: data),
              entry.key == key, entry.cues.count == entry.translations.count else { return }
        var saved: [TranscribedCue: [String?]] = [:]
        for (cue, text) in zip(entry.cues, entry.translations) {
            let translation = text.flatMap {
                $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0
            }
            saved[cue, default: []].append(translation)
        }
        var occurrences: [TranscribedCue: Int] = [:]
        translations = cues.map { cue in
            let occurrence = occurrences[cue, default: 0]
            occurrences[cue] = occurrence + 1
            guard let matches = saved[cue], matches.indices.contains(occurrence) else { return nil }
            return matches[occurrence]
        }
    }

    public mutating func save(_ values: [String?]) throws {
        guard values.count == cues.count else { throw TranslationAccumulatorError.incompleteTranslation }
        translations = values
        let entry = Entry(key: key, cues: cues, translations: values)
        try cache.write(JSONEncoder().encode(entry), key: key)
    }
}
