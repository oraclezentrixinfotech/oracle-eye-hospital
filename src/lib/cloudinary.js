import fs from "fs";
import path from "path";
import { v2 as cloudinary } from "cloudinary";

function readEnvValue(key) {
  if (process.env[key]) {
    return String(process.env[key]).trim().replace(/^["']|["']$/g, "");
  }
  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const k = trimmed.slice(0, eqIdx).trim();
        if (k !== key) continue;
        let val = trimmed.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        process.env[key] = val;
        return val;
      }
    }
  } catch {
    // ignore
  }
  return "";
}

export function getConfiguredCloudinary() {
  const cloudName = readEnvValue("CLOUDINARY_CLOUD_NAME");
  const apiKey = readEnvValue("CLOUDINARY_API_KEY");
  const apiSecret = readEnvValue("CLOUDINARY_API_SECRET");

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return {
    cloudinary,
    configured: Boolean(cloudName && apiKey && apiSecret),
  };
}

getConfiguredCloudinary();

export default cloudinary;
