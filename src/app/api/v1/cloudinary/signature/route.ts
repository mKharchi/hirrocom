import { v2 as cloudinary } from "cloudinary";
import { NextResponse } from "next/server";
import { requireProductManager } from "@/lib/auth/service";
import { apiError, handleApiError } from "@/lib/http";

export const runtime = "nodejs";

const PRODUCT_FOLDER = "hirrocom/products";

export async function POST(request: Request) {
    try {
        await requireProductManager();

        const body = await request.json();
        const paramsToSign = body?.paramsToSign;

        if (!paramsToSign || typeof paramsToSign !== "object") {
            return apiError(422, "Paramètres de signature invalides.");
        }

        if (paramsToSign.folder !== PRODUCT_FOLDER) {
            return apiError(422, "Dossier Cloudinary non autorisé.");
        }

        // The Cloudinary SDK parses the private CLOUDINARY_URL server-side.
        // Do not expose the API secret through NEXT_PUBLIC_* variables.
        const { api_key: apiKey, api_secret: apiSecret, cloud_name: cloudName } =
            cloudinary.config();

        if (!apiKey || !apiSecret || !cloudName) {
            throw new Error(
                "Cloudinary is not configured. Set CLOUDINARY_URL to cloudinary://API_KEY:API_SECRET@CLOUD_NAME."
            );
        }

        const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

        return NextResponse.json({
            signature,
            timestamp: paramsToSign.timestamp,
        });
    } catch (error) {
        return handleApiError(error);
    }
}