import { describe, expect, it } from "vitest";
import { cn } from "./utils";
describe("cn",()=>it("merges classes",()=>expect(cn("bg-background p-2","p-4")).toBe("bg-background p-4")));
