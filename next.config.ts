import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { getSecurityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: getSecurityHeaders() }];
  },
};

export default withWorkflow(nextConfig);
