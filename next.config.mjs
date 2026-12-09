/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Ensure runtime config/policy files are bundled into Vercel functions.
    outputFileTracingIncludes: {
      "/api/agent": [
        "./armoriq.yaml",
        "./contracts/artifacts/CredentialRegistry.arc4.json",
      ],
      "/api/agent/stream": [
        "./armoriq.yaml",
        "./contracts/artifacts/CredentialRegistry.arc4.json",
      ],
      "/api/health": ["./contracts/artifacts/CredentialRegistry.arc4.json"],
      "/api/extract": ["./contracts/artifacts/CredentialRegistry.arc4.json"],
    },
  },
};
export default nextConfig;
