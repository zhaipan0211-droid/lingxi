import { cpSync } from "node:fs";
for (const path of ["public", ".next/static"]) {
  cpSync(path, ".next/standalone/" + path, { recursive: true });
}
