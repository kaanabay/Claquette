import { describe, expect, it } from "vitest";
import { describeActivity } from "./describe";

describe("describeActivity", () => {
  it("renders suggestions with and without a recipient", () => {
    expect(describeActivity("entry.suggested", { title: "Dune", recipientName: "Ayşe" })).toBe("Ayşe için “Dune” önerdi");
    expect(describeActivity("entry.suggested", { title: "Dune", recipientName: null })).toBe("gruba “Dune” önerdi");
    expect(describeActivity("entry.suggested", { title: "Dune", pool: true })).toBe("havuza “Dune” ekledi");
  });

  it("distinguishes automatic and manual state changes", () => {
    expect(describeActivity("entry.state_changed", { title: "Dune", to: "Tamamlandı", automatic: true }, false)).toBe(
      "“Dune” herkes bitirdiği için «Tamamlandı» oldu",
    );
    expect(describeActivity("entry.state_changed", { title: "Dune", to: "Kabul Edildi" })).toBe(
      "“Dune” ögesini «Kabul Edildi» olarak işaretledi",
    );
    expect(
      describeActivity("entry.state_changed", { title: "Dune", to: "Kabul Edildi", automatic: true, reopened: true }, false),
    ).toBe("“Dune” yeniden «Kabul Edildi» oldu");
  });

  it("says when the person a suggestion was put to answers it", () => {
    expect(describeActivity("entry.state_changed", { title: "Dune", to: "Kabul Edildi", answer: "accept" })).toBe("“Dune” önerisini kabul etti");
    expect(describeActivity("entry.state_changed", { title: "Dune", to: "Reddedildi", answer: "reject" })).toBe("“Dune” önerisini reddetti");
  });

  it("phrases pool draws by who triggered them", () => {
    expect(describeActivity("entry.selected", { title: "Dune", method: "votes" }, false)).toBe("“Dune” havuzdan seçildi");
    expect(describeActivity("entry.selected", { title: "Dune", method: "votes" }, true)).toBe("havuzdan “Dune” ögesini çekti");
  });

  it("names the round for planned and moved items", () => {
    expect(describeActivity("entry.planned", { title: "Stalker", round: "Kasım 2026" })).toBe(
      "“Stalker” ögesini «Kasım 2026» turuna ekledi",
    );
    expect(describeActivity("entry.planned", { title: "Stalker", round: "Kasım 2026", accepted: true })).toBe(
      "“Stalker” önerisini kabul edip «Kasım 2026» turuna ekledi",
    );
    expect(describeActivity("entry.moved", { title: "Stalker", round: "Aralık 2026" })).toBe(
      "“Stalker” ögesini «Aralık 2026» turuna taşıdı",
    );
    expect(describeActivity("entry.unplanned", { title: "Stalker" })).toBe("“Stalker” ögesini plandan çıkarıp önerilere aldı");
  });

  it("describes settings and member changes", () => {
    expect(describeActivity("group.updated", { name: "Pazar Sineması", renamedFrom: "Sinema" })).toBe("grubun adını “Pazar Sineması” yaptı");
    expect(describeActivity("group.updated", { name: "Pazar Sineması", renamedFrom: null })).toBe("grubun bilgilerini güncelledi");
    expect(describeActivity("member.role_changed", { name: "Ayşe Yılmaz", role: "admin" })).toBe("Ayşe Yılmaz adlı üyeyi yönetici yaptı");
    expect(describeActivity("member.role_changed", { name: "Ayşe Yılmaz", role: "member" })).toBe(
      "Ayşe Yılmaz adlı üyenin yöneticiliğini kaldırdı",
    );
    expect(describeActivity("member.removed", { name: "Deniz" })).toBe("Deniz adlı üyeyi gruptan çıkardı");
    expect(describeActivity("challenge.updated", { title: "Auteur Sineması", fields: ["başlık", "kural ayarları"] })).toBe(
      "“Auteur Sineması” listesinin ayarlarını değiştirdi (başlık, kural ayarları)",
    );
  });

  it("says who had finished an item put into a round that was over", () => {
    expect(describeActivity("entry.planned", { title: "Persona", round: "Mart 2026", finished: "all" })).toBe(
      "“Persona” ögesini «Mart 2026» turuna ekledi · herkes bitirmişti",
    );
    expect(describeActivity("entry.moved", { title: "Persona", round: "Mart 2026", finished: "me" })).toBe(
      "“Persona” ögesini «Mart 2026» turuna taşıdı · kendisi bitirmişti",
    );
    expect(describeActivity("entry.planned", { title: "Persona", round: "Mart 2026", finished: null })).toBe(
      "“Persona” ögesini «Mart 2026» turuna ekledi",
    );
  });

  it("names a round ahead and the person a group admin added for", () => {
    expect(describeActivity("entry.suggested", { title: "Dune", recipientName: "Ayşe", round: "Kasım 2026" })).toBe(
      "Ayşe için “Dune” önerdi («Kasım 2026» turu için)",
    );
    expect(describeActivity("entry.suggested", { title: "Dune", pool: true, as: "Ayşe" })).toBe("havuza “Dune” ekledi (Ayşe adına)");
    expect(describeActivity("entry.planned", { title: "Persona", round: "Mart 2026", as: "Ayşe", finished: "all" })).toBe(
      "“Persona” ögesini «Mart 2026» turuna ekledi (Ayşe adına) · herkes bitirmişti",
    );
  });

  it("says whose pick a past round's item was, and for whom", () => {
    expect(
      describeActivity("entry.recorded", { title: "Persona", round: "Mart 2026", picker: "Ali", recipient: "Kaan", finished: "all" }),
    ).toBe("«Mart 2026» turuna “Persona” ekledi (Ali → Kaan) · Kaan bitirmişti");
    expect(
      describeActivity("entry.recorded", { title: "Dune", round: "Tur 3", picker: "Ali", recipient: null, finished: "me" }),
    ).toBe("«Tur 3» turuna “Dune” ekledi (Ali → grup) · kendisi bitirmişti");
    expect(
      describeActivity("entry.recorded", { title: "Ordet", round: "Nisan 2026", picker: "Kaan", recipient: "Ali", finished: "none" }),
    ).toBe("«Nisan 2026» turuna “Ordet” ekledi (Kaan → Ali)");
  });

  it("names notes added to a board", () => {
    expect(describeActivity("board.note_added", { title: "Yönetmen havuzu" })).toBe("panoya “Yönetmen havuzu” notunu ekledi");
    expect(describeActivity("board.note_added", { title: null })).toBe("panoya not ekledi");
  });

  it("keeps the title of a deleted item", () => {
    expect(describeActivity("entry.deleted", { title: "Stalker" })).toBe("“Stalker” ögesini listeden sildi");
  });

  it("speaks of shared lists", () => {
    expect(describeActivity("challenge.created", { title: "Auteur Sineması" })).toBe("“Auteur Sineması” ortak listesini oluşturdu");
    expect(describeActivity("challenge.status_changed", { status: "archived" })).toBe("listeyi arşivledi");
  });

  it("combines progress and rating", () => {
    expect(describeActivity("progress.updated", { title: "Dune", status: "completed", rating: 9 })).toBe(
      "“Dune” ögesini bitirdi · puanı 9/10",
    );
    expect(describeActivity("progress.updated", { title: "Dune", status: null, rating: 7 })).toBe("“Dune” için 7/10 puan verdi");
  });

  it("tells how items went out of the rounds and back", () => {
    expect(describeActivity("entry.suggested", { title: "Dune", offRound: true, finished: "me" })).toBe(
      "tur dışına “Dune” ekledi · kendisi bitirmişti",
    );
    expect(describeActivity("entry.off_round", { title: "Dune", from: "round", round: "Tur 3" })).toBe(
      "“Dune” ögesini «Tur 3» turundan tur dışına aldı",
    );
    expect(describeActivity("entry.off_round", { title: "Dune", from: "pool" })).toBe("“Dune” ögesini havuzdan tur dışına aldı");
    expect(describeActivity("entry.off_round", { title: "Dune", from: "suggestions" })).toBe("“Dune” önerisini tur dışına aldı");
    expect(describeActivity("entry.off_round", { title: "Dune", from: "pool", automatic: true }, false)).toBe(
      "“Dune” havuzdan tur dışına geçti",
    );
    expect(describeActivity("entry.back_from_off_round", { title: "Dune", to: "pool" })).toBe("“Dune” ögesini havuza geri aldı");
    expect(describeActivity("entry.back_from_off_round", { title: "Dune", to: "round", round: "Tur 3" })).toBe(
      "“Dune” ögesini «Tur 3» turuna geri aldı",
    );
    expect(describeActivity("entry.moved", { title: "Dune", round: "Kasım 2026", fromOffRound: true })).toBe(
      "“Dune” ögesini tur dışından «Kasım 2026» turuna aldı",
    );
  });

  it("says when nobody will finish an item, and who passed on one", () => {
    expect(describeActivity("entry.state_changed", { title: "Dune", to: "Reddedildi", automatic: true, gaveUp: true }, false)).toBe(
      "“Dune” kimse bitirmeyeceği için «Reddedildi» oldu",
    );
    expect(describeActivity("progress.updated", { title: "Dune", status: "skipped" })).toBe("“Dune” ögesini pas geçti");
  });
});
