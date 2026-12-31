import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]).filter(x=>x.endsWith(".tsx"));
describe("colour token guard",()=>{
  it("defines the approved badge tokens in theme.css",()=>{
    const theme=readFileSync("src/styles/theme.css","utf8");
    expect(theme).toMatch(/--badge-muted-border\s*:\s*#8F8F8F/i);
    expect(theme).toMatch(/--badge-muted-foreground\s*:\s*#2B2B2B/i);
    expect(theme).toMatch(/--badge-muted-icon\s*:\s*#5C5C5C/i);
  });
  it("defines the approved destructive text token in theme.css",()=>{
    const theme=readFileSync("src/styles/theme.css","utf8");
    expect(theme).toMatch(/--destructive-text\s*:\s*#B42318/i);
    expect(theme).toMatch(/--color-destructive-text\s*:\s*var\(--destructive-text\)/i);
  });
  it("keeps badge hex values out of component files",()=>{
    const text=files("src").filter(f=>!f.endsWith("src/styles/theme.css")).map(f=>readFileSync(f,"utf8")).join("\n");
    expect(text).not.toMatch(/#(?:8F8F8F|2B2B2B|5C5C5C)/i);
    expect(text).not.toMatch(/(?:bg|text|border|ring)-(?:red|gray|blue|green|yellow|orange|purple|slate|zinc|neutral|stone|emerald|amber|indigo|violet|pink|rose)-[0-9]{2,3}/);
  });
});
