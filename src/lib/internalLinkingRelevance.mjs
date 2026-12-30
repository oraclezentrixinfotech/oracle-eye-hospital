/**
 * Semantic destination topic classification, strict anchor-to-destination matching,
 * paragraph-level contextual validation, and explainable 100-point relevance scoring.
 */

export const MEDICAL_TOPIC_CLUSTERS = [
  { id: "cataract", label: "Cataract" },
  { id: "retina", label: "Retina" },
  { id: "glaucoma", label: "Glaucoma" },
  { id: "cornea", label: "Cornea" },
  { id: "lasik_refractive", label: "LASIK & Refractive Surgery" },
  { id: "dry_eye", label: "Dry Eye" },
  { id: "contact_lenses", label: "Contact Lenses" },
  { id: "pediatric_eye", label: "Pediatric Ophthalmology" },
  { id: "squint_orthoptics", label: "Squint & Orthoptics" },
  { id: "diagnostic_tests", label: "Diagnostic Tests" },
  { id: "eye_donation", label: "Eye Donation" },
  { id: "doctor_profile", label: "Doctor Profiles" },
  { id: "hospital_location", label: "Hospital & Location Pages" },
];

export const SEARCH_INTENTS = [
  { id: "treatment", label: "Treatment / Procedure" },
  { id: "disease", label: "Disease / Condition" },
  { id: "diagnostic", label: "Diagnostic / Checkup" },
  { id: "commercial", label: "Commercial (Cost / Insurance / Reviews)" },
  { id: "doctor", label: "Doctor Profile" },
  { id: "hospital_location", label: "Hospital / Location / Brand" },
  { id: "informational", label: "Informational / Blog" },
];

export const MATCH_TYPES = [
  { id: "explicit_rule", label: "Explicit keyword mapping" },
  { id: "exact_primary", label: "Exact primary keyword" },
  { id: "medical_synonym", label: "Approved medical synonym" },
  { id: "title_topic", label: "Strong title & topic match" },
  { id: "secondary_keyword", label: "Contextually validated secondary keyword" },
];

export const DEFAULT_SCORING_CONFIG = {
  highConfidenceMin: 90,
  reviewMin: 80,
  weights: {
    primaryTopic: 35,
    paragraphContext: 25,
    intentCompatibility: 20,
    sourceRelationship: 10,
    titleSlugRelevance: 10,
  },
};

const BRAND_HOSPITAL_ANCHOR_RE = /^(?:oracle\s+eye\s+hospital(?:\s+moradabad)?|oracle\s+hospital|best\s+eye\s+hospital(?:\s+in\s+moradabad)?|private\s+eye\s+hospital(?:\s+in\s+moradabad)?|eye\s+care\s+cent(?:re|er)(?:\s+in\s+moradabad)?|eye\s+hospital(?:\s+in\s+moradabad)?)$/i;

const GENERIC_NON_ANCHOR_KEYWORDS = new Set([
  "eye care",
  "eye clinic",
  "eye doctor",
  "eye specialist",
  "eye hospital",
  "eye test",
  "eye checkup",
  "eye examination",
  "best eye doctor",
  "best eye specialist",
  "best eye hospital",
  "best eye hospital in moradabad",
  "eye specialist moradabad",
  "eye specialist in moradabad",
  "eye doctor moradabad",
  "eye doctor in moradabad",
  "eye hospital moradabad",
  "eye hospital in moradabad",
  "oracle eye hospital",
  "oracle hospital",
  "moradabad",
  "uttar pradesh",
  "india",
  "vision care",
  "vision correction",
  "laser",
  "surgery",
  "treatment",
  "clinic",
  "hospital",
  "doctor",
]);

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "best", "by", "care", "center", "centre",
  "clinic", "complete", "doctor", "during", "experienced", "eye", "eyes", "for", "from",
  "get", "guide", "hospital", "how", "in", "into", "is", "it", "near", "of", "on", "or",
  "oracle", "protect", "right", "safe", "safer", "specialist", "that", "the", "this",
  "to", "top", "treatment", "with", "you", "your", "moradabad", "uttar", "pradesh",
]);

