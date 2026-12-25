import test from "node:test";
import assert from "node:assert/strict";
import { load } from "cheerio";
import {
  canonicalTarget,
  findPhraseInHtml,
  generateSuggestions,
  getAnchorLocations,
  getHtmlAtLocation,
  insertAnchor,
  isKnownRedirect,
  isKnownStaticPath,
  normalizeInternalPath,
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
