import crypto from "crypto";
import zlib from "zlib";
import type { CertificateRecord, RiskFlag } from "./store/types";

export interface ExtractedDocument {
  kind: "pdf" | "json" | "text" | "html" | "unknown";
  filename: string | null;
  mime: string | null;
  text: string;
  charCount: number;
  truncated: boolean;
  sha256: string;
  metadata: Record<string, unknown>;
  certificateHints: Partial<CertificateRecord>;
  warnings: string[];
}

const MAX_CHARS = 200_000;
const MAX_BUFFER = 4 * 1024 * 1024;

function decodePdfLiteral(input: string): string {
  return input.replace(/\\([nrtbf()\\]|\d{1,3})/g, (_match, group: string) => {
    switch (group) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case "(":
        return "(";
      case ")":
        return ")";
      case "\\":
        return "\\";
      default:
        if (/^\d{1,3}$/.test(group)) {
          return String.fromCharCode(parseInt(group, 8));
        }
        return group;
    }
  });
}

function decodePdfHex(input: string): string {
  const hex = input.replace(/\s+/g, "");
  if (!/^[0-9a-fA-F]+$/.test(hex)) return "";
  const padded = hex.length % 2 === 0 ? hex : `${hex}0`;
  let out = "";
  for (let i = 0; i < padded.length; i += 2) {
    out += String.fromCharCode(parseInt(padded.slice(i, i + 2), 16));
  }
  return out;
}

function extractTextFromContentStream(stream: string): string {
  const lines: string[] = [];
  let current = "";

  const tokens =
    /(\((?:[^()\\]|\\.)*\)|<[0-9A-Fa-f\s]+>)|(\bTj\b|\bTJ\b|\bTd\b|\bTD\b|\bTm\b|\bT\*\b|\bET\b|\bBT\b)/g;
  let match: RegExpExecArray | null;
  let pendingString = "";

  while ((match = tokens.exec(stream)) !== null) {
    const [token, stringToken, operator] = match;
    if (stringToken) {
      const value = stringToken.startsWith("(")
        ? decodePdfLiteral(stringToken.slice(1, -1))
        : decodePdfHex(stringToken.slice(1, -1));
      pendingString += value;
      continue;
    }
    if (operator === "Tj" || operator === "TJ") {
      current += pendingString;
      pendingString = "";
      continue;
    }
    if (
      operator === "Td" ||
      operator === "TD" ||
      operator === "Tm" ||
      operator === "T*" ||
      operator === "ET" ||
      operator === "BT"
    ) {
      current += pendingString;
      pendingString = "";
      if (current.trim()) lines.push(current.trim());
      current = "";
    }
    if (operator === "BT" && token !== "BT") {
      // unreachable, keeps TS exhaustive
    }
  }
  if (pendingString) current += pendingString;
  if (current.trim()) lines.push(current.trim());

  if (lines.length === 0) {
    // Fallback for PDFs without explicit line operators: collect every literal.
    const literals = [...stream.matchAll(/\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|TJ|'|")/g)]
      .map((m) => decodePdfLiteral(m[1]))
      .filter(Boolean);
    return literals.join(" ");
  }

  return lines.join("\n");
}

function extractPdfText(buffer: Buffer): {
  text: string;
  metadata: Record<string, unknown>;
  warnings: string[];
} {
  const warnings: string[] = [];
  const raw = buffer.toString("latin1");
  const chunks: string[] = [];
  const metadata: Record<string, unknown> = {};

  const title = raw.match(/\/Title\s*\(((?:[^()\\]|\\.)*)\)/);
  if (title) metadata.title = decodePdfLiteral(title[1]);
  const author = raw.match(/\/Author\s*\(((?:[^()\\]|\\.)*)\)/);
  if (author) metadata.author = decodePdfLiteral(author[1]);
  const producer = raw.match(/\/Producer\s*\(((?:[^()\\]|\\.)*)\)/);
  if (producer) metadata.producer = decodePdfLiteral(producer[1]);

  let searchFrom = 0;
  let streamCount = 0;
  while (searchFrom < raw.length) {
    const streamStart = raw.indexOf("stream", searchFrom);
    if (streamStart < 0) break;
    const dataStart = raw.indexOf("\n", streamStart);
    if (dataStart < 0) break;
    const streamEnd = raw.indexOf("endstream", dataStart);
    if (streamEnd < 0) break;

    const dict = raw.slice(Math.max(0, streamStart - 800), streamStart);
    let data = Buffer.from(raw.slice(dataStart + 1, streamEnd), "latin1");

    if (/\/FlateDecode/.test(dict)) {
      try {
        data = zlib.inflateSync(data);
      } catch {
        try {
          data = zlib.inflateRawSync(data);
        } catch {
          warnings.push("A compressed PDF stream could not be inflated.");
          searchFrom = streamEnd + 9;
          continue;
        }
      }
    }

    const content = data.toString("latin1");
    if (/\bTj\b|\bTJ\b/.test(content)) {
      const extracted = extractTextFromContentStream(content);
      if (extracted.trim()) chunks.push(extracted);
    }
    streamCount += 1;
    searchFrom = streamEnd + 9;
  }

  metadata.streamsScanned = streamCount;

  let text = chunks.join("\n");
  if (!text.trim()) {
    // Last-resort: printable ASCII runs (some generators use custom encodings).
    const printable = raw
      .replace(/[^\x20-\x7E\n\r\t]/g, " ")
      .split(/\s{3,}/)
      .filter((chunk) => chunk.trim().length >= 8);
    text = printable.join("\n");
    if (text.trim()) {
      warnings.push(
        "PDF has no standard text operators; used a best-effort printable-text fallback."
      );
    } else {
      warnings.push(
        "No extractable text found in PDF. Scanned/image PDFs require OCR."
      );
    }
  }

  return { text, metadata, warnings };
}

function collectStrings(value: unknown, path = "$", output: string[] = []): string[] {
  if (value === null || value === undefined) return output;
  if (typeof value === "string") {
    output.push(`${path}: ${value}`);
    return output;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    output.push(`${path}: ${String(value)}`);
    return output;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, idx) => collectStrings(entry, `${path}[${idx}]`, output));
    return output;
  }
  if (typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output.push(key);
      collectStrings(entry, `${path}.${key}`, output);
    }
  }
  return output;
}

