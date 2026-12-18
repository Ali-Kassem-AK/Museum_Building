import type { LocalizedText, RoomKind } from "@our-museum/shared";

/**
 * Simple deterministic EN + AR room name templates (AI-personalized names arrive in Phase 8).
 */
export function buildRoomName(kind: RoomKind, index: number, mergedMainHall = false): LocalizedText {
  if (kind === "lobby") {
    if (mergedMainHall) {
      return { en: "Welcome Gallery", ar: "بهو العرض" };
    }
    return { en: "Welcome Lobby", ar: "بهو الترحيب" };
  }
  if (kind === "hall") {
    return { en: "Main Hall", ar: "القاعة الرئيسية" };
  }
  if (kind === "cinema") {
    if (index <= 1) return { en: "Memory Cinema", ar: "قاعة السينما" };
    return { en: `Cinema ${index}`, ar: `قاعة السينما ${index}` };
  }
  if (kind === "nook") {
    if (index <= 1) return { en: "Rest Nook", ar: "ركن الاستراحة" };
    return { en: `Rest Nook ${index}`, ar: `ركن الاستراحة ${index}` };
  }
  if (kind === "corridor") {
    if (index <= 1) return { en: "Passage Gallery", ar: "ممر الذكريات" };
    return { en: `Passage ${index}`, ar: `الممر ${index}` };
  }
  return { en: `Gallery ${index}`, ar: `القاعة ${index}` };
}
