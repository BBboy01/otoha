import Foundation
import XCTest
@testable import OtohaCore

final class GenerationCheckpointTests: XCTestCase {
    private let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private let cues = [
        TranscribedCue(start: 1, end: 2, source: "First"),
        TranscribedCue(start: 61, end: 62.5, source: "Second"),
        TranscribedCue(start: 63, end: 64, source: "Last")
    ]

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
        super.tearDown()
    }

    private func job(target: String = "ja", force: Bool = false) -> JobConfiguration {
        JobConfiguration(mediaURL: root.appendingPathComponent("video.mp4"), ffmpegPath: "/usr/bin/true",
                         audioStreamIndex: 1, sourceLanguage: "en", targetLanguage: target,
                         outputDirectory: root.appendingPathComponent("output"), forceTranscription: force)
    }

    func testSpeechResumeUsesLastFinalTimeAndIsolatedMedia() throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("media".utf8).write(to: job().mediaURL)
        let media = try TranscriptionMediaSnapshot(job().mediaURL)
        let cache = TranscriptionCache(directory: root.appendingPathComponent("cache"))
        let initial = SpeechCheckpoint(cache: cache, mediaKey: "first", media: media, force: false)
        try initial.save(Array(cues.prefix(2)))
        let loaded = SpeechCheckpoint(cache: cache, mediaKey: "first", media: media, force: false)
        XCTAssertEqual(loaded.prefix, Array(cues.prefix(2)))
        XCTAssertEqual(loaded.resumeTime, 62.5)
        XCTAssertTrue(SpeechCheckpoint(cache: cache, mediaKey: "other", media: media, force: false).prefix.isEmpty)
        XCTAssertTrue(SpeechCheckpoint(cache: cache, mediaKey: "first", media: media, force: true).prefix.isEmpty)
        let args = FFmpegCommand.arguments(configuration: job(), outputURL: root, resumeTime: loaded.resumeTime)
        XCTAssertTrue(args.contains("aresample=16000,atrim=start_sample=1000000,asetpts=N/SR/TB"))
        let format = AudioFormatSpecification(sampleRate: 24000, channelCount: 1, codec: "pcm_s16le")
        let custom = FFmpegCommand.arguments(configuration: job(), outputURL: root, audioFormat: format, resumeTime: 1.125)
        XCTAssertTrue(custom.contains("aresample=24000,atrim=start_sample=27000,asetpts=N/SR/TB"))
    }

    func testReplacedMediaCannotWriteUnderOriginalCheckpointKey() async throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let configuration = job()
        let original = Data("original".utf8)
        try original.write(to: configuration.mediaURL)
        let cache = TranscriptionCache(directory: root.appendingPathComponent(".TranscriptionCache"))
        let key = try cache.key(mediaURL: configuration.mediaURL, audioStreamIndex: configuration.audioStreamIndex,
                                sourceLanguage: configuration.sourceLanguage)
        let runner = SubtitleJobRunner(dependencies: .init(prepareTranslation: {}, resumeTranscription: { checkpoint in
            try Data("replaced".utf8).write(to: configuration.mediaURL, options: .atomic)
            XCTAssertThrowsError(try checkpoint.save([TranscribedCue(start: 61, end: 62.5, source: "Wrong media")])) {
                XCTAssertEqual($0 as? JobConfigurationError, .mediaNotReadable)
            }
            throw CancellationError()
        }, translate: { _ in XCTFail("Interrupted job must not translate"); return [] }))
        do {
            _ = try await runner.run(configuration: configuration,
                                     cancellation: JobCancellationToken(cancellationFileURL: root.appendingPathComponent("cancel")))
            XCTFail("Interrupted job must not publish")
        } catch is CancellationError {}

        try original.write(to: configuration.mediaURL, options: .atomic)
        let restored = try TranscriptionMediaSnapshot(configuration.mediaURL)
        XCTAssertTrue(SpeechCheckpoint(cache: cache, mediaKey: key, media: restored, force: false).prefix.isEmpty)
    }

    func testOnlyUnchangedCompletedTranslationsResume() throws {
        var partial = TranslationCheckpoint(configuration: job(), cues: cues)
        try partial.save(["最初", "二番目", nil])
        let changed = TranscribedCue(start: 1, end: 2, source: "Edited")
        let resumed = TranslationCheckpoint(configuration: job(), cues: [changed, cues[2], cues[1]])
        XCTAssertEqual(resumed.translations, [nil, nil, "二番目"])
        for other in [job(target: "fr"), job(force: true)] {
            XCTAssertEqual(TranslationCheckpoint(configuration: other, cues: cues).translations, [nil, nil, nil])
        }
        XCTAssertThrowsError(try partial.save(["short"]))
    }

    func testDuplicateCueValuesKeepSeparateTranslationsAcrossReordering() throws {
        let duplicate = TranscribedCue(start: 1, end: 2, source: "Repeat")
        let other = TranscribedCue(start: 3, end: 4, source: "Other")
        var checkpoint = TranslationCheckpoint(configuration: job(), cues: [duplicate, other, duplicate])
        try checkpoint.save(["First translation", "Other translation", "Second translation"])

        let resumed = TranslationCheckpoint(configuration: job(), cues: [other, duplicate, duplicate])
        XCTAssertEqual(resumed.translations, ["Other translation", "First translation", "Second translation"])
    }

    func testLargeTranslationCheckpointResumesAfterRepeatedBatchSaves() throws {
        let cues = (0..<5_120).map { index in
            TranscribedCue(start: Double(index), end: Double(index) + 0.8,
                           source: "Subtitle cue number \(index)")
        }
        var checkpoint = TranslationCheckpoint(configuration: job(), cues: cues)
        var translations = Array<String?>(repeating: nil, count: cues.count)
        for start in stride(from: 0, to: cues.count, by: 64) {
            for index in start..<min(start + 64, cues.count) {
                translations[index] = "译文 \(index)"
            }
            try checkpoint.save(translations)
        }

        let resumed = TranslationCheckpoint(configuration: job(), cues: cues)
        XCTAssertEqual(resumed.translations, translations)
    }

    func testCorruptCheckpointDoesNotBlockNewJob() throws {
        var partial = TranslationCheckpoint(configuration: job(), cues: cues)
        try partial.save(["最初", " ", nil])
        XCTAssertEqual(TranslationCheckpoint(configuration: job(), cues: cues).translations, ["最初", nil, nil])
        let folder = root.appendingPathComponent(".TranscriptionCache")
        let entry = try XCTUnwrap(FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil).first)
        try Data("invalid".utf8).write(to: entry)
        XCTAssertEqual(TranslationCheckpoint(configuration: job(), cues: cues).translations, [nil, nil, nil])
    }
}
