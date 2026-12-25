import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/siteUrl";
import { canonicalTarget } from "@/lib/internalLinkingCore.mjs";

export default async function RelatedSeoLinks({ pageId, excludeIds = [] }) {
  if (!pageId) return null;
  const excluded = new Set([pageId, ...excludeIds].map(Number));
  const rules = await prisma.internalLinkRule.findMany({
    where: {
      active: true,
      category: { in: ["service", "location"] },
      targetPage: {
        status: "published",
        noindex: false,
        id: { not: pageId },
      },
    },
    select: {
      category: true,
      targetPage: {
        select: {
          id: true,
          slug: true,
          status: true,
          noindex: true,
          canonicalUrl: true,
          h1Title: true,
        },
      },
    },
    orderBy: { targetPage: { h1Title: "asc" } },
    take: 40,
  });

  const groups = { service: [], location: [] };
  for (const rule of rules) {
    const target = rule.targetPage;
    if (excluded.has(target.id) || groups[rule.category].some((item) => item.id === target.id)) continue;
    const canonical = canonicalTarget(target, SITE_URL);
    if (!canonical) continue;
    if (groups[rule.category].length < 6) {
      groups[rule.category].push({ ...target, href: canonical.path });
    }
  }
  const visibleGroups = Object.entries(groups).filter(([, items]) => items.length);
  if (!visibleGroups.length) return null;

  return (
    <section className="seo-section" aria-label="Related eye care pages">
      <div className="container">
        <div className="seo-section-title-wrap text-center">
          <span className="seo-badge-pill">Explore More</span>
          <h2 className="seo-section-h2">Related Eye Care Services and Locations</h2>
          <p className="seo-section-desc">
            Explore more specialist care and location information from Oracle Eye Hospital.
          </p>
        </div>
        <div className="row g-4">
          {visibleGroups.map(([category, items]) => (
            <div className="col-md-6" key={category}>
              <div
                style={{
                  height: "100%",
                  padding: 22,
                  border: "1px solid #e2e8f0",
                  borderRadius: 14,
                  background: "#fff",
                  boxShadow: "0 10px 30px rgba(15, 23, 42, 0.05)",
                }}
              >
                <h3 style={{ margin: "0 0 14px", color: "#0f766e", fontSize: 18, fontWeight: 700 }}>
                  {category === "service" ? "Related Services" : "Related Locations"}
                </h3>
                <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 9 }}>
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        style={{ color: "#334155", fontWeight: 600, textDecoration: "none" }}
                      >
                        {item.h1Title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
