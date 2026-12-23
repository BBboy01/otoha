import CryptoKit
import Foundation

public struct TranscriptionCache: Sendable {
    public let directory: URL
    private struct Cue: Codable {
        let start: Double
        let end: Double
        let source: String
    }
    private struct Entry: Codable {
        let version: Int
        let key: String
        let offset: Double
        let cues: [Cue]
    }

    public init(directory: URL) {
        self.directory = directory.deletingLastPathComponent().resolvingSymlinksInPath()
            .appendingPathComponent(directory.lastPathComponent, isDirectory: true)
    }

    public func key(mediaURL: URL, audioStreamIndex: Int, sourceLanguage: String,
                    checkCancellation: @Sendable () throws -> Void = {},
                    onProgress: @Sendable (Double) -> Void = { _ in }) throws -> String {
        let handle = try FileHandle(forReadingFrom: mediaURL)
        defer { try? handle.close() }
        let totalBytes = max(0, (try? mediaURL.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
        var hasher = SHA256()
        var bytesRead = 0
        var lastPercent = -1
        while true {
            try checkCancellation()
            guard let data = try handle.read(upToCount: 1024 * 1024), !data.isEmpty else { break }
            hasher.update(data: data)
            bytesRead += data.count
            if totalBytes > 0 {
                let percent = min(100, bytesRead * 100 / totalBytes)
                if percent != lastPercent {
                    lastPercent = percent
                    onProgress(Double(percent) / 100)
                }
            }
        }
        if lastPercent != 100 { onProgress(1) }
        hasher.update(data: Data("\n1\n\(mediaURL.standardizedFileURL.path)\n\(audioStreamIndex)\n\(sourceLanguage.lowercased())".utf8))
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    public func load(key: String) -> TranscriptionOutput? {
        guard let data = read(key: key), let entry = try? JSONDecoder().decode(Entry.self, from: data),
              entry.version == 1, entry.key == key, entry.offset.isFinite, !entry.cues.isEmpty,
              entry.cues.allSatisfy({ $0.start.isFinite && $0.end.isFinite && $0.end > $0.start && !$0.source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else { return nil }
        return TranscriptionOutput(cues: entry.cues.map { .init(start: $0.start, end: $0.end, source: $0.source) }, sourceTimeOffset: entry.offset)
    }

    func read(key: String) -> Data? {
        guard key.count == 64, key.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
        let url = directory.appendingPathComponent("\(key).json")
        guard url.resolvingSymlinksInPath() == url.standardizedFileURL,
              let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= SRTImporter.maximumBytes,
              let data = try? Data(contentsOf: url) else { return nil }
        return data
    }

    public func save(_ output: TranscriptionOutput, key: String) throws {
        let entry = Entry(version: 1, key: key, offset: output.sourceTimeOffset,
            cues: output.cues.map { Cue(start: $0.start, end: $0.end, source: $0.source) })
        try write(JSONEncoder().encode(entry), key: key)
    }

    func write(_ data: Data, key: String) throws {
        guard key.count == 64, key.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { throw ImportError.outsideLibrary }
        guard directory.resolvingSymlinksInPath().path == directory.standardizedFileURL.path,
              (try? FileManager.default.destinationOfSymbolicLink(atPath: directory.path)) == nil else {
            throw ImportError.outsideLibrary
        }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        guard directory.resolvingSymlinksInPath() == directory.standardizedFileURL else { throw ImportError.outsideLibrary }
        guard data.count <= SRTImporter.maximumBytes else { throw ImportError.invalidEncoding }
        try data.write(to: directory.appendingPathComponent("\(key).json"), options: .atomic)
        try prune()
    }

    private func prune() throws {
        let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey, .isSymbolicLinkKey]
        let entries = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
            .filter { url in
                let name = url.deletingPathExtension().lastPathComponent
                return url.pathExtension == "json" && name.count == 64 && name.allSatisfy { $0.isASCII && $0.isHexDigit }
            }.compactMap { url -> (URL, Int, Date)? in
                guard let values = try? url.resourceValues(forKeys: keys), values.isRegularFile == true,
                      values.isSymbolicLink != true else { return nil }
                return (url, values.fileSize ?? 0, values.contentModificationDate ?? .distantPast)
            }.sorted { $0.2 > $1.2 }
        var retained = 0
        var bytes = 0
        for (url, size, _) in entries {
            if retained < 100 && bytes + size <= 256 * 1024 * 1024 {
                retained += 1
                bytes += size
            } else { try FileManager.default.removeItem(at: url) }
        }
    }
}
