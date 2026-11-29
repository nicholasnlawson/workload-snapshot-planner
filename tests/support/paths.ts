import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const NEW_ROOT = resolve(here, "..", "..");
export const DATA_DIR = join(NEW_ROOT, "data");
// Frozen copies of data/*.js that the baseline tables were captured with, so
// editing the shipped lists doesn't change the test results
export const LISTS_DIR = join(NEW_ROOT, "tests", "fixtures", "lists");
export const LIB_DIR = join(NEW_ROOT, "lib");
export const MOCK_DIR = join(NEW_ROOT, "tests", "fixtures", "mock");
// Tables the original Workload Planner made from the full mock reports
export const BASELINE_TABLES = join(
  NEW_ROOT,
  "tests",
  "fixtures",
  "baseline",
  "tables.json",
);
