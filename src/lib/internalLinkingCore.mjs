import { load } from "cheerio";
import {
  buildDestinationTopicProfile,
  buildValidatedDestinationPhrases,
  cleanTitleForMatching,
  DEFAULT_SCORING_CONFIG,
  evaluateSuggestionRelevance,
  rankAndSelectBestCandidates,
} from "./internalLinkingRelevance.mjs";

export { cleanTitleForMatching };

export const ALIAS_CANONICAL_OWNER = {
  "/services/cataract-service": "/cataract-service",
  "/services/cataract": "/cataract-service",
  "/services/cornea-refractive-service": "/cornea-refractive-service",
  "/services/cornea-refractive": "/cornea-refractive-service",
  "/services/computer-vision-syndrome": "/computer-vision-syndrome",
  "/services/dry-eyes-clinic": "/dry-eyes-clinic",
  "/services/dry-eyes": "/dry-eyes-clinic",
  "/services/contact-lens-service": "/contact-lens-service",
  "/services/contact-lens": "/contact-lens-service",
  "/services/myopia-clinic": "/myopia-clinic",
  "/services/myopia": "/myopia-clinic",
  "/services/pediatric-eye-service": "/pediatric-eye-service",
  "/services/pediatric-eye": "/pediatric-eye-service",
  "/services/orthoptics-service": "/orthoptics-service",
  "/services/orthoptics": "/orthoptics-service",
  "/services/vitreoretinal-service": "/vitreoretinal-service",
  "/services/vitreoretinal": "/vitreoretinal-service",
  "/services/glaucoma-service": "/glaucoma-service",
  "/services/glaucoma": "/glaucoma-service",
  "/cashlessfacility": "/cashless-facility",
  "/doctors/girjesh-kain": "/girjesh-kain",
  "/doctors/rachana": "/rachana",
  "/doctors/ramesh-kumar": "/ramesh-kumar",
  "/doctors/sujata-tomar": "/sujata-tomar",
};

const ALIAS_REVERSE_GROUP = new Map();
for (const [aliasPath, ownerPath] of Object.entries(ALIAS_CANONICAL_OWNER)) {
  if (!ALIAS_REVERSE_GROUP.has(ownerPath)) ALIAS_REVERSE_GROUP.set(ownerPath, new Set([ownerPath]));
  ALIAS_REVERSE_GROUP.get(ownerPath).add(aliasPath);
}

export function resolveCanonicalAliasOwner(pathValue) {
  const clean = String(pathValue || "/").replace(/\/+$/, "").toLowerCase() || "/";
  return ALIAS_CANONICAL_OWNER[clean] || null;
}

export function expandAliasPaths(pathOrSlug) {
  const raw = String(pathOrSlug || "").trim().replace(/\/+$/, "").toLowerCase();
  if (!raw) return new Set();
  const clean = raw.startsWith("/") ? raw : `/${raw}`;
  const owner = resolveCanonicalAliasOwner(clean) || clean;
  const set = new Set([clean, owner]);
  const group = ALIAS_REVERSE_GROUP.get(owner);
  if (group) {
    for (const item of group) set.add(item);
  }
  return set;
}

const RESERVED_SEO_SLUGS = new Set([
  "admin",
  "appointment",
  "awards",
  "best-eye-hospital-in-moradabad",
  "board-of-directors",
  "blog",
  "bushranoor",
  "cashless-facility",
  "cashlessfacility",
  "cataract-service",
  "cataract-surgery-in-moradabad",
  "career",
  "chairman-message",
  "charitable-wings",
  "community-outreach",
  "comprehensive-internship-in-optometry",
  "contact-lens-service",
  "contact-us",
  "cornea-refractive-service",
  "computer-vision-syndrome",
  "dry-eye-clinic-in-moradabad",
  "dry-eyes-clinic",
  "eye-doctor-in-moradabad",
  "farheen",
  "girjesh-kain",
  "glaucoma-service",
  "irshad-ahmad",
  "login",
  "myopia-clinic",
  "news",
  "optometrist-team",
  "orthoptics-service",
  "overview",
  "photo-gallery",
  "pediatric-eye-service",
  "publications",
  "rachana",
  "ramesh-kumar",
  "saba-siddique",
  "sahilabbas",
  "services",
  "sujata-tomar",
  "suraj-chaurasiya",
  "testimonials",
  "video-gallery",
  "vitreoretinal-service",
  "warishakhanam",
  "ayushi-chaudhary",
  "rohit-saini",
  "bushra-noor",
  "amit",
  "ashishsingh",
  "dushyant",
  "doctor-team",
]);
const STATIC_SERVICE_SLUGS = new Set([
  "cataract",
  "cataract-service",
  "computer-vision-syndrome",
  "contact-lens",
  "contact-lens-service",
  "cornea-refractive",
  "cornea-refractive-service",
  "dry-eyes",
  "dry-eyes-clinic",
  "glaucoma",
  "glaucoma-service",
  "myopia",
  "myopia-clinic",
  "orthoptics",
  "orthoptics-service",
  "pediatric-eye",
  "pediatric-eye-service",
  "vitreoretinal",
  "vitreoretinal-service",
]);
const REDIRECTED_ROOT_SLUGS = new Set(["login"]);

const SKIPPED_TEXT_TAGS = new Set([
  "a",
  "button",
  "code",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "input",
  "pre",
  "script",
  "select",
  "style",
  "textarea",
]);

