import test from "node:test";
import assert from "node:assert/strict";
import { load } from "cheerio";
import {
  canonicalTarget,
  classifyOrphanStatus,
  cleanTitleForMatching,
  countPageMainContentWords,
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
  resolvePageLinkCapacity,
  scoreContentRelevance,
  setHtmlAtLocation,
  transformHtmlWithLink,
} from "../src/lib/internalLinkingCore.mjs";
import {
  buildDestinationTopicProfile,
  buildValidatedDestinationPhrases,
  classifyConfidenceBucket,
  evaluateSuggestionRelevance,
  rankAndSelectBestCandidates,
} from "../src/lib/internalLinkingRelevance.mjs";
import {
  classifyKeywordRuleTargetOutcome,
  classifyPageMultiDimensional,
  DEFAULT_TOPIC_CATEGORIES,
  isEligiblePillarCandidate,
  resolveCanonicalAliasOwner,
} from "../src/lib/topicClustersCore.mjs";
import {
  buildSpecificCandidatesForDestination,
  classifyRuleAndDestinationType,
  computeOwnershipScore,
  validateKeywordRuleQueue,
} from "../src/lib/keywordGeneratorCore.mjs";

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
  const source = seoPage({
    h1Title: "Cataract and Modern Lens Care in Moradabad",
    keywords: "cataract surgery, phacoemulsification",
    sections: [{ id: "body", content: "<p>Patients receive advanced cataract surgery with fast recovery and modern intraocular lens evaluation in Moradabad.</p>" }],
  });
  const targets = [
    source,
    seoPage({ id: 2, slug: "cataract-surgery", h1Title: "Cataract Surgery", canonicalUrl: `${origin}/cataract-surgery` }),
    seoPage({ id: 3, slug: "eye-examination", h1Title: "Eye Examination", canonicalUrl: `${origin}/eye-examination`, noindex: true }),
    seoPage({ id: 4, slug: "retina-care", h1Title: "Retina Care", canonicalUrl: `${origin}/retina-care`, status: "draft" }),
  ];
  const rules = [{ id: 8, targetPageId: 2, active: true, keyword: "cataract surgery", anchorVariations: ["cataract treatment"] }];
  const suggestions = generateSuggestions(source, targets, rules, { siteOrigin: origin, maxLinksPerPage: 4, relevanceThreshold: 0.8 });
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].targetPageId, 2);
  assert.equal(suggestions[0].ruleId, 8);
  assert.ok(suggestions[0].relevance >= 0.9);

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
  // Explicit rule ("cataract surgery") takes priority over auto title match
  assert.equal(match.matchedPhrase.toLowerCase(), "cataract surgery");
  const titleOnlyMatch = findBestReverseMatchInSnapshot(snap.blockSnapshots, phrasesForDestination(dest, []));
  assert.ok(titleOnlyMatch);
  assert.equal(titleOnlyMatch.matchedPhrase.toLowerCase(), "cataract surgery in moradabad");
  const score = scoreContentRelevance(dest, source, match.matchedPhrase, {
    paragraphText: "Patients benefit from modern cataract surgery in Moradabad with quick phaco lens recovery.",
  });
  assert.ok(score >= 0.85 && score <= 1);
});

test("negative regression: rejects mismatched topics, generic brands, reviews, checkups, and sub-condition confusions", () => {
  const genericSource = seoPage({
    slug: "best-retina-specialist-in-moradabad",
    h1Title: "Best Retina Specialist in Moradabad",
    keywords: "retina specialist, diabetic retinopathy",
  });

  const negativeCases = [
    {
      anchor: "Oracle Eye Hospital",
      dest: { path: "/blog/understanding-cataract-symptoms-phaco-surgery", title: "Understanding Cataract: Causes, Symptoms, and Modern Phaco Surgery", category: "blog", sourceType: "blog", keywords: "cataract, oracle eye hospital" },
      para: "At Oracle Eye Hospital, modern eye care specialists evaluate cloudy lenses and surgical timing safely.",
    },
    {
      anchor: "Dr. Rachana",
      dest: { path: "/sujata-tomar", title: "Dr. Sujata Tomar — Consultant Ophthalmologist", category: "doctor", sourceType: "static_page", keywords: "doctor, consultant ophthalmologist" },
      para: "Book your retinal consultation with Dr. Rachana for specialized diabetic eye assessment.",
    },
    {
      anchor: "Oracle Eye Hospital",
      dest: { path: "/blog/winter-eye-care-how-to-protect-your-eyes-during-cold-weather", title: "Winter Eye Care", category: "blog", sourceType: "blog", keywords: "Eye Care, Oracle Eye Hospital" },
      para: "At Oracle Eye Hospital, patients receive comprehensive eye examinations and seasonal protection tips throughout winter.",
    },
    {
      anchor: "laser vision correction",
      dest: { path: "/white-spot-in-eye-treatment-in-moradabad", title: "White Spot in Eye Treatment in Moradabad", category: "seo_page", keywords: "white spot in eye treatment, cornea specialist" },
      para: "Patients exploring laser vision correction undergo detailed corneal mapping and refractive thickness evaluation before treatment.",
    },
    {
      anchor: "laser vision correction",
      dest: { path: "/keratoconus-treatment-moradabad", title: "Keratoconus Treatment in Moradabad", category: "seo_page", keywords: "keratoconus treatment, cornea specialist" },
      para: "Modern laser vision correction and LASIK techniques help reshape the cornea accurately for clear specs-free distance vision.",
    },
    {
      anchor: "laser vision correction",
      dest: { path: "/bostonsight-scleral-lens-moradabad", title: "BostonSight Scleral Lens in Moradabad", category: "other", keywords: "scleral lens, irregular cornea treatment" },
      para: "Custom laser vision correction evaluations determine flap suitability and refractive laser safety margins for eligible adults.",
    },
    {
      anchor: "cataract surgery",
      dest: { path: "/eye-hospital-reviews", title: "Eye Hospital Reviews in Moradabad", category: "seo_page", keywords: "eye hospital reviews, patient testimonials" },
      para: "Micro-incision cataract surgery replaces the cloudy natural lens using phacoemulsification with rapid visual rehabilitation.",
    },
    {
      anchor: "cataract surgery",
      dest: { path: "/senior-citizen-eye-checkup-in-moradabad", title: "Senior Citizen Eye Checkup in Moradabad", category: "seo_page", keywords: "senior citizen eye checkup, cataract screening" },
      para: "Blade-free cataract surgery removes cloudy lenses safely and restores sharp vision with foldable intraocular implants.",
    },
    {
      anchor: "dry eyes",
      dest: { path: "/watery-eyes-treatment-in-moradabad", title: "Watery Eyes Treatment in Moradabad", category: "seo_page", keywords: "watery eyes treatment, epiphora, dry eye treatment" },
      para: "Persistent dry eyes cause burning sensations, tear film instability, and discomfort after prolonged digital screen exposure.",
    },
    {
      anchor: "diabetic retinopathy",
      dest: { path: "/eye-care-centre-in-moradabad", title: "Eye Care Centre in Moradabad", category: "seo_page", keywords: "eye care centre, diabetic eye screening, cataract surgery" },
      para: "Early detection of diabetic retinopathy prevents retinal bleeding, macular swelling, and irreversible diabetic vision loss.",
    },
    {
      anchor: "cataract surgery",
      dest: { path: "/cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad", category: "seo_page", keywords: "cataract surgery, phaco surgery" },
      para: "Book an Appointment: Call +919458422606 for cataract surgery.",
    },
  ];

  for (const tc of negativeCases) {
    const res = evaluateSuggestionRelevance({
      source: genericSource,
      destination: { canonicalUrl: `${origin}${tc.dest.path}`, ...tc.dest },
      anchorPhrase: tc.anchor,
      paragraphText: tc.para,
      isRuleMatch: true,
    });
    assert.equal(res.valid, false, `Expected rejection for "${tc.anchor}" -> "${tc.dest.title}", got score=${res.score} (${res.explanation})`);

    const phrases = buildValidatedDestinationPhrases({ canonicalUrl: `${origin}${tc.dest.path}`, ...tc.dest }, [], { includeSynonyms: true });
    if (tc.anchor !== "cataract surgery" || !tc.para.startsWith("Book an Appointment")) {
      const hasBadPhrase = phrases.some((p) => p.phrase.toLowerCase() === tc.anchor.toLowerCase());
      assert.equal(hasBadPhrase, false, `Expected "${tc.anchor}" not to be generated for "${tc.dest.title}"`);
    }
  }
});

