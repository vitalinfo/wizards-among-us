import { describe, expect, it } from "vitest";

import { ENTITY_PATTERN, decodedNames } from "../decodeNames";

describe("decodedNames", () => {
  it("decodes both names", () => {
    expect(
      decodedNames({ firstName: "Мар&#39;яна", lastName: "О&#039;Нілл" }),
    ).toEqual({ firstName: "Мар'яна", lastName: "О'Нілл" });
  });

  it("keeps the untouched half and a missing last name as they are", () => {
    expect(decodedNames({ firstName: "Дар&#39;я", lastName: null })).toEqual({
      firstName: "Дар'я",
      lastName: null,
    });
    expect(
      decodedNames({ firstName: "Олена", lastName: "Том &amp; Ко" }),
    ).toEqual({ firstName: "Олена", lastName: "Том & Ко" });
  });

  it("is null when decoding changes nothing", () => {
    expect(decodedNames({ firstName: "Мар'яна", lastName: null })).toBeNull();
    // Matched by the pre-filter, but not an entity decodeHtmlEntities knows.
    expect(
      decodedNames({ firstName: "a &nbsp; b", lastName: null }),
    ).toBeNull();
    expect(decodedNames({ firstName: null, lastName: null })).toBeNull();
  });
});

describe("ENTITY_PATTERN", () => {
  const matches = (value: string) =>
    new RegExp(ENTITY_PATTERN, "i").test(value);

  it("finds every entity form the decoder handles", () => {
    expect(matches("Мар&#39;яна")).toBe(true);
    expect(matches("&#X27;")).toBe(true);
    expect(matches("&quot;")).toBe(true);
  });

  it("passes plain names, including ones with a bare ampersand", () => {
    expect(matches("Мар'яна")).toBe(false);
    expect(matches("Том & Ко")).toBe(false);
  });
});