export function getContentLocations(page) {
  const locations = [];
  const sections = Array.isArray(page?.sections) ? page.sections : [];
  sections.forEach((section, sectionIndex) => {
    const sectionId = section?.id == null ? null : String(section.id);
    if (typeof section?.content === "string" && section.content.trim()) {
      locations.push({
        location: { kind: "section", sectionIndex, sectionId, field: "content" },
        html: section.content,
      });
    }
    if (typeof section?.customHtml === "string" && section.customHtml.trim()) {
      locations.push({
        location: { kind: "section", sectionIndex, sectionId, field: "customHtml" },
        html: section.customHtml,
      });
    }
    for (const field of ["items", "steps"]) {
      if (!Array.isArray(section?.[field])) continue;
      section[field].forEach((html, itemIndex) => {
        if (typeof html === "string" && html.trim()) {
          locations.push({
            location: { kind: "section", sectionIndex, sectionId, field, itemIndex },
            html,
          });
        }
      });
    }
  });

  const faqs = Array.isArray(page?.faqs) ? page.faqs : [];
  faqs.forEach((faq, faqIndex) => {
    if (typeof faq?.answer === "string" && faq.answer.trim()) {
      locations.push({
        location: { kind: "faq", faqIndex, field: "answer" },
        html: faq.answer,
      });
    }
  });
  return locations;
}

function visitTextNodes(node, callback, skip = false) {
  const isTag = node?.type === "tag" || node?.type === "script" || node?.type === "style";
  const skipChildren = skip || (isTag && SKIPPED_TEXT_TAGS.has(String(node.name || "").toLowerCase()));
  if (node?.type === "text") {
    if (!skipChildren && callback(node) === false) return false;
    return true;
  }
  for (const child of node?.children || []) {
    if (visitTextNodes(child, callback, skipChildren) === false) return false;
  }
  return true;
}

function visitDocumentText($, callback) {
  for (const child of $.root().contents().toArray()) {
    if (visitTextNodes(child, callback) === false) return false;
  }
  return true;
}

function findPhraseOccurrences(text, phrase) {
  const tokens = String(phrase || "").trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const escapedPattern = tokens
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapedPattern})(?=$|[^\\p{L}\\p{N}])`, "giu");
  const matches = [];
  let match;
  while ((match = re.exec(String(text || ""))) !== null) {
    matches.push({
      index: match.index + match[1].length,
      text: match[2],
    });
    if (match[0].length === 0) re.lastIndex += 1;
  }
  return matches;
}

function findPhrase(text, phrase) {
  const hits = findPhraseOccurrences(text, phrase);
  return hits.length ? hits[0] : null;
}

export function findPhraseInHtml(html, phrases) {
  const options = [...new Set((phrases || []).map((phrase) => String(phrase || "").trim()).filter(Boolean))];
  if (!options.length) return null;
  const $ = load(String(html || ""), null, false);
  let found = null;
  visitDocumentText($, (node) => {
    for (const phrase of options) {
      const match = findPhrase(node.data || "", phrase);
      if (match) {
        found = { phrase, matchedText: match.text };
        return false;
      }
    }
  });
  return found;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function transformHtmlWithLink(html, phrase, href, anchorText = "") {
  let parsedHref;
  try {
    parsedHref = new URL(href);
  } catch {
    return { ok: false, reason: "Invalid destination URL.", html: null, matchedText: null };
  }
  if (!["http:", "https:"].includes(parsedHref.protocol)) {
    return { ok: false, reason: "Only HTTP/HTTPS destination URLs are allowed.", html: null, matchedText: null };
  }
  const sourceHtml = String(html || "");
  const $ = load(sourceHtml, null, false);
  let inserted = false;
  let matchedText = null;
  const customAnchor = String(anchorText || "").trim();

  visitDocumentText($, (node) => {
    const match = findPhrase(node.data || "", phrase);
    if (!match) return;
    matchedText = match.text;
    const before = node.data.slice(0, match.index);
    const after = node.data.slice(match.index + match.text.length);
    const safeHref = escapeHtml(parsedHref.toString());
    // Preserve original paragraph capitalization by default when anchorText is blank
    const safeLabel = escapeHtml(customAnchor || match.text);
    $(node).replaceWith(
      `${escapeHtml(before)}<a href="${safeHref}">${safeLabel}</a>${escapeHtml(after)}`
    );
    inserted = true;
    return false;
  });

  if (!inserted) {
    const tokens = String(phrase || "").trim().split(/\s+/).filter(Boolean);
    const escapedPattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    const probeRe = tokens.length ? new RegExp(`(^|[^\\p{L}\\p{N}])(${escapedPattern})(?=$|[^\\p{L}\\p{N}])`, "iu") : null;
    if (probeRe) {
      const inExistingAnchor = $("a").toArray().some((el) => probeRe.test($(el).text()));
      if (inExistingAnchor) {
        return {
          ok: false,
          alreadyAnchoredText: true,
          reason: "This phrase occurrence is already linked inside an existing hyperlink and cannot be double-linked.",
          html: null,
          matchedText: null,
        };
      }
      const inBlockedElement = $("h1,h2,h3,h4,h5,h6,button").toArray().some((el) => probeRe.test($(el).text()));
      if (inBlockedElement) {
        return {
          ok: false,
          reason: "Matched text appears inside a heading or button element, which is excluded from contextual link insertion.",
          html: null,
          matchedText: null,
        };
      }
    }
    return {
      ok: false,
      reason: "Text to find was not found inside eligible paragraph text in this section.",
      html: null,
      matchedText: null,
    };
  }

  const transformedHtml = $.root().html();
  const verify$ = load(String(transformedHtml || ""), null, false);
  const generatedAnchorExists = verify$("a").toArray().some((el) => {
    const elHref = String(verify$(el).attr("href") || "").trim();
    return elHref === parsedHref.toString();
  });

  if (!generatedAnchorExists || transformedHtml === sourceHtml) {
    return {
      ok: false,
      reason: "No hyperlink was generated in the transformed content.",
      html: null,
      matchedText,
    };
  }

  return {
    ok: true,
    reason: null,
    html: transformedHtml,
    matchedText,
    appliedAnchorText: customAnchor || matchedText,
  };
}

export function insertAnchor(html, phrase, href, anchorText) {
  const result = transformHtmlWithLink(html, phrase, href, anchorText);
  return result.ok ? result.html : null;
}

export function removeAnchorFromHtml(
  html,
  targetPaths,
  anchorText = "",
  siteOrigin = "https://www.oracleeyehospital.com"
) {
  const sourceHtml = String(html || "");
  if (!sourceHtml) return { ok: false, html: null };
  const $ = load(sourceHtml, null, false);
  const pathSet =
    targetPaths instanceof Set
      ? targetPaths
      : new Set(Array.isArray(targetPaths) ? targetPaths : [targetPaths].filter(Boolean));
  const cleanExpectedText = String(anchorText || "").replace(/\s+/g, " ").trim().toLowerCase();

  const candidates = [];
  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    const norm = normalizeInternalPath(href, siteOrigin);
    const owner = norm ? resolveCanonicalAliasOwner(norm) || norm : null;
    if (norm && (pathSet.has(norm) || (owner && pathSet.has(owner)))) {
      candidates.push(el);
    }
  });

  if (!candidates.length) return { ok: false, html: null };

  let targetEl = null;
  if (cleanExpectedText) {
    targetEl =
      candidates.find(
        (el) => $(el).text().replace(/\s+/g, " ").trim().toLowerCase() === cleanExpectedText
      ) || null;
  }
  if (!targetEl && candidates.length === 1) {
    targetEl = candidates[0];
  }
  if (!targetEl) return { ok: false, html: null };

  $(targetEl).replaceWith($(targetEl).html() || $(targetEl).text() || "");
  const updatedHtml = $.root().html();
  if (!updatedHtml || updatedHtml === sourceHtml) return { ok: false, html: null };
  return { ok: true, html: updatedHtml };
}

export function describeContentLocation(page, location) {
  if (!location) return { sectionName: "Unknown section", paragraphLabel: "Content block" };
  if (location.kind === "faq") {
    const idx = Number(location.faqIndex ?? 0);
    const faq = page?.faqs?.[idx];
    const q = String(faq?.question || faq?.q || "").trim();
    return {
      sectionName: q ? `FAQ #${idx + 1}: ${q}` : `FAQ #${idx + 1}`,
      paragraphLabel: "FAQ answer",
    };
  }
  const sections = Array.isArray(page?.sections) ? page.sections : [];
  const sectionIndex = location.sectionId
    ? sections.findIndex((sec) => String(sec?.id) === String(location.sectionId))
    : Number(location.sectionIndex ?? -1);
  const sec = sectionIndex >= 0 ? sections[sectionIndex] : null;
  const heading = String(sec?.heading || "").trim();
  const sectionName = heading || (sectionIndex >= 0 ? `Section #${sectionIndex + 1}` : "Page section");

  let paragraphLabel = "Paragraph";
  if (location.field === "items" && Number.isInteger(location.itemIndex)) {
    const typeLabel = sec?.type === "numbered" ? "Step" : sec?.type === "checklist" ? "Checklist item" : "Item";
    paragraphLabel = `${typeLabel} #${location.itemIndex + 1}`;
  } else if (location.field === "steps" && Number.isInteger(location.itemIndex)) {
    paragraphLabel = `Step #${location.itemIndex + 1}`;
  } else if (location.field === "customHtml") {
    paragraphLabel = "Custom HTML block";
  }
  return { sectionName, paragraphLabel };
}