test("positive regression: accepts semantically aligned ophthalmology anchors and ranks best canonical destination", () => {
  const positiveCases = [
    {
      source: { h1Title: "Comprehensive Vision Care in Moradabad", slug: "vision-care", keywords: "cataract, lens care" },
      anchor: "cataract surgery",
      dest: { path: "/cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad", category: "seo_page", keywords: "cataract surgery, phaco" },
      para: "Modern micro-incision cataract surgery removes the clouded natural lens safely through phacoemulsification with rapid vision recovery.",
    },
    {
      source: { h1Title: "Specs Removal & Laser Guide", slug: "specs-removal-guide", keywords: "lasik, refractive" },
      anchor: "laser vision correction",
      dest: { path: "/cornea-refractive-service", title: "LASIK & Laser Vision Correction Service", category: "service", keywords: "laser vision correction, lasik surgery" },
      para: "Safe laser vision correction reshapes the cornea using excimer lasers to reduce dependence on eyeglasses and contact lenses.",
    },
    {
      source: { h1Title: "Computer Vision & Tear Film Care", slug: "tear-film-care", keywords: "dry eyes, burning eyes" },
      anchor: "dry eyes",
      dest: { path: "/dry-eye-treatment-in-moradabad", title: "Dry Eye Treatment in Moradabad", category: "seo_page", keywords: "dry eye treatment, meibomian gland" },
      para: "Chronic dry eyes cause stinging, grittiness, and blurry vision when tear film evaporation increases during computer use.",
    },
    {
      source: { h1Title: "Tear Duct & Epiphora Guide", slug: "epiphora-guide", keywords: "watery eyes, tear duct" },
      anchor: "watery eyes",
      dest: { path: "/watery-eyes-treatment-in-moradabad", title: "Watery Eyes Treatment in Moradabad", category: "seo_page", keywords: "watery eyes treatment, epiphora, dcr surgery" },
      para: "Blocked tear ducts often cause persistent watery eyes and tearing that require targeted evaluation and epiphora treatment.",
    },
    {
      source: { h1Title: "Corneal Ectasia Overview", slug: "corneal-ectasia", keywords: "keratoconus, cross linking" },
      anchor: "keratoconus",
      dest: { path: "/keratoconus-treatment-moradabad", title: "Keratoconus Treatment in Moradabad", category: "seo_page", keywords: "keratoconus treatment, cxl" },
      para: "Progressive keratoconus thins and bulges the cornea outward, making early corneal cross-linking essential to stabilize vision.",
    },
    {
      source: { h1Title: "Vision Correction Options", slug: "vision-options", keywords: "contact lenses, glasses" },
      anchor: "contact lenses",
      dest: { path: "/contact-lens-service", title: "Contact Lens Service", category: "service", keywords: "contact lens fitting, contact lenses" },
      para: "Precision-fitted contact lenses provide crisp peripheral vision and comfortable daily wear after an optometry evaluation.",
    },
    {
      source: { h1Title: "Intraocular Lens Options After Cataract", slug: "iol-guide", keywords: "cataract, monofocal iol" },
      anchor: "monofocal IOL",
      dest: { path: "/monofocal-iol-moradabad", title: "Monofocal IOL in Moradabad", category: "seo_page", keywords: "monofocal iol, cataract lens" },
      para: "During cataract lens implantation, a monofocal IOL delivers sharp single-distance focus with minimal nighttime glare or halos.",
    },
    {
      source: { h1Title: "Spectacle Prescription Guide", slug: "spectacle-guide", keywords: "spectacle prescription, vision test" },
      anchor: "spectacle prescription",
      dest: { path: "/spectacle-prescription-moradabad", title: "Spectacle Prescription in Moradabad", category: "seo_page", keywords: "spectacle prescription, refraction test" },
      para: "An accurate spectacle prescription measured through cycloplegic and subjective refraction ensures comfortable reading and distance clarity.",
    },
    {
      source: { h1Title: "Best Retina Specialist in Moradabad", slug: "best-retina-specialist-in-moradabad", keywords: "retina care, eye hospital" },
      anchor: "Oracle Eye Hospital",
      dest: { path: "/", title: "Home — Oracle Eye Hospital", category: "homepage", sourceType: "static_page", keywords: "oracle eye hospital" },
      para: "Patients visit Oracle Eye Hospital in Moradabad for comprehensive sub-specialty retinal diagnostics and compassionate vision care.",
    },
  ];

  for (const tc of positiveCases) {
    const res = evaluateSuggestionRelevance({
      source: tc.source,
      destination: { canonicalUrl: `${origin}${tc.dest.path}`, ...tc.dest },
      anchorPhrase: tc.anchor,
      paragraphText: tc.para,
      matchType: "exact_primary",
    });
    assert.equal(res.valid, true, `Expected positive match for "${tc.anchor}" -> "${tc.dest.title}", rejected: ${res.rejectionReason}`);
    assert.ok(res.score >= 88, `Expected high score (>=88) for "${tc.anchor}", got ${res.score}`);
  }

  // Competing destinations ranking: prefer canonical primary Cataract Surgery over alias or cost page on same occurrence
  const source = seoPage({
    h1Title: "Understanding Lens Surgery",
    keywords: "cataract surgery, phaco",
    sections: [{ id: "main", content: "<p>Modern phacoemulsification cataract surgery safely removes cloudy lenses with quick visual recovery in Moradabad.</p>" }],
  });
  const competingDests = [
    { id: 10, canonicalUrl: `${origin}/cataract-surgery-cost-in-moradabad`, path: "/cataract-surgery-cost-in-moradabad", slug: "cataract-surgery-cost-in-moradabad", title: "Cataract Surgery Cost in Moradabad", keywords: "cataract surgery cost", category: "seo_page", sourceType: "sitemap_only", isEligible: true, isPublished: true, isIndexable: true },
    { id: 11, canonicalUrl: `${origin}/services/cataract-service`, path: "/services/cataract-service", slug: "services/cataract-service", title: "Cataract Service", keywords: "cataract surgery", category: "service", sourceType: "static_page", isEligible: true, isPublished: true, isIndexable: true },
    { id: 12, canonicalUrl: `${origin}/cataract-surgery-in-moradabad`, path: "/cataract-surgery-in-moradabad", slug: "cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad", keywords: "cataract surgery, phaco", category: "seo_page", sourceType: "sitemap_only", isEligible: true, isPublished: true, isIndexable: true },
  ];
  const rankedSuggestions = generateSuggestions(source, [], [], { siteOrigin: origin, destinations: competingDests });
  assert.equal(rankedSuggestions.length, 1);
  assert.equal(rankedSuggestions[0].destinationId, 12);
});

