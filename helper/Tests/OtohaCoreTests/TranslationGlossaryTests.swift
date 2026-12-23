import Testing
import OtohaCore

@Test func translationGlossaryIsLiteralLongestFirstAndNonRecursive() throws {
    let glossary = try TranslationGlossary("轻 = 清\n轻流 = Qingflow\nQingflow = QF\na.b = ab")
    #expect(glossary.apply("轻流 轻 Qingflow a.b axb") == "Qingflow 清 QF ab axb")
    #expect(try TranslationGlossary("").apply("原样") == "原样")
    #expect(throws: TranslationGlossary.Invalid.self) { try TranslationGlossary("a=b\na=c") }
    #expect(throws: TranslationGlossary.Invalid.self) { try TranslationGlossary("a = ") }
}
