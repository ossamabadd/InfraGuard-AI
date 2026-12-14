import { defineConfig, loadEnv } from "vite";
import tailwind from "@tailwindcss/vite";

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, ".", "");
  const target = env.INFRAGUARD_API_PROXY || "http://localhost:8080";
  const proxy = {"/api/v1/supervision/alerts/live": {target,ws:true}, "/api": target};
  return {plugins: [tailwind()], server: {host: "127.0.0.1", proxy}, preview: {host: "127.0.0.1", proxy}};
});