test("specialized destinations block generic anchors unless supported, while matching specialized anchors accurately", () => {
  const genericSource = seoPage({
    slug: "eye-care-moradabad",
    h1Title: "Comprehensive Vision Care",
    keywords: "contact lenses, cataract surgery",
  });

  const dailyDest = { path: "/daily-disposable-contact-lenses", title: "Daily Disposable Contact Lenses in Moradabad", category: "seo_page", keywords: "daily disposable contact lenses, contact lenses" };
  const monthlyDest = { path: "/monthly-contact-lenses", title: "Monthly Contact Lenses in Moradabad", category: "seo_page", keywords: "monthly contact lenses, contact lenses" };
  const aphakicDest = { path: "/pediatric-aphakic-contact-lenses", title: "Pediatric Aphakic Contact Lenses", category: "seo_page", keywords: "pediatric aphakic contact lenses, contact lenses" };
  const mainLensDest = { path: "/contact-lens-service", title: "Contact Lens Service", category: "service", keywords: "contact lenses, contact lens fitting" };
  const bilateralCataractDest = { path: "/cataract-surgery-for-both-eyes", title: "Cataract Surgery for Both Eyes", category: "seo_page", keywords: "cataract surgery for both eyes, bilateral cataract surgery, cataract surgery" };
  const mainCataractDest = { path: "/cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad", category: "seo_page", keywords: "cataract surgery, phaco surgery" };

  // Generic anchors must reject specialized pages without specialized context
  const genericLensPara = "Modern contact lenses provide sharp peripheral focus and comfortable wear after an eye exam.";
  for (const specDest of [dailyDest, monthlyDest, aphakicDest]) {
    const rej = evaluateSuggestionRelevance({
      source: genericSource,
      destination: { canonicalUrl: `${origin}${specDest.path}`, ...specDest },
      anchorPhrase: "contact lenses",
      paragraphText: genericLensPara,
    });
    assert.equal(rej.valid, false, `Expected "contact lenses" to reject specialized "${specDest.title}"`);
  }

  const genericCataractPara = "Stitchless cataract surgery restores clear vision quickly with tiny self-sealing incisions.";
  const bilatRej = evaluateSuggestionRelevance({
    source: genericSource,
    destination: { canonicalUrl: `${origin}${bilateralCataractDest.path}`, ...bilateralCataractDest },
    anchorPhrase: "cataract surgery",
    paragraphText: genericCataractPara,
  });
  assert.equal(bilatRej.valid, false, `Expected "cataract surgery" to reject "${bilateralCataractDest.title}" without bilateral context`);

  // Specialized anchors match their exact specialized pages with high confidence
  const specMatches = [
    ["daily disposable contact lenses", dailyDest, "Hygienic daily disposable contact lenses are ideal for single-use comfort without overnight cleaning solutions."],
    ["monthly contact lenses", monthlyDest, "Breathable silicone-hydrogel monthly contact lenses provide durable all-day comfort over a 30-day wear schedule."],
    ["pediatric aphakic contact lenses", aphakicDest, "Custom pediatric aphakic contact lenses help restore optical focusing power after congenital cataract surgery in infants."],
    ["cataract surgery for both eyes", bilateralCataractDest, "Eligible patients safely complete cataract surgery for both eyes either sequentially or on planned bilateral surgical schedules."],
  ];
  for (const [anchor, dest, para] of specMatches) {
    const ok = evaluateSuggestionRelevance({
      source: genericSource,
      destination: { canonicalUrl: `${origin}${dest.path}`, ...dest },
      anchorPhrase: anchor,
      paragraphText: para,
      matchType: "exact_primary",
    });
    assert.equal(ok.valid, true, `Expected "${anchor}" -> "${dest.title}" to pass, got ${ok.rejectionReason}`);
    assert.ok(ok.score >= 90, `Expected >=90 for "${anchor}", got ${ok.score}`);
  }

  // Competing contact-lens destinations on generic "contact lenses" must choose main Contact Lens Service
  const lensSource = seoPage({
    id: 91,
    slug: "myopia-lens-guide",
    h1Title: "Optical Vision Correction",
    keywords: "contact lenses",
    sections: [{ id: "s1", content: "<p>Breathable daily disposable contact lenses or standard contact lenses fit comfortably after corneal topography.</p>" }],
  });
  const lensSuggestions = generateSuggestions(lensSource, [], [], {
    siteOrigin: origin,
    destinations: [
      { id: 201, canonicalUrl: `${origin}${dailyDest.path}`, slug: "daily-disposable-contact-lenses", ...dailyDest, sourceType: "sitemap_only", isEligible: true, isPublished: true, isIndexable: true },
      { id: 202, canonicalUrl: `${origin}${mainLensDest.path}`, slug: "contact-lens-service", ...mainLensDest, sourceType: "static_page", isEligible: true, isPublished: true, isIndexable: true },
    ],
  });
  assert.ok(lensSuggestions.some((s) => s.destinationId === 202 && s.anchorText.toLowerCase() === "contact lenses"));

  // Main cataract surgery beats bilateral when competing on bare "cataract surgery"
  const catComp = generateSuggestions(
    seoPage({
      id: 92,
      slug: "cat-options",
      h1Title: "Lens Care",
      keywords: "cataract surgery",
      sections: [{ id: "s1", content: "<p>Safe cataract surgery restores crisp vision for patients.</p>" }],
    }),
    [],
    [],
    {
      siteOrigin: origin,
      destinations: [
        { id: 301, canonicalUrl: `${origin}${bilateralCataractDest.path}`, slug: "cataract-surgery-for-both-eyes", ...bilateralCataractDest, sourceType: "sitemap_only", isEligible: true, isPublished: true, isIndexable: true },
        { id: 302, canonicalUrl: `${origin}${mainCataractDest.path}`, slug: "cataract-surgery-in-moradabad", ...mainCataractDest, sourceType: "sitemap_only", isEligible: true, isPublished: true, isIndexable: true },
      ],
    }
  );
  assert.equal(catComp.length, 1);
  assert.equal(catComp[0].destinationId, 302);
});

