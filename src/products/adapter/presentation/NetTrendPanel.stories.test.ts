import { describe, expect, it } from "vitest";
import * as stories from "./NetTrendPanel.stories";

describe("NetTrendPanel stories", () => { it("exports all required states and a capped-posts example", () => { expect(stories).toEqual(expect.objectContaining({ Ok: expect.anything(), NoValues: expect.anything(), ArticleNotFound: expect.anything(), Loading: expect.anything(), Failed: expect.anything() })); expect(Object.keys(stories).filter(name => name !== "default").length).toBeGreaterThanOrEqual(6); }); });