// Order matters: more specific clinical rules come before broad hospital/location fallbacks.
const TOPIC_RULES = [
  {
    cluster: "doctor_profile",
    subtopic: "doctor_profile",
    test: (text) => /\b(dr\.?\s+[a-z]{2,}|doctor[\s-]+team|optometrist[\s-]+team|girjesh[\s-]+kain|rachana|ramesh[\s-]+kumar|sujata[\s-]+tomar|founder[\s-]+&?[\s-]+managing)\b/i.test(text),
    subtopics: [
      { id: "doctor_profile", re: /./i, terms: ["dr.", "doctor", "surgeon", "optometrist"] },
    ],
  },
  {
    cluster: "eye_donation",
    subtopic: "eye_donation",
    test: (text) => /\b(eye[\s-]+donation|eye[\s-]+bank|donate[\s-]+eyes?|pledge[\s-]+eyes?|cornea(?:l)?[\s-]+donation|cornea[\s-]+retrieval)\b/i.test(text),
    subtopics: [
      { id: "eye_donation", re: /./i, terms: ["eye donation", "eye bank", "donate eyes", "corneal donation"] },
    ],
  },
  {
    cluster: "contact_lenses",
    subtopic: "contact_lenses",
    test: (text) => /\b(contact[\s-]+lens(?:es)?|scleral[\s-]+lens(?:es)?|bostonsight|mini[\s-]+scleral|rgp[\s-]+lens(?:es)?|rigid[\s-]+gas[\s-]+permeable|orthokeratology|ortho[\s-]?k|aphakic[\s-]+contact)\b/i.test(text),
    subtopics: [
      { id: "daily_disposable_lens", re: /\b(daily[\s-]+disposable|one[\s-]+day|1[\s-]+day|single[\s-]+use)\b/i, terms: ["daily disposable contact lenses", "daily disposable lens"] },
      { id: "monthly_lens", re: /\b(monthly[\s-]+(?:disposable|contact|lens)|30[\s-]+day)\b/i, terms: ["monthly contact lenses", "monthly disposable contact lenses"] },
      { id: "pediatric_aphakic_lens", re: /\b(pediatric[\s-]+aphakic|aphakic[\s-]+contact|aphakia|silsoft)\b/i, terms: ["pediatric aphakic contact lenses", "aphakic contact lenses"] },
      { id: "toric_contact_lens", re: /\b(toric[\s-]+contact|astigmatism[\s-]+contact)\b/i, terms: ["toric contact lenses"] },
      { id: "ortho_k_lens", re: /\b(orthokeratology|ortho[\s-]?k)\b/i, terms: ["orthokeratology", "ortho-k contact lenses"] },
      { id: "scleral_lens", re: /\b(scleral|bostonsight|mini[\s-]+scleral)\b/i, terms: ["scleral lens", "bostonsight scleral lens", "mini scleral lens"] },
      { id: "rgp_lens", re: /\b(rgp|keratoconus.*lens|rigid[\s-]+gas)\b/i, terms: ["rgp lens", "keratoconus contact lens"] },
      { id: "general_contact_lens", re: /./i, terms: ["contact lens service", "contact lenses", "contact lens"] },
    ],
  },
  {
    cluster: "lasik_refractive",
    subtopic: "lasik_refractive",
    test: (text) => /\b(lasik|laser[\s-]+vision[\s-]+correction|contoura|refractive[\s-]+surgery|specs[\s-]+removal|spectacle[\s-]+removal|smile[\s-]+laser|femto[\s-]+lasik|prk[\s-]+eye|icl[\s-]+surgery|phakic[\s-]+iol|spectacle[\s-]+prescription|refraction[\s-]+test|high[\s-]+myopia|cornea[\s-]*&?[\s-]*refractive)\b/i.test(text) && !/\bcontact[\s-]+lens[\s-]+after[\s-]+lasik\b/i.test(text),
    subtopics: [
      { id: "spectacle_prescription", re: /\b(spectacle[\s-]+prescription|eyeglasses?[\s-]+prescription|glasses[\s-]+number|refraction[\s-]+test)\b/i, terms: ["spectacle prescription", "eye glasses number"] },
      { id: "high_myopia_icl", re: /\b(high[\s-]+myopia|icl[\s-]+surgery|phakic[\s-]+iol|high[\s-]+minus)\b/i, terms: ["high myopia treatment", "icl surgery"] },
      { id: "lasik_refractive", re: /./i, terms: ["laser vision correction", "lasik eye surgery", "lasik", "refractive surgery", "contoura vision", "specs removal"] },
    ],
  },
  {
    cluster: "cornea",
    subtopic: "cornea",
    test: (text) => /\b(keratoconus|cross[\s-]+linking|cxl\b|cornea(?:l)?[\s-]+(?:ulcer|scar|transplant|keratoplasty|edema|abrasion|infection|service)|white[\s-]+spot[\s-]+in[\s-]+eye|safed[\s-]+dhabba|pterygium|corneal)\b/i.test(text),
    subtopics: [
      { id: "keratoconus", re: /\b(keratoconus|cross[\s-]+linking|cxl)\b/i, terms: ["keratoconus treatment", "keratoconus", "corneal cross linking", "cxl"] },
      { id: "white_spot", re: /\b(white[\s-]+spot|corneal[\s-]+ulcer|corneal[\s-]+scar|safed[\s-]+dhabba)\b/i, terms: ["white spot in eye treatment", "white spot in eye", "corneal ulcer", "corneal scar"] },
      { id: "pterygium", re: /\bpterygium\b/i, terms: ["pterygium surgery", "pterygium"] },
      { id: "corneal_transplant", re: /\b(transplant|keratoplasty)\b/i, terms: ["corneal transplant", "keratoplasty"] },
      { id: "general_cornea", re: /./i, terms: ["cornea treatment", "corneal care", "cornea specialist"] },
    ],
  },
  {
    cluster: "dry_eye",
    subtopic: "dry_eye",
    test: (text) => /\b(dry[\s-]+eyes?|watery[\s-]+eyes?|epiphora|blocked[\s-]+tear[\s-]+duct|dcr[\s-]+surgery|tear[\s-]+film|meibomian|mgd\b|computer[\s-]+vision[\s-]+syndrome|digital[\s-]+eye[\s-]+strain|burning[\s-]+eyes)\b/i.test(text),
    subtopics: [
      { id: "watery_eyes", re: /\b(watery[\s-]+eyes?|epiphora|blocked[\s-]+tear[\s-]+duct|dcr[\s-]+surgery|constant[\s-]+tearing)\b/i, terms: ["watery eyes treatment", "watery eyes", "epiphora", "blocked tear duct", "dcr surgery"] },
      { id: "cvs_strain", re: /\b(computer[\s-]+vision[\s-]+syndrome|digital[\s-]+eye[\s-]+strain|screen[\s-]+eye[\s-]+strain)\b/i, terms: ["computer vision syndrome", "digital eye strain"] },
      { id: "dry_eye_test", re: /\b(dry[\s-]+eye[\s-]+test|tear[\s-]+film[\s-]+test|schirmer)\b/i, terms: ["dry eye test", "tear film test"] },
      { id: "dry_eye", re: /./i, terms: ["dry eye treatment", "dry eyes clinic", "dry eye syndrome", "dry eyes", "dry eye"] },
    ],
  },
  {
    cluster: "diagnostic_tests",
    subtopic: "diagnostic_tests",
    test: (text) => /\b(oct\b|optical[\s-]+coherence[\s-]+tomography|fluorescein[\s-]+angiography|ffa\b|fundus[\s-]+examination|visual[\s-]+field[\s-]+test|perimetry|corneal[\s-]+topography|biometry|a[\s-]?scan|b[\s-]?scan|senior[\s-]+citizen[\s-]+eye[\s-]+checkup|eye[\s-]+health[\s-]+checkup|vision[\s-]+test|yellow[\s-]+eyes[\s-]+checkup|diabetic[\s-]+eye[\s-]+screening|eye[\s-]+checkup[\s-]+package|pre[\s-]+employment[\s-]+eye[\s-]+test|corporate[\s-]+eye[\s-]+checkup|executive[\s-]+eye[\s-]+checkup)\b/i.test(text),
    subtopics: [
      { id: "oct_scan", re: /\b(oct\b|optical[\s-]+coherence[\s-]+tomography)\b/i, terms: ["optical coherence tomography", "oct scan", "oct test"] },
      { id: "fluorescein_angiography", re: /\b(fluorescein[\s-]+angiography|ffa\b)\b/i, terms: ["fluorescein angiography", "ffa"] },
      { id: "fundus_exam", re: /\bfundus\b/i, terms: ["fundus examination"] },
      { id: "visual_field", re: /\b(visual[\s-]+field|perimetry)\b/i, terms: ["visual field test", "perimetry"] },
      { id: "general_checkup", re: /./i, terms: ["eye checkup", "vision test", "eye screening"] },
    ],
  },
  {
    cluster: "cataract",
    subtopic: "cataract",
    test: (text) => /\b(cataract|phaco|phacoemulsification|motiyabind|intraocular[\s-]+lens|iol\b|monofocal|multifocal|trifocal|edof|toric[\s-]+lens|centurion[\s-]+vision|yag[\s-]+laser[\s-]+capsulotomy|posterior[\s-]+capsular|stitchless[\s-]+cataract)\b/i.test(text),
    subtopics: [
      { id: "bilateral_cataract", re: /\b(both[\s-]+eyes|bilateral)\b/i, terms: ["cataract surgery for both eyes", "bilateral cataract surgery"] },
      { id: "monofocal_iol", re: /\bmonofocal\b/i, terms: ["monofocal iol", "monofocal lens"] },
      { id: "edof_iol", re: /\b(edof|extended[\s-]+depth[\s-]+of[\s-]+focus)\b/i, terms: ["edof lens", "edof iol", "extended depth of focus lens"] },
      { id: "multifocal_iol", re: /\b(multifocal|trifocal)\b/i, terms: ["multifocal lens cataract surgery", "multifocal iol", "trifocal lens"] },
      { id: "foldable_iol", re: /\bfoldable\b/i, terms: ["foldable iol", "foldable intraocular lens"] },
      { id: "toric_iol", re: /\btoric\b/i, terms: ["toric iol", "toric lens cataract surgery"] },
      { id: "yag_capsulotomy", re: /\b(yag[\s-]+laser[\s-]+capsulotomy|posterior[\s-]+capsul|pco\b)\b/i, terms: ["yag laser capsulotomy", "after cataract laser"] },
      { id: "pediatric_cataract", re: /\b(pediatric[\s-]+cataract|congenital[\s-]+cataract)\b/i, terms: ["pediatric cataract surgery", "congenital cataract treatment"] },
      { id: "cataract_cost_insurance", re: /\b(cost|price|insurance|cashless|mediclaim|tpa|emi|ayushman)\b/i, terms: ["cataract surgery cost", "cataract surgery insurance", "cashless cataract surgery"] },
      { id: "cataract_checkup", re: /\b(cataract[\s-]+(?:checkup|test|screening|exam(?:ination)?))\b/i, terms: ["cataract checkup", "cataract eye examination"] },
      { id: "cataract_surgeon", re: /\b(cataract[\s-]+(?:surgeon|doctor|specialist))\b/i, terms: ["cataract surgeon", "best cataract surgeon", "cataract specialist"] },
      { id: "cataract_hospital", re: /\bcataract[\s-]+hospital\b/i, terms: ["cataract hospital", "cataract eye hospital"] },
      { id: "cataract_ai", re: /\b(ai[\s-]+(?:assisted[\s-]+)?cataract|robotic[\s-]+cataract)\b/i, terms: ["ai assisted cataract surgery", "ai cataract surgery"] },
      { id: "laser_cataract", re: /\b(laser[\s-]+cataract|femto(?:second)?[\s-]+(?:laser[\s-]+)?cataract)\b/i, terms: ["laser cataract surgery", "femto laser cataract surgery"] },
      { id: "micro_incision_cataract", re: /\b(micro[\s-]+incision[\s-]+cataract|mics[\s-]+cataract|phakonit)\b/i, terms: ["micro incision cataract surgery", "mics cataract surgery"] },
      { id: "stitchless_cataract", re: /\bstitchless[\s-]+cataract\b/i, terms: ["stitchless cataract surgery"] },
      { id: "diabetic_cataract", re: /\bcataract.*diabet|diabet.*cataract\b/i, terms: ["cataract surgery for diabetic patients"] },
      { id: "astigmatism_cataract", re: /\bcataract.*astigmatism|astigmatism.*cataract\b/i, terms: ["cataract surgery with astigmatism correction"] },
      { id: "centurion_cataract", re: /\bcenturion[\s-]+vision\b/i, terms: ["centurion vision system cataract surgery"] },
      { id: "cataract_surgery", re: /./i, terms: ["cataract surgery", "phacoemulsification", "phaco surgery", "cataract operation", "cataract service"] },
    ],
  },
  {
    cluster: "glaucoma",
    subtopic: "glaucoma",
    test: (text) => /\b(glaucoma|kala[\s-]+motia|eye[\s-]+pressure|intraocular[\s-]+pressure|iop\b|optic[\s-]+nerve|trabeculectomy|selective[\s-]+laser[\s-]+trabeculoplasty|slt[\s-]+laser|laser[\s-]+iridotomy|angle[\s-]+closure|open[\s-]+angle)\b/i.test(text),
    subtopics: [
      { id: "glaucoma_laser", re: /\b(slt|selective[\s-]+laser[\s-]+trabeculoplasty|iridotomy|glaucoma[\s-]+laser)\b/i, terms: ["selective laser trabeculoplasty", "laser iridotomy", "glaucoma laser treatment"] },
      { id: "glaucoma_surgery", re: /\btrabeculectomy\b/i, terms: ["trabeculectomy surgery", "glaucoma surgery"] },
      { id: "glaucoma_general", re: /./i, terms: ["glaucoma treatment", "glaucoma care", "glaucoma service", "glaucoma"] },
    ],
  },
  {
    cluster: "retina",
    subtopic: "retina",
    test: (text) => /\b(retina|retinal|vitreoretinal|diabetic[\s-]+retinopathy|macular|macula|anti[\s-]+vegf|intravitreal|vitrectomy|vitreous[\s-]+hemorrhage|flashes[\s-]+and[\s-]+floaters|wet[\s-]+amd|uveitis|night[\s-]+blindness|nyctalopia|retinopathy[\s-]+of[\s-]+prematurity)\b/i.test(text),
    subtopics: [
      { id: "diabetic_retinopathy", re: /\bdiabetic[\s-]+retinopathy\b/i, terms: ["diabetic retinopathy", "diabetic retinopathy treatment", "diabetic retinopathy laser"] },
      { id: "anti_vegf", re: /\b(anti[\s-]+vegf|intravitreal|wet[\s-]+amd|macular[\s-]+edema)\b/i, terms: ["anti vegf injection", "intravitreal injection", "wet amd treatment"] },
      { id: "vitrectomy", re: /\b(vitrectomy|vitreous[\s-]+hemorrhage|retinal[\s-]+detachment)\b/i, terms: ["vitrectomy surgery", "retinal detachment surgery", "vitreous hemorrhage treatment"] },
      { id: "retinal_laser", re: /\bretinal[\s-]+laser\b/i, terms: ["retinal laser treatment"] },
      { id: "uveitis", re: /\buveitis\b/i, terms: ["uveitis treatment", "uveitis"] },
      { id: "night_blindness", re: /\b(night[\s-]+blindness|nyctalopia)\b/i, terms: ["night blindness treatment", "nyctalopia"] },
      { id: "retina_general", re: /./i, terms: ["retina specialist", "vitreoretinal service", "retinal treatment", "retina care"] },
    ],
  },
  {
    cluster: "squint_orthoptics",
    subtopic: "squint_orthoptics",
    test: (text) => /\b(squint|strabismus|bhengapan|crossed[\s-]+eyes|orthoptics|binocular[\s-]+vision|vision[\s-]+therapy|diplopia|double[\s-]+vision|lazy[\s-]+eye|amblyopia)\b/i.test(text),
    subtopics: [
      { id: "squint", re: /\b(squint|strabismus|bhengapan)\b/i, terms: ["squint surgery", "squint treatment", "strabismus"] },
      { id: "orthoptics", re: /./i, terms: ["orthoptics service", "vision therapy", "binocular vision care"] },
    ],
  },
  {
    cluster: "pediatric_eye",
    subtopic: "pediatric_eye",
    test: (text) => /\b(pediatric|paediatric|child(?:ren)?[\s-]+eye|kids[\s-]+eye|myopia[\s-]+clinic|myopia[\s-]+control|nearsightedness[\s-]+in[\s-]+children)\b/i.test(text),
    subtopics: [
      { id: "myopia_control", re: /\bmyopia\b/i, terms: ["myopia clinic", "myopia control"] },
      { id: "pediatric_eye", re: /./i, terms: ["pediatric eye care", "pediatric eye service", "child eye specialist"] },
    ],
  },
  {
    cluster: "hospital_location",
    subtopic: "hospital_location",
    test: () => true,
    subtopics: [
      { id: "winter_wellness", re: /\b(winter[\s-]+eye[\s-]+care|cold[\s-]+weather|seasonal[\s-]+eye|second[\s-]+opinion|yellow[\s-]+eyes)\b/i, terms: ["winter eye care"] },
      { id: "reviews_testimonials", re: /\b(reviews?|testimonials?|awards?|patient[\s-]+stories)\b/i, terms: ["eye hospital reviews", "patient testimonials"] },
      { id: "cashless_insurance", re: /\b(cashless|insurance|mediclaim|tpa|ayushman)\b/i, terms: ["cashless facility", "cashless eye surgery"] },
      { id: "brand_home", re: /\b(^home|oracle\s+eye\s+hospital|overview|about|best[\s-]+eye[\s-]+hospital|eye[\s-]+care[\s-]+cent(?:re|er)|private[\s-]+eye[\s-]+hospital|contact[\s-]+us|appointment)\b/i, terms: ["oracle eye hospital"] },
      { id: "location_near", re: /\b(near|in\s+[a-z]{3,})\b/i, terms: [] },
      { id: "hospital_general", re: /./i, terms: [] },
    ],
  },
];

