// The headline shown in Google results, browser tabs and share previews.
//
// Editors had been filling the SEO title field with keyword lists ("UN hunger
// Report, UN news updates, Nigeria Hunger"), and Google shows that field as
// the result headline: 298 of 387 SEO titles by Dec 2026, and stories ranking
// #3-5 got no clicks. Search engines ignore keyword lists in titles anyway.
//
// So the editor's SEO title is used only when it reads like a headline;
// otherwise the article's own title is. A false positive costs little: the
// fallback is the real headline.

export const SITE_NAME = 'Karacter News'

const BRAND_SUFFIX = /\s*[|\-–—]\s*karacter news\s*$/i

// Words that mark a phrase as a search keyword rather than a headline
// ("Bayelsa State news", "Security updates", "Desmond Elliot latest news").
const FILLER = /\b(news|updates?|latest)\b/i

/**
 * True when `text` looks like keywords rather than a headline. Tested on the
 * 387 real SEO titles (Dec 2026); anything looser let keyword strings through.
 * - a comma, semicolon, hashtag or inner "|" ("Don Jazzy relationship, Don
 *   Jazzy zodiac compatibility"; "… Dies at 71 | Breaking News")
 * - a filler word: news, update(s), latest
 * - a significant word repeated ("Delta State killings Asaba killings Uduere
 *   killings")
 * - keywords separated by double spaces, as some editors type them ("Wole
 *   Soyinka  Olusegun Obasanjo  2027 Nigerian elections"); checked on the
 *   raw field, before spaces are collapsed
 * The few genuine headlines this catches ("Senate Passes Tougher Road Safety
 * Bill, Raises Traffic Fines") show the article title instead, which is
 * also a headline.
 */
export function looksLikeKeywordList(text: string): boolean {
  if (/[,;#|]/.test(text)) return true
  if (FILLER.test(text)) return true
  const words = text.toLowerCase().match(/[\p{L}\p{N}'’-]{4,}/gu) || []
  return new Set(words).size < words.length
}

/** The headline part only, without the " | Karacter News" suffix. */
export function searchHeadline(
  seoTitle: string | null | undefined,
  title: string | null | undefined,
): string {
  const seo = (seoTitle || '')
    .replace(BRAND_SUFFIX, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s|:\-–—]+|[\s|:\-–—]+$/g, '') // stray separators at either end
    .trim()
  // Double spaces between words separate keywords; check before collapsing.
  const spacedKeywords = /\S {2,}\S/.test((seoTitle || '').trim())
  if (seo && !spacedKeywords && !looksLikeKeywordList(seo)) return seo
  return (title || '').replace(/\s+/g, ' ').trim()
}

/** Full <title>: "<headline> | Karacter News", or the site name alone. */
export function searchTitle(
  seoTitle: string | null | undefined,
  title: string | null | undefined,
): string {
  const headline = searchHeadline(seoTitle, title)
  return headline ? `${headline} | ${SITE_NAME}` : SITE_NAME
}
