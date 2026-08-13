import type { MetadataRoute } from "next";

/** El panel y las APIs nunca deben indexarse. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", disallow: ["/admin", "/api"] }],
  };
}
