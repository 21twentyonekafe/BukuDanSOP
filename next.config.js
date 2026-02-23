// next.config.js
// PWA dihandle manual via /public/sw.js + layout.tsx
// 100% Turbopack compatible — tidak perlu library tambahan

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
  },
};

module.exports = nextConfig;