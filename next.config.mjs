/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // exceljs and pdf-lib are used only on the server (route handlers / server actions).
  serverExternalPackages: ["exceljs"],
  experimental: {
    // Request sheets come in as Excel files through server actions.
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
