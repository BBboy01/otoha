import Testing
import OtohaCore

@Test func translationGlossaryIsLiteralLongestFirstAndNonRecursive() throws {
    let glossary = try TranslationGlossary("车 = 车辆\n车站 = Station\nStation = 站点\na.b = ab")
    #expect(glossary.apply("车站 车 Station a.b axb") == "Station 车辆 站点 ab axb")
    #expect(try TranslationGlossary("").apply("原样") == "原样")
    #expect(throws: TranslationGlossary.Invalid.self) { try TranslationGlossary("a=b\na=c") }
    #expect(throws: TranslationGlossary.Invalid.self) { try TranslationGlossary("a = ") }
}
