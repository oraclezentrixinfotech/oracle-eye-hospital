import { NextResponse } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getConfiguredCloudinary } from "@/lib/cloudinary";

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov)$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function uploadToCloudinary(cloudinaryClient, buffer, options) {
  return new Promise((resolve, reject) => {
    cloudinaryClient.uploader
      .upload_stream(options, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      })
      .end(buffer);
  });
}

export async function POST(req) {
  if (!isAdmin()) return unauthorized();

  const { cloudinary, configured } = getConfiguredCloudinary();
  if (!configured) {
    return NextResponse.json(
      { error: "Image upload is not configured. Missing Cloudinary credentials." },
      { status: 500 }
    );
  }

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Invalid form data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!file || typeof file === "string") {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }

  const fileType = String(file.type || "").toLowerCase();
  const fileName = String(file.name || "");
  const isImage = IMAGE_TYPES.has(fileType) || (!fileType && IMAGE_EXT_RE.test(fileName));
  const isVideo = VIDEO_TYPES.has(fileType) || (!fileType && VIDEO_EXT_RE.test(fileName));

  if (!isImage && !isVideo) {
    return NextResponse.json(
      { error: "Only JPG, PNG, WebP, GIF, AVIF, MP4, WebM, and MOV files are allowed." },
      { status: 400 }
    );
  }

  const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxBytes) {
    return NextResponse.json(
      { error: `File must be under ${isVideo ? "100 MB" : "5 MB"}.` },
      { status: 400 }
    );
  }

  try {
    const result = await uploadToCloudinary(cloudinary, Buffer.from(await file.arrayBuffer()), {
      folder: "oracle-eye-hospital",
      resource_type: isVideo ? "video" : "image",
    });
    return NextResponse.json({ url: result.secure_url });
  } catch (err) {
    console.error("Cloudinary upload error:", err?.message || err);
    return NextResponse.json(
      { error: err?.message ? `Upload failed: ${err.message}` : "Upload failed. Check Cloudinary credentials." },
      { status: 500 }
    );
  }
}
