import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseBlogDocumentText } from "@/lib/blogContent";
import mammoth from "mammoth";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req) {
  if (!isAdmin()) return unauthorized();

  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json(
        { error: "No file provided. Please choose a .docx, .txt, .json, or .jsx file." },
        { status: 400 }
      );
    }

    const fileName = file.name || "blog.txt";
    const fileSizeBytes = file.size || 0;

    if (fileSizeBytes > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "File size exceeds the maximum allowed limit of 10 MB." },
        { status: 400 }
      );
    }

    if (fileSizeBytes === 0) {
      return NextResponse.json(
        { error: "The uploaded file is empty." },
        { status: 400 }
      );
    }

    const ext = fileName.toLowerCase().split(".").pop();
    const buffer = Buffer.from(await file.arrayBuffer());
    let extractedText = "";

    if (ext === "docx") {
      const htmlResult = await mammoth.convertToHtml({ buffer }).catch(() => ({ value: "" }));
      extractedText = htmlResult.value || "";
      if (!extractedText.trim()) {
        const rawResult = await mammoth.extractRawText({ buffer });
        extractedText = rawResult.value || "";
      }
    } else if (["txt", "md", "json", "jsx", "js"].includes(ext)) {
      extractedText = buffer.toString("utf-8");
    } else {
      return NextResponse.json(
        { error: `Unsupported file extension '.${ext}'. Supported formats: .docx, .txt, .json, .jsx, .js.` },
        { status: 400 }
      );
    }

    if (!extractedText.trim()) {
      return NextResponse.json(
        { error: "The uploaded file contains no readable content." },
        { status: 422 }
      );
    }

    const parsedData = parseBlogDocumentText(extractedText);
    if (!parsedData) {
      return NextResponse.json(
        { error: "Could not parse blog structure from document. Please use the blog template format or content.jsx structure." },
        { status: 422 }
      );
    }

    let slugConflict = null;
    if (parsedData.slug) {
      const conflict = await prisma.post.findUnique({
        where: { slug: parsedData.slug },
        select: { id: true, title: true, slug: true, published: true },
      });
      if (conflict) {
        slugConflict = {
          exists: true,
          existingId: conflict.id,
          existingTitle: conflict.title,
          existingSlug: conflict.slug,
          existingPublished: conflict.published,
        };
      }
    }

    return NextResponse.json({
      success: true,
      fileName,
      fileType: ext.toUpperCase(),
      fileSizeBytes,
      parsedData,
      slugConflict,
    });
  } catch (err) {
    console.error("POST /api/admin/posts/import-document error:", err?.message || err);
    return NextResponse.json(
      { error: "Failed to process blog document: " + (err?.message || "Internal server error") },
      { status: 500 }
    );
  }
}