test("authoritative confidence buckets prevent false high-confidence on invalid/blocked items and explain already-linked occurrences", () => {
  const blockedZero = classifyConfidenceBucket({ valid: false, hardRejected: true, technicalBlocked: false, score: 0 });
  assert.equal(blockedZero.classification, "invalid");
  assert.equal(blockedZero.canApprove, false);
  assert.notEqual(blockedZero.badgeLabel, "High confidence");

  const techBlockedEvenHighScore = classifyConfidenceBucket({ valid: true, hardRejected: false, technicalBlocked: true, score: 96 });
  assert.equal(techBlockedEvenHighScore.classification, "invalid");
  assert.equal(techBlockedEvenHighScore.canApprove, false);
  assert.equal(techBlockedEvenHighScore.badgeLabel, "Blocked");

  const unverified = classifyConfidenceBucket({ valid: true, notValidated: true, score: 92 });
  assert.equal(unverified.classification, "not_validated");
  assert.equal(unverified.canApprove, false);

  const highConf = classifyConfidenceBucket({ valid: true, score: 96, matchType: "exact_primary" });
  assert.equal(highConf.classification, "high_confidence");
  assert.equal(highConf.canApprove, true);

  const rec = classifyConfidenceBucket({ valid: true, score: 91, matchType: "secondary_keyword" });
  assert.equal(rec.classification, "recommended");
  assert.equal(rec.canApprove, true);

  const manual = classifyConfidenceBucket({ valid: true, score: 85, matchType: "title_topic" });
  assert.equal(manual.classification, "manual_review");
  assert.equal(manual.canApprove, true);

  // Already-linked phrase check
  const res = transformHtmlWithLink(
    `<p>Visit <a href="${origin}/cataract-service">cataract surgery</a> today.</p>`,
    "cataract surgery",
    `${origin}/cataract-surgery-in-moradabad`
  );
  assert.equal(res.ok, false);
  assert.equal(res.alreadyAnchoredText, true);
  assert.match(res.reason, /already linked/i);
});

test("topic clusters multi-dimensional classifier preserves page type, detects locations & clinical dimensions, and rejects off-domain pages", () => {
  assert.equal(DEFAULT_TOPIC_CATEGORIES.length, 18);

  const bijnorCataract = classifyPageMultiDimensional({
    path: "/cataract-surgery-in-bijnor",
    title: "Best Cataract Surgery in Bijnor",
    pageType: "seo_page",
    keywords: "phaco surgery, cataract lens",
  });
  assert.equal(bijnorCataract.primaryCategory, "cataract");
  assert.ok(bijnorCataract.secondaryCategories.includes("locations"));
  assert.equal(bijnorCataract.location, "Bijnor");
  assert.equal(bijnorCataract.treatmentType, "Surgical Procedure");
  assert.ok(bijnorCataract.confidence >= 88);

  const dailyLens = classifyPageMultiDimensional({
    path: "/daily-disposable-contact-lenses",
    title: "Daily Disposable Contact Lenses in Moradabad",
    pageType: "seo_page",
    keywords: "daily disposable contact lenses",
  });
  assert.equal(dailyLens.primaryCategory, "contact_lens");
  assert.equal(dailyLens.subcategory, "Daily Disposable Contact Lenses");
  assert.equal(dailyLens.location, "Moradabad");

  // Non-ophthalmology pages MUST NOT be forced into medical clusters
  for (const weird of [
    { path: "/gastric-bypass-surgery-in-moradabad", title: "Gastric Bypass Surgery in Moradabad", pageType: "seo_page" },
    { path: "/nuclear-medicine-center-in-moradabad", title: "Nuclear Medicine Center in Moradabad", pageType: "seo_page" },
    { path: "/cholesterol-and-diabetes-the-hidden-connection", title: "Cholesterol and Diabetes: The Hidden Connection", pageType: "seo_page" },
  ]) {
    const out = classifyPageMultiDimensional(weird);
    assert.equal(out.primaryCategory, null, `Expected "${weird.title}" to stay uncategorized`);
    assert.equal(out.confidenceLevel, "uncertain");
  }

  // Canonical pillar validation
  assert.equal(isEligiblePillarCandidate({ path: "/services/cataract-service", isPublished: true, isIndexable: true, isEligible: true }).eligible, false);
  assert.equal(isEligiblePillarCandidate({ path: "/cataract-service", isPublished: true, isIndexable: false, isEligible: false }).eligible, false);
  assert.equal(isEligiblePillarCandidate({ path: "/cataract-service", isPublished: true, isIndexable: true, isEligible: true }).eligible, true);
});

test("adaptive capacity policy computes word counts, excludes CTA/non-contextual links, supports overrides, and defaults to fixed mode", () => {
  const longProse = Array.from({ length: 120 }, () => "Modern phacoemulsification cataract surgery with intraocular lens evaluation.").join(" "); // 960 words
  const source = seoPage({
    slug: "cataract-guide-long",
    h1Title: "Comprehensive Cataract Surgery Guide",
    canonicalUrl: `${origin}/cataract-guide-long`,
    sections: [
      {
        id: "main",
        content: `<p>${longProse}</p><p><a class="seo-btn-appointment" href="${origin}/appointment">Book Appointment</a> <a href="${origin}/glaucoma-service">glaucoma service</a></p>`,
      },
    ],
  });

  const snap = extractPageScanSnapshot(source, origin, { excludeNonContextualFromLimit: true });
  assert.ok(snap.wordCount >= 900);
  assert.equal(snap.nonContextualCount, 1);
  assert.equal(snap.currentInternalCount, 1); // excludes CTA .seo-btn-appointment anchor

  const fixedCap = resolvePageLinkCapacity(source, { mode: "fixed", fixedMaxLinks: 5 }, snap);
  assert.equal(fixedCap.effectiveMode, "fixed");
  assert.equal(fixedCap.maxLinks, 5);

  const adaptiveCap = resolvePageLinkCapacity(source, { mode: "adaptive", fixedMaxLinks: 5 }, snap);
  assert.equal(adaptiveCap.effectiveMode, "adaptive");
  assert.equal(adaptiveCap.maxLinks, 8); // 601-1000 words -> 8 contextual links

  const overrideCap = resolvePageLinkCapacity(
    source,
    { mode: "adaptive", fixedMaxLinks: 5, perPageOverrides: { "/cataract-guide-long": 14 } },
    snap
  );
  assert.equal(overrideCap.effectiveMode, "override");
  assert.equal(overrideCap.maxLinks, 14);
  assert.equal(countPageMainContentWords(source), snap.wordCount);
});

