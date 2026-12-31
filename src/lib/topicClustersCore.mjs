/**
 * Multi-dimensional Ophthalmology Topic Cluster & Category Classification Engine.
 * Keeps existing Page Type strictly separate from Medical Categories, Subcategories,
 * Conditions, Treatments, Diagnostics, Locations, Search Intent, and Cluster Role.
 */

import {
  cleanTitleForMatching,
  classifySearchIntent,
  detectTopicProfileFromText,
} from "./internalLinkingRelevance.mjs";

export const DEFAULT_TOPIC_CATEGORIES = [
  {
    id: "cataract",
    name: "Cataract",
    description: "Phacoemulsification, blade-free cataract surgery, IOL lens implants, and post-cataract laser care.",
    color: "#0f766e",
    subcategories: [
      "Phaco & Stitchless Cataract Surgery",
      "Monofocal, Multifocal & Toric IOLs",
      "Bilateral & Pediatric Cataract",
      "YAG Laser Capsulotomy",
      "Cataract Cost & Insurance",
    ],
  },
  {
    id: "retina",
    name: "Retina",
    description: "Vitreoretinal surgery, diabetic retinopathy, AMD, macular care, anti-VEGF injections, and retinal laser.",
    color: "#0369a1",
    subcategories: [
      "Diabetic Retinopathy",
      "Macular Edema & AMD",
      "Anti-VEGF & Intravitreal Injections",
      "Retinal Detachment & Vitrectomy",
      "Retinal Vascular & Uveitis Care",
    ],
  },
  {
    id: "lasik",
    name: "LASIK",
    description: "Laser vision correction, Contoura, specs removal, PRK, ICL surgery, and refractive error care.",
    color: "#6d28d9",
    subcategories: [
      "LASIK & Contoura Vision",
      "ICL & High Myopia Correction",
      "PRK & Surface Ablation",
      "Spectacle Prescription & Refraction",
    ],
  },
  {
    id: "cornea",
    name: "Cornea",
    description: "Keratoconus, corneal cross-linking (CXL), corneal ulcers, white spot in eye, and corneal transplants.",
    color: "#0284c7",
    subcategories: [
      "Keratoconus & Cross-Linking (CXL)",
      "Corneal Ulcer & White Spot",
      "Corneal Transplant & Keratoplasty",
      "Cornea Surface Disorders",
    ],
  },
  {
    id: "glaucoma",
    name: "Glaucoma",
    description: "Intraocular pressure management, selective laser trabeculoplasty (SLT), iridotomy, and trabeculectomy.",
    color: "#b45309",
    subcategories: [
      "Open & Angle-Closure Glaucoma",
      "SLT & Laser Iridotomy",
      "Trabeculectomy & Glaucoma Surgery",
      "Optic Nerve & IOP Monitoring",
    ],
  },
  {
    id: "contact_lens",
    name: "Contact Lens",
    description: "Daily disposable, monthly, toric, RGP, orthokeratology, BostonSight scleral, and pediatric aphakic lenses.",
    color: "#0d9488",
    subcategories: [
      "General Contact Lens Service",
      "Daily Disposable Contact Lenses",
      "Monthly Contact Lenses",
      "Scleral & BostonSight Lenses",
      "Pediatric Aphakic & RGP Lenses",
    ],
  },
  {
    id: "dry_eye",
    name: "Dry Eye",
    description: "Tear film dysfunction, Meibomian gland care, digital eye strain, Computer Vision Syndrome, and watery eyes.",
    color: "#0891b2",
    subcategories: [
      "Dry Eye Syndrome Treatment",
      "Computer Vision Syndrome",
      "Tear Film & Meibomian Gland Care",
      "Watery Eyes & Epiphora",
    ],
  },
  {
    id: "myopia",
    name: "Myopia",
    description: "Childhood myopia progression control, high myopia care, and optical/orthokeratology myopia management.",
    color: "#4338ca",
    subcategories: [
      "Myopia Control Clinic",
      "Childhood Nearsightedness",
      "High Myopia Care",
    ],
  },
  {
    id: "pediatric_eye_care",
    name: "Pediatric Eye Care",
    description: "Child eye screening, amblyopia (lazy eye), pediatric cataract, ROP screening, and congenital eye disorders.",
    color: "#be185d",
    subcategories: [
      "Pediatric Ophthalmology",
      "Amblyopia & Lazy Eye",
      "Infant & School Vision Screening",
    ],
  },
  {
    id: "squint",
    name: "Squint",
    description: "Strabismus surgery, crossed eyes, orthoptics, double vision (diplopia), and binocular vision therapy.",
    color: "#9333ea",
    subcategories: [
      "Squint & Strabismus Surgery",
      "Orthoptics & Vision Therapy",
      "Diplopia & Binocular Vision",
    ],
  },
  {
    id: "oculoplasty",
    name: "Oculoplasty",
    description: "DCR tear duct surgery, pterygium, eyelid ptosis, chalazion/stye removal, and orbital reconstruction.",
    color: "#c2410c",
    subcategories: [
      "DCR & Tear Duct Surgery",
      "Pterygium & Lid Lesion Surgery",
      "Ptosis, Chalazion & Eyelid Care",
    ],
  },
  {
    id: "diagnostics",
    name: "Diagnostics",
    description: "OCT scan, fluorescein angiography (FFA), fundus exam, perimetry, topography, biometry, and eye checkups.",
    color: "#2563eb",
    subcategories: [
      "OCT & Retinal Imaging",
      "Fluorescein Angiography & Fundus Exam",
      "Visual Field & Corneal Topography",
      "Senior, Corporate & Pre-Employment Checkups",
    ],
  },
  {
    id: "general_eye_care",
    name: "General Eye Care",
    description: "General vision symptoms, eye allergy/infection, red eye, blurred vision, seasonal and preventive eye wellness.",
    color: "#15803d",
    subcategories: [
      "Common Eye Symptoms & Red Eye",
      "Allergy, Conjunctivitis & Infection",
      "Seasonal & Preventive Eye Wellness",
    ],
  },
  {
    id: "doctors",
    name: "Doctors",
    description: "Ophthalmology consultants, eye surgeons, optometrist team, and leadership profiles.",
    color: "#0f172a",
    subcategories: [
      "Ophthalmologists & Surgeons",
      "Optometrist Team",
      "Hospital Leadership",
    ],
  },
  {
    id: "locations",
    name: "Locations",
    description: "Hospital branches, Moradabad service hubs, and regional patient catchment location pages.",
    color: "#475569",
    subcategories: [
      "Moradabad Hubs",
      "Regional Catchment Cities",
    ],
  },
  {
    id: "hospital_information",
    name: "Hospital Information",
    description: "About Oracle Eye Hospital, chairman message, cashless/insurance, reviews, gallery, and appointments.",
    color: "#334155",
    subcategories: [
      "About, Leadership & Facilities",
      "Cashless, Insurance & Billing",
      "Appointments, Contact & Reviews",
      "Charitable & Community Outreach",
    ],
  },
  {
    id: "career",
    name: "Career",
    description: "Optometry internships, fellowships, academic training, and hospital career opportunities.",
    color: "#64748b",
    subcategories: [
      "Optometry Internship & Fellowships",
      "Clinical & Hospital Careers",
    ],
  },
  {
    id: "patient_resources",
    name: "Patient Resources",
    description: "Eye donation pledges, educational blogs, surgery FAQs, second opinions, and recovery guides.",
    color: "#0f766e",
    subcategories: [
      "Eye Donation & Eye Bank",
      "Patient Guides & Educational Blogs",
      "Post-Op Care & Second Opinion",
    ],
  },
];

