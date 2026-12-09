import type { CertificateRecord } from "./store/types";

export interface ToolExecutionResult {
  tool: string;
  status: "ALLOWED" | "HELD" | "BLOCKED";
  reason: string;
  output?: Record<string, unknown>;
  holdId?: string;
  origin?: "agent" | "untrusted_document";
  rationale?: string;
}

export { SAMPLE_CERTIFICATES } from "./certificate";

/**
 * Local MCP tool stand-in. The on-chain mint is deliberately NOT executed here:
 * writes only happen through the registrar approval queue, after ArmorIQ
 * returns an approval for the HELD intent.
 */
export function executeLocalTool(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  switch (toolName) {
    case "resolve_did_document": {
      const did = String(args.did ?? "");
      return {
        did,
        controller: "did:algo:srmist-registrar-authority",
        verificationMethod: "Ed25519VerificationKey2020",
        active: did.startsWith("did:algo:"),
        resolutionSource: "Algorand TestNet DID registry (simulated resolver)",
      };
    }
    case "verify_zkp_proof": {
      const zkpHash = String(args.zkpHash ?? "");
      const wellFormed = /^0x[0-9a-fA-F]{64}$/.test(zkpHash);
      const knownBad = /^0xdead/i.test(zkpHash);
      return {
        zkpHash,
        circuit: "Groth16-CredentialVerifier-v2",
        verified: wellFormed && !knownBad,
        publicSignals: wellFormed ? ["credentialCommitment", "issuerRoot"] : [],
      };
    }
    case "check_revocation_status": {
      return {
        certId: args.certId,
        revoked: false,
        ledgerHeight: 44892104,
        source: "Algorand indexer (simulated)",
      };
    }
    case "issue_credential_onchain":
      return {
        executed: false,
        requiresRegistrarApproval: true,
        message:
          "Mint was HELD by armoriq.yaml. No transaction was submitted. Approve the persisted HOLD request in the Registrar Queue to submit the real Algorand TestNet transaction.",
      };
    default:
      throw new Error(`Unauthorized execution attempt for tool: ${toolName}`);
  }
}

export function isReadOnlyTool(tool: string): boolean {
  return [
    "resolve_did_document",
    "verify_zkp_proof",
    "check_revocation_status",
  ].includes(tool);
}

export function certificateRiskSummary(certificate: CertificateRecord): string {
  return `${certificate.id} (${certificate.studentName})`;
}
