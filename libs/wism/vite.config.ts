import { addonTest, addonTasks } from "@r_masseater/msch/addon-tasks";
import { library } from "@r_masseater/msch/library";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "0 B" },
  },
  run: {
    tasks: {
      ...(await addonTasks({
        directory: import.meta.dirname,
        command: "build-addon",
      })),
      test: addonTest(),
    },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    testTimeout: 600_000,
  },
});