// Carefully scoped synonyms: ONLY attached when the destination's OWN TITLE + SLUG match the subtopic.
const STRICT_SYNONYM_GROUPS = [
  {
    cluster: "cataract",
    subtopic: "cataract_surgery",
    trigger: (titleSlug) => /\b(cataract[\s-]+(?:surgery|service|operation)|phacoemulsification|phaco[\s-]+surgery)\b/i.test(titleSlug) && !/\b(cost|price|insurance|cashless|checkup|test|screening|camp|second[\s-]+opinion|winter|review|diabetic|glaucoma|both[\s-]+eyes|bilateral|monofocal|multifocal|trifocal|edof|toric|foldable|pediatric|congenital|yag|surgeon|doctor|specialist|ai[\s-]+|robotic|femto|laser|micro[\s-]+incision|mics|stitchless|centurion|astigmatism|after|when|symptoms|causes|understanding|vs\.?|hospital)\b/i.test(titleSlug),
    phrases: ["cataract surgery", "phacoemulsification", "phaco surgery", "cataract operation", "blade-free cataract surgery"],
  },
  {
    cluster: "cataract",
    subtopic: "monofocal_iol",
    trigger: (titleSlug) => /\bmonofocal\b/i.test(titleSlug),
    phrases: ["monofocal IOL", "monofocal lens"],
  },
  {
    cluster: "cataract",
    subtopic: "edof_iol",
    trigger: (titleSlug) => /\b(edof|extended[\s-]+depth[\s-]+of[\s-]+focus)\b/i.test(titleSlug),
    phrases: ["EDOF lens", "EDOF IOL", "extended depth of focus lens"],
  },
  {
    cluster: "cataract",
    subtopic: "multifocal_iol",
    trigger: (titleSlug) => /\b(multifocal|trifocal)\b/i.test(titleSlug) && !/\bcontact[\s-]+lens\b/i.test(titleSlug),
    phrases: ["multifocal IOL", "multifocal lens", "trifocal lens"],
  },
  {
    cluster: "cataract",
    subtopic: "foldable_iol",
    trigger: (titleSlug) => /\bfoldable\b/i.test(titleSlug),
    phrases: ["foldable IOL", "foldable intraocular lens"],
  },
  {
    cluster: "lasik_refractive",
    subtopic: "lasik_refractive",
    trigger: (titleSlug) => /\b(lasik|laser[\s-]+vision[\s-]+correction|contoura|refractive[\s-]+service|specs[\s-]+removal|smile[\s-]+laser)\b/i.test(titleSlug) && !/\b(cost|price|complications?|after[\s-]+lasik|hospital|white[\s-]+spot|keratoconus|scleral)\b/i.test(titleSlug),
    phrases: ["laser vision correction", "LASIK eye surgery", "LASIK surgery", "refractive surgery", "specs removal"],
  },
  {
    cluster: "lasik_refractive",
    subtopic: "spectacle_prescription",
    trigger: (titleSlug) => /\b(spectacle[\s-]+prescription|refraction[\s-]+test|glasses[\s-]+prescription)\b/i.test(titleSlug),
    phrases: ["spectacle prescription", "glasses prescription", "eye power check"],
  },
  {
    cluster: "dry_eye",
    subtopic: "dry_eye",
    trigger: (titleSlug) => /\bdry[\s-]+eyes?\b/i.test(titleSlug) && !/\b(test|contact[\s-]+lens|watery|winter|scleral)\b/i.test(titleSlug),
    phrases: ["dry eye treatment", "dry eyes clinic", "dry eye syndrome", "dry eyes"],
  },
  {
    cluster: "dry_eye",
    subtopic: "watery_eyes",
    trigger: (titleSlug) => /\b(watery[\s-]+eyes?|epiphora|blocked[\s-]+tear[\s-]+duct)\b/i.test(titleSlug),
    phrases: ["watery eyes treatment", "watery eyes", "epiphora", "blocked tear duct"],
  },
  {
    cluster: "cornea",
    subtopic: "keratoconus",
    trigger: (titleSlug) => /\bkeratoconus\b/i.test(titleSlug) && !/\b(contact[\s-]+lens|scleral)\b/i.test(titleSlug),
    phrases: ["keratoconus treatment", "keratoconus", "corneal cross linking"],
  },
  {
    cluster: "contact_lenses",
    subtopic: "general_contact_lens",
    trigger: (titleSlug) => /\bcontact[\s-]+lens(?:es)?[\s-]+(service|fitting|clinic)\b/i.test(titleSlug) || (/^contact[\s-]+lens(?:es)?$/i.test(titleSlug) && !/\b(daily|monthly|aphakic|pediatric|scleral|rgp|toric|ortho)\b/i.test(titleSlug)),
    phrases: ["contact lens service", "contact lenses", "contact lens fitting"],
  },
  {
    cluster: "contact_lenses",
    subtopic: "daily_disposable_lens",
    trigger: (titleSlug) => /\b(daily[\s-]+disposable|one[\s-]+day|1[\s-]+day)\b/i.test(titleSlug),
    phrases: ["daily disposable contact lenses", "daily disposable lenses"],
  },
  {
    cluster: "contact_lenses",
    subtopic: "monthly_lens",
    trigger: (titleSlug) => /\bmonthly\b/i.test(titleSlug) && /\bcontact[\s-]+lens/i.test(titleSlug),
    phrases: ["monthly contact lenses", "monthly disposable contact lenses"],
  },
  {
    cluster: "contact_lenses",
    subtopic: "pediatric_aphakic_lens",
    trigger: (titleSlug) => /\b(pediatric[\s-]+aphakic|aphakic)\b/i.test(titleSlug),
    phrases: ["pediatric aphakic contact lenses", "aphakic contact lenses"],
  },
  {
    cluster: "cataract",
    subtopic: "bilateral_cataract",
    trigger: (titleSlug) => /\bcataract\b/i.test(titleSlug) && /\b(both[\s-]+eyes|bilateral)\b/i.test(titleSlug),
    phrases: ["cataract surgery for both eyes", "bilateral cataract surgery"],
  },
  {
    cluster: "glaucoma",
    subtopic: "glaucoma_general",
    trigger: (titleSlug) => /\bglaucoma[\s-]+(service|treatment|care)\b/i.test(titleSlug) && !/\b(laser|iridotomy|trabeculectomy|cost)\b/i.test(titleSlug),
    phrases: ["glaucoma treatment", "glaucoma care", "glaucoma service", "eye pressure treatment"],
  },
  {
    cluster: "retina",
    subtopic: "diabetic_retinopathy",
    trigger: (titleSlug) => /\bdiabetic[\s-]+retinopathy\b/i.test(titleSlug) && !/\bcost\b/i.test(titleSlug),
    phrases: ["diabetic retinopathy treatment", "diabetic retinopathy", "diabetic retinopathy laser"],
  },
  {
    cluster: "retina",
    subtopic: "retina_general",
    trigger: (titleSlug) => /\b(vitreoretinal[\s-]+service|retina[\s-]+specialist|retinal[\s-]+treatment)\b/i.test(titleSlug) && !/\bcost\b/i.test(titleSlug),
    phrases: ["retina specialist", "vitreoretinal service", "retinal care"],
  },
  {
    cluster: "diagnostic_tests",
    subtopic: "oct_scan",
    trigger: (titleSlug) => /\b(oct[\s-]+scan|optical[\s-]+coherence[\s-]+tomography)\b/i.test(titleSlug),
    phrases: ["optical coherence tomography", "OCT scan"],
  },
  {
    cluster: "diagnostic_tests",
    subtopic: "fluorescein_angiography",
    trigger: (titleSlug) => /\bfluorescein[\s-]+angiography\b/i.test(titleSlug),
    phrases: ["fluorescein angiography"],
  },
  {
    cluster: "diagnostic_tests",
    subtopic: "fundus_exam",
    trigger: (titleSlug) => /\bfundus[\s-]+examination\b/i.test(titleSlug),
    phrases: ["fundus examination"],
  },
  {
    cluster: "squint_orthoptics",
    subtopic: "squint",
    trigger: (titleSlug) => /\bsquint\b/i.test(titleSlug),
    phrases: ["squint surgery", "squint treatment", "strabismus treatment"],
  },
  {
    cluster: "pediatric_eye",
    subtopic: "pediatric_eye",
    trigger: (titleSlug) => /\bpediatric[\s-]+eye\b/i.test(titleSlug) && !/\bcataract\b/i.test(titleSlug),
    phrases: ["pediatric eye care", "child eye specialist"],
  },
  {
    cluster: "hospital_location",
    subtopic: "brand_home",
    trigger: (titleSlug, pathValue) => pathValue === "/" || pathValue === "/overview" || pathValue === "/best-eye-hospital-in-moradabad",
    phrases: ["Oracle Eye Hospital"],
  },
];