test("topic classification fixes misclassified non-cataract pages and canonical alias ownership", () => {
  assert.equal(resolveCanonicalAliasOwner("/services/cataract-service"), "/cataract-service");
  assert.equal(resolveCanonicalAliasOwner("/cataract-service"), null);

  const checkupCamp = classifyPageMultiDimensional({
    path: "/free-eye-checkup-camp-moradabad",
    title: "Free Eye Checkup Camp in Moradabad",
    keywords: "free cataract screening, eye checkup camp",
    pageType: "seo_page",
  });
  assert.equal(checkupCamp.primaryCategory, "diagnostics");

  const mediclaim = classifyPageMultiDimensional({
    path: "/mediclaim-eye-surgery-in-moradabad",
    title: "Mediclaim & Cashless Eye Surgery in Moradabad",
    keywords: "cashless cataract surgery insurance, ayushman eye hospital",
    pageType: "seo_page",
  });
  assert.equal(mediclaim.primaryCategory, "hospital_information");

  const astigmatism = classifyPageMultiDimensional({
    path: "/astigmatism-treatment-in-moradabad",
    title: "Astigmatism Treatment in Moradabad",
    keywords: "toric iol cataract, cylindrical power lasik",
    pageType: "seo_page",
  });
  assert.equal(astigmatism.primaryCategory, "lasik");

  const congenital = classifyPageMultiDimensional({
    path: "/congenital-eye-disease-treatment-moradabad",
    title: "Congenital Eye Disease Treatment in Moradabad",
    keywords: "congenital cataract baby eye care",
    pageType: "seo_page",
  });
  assert.equal(congenital.primaryCategory, "pediatric_eye_care");
});

test("keyword generator regression: detects all 27 conflicting phrases across 33/40 cataract fixture rows and enforces ownership/types", () => {
  // Construct exact 40-row / 27-conflicting-phrase / 33-affected regression fixture matching reported Excel audit
  const rows40 = [];
  const destinations40 = Array.from({ length: 40 }, (_, i) => ({
    path: i === 0 ? "/cataract-service" : i === 1 ? "/services/cataract-service" : `/cataract-page-${i + 1}`,
    canonicalUrl: i === 1 ? `${origin}/services/cataract-service` : `${origin}/cataract-page-${i + 1}`,
    title: i < 2 ? "Cataract Service" : `Cataract Destination ${i + 1} in Moradabad`,
    pageType: i >= 38 ? "blog" : "seo_page",
    category: i >= 38 ? "blog" : "seo_page",
    isEligible: true,
    isPublished: true,
    isIndexable: true,
  }));

  // 27 unique shared normalized phrases: first 5 at exact reported frequencies (16, 8, 7, 4, 4), plus 22 pairwise collisions across rows 0..32 (33 affected)
  const shared27 = [
    { phrase: "cataract surgery moradabad", rows: Array.from({ length: 16 }, (_, k) => k) },
    { phrase: "cataract operation cost moradabad", rows: Array.from({ length: 8 }, (_, k) => k + 2) },
    { phrase: "phaco surgery moradabad", rows: Array.from({ length: 7 }, (_, k) => k + 10) },
    { phrase: "phaco surgery", rows: [17, 18, 19, 20] },
    { phrase: "best cataract surgeon moradabad", rows: [21, 22, 23, 24] },
    ...Array.from({ length: 22 }, (_, idx) => {
      const start = 11 + idx; // spans rows 0..32 (33 rows affected; rows 33..39 clean)
      return { phrase: `shared cataract phrase ${idx + 1}`, rows: start >= 32 ? [30, 32] : [start, start + 1] };
    }),
  ];
  assert.equal(shared27.length, 27);

  for (let i = 0; i < 40; i++) {
    const vars = shared27.filter((s) => s.rows.includes(i)).map((s) => s.phrase);
    if (!vars.length) vars.push(`unique specialized cataract phrase ${i + 1}`);
    rows40.push({
      rowNumber: i + 1,
      destinationPath: destinations40[i].path,
      canonicalUrl: destinations40[i].canonicalUrl,
      destinationTitle: destinations40[i].title,
      destinationType: destinations40[i].pageType,
      category: "service",
      primaryTopic: "cataract",
      keyword: vars[0],
      anchorVariations: vars.slice(1),
    });
  }

  const destMap40 = new Map(destinations40.map((d) => [d.path, d]));
  const auditBefore = validateKeywordRuleQueue(rows40, [], {
    destinationsByPath: destMap40,
  });

  const uniqueConflicting = new Set(auditBefore.candidates.flatMap((c) => c.conflictingPhrases || []));
  const affectedRows = auditBefore.candidates.filter(
    (c) => (c.exactKeywordConflicts?.length || 0) > 0 || (c.anchorVariationConflicts?.length || 0) > 0
  );
  assert.equal(uniqueConflicting.size, 27, "All 27 shared phrases must be detected across primary + variations");
  assert.equal(affectedRows.length, 33, "33 of 40 mappings must be flagged with exact/variation conflicts");
  for (const bad of affectedRows) {
    assert.equal(bad.activationEligible, false, "No unresolved conflict may be activationEligible");
  }
  // Canonical alias /services/cataract-service must be flagged as canonical_conflict even aside from keyword conflicts
  assert.equal(auditBefore.candidates[1].validationStatus, "canonical_conflict");

  // Destination type check: blogs with Moradabad in title must NOT become "location"
  const blogType = classifyRuleAndDestinationType({
    path: "/blog/laser-cataract-surgery-vs-traditional-surgery-moradabad",
    title: "Laser Cataract Surgery vs Traditional Surgery in Moradabad",
    pageType: "blog",
    sourceType: "blog",
    location: "Moradabad",
  });
  assert.equal(blogType.destinationType, "blog");
  assert.equal(blogType.ruleCategory, "category");

  // Inactive existing DB rule must ALSO block collisions
  const againstInactive = validateKeywordRuleQueue(
    [
      {
        rowNumber: 1,
        destinationPath: "/cataract-surgery-in-moradabad",
        destinationTitle: "Cataract Surgery in Moradabad",
        destinationType: "seo_page",
        category: "service",
        keyword: "cataract surgery cost",
        anchorVariations: ["phaco cataract surgery"],
      },
    ],
    [
      {
        id: 99,
        keyword: "cataract surgery cost",
        anchorVariations: ["cataract operation cost"],
        active: false,
        destination: { path: "/cataract-surgery-cost-in-moradabad", title: "Cataract Surgery Cost" },
      },
    ],
    {
      destinationsByPath: new Map([
        ["/cataract-surgery-in-moradabad", { path: "/cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad", isEligible: true, isPublished: true, isIndexable: true }],
        ["/cataract-surgery-cost-in-moradabad", { path: "/cataract-surgery-cost-in-moradabad", title: "Cataract Surgery Cost", isEligible: true, isPublished: true, isIndexable: true }],
      ]),
    }
  );
  assert.equal(againstInactive.candidates[0].activationEligible, false);
  assert.ok(againstInactive.candidates[0].exactKeywordConflicts.length > 0);

  // Removing conflicting anchor variation & revalidating makes a clean row activation-eligible
  const fixedRow = validateKeywordRuleQueue(
    [
      {
        rowNumber: 1,
        destinationPath: "/multifocal-iol-cataract-surgery-moradabad",
        destinationTitle: "Multifocal IOL Cataract Surgery in Moradabad",
        destinationType: "seo_page",
        category: "service",
        keyword: "multifocal iol cataract surgery",
        anchorVariations: ["multifocal intraocular lens"],
      },
    ],
    againstInactive.candidates, // unrelated
    {
      destinationsByPath: new Map([
        ["/multifocal-iol-cataract-surgery-moradabad", { path: "/multifocal-iol-cataract-surgery-moradabad", title: "Multifocal IOL Cataract Surgery in Moradabad", isEligible: true, isPublished: true, isIndexable: true }],
      ]),
    }
  );
  assert.equal(fixedRow.candidates[0].activationEligible, true);

  // Weak/mismatched SEO meta keywords must NOT leak onto unrelated specialized pages
  const checkupDest = {
    path: "/cataract-checkup-moradabad",
    title: "Cataract Checkup in Moradabad",
    h1Title: "Cataract Checkup in Moradabad",
    keywords: "cataract surgery, cataract surgery cost, best cataract surgeon, cataract checkup",
    pageType: "seo_page",
    isEligible: true,
    isPublished: true,
    isIndexable: true,
  };
  const builtCheckup = buildSpecificCandidatesForDestination(checkupDest);
  const generatedSet = new Set([
    builtCheckup.recommendedKeyword.toLowerCase(),
    ...builtCheckup.recommendedAnchorVariations.map((v) => v.toLowerCase()),
  ]);
  assert.ok(!generatedSet.has("cataract surgery"), "Checkup page must not steal 'cataract surgery'");
  assert.ok(!generatedSet.has("cataract surgery cost"), "Checkup page must not steal 'cataract surgery cost'");
  assert.ok(!generatedSet.has("best cataract surgeon"), "Checkup page must not steal 'best cataract surgeon'");

  // Ownership scoring ranks specialized owners higher for specialized phrases
  const costPage = { path: "/cataract-surgery-cost-in-moradabad", title: "Cataract Surgery Cost in Moradabad", primaryTopic: "cataract" };
  const generalPage = { path: "/cataract-service", title: "Cataract Service", primaryTopic: "cataract" };
  assert.ok(computeOwnershipScore(costPage, "cataract surgery cost").score > computeOwnershipScore(generalPage, "cataract surgery cost").score);
});