export function getAnchorLocations(page) {
  const anchors = [];
  for (const { location, html } of getContentLocations(page)) {
    const $ = load(String(html || ""), null, false);
    $("a").each((anchorIndex, element) => {
      const $el = $(element);
      const href = String($el.attr("href") || "").trim();
      const anchorText = $el.text().trim();
      anchors.push({
        href,
        anchorText,
        nonContextual: isNonContextualAnchorElement($el, href, anchorText),
        location: { ...location, anchorIndex },
      });
    });
  }
  return anchors;
}

export function getHtmlAtLocation(page, location) {
  if (!location || !page) return null;
  if (location.kind === "section") {
    const sections = Array.isArray(page.sections) ? page.sections : [];
    const sectionIndex = location.sectionId
      ? sections.findIndex((section) => String(section?.id) === location.sectionId)
      : location.sectionIndex;
    if (sectionIndex < 0 || !sections[sectionIndex]) return null;
    const section = sections[sectionIndex];
    if (["content", "customHtml"].includes(location.field)) return section[location.field];
    if (["items", "steps"].includes(location.field) && Number.isInteger(location.itemIndex)) {
      return section[location.field]?.[location.itemIndex] ?? null;
    }
  }
  if (location.kind === "faq" && location.field === "answer") {
    return page.faqs?.[location.faqIndex]?.answer ?? null;
  }
  return null;
}