// Cross-cluster pairs allowed ONLY when paragraph establishes supporting context.
const ALLOWED_CROSS_CLUSTER_BRIDGES = new Set([
  "cataract->diagnostic_tests",
  "retina->diagnostic_tests",
  "glaucoma->diagnostic_tests",
  "cornea->diagnostic_tests",
  "dry_eye->diagnostic_tests",
  "lasik_refractive->diagnostic_tests",
  "cornea->contact_lenses",
  "dry_eye->contact_lenses",
  "cataract->doctor_profile",
  "retina->doctor_profile",
  "glaucoma->doctor_profile",
  "cornea->doctor_profile",
  "lasik_refractive->doctor_profile",
  "pediatric_eye->squint_orthoptics",
  "squint_orthoptics->pediatric_eye",
  "pediatric_eye->cataract",
  "retina->cataract",
  "cataract->retina",
  "hospital_location->cataract",
  "hospital_location->retina",
  "hospital_location->glaucoma",
  "hospital_location->cornea",
  "hospital_location->lasik_refractive",
  "hospital_location->dry_eye",
  "hospital_location->contact_lenses",
  "hospital_location->diagnostic_tests",
  "hospital_location->pediatric_eye",
  "hospital_location->squint_orthoptics",
  "hospital_location->doctor_profile",
]);

export function cleanTitleForMatching(rawTitle) {
  return String(rawTitle || "")
    .replace(/\s*[|\-–—]\s*Oracle Eye Hospital.*$/i, "")
    .split(":")[0]
    .trim()
    .replace(/\s+/g, " ");
}

