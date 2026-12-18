import { NextResponse } from "next/server";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { DEFAULT_REVIEWED_BY } from "@/lib/blogContent";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const doc = new Document({
      title: "Oracle Eye Hospital - Blog Article Template",
      description: "Structured blog template matching Oracle Eye Hospital SEO blog format",
      sections: [
        {
          properties: {},
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: "TITLE: ", bold: true }),
                new TextRun("Laser vs Traditional Cataract Surgery: Which Option Is Right for You?"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "SUBTITLE: ", bold: true }),
                new TextRun(
                  "Compare bladeless laser-assisted cataract surgery and modern micro-incision phacoemulsification with Oracle Eye Hospital specialists."
                ),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "SLUG: ", bold: true }),
                new TextRun("laser-vs-traditional-cataract-surgery-moradabad"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "CATEGORY: ", bold: true }),
                new TextRun("Cataract Care"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "BADGE: ", bold: true }),
                new TextRun("Eye Care Guide"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "AUTHOR: ", bold: true }),
                new TextRun("Dr. Girjesh Kain"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "READ TIME: ", bold: true }),
                new TextRun("5 min read"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "TAGS: ", bold: true }),
                new TextRun("Cataract Surgery, Phaco Surgery, Eye Care Moradabad"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "EXCERPT: ", bold: true }),
                new TextRun(
                  "Understand the key differences between laser-assisted and traditional phaco cataract surgery, recovery times, and lens options."
                ),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "META TITLE: ", bold: true }),
                new TextRun("Laser vs Traditional Cataract Surgery | Oracle Eye Hospital"),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "META DESCRIPTION: ", bold: true }),
                new TextRun(
                  "Compare laser-assisted and traditional phaco cataract surgery at Oracle Eye Hospital, Moradabad. Safe, stitchless vision recovery."
                ),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "KEYWORDS: ", bold: true }),
                new TextRun("cataract surgery moradabad, laser cataract surgery, phaco surgery oracle eye hospital"),
              ],
              spacing: { after: 200 },
            }),

            new Paragraph({
              children: [new TextRun({ text: "Introduction", bold: true })],
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 150, after: 80 },
            }),
            new Paragraph({
              children: [
                new TextRun(
                  "Cataract is one of the most common causes of cloudy or blurred vision, especially after age 50. Fortunately, modern ophthalmology offers safe, painless, stitchless cataract removal with fast visual recovery."
                ),
              ],
              spacing: { after: 180 },
            }),

            new Paragraph({
              children: [new TextRun({ text: "Key Differences Between Laser & Traditional Phaco Surgery", bold: true })],
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 180, after: 80 },
            }),
            new Paragraph({
              children: [
                new TextRun(
                  "Both procedures replace the cloudy natural lens with a clear intraocular lens (IOL). The main difference lies in how the initial corneal incision and lens opening are created."
                ),
              ],
              spacing: { after: 80 },
            }),
            new Paragraph({
              children: [new TextRun("- Micro-incision stitchless approach with minimal recovery downtime")],
            }),
            new Paragraph({
              children: [new TextRun("- Topical numbing drops with no painful injections")],
            }),
            new Paragraph({
              children: [new TextRun("- Wide choice of Monofocal, EDOF, Toric, and Multifocal IOLs")],
              spacing: { after: 120 },
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "Book an Appointment: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.phone),
              ],
              spacing: { after: 180 },
            }),

            new Paragraph({
              children: [new TextRun({ text: "Key Takeaways", bold: true })],
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 180, after: 80 },
            }),
            new Paragraph({
              children: [new TextRun("- Both laser and phaco cataract surgery offer high safety and quick vision recovery.")],
            }),
            new Paragraph({
              children: [new TextRun("- A dilated eye and biometry evaluation helps choose the right IOL for your lifestyle.")],
              spacing: { after: 180 },
            }),

            new Paragraph({
              children: [new TextRun({ text: "Frequently Asked Questions", bold: true })],
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 180, after: 80 },
            }),
            new Paragraph({
              children: [new TextRun({ text: "Q: Is cataract surgery painful?", bold: true })],
            }),
            new Paragraph({
              children: [
                new TextRun(
                  "A: No. Numbing eye drops keep you comfortable throughout the 10–15 minute procedure."
                ),
              ],
              spacing: { after: 100 },
            }),
            new Paragraph({
              children: [new TextRun({ text: "Q: How soon can I return to routine work?", bold: true })],
            }),
            new Paragraph({
              children: [
                new TextRun(
                  "A: Most patients resume light daily activities within 24 to 48 hours as advised by the surgeon."
                ),
              ],
              spacing: { after: 180 },
            }),

            new Paragraph({
              children: [new TextRun({ text: "Reviewed By", bold: true })],
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 180, after: 80 },
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "DEPARTMENT: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.department),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "HOSPITAL: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.hospital),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "ADDRESS: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.address),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "PHONE: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.phone),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun({ text: "WEBSITE: ", bold: true }),
                new TextRun(DEFAULT_REVIEWED_BY.website),
              ],
            }),
          ],
        },
      ],
    });

    const docxBuffer = await Packer.toBuffer(doc);

    return new NextResponse(docxBuffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": 'attachment; filename="blog-template.docx"',
        "Content-Length": docxBuffer.length.toString(),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[Blog Download Template Error]:", err);
    return NextResponse.json(
      { error: "Failed to generate blog-template.docx." },
      { status: 500 }
    );
  }
}