export function setHtmlAtLocation(page, location, html) {
  const next = { ...page };
  if (location?.kind === "section") {
    const sections = Array.isArray(page.sections) ? page.sections.map((section) => ({ ...section })) : [];
    const sectionIndex = location.sectionId
      ? sections.findIndex((section) => String(section?.id) === location.sectionId)
      : location.sectionIndex;
    if (sectionIndex < 0 || !sections[sectionIndex]) return null;
    const section = sections[sectionIndex];
    if (["content", "customHtml"].includes(location.field)) {
      section[location.field] = html;
    } else if (["items", "steps"].includes(location.field) && Number.isInteger(location.itemIndex)) {
      const values = Array.isArray(section[location.field]) ? [...section[location.field]] : [];
      if (location.itemIndex < 0 || location.itemIndex >= values.length) return null;
      values[location.itemIndex] = html;
      section[location.field] = values;
    } else {
      return null;
    }
    next.sections = sections;
    return next;
  }
  if (location?.kind === "faq" && location.field === "answer") {
    const faqs = Array.isArray(page.faqs) ? page.faqs.map((faq) => ({ ...faq })) : [];
    if (!faqs[location.faqIndex]) return null;
    faqs[location.faqIndex].answer = html;
    next.faqs = faqs;
    return next;
  }
  return null;
}

export function canonicalTarget(page, siteOrigin = "https://www.oracleeyehospital.com") {
  if (!page?.slug || !page?.canonicalUrl) return null;
  const normalizedSlug = String(page.slug).replace(/^\/+|\/+$/g, "").toLowerCase();
  if (RESERVED_SEO_SLUGS.has(normalizedSlug)) return null;
  try {
    const canonical = new URL(page.canonicalUrl);
    const expectedPath = `/${normalizedSlug}`;
    const actualPath = canonical.pathname.replace(/\/+$/, "") || "/";
    if (
      canonical.origin !== siteOrigin ||
      actualPath.toLowerCase() !== expectedPath.toLowerCase() ||
      canonical.search ||
      canonical.hash
    ) return null;
    return { href: canonical.toString().replace(/\/$/, ""), path: actualPath };
  } catch {
    return null;
  }
}

export function isKnownStaticPath(path) {
  const segments = String(path || "").split("/").filter(Boolean).map((segment) => segment.toLowerCase());
  if (!segments.length) return true;
  if (segments.length === 1) {
    return RESERVED_SEO_SLUGS.has(segments[0]) || segments[0].includes(".");
  }
  return segments.length === 2 && segments[0] === "services" && STATIC_SERVICE_SLUGS.has(segments[1]);
}

export function isKnownRedirect(path) {
  const clean = String(path || "/").replace(/\/+$/, "").toLowerCase() || "/";
  if (resolveCanonicalAliasOwner(clean)) return true;
  const segments = clean.split("/").filter(Boolean);
  return segments.length === 1 && REDIRECTED_ROOT_SLUGS.has(segments[0]);
}

export function normalizeInternalPath(href, siteOrigin = "https://www.oracleeyehospital.com") {
  try {
    const url = new URL(href, siteOrigin);
    const expected = new URL(siteOrigin);
    const baseHost = expected.hostname.replace(/^www\./i, "");
    const isHospitalHost = url.hostname === expected.hostname || url.hostname === baseHost;
    if (!isHospitalHost || url.port !== expected.port || !["http:", "https:"].includes(url.protocol)) return null;
    return url.pathname.replace(/\/+$/, "").toLowerCase() || "/";
  } catch {
    return null;
  }
}

function hasExistingTargetLink(page, target, aliases, siteOrigin) {
  return getAnchorLocations(page).some(({ href }) => {
    const path = normalizeInternalPath(href, siteOrigin);
    return path && (path === target.path.toLowerCase() || aliases.has(path));
  });
}

