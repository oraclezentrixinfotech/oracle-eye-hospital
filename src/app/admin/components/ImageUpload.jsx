"use client";
import { useState, useRef, useEffect } from "react";
import { Upload, X, CheckCircle, Loader2 } from "lucide-react";
import { compressImageToMaxLimit } from "@/lib/imageCompressor";
import "./datatable.css";

// onUpload(url) called after successful Cloudinary upload
export default function ImageUpload({
  currentUrl,
  value,
  onUpload,
  onChange,
  label = "Image",
  mediaType = "image",
}) {
  const resolvedUrl = currentUrl !== undefined ? currentUrl : value || "";
  const emitUpload = onUpload || onChange;

  const [preview, setPreview] = useState(resolvedUrl || "");
  const [progress, setProgress] = useState(0); // 0-100
  const [uploading, setUploading] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const isVideo = mediaType === "video";

  useEffect(() => {
    setPreview(resolvedUrl || "");
  }, [resolvedUrl]);

  async function handleFile(e) {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    setError("");
    setProgress(0);
    setUploading(true);
    const localBlobUrl = URL.createObjectURL(rawFile);

    try {
      let fileToUpload = rawFile;

      // Instant local preview
      setPreview(localBlobUrl);

      // Client-side compress images to under 1 MB
      const isImageFile =
        !isVideo &&
        (rawFile.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(rawFile.name || ""));
      if (isImageFile) {
        setStatusText("Optimizing image under 1 MB...");
        try {
          fileToUpload = await compressImageToMaxLimit(rawFile, 1024 * 1024);
        } catch {
          // If browser canvas compression fails for an exotic image, fall back to rawFile
          fileToUpload = rawFile;
        }
      }

      setStatusText("Uploading image...");
      const fd = new FormData();
      fd.append("file", fileToUpload);

      // Use XMLHttpRequest so we can track upload progress
      const url = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/admin/upload");

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            setProgress(Math.round((ev.loaded / ev.total) * 100));
          }
        };

        xhr.onload = () => {
          let data = {};
          try {
            data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
          } catch {
            reject(new Error(`Upload failed (server returned status ${xhr.status}).`));
            return;
          }

          if (xhr.status >= 200 && xhr.status < 300) {
            if (data.url) resolve(data.url);
            else reject(new Error(data.error || "Upload failed."));
          } else {
            reject(new Error(data.error || `Server error ${xhr.status}`));
          }
        };

        xhr.onerror = () => reject(new Error("Network error during upload."));
        xhr.onabort = () => reject(new Error("Upload was cancelled."));
        xhr.send(fd);
      });

      setProgress(100);
      setStatusText("");
      setPreview(url);
      emitUpload?.(url);
    } catch (err) {
      setError(err.message || "Failed to process and upload image.");
      setPreview(resolvedUrl || "");
      setStatusText("");
    } finally {
      URL.revokeObjectURL(localBlobUrl);
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function clearImage() {
    setPreview("");
    setProgress(0);
    setError("");
    emitUpload?.("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function openPicker() {
    if (!uploading) {
      inputRef.current?.click();
    }
  }

  return (
    <div className="iup-root">
      <label className="iup-label">{label}</label>

      {/* Preview */}
      {preview ? (
        <div className="iup-preview-wrap">
          {isVideo ? (
            <video src={preview} className="iup-preview-img" controls />
          ) : (
            <img src={preview} alt="Preview" className="iup-preview-img" />
          )}
          {progress === 100 && !uploading && (
            <span className="iup-done">
              <CheckCircle size={14} /> Uploaded
            </span>
          )}
          {!uploading && (
            <button type="button" className="iup-clear" onClick={clearImage} title="Remove">
              <X size={14} />
            </button>
          )}
        </div>
      ) : (
        <div
          className="iup-dropzone"
          role="button"
          tabIndex={0}
          onClick={openPicker}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openPicker();
            }
          }}
        >
          <Upload size={22} color="#64748b" />
          <span style={{ color: "#334155", fontWeight: 500 }}>
            Click to choose {isVideo ? "video" : "image"}
          </span>
          <span className="iup-hint">
            {isVideo ? "MP4, WebM, MOV · max 100 MB" : "JPG, PNG, WebP · max 5 MB"}
          </span>
        </div>
      )}

      {/* Uploading Loader & Status */}
      {uploading && (
        <div style={{ marginTop: 8 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: "#0d9488",
              marginBottom: 4,
              fontWeight: 600,
            }}
          >
            <Loader2 size={14} className="adt-spin" />
            <span>{statusText || "Processing image..."}</span>
          </div>
          <div className="iup-progress-wrap">
            <div className="iup-progress-bar" style={{ width: `${progress}%` }}></div>
            <span className="iup-progress-text">{progress}%</span>
          </div>
        </div>
      )}

      {/* Error */}
      {error && <div className="iup-error">{error}</div>}

      {/* Explicit Upload / Change button */}
      {!uploading && (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button type="button" className="iup-change-btn" onClick={openPicker}>
            {preview ? `Change ${isVideo ? "video" : "image"}` : `Upload ${isVideo ? "video" : "image"}`}
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={isVideo ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp,image/gif,image/avif"}
        style={{ display: "none" }}
        onChange={handleFile}
      />
    </div>
  );
}
