import { defineConfig, loadEnv } from "vite";
import tailwind from "@tailwindcss/vite";

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, ".", "");
  const proxy = {"/api": env.INFRAGUARD_API_PROXY || "http://localhost:8080"};
  return {plugins: [tailwind()], server: {host: "127.0.0.1", proxy}, preview: {host: "127.0.0.1", proxy}};
});