function phrasesForTarget(target, rules) {
  const phrases = [];
  for (const rule of rules) {
    const values = [rule.keyword, ...(Array.isArray(rule.anchorVariations) ? rule.anchorVariations : [])];
    for (const phrase of values) {
      const cleaned = String(phrase || "").trim().replace(/\s+/g, " ");
      if (cleaned) {
        phrases.push({ phrase: cleaned, relevance: 0.98, ruleId: rule.id });
      }
    }
  }
  const title = String(target.h1Title || target.title || "").trim();
  if (title && !target.skipAutoTitleMatch) {
    phrases.push({ phrase: title, relevance: 0.94, ruleId: null });
  }
  const keywords = String(target.keywords || "")
    .split(/[,;\n]+/)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length >= 3 && phrase.split(/\s+/).length <= 8);
  for (const phrase of keywords) {
    if (!target.skipAutoKeywordMatch) {
      phrases.push({ phrase, relevance: 0.78, ruleId: null });
    }
  }
  const seen = new Set();
  return phrases
    .sort((a, b) => b.phrase.length - a.phrase.length || b.relevance - a.relevance)
    .filter((entry) => {
      const key = entry.phrase.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export const DEFAULT_ADAPTIVE_TIERS = [
  { maxWords: 299, limit: 3, label: "Below 300 words" },
  { maxWords: 600, limit: 5, label: "300–600 words" },
  { maxWords: 1000, limit: 8, label: "601–1000 words" },
  { maxWords: 1500, limit: 10, label: "1001–1500 words" },
  { maxWords: 2000, limit: 12, label: "1501–2000 words" },
  { maxWords: 3000, limit: 15, label: "2001–3000 words" },
  { maxWords: null, limit: 20, label: "Above 3000 words" },
];

export const DEFAULT_CAPACITY_POLICY = {
  mode: "fixed", // Remains "fixed" until administrator explicitly enables "adaptive"
  fixedMaxLinks: 5,
  excludeNonContextualFromLimit: true,
  tiers: DEFAULT_ADAPTIVE_TIERS,
  perPageOverrides: {},
};

const NON_CONTEXTUAL_CTA_TEXT_RE = /^(?:book\s+(?:an?\s+)?appointment|schedule\s+(?:a\s+)?visit|get\s+appointment|call\s+(?:now|us)|view\s+all|explore\s+services)$/i;
const NON_CONTEXTUAL_CLASS_RE = /\b(?:btn|button|cta|nav-link|menu-item|breadcrumb|footer-link|header-link|seo-btn|action-btn)\b/i;

export function isNonContextualAnchorElement($el, href = "", anchorText = "") {
  if (!$el) return false;
  const cleanHref = String(href || "").trim();
  if (!cleanHref || cleanHref.startsWith("#") || /^(?:mailto:|tel:|sms:|javascript:)/i.test(cleanHref)) {
    return true;
  }
  if ($el.closest('nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], .breadcrumb, .related-links, [aria-label="Related eye care pages"]').length > 0) {
    return true;
  }
  const roleAttr = String($el.attr("role") || "").toLowerCase();
  const classAttr = String($el.attr("class") || "");
  if (roleAttr === "button" || NON_CONTEXTUAL_CLASS_RE.test(classAttr)) {
    return true;
  }
  const cleanText = String(anchorText || "").trim();
  if (cleanText && NON_CONTEXTUAL_CTA_TEXT_RE.test(cleanText) && /\/(?:appointment|contact-us)\/?$/i.test(cleanHref)) {
    return true;
  }
  return false;
}

export function countPageMainContentWords(page) {
  const locations = getContentLocations(page);
  let totalWords = 0;
  for (const { html } of locations) {
    const $ = load(String(html || ""), null, false);
    $("script, style, noscript, template").remove();
    const text = $.root().text().replace(/\s+/g, " ").trim();
    if (!text) continue;
    totalWords += text.split(/\s+/).filter(Boolean).length;
  }
  return totalWords;
}

export function resolvePageLinkCapacity(page, policyOrLimit = DEFAULT_CAPACITY_POLICY, snapshot = null) {
  const isNumeric = typeof policyOrLimit === "number" || typeof policyOrLimit === "string";
  const policy = isNumeric
    ? { ...DEFAULT_CAPACITY_POLICY, mode: "fixed", fixedMaxLinks: Math.max(0, Number(policyOrLimit) || 5) }
    : { ...DEFAULT_CAPACITY_POLICY, ...(policyOrLimit || {}) };

  const slug = String(page?.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
  const pathKey = slug ? `/${slug}` : String(page?.path || "/").replace(/\/+$/, "").toLowerCase() || "/";
  const overrides = policy.perPageOverrides && typeof policy.perPageOverrides === "object" ? policy.perPageOverrides : {};
  const overrideVal = overrides[pathKey] ?? overrides[slug];

  const wordCount = typeof snapshot?.wordCount === "number" ? snapshot.wordCount : countPageMainContentWords(page);
  const tiers = Array.isArray(policy.tiers) && policy.tiers.length ? policy.tiers : DEFAULT_ADAPTIVE_TIERS;
  const matchedTier =
    tiers.find((t) => t.maxWords == null || wordCount <= Number(t.maxWords)) || tiers[tiers.length - 1];
  const adaptiveLimit = Math.max(1, Number(matchedTier?.limit ?? 5));
  const fixedLimit = Math.max(0, Number(policy.fixedMaxLinks ?? 5));

  let maxLinks = policy.mode === "adaptive" ? adaptiveLimit : fixedLimit;
  let effectiveMode = policy.mode === "adaptive" ? "adaptive" : "fixed";
  const hasOverride = Number.isInteger(Number(overrideVal)) && Number(overrideVal) >= 0;
  if (hasOverride) {
    maxLinks = Number(overrideVal);
    effectiveMode = "override";
  }

  return {
    maxLinks,
    fixedLimit,
    adaptiveLimit,
    adaptiveTierLabel: matchedTier?.label || "",
    effectiveMode,
    hasOverride,
    wordCount,
  };
}

export function extractPageScanSnapshot(source, siteOrigin = "https://www.oracleeyehospital.com", options = {}) {
  const excludeNonContextual = options.excludeNonContextualFromLimit !== false;
  const locations = getContentLocations(source);
  const existingInternalPaths = new Set();
  const anchors = [];
  let currentInternalCount = 0;
  let allInternalCount = 0;
  let nonContextualCount = 0;
  let wordCount = 0;
  const blockSnapshots = [];

  for (const { location, html } of locations) {
    const $ = load(String(html || ""), null, false);
    const bodyClone = load(String(html || ""), null, false);
    bodyClone("script, style, noscript, template").remove();
    const cleanWordText = bodyClone.root().text().replace(/\s+/g, " ").trim();
    if (cleanWordText) {
      wordCount += cleanWordText.split(/\s+/).filter(Boolean).length;
    }

    $("a").each((anchorIndex, element) => {
      const $el = $(element);
      const href = String($el.attr("href") || "").trim();
      const anchorText = $el.text().trim();
      const nonContextual = isNonContextualAnchorElement($el, href, anchorText);
      anchors.push({ href, anchorText, nonContextual, location: { ...location, anchorIndex } });
      const normPath = normalizeInternalPath(href, siteOrigin);
      if (normPath) {
        allInternalCount += 1;
        // Always record every existing internal target (and its canonical owner) so
        // non-contextual/CTA/related links are still recognized as already linked.
        existingInternalPaths.add(normPath);
        const canonicalOwner = resolveCanonicalAliasOwner(normPath);
        if (canonicalOwner) existingInternalPaths.add(canonicalOwner);

        if (nonContextual) {
          nonContextualCount += 1;
          if (!excludeNonContextual) {
            currentInternalCount += 1;
          }
        } else {
          currentInternalCount += 1;
        }
      }
    });

    const textNodes = [];
    let offset = 0;
    visitDocumentText($, (node) => {
      const text = node.data || "";
      textNodes.push({ data: text, startOffset: offset });
      offset += text.length;
    });

    const paragraphText = $.root().text().replace(/\s+/g, " ").trim();
    const { sectionName } = describeContentLocation(source, location);

    blockSnapshots.push({
      location,
      locationKey: JSON.stringify(location),
      sectionHeading: sectionName || "",
      paragraphText,
      textNodes,
    });
  }

  return {
    anchors,
    existingInternalPaths,
    currentInternalCount,
    allInternalCount,
    nonContextualCount,
    wordCount,
    blockSnapshots,
  };
}

function collectValidTargetMatchesInSnapshot(source, target, destProfile, blockSnapshots, phrases, scoringConfig) {
  const matches = [];
  for (const block of blockSnapshots) {
    for (const node of block.textNodes) {
      for (const entry of phrases) {
        const occurrences = findPhraseOccurrences(node.data, entry.phrase);
        if (!occurrences.length) continue;

        for (const match of occurrences) {
          const spanStart = node.startOffset + match.index;
          const spanEnd = spanStart + match.text.length;
          const evaluation = evaluateSuggestionRelevance({
            source,
            destination: target,
            anchorPhrase: entry.phrase,
            paragraphText: block.paragraphText || node.data,
            sectionHeading: block.sectionHeading || "",
            matchType: entry.matchType || (entry.isRuleMatch ? "explicit_rule" : "title_topic"),
            isRuleMatch: Boolean(entry.isRuleMatch || entry.ruleId),
            scoringConfig,
          });
          if (!evaluation.valid) continue;
          matches.push({
            location: block.location,
            locationKey: block.locationKey,
            sectionHeading: block.sectionHeading || "",
            paragraphText: block.paragraphText || node.data,
            matchedPhrase: entry.phrase,
            anchorText: match.text,
            relevance: evaluation.relevance,
            recommendedStatus: evaluation.recommendedStatus,
            evaluation,
            destProfile,
            ruleId: entry.ruleId ?? null,
            occurrenceKey: `${block.locationKey}:${spanStart}:${spanEnd}`,
            span: { start: spanStart, end: spanEnd },
          });
        }
      }
    }
  }
  return matches;
}

export function generateSuggestions(source, targets, rules, options = {}) {
  const siteOrigin = options.siteOrigin || "https://www.oracleeyehospital.com";
  const capacityPolicy = options.capacityPolicy || {
    mode: "fixed",
    fixedMaxLinks: Math.max(0, Number(options.maxLinksPerPage ?? 5)),
    excludeNonContextualFromLimit: options.excludeNonContextualFromLimit !== false,
  };
  const scoringConfig = options.scoringConfig || DEFAULT_SCORING_CONFIG;
  const minScore = Number(
    options.scoringConfig?.reviewMin ??
      Math.max(DEFAULT_SCORING_CONFIG.reviewMin, Math.round(Number(options.relevanceThreshold ?? 0.8) * 100))
  );
  const effectiveScoring = {
    ...DEFAULT_SCORING_CONFIG,
    ...scoringConfig,
    reviewMin: minScore,
  };
  const destinations = Array.isArray(options.destinations) ? options.destinations : [];
  const snapshot =
    options.snapshot ||
    extractPageScanSnapshot(source, siteOrigin, {
      excludeNonContextualFromLimit: capacityPolicy.excludeNonContextualFromLimit !== false,
    });
  const capacity = resolvePageLinkCapacity(source, capacityPolicy, snapshot);
  const maxLinks = capacity.maxLinks;
  const remaining = Math.max(0, maxLinks - snapshot.currentInternalCount);
  if (!remaining) return [];

  const rulesByDestId = new Map();
  const rulesByTargetId = new Map();
  for (const rule of rules || []) {
    if (!rule?.active) continue;
    if (rule.destinationId) {
      if (!rulesByDestId.has(rule.destinationId)) rulesByDestId.set(rule.destinationId, []);
      rulesByDestId.get(rule.destinationId).push(rule);
    }
    if (rule.targetPageId) {
      if (!rulesByTargetId.has(rule.targetPageId)) rulesByTargetId.set(rule.targetPageId, []);
      rulesByTargetId.get(rule.targetPageId).push(rule);
    }
  }

  const sourcePath = `/${String(source.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase()}`;
  const seenTargetPaths = new Set();
  const seenCanonicalOwners = new Set();
  const normalizedTargets = [];

  for (const dest of destinations) {
    if (!dest || !dest.isEligible || dest.isPublished === false || dest.isIndexable === false) continue;
    const destPath = String(dest.path || "").toLowerCase() || "/";
    if (dest.seoPageId && dest.seoPageId === source.id) continue;
    if (destPath === sourcePath) continue;
    if (seenTargetPaths.has(destPath)) continue;
    const ownerPath = resolveCanonicalAliasOwner(destPath);
    if (ownerPath && seenCanonicalOwners.has(ownerPath)) continue;
    seenTargetPaths.add(destPath);
    seenCanonicalOwners.add(ownerPath || destPath);
    const matchedRules = new Map();
    for (const r of rulesByDestId.get(dest.id) || []) matchedRules.set(r.id, r);
    if (dest.seoPageId) {
      for (const r of rulesByTargetId.get(dest.seoPageId) || []) matchedRules.set(r.id, r);
    }
    normalizedTargets.push({
      targetPageId: dest.seoPageId ?? null,
      destinationId: dest.id,
      slug: dest.slug || "",
      path: destPath,
      canonicalUrl: dest.canonicalUrl,
      title: dest.title || "",
      h1Title: dest.title || "",
      keywords: dest.keywords || "",
      category: dest.category || "seo_page",
      sourceType: dest.sourceType || "sitemap_only",
      rules: Array.from(matchedRules.values()),
    });
  }

  for (const target of targets || []) {
    if (!target || target.id === source.id || target.status !== "published" || target.noindex) continue;
    const canonical = canonicalTarget(target, siteOrigin);
    if (!canonical) continue;
    const targetPath = canonical.path.toLowerCase();
    const ownerPath = resolveCanonicalAliasOwner(targetPath) || targetPath;
    if (targetPath === sourcePath || seenTargetPaths.has(targetPath) || seenCanonicalOwners.has(ownerPath)) continue;
    seenTargetPaths.add(targetPath);
    seenCanonicalOwners.add(ownerPath);
    normalizedTargets.push({
      targetPageId: target.id,
      destinationId: null,
      slug: target.slug,
      path: targetPath,
      canonicalUrl: canonical.href,
      title: target.h1Title || "",
      h1Title: target.h1Title || "",
      keywords: target.keywords || "",
      category: "seo_page",
      sourceType: "db_seo_page",
      rules: rulesByTargetId.get(target.id) || [],
    });
  }

  const allCandidates = [];
  for (const target of normalizedTargets) {
    const cleanSlug = String(target.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    const targetPathLower = target.path.toLowerCase();
    const canonicalSlugKey = cleanSlug.replace(/^(?:services|doctors)\//, "");
    const aliasSet = expandAliasPaths(targetPathLower);
    let alreadyLinked = false;
    for (const aliasPath of aliasSet) {
      if (snapshot.existingInternalPaths.has(aliasPath)) {
        alreadyLinked = true;
        break;
      }
    }
    if (alreadyLinked) continue;

    const phrases = buildValidatedDestinationPhrases(target, target.rules, { includeSynonyms: true });
    if (!phrases.length) continue;

    const destProfile = buildDestinationTopicProfile(target);
    const matches = collectValidTargetMatchesInSnapshot(
      source,
      target,
      destProfile,
      snapshot.blockSnapshots,
      phrases,
      effectiveScoring
    );
    for (const match of matches) {
      allCandidates.push({
        targetPageId: target.targetPageId,
        destinationId: target.destinationId,
        canonicalUrl: target.canonicalUrl,
        targetPath: target.path,
        canonicalSlugKey,
        ...match,
      });
    }
  }

  const accepted = rankAndSelectBestCandidates(allCandidates, remaining);
  return accepted.map(({ locationKey, span, targetPath, canonicalSlugKey, occurrenceKey, destProfile, sectionHeading, paragraphText, ...cleanCandidate }) => ({
    ...cleanCandidate,
    status: cleanCandidate.ambiguousAlternatives?.length ? "needs_review" : cleanCandidate.recommendedStatus,
  }));
}

export function phrasesForDestination(
  destination,
  rules = [],
  { includeSynonyms = true, allActiveRules = null } = {}
) {
  return buildValidatedDestinationPhrases(destination, rules, { includeSynonyms, allActiveRules }).map((entry) => ({
    ...entry,
    baseRelevance:
      entry.matchType === "explicit_rule"
        ? 0.96
        : entry.matchType === "exact_primary"
        ? 0.93
        : entry.matchType === "title_topic"
        ? 0.91
        : entry.matchType === "medical_synonym"
        ? 0.88
        : 0.82,
  }));
}

export function scoreContentRelevance(destination, source, matchedPhrase, options = {}) {
  const evaluation = evaluateSuggestionRelevance({
    source,
    destination,
    anchorPhrase: matchedPhrase,
    paragraphText: options.paragraphText || `${source?.h1Title || source?.title || ""} ${matchedPhrase} ${source?.keywords || ""}`,
    sectionHeading: options.sectionHeading || "",
    matchType: options.matchType || (options.isRuleMatch ? "explicit_rule" : "title_topic"),
    isRuleMatch: Boolean(options.isRuleMatch),
    scoringConfig: options.scoringConfig || DEFAULT_SCORING_CONFIG,
  });
  return evaluation.relevance;
}

export function classifyOrphanStatus({
  inboundLinks = 0,
  navFooterLinks = 0,
  isPublished = true,
  isIndexable = true,
  isEligible = true,
  scanCoverageComplete = false,
  coveragePercent = null,
  lowIncomingMax = 2,
  moderateIncomingMax = 5,
  category = "other",
} = {}) {
  if (!isPublished) {
    return {
      code: "unpublished",
      label: "Draft / Unpublished",
      tone: "gray",
      priority: "Low",
    };
  }
  if (!isIndexable || !isEligible) {
    return {
      code: "ineligible",
      label: !isIndexable ? "Noindex" : "Excluded",
      tone: "gray",
      priority: "Low",
    };
  }
  const pct = typeof coveragePercent === "number" ? coveragePercent : (scanCoverageComplete ? 100 : 0);
  const isConfirmed = Boolean(scanCoverageComplete || pct >= 95);
  const isInsufficient = pct < 25;

  const count = Math.max(0, Number(inboundLinks) || 0);
  if (count === 0) {
    const highValue = ["service", "seo_page", "location", "homepage"].includes(category);
    if (navFooterLinks > 0) {
      return {
        code: "nav_only",
        label: isConfirmed
          ? "0 contextual (Nav/Footer only)"
          : isInsufficient
          ? "Insufficient coverage (Nav/Footer)"
          : "0 contextual (Partial scan + Nav)",
        tone: "amber",
        priority: highValue ? "High" : "Medium",
      };
    }
    return {
      code: "orphan",
      label: isConfirmed
        ? "Confirmed Orphan"
        : isInsufficient
        ? "Insufficient scan coverage"
        : "Potential Orphan (Partial scan)",
      tone: isInsufficient ? "amber" : "red",
      priority: highValue ? "Critical" : "High",
    };
  }
  if (count <= lowIncomingMax) {
    return {
      code: "low",
      label: "Low incoming links",
      tone: "amber",
      priority: "Medium",
    };
  }
  if (count <= moderateIncomingMax) {
    return {
      code: "moderate",
      label: "Moderately linked",
      tone: "blue",
      priority: "Low",
    };
  }
  return {
    code: "well_linked",
    label: "Well-linked",
    tone: "green",
    priority: "Low",
  };
}

export function extractRenderedHtmlLinks(html, pageUrl, siteOrigin = "https://www.oracleeyehospital.com") {
  const $ = load(String(html || ""));
  const title = $("title").first().text().trim().slice(0, 390);
  const robotsContent = $('meta[name="robots"]').attr("content") || "";
  const isNoindex = /\bnoindex\b/i.test(robotsContent);

  let sourcePath = normalizeInternalPath(pageUrl, siteOrigin) || "/";
  let resolvedCanonical = null;
  const canonicalAttr = $('link[rel="canonical"]').attr("href");
  if (canonicalAttr) {
    try {
      const absCanon = new URL(canonicalAttr.trim(), pageUrl).toString();
      const canonPath = normalizeInternalPath(absCanon, siteOrigin);
      if (canonPath) {
        resolvedCanonical = canonPath === "/" ? siteOrigin : `${siteOrigin}${canonPath}`;
      }
    } catch {
      // ignore invalid canonical tag
    }
  }

  // Remove executable / non-link containers
  $("script, style, noscript, template").remove();

  const contextualMap = new Map();
  const navSet = new Set();
  const footerSet = new Set();
  let rawContextualCount = 0;

  $("a[href]").each((_, element) => {
    const $el = $(element);
    const rawHref = String($el.attr("href") || "").trim();
    if (!rawHref || rawHref.startsWith("#") || /^(mailto:|tel:|sms:|javascript:|data:)/i.test(rawHref)) {
      return;
    }

    let resolvedUrl;
    try {
      resolvedUrl = new URL(rawHref, pageUrl).toString();
    } catch {
      return;
    }
    const targetPath = normalizeInternalPath(resolvedUrl, siteOrigin);
    if (!targetPath || targetPath === sourcePath) return; // exclude external links & self-links
    if (/\.(?:avif|bmp|css|docx?|eot|gif|ico|jpe?g|js|json|map|mp3|mp4|otf|pdf|png|svg|tiff?|ttf|txt|webm|webp|woff2?|xlsx?|xml|zip)$/i.test(targetPath)) {
      return;
    }

    const isFooter =
      $el.closest('footer, .site-footer, .footer-top, .footer-bottom, [role="contentinfo"]').length > 0;
    const isNav =
      !isFooter &&
      $el.closest('header, nav, .site-header, .main-bar, [role="navigation"], [role="banner"], .breadcrumb, [aria-label*="breadcrumb" i]').length > 0;

    if (isFooter) {
      footerSet.add(targetPath);
      return;
    }
    if (isNav) {
      navSet.add(targetPath);
      return;
    }

    rawContextualCount += 1;
    if (!contextualMap.has(targetPath)) {
      const anchorText = $el.text().replace(/\s+/g, " ").trim().slice(0, 160) || targetPath;
      const sectionHeading = $el
        .closest("section, article, .seo-section, .card, div")
        .find("h1, h2, h3, h4")
        .first()
        .text()
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100);
      const isRelatedWidget = $el.closest('[aria-label="Related eye care pages"]').length > 0;
      contextualMap.set(targetPath, {
        targetPath,
        anchorText,
        section: isRelatedWidget ? "Related Links Widget" : sectionHeading || "Page Body Content",
      });
    }
  });

  return {
    title,
    isNoindex,
    resolvedCanonical,
    contextualOut: Array.from(contextualMap.values()),
    rawContextualCount,
    navOutPaths: Array.from(navSet),
    footerOutPaths: Array.from(footerSet),
  };
}

export function findBestReverseMatchInSnapshot(blockSnapshots, phrases, context = {}) {
  if (!context?.source || !context?.destination) {
    // Fallback compatibility when called in unit tests with simple phrases list
    for (const block of blockSnapshots) {
      for (const node of block.textNodes) {
        for (const entry of phrases) {
          const match = findPhrase(node.data, entry.phrase);
          if (!match) continue;
          return {
            location: block.location,
            locationKey: block.locationKey,
            sectionHeading: block.sectionHeading || "",
            paragraphText: block.paragraphText || node.data,
            matchedPhrase: entry.phrase,
            anchorText: match.text,
            relevance: entry.baseRelevance ?? 0.9,
            matchType: entry.matchType || (entry.isRuleMatch ? "explicit_rule" : "title_topic"),
            ruleId: entry.ruleId ?? null,
            isRuleMatch: Boolean(entry.isRuleMatch),
            span: {
              start: node.startOffset + match.index,
              end: node.startOffset + match.index + match.text.length,
            },
          };
        }
      }
    }
    return null;
  }

  const destProfile = buildDestinationTopicProfile(context.destination);
  const candidates = collectValidTargetMatchesInSnapshot(
    context.source,
    context.destination,
    destProfile,
    blockSnapshots,
    phrases,
    context.scoringConfig || DEFAULT_SCORING_CONFIG
  );
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.evaluation.score - a.evaluation.score || b.matchedPhrase.length - a.matchedPhrase.length);
  return candidates[0];
}