export function tokenizeSignificantTerms(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

export function stripHtmlToText(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectTopicProfileFromText(text, pathValue = "") {
  const input = `${text || ""} ${String(pathValue || "").replace(/[-_/]+/g, " ")}`.trim();
  for (const rule of TOPIC_RULES) {
    if (rule.test(input)) {
      let subtopic = rule.subtopic;
      for (const sub of rule.subtopics || []) {
        if (sub.re.test(input)) {
          subtopic = sub.id;
          break;
        }
      }
      return {
        topicCluster: rule.cluster,
        subtopic,
      };
    }
  }
  return { topicCluster: "hospital_location", subtopic: "hospital_general" };
}

export function classifySearchIntent({ path: pathname = "", title = "", sourceType = "", category = "" }) {
  const text = `${cleanTitleForMatching(title)} ${pathname}`.toLowerCase();
  if (pathname === "/" || pathname === "/overview" || pathname === "/contact-us" || pathname === "/appointment") {
    return { pageRole: "hospital_location", searchIntent: "hospital_location" };
  }
  if (
    category === "doctor" ||
    sourceType === "doctor" ||
    pathname.startsWith("/doctors/") ||
    /^\/(doctor-team|optometrist-team|girjesh-kain|rachana|ramesh-kumar|sujata-tomar)$/i.test(pathname)
  ) {
    return { pageRole: "doctor", searchIntent: "doctor" };
  }
  if (
    /\b(cost|price|fees|charges|emi|insurance|cashless|mediclaim|tpa|reviews?|testimonials?|awards?)\b/i.test(text)
  ) {
    return { pageRole: "commercial", searchIntent: "commercial" };
  }
  if (
    /\b(test|scan|tomography|angiography|perimetry|topography|biometry|checkup|screening|examination)\b/i.test(text)
  ) {
    return { pageRole: "diagnostic", searchIntent: "diagnostic" };
  }
  if (
    category === "blog" ||
    sourceType === "blog" ||
    pathname.startsWith("/blog/") ||
    /\b(guide|why|how[\s-]+to|winter|protection|tips|vs\.?|symptoms|causes)\b/i.test(text)
  ) {
    return { pageRole: "informational", searchIntent: "informational" };
  }
  if (
    /\b(surgery|treatment|service|clinic|laser|injection|vitrectomy|trabeculectomy|iridotomy|capsulotomy|cross[\s-]+linking|scleral[\s-]+lens|contact[\s-]+lens|orthoptics|vision[\s-]+therapy|pledge|donation)\b/i.test(text)
  ) {
    return { pageRole: "treatment", searchIntent: "treatment" };
  }
  if (
    /\b(best[\s-]+eye[\s-]+hospital|private[\s-]+eye[\s-]+hospital|eye[\s-]+care[\s-]+cent(?:re|er)|eye[\s-]+doctor[\s-]+in|eye[\s-]+hospital[\s-]+(?:in|near))\b/i.test(text)
  ) {
    return { pageRole: "hospital_location", searchIntent: "hospital_location" };
  }
  return { pageRole: "disease", searchIntent: "disease" };
}

// Specialized destination subtopics require either specialized anchor tokens OR explicit paragraph supporting context
const SPECIALIZED_SUBTOPIC_META = {
  daily_disposable_lens: { label: "Daily Disposable Contact Lenses", cueRe: /\b(daily[\s-]+disposable|one[\s-]+day|1[\s-]+day|single[\s-]+use)\b/i },
  monthly_lens: { label: "Monthly Contact Lenses", cueRe: /\b(monthly[\s-]+(?:disposable|contact|lens|wear)|30[\s-]+day)\b/i },
  pediatric_aphakic_lens: { label: "Pediatric Aphakic Contact Lenses", cueRe: /\b(aphakic|aphakia|pediatric.*lens|infant.*lens|silsoft)\b/i },
  toric_contact_lens: { label: "Toric Contact Lenses", cueRe: /\b(toric|astigmatism.*lens)\b/i },
  ortho_k_lens: { label: "Orthokeratology Lenses", cueRe: /\b(orthokeratology|ortho[\s-]?k)\b/i },
  scleral_lens: { label: "Scleral Contact Lenses", cueRe: /\b(scleral|bostonsight|irregular[\s-]+cornea)\b/i },
  rgp_lens: { label: "RGP Contact Lenses", cueRe: /\b(rgp|rigid[\s-]+gas[\s-]+permeable)\b/i },
  bilateral_cataract: { label: "Bilateral Cataract Surgery (Both Eyes)", cueRe: /\b(both[\s-]+eyes|bilateral|sequential|same[\s-]+day)\b/i },
  monofocal_iol: { label: "Monofocal IOL", cueRe: /\bmonofocal\b/i },
  edof_iol: { label: "EDOF Lens / IOL", cueRe: /\b(edof|extended[\s-]+depth[\s-]+of[\s-]+focus)\b/i },
  multifocal_iol: { label: "Multifocal / Trifocal IOL", cueRe: /\b(multifocal|trifocal)\b/i },
  foldable_iol: { label: "Foldable IOL", cueRe: /\bfoldable\b/i },
  cataract_checkup: { label: "Cataract Checkup & Screening", cueRe: /\b(checkup|test|screening|exam(?:ination)?)\b/i },
  cataract_surgeon: { label: "Cataract Surgeon / Specialist", cueRe: /\b(surgeon|doctor|specialist)\b/i },
  cataract_hospital: { label: "Cataract Hospital", cueRe: /\bcataract[\s-]+hospital\b/i },
  cataract_ai: { label: "AI-Assisted / Robotic Cataract Surgery", cueRe: /\b(ai[\s-]+|robotic|femto)\b/i },
  laser_cataract: { label: "Laser / Femto Cataract Surgery", cueRe: /\b(laser[\s-]+cataract|femto(?:second)?[\s-]+(?:laser[\s-]+)?cataract)\b/i },
  micro_incision_cataract: { label: "Micro Incision Cataract Surgery (MICS)", cueRe: /\b(micro[\s-]+incision|mics\b|phakonit)\b/i },
  stitchless_cataract: { label: "Stitchless Cataract Surgery", cueRe: /\bstitchless\b/i },
  diabetic_cataract: { label: "Cataract Surgery for Diabetic Patients", cueRe: /\bdiabet(?:ic|es)\b/i },
  astigmatism_cataract: { label: "Cataract Surgery with Astigmatism Correction", cueRe: /\bastigmatism\b/i },
  centurion_cataract: { label: "Centurion Vision System Cataract Surgery", cueRe: /\bcenturion\b/i },
  toric_iol: { label: "Toric IOL", cueRe: /\btoric\b/i },
  yag_capsulotomy: { label: "YAG Laser Capsulotomy", cueRe: /\b(yag|capsulotomy|posterior[\s-]+capsul|pco\b)\b/i },
  pediatric_cataract: { label: "Pediatric Cataract Surgery", cueRe: /\b(pediatric|congenital|child(?:ren)?)\b/i },
  cataract_cost_insurance: { label: "Cataract Cost / Insurance", cueRe: /\b(cost|price|fees|insurance|cashless|mediclaim|emi|ayushman)\b/i },
  glaucoma_laser: { label: "Glaucoma Laser Treatment", cueRe: /\b(slt|selective[\s-]+laser|iridotomy)\b/i },
  glaucoma_surgery: { label: "Glaucoma Surgery / Trabeculectomy", cueRe: /\btrabeculectomy\b/i },
  anti_vegf: { label: "Anti-VEGF / Intravitreal Injection", cueRe: /\b(anti[\s-]+vegf|intravitreal|wet[\s-]+amd|macular[\s-]+edema)\b/i },
  vitrectomy: { label: "Vitrectomy / Retinal Detachment", cueRe: /\b(vitrectomy|vitreous[\s-]+hemorrhage|retinal[\s-]+detachment)\b/i },
  retinal_laser: { label: "Retinal Laser Treatment", cueRe: /\bretinal[\s-]+laser\b/i },
  uveitis: { label: "Uveitis Treatment", cueRe: /\buveitis\b/i },
  night_blindness: { label: "Night Blindness", cueRe: /\b(night[\s-]+blindness|nyctalopia)\b/i },
  keratoconus: { label: "Keratoconus", cueRe: /\b(keratoconus|cross[\s-]+linking|cxl)\b/i },
  white_spot: { label: "White Spot in Eye / Corneal Ulcer", cueRe: /\b(white[\s-]+spot|corneal[\s-]+ulcer|corneal[\s-]+scar|safed[\s-]+dhabba)\b/i },
  pterygium: { label: "Pterygium", cueRe: /\bpterygium\b/i },
  corneal_transplant: { label: "Corneal Transplant", cueRe: /\b(transplant|keratoplasty)\b/i },
  watery_eyes: { label: "Watery Eyes / Epiphora", cueRe: /\b(watery[\s-]+eyes?|epiphora|tear[\s-]+duct|dcr)\b/i },
  cvs_strain: { label: "Computer Vision Syndrome", cueRe: /\b(computer[\s-]+vision|digital[\s-]+eye[\s-]+strain)\b/i },
  dry_eye_test: { label: "Dry Eye Diagnostic Test", cueRe: /\b(schirmer|tear[\s-]+film[\s-]+test|dry[\s-]+eye[\s-]+test)\b/i },
};

export function classifyConfidenceBucket({
  valid = false,
  hardRejected = false,
  technicalBlocked = false,
  notValidated = false,
  score = 0,
  highConfidenceMin = DEFAULT_SCORING_CONFIG.highConfidenceMin,
  reviewMin = DEFAULT_SCORING_CONFIG.reviewMin,
  matchType = "title_topic",
}) {
  if (notValidated) {
    return {
      classification: "not_validated",
      confidenceTier: "not_validated",
      badgeLabel: "Not validated",
      badgeColor: "gray",
      canApprove: false,
    };
  }
  if (hardRejected || technicalBlocked || !valid || score < reviewMin) {
    return {
      classification: "invalid",
      confidenceTier: "invalid",
      badgeLabel: technicalBlocked && !hardRejected ? "Blocked" : "Invalid",
      badgeColor: "red",
      canApprove: false,
    };
  }
  if (score < highConfidenceMin) {
    return {
      classification: "manual_review",
      confidenceTier: "review",
      badgeLabel: "Manual review",
      badgeColor: "amber",
      canApprove: true,
    };
  }
  const highFloor = Math.min(99, Math.max(highConfidenceMin, Number(highConfidenceMin) + 4));
  const isStrictHigh =
    score >= highFloor ||
    (score >= highConfidenceMin && ["explicit_rule", "exact_primary", "medical_synonym"].includes(matchType));
  if (isStrictHigh) {
    return {
      classification: "high_confidence",
      confidenceTier: "high",
      badgeLabel: "High confidence",
      badgeColor: "green",
      canApprove: true,
    };
  }
  return {
    classification: "recommended",
    confidenceTier: "recommended",
    badgeLabel: "Recommended",
    badgeColor: "teal",
    canApprove: true,
  };
}

export function buildDestinationTopicProfile(destination) {
  const pathValue = String(destination?.path || (destination?.slug ? `/${destination.slug}` : "/")).toLowerCase();
  const rawTitle = String(destination?.title || destination?.h1Title || "");
  const cleanTitle = cleanTitleForMatching(rawTitle);
  const slugWords = String(destination?.slug || pathValue.slice(1)).replace(/[-_/]+/g, " ");
  const primaryText = `${cleanTitle} ${slugWords}`.trim();

  // Classify strictly from Title + H1 + URL Slug — NOT polluted by secondary body keywords.
  const { topicCluster, subtopic } = detectTopicProfileFromText(primaryText, pathValue);
  const specMeta = SPECIALIZED_SUBTOPIC_META[subtopic] || null;
  const { pageRole, searchIntent } = classifySearchIntent({
    path: pathValue,
    title: rawTitle,
    sourceType: destination?.sourceType,
    category: destination?.category,
  });

  const withoutCity = cleanTitle
    .replace(/\s+(?:in|near|at|for)\s+(?:moradabad|uttar pradesh|up|you)\b.*$/i, "")
    .trim();
  const primaryKeyword = withoutCity || cleanTitle || slugWords;

  const approvedSecondaryKeywords = String(destination?.keywords || "")
    .split(/[,;\n]+/)
    .map((item) => item.trim().replace(/\s+/g, " "))
    .filter((phrase) => {
      if (phrase.length < 4 || phrase.split(/\s+/).length > 8) return false;
      const lower = phrase.toLowerCase();
      if (GENERIC_NON_ANCHOR_KEYWORDS.has(lower)) return false;
      if (BRAND_HOSPITAL_ANCHOR_RE.test(lower) && pageRole !== "hospital_location") return false;
      const kwProfile = detectTopicProfileFromText(lower, "");
      if (kwProfile.topicCluster !== topicCluster) return false;
      if (specMeta && kwProfile.subtopic !== subtopic) return false;
      return kwProfile.subtopic === subtopic || topicCluster !== "dry_eye";
    });

  return {
    path: pathValue,
    canonicalUrl: destination?.canonicalUrl || "",
    title: rawTitle,
    cleanTitle,
    primaryKeyword,
    topicCluster,
    subtopic,
    isSpecialized: Boolean(specMeta),
    specializationLabel: specMeta?.label || null,
    specializationCueRe: specMeta?.cueRe || null,
    pageRole,
    searchIntent,
    approvedSecondaryKeywords,
    primaryTokens: new Set(tokenizeSignificantTerms(primaryText)),
    slugTokens: new Set(tokenizeSignificantTerms(slugWords)),
  };
}

export function buildSourceTopicProfile(source) {
  const pathValue = String(source?.path || (source?.slug ? `/${source.slug}` : "/")).toLowerCase();
  const rawTitle = String(source?.h1Title || source?.title || "");
  const cleanTitle = cleanTitleForMatching(rawTitle);
  const primaryText = `${cleanTitle} ${String(source?.slug || "").replace(/[-_/]+/g, " ")}`.trim();
  const { topicCluster, subtopic } = detectTopicProfileFromText(primaryText, pathValue);
  const { pageRole, searchIntent } = classifySearchIntent({
    path: pathValue,
    title: rawTitle,
    sourceType: source?.sourceType || "db_seo_page",
    category: source?.category || "seo_page",
  });
  return {
    topicCluster,
    subtopic,
    pageRole,
    searchIntent,
    cleanTitle,
    tokens: new Set(tokenizeSignificantTerms(`${cleanTitle} ${source?.keywords || ""}`)),
  };
}

export function isBoilerplateOrTemplateParagraph(paragraphText, sectionHeading = "") {
  const text = String(paragraphText || "").trim();
  const heading = String(sectionHeading || "").trim();
  if (!text || text.length < 35) return { isBoilerplate: true, reason: "Paragraph too short for contextual linking." };
  if (/^(book\s+an?\s+appointment|call\s+us|call\s+now|whatsapp|copyright|all\s+rights\s+reserved|home\s*[>/|])/i.test(text)) {
    return { isBoilerplate: true, reason: "Excluded template CTA or navigation snippet." };
  }
  if (/^(quick\s+links|our\s+branches|address|location|timing|clinic\s+hours|follow\s+us|related\s+pages)$/i.test(heading)) {
    return { isBoilerplate: true, reason: "Excluded template navigation or footer-style section." };
  }
  if (/(?:tel:|mailto:|^\+91\s*\d{8,}|244001\b)/i.test(text) && text.split(/\s+/).length < 24) {
    return { isBoilerplate: true, reason: "Excluded contact/address boilerplate block." };
  }
  return { isBoilerplate: false, reason: null };
}

export function detectAnchorIntentAndTopic(anchorPhrase) {
  const phrase = String(anchorPhrase || "").trim();
  const lower = phrase.toLowerCase();

  if (BRAND_HOSPITAL_ANCHOR_RE.test(lower)) {
    return {
      isBrandAnchor: true,
      isGenericAnchor: true,
      topicCluster: "hospital_location",
      subtopic: "brand_home",
      anchorIntent: "hospital_location",
      tokens: new Set(tokenizeSignificantTerms(phrase)),
    };
  }
  if (GENERIC_NON_ANCHOR_KEYWORDS.has(lower)) {
    return {
      isBrandAnchor: false,
      isGenericAnchor: true,
      topicCluster: "hospital_location",
      subtopic: "hospital_general",
      anchorIntent: "hospital_location",
      tokens: new Set(tokenizeSignificantTerms(phrase)),
    };
  }

  const { topicCluster, subtopic } = detectTopicProfileFromText(phrase, "");
  let anchorIntent = "treatment";
  if (/\b(cost|price|fees|charges|insurance|cashless|mediclaim|emi|reviews?|testimonials?)\b/i.test(lower)) {
    anchorIntent = "commercial";
  } else if (/\b(test|scan|tomography|angiography|perimetry|topography|biometry|checkup|screening|examination)\b/i.test(lower)) {
    anchorIntent = "diagnostic";
  } else if (topicCluster === "doctor_profile" || /^dr\.?\s+/i.test(lower)) {
    anchorIntent = "doctor";
  } else if (/\b(retinopathy|glaucoma|cataract|keratoconus|myopia|dry\s+eyes?|watery\s+eyes?|white\s+spot|macular|pterygium|uveitis|squint|diplopia|night\s+blindness|computer\s+vision\s+syndrome)\b/i.test(lower) && !/\b(surgery|treatment|operation|service|clinic|laser|injection|therapy|fitting)\b/i.test(lower)) {
    anchorIntent = "disease";
  }

  return {
    isBrandAnchor: false,
    isGenericAnchor: false,
    topicCluster,
    subtopic,
    anchorIntent,
    tokens: new Set(tokenizeSignificantTerms(phrase)),
  };
}

function buildActiveRuleOwnershipMap(allActiveRules = []) {
  const map = new Map();
  for (const r of allActiveRules || []) {
    if (!r || r.active === false) continue;
    const ownerPath = String(
      r.destination?.path || (r.targetPage?.slug ? `/${r.targetPage.slug}` : r.destinationPath || "")
    )
      .replace(/\/+$/, "")
      .toLowerCase();
    if (!ownerPath) continue;
    const phrases = [r.keyword, ...(Array.isArray(r.anchorVariations) ? r.anchorVariations : [])];
    for (const raw of phrases) {
      const norm = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (norm.length < 3) continue;
      if (!map.has(norm)) map.set(norm, new Set());
      map.get(norm).add(ownerPath);
    }
  }
  return map;
}

export function buildValidatedDestinationPhrases(
  destination,
  rules = [],
  { includeSynonyms = true, allActiveRules = null } = {}
) {
  const profile = buildDestinationTopicProfile(destination);
  const ownedMap = Array.isArray(allActiveRules) ? buildActiveRuleOwnershipMap(allActiveRules) : null;
  const destPathClean = String(profile.path || "").replace(/\/+$/, "").toLowerCase();
  const candidates = [];

  // 1. Validated explicit keyword-to-URL rules
  for (const rule of rules || []) {
    if (!rule?.active) continue;
    const values = [rule.keyword, ...(Array.isArray(rule.anchorVariations) ? rule.anchorVariations : [])];
    for (const rawPhrase of values) {
      const cleaned = String(rawPhrase || "").trim().replace(/\s+/g, " ");
      if (cleaned.length < 3) continue;
      candidates.push({
        phrase: cleaned,
        matchType: "explicit_rule",
        ruleId: rule.id,
        isRuleMatch: true,
        priority: 5,
      });
    }
  }

  // 2. Exact primary keyword & cleaned title/topic match
  if (profile.primaryKeyword && profile.primaryKeyword.length >= 4 && !GENERIC_NON_ANCHOR_KEYWORDS.has(profile.primaryKeyword.toLowerCase())) {
    const words = profile.primaryKeyword.split(/\s+/);
    if (words.length >= 2 || /^(cataract|glaucoma|keratoconus|lasik|vitrectomy|myopia|squint|uveitis|orthoptics)$/i.test(profile.primaryKeyword)) {
      candidates.push({
        phrase: profile.primaryKeyword,
        matchType: "exact_primary",
        ruleId: null,
        isRuleMatch: false,
        priority: 4,
      });
    }
  }

  if (
    profile.cleanTitle &&
    profile.cleanTitle.toLowerCase() !== profile.primaryKeyword.toLowerCase() &&
    profile.cleanTitle.split(/\s+/).length >= 2 &&
    !GENERIC_NON_ANCHOR_KEYWORDS.has(profile.cleanTitle.toLowerCase())
  ) {
    candidates.push({
      phrase: profile.cleanTitle,
      matchType: "title_topic",
      ruleId: null,
      isRuleMatch: false,
      priority: 4,
    });
  }

  // 3. Approved medical synonyms strictly scoped by Title + Slug ownership
  if (includeSynonyms) {
    const titleSlug = `${profile.cleanTitle} ${profile.path}`.toLowerCase();
    for (const group of STRICT_SYNONYM_GROUPS) {
      if (group.cluster === profile.topicCluster && group.trigger(titleSlug, profile.path)) {
        for (const syn of group.phrases) {
          candidates.push({
            phrase: syn,
            matchType: "medical_synonym",
            ruleId: null,
            isRuleMatch: false,
            priority: 3,
          });
        }
      }
    }
  }

  // 4. Contextually validated secondary keywords (strictly same cluster & filtered)
  for (const sec of profile.approvedSecondaryKeywords) {
    candidates.push({
      phrase: sec,
      matchType: "secondary_keyword",
      ruleId: null,
      isRuleMatch: false,
      priority: 2,
    });
  }

  const seen = new Set();
  return candidates
    .sort((a, b) => b.priority - a.priority || b.phrase.length - a.phrase.length)
    .filter((entry) => {
      const key = entry.phrase.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      // Enforce canonical keyword ownership: auto-derived phrases MUST NOT steal phrases explicitly owned by another active rule
      if (!entry.isRuleMatch && ownedMap && ownedMap.has(key)) {
        const owners = ownedMap.get(key);
        if (!owners.has(destPathClean)) return false;
      }
      // Pre-screen obvious intent/topic mismatches even on candidate phrase generation
      const quickCheck = checkAnchorDestinationCompatibility(entry.phrase, profile, { isRuleMatch: entry.isRuleMatch });
      return quickCheck.compatible;
    });
}

export function checkAnchorDestinationCompatibility(anchorPhrase, destProfile, { isRuleMatch = false } = {}) {
  const anchorInfo = detectAnchorIntentAndTopic(anchorPhrase);

  // Rule 1: Brand/hospital anchors ("Oracle Eye Hospital") ONLY belong to hospital/brand pages
  if (anchorInfo.isBrandAnchor) {
    const okBrandDest =
      destProfile.pageRole === "hospital_location" &&
      (destProfile.path === "/" ||
        destProfile.path === "/overview" ||
        destProfile.subtopic === "brand_home" ||
        /eye-hospital-in-moradabad|private-eye-hospital|eye-care-centre/i.test(destProfile.path));
    if (!okBrandDest) {
      return {
        compatible: false,
        reason: `Brand anchor "${anchorPhrase}" cannot link to ${destProfile.pageRole} page "${destProfile.cleanTitle}".`,
      };
    }
    return { compatible: true, anchorInfo };
  }

  // Rule 2: Reject generic non-topical phrases unless explicit non-generic rule
  if (anchorInfo.isGenericAnchor && !isRuleMatch) {
    return {
      compatible: false,
      reason: `Generic phrase "${anchorPhrase}" lacks specific destination topic focus.`,
    };
  }

  // Rule 3: Commercial / Review / Insurance / Cost / Checkup intent separation
  if (anchorInfo.anchorIntent !== "commercial" && destProfile.pageRole === "commercial") {
    const anchorIsReviews = /\breviews?|testimonials?\b/i.test(anchorPhrase);
    const destIsCost = /\b(cost|price|fees|insurance|cashless)\b/i.test(destProfile.cleanTitle);
    const destIsReviews = destProfile.subtopic === "reviews_testimonials";
    if (destIsReviews && !anchorIsReviews) {
      return {
        compatible: false,
        reason: `Treatment/condition anchor "${anchorPhrase}" cannot target Hospital Reviews / Testimonials page.`,
      };
    }
    if (destIsCost && !/\b(cost|price|fees|insurance|cashless|emi)\b/i.test(anchorPhrase)) {
      return {
        compatible: false,
        reason: `Procedure anchor "${anchorPhrase}" should link to treatment details rather than pricing/insurance page unless cost/insurance is discussed.`,
      };
    }
  }

  // Rule 3B: Intra-cluster facet/intent compatibility (cost, lens/IOL, surgeon/specialist, checkup/screening)
  const destTitleSlug = `${destProfile.cleanTitle} ${destProfile.path}`.toLowerCase();
  const anchorHasCost = /\b(cost|price|charges|fees|insurance|cashless|mediclaim|emi|ayushman)\b/i.test(anchorPhrase);
  const destHasCost = /\b(cost|price|charges|fees|insurance|cashless|mediclaim|emi|ayushman)\b/i.test(destTitleSlug);
  if (anchorHasCost && !destHasCost) {
    return {
      compatible: false,
      reason: `Cost/insurance anchor "${anchorPhrase}" cannot map to non-pricing destination "${destProfile.cleanTitle}".`,
    };
  }

  const anchorHasLens = /\b(best[\s-]+lens|lens[\s-]+for|intraocular[\s-]+lens|iol\b|monofocal|multifocal|trifocal|edof|foldable|toric|premium[\s-]+lens)\b/i.test(anchorPhrase);
  const destHasLens = /\b(lens|iol\b|monofocal|multifocal|trifocal|edof|foldable|toric|astigmatism)\b/i.test(destTitleSlug);
  if (anchorHasLens && !destHasLens) {
    return {
      compatible: false,
      reason: `Lens/IOL anchor "${anchorPhrase}" cannot map to general procedure destination "${destProfile.cleanTitle}".`,
    };
  }

  const anchorHasSurgeon = /\b(surgeon|doctor|specialist)\b/i.test(anchorPhrase);
  const destHasSurgeon = /\b(surgeon|doctor|specialist|dr\.?|team)\b/i.test(destTitleSlug);
  if (anchorHasSurgeon && !destHasSurgeon) {
    return {
      compatible: false,
      reason: `Surgeon/doctor anchor "${anchorPhrase}" cannot map to non-surgeon destination "${destProfile.cleanTitle}".`,
    };
  }

  const destIsCheckupOrCamp = /\b(checkup|screening|camp|test|exam(?:ination)?)\b/i.test(destTitleSlug);
  const anchorIsCheckupOrCamp = /\b(checkup|screening|camp|test|exam(?:ination)?)\b/i.test(anchorPhrase);
  if (destIsCheckupOrCamp && !anchorIsCheckupOrCamp && /\b(surgery|operation|phaco|surgeon|cost)\b/i.test(anchorPhrase)) {
    return {
      compatible: false,
      reason: `Surgery/procedure anchor "${anchorPhrase}" cannot map to diagnostic checkup/camp page "${destProfile.cleanTitle}".`,
    };
  }

  // Rule 4: Treatment / surgical anchors must NOT link to general senior/family checkups or seasonal blogs
  if (["treatment", "disease"].includes(anchorInfo.anchorIntent)) {
    if (
      destProfile.subtopic === "general_checkup" ||
      destProfile.subtopic === "winter_wellness" ||
      /senior[\s-]+citizen|eye[\s-]+health[\s-]+checkup|winter[\s-]+eye[\s-]+care|second[\s-]+opinion/i.test(destProfile.path)
    ) {
      return {
        compatible: false,
        reason: `Specific clinical anchor "${anchorPhrase}" cannot link to general screening/seasonal page "${destProfile.cleanTitle}".`,
      };
    }
  }

  // Rule 5: Topic cluster match enforcement
  if (anchorInfo.topicCluster !== destProfile.topicCluster) {
    // Allow contact lens subtopic match when anchor mentions lens + cornea/dry_eye explicitly
    const lensMatch =
      destProfile.topicCluster === "contact_lenses" &&
      /\blens(?:es)?\b/i.test(anchorPhrase);
    if (!lensMatch) {
      return {
        compatible: false,
        reason: `Topic mismatch: anchor "${anchorPhrase}" (${anchorInfo.topicCluster}) does not match destination topic (${destProfile.topicCluster}).`,
      };
    }
  }

  // Rule 6: Strict intra-cluster sub-condition guards (e.g. dry eyes != watery eyes; LASIK != scleral lens / keratoconus / white spot)
  if (destProfile.topicCluster === "dry_eye") {
    if (anchorInfo.subtopic === "dry_eye" && destProfile.subtopic === "watery_eyes") {
      return { compatible: false, reason: `"Dry eyes" cannot link to Watery Eyes Treatment (epiphora/tear duct).` };
    }
    if (anchorInfo.subtopic === "watery_eyes" && destProfile.subtopic !== "watery_eyes") {
      return { compatible: false, reason: `"Watery eyes" should link to Watery Eyes Treatment, not Dry Eye pages.` };
    }
  }

  if (destProfile.topicCluster === "cornea" && anchorInfo.topicCluster === "lasik_refractive") {
    return {
      compatible: false,
      reason: `Refractive/LASIK anchor "${anchorPhrase}" cannot target cornea disease page "${destProfile.cleanTitle}".`,
    };
  }

  if (destProfile.isSpecialized && destProfile.specializationCueRe) {
    const anchorMatchesSpecialized =
      anchorInfo.subtopic === destProfile.subtopic || destProfile.specializationCueRe.test(anchorPhrase);
    if (!anchorMatchesSpecialized) {
      return {
        compatible: false,
        reason: `General anchor "${anchorPhrase}" should link to the main service page rather than specialized "${destProfile.cleanTitle}" unless the anchor specifies that treatment.`,
      };
    }
  }

  if (destProfile.topicCluster === "doctor_profile" && /^dr\.?\s+[a-z]{2,}/i.test(anchorPhrase)) {
    const doctorTokens = String(anchorPhrase)
      .toLowerCase()
      .replace(/^dr\.?\s+/i, "")
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    const destText = `${destProfile.cleanTitle} ${destProfile.path}`.toLowerCase();
    const matchedAll = doctorTokens.every((t) => destText.includes(t));
    if (!matchedAll) {
      return {
        compatible: false,
        reason: `Doctor mismatch: "${anchorPhrase}" does not refer to "${destProfile.cleanTitle}".`,
      };
    }
  }

  return { compatible: true, anchorInfo };
}

export function evaluateSuggestionRelevance({
  source,
  destination,
  anchorPhrase,
  paragraphText = "",
  sectionHeading = "",
  matchType = "title_topic",
  isRuleMatch = false,
  scoringConfig = DEFAULT_SCORING_CONFIG,
}) {
  const weights = {
    ...DEFAULT_SCORING_CONFIG.weights,
    ...(scoringConfig?.weights || {}),
  };
  const highConfidenceMin = Number(scoringConfig?.highConfidenceMin ?? DEFAULT_SCORING_CONFIG.highConfidenceMin);
  const reviewMin = Number(scoringConfig?.reviewMin ?? DEFAULT_SCORING_CONFIG.reviewMin);

  const destProfile = buildDestinationTopicProfile(destination);
  const sourceProfile = buildSourceTopicProfile(source);

  const boilerplate = isBoilerplateOrTemplateParagraph(paragraphText, sectionHeading);
  if (boilerplate.isBoilerplate) {
    return buildRejectedEvaluation({
      reason: boilerplate.reason,
      destProfile,
      sourceProfile,
      anchorPhrase,
      matchType,
      weights,
      highConfidenceMin,
      reviewMin,
    });
  }

  const compat = checkAnchorDestinationCompatibility(anchorPhrase, destProfile, { isRuleMatch });
  if (!compat.compatible) {
    // Allow specialized destination ONLY when paragraph text explicitly contains the specialized context AND it's not a cross-topic/intent hard block
    const isSpecBlock =
      destProfile.isSpecialized &&
      destProfile.specializationCueRe &&
      detectAnchorIntentAndTopic(anchorPhrase).topicCluster === destProfile.topicCluster &&
      destProfile.specializationCueRe.test(`${sectionHeading} ${paragraphText}`.trim());

    if (!isSpecBlock) {
      return buildRejectedEvaluation({
        reason: compat.reason,
        destProfile,
        sourceProfile,
        anchorPhrase,
        matchType,
        weights,
        highConfidenceMin,
        reviewMin,
      });
    }
  }

  const anchorInfo = compat.anchorInfo || detectAnchorIntentAndTopic(anchorPhrase);

  // 1. Primary topic & subtopic focus match (max 35) — shared medical cluster alone does NOT get top score
  let primaryTopicScore = 0;
  if (matchType === "explicit_rule" && anchorInfo.subtopic === destProfile.subtopic) {
    primaryTopicScore = weights.primaryTopic;
  } else if ((matchType === "exact_primary" || matchType === "medical_synonym") && anchorInfo.subtopic === destProfile.subtopic) {
    primaryTopicScore = Math.round(weights.primaryTopic * 0.97);
  } else if (anchorInfo.subtopic === destProfile.subtopic) {
    primaryTopicScore = Math.round(weights.primaryTopic * 0.91);
  } else if (destProfile.isSpecialized) {
    // Anchor itself is general while paragraph had specialized supporting context -> review/lower primary alignment
    primaryTopicScore = Math.round(weights.primaryTopic * 0.65);
  } else if (matchType === "medical_synonym" || matchType === "title_topic") {
    primaryTopicScore = Math.round(weights.primaryTopic * 0.78);
  } else {
    primaryTopicScore = Math.round(weights.primaryTopic * 0.55);
  }

  // 2. Paragraph contextual relevance (max 25)
  const contextInput = `${sectionHeading} ${paragraphText}`.trim();
  const contextTokens = new Set(tokenizeSignificantTerms(contextInput));
  const destContextOverlap = [...destProfile.primaryTokens].filter((t) => contextTokens.has(t)).length;
  const clusterTokens = new Set(tokenizeSignificantTerms(
    STRICT_SYNONYM_GROUPS
      .filter((g) => g.cluster === destProfile.topicCluster)
      .flatMap((g) => g.phrases)
      .join(" ")
  ));
  const medicalContextMatches = [...clusterTokens].filter((t) => contextTokens.has(t)).length;
  const wordCount = contextInput.split(/\s+/).filter(Boolean).length;

  let paragraphContextScore = 0;
  if (anchorInfo.isBrandAnchor && /\boracle\s+eye\s+hospital\b/i.test(contextInput) && wordCount >= 12) {
    paragraphContextScore = weights.paragraphContext;
  } else if (wordCount >= 18 && (destContextOverlap >= 2 || medicalContextMatches >= 2)) {
    paragraphContextScore = weights.paragraphContext;
  } else if (wordCount >= 12 && (destContextOverlap >= 1 || medicalContextMatches >= 1)) {
    paragraphContextScore = Math.round(weights.paragraphContext * 0.84);
  } else if (wordCount >= 10) {
    paragraphContextScore = Math.round(weights.paragraphContext * 0.64);
  } else {
    paragraphContextScore = Math.round(weights.paragraphContext * 0.32);
  }

  // Check if section heading directly aligns with destination topic for extra clarity
  const headingProfile = sectionHeading ? detectTopicProfileFromText(sectionHeading, "") : null;
  if (headingProfile && headingProfile.topicCluster === destProfile.topicCluster) {
    paragraphContextScore = Math.min(weights.paragraphContext, paragraphContextScore + 2);
  }

  // 3. Search intent compatibility (max 20)
  let intentScore = 0;
  let intentCompatibilityLabel = "Compatible";
  if (anchorInfo.anchorIntent === destProfile.searchIntent) {
    intentScore = weights.intentCompatibility;
    intentCompatibilityLabel = "Exact intent match";
  } else if (
    (["treatment", "disease"].includes(anchorInfo.anchorIntent) && ["treatment", "disease", "diagnostic", "informational"].includes(destProfile.searchIntent)) ||
    (anchorInfo.anchorIntent === "diagnostic" && destProfile.searchIntent === "treatment")
  ) {
    intentScore = Math.round(weights.intentCompatibility * 0.9);
    intentCompatibilityLabel = "Compatible clinical intent";
  } else if (destProfile.searchIntent === "hospital_location" && anchorInfo.isBrandAnchor) {
    intentScore = weights.intentCompatibility;
    intentCompatibilityLabel = "Exact brand intent";
  } else {
    intentScore = Math.round(weights.intentCompatibility * 0.5);
    intentCompatibilityLabel = "Weak intent alignment";
  }

  // 4. Source-to-destination topic relationship (max 10)
  let sourceRelationshipScore = 0;
  let relationshipSummary = "Related ophthalmology context";
  const bridgeKey = `${sourceProfile.topicCluster}->${destProfile.topicCluster}`;
  if (sourceProfile.topicCluster === destProfile.topicCluster) {
    sourceRelationshipScore = weights.sourceRelationship;
    relationshipSummary = `Same topic cluster (${destProfile.topicCluster})`;
  } else if (ALLOWED_CROSS_CLUSTER_BRIDGES.has(bridgeKey) && paragraphContextScore >= Math.round(weights.paragraphContext * 0.8)) {
    sourceRelationshipScore = Math.round(weights.sourceRelationship * 0.8);
    relationshipSummary = `Paragraph establishes clinical cross-cluster bridge (${bridgeKey})`;
  } else if (paragraphContextScore >= weights.paragraphContext - 2 && sourceProfile.pageRole === "informational") {
    sourceRelationshipScore = Math.round(weights.sourceRelationship * 0.7);
    relationshipSummary = "Educational article provides strong contextual section";
  } else if (paragraphContextScore >= Math.round(weights.paragraphContext * 0.84)) {
    sourceRelationshipScore = Math.round(weights.sourceRelationship * 0.6);
    relationshipSummary = "Cross-topic clinical mention supported by paragraph";
  } else {
    sourceRelationshipScore = Math.round(weights.sourceRelationship * 0.2);
    relationshipSummary = "Weak source-to-destination topic link";
  }

  // 5. Destination title & slug relevance (max 10)
  const anchorTokens = [...anchorInfo.tokens];
  const titleHits = anchorTokens.filter((t) => destProfile.primaryTokens.has(t)).length;
  const slugHits = anchorTokens.filter((t) => destProfile.slugTokens.has(t)).length;
  let titleSlugScore = 0;
  if (anchorInfo.isBrandAnchor && (/\boracle\s+eye\s+hospital\b/i.test(destProfile.title || "") || destProfile.path === "/")) {
    titleSlugScore = weights.titleSlugRelevance;
  } else if (anchorTokens.length && titleHits === anchorTokens.length && slugHits >= Math.max(1, anchorTokens.length - 1)) {
    titleSlugScore = weights.titleSlugRelevance;
  } else if (titleHits >= 1 && slugHits >= 1) {
    titleSlugScore = Math.round(weights.titleSlugRelevance * 0.8);
  } else if (titleHits >= 1 || slugHits >= 1) {
    titleSlugScore = Math.round(weights.titleSlugRelevance * 0.6);
  } else {
    titleSlugScore = Math.round(weights.titleSlugRelevance * 0.2);
  }

  const totalScore = Math.min(
    100,
    Math.max(
      0,
      primaryTopicScore +
        paragraphContextScore +
        intentScore +
        sourceRelationshipScore +
        titleSlugScore
    )
  );

  const hardRejectReasons = [];
  if (paragraphContextScore < Math.round(weights.paragraphContext * 0.5)) {
    hardRejectReasons.push("Insufficient contextual support in source paragraph.");
  }
  if (titleSlugScore < Math.round(weights.titleSlugRelevance * 0.4) && !isRuleMatch) {
    hardRejectReasons.push(`Destination title/slug does not focus on "${anchorPhrase}".`);
  }

  let hardRejected = hardRejectReasons.length > 0 || totalScore < reviewMin;
  const effectiveScore = hardRejected && hardRejectReasons.length > 0 ? 0 : totalScore;
  const bucket = classifyConfidenceBucket({
    valid: !hardRejected,
    hardRejected,
    technicalBlocked: false,
    notValidated: false,
    score: effectiveScore,
    highConfidenceMin,
    reviewMin,
    matchType,
  });

  const confidenceTier = bucket.confidenceTier;
  const actionableStatus =
    bucket.classification === "invalid"
      ? "invalid"
      : bucket.classification === "manual_review"
      ? "needs_review"
      : "pending";

  const rejectionReason = hardRejected
    ? hardRejectReasons[0] || `Score ${effectiveScore}/100 is below minimum threshold (${reviewMin}).`
    : null;

  const explanation = hardRejected
    ? rejectionReason
    : `${matchType.replaceAll("_", " ")} (${primaryTopicScore}/${weights.primaryTopic}) in ${destProfile.topicCluster} cluster; ${relationshipSummary.toLowerCase()}; ${intentCompatibilityLabel.toLowerCase()} (${effectiveScore}/100).`;

  return {
    valid: !hardRejected,
    hardRejected,
    score: effectiveScore,
    relevance: Number((effectiveScore / 100).toFixed(2)),
    classification: bucket.classification,
    badgeLabel: bucket.badgeLabel,
    badgeColor: bucket.badgeColor,
    canApprove: bucket.canApprove,
    confidenceTier,
    recommendedStatus: actionableStatus,
    needsReview: actionableStatus === "needs_review",
    matchType,
    isRuleMatch: Boolean(isRuleMatch),
    rejectionReason,
    explanation,
    searchIntentCompatibility: intentCompatibilityLabel,
    sourceTopic: sourceProfile.topicCluster,
    sourceSubtopic: sourceProfile.subtopic,
    sourceIntent: sourceProfile.searchIntent,
    destinationTopic: destProfile.topicCluster,
    destinationSubtopic: destProfile.subtopic,
    destinationIntent: destProfile.searchIntent,
    destinationPrimaryKeyword: destProfile.primaryKeyword,
    breakdown: {
      primaryTopic: { score: primaryTopicScore, max: weights.primaryTopic },
      paragraphContext: { score: paragraphContextScore, max: weights.paragraphContext },
      intentCompatibility: { score: intentScore, max: weights.intentCompatibility },
      sourceRelationship: { score: sourceRelationshipScore, max: weights.sourceRelationship },
      titleSlugRelevance: { score: titleSlugScore, max: weights.titleSlugRelevance },
    },
  };
}

function buildRejectedEvaluation({
  reason,
  destProfile,
  sourceProfile,
  anchorPhrase,
  matchType,
  weights,
}) {
  return {
    valid: false,
    hardRejected: true,
    score: 0,
    relevance: 0,
    classification: "invalid",
    badgeLabel: "Invalid",
    badgeColor: "red",
    canApprove: false,
    confidenceTier: "invalid",
    recommendedStatus: "invalid",
    needsReview: false,
    matchType,
    isRuleMatch: matchType === "explicit_rule",
    rejectionReason: reason,
    explanation: reason,
    searchIntentCompatibility: "Incompatible",
    sourceTopic: sourceProfile.topicCluster,
    sourceSubtopic: sourceProfile.subtopic,
    sourceIntent: sourceProfile.searchIntent,
    destinationTopic: destProfile.topicCluster,
    destinationSubtopic: destProfile.subtopic,
    destinationIntent: destProfile.searchIntent,
    destinationPrimaryKeyword: destProfile.primaryKeyword,
    matchedAnchor: anchorPhrase,
    breakdown: {
      primaryTopic: { score: 0, max: weights.primaryTopic },
      paragraphContext: { score: 0, max: weights.paragraphContext },
      intentCompatibility: { score: 0, max: weights.intentCompatibility },
      sourceRelationship: { score: 0, max: weights.sourceRelationship },
      titleSlugRelevance: { score: 0, max: weights.titleSlugRelevance },
    },
  };
}

/**
 * Resolve competing candidate destinations for the exact same text occurrence (span),
 * picking only the single best canonical destination and flagging ambiguity when close.
 */
export function rankAndSelectBestCandidates(candidates = [], maxLinks = 5) {
  const byOccurrenceKey = new Map();
  for (const cand of candidates) {
    if (!cand?.evaluation?.valid) continue;
    const occKey = cand.occurrenceKey || `${cand.locationKey}:${cand.span?.start ?? 0}:${cand.span?.end ?? 0}`;
    if (!byOccurrenceKey.has(occKey)) byOccurrenceKey.set(occKey, []);
    byOccurrenceKey.get(occKey).push(cand);
  }

  const winnersPerOccurrence = [];
  for (const group of byOccurrenceKey.values()) {
    // Rank strictly by score, primary rule/exact match, canonical route (prefer root SEO/service over /services/ alias or cost/blog)
    group.sort((a, b) => {
      if (b.evaluation.score !== a.evaluation.score) return b.evaluation.score - a.evaluation.score;
      const aGenBoost = a.destProfile?.isSpecialized ? 0 : 1;
      const bGenBoost = b.destProfile?.isSpecialized ? 0 : 1;
      if (bGenBoost !== aGenBoost) return bGenBoost - aGenBoost;
      const aRule = a.ruleId ? 1 : 0;
      const bRule = b.ruleId ? 1 : 0;
      if (bRule !== aRule) return bRule - aRule;
      const aRoleRank = a.destProfile?.pageRole === "treatment" || a.destProfile?.pageRole === "disease" || a.destProfile?.pageRole === "diagnostic" ? 2 : 1;
      const bRoleRank = b.destProfile?.pageRole === "treatment" || b.destProfile?.pageRole === "disease" || b.destProfile?.pageRole === "diagnostic" ? 2 : 1;
      if (bRoleRank !== aRoleRank) return bRoleRank - aRoleRank;
      const aAliasPenalty = String(a.targetPath || "").startsWith("/services/") ? 1 : 0;
      const bAliasPenalty = String(b.targetPath || "").startsWith("/services/") ? 1 : 0;
      if (aAliasPenalty !== bAliasPenalty) return aAliasPenalty - bAliasPenalty;
      return String(a.targetPath || "").length - String(b.targetPath || "").length;
    });

    const winner = group[0];
    const runnerUp = group[1];
    if (
      runnerUp &&
      runnerUp.targetPath !== winner.targetPath &&
      winner.evaluation.score - runnerUp.evaluation.score <= 3 &&
      winner.evaluation.confidenceTier === "high"
    ) {
      // Flag genuinely ambiguous close tie for manual review
      winner.ambiguousAlternatives = group.slice(1, 3).map((alt) => ({
        path: alt.targetPath,
        title: alt.destProfile?.cleanTitle || alt.targetPath,
        score: alt.evaluation.score,
      }));
    }
    winnersPerOccurrence.push(winner);
  }

  // Sort winners across the whole page by phrase length + relevance score, preventing overlapping spans & duplicate destinations
  winnersPerOccurrence.sort(
    (a, b) =>
      b.evaluation.score - a.evaluation.score ||
      b.matchedPhrase.length - a.matchedPhrase.length
  );

  const accepted = [];
  const usedSpansByLocation = new Map();
  const seenDestCanonical = new Set();

  for (const cand of winnersPerOccurrence) {
    if (accepted.length >= maxLinks) break;
    const dedupeDestKey = String(cand.canonicalSlugKey || cand.targetPath || "").toLowerCase();
    if (seenDestCanonical.has(dedupeDestKey)) continue;

    const spans = usedSpansByLocation.get(cand.locationKey) || [];
    const overlaps =
      cand.span &&
      spans.some((existing) => cand.span.start < existing.end && cand.span.end > existing.start);
    if (overlaps) continue;

    if (cand.span) {
      spans.push(cand.span);
      usedSpansByLocation.set(cand.locationKey, spans);
    }
    seenDestCanonical.add(dedupeDestKey);
    accepted.push(cand);
  }

  return accepted;
}
