import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { proveedorAtrasado, proveedorAtrasadoSegun, ultimaEjecucionEsperada } from "./actualizacion";

const utc = (iso: string) => new Date(`${iso}Z`);

describe("ultimaEjecucionEsperada", () => {
  it("toma la corrida de la mañana si ya pasó la gracia", () => {
    assert.deepEqual(ultimaEjecucionEsperada(utc("2026-12-02T14:00:00")), utc("2026-12-02T10:00:00"));
  });

  it("antes de la gracia usa la corrida anterior", () => {
    assert.deepEqual(ultimaEjecucionEsperada(utc("2026-12-02T12:00:00")), utc("2026-12-01T18:00:00"));
  });

  it("el domingo espera la corrida del sábado en la tarde", () => {
    assert.deepEqual(ultimaEjecucionEsperada(utc("2026-12-06T20:00:00")), utc("2026-12-05T18:00:00"));
  });

  it("el lunes temprano todavía espera la del sábado", () => {
    assert.deepEqual(ultimaEjecucionEsperada(utc("2026-12-07T11:00:00")), utc("2026-12-05T18:00:00"));
  });
});

describe("proveedorAtrasado", () => {
  it("no está atrasado si se actualizó en la última corrida", () => {
    assert.equal(proveedorAtrasado(utc("2026-12-02T10:12:00"), utc("2026-12-02T15:00:00")), false);
  });

  it("está atrasado si se saltó la última corrida", () => {
    assert.equal(proveedorAtrasado(utc("2026-12-01T18:10:00"), utc("2026-12-02T15:00:00")), true);
  });

  it("no marca el lunes en la mañana por el domingo sin corridas", () => {
    assert.equal(proveedorAtrasado(utc("2026-12-05T18:20:00"), utc("2026-12-07T12:00:00")), false);
  });

  it("marca sin fecha como atrasado", () => {
    assert.equal(proveedorAtrasado(null, utc("2026-12-02T15:00:00")), true);
  });
});

describe("proveedorAtrasadoSegun", () => {
  it("Global Pharma tiene 48 h de margen porque depende del correo diario", () => {
    assert.equal(proveedorAtrasadoSegun("Global Pharma", utc("2026-12-02T01:00:00"), utc("2026-12-03T22:00:00")), false);
    assert.equal(proveedorAtrasadoSegun("Global Pharma", utc("2026-12-01T20:00:00"), utc("2026-12-03T22:00:00")), true);
  });

  it("los demás siguen las corridas programadas", () => {
    assert.equal(proveedorAtrasadoSegun("Mediven", utc("2026-12-01T18:10:00"), utc("2026-12-02T15:00:00")), true);
  });
});
