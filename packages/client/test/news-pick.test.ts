import type { NewsItem } from "@workforces/protocol";
import { expect, it } from "vitest";
import { kindFor, kindsOf, nextVersion } from "../src/news/pick";

const VERSIONS = ["0.4.1", "0.4.0", "0.3.1"];

it("as setas andam entre as versões e dão a volta; Home e End vão às pontas (#137)", () => {
  expect(nextVersion(VERSIONS, "0.4.1", "ArrowDown")).toBe("0.4.0");
  expect(nextVersion(VERSIONS, "0.3.1", "ArrowDown")).toBe("0.4.1");
  expect(nextVersion(VERSIONS, "0.4.1", "ArrowUp")).toBe("0.3.1");
  expect(nextVersion(VERSIONS, "0.4.0", "Home")).toBe("0.4.1");
  expect(nextVersion(VERSIONS, "0.4.0", "End")).toBe("0.3.1");
  expect(nextVersion(VERSIONS, "0.4.0", "Enter")).toBeNull();
});

it("cada versão tem as abas do que traz; a escolhida fica ao trocar de versão, se a outra a tiver (#154)", () => {
  const item: NewsItem = { title: { "pt-BR": "a", en: "a" }, text: { "pt-BR": "b", en: "b" } };
  const both = { version: "0.5.0", items: [item], fixes: [item] };
  const news = { version: "0.4.1", items: [item], fixes: [] };
  const patch = { version: "0.4.0", items: [], fixes: [item] };
  expect([both, news, patch].map(kindsOf)).toEqual([["items", "fixes"], ["items"], ["fixes"]]);
  expect([both, news, patch].map((release) => kindFor(release, "items"))).toEqual(["items", "items", "fixes"]);
  expect([both, news, patch].map((release) => kindFor(release, "fixes"))).toEqual(["fixes", "items", "fixes"]);
});
