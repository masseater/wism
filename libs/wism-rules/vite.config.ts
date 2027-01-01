import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: { oracles: true, publish: { installSize: "0 B" } },
  pack: await library({ directory: import.meta.dirname }),
  run: {
    tasks: {
      build: {
        command: "vp pack",
        dependsOn: [{ task: "build", from: "dependencies" }],
        cache: lockedCache(),
      },
      test: {
        command: "vp test run",
        dependsOn: ["build", "@r_masseater/wism#native"],
        cache: lockedCache(),
      },
    },
  },
});