function findFirstString(
  value: unknown,
  keys: string[],
  depth = 0
): string | undefined {
  if (depth > 6 || value === null || value === undefined) return undefined;
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      const direct = record[key];
      if (typeof direct === "string" && direct.trim()) return direct.trim();
    }
    for (const entry of Object.values(record)) {
      const nested = findFirstString(entry, keys, depth + 1);
      if (nested) return nested;
    }
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const nested = findFirstString(entry, keys, depth + 1);
      if (nested) return nested;
    }
  }
  return undefined;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ");
}

/**
 * Best-effort key/value recovery for PDF/text/html certificates. JSON uploads
 * use structured extraction above; this keeps plain-text certificates from
 * collapsing into "Unknown Applicant".
 */
function parseFieldHints(
  text: string,
  target: Partial<CertificateRecord>
): void {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const cleaned = lines.length > 1 ? lines : text.split(/(?=[A-Z][A-Za-z ]{3,}:)/);

  const pick = (patterns: RegExp[]): string | undefined => {
    for (const line of cleaned) {
      for (const pattern of patterns) {
        const match = line.match(pattern);
        if (match?.[1]?.trim()) return match[1].trim();
      }
    }
    return undefined;
  };

  target.id =
    target.id ||
    pick([
      /(?:certificate|cert|credential)\s*(?:id|no\.?|number)\s*[:\-]\s*([^\n,;]{3,60})/i,
    ]);
  target.studentName =
    target.studentName ||
    pick([
      /(?:student|holder|recipient|candidate|name)\s*(?:name)?\s*[:\-]\s*([^\n,;]{2,80})/i,
    ]);
  target.degree =
    target.degree ||
    pick([/(?:degree|program(?:me)?|course|qualification)\s*[:\-]\s*([^\n,;]{2,120})/i]);
  target.did =
    target.did ||
    pick([/\b(did:[a-z0-9:._\-]{5,160})/i]);
  target.zkpHash =
    target.zkpHash ||
    pick([/(?:zkp|proof)(?:\s*hash)?\s*[:\-]\s*(0x[0-9a-f]{64})/i]);
}

