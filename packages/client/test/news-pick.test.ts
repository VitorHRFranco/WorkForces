import { expect, it } from "vitest";
import { nextVersion } from "../src/news/pick";

const VERSIONS = ["0.4.1", "0.4.0", "0.3.1"];

it("as setas andam entre as versões e dão a volta; Home e End vão às pontas (#137)", () => {
  expect(nextVersion(VERSIONS, "0.4.1", "ArrowDown")).toBe("0.4.0");
  expect(nextVersion(VERSIONS, "0.3.1", "ArrowDown")).toBe("0.4.1");
  expect(nextVersion(VERSIONS, "0.4.1", "ArrowUp")).toBe("0.3.1");
  expect(nextVersion(VERSIONS, "0.4.0", "Home")).toBe("0.4.1");
  expect(nextVersion(VERSIONS, "0.4.0", "End")).toBe("0.3.1");
  expect(nextVersion(VERSIONS, "0.4.0", "Enter")).toBeNull();
});
