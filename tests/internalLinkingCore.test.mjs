import test from "node:test";
import assert from "node:assert/strict";
import { load } from "cheerio";
import {
  canonicalTarget,
  classifyOrphanStatus,
  cleanTitleForMatching,
  extractPageScanSnapshot,
  extractRenderedHtmlLinks,
  findBestReverseMatchInSnapshot,
  findPhraseInHtml,
  generateSuggestions,
  getAnchorLocations,
  getHtmlAtLocation,
  insertAnchor,
  isKnownRedirect,
  isKnownStaticPath,
  normalizeInternalPath,
  phrasesForDestination,
  scoreContentRelevance,
  setHtmlAtLocation,
} from "../src/lib/internalLinkingCore.mjs";

const origin = "https://www.oracleeyehospital.com";

function seoPage(overrides = {}) {
  return {
    id: 1,
    slug: "source-page",
    status: "published",
    noindex: false,
    h1Title: "Source page",
    keywords: "",
    canonicalUrl: `${origin}/source-page`,
    sections: [{ id: "body", content: "<p>We provide cataract surgery in Moradabad.</p>" }],
    faqs: [],
    ...overrides,
  };
}

test("anchor insertion wraps matching text without nesting or changing existing links", () => {
  const html = '<p>Advanced <strong>cataract surgery</strong> is available.</p><h2>cataract surgery</h2><p><a href="/existing">cataract surgery</a></p>';
  const linked = insertAnchor(html, "cataract surgery", `${origin}/cataract-surgery`);
  assert.ok(linked);
  const $ = load(linked);
  assert.equal($(`a[href="${origin}/cataract-surgery"]`).text(), "cataract surgery");
  assert.equal($("a a").length, 0);
  assert.equal($('a[href="/existing"]').text(), "cataract surgery");
  assert.equal($("h2").text(), "cataract surgery");
  assert.equal(findPhraseInHtml('<h2>cataract surgery</h2><a href="/">cataract surgery</a>', ["cataract surgery"]), null);
});

test("suggestion generation excludes self, unpublished, noindex, duplicate, and over-limit targets", () => {
  const source = seoPage({ sections: [{ id: "body", content: "<p>Cataract surgery and eye examination are available.</p>" }] });
  const targets = [
    source,
    seoPage({ id: 2, slug: "cataract-surgery", h1Title: "Cataract Surgery", canonicalUrl: `${origin}/cataract-surgery` }),
    seoPage({ id: 3, slug: "eye-examination", h1Title: "Eye Examination", canonicalUrl: `${origin}/eye-examination`, noindex: true }),
    seoPage({ id: 4, slug: "retina-care", h1Title: "Retina Care", canonicalUrl: `${origin}/retina-care`, status: "draft" }),
  ];
  const rules = [{ id: 8, targetPageId: 2, active: true, keyword: "cataract surgery", anchorVariations: ["cataract treatment"] }];
  const suggestions = generateSuggestions(source, targets, rules, { siteOrigin: origin, maxLinksPerPage: 4, relevanceThreshold: 0.6 });
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].targetPageId, 2);
  assert.equal(suggestions[0].ruleId, 8);

  const alreadyLinked = seoPage({
    sections: [{ id: "body", content: `<p><a href="${origin}/cataract-surgery?ref=manual">Cataract Surgery</a> and eye examination.</p>` }],
  });
  assert.deepEqual(generateSuggestions(alreadyLinked, targets, rules, { siteOrigin: origin }), []);

  const limitReached = seoPage({
    sections: [{ id: "body", content: `<p><a href="${origin}/appointment">Appointment</a><a href="/contact">Contact</a>Cataract Surgery.</p>` }],
  });
  assert.deepEqual(generateSuggestions(limitReached, targets, rules, { siteOrigin: origin, maxLinksPerPage: 2 }), []);
});

test("canonical destinations must be same-origin and match the published route slug", () => {
  assert.equal(canonicalTarget(seoPage(), origin).path, "/source-page");
  assert.equal(canonicalTarget(seoPage({ canonicalUrl: "https://example.org/source-page" }), origin), null);
  assert.equal(canonicalTarget(seoPage({ canonicalUrl: `${origin}/different-route` }), origin), null);
  assert.equal(canonicalTarget(seoPage({ slug: "login", canonicalUrl: `${origin}/login` }), origin), null);
  assert.equal(normalizeInternalPath("http://oracleeyehospital.com/source-page", origin), "/source-page");
  assert.equal(isKnownStaticPath("/appointment"), true);
  assert.equal(isKnownStaticPath("/services/cataract"), true);
  assert.equal(isKnownStaticPath("/services/cataract-service"), true);
  assert.equal(isKnownStaticPath("/missing-seo-page"), false);
  assert.equal(isKnownRedirect("/login"), true);
});

