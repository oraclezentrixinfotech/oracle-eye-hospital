/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  trailingSlash: false,
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [
          {
            type: "host",
            value: "oracleeyehospital.com",
          },
        ],
        destination: "https://www.oracleeyehospital.com/:path*",
        permanent: true,
      },
      {
        source: "/login",
        destination: "/admin/login",
        permanent: false,
      },
      // Permanent canonical redirects for duplicate service, doctor, and case-alias routes
      { source: "/services/cataract-service", destination: "/cataract-service", permanent: true },
      { source: "/services/cataract", destination: "/cataract-service", permanent: true },
      { source: "/services/cornea-refractive-service", destination: "/cornea-refractive-service", permanent: true },
      { source: "/services/cornea-refractive", destination: "/cornea-refractive-service", permanent: true },
      { source: "/services/computer-vision-syndrome", destination: "/computer-vision-syndrome", permanent: true },
      { source: "/services/dry-eyes-clinic", destination: "/dry-eyes-clinic", permanent: true },
      { source: "/services/dry-eyes", destination: "/dry-eyes-clinic", permanent: true },
      { source: "/services/contact-lens-service", destination: "/contact-lens-service", permanent: true },
      { source: "/services/contact-lens", destination: "/contact-lens-service", permanent: true },
      { source: "/services/myopia-clinic", destination: "/myopia-clinic", permanent: true },
      { source: "/services/myopia", destination: "/myopia-clinic", permanent: true },
      { source: "/services/pediatric-eye-service", destination: "/pediatric-eye-service", permanent: true },
      { source: "/services/pediatric-eye", destination: "/pediatric-eye-service", permanent: true },
      { source: "/services/orthoptics-service", destination: "/orthoptics-service", permanent: true },
      { source: "/services/orthoptics", destination: "/orthoptics-service", permanent: true },
      { source: "/services/vitreoretinal-service", destination: "/vitreoretinal-service", permanent: true },
      { source: "/services/vitreoretinal", destination: "/vitreoretinal-service", permanent: true },
      { source: "/services/glaucoma-service", destination: "/glaucoma-service", permanent: true },
      { source: "/services/glaucoma", destination: "/glaucoma-service", permanent: true },
      { source: "/doctors/girjesh-kain", destination: "/girjesh-kain", permanent: true },
      { source: "/doctors/rachana", destination: "/rachana", permanent: true },
      { source: "/doctors/ramesh-kumar", destination: "/ramesh-kumar", permanent: true },
      { source: "/doctors/sujata-tomar", destination: "/sujata-tomar", permanent: true },
      { source: "/CashlessFacility", destination: "/cashless-facility", permanent: true },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/sitemap.xml",
          destination: "/api/sitemap",
        },
      ],
    };
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
    ],
  },
};
export default nextConfig;