test("cataract specialized destinations (Laser, Micro Incision) never steal generic 'cataract surgery' from active canonical owner", () => {
  const mainCataract = {
    path: "/cataract-surgery-in-moradabad",
    slug: "cataract-surgery-in-moradabad",
    title: "Cataract Surgery in Moradabad",
    keywords: "cataract surgery, phaco surgery",
    category: "seo_page",
  };
  const serviceCataract = {
    path: "/cataract-service",
    slug: "cataract-service",
    title: "Cataract Service",
    keywords: "cataract treatment",
    category: "service",
  };
  const laserCataract = {
    path: "/laser-cataract-surgery-in-moradabad",
    slug: "laser-cataract-surgery-in-moradabad",
    title: "Laser Cataract Surgery in Moradabad for Clearer, Safer Vision",
    keywords: "laser cataract surgery",
    category: "seo_page",
  };
  const micsCataract = {
    path: "/micro-incision-cataract-surgery-in-moradabad",
    slug: "micro-incision-cataract-surgery-in-moradabad",
    title: "Micro Incision Cataract Surgery in Moradabad",
    keywords: "micro incision cataract surgery",
    category: "seo_page",
  };

  const allActiveRules = [
    {
      id: 383,
      active: true,
      keyword: "cataract surgery",
      anchorVariations: ["cataract operation", "cataract surgery in Moradabad"],
      destination: { path: "/cataract-surgery-in-moradabad", title: "Cataract Surgery in Moradabad" },
    },
    {
      id: 542,
      active: true,
      keyword: "laser cataract surgery",
      anchorVariations: ["laser cataract surgery in Moradabad"],
      destination: { path: "/laser-cataract-surgery-in-moradabad", title: "Laser Cataract Surgery in Moradabad" },
    },
    {
      id: 549,
      active: true,
      keyword: "micro incision cataract surgery",
      anchorVariations: ["micro incision cataract surgery in Moradabad"],
      destination: { path: "/micro-incision-cataract-surgery-in-moradabad", title: "Micro Incision Cataract Surgery in Moradabad" },
    },
  ];

  // 1. Laser Cataract and MICS must NOT get generic "cataract surgery" phrase
  const laserPhrases = phrasesForDestination(laserCataract, [allActiveRules[1]], { includeSynonyms: true, allActiveRules })
    .map((p) => p.phrase.toLowerCase());
  const micsPhrases = phrasesForDestination(micsCataract, [allActiveRules[2]], { includeSynonyms: true, allActiveRules })
    .map((p) => p.phrase.toLowerCase());
  const servicePhrases = phrasesForDestination(serviceCataract, [], { includeSynonyms: true, allActiveRules })
    .map((p) => p.phrase.toLowerCase());

  assert.ok(!laserPhrases.includes("cataract surgery"), "Laser Cataract must not steal 'cataract surgery'");
  assert.ok(!micsPhrases.includes("cataract surgery"), "Micro Incision Cataract must not steal 'cataract surgery'");
  assert.ok(!servicePhrases.includes("cataract surgery"), "Cataract Service must not steal active-rule-owned 'cataract surgery'");
  assert.ok(laserPhrases.includes("laser cataract surgery"));
  assert.ok(micsPhrases.includes("micro incision cataract surgery"));

  // 2. General paragraph without laser/MICS context must hard-reject generic "cataract surgery" for specialized pages
  const genericSource = seoPage({ slug: "senior-care", h1Title: "Senior Eye Care" });
  const genericParagraph = "Many older adults need timely cataract surgery to restore comfortable reading and driving vision.";
  const evalLaser = evaluateSuggestionRelevance({
    source: genericSource,
    destination: laserCataract,
    anchorPhrase: "cataract surgery",
    paragraphText: genericParagraph,
    sectionHeading: "Cataract Overview",
  });
  const evalMics = evaluateSuggestionRelevance({
    source: genericSource,
    destination: micsCataract,
    anchorPhrase: "cataract surgery",
    paragraphText: genericParagraph,
    sectionHeading: "Cataract Overview",
  });
  const evalMain = evaluateSuggestionRelevance({
    source: genericSource,
    destination: mainCataract,
    anchorPhrase: "cataract surgery",
    paragraphText: genericParagraph,
    sectionHeading: "Cataract Overview",
    matchType: "explicit_rule",
    isRuleMatch: true,
  });

  assert.equal(evalLaser.valid, false);
  assert.equal(evalLaser.score, 0);
  assert.equal(evalMics.valid, false);
  assert.equal(evalMics.score, 0);
  assert.equal(evalMain.valid, true);
  assert.ok(evalMain.score >= 90);
});

