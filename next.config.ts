import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Cloud/agent previews often open the app on 127.0.0.1 while Next binds to localhost.
  allowedDevOrigins: ["127.0.0.1"]
};

export default nextConfig;
