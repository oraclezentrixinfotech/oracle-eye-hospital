import { load } from "cheerio";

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

function findPhrase(text, phrase) {
  const tokens = String(phrase || "").trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  const escapedPattern = tokens
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const match = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapedPattern})(?=$|[^\\p{L}\\p{N}])`, "iu").exec(String(text || ""));
  if (!match) return null;
  return {
    index: match.index + match[1].length,
    text: match[2],
  };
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
    return {
      ok: false,
      reason: "Text to find was not matched inside eligible paragraph text (or is already inside an existing link, heading, button, or script).",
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
      anchors.push({
        href: String($(element).attr("href") || "").trim(),
        anchorText: $(element).text().trim(),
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
  const segments = String(path || "").split("/").filter(Boolean).map((segment) => segment.toLowerCase());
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

export function extractPageScanSnapshot(source, siteOrigin = "https://www.oracleeyehospital.com") {
  const locations = getContentLocations(source);
  const existingInternalPaths = new Set();
  const anchors = [];
  let currentInternalCount = 0;
  const blockSnapshots = [];

  for (const { location, html } of locations) {
    const $ = load(String(html || ""), null, false);
    $("a").each((anchorIndex, element) => {
      const href = String($(element).attr("href") || "").trim();
      const anchorText = $(element).text().trim();
      anchors.push({ href, anchorText, location: { ...location, anchorIndex } });
      const normPath = normalizeInternalPath(href, siteOrigin);
      if (normPath) {
        existingInternalPaths.add(normPath);
        currentInternalCount += 1;
      }
    });

    const textNodes = [];
    let offset = 0;
    visitDocumentText($, (node) => {
      const text = node.data || "";
      textNodes.push({ data: text, startOffset: offset });
      offset += text.length;
    });

    blockSnapshots.push({
      location,
      locationKey: JSON.stringify(location),
      textNodes,
    });
  }

  return {
    anchors,
    existingInternalPaths,
    currentInternalCount,
    blockSnapshots,
  };
}

function findBestPhraseInSnapshot(blockSnapshots, phrases) {
  let best = null;
  for (const block of blockSnapshots) {
    for (const node of block.textNodes) {
      for (const entry of phrases) {
        const match = findPhrase(node.data, entry.phrase);
        if (!match) continue;
        if (
          !best ||
          entry.phrase.length > best.matchedPhrase.length ||
          (entry.phrase.length === best.matchedPhrase.length && entry.relevance > best.relevance)
        ) {
          best = {
            location: block.location,
            locationKey: block.locationKey,
            matchedPhrase: entry.phrase,
            anchorText: match.text,
            relevance: entry.relevance,
            ruleId: entry.ruleId,
            span: {
              start: node.startOffset + match.index,
              end: node.startOffset + match.index + match.text.length,
            },
          };
        }
        break;
      }
    }
  }
  return best;
}

export function generateSuggestions(source, targets, rules, options = {}) {
  const siteOrigin = options.siteOrigin || "https://www.oracleeyehospital.com";
  const threshold = Number(options.relevanceThreshold ?? 0.55);
  const maxLinks = Math.max(0, Number(options.maxLinksPerPage ?? 5));
  const destinations = Array.isArray(options.destinations) ? options.destinations : [];
  const snapshot = options.snapshot || extractPageScanSnapshot(source, siteOrigin);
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
  const normalizedTargets = [];

  // 1. Unified destinations (preferred registry when supplied)
  for (const dest of destinations) {
    if (!dest || !dest.isEligible || dest.isPublished === false || dest.isIndexable === false) continue;
    const destPath = String(dest.path || "").toLowerCase() || "/";
    if (dest.seoPageId && dest.seoPageId === source.id) continue;
    if (destPath === sourcePath) continue;
    if (seenTargetPaths.has(destPath)) continue;
    seenTargetPaths.add(destPath);
    const matchedRules = new Map();
    for (const r of rulesByDestId.get(dest.id) || []) matchedRules.set(r.id, r);
    if (dest.seoPageId) {
      for (const r of rulesByTargetId.get(dest.seoPageId) || []) matchedRules.set(r.id, r);
    }
    const destRules = Array.from(matchedRules.values());
    normalizedTargets.push({
      targetPageId: dest.seoPageId ?? null,
      destinationId: dest.id,
      slug: dest.slug || "",
      path: destPath,
      canonicalUrl: dest.canonicalUrl,
      h1Title: dest.title || "",
      keywords: dest.keywords || "",
      skipAutoTitleMatch:
        destRules.length === 0 &&
        !dest.seoPageId &&
        (dest.sourceType === "sitemap_only" ||
          ["homepage", "info", "other"].includes(dest.category) ||
          String(dest.title || "").trim().split(/\s+/).length < 2),
      skipAutoKeywordMatch: !dest.seoPageId && (dest.sourceType === "sitemap_only" || ["homepage", "info", "other"].includes(dest.category)),
      rules: destRules,
    });
  }

  // 2. Fallback / direct DB SeoPage targets not already covered by unified destinations
  for (const target of targets || []) {
    if (!target || target.id === source.id || target.status !== "published" || target.noindex) continue;
    const canonical = canonicalTarget(target, siteOrigin);
    if (!canonical) continue;
    const targetPath = canonical.path.toLowerCase();
    if (targetPath === sourcePath || seenTargetPaths.has(targetPath)) continue;
    seenTargetPaths.add(targetPath);
    normalizedTargets.push({
      targetPageId: target.id,
      destinationId: null,
      slug: target.slug,
      path: targetPath,
      canonicalUrl: canonical.href,
      h1Title: target.h1Title || "",
      keywords: target.keywords || "",
      skipAutoTitleMatch: false,
      skipAutoKeywordMatch: false,
      rules: rulesByTargetId.get(target.id) || [],
    });
  }

  const candidates = [];
  for (const target of normalizedTargets) {
    const cleanSlug = String(target.slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
    const targetPathLower = target.path.toLowerCase();
    const alreadyLinked =
      snapshot.existingInternalPaths.has(targetPathLower) ||
      (cleanSlug &&
        (snapshot.existingInternalPaths.has(`/${cleanSlug}`) ||
          snapshot.existingInternalPaths.has(`/services/${cleanSlug}`)));
    if (alreadyLinked) continue;

    const phrases = phrasesForTarget(target, target.rules).filter((entry) => entry.relevance >= threshold);
    if (!phrases.length) continue;

    const bestMatch = findBestPhraseInSnapshot(snapshot.blockSnapshots, phrases);
    if (bestMatch) {
      candidates.push({
        targetPageId: target.targetPageId,
        destinationId: target.destinationId,
        canonicalUrl: target.canonicalUrl,
        targetPath: target.path,
        ...bestMatch,
      });
    }
  }

  // Prioritize longer & higher-relevance phrases and prevent overlapping spans on the same block
  candidates.sort(
    (a, b) =>
      b.matchedPhrase.length - a.matchedPhrase.length ||
      b.relevance - a.relevance
  );

  const accepted = [];
  const usedSpansByLocation = new Map();
  for (const cand of candidates) {
    if (accepted.length >= remaining) break;
    const spans = usedSpansByLocation.get(cand.locationKey) || [];
    const overlaps =
      cand.span &&
      spans.some((existing) => cand.span.start < existing.end && cand.span.end > existing.start);
    if (overlaps) continue;
    if (cand.span) {
      spans.push(cand.span);
      usedSpansByLocation.set(cand.locationKey, spans);
    }
    const { locationKey, span, targetPath, ...cleanCandidate } = cand;
    accepted.push(cleanCandidate);
  }
  return accepted;
}

const OPHTHALMOLOGY_SYNONYM_GROUPS = [
  {
    trigger: /\bcataract\b|\bphaco\b/i,
    phrases: ["cataract surgery", "phacoemulsification", "cataract operation", "blade-free cataract surgery"],
  },
  {
    trigger: /\bglaucoma\b/i,
    phrases: ["glaucoma treatment", "glaucoma care", "optic nerve care", "eye pressure treatment"],
  },
  {
    trigger: /\bdry[\s-]*eyes?\b/i,
    phrases: ["dry eye treatment", "dry eyes clinic", "dry eye syndrome", "dry eyes"],
  },
  {
    trigger: /\blasik\b|\bcornea\b|\brefractive\b/i,
    phrases: ["LASIK eye surgery", "cornea treatment", "refractive surgery", "laser vision correction"],
  },
  {
    trigger: /\bretina\b|\bvitreoretinal\b|\bdiabetic\b/i,
    phrases: ["retina specialist", "retinal treatment", "vitreoretinal service", "diabetic retinopathy"],
  },
  {
    trigger: /\bpediatric\b|\bsquint\b|\bchild\b/i,
    phrases: ["pediatric eye care", "child eye specialist", "squint surgery", "squint treatment"],
  },
  {
    trigger: /\bmyopia\b/i,
    phrases: ["myopia clinic", "myopia control", "nearsightedness treatment"],
  },
  {
    trigger: /\borthoptics\b/i,
    phrases: ["orthoptics service", "binocular vision care", "vision therapy"],
  },
  {
    trigger: /\bcontact[\s-]*lens\b/i,
    phrases: ["contact lens service", "contact lenses"],
  },
  {
    trigger: /\bcomputer[\s-]*vision\b/i,
    phrases: ["computer vision syndrome", "digital eye strain"],
  },
];

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "that", "this", "your", "best", "near", "hospital", "oracle", "eye", "care",
]);

export function cleanTitleForMatching(rawTitle) {
  return String(rawTitle || "")
    .replace(/\s*[|\-–—]\s*Oracle Eye Hospital.*$/i, "")
    .trim()
    .replace(/\s+/g, " ");
}

function tokenizeKeywords(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

export function phrasesForDestination(destination, rules = [], { includeSynonyms = true } = {}) {
  const phrases = [];
  for (const rule of rules || []) {
    if (!rule?.active) continue;
    const values = [rule.keyword, ...(Array.isArray(rule.anchorVariations) ? rule.anchorVariations : [])];
    for (const phrase of values) {
      const cleaned = String(phrase || "").trim().replace(/\s+/g, " ");
      if (cleaned.length >= 3) {
        phrases.push({ phrase: cleaned, baseRelevance: 0.96, ruleId: rule.id, isRuleMatch: true });
      }
    }
  }

  const cleanTitle = cleanTitleForMatching(destination?.title || destination?.h1Title || "");
  if (cleanTitle && cleanTitle.split(/\s+/).length >= 2) {
    phrases.push({ phrase: cleanTitle, baseRelevance: 0.92, ruleId: null, isRuleMatch: false });
    const withoutCity = cleanTitle.replace(/\s+in\s+[a-z\s]+$/i, "").trim();
    if (withoutCity && withoutCity !== cleanTitle && withoutCity.split(/\s+/).length >= 2) {
      phrases.push({ phrase: withoutCity, baseRelevance: 0.84, ruleId: null, isRuleMatch: false });
    }
  }

  const keywords = String(destination?.keywords || "")
    .split(/[,;\n]+/)
    .map((p) => p.trim().replace(/\s+/g, " "))
    .filter((p) => p.length >= 4 && p.split(/\s+/).length <= 8);
  for (const phrase of keywords) {
    phrases.push({ phrase, baseRelevance: 0.8, ruleId: null, isRuleMatch: false });
  }

  if (includeSynonyms) {
    const contextText = `${cleanTitle} ${destination?.slug || ""} ${destination?.keywords || ""}`;
    for (const group of OPHTHALMOLOGY_SYNONYM_GROUPS) {
      if (group.trigger.test(contextText)) {
        for (const syn of group.phrases) {
          phrases.push({ phrase: syn, baseRelevance: 0.72, ruleId: null, isRuleMatch: false });
        }
      }
    }
  }

  const seen = new Set();
  return phrases
    .sort((a, b) => b.phrase.length - a.phrase.length || b.baseRelevance - a.baseRelevance)
    .filter((entry) => {
      const key = entry.phrase.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function scoreContentRelevance(destination, source, matchedPhrase, { baseRelevance = 0.78, isRuleMatch = false } = {}) {
  const destTokens = new Set(tokenizeKeywords(`${destination?.title || ""} ${destination?.keywords || ""}`));
  const sourceTokens = new Set(tokenizeKeywords(`${source?.h1Title || source?.title || ""} ${source?.keywords || ""}`));
  let overlapCount = 0;
  for (const token of destTokens) {
    if (sourceTokens.has(token)) overlapCount += 1;
  }
  const overlapBoost = Math.min(0.06, overlapCount * 0.02);
  const lengthBoost = matchedPhrase.split(/\s+/).length >= 3 ? 0.02 : 0;
  const raw = (isRuleMatch ? Math.max(0.9, baseRelevance) : baseRelevance) + overlapBoost + lengthBoost;
  return Number(Math.min(0.99, Math.max(0.55, raw)).toFixed(2));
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

export function findBestReverseMatchInSnapshot(blockSnapshots, phrases) {
  return findBestPhraseInSnapshot(blockSnapshots, phrases.map((p) => ({
    phrase: p.phrase,
    relevance: p.baseRelevance,
    ruleId: p.ruleId ?? null,
    isRuleMatch: Boolean(p.isRuleMatch),
  })));
}


