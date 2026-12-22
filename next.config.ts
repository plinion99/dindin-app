import type { NextConfig } from "next";

// App pessoal: todos os dados são privados e sempre atuais, então
// não usamos Cache Components. Cada página é renderizada na hora.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
