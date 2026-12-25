import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@libsql/client", "libsql"],
  devIndicators: false,
  // Review links are opened from other machines on the local network.
  allowedDevOrigins: ["*.local", "192.168.*.*", "10.*.*.*"],
};

export default config;