const LOCATION_PATTERNS = [
  { name: "Moradabad", re: /\bmoradabad\b/i },
  { name: "Bijnor", re: /\bbijnor\b/i },
  { name: "Chandausi", re: /\bchandausi\b/i },
  { name: "Rampur", re: /\brampur\b/i },
  { name: "Sambhal", re: /\bsambhal\b/i },
  { name: "Amroha", re: /\bamroha\b/i },
  { name: "Kashipur", re: /\bkashipur\b/i },
  { name: "Gajraula", re: /\bgajraula\b/i },
  { name: "Dhampur", re: /\bdhampur\b/i },
  { name: "Thakurdwara", re: /\bthakurdwara\b/i },
  { name: "Nagina", re: /\bnagina\b/i },
  { name: "Bareilly", re: /\bbareilly\b/i },
  { name: "Bilari", re: /\bbilari\b/i },
  { name: "Hasanpur", re: /\bhasanpur\b/i },
  { name: "Noida", re: /\bnoida\b/i },
  { name: "Western UP", re: /\bwestern[\s-]+u\.?p\.?|uttar[\s-]+pradesh\b/i },
];

// Clearly off-domain / non-ophthalmology entities that MUST NOT be forced into medical clusters
const NON_OPHTHALMOLOGY_RE = /\b(gastric[\s-]+bypass|bariatric|nuclear[\s-]+medicine|pet[\s-]+ct|cholesterol|cardiac|orthopedic|kidney[\s-]+stone)\b/i;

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
  "/girjesh-kain": "/doctors/girjesh-kain",
  "/rachana": "/doctors/rachana",
  "/ramesh-kumar": "/doctors/ramesh-kumar",
  "/sujata-tomar": "/doctors/sujata-tomar",
};

const KNOWN_ALIAS_NON_CANONICAL_PATHS = new Set(Object.keys(ALIAS_CANONICAL_OWNER));

export const KEYWORD_GENERATOR_UTILITY_PATHS = new Set([
  "/contact-us",
  "/appointment",
  "/awards",
  "/publications",
  "/testimonials",
  "/photo-gallery",
  "/video-gallery",
]);