test("adaptive capacity policy allows eligible opportunities above fixed limit (e.g. 6/8 on 900+ word page) while respecting fixed mode when set", () => {
  const longProse = Array.from({ length: 115 }, () => "Modern phacoemulsification cataract surgery with intraocular lens planning.").join(" "); // ~920 words -> adaptive limit 8
  const existingLinks = [1, 2, 3, 4, 5, 6].map((n) => `<a href="${origin}/link-${n}">topic ${n}</a>`).join(" ");
  const longSource = seoPage({
    slug: "cataract-comprehensive-guide",
    h1Title: "Comprehensive Cataract Surgery Guide",
    canonicalUrl: `${origin}/cataract-comprehensive-guide`,
    sections: [{ id: "main", content: `<p>${longProse}</p><p>${existingLinks}</p>` }],
  });

  const snap = extractPageScanSnapshot(longSource, origin, { excludeNonContextualFromLimit: true });
  assert.equal(snap.currentInternalCount, 6);

  const fixedCap = resolvePageLinkCapacity(longSource, { mode: "fixed", fixedMaxLinks: 5 }, snap);
  assert.equal(fixedCap.maxLinks, 5);
  assert.equal(snap.currentInternalCount >= fixedCap.maxLinks, true, "Fixed 5-link limit blocks page with 6 links");

  const adaptiveCap = resolvePageLinkCapacity(longSource, { mode: "adaptive", fixedMaxLinks: 5 }, snap);
  assert.equal(adaptiveCap.effectiveMode, "adaptive");
  assert.equal(adaptiveCap.maxLinks, 8);
  assert.equal(snap.currentInternalCount < adaptiveCap.maxLinks, true, "Adaptive 8-link limit preserves 2 remaining slots");
});

test("findCategorySources plain-text prefilter preserves English, inline-tag, and Unicode matches while skipping misses", () => {
  const cases = [
    {
      html: `<p>Trusted <strong>Cataract Surgery</strong> options in Moradabad.</p>`,
      text: `Trusted Cataract Surgery options in Moradabad.`,
      phrase: "cataract surgery",
      expectPrehit: true,
      expectMatch: true,
    },
    {
      html: `<p>यहाँ मोतियाबिंद का ऑपरेशन सुरक्षित तकनीक से किया जाता है।</p>`,
      text: `यहाँ मोतियाबिंद का ऑपरेशन सुरक्षित तकनीक से किया जाता है।`,
      phrase: "मोतियाबिंद का ऑपरेशन",
      expectPrehit: true,
      expectMatch: true,
    },
    {
      html: `<p>Retinal evaluation and OCT scan services for diabetic patients.</p>`,
      text: `Retinal evaluation and OCT scan services for diabetic patients.`,
      phrase: "cataract surgery",
      expectPrehit: false,
      expectMatch: false,
    },
    {
      // Split across inline tag boundaries passes prefilter safely without forcing a corrupt cross-tag DOM rewrite
      html: `<p>Trusted <strong>Cataract</strong> Surgery options in Moradabad.</p>`,
      text: `Trusted Cataract Surgery options in Moradabad.`,
      phrase: "cataract surgery",
      expectPrehit: true,
      expectMatch: false,
    },
  ];
  for (const c of cases) {
    const pTextLower = c.text.replace(/\s+/g, " ").toLowerCase();
    const phraseLower = c.phrase.replace(/\s+/g, " ").toLowerCase();
    const prehit = pTextLower.includes(phraseLower);
    assert.equal(prehit, c.expectPrehit);
    const tx = transformHtmlWithLink(c.html, c.phrase, `${origin}/cataract-surgery-in-moradabad`);
    assert.equal(Boolean(tx.matchedText), c.expectMatch);
  }
});

test("keyword rule target outcome reconciles canonical aliases, needsReview, utility, mapped, ineligible, and candidates without double-counting", () => {
  const pageByPath = new Map([
    ["/vitreoretinal-service", { path: "/vitreoretinal-service", isPublished: true, isIndexable: true, isEligible: true }],
  ]);

  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/services/vitreoretinal-service", isPublished: true, isIndexable: true, isEligible: true },
      { pageByPath, hasActiveRule: false }
    ).outcome,
    "excludedCanonicalAliases"
  );
  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/retina-redirect", isPublished: true, isIndexable: true, isEligible: true, needsReview: true },
      { pageByPath, hasActiveRule: false }
    ).outcome,
    "excludedNeedsReview"
  );
  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/diabetic-retinopathy-treatment-in-moradabad", isPublished: true, isIndexable: true, isEligible: true },
      { pageByPath, hasActiveRule: true }
    ).outcome,
    "excludedAlreadyMapped"
  );
  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/contact-us", isPublished: true, isIndexable: true, isEligible: true },
      { pageByPath, hasActiveRule: false }
    ).outcome,
    "excludedUtility"
  );
  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/draft-retina", isPublished: false, isIndexable: true, isEligible: false },
      { pageByPath, hasActiveRule: false }
    ).outcome,
    "excludedOther"
  );
  assert.equal(
    classifyKeywordRuleTargetOutcome(
      { path: "/vitreoretinal-service", isPublished: true, isIndexable: true, isEligible: true },
      { pageByPath, hasActiveRule: false }
    ).outcome,
    "candidate"
  );

  // Verify semantic review + manual review + blocked partition cleanly without double-counting
  const sampleQueue = validateKeywordRuleQueue(
    [
      { rowNumber: 1, destinationPath: "/vitreoretinal-service", destinationTitle: "Vitreoretinal Service", destinationType: "service", category: "service", keyword: "vitreoretinal service", anchorVariations: [] },
      { rowNumber: 2, destinationPath: "/retinal-vein-occlusion-treatment-moradabad", destinationTitle: "Retinal Vein Occlusion Treatment", destinationType: "seo_page", category: "service", keyword: "retinal vein occlusion treatment moradabad", anchorVariations: [] },
      { rowNumber: 3, destinationPath: "/best-retina-specialist-in-moradabad-new", destinationTitle: "Best Retina Specialist in Moradabad", destinationType: "seo_page", category: "service", keyword: "Best Retina Specialist in Moradabad", anchorVariations: [] },
    ],
    [
      { id: 592, active: true, keyword: "retinal vein occlusion treatment", anchorVariations: ["retinal vein occlusion treatment in Moradabad"], destination: { path: "/retinal-vein-occlusion-treatment-in-moradabad", title: "Retinal Vein Occlusion Treatment in Moradabad" } },
      { id: 586, active: true, keyword: "retina specialist in moradabad", anchorVariations: [], destination: { path: "/retina-specialist-in-moradabad", title: "Retina Specialist in Moradabad" } },
    ],
    {
      destinationsByPath: new Map([
        ["/vitreoretinal-service", { path: "/vitreoretinal-service", isEligible: true, isPublished: true, isIndexable: true }],
        ["/retinal-vein-occlusion-treatment-moradabad", { path: "/retinal-vein-occlusion-treatment-moradabad", isEligible: true, isPublished: true, isIndexable: true }],
        ["/best-retina-specialist-in-moradabad-new", { path: "/best-retina-specialist-in-moradabad-new", isEligible: true, isPublished: true, isIndexable: true }],
      ]),
    }
  );
  assert.equal(sampleQueue.counts.totalCandidates, 3);
  assert.equal(sampleQueue.counts.readyToActivate, 1);
  assert.equal(sampleQueue.counts.potentialSemanticConflicts, 2);
  assert.equal(sampleQueue.counts.manualReviewRequired, 2);
  assert.equal(sampleQueue.counts.blocked, 0);
  // Crucial invariant: readyToActivate + manualReviewRequired + blocked === totalCandidates (semantic flag never double-counts)
  assert.equal(
    sampleQueue.counts.readyToActivate + sampleQueue.counts.manualReviewRequired + sampleQueue.counts.blocked,
    sampleQueue.counts.totalCandidates
  );
});

