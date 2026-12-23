import Foundation
import OtohaCore
import Translation

@MainActor
enum CueTranslationCLI {
    struct Request: Decodable {
        let protocolVersion: Int
        let requestId: String
        let source: String
        let sourceLanguage: String
        let targetLanguage: String
        let translationGlossary: String?
    }

    struct Response: Encodable {
        let protocolVersion = HelperProtocol.version
        let requestId: String
        let translation: String
    }

    static func run(arguments: [String], index: Int) async throws {
        guard #available(macOS 26.4, *),
              arguments.indices.contains(index + 1),
              let output = arguments.firstIndex(of: "--subtitle-response-file"),
              arguments.indices.contains(output + 1) else { throw ASSEditError.invalidEdits }
        let inputURL = URL(fileURLWithPath: arguments[index + 1])
        let outputURL = URL(fileURLWithPath: arguments[output + 1])
        let temporaryRoot = FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path + "/"
        for url in [inputURL, outputURL] {
            guard url.lastPathComponent.hasPrefix("otoha-edit-"), url.pathExtension == "json",
                  url.resolvingSymlinksInPath().path.hasPrefix(temporaryRoot) else { throw ASSEditError.invalidEdits }
        }
        guard outputURL.lastPathComponent.hasPrefix("otoha-edit-response-"),
              try inputURL.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? Int.max <= 262144 else {
            throw ASSEditError.invalidEdits
        }
        let request = try JSONDecoder().decode(Request.self, from: Data(contentsOf: inputURL))
        guard request.protocolVersion == HelperProtocol.version, !request.requestId.isEmpty,
              !request.source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw ASSEditError.invalidEdits
        }
        try JobConfiguration.validateLanguages(source: request.sourceLanguage, target: request.targetLanguage)
        let glossary = try TranslationGlossary(request.translationGlossary ?? "")
        let session = TranslationSessionHandle(TranslationSession(
            installedSource: Locale.Language(identifier: request.sourceLanguage),
            target: Locale.Language(identifier: request.targetLanguage), preferredStrategy: .highFidelity))
        let provider = TranslationProvider()
        try await provider.prepare(using: session)
        let translations = try await provider.translate(
            [TranscribedCue(start: 0, end: 1, source: request.source)],
            using: session, cancellationFileURL: nil, emit: { _ in })
        guard let text = translations.first else { throw TranslationAccumulatorError.noResults }
        let result = Response(requestId: request.requestId, translation: glossary.apply(text))
        try JSONEncoder().encode(result).write(to: outputURL, options: .atomic)
    }
}