export function resolveCanonicalAliasOwner(pathValue) {
  const clean = String(pathValue || "/").replace(/\/+$/, "").toLowerCase() || "/";
  return ALIAS_CANONICAL_OWNER[clean] || null;
}

/**
 * Authoritative shared classifier determining whether a destination page is an actionable
 * missing-keyword-rule target or which mutually-exclusive exclusion bucket it falls into.
 */
export function classifyKeywordRuleTargetOutcome(
  page,
  { pageByPath = null, hasActiveRule = false, ignoreUtility = false, ignoreAlreadyMapped = false } = {}
) {
  const pathLower = String(page?.path || "/").replace(/\/+$/, "").toLowerCase() || "/";
  if (!page?.isPublished || !page?.isIndexable || !page?.isEligible) {
    return {
      eligible: false,
      outcome: "excludedOther",
      canonicalOwnerPath: null,
      reason: "Unpublished, noindex, or ineligible destination.",
    };
  }
  const canonicalOwnerPath = resolveCanonicalAliasOwner(pathLower);
  if (canonicalOwnerPath) {
    const ownerEntry = pageByPath?.get ? pageByPath.get(canonicalOwnerPath) : null;
    if (!pageByPath || (ownerEntry && ownerEntry.isPublished && ownerEntry.isEligible)) {
      return {
        eligible: false,
        outcome: "excludedCanonicalAliases",
        canonicalOwnerPath,
        reason: `Canonical alias of ${canonicalOwnerPath}; excluded from duplicate rule generation.`,
      };
    }
  }
  if (page?.needsReview) {
    return {
      eligible: false,
      outcome: "excludedNeedsReview",
      canonicalOwnerPath: null,
      reason: page?.conflictWarning || "Destination flagged for review during sitemap/eligibility check.",
    };
  }
  if (!ignoreAlreadyMapped && hasActiveRule) {
    return {
      eligible: false,
      outcome: "excludedAlreadyMapped",
      canonicalOwnerPath: null,
      reason: "Already has an active keyword rule in Keyword Mappings.",
    };
  }
  if (!ignoreUtility && KEYWORD_GENERATOR_UTILITY_PATHS.has(pathLower)) {
    return {
      eligible: false,
      outcome: "excludedUtility",
      canonicalOwnerPath: null,
      reason: "Utility/non-landing page excluded from broad auto-generation.",
    };
  }
  return { eligible: true, outcome: "candidate", canonicalOwnerPath: null, reason: null };
}