test("content locations can be previewed and updated without replacing other sections", () => {
  const page = seoPage({
    sections: [
      { id: "first", content: "<p>First section.</p>" },
      { id: "second", content: "<p>Second section.</p>" },
    ],
  });
  const location = { kind: "section", sectionIndex: 1, sectionId: "second", field: "content" };
  assert.equal(getHtmlAtLocation(page, location), "<p>Second section.</p>");
  const updated = setHtmlAtLocation(page, location, "<p>Linked second section.</p>");
  assert.equal(updated.sections[0].content, "<p>First section.</p>");
  assert.equal(updated.sections[1].content, "<p>Linked second section.</p>");
  assert.equal(getAnchorLocations(updated).length, 0);
});

test("orphan classification distinguishes contextual orphans, coverage levels, nav-only, low, moderate, and well-linked pages", () => {
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 0, navFooterLinks: 0, scanCoverageComplete: true, coveragePercent: 100, category: "service" }).label,
    "Confirmed Orphan"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 0, navFooterLinks: 0, scanCoverageComplete: false, coveragePercent: 50, category: "service" }).label,
    "Potential Orphan (Partial scan)"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 0, navFooterLinks: 0, scanCoverageComplete: false, coveragePercent: 15, category: "service" }).label,
    "Insufficient scan coverage"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 0, navFooterLinks: 1, scanCoverageComplete: true, coveragePercent: 100 }).label,
    "0 contextual (Nav/Footer only)"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 2, lowIncomingMax: 2, moderateIncomingMax: 5 }).code,
    "low"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 4, lowIncomingMax: 2, moderateIncomingMax: 5 }).code,
    "moderate"
  );
  assert.equal(
    classifyOrphanStatus({ inboundLinks: 6, lowIncomingMax: 2, moderateIncomingMax: 5 }).code,
    "well_linked"
  );
  assert.equal(classifyOrphanStatus({ isPublished: false, inboundLinks: 0 }).code, "unpublished");
});

test("rendered HTML link extractor separates nav/footer from contextual links and normalizes/deduplicates targets", () => {
  const html = `
    <html>
      <head>
        <title>Cataract Surgery | Oracle Eye Hospital</title>
        <link rel="canonical" href="https://www.oracleeyehospital.com/cataract-service/" />
      </head>
      <body>
        <header><nav><a href="/overview">About</a><a href="/blog">Blog</a></nav></header>
        <main>
          <section>
            <h2>Modern Eye Care</h2>
            <p>
              Learn about <a href="/glaucoma-service/">glaucoma service</a>,
              duplicate <a href="https://oracleeyehospital.com/glaucoma-service">glaucoma care</a>,
              relative <a href="dry-eyes-clinic">dry eyes</a>,
              self <a href="/cataract-service">cataract</a>,
              and external <a href="https://example.com/other">external</a>.
            </p>
          </section>
        </main>
        <footer class="site-footer"><a href="/contact-us">Contact</a></footer>
      </body>
    </html>
  `;
  const extracted = extractRenderedHtmlLinks(html, "https://www.oracleeyehospital.com/cataract-service", origin);
  assert.equal(extracted.resolvedCanonical, "https://www.oracleeyehospital.com/cataract-service");
  assert.deepEqual(extracted.navOutPaths, ["/overview", "/blog"]);
  assert.deepEqual(extracted.footerOutPaths, ["/contact-us"]);
  assert.equal(extracted.rawContextualCount, 3); // self-link and external excluded
  assert.deepEqual(
    extracted.contextualOut.map((c) => c.targetPath),
    ["/glaucoma-service", "/dry-eyes-clinic"]
  );
  assert.equal(extracted.contextualOut[0].section, "Modern Eye Care");
});

test("reverse opportunity phrases and relevance matching find contextual paragraph opportunities", () => {
  const dest = {
    title: "Cataract Surgery in Moradabad | Oracle Eye Hospital",
    slug: "cataract-surgery-in-moradabad",
    keywords: "phaco surgery, blade-free cataract",
  };
  assert.equal(cleanTitleForMatching(dest.title), "Cataract Surgery in Moradabad");
  const phrases = phrasesForDestination(dest, [{ id: 12, active: true, keyword: "cataract surgery", anchorVariations: [] }]);
  const source = seoPage({
    id: 99,
    slug: "eye-care-guide",
    h1Title: "Complete Eye Care & Phaco Guide",
    keywords: "cataract, vision care",
    sections: [{ id: "intro", content: "<p>Patients benefit from modern cataract surgery in Moradabad with quick recovery.</p>" }],
  });
  const snap = extractPageScanSnapshot(source, origin);
  const match = findBestReverseMatchInSnapshot(snap.blockSnapshots, phrases);
  assert.ok(match);
  assert.equal(match.matchedPhrase.toLowerCase(), "cataract surgery in moradabad");
  const score = scoreContentRelevance(dest, source, match.matchedPhrase, { baseRelevance: match.relevance });
  assert.ok(score >= 0.85 && score <= 0.99);
});
