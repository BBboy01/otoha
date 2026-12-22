import AVFoundation
import CoreMedia
import Foundation
import OtohaCore
import Speech

struct PreparedSpeechTranscriber {
    let transcriber: SpeechTranscriber
    let analyzerFormat: AVAudioFormat
    let ffmpegFormat: AudioFormatSpecification
}

enum SpeechTranscriptionError: Error, LocalizedError {
    case unsupportedLanguage(String)
    case noAudio
    case noSpeech
    case missingAudioFormat

    var errorDescription: String? {
        switch self {
        case let .unsupportedLanguage(language): "这台 Mac 不支持用 \(language) 转录语音。"
        case .noAudio: "所选音轨没有可用音频。"
        case .noSpeech: "所选音轨中没有识别到语音。"
        case .missingAudioFormat: "已安装的语音模型没有兼容的音频格式。"
        }
    }
}

enum SpeechTranscriptionService {
    static func prepare(
        sourceLanguage: String,
        cancellationFileURL: URL,
        emit: @escaping @Sendable (HelperEvent) -> Void
    ) async throws -> PreparedSpeechTranscriber {
        try checkCancellation(cancellationFileURL)
        let transcriber = try await supportedTranscriber(sourceLanguage: sourceLanguage)
        try checkCancellation(cancellationFileURL)
        if let installationRequest = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try checkCancellation(cancellationFileURL)
            let progressTask = Task {
                while !Task.isCancelled {
                    let fraction = installationRequest.progress.fractionCompleted
                    let progress = fraction.isFinite ? min(max(fraction, 0), 1) : nil
                    emit(.phase(.preparingLanguageResources, message: "正在下载语音模型", progress: progress))
                    try? await Task.sleep(for: .milliseconds(250))
                }
            }
            defer { progressTask.cancel() }
            try await withTaskCancellationHandler {
                try await installationRequest.downloadAndInstall()
            } onCancel: {
                installationRequest.progress.cancel()
            }
            try checkCancellation(cancellationFileURL)
        }
        let preferredFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
        guard let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(
            compatibleWith: [transcriber],
            considering: preferredFormat
        ) else {
            throw SpeechTranscriptionError.missingAudioFormat
        }
        try checkCancellation(cancellationFileURL)
        return PreparedSpeechTranscriber(
            transcriber: transcriber,
            analyzerFormat: analyzerFormat,
            ffmpegFormat: try AudioFormatSpecification(analyzerFormat: analyzerFormat)
        )
    }

    static func transcribe(
        audioURL: URL,
        using prepared: PreparedSpeechTranscriber,
        checkpoint: SpeechCheckpoint,
        cancellationFileURL: URL,
        emit: @Sendable (HelperEvent) -> Void
    ) async throws -> [TranscribedCue] {
        try checkpoint.validateMedia()
        let transcriber = prepared.transcriber
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        let audioFile = try AVAudioFile(forReading: audioURL)
        emit(.phase(.transcribing, message: checkpoint.prefix.isEmpty
            ? "正在使用本机转录语音" : "继续转录，已恢复 \(checkpoint.prefix.count) 句"))

        let resultsTask = Task { () throws -> [TranscribedCue] in
            var cues = checkpoint.prefix
            var savedThrough = checkpoint.resumeTime
            for try await result in transcriber.results {
                guard result.isFinal else { continue }
                // Keep the newest result for replay so a resume always includes speech.
                if let last = cues.last, last.end - savedThrough >= 60 {
                    try? checkpoint.save(cues)
                    savedThrough = last.end
                }
                let start = CMTimeGetSeconds(result.range.start)
                let end = CMTimeGetSeconds(CMTimeRangeGetEnd(result.range))
                let tokens = result.text.runs.map { run in
                    let timeRange: CMTimeRange? = run[AttributeScopes.SpeechAttributes.TimeRangeAttribute.self]
                    return TimedTranscriptToken(
                        text: String(result.text[run.range].characters),
                        start: timeRange.map { CMTimeGetSeconds($0.start) },
                        end: timeRange.map { CMTimeGetSeconds(CMTimeRangeGetEnd($0)) }
                    )
                }
                cues.append(contentsOf: TimedTranscriptCueBuilder.build(tokens: tokens, fallbackStart: start, fallbackEnd: end).map {
                    TranscribedCue(start: checkpoint.resumeTime + $0.start,
                                   end: checkpoint.resumeTime + $0.end, source: $0.text)
                })
            }
            return cues
        }

        do {
            try await withTaskCancellationHandler {
                try checkCancellation(cancellationFileURL)
                guard let lastSampleTime = try await analyzer.analyzeSequence(from: audioFile) else {
                    throw SpeechTranscriptionError.noAudio
                }
                try checkCancellation(cancellationFileURL)
                try await analyzer.finalizeAndFinish(through: lastSampleTime)
            } onCancel: {
                Task { await analyzer.cancelAndFinishNow() }
            }
            let cues = try await resultsTask.value
            guard cues.count > checkpoint.prefix.count else { throw SpeechTranscriptionError.noSpeech }
            return cues
        } catch {
            await analyzer.cancelAndFinishNow()
            resultsTask.cancel()
            throw error
        }
    }

    private static func checkCancellation(_ url: URL) throws {
        if Task.isCancelled || FileManager.default.fileExists(atPath: url.path) {
            throw CancellationError()
        }
    }

    static func languageAvailability(sourceLanguage: String) async -> LanguageResourceStatus {
        guard let transcriber = try? await supportedTranscriber(sourceLanguage: sourceLanguage) else {
            return .unsupported
        }
        switch await AssetInventory.status(forModules: [transcriber]) {
        case .installed: return .installed
        case .downloading: return .downloading
        case .supported: return .supported
        case .unsupported: return .unsupported
        @unknown default: return .unsupported
        }
    }

    private static func supportedTranscriber(sourceLanguage: String) async throws -> SpeechTranscriber {
        guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: sourceLanguage)) else {
            throw SpeechTranscriptionError.unsupportedLanguage(sourceLanguage)
        }
        return SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
    }
}

private extension AudioFormatSpecification {
    init(analyzerFormat: AVAudioFormat) throws {
        let codec: String
        switch analyzerFormat.commonFormat {
        case .pcmFormatInt16: codec = "pcm_s16le"
        case .pcmFormatInt32: codec = "pcm_s32le"
        case .pcmFormatFloat32: codec = "pcm_f32le"
        case .pcmFormatFloat64: codec = "pcm_f64le"
        case .otherFormat: throw SpeechTranscriptionError.missingAudioFormat
        @unknown default: throw SpeechTranscriptionError.missingAudioFormat
        }
        self.init(
            sampleRate: Int(analyzerFormat.sampleRate.rounded()),
            channelCount: Int(analyzerFormat.channelCount),
            codec: codec
        )
    }
}
