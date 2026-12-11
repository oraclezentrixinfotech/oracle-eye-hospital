import { sanitizeHtml } from "@/lib/sanitizeHtml";

function slugifyHeading(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function stripInlineHtml(text) {
  return String(text || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "")
    .replace(/<\/li>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikePlainHeading(line) {
  const text = String(line || "").trim();
  if (!text || text.length > 120) return false;
  if (/^[#*-]/.test(text)) return false;
  if (/[.!?]$/.test(text)) return false;

  const words = text
    .replace(/[,:;]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < 2 || words.length > 16) return false;

  const titleWords = words.filter((word) => /^[A-Z][A-Za-z0-9&/'-]*$/.test(word)).length;
  const titleCaseRatio = titleWords / words.length;

  return (
    /:$/.test(text) ||
    /^[A-Z][A-Z0-9\s&/-]{3,}$/.test(text) ||
    titleCaseRatio >= 0.7
  );
}

function isRichHtmlBody(text) {
  return /<\/?(?:p|h[1-6]|ul|ol|li|strong|em|b|i|u|s|a|blockquote|pre|code|table|thead|tbody|tr|th|td|img|br|div|span)\b[^>]*>/i.test(
    text
  );
}

function parseRichHtmlBody(rawBody, uniqueId) {
  const cleanHtml = sanitizeHtml(rawBody);
  if (!cleanHtml) return [];

  const blocks = [];
  const headingRegex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let lastIndex = 0;
  let match;

  while ((match = headingRegex.exec(cleanHtml)) !== null) {
    const before = cleanHtml.slice(lastIndex, match.index).trim();
    if (before) {
      blocks.push({ type: "html", html: before });
    }

    const level = Number(match[1]);
    const text = stripInlineHtml(match[2]);
    if (text) {
      blocks.push({ type: `h${level}`, id: uniqueId(text), text });
    }
    lastIndex = headingRegex.lastIndex;
  }

  const tail = cleanHtml.slice(lastIndex).trim();
  if (tail) {
    blocks.push({ type: "html", html: tail });
  }

  return blocks;
}

export function parseBlogBody(rawBody) {
  const normalized = String(rawBody || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  if (!normalized) return [];

  const usedIds = new Set();
  const uniqueId = (text) => {
    const base = slugifyHeading(text) || "section";
    let id = base;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${base}-${n++}`;
    }
    usedIds.add(id);
    return id;
  };

  if (isRichHtmlBody(normalized)) {
    return parseRichHtmlBody(normalized, uniqueId);
  }

  const blocks = [];
  let list = null;

  const flushList = () => {
    if (list && list.items.length > 0) blocks.push(list);
    list = null;
  };

  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    const htmlH = line.match(/^<h([1-6])[^>]*>([\s\S]*?)<\/h\1>\s*$/i);
    if (htmlH) {
      flushList();
      const level = Number(htmlH[1]);
      const text = stripInlineHtml(htmlH[2]);
      if (text) blocks.push({ type: `h${level}`, id: uniqueId(text), text });
      continue;
    }

    const mdHeading = line.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeading) {
      flushList();
      const level = mdHeading[1].length;
      const text = mdHeading[2].trim();
      blocks.push({ type: `h${level}`, id: uniqueId(text), text });
      continue;
    }

    const boldHeading = line.match(/^(?:\*\*|__)(.+?)(?:\*\*|__)$/);
    if (boldHeading) {
      flushList();
      const text = boldHeading[1].trim();
      blocks.push({ type: "h2", id: uniqueId(text), text });
      continue;
    }

    const bullet = line.match(/^(?:[•\u2022]|[-*]\s+)\s*(.+)$/);
    if (bullet) {
      if (!list || list.type !== "ul") {
        flushList();
        list = { type: "ul", items: [] };
      }
      list.items.push(stripInlineHtml(bullet[1]));
      continue;
    }

    const num = line.match(/^\d+\.\s+(.+)$/);
    if (num) {
      if (!list || list.type !== "ol") {
        flushList();
        list = { type: "ol", items: [] };
      }
      list.items.push(stripInlineHtml(num[1]));
      continue;
    }

    if (looksLikePlainHeading(line)) {
      flushList();
      blocks.push({ type: "h2", id: uniqueId(line), text: line });
      continue;
    }

    flushList();
    blocks.push({ type: "p", text: stripInlineHtml(line) });
  }

  flushList();
  return blocks;
}
