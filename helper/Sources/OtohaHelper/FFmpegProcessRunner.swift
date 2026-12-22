import Foundation
import OtohaCore

struct FFmpegProcessRunner {
    func extract(
        configuration: JobConfiguration,
        outputURL: URL,
        cancellationFileURL: URL,
        audioFormat: AudioFormatSpecification,
        resumeTime: Double,
        emit: @escaping @Sendable (HelperEvent) -> Void
    ) async throws -> Double {
        try await FFmpegExtractor.extract(
            configuration: configuration,
            outputURL: outputURL,
            cancellationFileURL: cancellationFileURL,
            audioFormat: audioFormat,
            resumeTime: resumeTime,
            emit: emit
        )
    }
}
