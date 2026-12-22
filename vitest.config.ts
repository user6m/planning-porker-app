import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
	// scripts/ と .claude/ のテストは Node で動かすので (pnpm test:scripts)、ここでは拾わない
	test: { include: ["test/**/*.test.ts"] },
	plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
