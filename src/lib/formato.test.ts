import { test } from "node:test";
import assert from "node:assert/strict";
import { conIva, montoIva } from "./formato";

test("el IVA es el 19 % del neto, redondeado al peso", () => {
  assert.equal(montoIva(51965), 9873);
  assert.equal(conIva(51965), 61838);
  assert.equal(conIva(100), 119);
  assert.equal(montoIva(0), 0);
});
