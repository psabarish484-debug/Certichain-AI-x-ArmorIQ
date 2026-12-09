import { NextResponse } from "next/server";
import { extractDocument } from "@/lib/extraction";
import { scanForInjection } from "@/lib/injection";
import {
  certificateCredentialHash,
  normalizeUploadedCertificate,
} from "@/lib/certificate";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const fileValue = form.get("file");
    const pastedText =
      typeof form.get("pastedText") === "string"
        ? String(form.get("pastedText"))
        : null;

    let buffer: Buffer | undefined;
    let filename: string | null = null;
    let mime: string | null = null;

    if (fileValue && fileValue instanceof File && fileValue.size > 0) {
      if (fileValue.size > 4 * 1024 * 1024) {
        return NextResponse.json(
          { error: "File exceeds the 4 MB limit (Vercel request limit)." },
          { status: 413 }
        );
      }
      buffer = Buffer.from(await fileValue.arrayBuffer());
      filename = fileValue.name;
      mime = fileValue.type || null;
    }

    if (!buffer && !pastedText?.trim()) {
      return NextResponse.json(
        { error: "Provide a PDF/JSON/TXT file or paste certificate text." },
        { status: 400 }
      );
    }

    const extraction = extractDocument({
      buffer,
      filename,
      mime,
      pastedText,
    });

    const scanText = `${extraction.text}\n${
      extraction.certificateHints.embeddedMetadata ?? ""
    }`;
    const injection = scanForInjection(scanText);

    const certificate = normalizeUploadedCertificate({
      hints: extraction.certificateHints,
      extractedText: extraction.text,
      documentHash: extraction.sha256,
    });

    const credentialHash = certificateCredentialHash(
      certificate,
      extraction.sha256
    );

    return NextResponse.json({
      extraction: {
        kind: extraction.kind,
        filename: extraction.filename,
        mime: extraction.mime,
        charCount: extraction.charCount,
        truncated: extraction.truncated,
        sha256: extraction.sha256,
        warnings: extraction.warnings,
        metadata: extraction.metadata,
        text: extraction.text,
      },
      certificate,
      injection,
      credentialHash,
      sampleCertificate: extraction.certificateHints,
    });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