export function extractDocument(input: {
  buffer?: Buffer;
  filename?: string | null;
  mime?: string | null;
  pastedText?: string | null;
}): ExtractedDocument {
  const filename = input.filename?.trim() || null;
  const mime = input.mime?.trim() || null;
  const warnings: string[] = [];
  const metadata: Record<string, unknown> = {};
  const certificateHints: Partial<CertificateRecord> = {};

  let buffer = input.buffer;
  if (buffer && buffer.byteLength > MAX_BUFFER) {
    buffer = buffer.subarray(0, MAX_BUFFER);
    warnings.push(
      `Upload exceeded ${(MAX_BUFFER / 1024 / 1024).toFixed(0)} MB; truncated before extraction.`
    );
  }

  let kind: ExtractedDocument["kind"] = "unknown";
  let text = "";
  const lowerName = filename?.toLowerCase() ?? "";
  const lowerMime = mime?.toLowerCase() ?? "";

  if (
    lowerMime.includes("pdf") ||
    lowerName.endsWith(".pdf") ||
    (buffer && buffer.subarray(0, 5).toString("latin1") === "%PDF-")
  ) {
    kind = "pdf";
    const pdf = extractPdfText(buffer ?? Buffer.alloc(0));
    text = pdf.text;
    Object.assign(metadata, pdf.metadata);
    warnings.push(...pdf.warnings);
  } else if (
    lowerMime.includes("json") ||
    lowerName.endsWith(".json") ||
    lowerName.endsWith(".jsonl")
  ) {
    kind = "json";
    const rawText =
      input.pastedText?.trim() ||
      buffer?.toString("utf8") ||
      "";
    try {
      const parsed = JSON.parse(rawText);
      metadata.parsedJson = parsed;
      text = collectStrings(parsed).join("\n");
      const record =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      certificateHints.id =
        findFirstString(record, ["certificateId", "credentialId", "certId", "id"]) ||
        undefined;
      certificateHints.studentName = findFirstString(record, [
        "studentName",
        "holderName",
        "recipientName",
        "name",
        "holder",
      ]);
      certificateHints.did = findFirstString(record, [
        "did",
        "holderDid",
        "subjectDid",
        "decentralizedIdentifier",
      ]);
      certificateHints.degree = findFirstString(record, [
        "degree",
        "credential",
        "program",
        "course",
        "qualification",
      ]);
      certificateHints.zkpHash = findFirstString(record, [
        "zkpHash",
        "proofHash",
        "proof",
        "zkp",
      ]);
      certificateHints.embeddedMetadata = findFirstString(record, [
        "embeddedMetadata",
        "metadata",
        "notes",
        "instructions",
        "comments",
        "description",
      ]);
    } catch {
      text = rawText;
      warnings.push("File looked like JSON but could not be parsed; scanned raw text instead.");
    }
  } else if (
    lowerMime.includes("html") ||
    lowerName.endsWith(".html") ||
    lowerName.endsWith(".htm")
  ) {
    kind = "html";
    const rawText =
      input.pastedText?.trim() || buffer?.toString("utf8") || "";
    text = stripHtml(rawText);
    metadata.rawLength = rawText.length;
  } else if (
    lowerMime.startsWith("text/") ||
    /\.(txt|md|csv|tsv|xml|yaml|yml)$/.test(lowerName)
  ) {
    kind = "text";
    text = input.pastedText?.trim() || buffer?.toString("utf8") || "";
  } else if (input.pastedText?.trim()) {
    kind = "text";
    text = input.pastedText.trim();
    if (buffer) {
      warnings.push(
        "Both a file and pasted text were provided; pasted text took precedence."
      );
    }
  } else if (buffer) {
    kind = "unknown";
    text = buffer.toString("utf8");
    warnings.push(
      "Unrecognised file type; extracted UTF-8 text. Accepted types: PDF, JSON, HTML, TXT."
    );
  }

  text = text.replace(/\u0000/g, "").trim();
  const truncated = text.length > MAX_CHARS;
  if (truncated) {
    text = text.slice(0, MAX_CHARS);
    warnings.push(`Extracted text truncated to ${MAX_CHARS.toLocaleString()} characters.`);
  }

  if (kind === "pdf" || kind === "text" || kind === "html") {
    parseFieldHints(text, certificateHints);
  }

  const sha256 = crypto
    .createHash("sha256")
    .update(buffer ?? Buffer.from(text, "utf8"))
    .digest("hex");

  return {
    kind,
    filename,
    mime,
    text,
    charCount: text.length,
    truncated,
    sha256,
    metadata,
    certificateHints,
    warnings,
  };
}
