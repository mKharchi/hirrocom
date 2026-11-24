import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireProductManager } from "@/lib/auth/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

export async function POST(request: Request) {
  try {
    await requireProductManager();

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return apiError(422, "Aucun fichier d'image fourni.");
    }

    if (file.size > MAX_FILE_SIZE) {
      return apiError(422, "La taille du fichier ne doit pas dépasser 5 Mo.");
    }

    const ext = ALLOWED_MIME_TYPES[file.type];
    if (!ext) {
      return apiError(
        422,
        "Format de fichier non supporté. Formats acceptés : JPEG, PNG, WebP."
      );
    }

    const filename = `prod_${Date.now()}_${randomBytes(6).toString("hex")}${ext}`;
    const uploadDir = path.join(process.cwd(), "public", "uploads", "products");
    await mkdir(uploadDir, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(uploadDir, filename), buffer);

    const url = `/uploads/products/${filename}`;
    return NextResponse.json({ data: { url } }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