export function slugifyCategoryId(name) {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

export function extractLocationEntity(text, pathValue = "") {
  const input = `${text || ""} ${String(pathValue || "").replace(/[-_/]+/g, " ")}`;
  for (const loc of LOCATION_PATTERNS) {
    if (loc.re.test(input)) return loc.name;
  }
  return null;
}

export function extractMedicalDimensions(text, pathValue = "") {
  const combined = `${text || ""} ${String(pathValue || "").replace(/[-_/]+/g, " ")}`.toLowerCase();

  let medicalCondition = null;
  if (/\bdiabetic[\s-]+retinopathy\b/i.test(combined)) medicalCondition = "Diabetic Retinopathy";
  else if (/\b(wet|dry)[\s-]+amd\b|\bmacular[\s-]+degeneration\b/i.test(combined)) medicalCondition = "Age-Related Macular Degeneration";
  else if (/\bmacular[\s-]+edema\b/i.test(combined)) medicalCondition = "Macular Edema";
  else if (/\bretinal[\s-]+detachment\b/i.test(combined)) medicalCondition = "Retinal Detachment";
  else if (/\bretinal[\s-]+vein[\s-]+occlusion\b/i.test(combined)) medicalCondition = "Retinal Vein Occlusion";
  else if (/\buveitis\b/i.test(combined)) medicalCondition = "Uveitis";
  else if (/\bcataract|motiyabind\b/i.test(combined)) medicalCondition = "Cataract";
  else if (/\bglaucoma|kala[\s-]+motia\b/i.test(combined)) medicalCondition = "Glaucoma";
  else if (/\bkeratoconus\b/i.test(combined)) medicalCondition = "Keratoconus";
  else if (/\b(white[\s-]+spot|corneal[\s-]+ulcer|corneal[\s-]+scar)\b/i.test(combined)) medicalCondition = "Corneal Ulcer / Opacity";
  else if (/\bpterygium\b/i.test(combined)) medicalCondition = "Pterygium";
  else if (/\bcomputer[\s-]+vision[\s-]+syndrome|digital[\s-]+eye[\s-]+strain\b/i.test(combined)) medicalCondition = "Computer Vision Syndrome";
  else if (/\bwatery[\s-]+eyes?|epiphora|blocked[\s-]+tear[\s-]+duct\b/i.test(combined)) medicalCondition = "Epiphora / Blocked Tear Duct";
  else if (/\bdry[\s-]+eyes?\b/i.test(combined)) medicalCondition = "Dry Eye Syndrome";
  else if (/\bmyopia|nearsightedness\b/i.test(combined)) medicalCondition = "Myopia";
  else if (/\bsquint|strabismus|bhengapan\b/i.test(combined)) medicalCondition = "Strabismus (Squint)";
  else if (/\bamblyopia|lazy[\s-]+eye\b/i.test(combined)) medicalCondition = "Amblyopia";
  else if (/\bdiplopia|double[\s-]+vision\b/i.test(combined)) medicalCondition = "Diplopia";
  else if (/\b(ptosis|chalazion|stye)\b/i.test(combined)) medicalCondition = "Eyelid Disorder (Ptosis / Chalazion)";
  else if (/\bnight[\s-]+blindness|nyctalopia\b/i.test(combined)) medicalCondition = "Night Blindness";
  else if (/\bconjunctivitis|red[\s-]+eye|eye[\s-]+allergy|eye[\s-]+infection\b/i.test(combined)) medicalCondition = "Conjunctivitis / Ocular Allergy";

  let treatmentType = null;
  if (/\b(phaco|phacoemulsification|vitrectomy|trabeculectomy|dcr[\s-]+surgery|pterygium[\s-]+surgery|keratoplasty|corneal[\s-]+transplant|squint[\s-]+surgery|cataract[\s-]+surgery|cataract[\s-]+operation|icl[\s-]+surgery|surgery)\b/i.test(combined)) {
    treatmentType = "Surgical Procedure";
  } else if (/\b(lasik|contoura|prk|laser|slt|iridotomy|capsulotomy|cross[\s-]+linking|cxl)\b/i.test(combined)) {
    treatmentType = "Laser / Refractive Procedure";
  } else if (/\b(anti[\s-]+vegf|intravitreal|injection)\b/i.test(combined)) {
    treatmentType = "Intravitreal Injection Therapy";
  } else if (/\b(scleral[\s-]+lens|bostonsight|contact[\s-]+lens|rgp|orthokeratology|iol|monofocal|multifocal|toric)\b/i.test(combined)) {
    treatmentType = "Optical / Prosthetic Lens";
  } else if (/\b(treatment|therapy|orthoptics|management|drops|clinic|service)\b/i.test(combined)) {
    treatmentType = "Clinical / Medical Management";
  }

  let diagnosticProcedure = null;
  if (/\boct\b|optical[\s-]+coherence[\s-]+tomography/i.test(combined)) diagnosticProcedure = "OCT Scan";
  else if (/\bfluorescein[\s-]+angiography|ffa\b/i.test(combined)) diagnosticProcedure = "Fluorescein Angiography (FFA)";
  else if (/\bfundus[\s-]+examination|fundus\b/i.test(combined)) diagnosticProcedure = "Fundus Examination";
  else if (/\bvisual[\s-]+field|perimetry\b/i.test(combined)) diagnosticProcedure = "Visual Field / Perimetry";
  else if (/\bcorneal[\s-]+topography\b/i.test(combined)) diagnosticProcedure = "Corneal Topography";
  else if (/\brefraction|spectacle[\s-]+prescription\b/i.test(combined)) diagnosticProcedure = "Refraction & Prescription Testing";
  else if (/\b(checkup|screening|eye[\s-]+test|vision[\s-]+test|biometry|scan)\b/i.test(combined)) diagnosticProcedure = "Diagnostic Eye Screening";

  return { medicalCondition, treatmentType, diagnosticProcedure };
}

export function isEligiblePillarCandidate(page) {
  if (!page) return { eligible: false, reason: "Page record not found." };
  if (!page.isPublished) return { eligible: false, reason: "Draft/unpublished pages cannot be pillar pages." };
  if (!page.isIndexable) return { eligible: false, reason: "Noindex pages cannot be pillar pages." };
  if (!page.isEligible) return { eligible: false, reason: "Non-canonical or broken pages cannot be pillar pages." };
  const p = String(page.path || "/").toLowerCase();
  if (KNOWN_ALIAS_NON_CANONICAL_PATHS.has(p)) {
    return { eligible: false, reason: `Duplicate alias route (${p}) cannot be selected; choose the primary canonical URL.` };
  }
  if (page.conflictWarning && /duplicate title|duplicate alias|canonical does not match/i.test(page.conflictWarning)) {
    return { eligible: false, reason: `Resolve canonical/duplicate conflict first: ${page.conflictWarning}` };
  }
  return { eligible: true, reason: null };
}

/**
 * Automatically classifies a single page across medical cluster, subcategories,
 * clinical dimensions, location, intent, role, and confidence without forcing
 * unrelated / non-ophthalmology pages into clinical clusters.
 */
export function classifyPageMultiDimensional(page, categories = DEFAULT_TOPIC_CATEGORIES) {
  const pathValue = String(page?.path || (page?.slug ? `/${page.slug}` : "/")).toLowerCase();
  const rawTitle = String(page?.title || page?.h1Title || "");
  const cleanTitle = cleanTitleForMatching(rawTitle);
  const keywords = String(page?.keywords || "");
  const headingText = String(page?.headingsText || "");
  const bodySnippet = String(page?.bodySnippet || "");
  const pageType = String(page?.pageType || page?.category || "other");
  const slugWords = pathValue.replace(/[-_/]+/g, " ");
  const titleSlugInput = `${cleanTitle} ${slugWords}`.trim();
  const fullEvidence = `${titleSlugInput} ${keywords} ${headingText} ${bodySnippet}`.trim();

  const validCatIds = new Set((categories || DEFAULT_TOPIC_CATEGORIES).map((c) => c.id));
  const location = extractLocationEntity(fullEvidence, pathValue);
  const { medicalCondition, treatmentType, diagnosticProcedure } = extractMedicalDimensions(fullEvidence, pathValue);
  const { searchIntent } = classifySearchIntent({
    path: pathValue,
    title: rawTitle,
    sourceType: page?.sourceType,
    category: pageType,
  });

  // Guard: never force clearly non-ophthalmology pages into clinical eye clusters
  if (NON_OPHTHALMOLOGY_RE.test(titleSlugInput)) {
    return {
      primaryCategory: null,
      secondaryCategories: location ? ["locations"].filter((id) => validCatIds.has(id)) : [],
      subcategory: null,
      medicalCondition: null,
      treatmentType: null,
      diagnosticProcedure: null,
      location,
      searchIntent,
      clusterRole: "supporting",
      confidence: 20,
      confidenceLevel: "uncertain",
      classificationReason: "Non-ophthalmology entity detected in title/slug; left uncategorized for administrator review.",
      manualOverride: false,
    };
  }

  let primaryCategory = null;
  let subcategory = null;
  const secondarySet = new Set();
  let confidence = 85;
  let reason = "";

  // 1. Career & Academic
  if (/\b(internship|fellowship|career|jobs?|academic|optometry[\s-]+program|comprehensive[\s-]+internship)\b/i.test(titleSlugInput)) {
    primaryCategory = "career";
    subcategory = /internship|fellowship|academic/i.test(titleSlugInput)
      ? "Optometry Internship & Fellowships"
      : "Clinical & Hospital Careers";
    confidence = 95;
    reason = "Title/slug focuses on academic training or hospital careers.";
  }
  // 2. Doctors & Optometrists
  else if (
    pageType === "doctor" ||
    searchIntent === "doctor" ||
    pathValue.startsWith("/doctors/") ||
    /\b(dr\.?\s+[a-z]{2,}|doctor[\s-]+team|optometrist[\s-]+team|girjesh|rachana|ramesh[\s-]+kumar|sujata[\s-]+tomar)\b/i.test(titleSlugInput)
  ) {
    primaryCategory = "doctors";
    subcategory = /optometrist/i.test(titleSlugInput)
      ? "Optometrist Team"
      : /founder|director|chairman/i.test(titleSlugInput)
      ? "Hospital Leadership"
      : "Ophthalmologists & Surgeons";
    confidence = 96;
    reason = "Doctor or optometrist specialist profile page.";
  }
  // 3. Hospital Information (About, Chairman, Cashless, Mediclaim/Insurance, Reviews, Contact, Appointment, Charitable)
  else if (
    pathValue === "/" ||
    /^\/(overview|chairman-message|contact-us|appointment|cashless-facility|cashlessfacility|charitable-wings|community-outreach|photo-gallery|video-gallery|testimonials|publications|eye-hospital-reviews|awards|mediclaim-eye-surgery)/i.test(pathValue) ||
    /\b(chairman[\s-]+message|cashless|charitable|community[\s-]+outreach|testimonials?|reviews?|awards?|book[\s-]+appointment|photo[\s-]+gallery|video[\s-]+gallery)\b/i.test(titleSlugInput) ||
    (/\b(mediclaim|tpa|health[\s-]+insurance)\b/i.test(titleSlugInput) && !/\b(cataract|glaucoma|retina|lasik|cornea)\b/i.test(titleSlugInput))
  ) {
    primaryCategory = "hospital_information";
    if (/cashless|insurance|mediclaim|tpa/i.test(titleSlugInput)) subcategory = "Cashless, Insurance & Billing";
    else if (/charitable|community|outreach/i.test(titleSlugInput)) subcategory = "Charitable & Community Outreach";
    else if (/appointment|contact|review|testimonial|award/i.test(titleSlugInput)) subcategory = "Appointments, Contact & Reviews";
    else subcategory = "About, Leadership & Facilities";
    confidence = 94;
    reason = "Institutional, cashless/mediclaim insurance, facility, or contact information page.";
  }
  // 3B. Broad Eye Checkup Camps & Preventive Screening (must NOT fall back to Cataract just because keywords mention cataract screening)
  else if (
    /\b(free[\s-]+eye[\s-]+checkup|eye[\s-]+checkup[\s-]+camp|eye[\s-]+camp|screening[\s-]+camp|senior[\s-]+citizen[\s-]+eye|corporate[\s-]+eye|pre[\s-]+employment[\s-]+eye)\b/i.test(titleSlugInput) &&
    !/\b(cataract|glaucoma|retina)\b/i.test(titleSlugInput)
  ) {
    primaryCategory = "diagnostics";
    subcategory = "Senior, Corporate & Pre-Employment Checkups";
    if (/camp|free/i.test(titleSlugInput)) secondarySet.add("general_eye_care");
    confidence = 93;
    reason = "Title/slug covers general diagnostic eye screening or community checkup camp.";
  }
  // 3C. Broad Congenital & Pediatric Eye Disorders (before cataract/glaucoma keyword fallback)
  else if (
    /\b(congenital[\s-]+eye[\s-]+disease|newborn[\s-]+eye|infant[\s-]+eye|baby[\s-]+eye[\s-]+problem)\b/i.test(titleSlugInput) &&
    !/\b(cataract|glaucoma)\b/i.test(titleSlugInput)
  ) {
    primaryCategory = "pediatric_eye_care";
    subcategory = "Pediatric Ophthalmology";
    confidence = 93;
    reason = "Title/slug covers broad congenital/pediatric eye disease management.";
  }
  // 3D. Refractive Astigmatism (unless specific to cataract or contact lens)
  else if (
    /\bastigmatism\b/i.test(titleSlugInput) &&
    !/\b(cataract|contact[\s-]+lens|toric[\s-]+iol)\b/i.test(titleSlugInput)
  ) {
    primaryCategory = "lasik";
    subcategory = "Spectacle Prescription & Refraction";
    secondarySet.add("cornea");
    confidence = 91;
    reason = "Title/slug targets astigmatism refractive correction.";
  }
  // 4. Oculoplasty & Tear Duct / Eyelid Procedures (check before general cornea/dry-eye)
  else if (/\b(oculoplasty|dcr[\s-]+surgery|blocked[\s-]+tear[\s-]+duct|ptosis|chalazion|stye|eyelid|pterygium|orbital|blepharoplasty)\b/i.test(titleSlugInput)) {
    primaryCategory = "oculoplasty";
    if (/\b(dcr|tear[\s-]+duct)\b/i.test(titleSlugInput)) subcategory = "DCR & Tear Duct Surgery";
    else if (/pterygium/i.test(titleSlugInput)) subcategory = "Pterygium & Lid Lesion Surgery";
    else subcategory = "Ptosis, Chalazion & Eyelid Care";
    if (/pterygium/i.test(titleSlugInput)) secondarySet.add("cornea");
    if (/tear[\s-]+duct|watery/i.test(titleSlugInput)) secondarySet.add("dry_eye");
    confidence = 92;
    reason = "Matched eyelid, tear duct (DCR), or ocular surface lesion procedure.";
  }
  // 5. Myopia-specific clinic/pages (check before generic pediatric/LASIK unless primary is LASIK)
  else if (/\b(myopia[\s-]+clinic|myopia[\s-]+control|high[\s-]+myopia|progressive[\s-]+myopia|nearsightedness)\b/i.test(titleSlugInput) && !/\blasik|icl\b/i.test(titleSlugInput)) {
    primaryCategory = "myopia";
    if (/high[\s-]+myopia/i.test(titleSlugInput)) subcategory = "High Myopia Care";
    else if (/child/i.test(titleSlugInput)) subcategory = "Childhood Nearsightedness";
    else subcategory = "Myopia Control Clinic";
    if (/child|pediatric/i.test(fullEvidence)) secondarySet.add("pediatric_eye_care");
    confidence = 93;
    reason = "Focused on myopia clinic or nearsightedness management.";
  }
  // 6. Patient Resources (Eye Donation, Second Opinion, Blogs not tied to single surgical niche)
  else if (/\b(eye[\s-]+donation|eye[\s-]+bank|pledge[\s-]+eyes|second[\s-]+opinion)\b/i.test(titleSlugInput)) {
    primaryCategory = "patient_resources";
    subcategory = /donation|bank|pledge/i.test(titleSlugInput)
      ? "Eye Donation & Eye Bank"
      : "Post-Op Care & Second Opinion";
    confidence = 94;
    reason = "Patient resource page covering eye donation or care guidance.";
  }
  // 7. Clinical Ophthalmology Clusters (reusing shared internalLinkingRelevance classifier)
  else {
    const profile = detectTopicProfileFromText(titleSlugInput, pathValue);
    const clusterMap = {
      cataract: "cataract",
      retina: "retina",
      lasik_refractive: "lasik",
      cornea: "cornea",
      glaucoma: "glaucoma",
      contact_lenses: "contact_lens",
      dry_eye: "dry_eye",
      pediatric_eye: "pediatric_eye_care",
      squint_orthoptics: "squint",
      diagnostic_tests: "diagnostics",
    };

    if (clusterMap[profile.topicCluster]) {
      primaryCategory = clusterMap[profile.topicCluster];
      confidence = 93;
      reason = `Title/slug strongly matches ${primaryCategory.replaceAll("_", " ")} (${profile.subtopic.replaceAll("_", " ")}).`;

      // Map granular subcategory cleanly
      if (primaryCategory === "cataract") {
        if (/monofocal|multifocal|toric/i.test(profile.subtopic)) subcategory = "Monofocal, Multifocal & Toric IOLs";
        else if (/yag/i.test(profile.subtopic)) subcategory = "YAG Laser Capsulotomy";
        else if (/cost/i.test(profile.subtopic)) subcategory = "Cataract Cost & Insurance";
        else if (/bilateral|pediatric/i.test(profile.subtopic)) subcategory = "Bilateral & Pediatric Cataract";
        else subcategory = "Phaco & Stitchless Cataract Surgery";
      } else if (primaryCategory === "retina") {
        if (/diabetic/i.test(profile.subtopic)) subcategory = "Diabetic Retinopathy";
        else if (/anti_vegf/i.test(profile.subtopic)) subcategory = "Anti-VEGF & Intravitreal Injections";
        else if (/vitrectomy/i.test(profile.subtopic)) subcategory = "Retinal Detachment & Vitrectomy";
        else if (/uveitis|night_blindness/i.test(profile.subtopic)) subcategory = "Retinal Vascular & Uveitis Care";
        else subcategory = "Macular Edema & AMD";
      } else if (primaryCategory === "lasik") {
        if (/spectacle/i.test(profile.subtopic)) subcategory = "Spectacle Prescription & Refraction";
        else if (/high_myopia|icl/i.test(profile.subtopic)) {
          subcategory = "ICL & High Myopia Correction";
          secondarySet.add("myopia");
        } else subcategory = "LASIK & Contoura Vision";
      } else if (primaryCategory === "cornea") {
        if (/keratoconus/i.test(profile.subtopic)) subcategory = "Keratoconus & Cross-Linking (CXL)";
        else if (/white_spot/i.test(profile.subtopic)) subcategory = "Corneal Ulcer & White Spot";
        else if (/transplant/i.test(profile.subtopic)) subcategory = "Corneal Transplant & Keratoplasty";
        else subcategory = "Cornea Surface Disorders";
      } else if (primaryCategory === "glaucoma") {
        if (/laser/i.test(profile.subtopic)) subcategory = "SLT & Laser Iridotomy";
        else if (/surgery/i.test(profile.subtopic)) subcategory = "Trabeculectomy & Glaucoma Surgery";
        else subcategory = "Open & Angle-Closure Glaucoma";
      } else if (primaryCategory === "contact_lens") {
        if (profile.subtopic === "daily_disposable_lens") subcategory = "Daily Disposable Contact Lenses";
        else if (profile.subtopic === "monthly_lens") subcategory = "Monthly Contact Lenses";
        else if (profile.subtopic === "scleral_lens") {
          subcategory = "Scleral & BostonSight Lenses";
          secondarySet.add("cornea");
        } else if (/aphakic|rgp/.test(profile.subtopic)) {
          subcategory = "Pediatric Aphakic & RGP Lenses";
          if (/aphakic|pediatric/i.test(titleSlugInput)) secondarySet.add("pediatric_eye_care");
        } else subcategory = "General Contact Lens Service";
      } else if (primaryCategory === "dry_eye") {
        if (profile.subtopic === "cvs_strain") subcategory = "Computer Vision Syndrome";
        else if (profile.subtopic === "watery_eyes") subcategory = "Watery Eyes & Epiphora";
        else if (profile.subtopic === "dry_eye_test") {
          subcategory = "Tear Film & Meibomian Gland Care";
          secondarySet.add("diagnostics");
        } else subcategory = "Dry Eye Syndrome Treatment";
      } else if (primaryCategory === "diagnostics") {
        if (profile.subtopic === "oct_scan") subcategory = "OCT & Retinal Imaging";
        else if (/fluorescein|fundus/.test(profile.subtopic)) subcategory = "Fluorescein Angiography & Fundus Exam";
        else if (profile.subtopic === "visual_field") subcategory = "Visual Field & Corneal Topography";
        else subcategory = "Senior, Corporate & Pre-Employment Checkups";
      } else if (primaryCategory === "squint") {
        if (profile.subtopic === "squint") subcategory = "Squint & Strabismus Surgery";
        else subcategory = "Orthoptics & Vision Therapy";
      } else if (primaryCategory === "pediatric_eye_care") {
        subcategory = "Pediatric Ophthalmology";
      }
    } else if (/\b(red[\s-]+eye|allergy|itchy|blurred[\s-]+vision|double[\s-]+vision|winter[\s-]+eye|eye[\s-]+care|eye[\s-]+doctor|eye[\s-]+specialist|best[\s-]+eye[\s-]+hospital|eye[\s-]+care[\s-]+centre|eye[\s-]+hospital[\s-]+(?:in|near)|eye[\s-]+clinic|eye[\s-]+emergency|comprehensive[\s-]+eye|ophthalmolog|vision[\s-]+problem)\b/i.test(titleSlugInput)) {
      // Distinguish regional catchment / hospital location pages from general clinical symptom pages
      if (/\b(near|eye[\s-]+hospital[\s-]+(?:in|near)|eye[\s-]+doctor[\s-]+(?:in|near)|eye[\s-]+specialist[\s-]+(?:in|near)|best[\s-]+eye[\s-]+hospital|private[\s-]+eye[\s-]+hospital|eye[\s-]+care[\s-]+centre)\b/i.test(titleSlugInput)) {
        primaryCategory = "locations";
        subcategory = location === "Moradabad" || !location ? "Moradabad Hubs" : "Regional Catchment Cities";
        confidence = 90;
        reason = "Location/hospital discovery page targeting regional eye care intent.";
        if (pageType === "blog") secondarySet.add("patient_resources");
      } else {
        primaryCategory = "general_eye_care";
        subcategory = /winter|protect|screen|20-20-20/i.test(titleSlugInput)
          ? "Seasonal & Preventive Eye Wellness"
          : /allergy|red|infection/i.test(titleSlugInput)
          ? "Allergy, Conjunctivitis & Infection"
          : "Common Eye Symptoms & Red Eye";
        confidence = 86;
        reason = "General symptom or preventive eye wellness page.";
      }
    } else {
      // Only fall back to keywords if heading/title signals aren't broad/unrelated; keep confidence moderate for manual review
      const kwProfile = keywords ? detectTopicProfileFromText(`${headingText} ${keywords}`, "") : null;
      if (kwProfile && clusterMap[kwProfile.topicCluster]) {
        primaryCategory = clusterMap[kwProfile.topicCluster];
        confidence = 65;
        reason = `Secondary metadata match (${primaryCategory.replaceAll("_", " ")}); manual review recommended.`;
      } else {
        primaryCategory = null;
        confidence = 30;
        reason = "Uncertain topic or non-standard page; left uncategorized to avoid wrong cluster assignment.";
      }
    }
  }

  // Secondary clinical relationships (when title/keywords legitimately bridge topics)
  if (primaryCategory === "pediatric_eye_care" && /\bcongenital[\s-]+eye\b/i.test(titleSlugInput)) {
    if (/\bcataract\b/i.test(keywords)) secondarySet.add("cataract");
    if (/\bglaucoma\b/i.test(keywords)) secondarySet.add("glaucoma");
  }
  if (primaryCategory === "lasik" && /\bastigmatism\b/i.test(titleSlugInput) && /\bcataract|toric\b/i.test(keywords)) {
    secondarySet.add("cataract");
  }
  if (primaryCategory === "diagnostics" && /\bcheckup|camp|screening\b/i.test(titleSlugInput) && /\bcataract\b/i.test(keywords)) {
    secondarySet.add("cataract");
  }
  if (primaryCategory === "hospital_information" && /\bmediclaim|insurance\b/i.test(titleSlugInput) && /\bcataract\b/i.test(keywords)) {
    secondarySet.add("cataract");
  }

  // Add secondary category dimensions automatically (e.g., Location + Blog Patient Resource)
  if (location && primaryCategory && primaryCategory !== "locations") {
    secondarySet.add("locations");
  }
  if (pageType === "blog" && primaryCategory && primaryCategory !== "patient_resources") {
    secondarySet.add("patient_resources");
  }
  if (diagnosticProcedure && primaryCategory && primaryCategory !== "diagnostics" && /\b(test|scan|screening|checkup|angiography|tomography|fundus)\b/i.test(titleSlugInput)) {
    secondarySet.add("diagnostics");
  }

  if (primaryCategory && !validCatIds.has(primaryCategory)) {
    primaryCategory = null;
  }

  const secondaryCategories = [...secondarySet].filter((id) => id !== primaryCategory && validCatIds.has(id));

  let clusterRole = "supporting";
  if (pageType === "doctor" || primaryCategory === "doctors") clusterRole = "doctor";
  else if (pageType === "blog") clusterRole = "blog";
  else if (primaryCategory === "locations" || /\bnear\b/i.test(titleSlugInput)) clusterRole = "location";
  else if (primaryCategory === "hospital_information" || primaryCategory === "patient_resources" || primaryCategory === "career") clusterRole = "resource";
  else if (page?.isPillar) clusterRole = "pillar";

  const confidenceLevel =
    !primaryCategory || confidence < 50
      ? "uncertain"
      : confidence >= 88
      ? "high"
      : confidence >= 72
      ? "medium"
      : "low";

  return {
    primaryCategory,
    secondaryCategories,
    subcategory,
    medicalCondition,
    treatmentType,
    diagnosticProcedure,
    location,
    searchIntent,
    clusterRole,
    confidence,
    confidenceLevel,
    classificationReason: reason,
    manualOverride: false,
  };
}

