import XCTest
@testable import OtohaCore

final class SubtitleStyleTests: XCTestCase {
    private func decodedStyle(_ options: String) throws -> SubtitleStyle {
        let json = """
        {"font":"Arial","scale":1,"color":"#FFFFFF","dimSource":true,\(options)}
        """
        return try JSONDecoder().decode(SubtitleStyle.self, from: Data(json.utf8))
    }

    func testTopBoldStylePreservesEditableDialogueAndTimeline() throws {
        let style = try decodedStyle(#""background":false,"backgroundOpacity":76,"weight":"bold","position":"top","maxLines":1"#)
        let original = try ASSWriter.serialize([
            SubtitleCue(start: 1, end: 4, source: "One, two\n{Three}", translation: "一\n二"),
        ])
        let result = try style.applying(to: original)
        let source = try XCTUnwrap(result.split(separator: "\n").first { $0.hasPrefix("Style: OtohaSource,") })
        let translation = try XCTUnwrap(result.split(separator: "\n").first { $0.hasPrefix("Style: OtohaTranslation,") })
        XCTAssertTrue(source.contains("&H3D000000,&H3D000000,-1,"))
        XCTAssertTrue(translation.contains("&H3D000000,&H3D000000,-1,"))
        XCTAssertTrue(source.hasSuffix(",3,3.5,0,8,96,96,20,1"))
        XCTAssertTrue(translation.hasSuffix(",3,3.5,0,8,96,96,74,1"))
        XCTAssertEqual(try style.applying(to: result), result)
        XCTAssertEqual(try SRTExporter.export(result, mode: .bilingual), try SRTExporter.export(original, mode: .bilingual))
        let restored = try SubtitleStyle().applying(to: result)
        XCTAssertEqual(restored, original)
    }

    func testLegacyAndExplicitBackgroundSettings() throws {
        let input = try ASSWriter.serialize([SubtitleCue(start: 0, end: 1, source: "Hello", translation: "你好")])
        let half = try decodedStyle(#""background":true"#).applying(to: input)
        XCTAssertTrue(half.contains("&H80000000,&H80000000,0,"))
        XCTAssertEqual(try decodedStyle(#""background":false"#).applying(to: input), input)
        XCTAssertEqual(try decodedStyle(#""background":true,"backgroundOpacity":0"#).applying(to: input), input)
        let solid = try decodedStyle(#""backgroundOpacity":100"#).applying(to: input)
        XCTAssertTrue(solid.contains("&H00000000,&H00000000,0,"))
        XCTAssertTrue(solid.contains(",3,3.5,0,2,"))
    }

    func testRejectsInvalidStyleOptions() {
        for option in [#""backgroundOpacity":-1"#, #""backgroundOpacity":101"#, #""backgroundOpacity":1.5"#,
                       #""maxLines":-1"#, #""maxLines":4"#, #""position":"center""#, #""weight":"black""#] {
            XCTAssertThrowsError(try decodedStyle(#""background":false,"# + option).validate(), option)
        }
    }

    func testPlaybackPagesEachLanguageWithinItsOriginalInterval() throws {
        let cue = SubtitleCue(start: 1, end: 6, source: "A\nB\nC\nD\nE", translation: "甲\n乙")
        let input = try ASSWriter.serialize([cue]).replacingOccurrences(of: "\n", with: "\r\n")
        let style = SubtitleStyle(position: .top, maxLines: 2)
        let output = try style.applying(to: input, forPlayback: true)
        XCTAssertTrue(output.contains("WrapStyle: 2\r\n"))
        XCTAssertEqual(output.components(separatedBy: "\r\n").filter { $0.hasPrefix("Dialogue:") }, [
            "Dialogue: 0,0:00:01.00,0:00:02.66,OtohaSource,,0,0,0,,A\\NB",
            "Dialogue: 0,0:00:02.66,0:00:04.33,OtohaSource,,0,0,0,,C\\ND",
            "Dialogue: 0,0:00:04.33,0:00:06.00,OtohaSource,,0,0,0,,E",
            "Dialogue: 0,0:00:01.00,0:00:06.00,OtohaTranslation,,0,0,0,,甲\\N乙",
        ])
        let original = try ASSEditDocument(style.applying(to: input))
        XCTAssertEqual(original.cues.count, 1)
        XCTAssertEqual(original.cues.first?.source, cue.source)
        XCTAssertEqual(original.cues.first?.translation, cue.translation)
    }

    func testPlaybackPagingSkipsWhitespaceOnlyLinesWithoutChangingEditableContent() throws {
        let cue = SubtitleCue(start: 0, end: 4, source: "A B\n \nC", translation: "")
        let input = try ASSWriter.serialize([cue], sourceOnly: true)
        for limit in [1, 2] {
            let style = SubtitleStyle(maxLines: limit)
            let pages = try ASSEditDocument(style.applying(to: input, forPlayback: true)).cues
            XCTAssertEqual(pages.map(\.source), limit == 1 ? ["A B", "C"] : ["A B\nC"])
            XCTAssertEqual(pages.map(\.end), limit == 1 ? [2, 4] : [4])
            XCTAssertEqual(try ASSEditDocument(style.applying(to: input)).cues.first?.source, cue.source)
        }
    }

    func testPlaybackMeasuresOrdinaryEnglishAndKeepsTextOnEveryPage() throws {
        let words = String(repeating: "A very long line of English words to fit into several pages. ", count: 5)
        let input = try ASSWriter.serialize([SubtitleCue(start: 10, end: 30, source: words, translation: "")],
                                            videoWidth: 9, videoHeight: 16, sourceOnly: true)
        for maxLines in 1...3 {
            let output = try SubtitleStyle(weight: .bold, maxLines: maxLines).applying(to: input, forPlayback: true)
            let pages = try ASSEditDocument(output).cues
            XCTAssertGreaterThan(pages.count, 1)
            XCTAssertEqual(pages.first?.start, 10)
            XCTAssertEqual(pages.last?.end, 30)
            XCTAssertTrue(zip(pages, pages.dropFirst()).allSatisfy { $0.end == $1.start })
            XCTAssertTrue(pages.allSatisfy { $0.source.components(separatedBy: "\n").count <= maxLines })
            XCTAssertEqual(pages.map(\.source).joined().replacingOccurrences(of: "\n", with: ""),
                           words.trimmingCharacters(in: .whitespaces))
        }
    }

    func testMediumWeightOverridesOnlyAppearInPlaybackCopies() throws {
        let input = try ASSWriter.serialize([SubtitleCue(start: 0, end: 1, source: "A{B}", translation: "甲")])
        let style = SubtitleStyle(weight: .medium)
        let editable = try style.applying(to: input)
        XCTAssertEqual(try ASSEditDocument(editable).cues.first?.source, "A{B}")
        let displayed = try style.applying(to: input, forPlayback: true)
        XCTAssertTrue(displayed.contains(",,{\\b500}A\\{B\\}"))
        XCTAssertTrue(displayed.contains(",,{\\b500}甲"))
        XCTAssertTrue(displayed.contains("WrapStyle: 1"))
    }

    func testEditingPreservesTopLayoutAndPlaybackAddsMissingWrapStyle() throws {
        let input = try ASSWriter.serialize([SubtitleCue(start: 0, end: 2, source: "A", translation: "甲")])
            .replacingOccurrences(of: "WrapStyle: 1\n", with: "")
        let style = SubtitleStyle(position: .top, maxLines: 1)
        let document = try ASSEditDocument(style.applying(to: input))
        var cues = document.cues
        cues[0].source = "A\nB"
        let edited = try document.replacingCues(cues)
        let first = try XCTUnwrap(edited.split(separator: "\n").first { $0.hasPrefix("Dialogue:") })
        XCTAssertTrue(first.contains(",OtohaSource,"))
        XCTAssertFalse(edited.contains("WrapStyle:"))
        XCTAssertTrue(try style.applying(to: edited, forPlayback: true).contains("WrapStyle: 2\n"))
    }

    func testTooShortToPageKeepsAllContentWithoutZeroLengthEvents() throws {
        let input = try ASSWriter.serialize([SubtitleCue(start: 0, end: 0.01, source: "A\nB\nC", translation: "")],
                                            sourceOnly: true)
        let result = try SubtitleStyle(maxLines: 1).applying(to: input, forPlayback: true)
        let pages = try ASSEditDocument(result).cues
        XCTAssertEqual(pages.count, 1)
        XCTAssertEqual(pages.first?.end, 0.01)
        XCTAssertEqual(pages.first?.source, "A\nB\nC")
    }

    func testExpandedScaleRangeIsAcceptedByGenerationAndRestyling() throws {
        let cues = [SubtitleCue(start: 0, end: 1, source: "Hello", translation: "你好")]
        for (scale, sourceSize, translationSize) in [(0.5, 19, 17), (1.37, 52, 47), (3.0, 114, 102)] {
            let generated = try ASSWriter.serialize(cues, scale: scale)
            XCTAssertTrue(generated.contains("Style: OtohaSource,Arial,\(sourceSize),"))
            XCTAssertTrue(generated.contains("Style: OtohaTranslation,Arial,\(translationSize),"))
            let restyled = try SubtitleStyle(scale: scale).applying(to: ASSWriter.serialize(cues))
            XCTAssertTrue(restyled.contains("Style: OtohaSource,Arial,\(sourceSize),"))
        }
        for scale in [0.49, 3.01, Double.nan] {
            XCTAssertThrowsError(try ASSWriter.serialize(cues, scale: scale))
            XCTAssertThrowsError(try SubtitleStyle(scale: scale).validate())
        }
    }

    func testRestylesExistingSubtitleWithoutChangingTimelineOrOriginal() throws {
        let original = try ASSWriter.serialize([SubtitleCue(start: 1, end: 3, source: "Hello", translation: "你好")])
        let style = SubtitleStyle(font: "Menlo", scale: 1.2, color: "#12ABEF", background: true, dimSource: false)
        let result = try style.applying(to: original)
        XCTAssertTrue(result.contains("Style: OtohaSource,Menlo,46,&H00EFAB12,"))
        XCTAssertTrue(result.contains("Style: OtohaTranslation,Menlo,41,&H00EFAB12,"))
        XCTAssertTrue(result.contains(",3,3.5,0,2,"))
        let cues = try ASSEditDocument(result).cues
        XCTAssertEqual(cues[0].start, 1)
        XCTAssertEqual(cues[0].end, 3)
        XCTAssertEqual(cues[0].source, "Hello")
        XCTAssertEqual(cues[0].translation, "你好")
        XCTAssertTrue(original.contains("Style: OtohaSource,Arial,38,"))
        XCTAssertEqual(try style.applying(to: result), result)
    }

    func testStyleRejectsInvalidValues() {
        for style in [
            SubtitleStyle(font: "Arial,42"), SubtitleStyle(scale: .nan),
            SubtitleStyle(scale: 9), SubtitleStyle(color: "red"),
        ] { XCTAssertThrowsError(try style.validate()) }
    }

    func testLargerFontRewrapsLongTextAndPreservesExplicitBreaks() throws {
        let text = String(repeating: "字幕应该根据实际字体重新换行。", count: 20)
        let original = try ASSWriter.serialize([SubtitleCue(start: 0, end: 2, source: "First\nSecond", translation: text)])
        let result = try SubtitleStyle(font: "Menlo", scale: 1.4).applying(to: original)
        let before = try ASSEditDocument(original).cues[0]
        let after = try ASSEditDocument(result).cues[0]
        XCTAssertEqual(after.source, "First\nSecond")
        XCTAssertEqual(after.translation.replacingOccurrences(of: "\n", with: ""), text)
        XCTAssertGreaterThan(after.translation.components(separatedBy: "\n").count, before.translation.components(separatedBy: "\n").count)
        XCTAssertEqual(after.start, before.start)
        XCTAssertEqual(after.end, before.end)
    }

    func testSourceDimmingAndBackgroundOffUseReadableOutline() throws {
        let input = try ASSWriter.serialize([SubtitleCue(start: 0, end: 1, source: "Source", translation: "Translation")])
        let result = try SubtitleStyle().applying(to: input)
        XCTAssertTrue(result.contains("Style: OtohaSource,Arial,38,&H50FFFFFF,"))
        XCTAssertTrue(result.contains(",1,3.5,1.5,2,"))
    }
}