test("Topic cluster source-of-truth classification assigns Vitreoretinal / Contoura / Phaco routes beyond raw URL substring matching", async () => {
  const { classifyPageMultiDimensional, DEFAULT_TOPIC_CATEGORIES } = await import("../src/lib/topicClustersCore.mjs");
  const vitreo = classifyPageMultiDimensional(
    { path: "/vitreoretinal-service", title: "Vitreoretinal Service", pageType: "service" },
    DEFAULT_TOPIC_CATEGORIES
  );
  assert.equal(vitreo.primaryCategory, "retina");

  const phaco = classifyPageMultiDimensional(
    { path: "/phaco-service", title: "Phaco & Stitchless Lens Replacement", pageType: "service" },
    DEFAULT_TOPIC_CATEGORIES
  );
  assert.equal(phaco.primaryCategory, "cataract");

  const contoura = classifyPageMultiDimensional(
    { path: "/contoura-vision-service", title: "Contoura Vision Specs Removal", pageType: "service" },
    DEFAULT_TOPIC_CATEGORIES
  );
  assert.equal(contoura.primaryCategory, "lasik");
});

test("Already-linked alias routes and non-contextual links prevent duplicate suggestions while preserving capacity budget", async () => {
  const { expandAliasPaths, extractPageScanSnapshot, generateSuggestions } = await import("../src/lib/internalLinkingCore.mjs");
  const origin = "https://www.oracleeyehospital.com";

  // 1. expandAliasPaths handles multi-segment service & doctor paths cleanly
  const doctorAliases = expandAliasPaths("/doctors/girjesh-kain");
  assert.equal(doctorAliases.has("/girjesh-kain"), true);
  assert.equal(doctorAliases.has("/doctors/girjesh-kain"), true);
  assert.equal(doctorAliases.has("/services/doctors/girjesh-kain"), false);

  const vitreoAliases = expandAliasPaths("/services/vitreoretinal-service");
  assert.equal(vitreoAliases.has("/vitreoretinal-service"), true);
  assert.equal(vitreoAliases.has("/services/vitreoretinal-service"), true);

  // 2. Non-contextual link (.seo-btn / .related-links) is recorded in existingInternalPaths without consuming link capacity
  const srcWithCtaAndAlias = seoPage({
    id: 501,
    slug: "diabetic-retinopathy-care",
    h1Title: "Diabetic Retinopathy Care",
    keywords: "diabetic retinopathy, vitreoretinal service, oct scan",
    sections: [
      {
        id: "s1",
        content: `<p>Consult <a href="${origin}/girjesh-kain">Dr. Girjesh Kain</a> or visit our <a href="${origin}/vitreoretinal-service">Vitreoretinal Service</a>. Book <a class="seo-btn" href="${origin}/oct-scan-in-moradabad">OCT Scan</a> for retinal imaging.</p><p>Modern vitreoretinal service care, oct scan diagnostics, and expert evaluations by Dr. Girjesh Kain protect vision.</p>`,
      },
    ],
  });
  const snap = extractPageScanSnapshot(srcWithCtaAndAlias, origin, { excludeNonContextualFromLimit: true });
  assert.equal(snap.existingInternalPaths.has("/girjesh-kain"), true);
  assert.equal(snap.existingInternalPaths.has("/vitreoretinal-service"), true);
  assert.equal(snap.existingInternalPaths.has("/oct-scan-in-moradabad"), true);
  assert.equal(snap.currentInternalCount, 2); // Only the 2 contextual links count against capacity, NOT .seo-btn
  assert.equal(isKnownRedirect("/services/vitreoretinal-service"), true);
  assert.equal(isKnownRedirect("/doctors/girjesh-kain"), true);
  assert.equal(resolveCanonicalAliasOwner("/doctors/girjesh-kain"), "/girjesh-kain");
  assert.equal(resolveCanonicalAliasOwner("/girjesh-kain"), null);

  // 3. generateSuggestions skips targets whose canonical alias OR CTA link already exists on the source page
  const res = generateSuggestions(srcWithCtaAndAlias, [], [], {
    siteOrigin: origin,
    destinations: [
      {
        id: 21,
        path: "/doctors/girjesh-kain",
        slug: "doctors/girjesh-kain",
        canonicalUrl: `${origin}/doctors/girjesh-kain`,
        title: "Dr. Girjesh Kain",
        category: "doctor",
        sourceType: "static_page",
        isEligible: true,
        isPublished: true,
        isIndexable: true,
      },
      {
        id: 49,
        path: "/services/vitreoretinal-service",
        slug: "services/vitreoretinal-service",
        canonicalUrl: `${origin}/services/vitreoretinal-service`,
        title: "Vitreoretinal Service",
        category: "service",
        sourceType: "static_page",
        isEligible: true,
        isPublished: true,
        isIndexable: true,
      },
      {
        id: 101,
        path: "/oct-scan-in-moradabad",
        slug: "oct-scan-in-moradabad",
        canonicalUrl: `${origin}/oct-scan-in-moradabad`,
        title: "OCT Scan in Moradabad",
        category: "seo_page",
        sourceType: "sitemap_only",
        isEligible: true,
        isPublished: true,
        isIndexable: true,
      },
    ],
    snapshot: snap,
  });
  assert.equal(res.length, 0);
});

test("removeAnchorFromHtml surgically removes only the target hyperlink when newer links exist in the same paragraph", async () => {
  const { expandAliasPaths, removeAnchorFromHtml } = await import("../src/lib/internalLinkingCore.mjs");
  const origin = "https://www.oracleeyehospital.com";
  const htmlWithTwoLinks = `<p>Patients seeking <a href="${origin}/cataract-surgery-in-moradabad">cataract</a> care can also review <a href="${origin}/glaucoma-service">glaucoma care</a> options.</p>`;

  const targetPaths = expandAliasPaths("/cataract-surgery-in-moradabad");
  const stripped = removeAnchorFromHtml(htmlWithTwoLinks, targetPaths, "cataract", origin);
  assert.equal(stripped.ok, true);
  assert.equal(
    stripped.html,
    `<p>Patients seeking cataract care can also review <a href="${origin}/glaucoma-service">glaucoma care</a> options.</p>`
  );

  // Removing a doctor alias /doctors/girjesh-kain when link points to /girjesh-kain
  const doctorHtml = `<p>Consult <a href="${origin}/girjesh-kain">Dr. Girjesh Kain</a> for evaluation.</p>`;
  const docStripped = removeAnchorFromHtml(doctorHtml, expandAliasPaths("/doctors/girjesh-kain"), "Dr. Girjesh Kain", origin);
  assert.equal(docStripped.ok, true);
  assert.equal(docStripped.html, `<p>Consult Dr. Girjesh Kain for evaluation.</p>`);
});
