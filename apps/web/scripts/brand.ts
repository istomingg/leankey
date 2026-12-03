#!/usr/bin/env bun
/** Writes the favicon (src/app/icon.svg), the mark (public/mark.svg) and the rosette SVGs from the same generator as the hero. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { markSvg, rosetteSvg } from "../src/lib/rosette";

const root = join(import.meta.dir, "..");
writeFileSync(join(root, "public/mark.svg"), markSvg(64, "#0000FF", "#6666FF"));
// favicon: the mark on the ink square, readable at 16 px
const icon = markSvg(64, "#FFFFFF", "#A6A6FF").replace(/<g /, '<rect width="64" height="64" rx="14" fill="#0000FF"/><g ');
writeFileSync(join(root, "src/app/icon.svg"), icon);
writeFileSync(join(root, "public/rosette-paper.svg"), rosetteSvg({ size: 1000, keyA: "#0000FF", keyB: "#6666FF", stroke: 0.9, samples: 700 }));
writeFileSync(join(root, "public/rosette-vault.svg"), rosetteSvg({ size: 1000, keyA: "#7C7CFF", keyB: "#A6A6FF", stroke: 0.9, samples: 700 }));
console.log("brand assets written");
