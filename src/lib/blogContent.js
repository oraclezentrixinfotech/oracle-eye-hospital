import { sanitizeHtml } from "@/lib/sanitizeHtml";
import { parseBlogBody } from "@/lib/parseBlogBody";
import { SITE_URL, normalizeCanonicalUrl } from "@/lib/siteUrl";

export const DEFAULT_BLOG_IMAGE = "/Assets/img/services/Cataract-Service.png";
export const DEFAULT_BLOG_ICON = "/uploads/logos/c4550579-1574-4a3b-8255-8c0bd6c690ee.png";
export const DEFAULT_BLOG_CATEGORY = "Eye Care";
export const DEFAULT_BLOG_AUTHOR = "Dr. Girjesh Kain";

export const DEFAULT_REVIEWED_BY = {
  department: "Department of Ophthalmology",
  hospital: "Oracle Eye Hospital",
  address: "491, Hi-Street, Near TDI City, Parampara, MDA, Moradabad, Uttar Pradesh 244001, India",
  phone: "+91 8006803111",
  website: SITE_URL,
};

export function slugifyBlog(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function formatBlogDate(input) {
  if (!input) {
    return new Date().toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  const str = String(input).trim();
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(str)) {
    return parsed.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  return str;
}

export function getBlogCanonicalUrl(slug, customCanonical = "") {
  const cleanCustom = String(customCanonical || "").trim();
  if (cleanCustom) {
    return normalizeCanonicalUrl(cleanCustom);
  }
  const cleanSlug = slugifyBlog(slug);
  return cleanSlug ? `${SITE_URL}/blog/${cleanSlug}` : `${SITE_URL}/blog`;
}

export function toAbsoluteImageUrl(imgPath) {
  const val = String(imgPath || "").trim();
  if (!val) return `${SITE_URL}${DEFAULT_BLOG_IMAGE}`;
  if (/^https?:\/\//i.test(val)) return val;
  return `${SITE_URL}${val.startsWith("/") ? val : `/${val}`}`;
}

export function estimateReadTime(textOrSections, fallback = "4 min read") {
  let plain = "";
  if (typeof textOrSections === "string") {
    plain = textOrSections;
  } else if (textOrSections && typeof textOrSections === "object") {
    const parts = [textOrSections.introduction || ""];
    for (const sec of textOrSections.sections || []) {
      parts.push(sec.heading || "");
      for (const blk of sec.content || []) {
        if (blk.type === "paragraph") parts.push(blk.text || "");
        if (blk.type === "bullets" && Array.isArray(blk.items)) parts.push(blk.items.join(" "));
      }
    }
    plain = parts.join(" ");
  }
  const words = String(plain || "")
    .replace(/<[^>]+>/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (!words) return fallback;
  const mins = Math.max(1, Math.ceil(words / 180));
  return `${mins} min read`;
}

export function createEmptySection(heading = "", withDefaultBlocks = false) {
  if (withDefaultBlocks) {
    return {
      heading: heading || "",
      content: [
        { type: "paragraph", text: "" },
        { type: "bullets", items: [""] },
      ],
    };
  }
  return {
    heading: heading || "",
    content: [{ type: "paragraph", text: "" }],
  };
}

export function createKeyTakeawaysSection(items = [""]) {
  return {
    heading: "Key Takeaways",
    content: [
      {
        type: "bullets",
        items: Array.isArray(items) && items.length > 0 ? items : [""],
      },
    ],
  };
}

export function formatDefaultMetaTitle(title) {
  const cleanTitle = String(title || "").trim();
  if (!cleanTitle) return "";
  if (/oracle\s*eye\s*hospital/i.test(cleanTitle)) return cleanTitle;
  return `${cleanTitle} | Oracle Eye Hospital`;
}

export function buildDefaultBlogContent(overrides = {}) {
  const slug = slugifyBlog(
    String(overrides.slug || overrides.title || "")
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/^\/?blog\//i, "")
      .replace(/^\/+/, "")
  );
  const title = String(overrides.title || "").trim();
  const subtitle = String(overrides.subtitle || "").trim();
  const excerpt = String(overrides.content || overrides.excerpt || subtitle || "").trim();
  const image = String(overrides.image || "").trim();
  const canonical = getBlogCanonicalUrl(slug, overrides?.metaTags?.alternates?.canonical);
  const absImg = toAbsoluteImageUrl(image);
  const metaTitle = String(overrides?.metaTags?.title || formatDefaultMetaTitle(title)).trim();
  const metaDesc = String(overrides?.metaTags?.description || excerpt || subtitle || "").trim();

  return {
    id: overrides.id ?? 0,
    slug,
    title,
    subtitle,
    category: String(overrides.category || DEFAULT_BLOG_CATEGORY).trim(),
    author: String(overrides.author || DEFAULT_BLOG_AUTHOR).trim(),
    date: String(overrides.date || overrides.publishedDate || formatBlogDate()).trim(),
    readTime: String(overrides.readTime || "4 min read").trim(),
    image,
    content: excerpt,
    tags:
      Array.isArray(overrides.tags) && overrides.tags.length > 0
        ? overrides.tags.map((t) => String(t || ""))
        : ["Eye Care", "Oracle Eye Hospital"],
    fullContent: {
      introduction: String(overrides?.fullContent?.introduction || "").trim(),
      reviewedBy: {
        department:
          overrides?.fullContent?.reviewedBy?.department ?? DEFAULT_REVIEWED_BY.department,
        hospital:
          overrides?.fullContent?.reviewedBy?.hospital ?? DEFAULT_REVIEWED_BY.hospital,
        address:
          overrides?.fullContent?.reviewedBy?.address ?? DEFAULT_REVIEWED_BY.address,
        phone: overrides?.fullContent?.reviewedBy?.phone ?? DEFAULT_REVIEWED_BY.phone,
        website:
          overrides?.fullContent?.reviewedBy?.website ?? DEFAULT_REVIEWED_BY.website,
      },
      sections:
        Array.isArray(overrides?.fullContent?.sections) &&
        overrides.fullContent.sections.length > 0
          ? overrides.fullContent.sections
          : [createEmptySection("", false), createKeyTakeawaysSection([""])],
    },
    faqs:
      Array.isArray(overrides.faqs) && overrides.faqs.length > 0
        ? overrides.faqs
        : [{ question: "", answer: "" }],
    metaTags: {
      title: metaTitle,
      description: metaDesc,
      keywords: String(overrides?.metaTags?.keywords || "").trim(),
      alternates: {
        canonical,
      },
      openGraph: {
        type: overrides?.metaTags?.openGraph?.type || "article",
        url: normalizeCanonicalUrl(overrides?.metaTags?.openGraph?.url || canonical),
        title: overrides?.metaTags?.openGraph?.title || metaTitle,
        description: overrides?.metaTags?.openGraph?.description || metaDesc,
        images:
          Array.isArray(overrides?.metaTags?.openGraph?.images) &&
          overrides.metaTags.openGraph.images.length > 0
            ? overrides.metaTags.openGraph.images
            : [
                {
                  url: absImg,
                  width: 1200,
                  height: 630,
                  alt: title || "Oracle Eye Hospital Blog",
                },
              ],
      },
      twitter: {
        card: overrides?.metaTags?.twitter?.card || "summary_large_image",
        title: overrides?.metaTags?.twitter?.title || metaTitle,
        description: overrides?.metaTags?.twitter?.description || metaDesc,
        images:
          Array.isArray(overrides?.metaTags?.twitter?.images) &&
          overrides.metaTags.twitter.images.length > 0
            ? overrides.metaTags.twitter.images
            : [absImg],
      },
      icons: {
        icon: overrides?.metaTags?.icons?.icon || DEFAULT_BLOG_ICON,
      },
    },
  };
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function ensureInlineHtml(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const looksLikeHtml = /<\/?(?:p|h[1-6]|ul|ol|li|strong|em|b|i|u|s|a|blockquote|pre|code|table|thead|tbody|tr|th|td|img|br|div|span)\b[^>]*>/i.test(
    raw
  );
  return looksLikeHtml ? sanitizeHtml(raw) : escapeHtml(raw);
}

/**
 * Normalizes and sanitizes fullContent, faqs, tags, and metaTags for persistence.
 */
export function normalizeBlogStructuredFields(input = {}, fallbackSlug = "", fallbackTitle = "", fallbackExcerpt = "", fallbackImage = "") {
  const slug = slugifyBlog(input.slug || fallbackSlug || fallbackTitle);
  const title = String(input.title || fallbackTitle || "").trim();
  const subtitle = String(input.subtitle || "").trim().slice(0, 500);
  const category = String(input.category || DEFAULT_BLOG_CATEGORY).trim().slice(0, 120);
  const author = String(input.author || DEFAULT_BLOG_AUTHOR).trim().slice(0, 160);
  const publishedDate = String(input.date || input.publishedDate || formatBlogDate()).trim().slice(0, 80);

  const rawTags = Array.isArray(input.tags)
    ? input.tags
    : typeof input.tags === "string"
    ? input.tags.split(",")
    : [];
  const tags = rawTags
    .map((t) => String(t || "").trim())
    .filter(Boolean)
    .slice(0, 20);

  const rawFull = input.fullContent && typeof input.fullContent === "object" ? input.fullContent : {};
  const introduction = sanitizeHtml(String(rawFull.introduction || "").trim());

  const rawReviewed = rawFull.reviewedBy && typeof rawFull.reviewedBy === "object" ? rawFull.reviewedBy : {};
  const reviewedBy = {
    department: String(rawReviewed.department ?? DEFAULT_REVIEWED_BY.department).trim().slice(0, 200),
    hospital: String(rawReviewed.hospital ?? DEFAULT_REVIEWED_BY.hospital).trim().slice(0, 200),
    address: String(rawReviewed.address ?? DEFAULT_REVIEWED_BY.address).trim().slice(0, 400),
    phone: String(rawReviewed.phone ?? DEFAULT_REVIEWED_BY.phone).trim().slice(0, 80),
    website: String(rawReviewed.website ?? DEFAULT_REVIEWED_BY.website).trim().slice(0, 300),
  };

  const rawSections = Array.isArray(rawFull.sections) ? rawFull.sections : [];
  const sections = rawSections
    .map((sec) => {
      if (!sec || typeof sec !== "object") return null;
      const heading = String(sec.heading || "").trim().slice(0, 250);
      const rawBlocks = Array.isArray(sec.content) ? sec.content : [];
      const content = rawBlocks
        .map((blk) => {
          if (!blk || typeof blk !== "object") return null;
          if (blk.type === "bullets") {
            const items = (Array.isArray(blk.items) ? blk.items : [])
              .map((it) => sanitizeHtml(String(it || "").trim()))
              .filter(Boolean);
            return items.length > 0 ? { type: "bullets", items } : null;
          }
          const cleaned = sanitizeHtml(String(blk.text || "").trim());
          return cleaned ? { type: "paragraph", text: cleaned } : null;
        })
        .filter(Boolean);

      if (!heading && content.length === 0) return null;
      return { heading, content };
    })
    .filter(Boolean);

  const fullContent = { introduction, reviewedBy, sections };

  const rawFaqs = Array.isArray(input.faqs) ? input.faqs : [];
  const faqs = rawFaqs
    .map((f) => {
      if (!f || typeof f !== "object") return null;
      const question = String(f.question || f.q || "").trim().slice(0, 400);
      const answer = sanitizeHtml(String(f.answer || f.a || "").trim());
      if (!question && !answer) return null;
      return { question, answer };
    })
    .filter((f) => f && f.question && f.answer);

  const excerptText = String(input.content || input.excerpt || fallbackExcerpt || subtitle || "").trim();
  const readTime = String(input.readTime || estimateReadTime(fullContent)).trim().slice(0, 60);

  const rawMeta = input.metaTags && typeof input.metaTags === "object" ? input.metaTags : {};
  const metaTitle = String(rawMeta.title || formatDefaultMetaTitle(title)).trim().slice(0, 255);
  const metaDescription = String(rawMeta.description || excerptText || subtitle || "").trim().slice(0, 1000);
  const keywords = String(rawMeta.keywords || tags.join(", ")).trim().slice(0, 1000);
  const canonical = getBlogCanonicalUrl(slug, rawMeta?.alternates?.canonical);
  const imageForMeta = String(input.image || fallbackImage || "").trim();
  const absImg = toAbsoluteImageUrl(imageForMeta);

  const rawOgImg =
    Array.isArray(rawMeta?.openGraph?.images) && rawMeta.openGraph.images[0]
      ? rawMeta.openGraph.images[0]
      : {};
  const ogImgUrl = String(rawOgImg.url || "").trim() ? toAbsoluteImageUrl(rawOgImg.url) : absImg;

  const rawTwImg =
    Array.isArray(rawMeta?.twitter?.images) && rawMeta.twitter.images[0]
      ? String(rawMeta.twitter.images[0]).trim()
      : "";
  const twImgUrl = rawTwImg ? toAbsoluteImageUrl(rawTwImg) : ogImgUrl;

  const metaTags = {
    title: metaTitle,
    description: metaDescription,
    keywords,
    alternates: {
      canonical,
    },
    openGraph: {
      type: String(rawMeta?.openGraph?.type || "article").trim() || "article",
      url: normalizeCanonicalUrl(rawMeta?.openGraph?.url || canonical),
      title: String(rawMeta?.openGraph?.title || metaTitle).trim().slice(0, 255),
      description: String(rawMeta?.openGraph?.description || metaDescription).trim().slice(0, 1000),
      images: [
        {
          url: ogImgUrl,
          width: Number(rawOgImg.width) || 1200,
          height: Number(rawOgImg.height) || 630,
          alt: String(rawOgImg.alt || title || "Oracle Eye Hospital Blog").trim().slice(0, 255),
        },
      ],
    },
    twitter: {
      card: String(rawMeta?.twitter?.card || "summary_large_image").trim() || "summary_large_image",
      title: String(rawMeta?.twitter?.title || metaTitle).trim().slice(0, 255),
      description: String(rawMeta?.twitter?.description || metaDescription).trim().slice(0, 1000),
      images: [twImgUrl],
    },
    icons: {
      icon: String(rawMeta?.icons?.icon || DEFAULT_BLOG_ICON).trim() || DEFAULT_BLOG_ICON,
    },
  };

  return {
    subtitle,
    category,
    author,
    publishedDate,
    readTime,
    tags,
    fullContent,
    faqs,
    metaTags,
  };
}

/**
 * Compiles structured fullContent into semantic HTML for Post.body compatibility.
 */
export function compileBlogBodyHtml(fullContent = {}, fallbackBody = "") {
  const parts = [];
  if (fullContent?.introduction) {
    const intro = ensureInlineHtml(fullContent.introduction);
    if (intro) {
      parts.push(intro.startsWith("<") ? intro : `<p>${intro}</p>`);
    }
  }

  for (const sec of fullContent?.sections || []) {
    if (sec.heading) {
      parts.push(`<h2>${escapeHtml(sec.heading)}</h2>`);
    }
    for (const blk of sec.content || []) {
      if (blk.type === "paragraph" && blk.text) {
        const htmlText = ensureInlineHtml(blk.text);
        if (htmlText) {
          parts.push(/^<(?:p|div|h[1-6]|ul|ol|blockquote|table|pre)\b/i.test(htmlText) ? htmlText : `<p>${htmlText}</p>`);
        }
      } else if (blk.type === "bullets" && Array.isArray(blk.items) && blk.items.length > 0) {
        const lis = blk.items
          .map((item) => ensureInlineHtml(item))
          .filter(Boolean)
          .map((item) => `<li>${item}</li>`)
          .join("");
        if (lis) parts.push(`<ul>${lis}</ul>`);
      }
    }
  }

  const compiled = parts.join("\n").trim();
  return compiled || String(fallbackBody || "").trim();
}

/**
 * Converts any Post row (structured OR legacy HTML/markdown) into the canonical content object.
 */
export function hydrateBlogContentFromPost(post) {
  if (!post) return buildDefaultBlogContent();

  const hasStructuredSections =
    post.fullContent &&
    typeof post.fullContent === "object" &&
    Array.isArray(post.fullContent.sections) &&
    post.fullContent.sections.length > 0;

  let fullContent = post.fullContent && typeof post.fullContent === "object" ? post.fullContent : null;

  if (!hasStructuredSections && post.body) {
    const blocks = parseBlogBody(post.body);
    const introParts = [];
    const sections = [];
    let current = null;

    for (const blk of blocks) {
      if (/^h[1-6]$/.test(blk.type)) {
        if (current) sections.push(current);
        current = { heading: blk.text, content: [] };
        continue;
      }

      if (!current) {
        if (blk.type === "html" && blk.html) introParts.push(blk.html);
        else if (blk.type === "p" && blk.text) introParts.push(`<p>${escapeHtml(blk.text)}</p>`);
        else if ((blk.type === "ul" || blk.type === "ol") && Array.isArray(blk.items)) {
          current = {
            heading: "Overview",
            content: [{ type: "bullets", items: blk.items }],
          };
        }
        continue;
      }

      if (blk.type === "html" && blk.html) {
        current.content.push({ type: "paragraph", text: blk.html });
      } else if (blk.type === "p" && blk.text) {
        current.content.push({ type: "paragraph", text: blk.text });
      } else if ((blk.type === "ul" || blk.type === "ol") && Array.isArray(blk.items)) {
        current.content.push({ type: "bullets", items: blk.items });
      }
    }
    if (current) sections.push(current);

    fullContent = {
      introduction: fullContent?.introduction || introParts.join("\n").trim(),
      reviewedBy: fullContent?.reviewedBy || { ...DEFAULT_REVIEWED_BY },
      sections: sections.length > 0 ? sections : [createEmptySection("", false)],
    };
  }

  return buildDefaultBlogContent({
    id: post.id || 0,
    slug: post.slug || "",
    title: post.title || "",
    subtitle: post.subtitle || "",
    category: post.category || post.heroBadge || DEFAULT_BLOG_CATEGORY,
    author: post.author || DEFAULT_BLOG_AUTHOR,
    date: post.publishedDate || formatBlogDate(post.createdAt),
    readTime: post.readTime || estimateReadTime(post.body || fullContent || post.excerpt),
    image: post.image || "",
    content: post.excerpt || "",
    tags: Array.isArray(post.tags) ? post.tags : [],
    fullContent: fullContent || undefined,
    faqs: Array.isArray(post.faqs) ? post.faqs : [],
    metaTags: post.metaTags && typeof post.metaTags === "object" ? post.metaTags : undefined,
  });
}

export function formatBlogContentJsx(contentObj) {
  const titleLabel = contentObj?.title || "Blog Title";
  return `// content.jsx - ${titleLabel}\n\nexport const content = ${JSON.stringify(contentObj, null, 2)};\n\nexport default content;\n`;
}

/**
 * Safely parses a JS/JSX `export const content = { ... }` or JSON string into an object.
 */
function tryParseJsOrJsonContent(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;

  // Direct JSON
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      return JSON.parse(text);
    } catch {
      // fall through to relaxed JS object parser
    }
  }

  // Extract object from `export const content = { ... };`
  const exportMatch = text.match(/(?:export\s+const\s+\w+\s*=|const\s+\w+\s*=|module\.exports\s*=)\s*(\{[\s\S]*\})\s*;?\s*(?:export\s+default\s+\w+\s*;?)?$/i);
  const candidate = exportMatch ? exportMatch[1] : text;
  if (!candidate.startsWith("{")) return null;

  try {
    // Convert relaxed JS object literal (single quotes, unquoted keys, trailing commas) into strict JSON
    let jsonLike = "";
    let i = 0;
    const len = candidate.length;

    while (i < len) {
      const ch = candidate[i];

      // Line comment //
      if (ch === "/" && candidate[i + 1] === "/") {
        while (i < len && candidate[i] !== "\n") i++;
        continue;
      }
      // Block comment /* */
      if (ch === "/" && candidate[i + 1] === "*") {
        i += 2;
        while (i < len && !(candidate[i] === "*" && candidate[i + 1] === "/")) i++;
        i += 2;
        continue;
      }
      // Double-quoted string
      if (ch === '"') {
        let str = '"';
        i++;
        while (i < len) {
          const c = candidate[i];
          if (c === "\\") {
            str += c + (candidate[i + 1] || "");
            i += 2;
            continue;
          }
          if (c === '"') {
            str += '"';
            i++;
            break;
          }
          if (c === "\n") str += "\\n";
          else if (c === "\r") str += "";
          else str += c;
          i++;
        }
        jsonLike += str;
        continue;
      }
      // Single-quoted or template string -> convert to double-quoted JSON string
      if (ch === "'" || ch === "`") {
        const quote = ch;
        let inner = "";
        i++;
        while (i < len) {
          const c = candidate[i];
          if (c === "\\") {
            const next = candidate[i + 1] || "";
            if (next === "'") inner += "'";
            else if (next === '"') inner += '\\"';
            else inner += "\\" + next;
            i += 2;
            continue;
          }
          if (c === quote) {
            i++;
            break;
          }
          if (c === '"') inner += '\\"';
          else if (c === "\n") inner += "\\n";
          else if (c === "\r") inner += "";
          else inner += c;
          i++;
        }
        jsonLike += `"${inner}"`;
        continue;
      }

      jsonLike += ch;
      i++;
    }

    // Quote unquoted object keys: `{ key:` or `, key:`
    jsonLike = jsonLike.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3');
    // Remove trailing commas before `}` or `]`
    jsonLike = jsonLike.replace(/,(\s*[}\]])/g, "$1");

    return JSON.parse(jsonLike);
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function preprocessHtmlToStructuredText(raw) {
  let text = String(raw || "");
  const looksLikeHtml = /<(?:p|h[1-6]|ul|ol|li|br|div|table)\b[^>]*>/i.test(text);
  if (!looksLikeHtml) return text;

  // Preserve <table>...</table> on single lines so section parser keeps them intact
  text = text.replace(/<table[\s\S]*?<\/table>/gi, (tbl) => {
    return "\n" + tbl.replace(/\s*\n\s*/g, " ") + "\n";
  });

  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, inner) => `\n# ${decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim()}\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `\n## ${decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim()}\n`)
    .replace(/<h([3-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, _lvl, inner) => `\n### ${decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim()}\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `- ${inner.replace(/<\/?p[^>]*>/gi, "").trim()}\n`)
    .replace(/<\/(?:p|div|blockquote)>/gi, "\n")
    .replace(/<(?:p|div|blockquote)[^>]*>/gi, "\n")
    .replace(/<\/?(?:ul|ol)[^>]*>/gi, "\n");

  return decodeHtmlEntities(text);
}

const INLINE_META_KEYS_PATTERN =
  "(?:SEO\\s+TITLE|META\\s+TITLE|PAGE\\s+TITLE|META\\s+DESCRIPTION|SEO\\s+DESCRIPTION|URL\\s+SLUG|FOCUS\\s+KEYWORD|PRIMARY\\s+KEYWORD|SECONDARY\\s+KEYWORDS|META\\s+KEYWORDS|KEYWORDS|CANONICAL\\s+URL|CANONICAL|HERO\\s+BADGE|READ\\s+TIME|FEATURED\\s+IMAGE|SUBTITLE|CATEGORY|AUTHOR|EXCERPT|SUMMARY|TITLE|SLUG|TAGS|BADGE|DATE|IMAGE|DEPARTMENT|HOSPITAL|ADDRESS|PHONE|WEBSITE)";

function splitInlineMetadataAndHeadings(text) {
  // Insert newline before metadata keys (including optional "(58 chars)" suffix) when joined inline
  const metaRegex = new RegExp(
    `(^|\\s)(${INLINE_META_KEYS_PATTERN}(?:\\s*\\([^)]{1,30}\\))?\\s*:)`,
    "gi"
  );
  let out = String(text || "").replace(metaRegex, (_, prefix, keyPart) => {
    return (prefix === "\n" ? "\n" : "\n") + keyPart.trimStart();
  });

  // Split inline markdown headings (# Title, ## Section, ### Subheading)
  out = out.replace(/([^\n])\s+(#{1,6}\s+)/g, "$1\n$2");

  // Strip stray bold wrappers around metadata keys like **SEO TITLE:** or **H1:**
  out = out.replace(/^\*\*([A-Za-z0-9\s/_()-]+):\*\*/gm, "$1:");
  out = out.replace(/^\*\*([A-Za-z0-9\s/_()-]+)\*\*:\s*/gm, "$1: ");

  return out;
}

/**
 * Parses uploaded/pasted blog content (.docx text/HTML, .txt, .json, or content.jsx) into the blog `content` structure.
 */
export function parseBlogDocumentText(rawText) {
  if (!rawText || !String(rawText).trim()) return null;

  let cleanedRaw = String(rawText)
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  // 1. Try JSON / content.jsx first
  const parsedObj = tryParseJsOrJsonContent(cleanedRaw);
  if (parsedObj && typeof parsedObj === "object" && (parsedObj.title || parsedObj.fullContent || parsedObj.slug)) {
    return buildDefaultBlogContent(parsedObj);
  }

  // 2. Convert HTML (e.g. from Word .docx mammoth.convertToHtml) and split inline metadata keys
  cleanedRaw = preprocessHtmlToStructuredText(cleanedRaw)
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ");
  cleanedRaw = splitInlineMetadataAndHeadings(cleanedRaw);

  const lines = cleanedRaw.split("\n");

  const meta = {
    title: "",
    subtitle: "",
    slug: "",
    category: "",
    author: "",
    date: formatBlogDate(),
    readTime: "",
    image: "",
    heroBadge: "",
    content: "",
    tags: [],
    metaTitle: "",
    metaDescription: "",
    focusKeyword: "",
    secondaryKeywords: "",
    keywords: "",
    canonical: "",
    introduction: "",
    reviewedBy: { ...DEFAULT_REVIEWED_BY },
  };

  const sections = [];
  const faqs = [];
  let currentSection = null;
  let currentFaq = null;
  let mode = "header"; // "header" | "intro" | "section" | "faq" | "reviewedBy"
  let currentBullets = null;

  const flushBullets = () => {
    if (currentBullets && currentBullets.length > 0 && currentSection) {
      currentSection.content.push({ type: "bullets", items: currentBullets });
    }
    currentBullets = null;
  };

  const flushSection = () => {
    flushBullets();
    if (currentSection && (currentSection.heading || currentSection.content.length > 0)) {
      sections.push(currentSection);
    }
    currentSection = null;
  };

  const flushFaq = () => {
    if (currentFaq && currentFaq.question && currentFaq.answer) {
      faqs.push(currentFaq);
    }
    currentFaq = null;
  };

  const stripPlainTags = (s) => String(s || "").replace(/<[^>]+>/g, "").trim();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushBullets();
      continue;
    }

    const plainLine = stripPlainTags(line);
    if (!plainLine) continue;

    if (/^[_\-—=]{3,}$/.test(plainLine)) {
      if (mode === "header") mode = "intro";
      continue;
    }

    // FAQ section trigger (matches "## Frequently Asked Questions", "## Frequently Asked Questions About ...", "FAQs:", etc.)
    const plainNoMd = plainLine
      .replace(/^#{1,6}\s*/, "")
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/:$/, "")
      .trim();

    if (
      /^(?:Frequently Asked Questions(?:\s*\([^)]*\))?(?:\s+(?:About|on|for)\s+.+)?|Patient FAQs|General FAQs|FAQs?)$/i.test(
        plainNoMd
      )
    ) {
      flushSection();
      mode = "faq";
      continue;
    }

    // Reviewed By section trigger
    if (/^(?:#{1,6}\s*)?(?:Medically\s+)?Reviewed\s*By\s*:?$/i.test(plainLine)) {
      flushSection();
      flushFaq();
      mode = "reviewedBy";
      continue;
    }

    // If inside FAQ mode, check whether a ## Heading starts a post-FAQ section (like Key Takeaways / Conclusion) vs a FAQ question heading (### Question?)
    if (mode === "faq") {
      const cleanFaqLine = plainLine
        .replace(/^#{1,6}\s*/, "")
        .replace(/^\*\*(.+)\*\*$/, "$1")
        .trim();

      const isPostFaqH2 =
        /^##\s+/.test(plainLine) &&
        !/\?\s*$/.test(cleanFaqLine) &&
        !/^(?:Q\d*|Question\s*\d*)\s*[:.-]/i.test(cleanFaqLine);

      if (!isPostFaqH2) {
        // Inline "Q: ... A: ..." on one line
        const inlineQAMatch = cleanFaqLine.match(
          /^(?:Q\d*|Question\s*\d*)\s*[:.-]\s*(.+?\?)\s+(?:A\d*|Answer\s*\d*)\s*[:.-]\s*(.+)$/i
        );
        if (inlineQAMatch) {
          flushFaq();
          faqs.push({
            question: inlineQAMatch[1].trim(),
            answer: inlineQAMatch[2].trim(),
          });
          continue;
        }

        const qMatch = cleanFaqLine.match(
          /^(?:\d+\.\s*)?(?:Q\d*|Question\s*\d*)\s*[:.-]\s*(.+)$/i
        );
        const isQMark = !qMatch && cleanFaqLine.endsWith("?") && cleanFaqLine.length < 260;

        if (qMatch || isQMark) {
          flushFaq();
          let qText = (qMatch ? qMatch[1] : cleanFaqLine)
            .replace(/^\*\*(.+)\*\*$/, "$1")
            .trim();
          currentFaq = { question: qText, answer: "" };
          continue;
        }

        const aMatch = cleanFaqLine.match(/^(?:A\d*|Answer\s*\d*)\s*[:.-]\s*(.+)$/i);
        if (currentFaq) {
          const ansHtml = line
            .replace(/^#{1,6}\s*/, "")
            .replace(/^(?:A\d*|Answer\s*\d*)\s*[:.-]\s*/i, "")
            .trim();
          const finalAns = aMatch ? aMatch[1].trim() : ansHtml;
          currentFaq.answer = currentFaq.answer
            ? `${currentFaq.answer}<br/>${finalAns}`
            : finalAns;
        }
        continue;
      }
      // Otherwise fall through to start the post-FAQ section
      flushFaq();
    }

    // Explicit Introduction header
    if (/^(?:#{1,6}\s*)?Introduction\s*:?$/i.test(plainLine)) {
      flushSection();
      mode = "intro";
      continue;
    }

    // Single # H1 Title
    const h1Match = plainLine.match(/^#\s+(.+)$/);
    if (h1Match) {
      let rawH1 = h1Match[1].trim();
      const splitH1 =
        rawH1.length > 90
          ? rawH1.match(/^([^?!]{10,130}[?!])\s+([A-Z][\s\S]{25,})$/)
          : null;
      if (splitH1) {
        meta.title = splitH1[1].trim();
        const trailingIntro = splitH1[2].trim();
        meta.introduction = meta.introduction
          ? `${meta.introduction}\n${trailingIntro}`
          : trailingIntro;
      } else {
        meta.title = rawH1;
      }
      mode = "intro";
      continue;
    }

    // ### Subheading inside a section -> bold paragraph block matching content.jsx
    const h3Match = plainLine.match(/^###+\s+(.+)$/);
    if (h3Match && mode === "section" && currentSection) {
      flushBullets();
      currentSection.content.push({
        type: "paragraph",
        text: `<strong>${h3Match[1].trim()}</strong>`,
      });
      continue;
    }

    // ## Section Heading (or ### if no section yet)
    const mdHeading = plainLine.match(/^#{2,6}\s+(.+)$/);
    if (mdHeading) {
      flushSection();
      flushFaq();
      mode = "section";
      let rawHeading = mdHeading[1].trim();
      const splitH2 =
        rawHeading.length > 100
          ? rawHeading.match(/^([^?!]{10,120}[?!])\s+([A-Z][\s\S]{25,})$/)
          : null;
      if (splitH2) {
        currentSection = {
          heading: splitH2[1].trim(),
          content: [{ type: "paragraph", text: splitH2[2].trim() }],
        };
      } else {
        currentSection = { heading: rawHeading, content: [] };
      }
      continue;
    }

    // Key (optional hints): Value metadata lines
    const kvMatch = plainLine.match(/^([A-Za-z][A-Za-z0-9\s/_-]{1,35}?)(?:\s*\([^)]{1,30}\))?:\s*(.+)$/);
    if (kvMatch) {
      const k = kvMatch[1].trim().toLowerCase().replace(/\s+/g, " ");
      const v = kvMatch[2].trim();

      if (k === "seo title" || k === "meta title" || k === "meta_title" || k === "page title") {
        meta.metaTitle = v;
        continue;
      }
      if (k === "meta description" || k === "meta_description" || k === "seo description" || k === "description") {
        meta.metaDescription = v;
        continue;
      }
      if (k === "url slug" || k === "slug" || k === "url") {
        const cleanedSlug = v
          .replace(/^https?:\/\/[^/]+/i, "")
          .replace(/^\/?blog\//i, "")
          .replace(/^\/+/, "");
        meta.slug = slugifyBlog(cleanedSlug);
        continue;
      }
      if (k === "focus keyword" || k === "primary keyword") {
        meta.focusKeyword = v;
        continue;
      }
      if (k === "secondary keywords") {
        meta.secondaryKeywords = v;
        continue;
      }
      if (k === "keywords" || k === "meta keywords") {
        meta.keywords = v;
        continue;
      }
      if (k === "title" || k === "h1" || k === "h1 title" || k === "main heading") {
        meta.title = v;
        continue;
      }
      if (k === "subtitle" || k === "hero subtitle") {
        meta.subtitle = v;
        continue;
      }
      if (k === "category") {
        meta.category = v;
        continue;
      }
      if (k === "badge" || k === "hero badge") {
        meta.heroBadge = v;
        continue;
      }
      if (k === "author") {
        meta.author = v;
        continue;
      }
      if (k === "date") {
        meta.date = v;
        continue;
      }
      if (k === "read time" || k === "readtime") {
        meta.readTime = v;
        continue;
      }
      if (k === "image" || k === "featured image") {
        meta.image = v;
        continue;
      }
      if (k === "tags") {
        meta.tags = v.split(/[,;]/).map((t) => t.trim()).filter(Boolean);
        continue;
      }
      if (k === "excerpt" || k === "summary" || k === "content") {
        meta.content = v;
        continue;
      }
      if (k === "canonical" || k === "canonical url") {
        meta.canonical = v;
        continue;
      }
      if (k === "introduction" || k === "intro") {
        meta.introduction = meta.introduction ? `${meta.introduction}\n${v}` : v;
        continue;
      }
      if (k === "department") {
        meta.reviewedBy.department = v;
        continue;
      }
      if (k === "hospital") {
        meta.reviewedBy.hospital = v;
        continue;
      }
      if (k === "address") {
        meta.reviewedBy.address = v;
        continue;
      }
      if (k === "phone") {
        meta.reviewedBy.phone = v;
        continue;
      }
      if (k === "website") {
        meta.reviewedBy.website = v;
        continue;
      }
    }

    if (mode === "faq") {
      const qMatch = plainLine.match(/^(?:Q\d*|Question\s*\d*)\s*[:.-]\s*(.+)$/i);
      if (qMatch || plainLine.endsWith("?")) {
        flushFaq();
        currentFaq = { question: qMatch ? qMatch[1].trim() : plainLine, answer: "" };
        continue;
      }
      const aMatch = plainLine.match(/^(?:A\d*|Answer\s*\d*)\s*[:.-]\s*(.+)$/i);
      if (currentFaq) {
        const ans = aMatch ? aMatch[1].trim() : line;
        currentFaq.answer = currentFaq.answer ? `${currentFaq.answer} ${ans}` : ans;
      }
      continue;
    }

    if (mode === "header") {
      // Only treat a plain line as title if it's short and doesn't look like an unparsed paragraph
      if (!meta.title && plainLine.length < 130 && !/[.!?]$/.test(plainLine)) {
        meta.title = plainLine;
        continue;
      }
      mode = "intro";
    }

    if (mode === "intro") {
      meta.introduction = meta.introduction ? `${meta.introduction}\n${line}` : line;
      continue;
    }

    if (mode === "section" && currentSection) {
      const bulletMatch = line.match(/^(?:[•\u2022]|[-*]\s+)\s*(.+)$/);
      if (bulletMatch) {
        if (!currentBullets) currentBullets = [];
        currentBullets.push(bulletMatch[1].trim());
        continue;
      }
      flushBullets();
      currentSection.content.push({ type: "paragraph", text: line });
    }
  }

  flushSection();
  flushFaq();

  // Combine keywords & derive missing title/tags/excerpt cleanly
  const combinedKeywords =
    meta.keywords ||
    [meta.focusKeyword, meta.secondaryKeywords].filter(Boolean).join(", ");

  if (!meta.title && meta.metaTitle) {
    meta.title = meta.metaTitle.split("|")[0].trim();
  }

  if (meta.tags.length === 0 && (meta.focusKeyword || meta.secondaryKeywords)) {
    meta.tags = [meta.focusKeyword, ...meta.secondaryKeywords.split(/[,;]/)]
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);
  }

  if (!meta.title && sections.length === 0 && !meta.introduction && !meta.metaTitle) {
    return null;
  }

  const finalSlug = meta.slug || slugifyBlog(meta.title || meta.metaTitle);
  const introPlain = stripPlainTags(meta.introduction);
  const resolvedExcerpt =
    meta.content || meta.metaDescription || meta.subtitle || introPlain.slice(0, 220);

  const built = buildDefaultBlogContent({
    slug: finalSlug,
    title: meta.title,
    subtitle: meta.subtitle,
    category: meta.category || DEFAULT_BLOG_CATEGORY,
    author: meta.author || DEFAULT_BLOG_AUTHOR,
    date: meta.date,
    readTime: meta.readTime || estimateReadTime({ introduction: meta.introduction, sections }),
    image: meta.image,
    content: resolvedExcerpt,
    tags: meta.tags.length > 0 ? meta.tags : undefined,
    fullContent: {
      introduction: meta.introduction,
      reviewedBy: meta.reviewedBy,
      sections:
        sections.length > 0
          ? sections
          : [createEmptySection("", false), createKeyTakeawaysSection([""])],
    },
    faqs: faqs.length > 0 ? faqs : undefined,
    metaTags: {
      title: meta.metaTitle || formatDefaultMetaTitle(meta.title),
      description: meta.metaDescription || resolvedExcerpt,
      keywords: combinedKeywords,
      alternates: {
        canonical: getBlogCanonicalUrl(finalSlug, meta.canonical),
      },
    },
  });

  if (meta.heroBadge) built.heroBadge = meta.heroBadge;
  return built;
}
