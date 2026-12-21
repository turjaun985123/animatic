import { defineConfig } from "vitest/config";
import path from "node:path";
const p = (n: string) => path.resolve(__dirname, `packages/${n}/src/index.ts`);
export default defineConfig({
  resolve: { alias: {
    "@animatic/core": p("core"), "@animatic/rig": p("rig"), "@animatic/motion": p("motion"),
    "@animatic/lipsync": p("lipsync"), "@animatic/render": p("render"),
    "@animatic/agent": p("agent"), "@animatic/assets": p("assets"), "@animatic/bench": p("bench"), "@animatic/audio": p("audio"), "@animatic/physics": p("physics"), "@animatic/eval": p("eval"),
    "@animatic/autorig": p("autorig"), "@animatic/motion-nl": p("motion-nl"), "@animatic/acting": p("acting"), "@animatic/studio": p("studio"), "@animatic/templates": p("templates"), "@animatic/brand": p("brand"), "@animatic/collab": p("collab"), "@animatic/publish": p("publish"), "@animatic/batch": p("batch"), "@animatic/localize": p("localize"), "@animatic/farm": p("farm"), "@animatic/character": p("character"), "@animatic/craft": p("craft"), "@animatic/cinematic": p("cinematic"),
  }},
  test: {
    include: ["tests/**/*.test.ts"], testTimeout: 180000, hookTimeout: 60000,
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "coverage",
      thresholds: {
        statements: 77,
        branches: 60,
        functions: 76,
        lines: 80,
      },
    },
  },
});
