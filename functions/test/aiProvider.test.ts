import { describe, expect, it } from "vitest";
import {
  classifyOpenAiError,
  openAiErrorMessage,
  parseAiUsage,
} from "../src/aiProvider";

function errorBody(code: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ error: { message: "You exceeded your current quota.", type: code, code, ...extra } });
}

describe("classifyOpenAiError", () => {
  it.each([
    "insufficient_quota",
    "credit_balance_exhausted",
    "organization_spend_limit_exceeded",
    "billing_hard_limit_exceeded",
    "insufficient_funds",
  ])("clasifica %s como facturación", (code) => {
    expect(classifyOpenAiError(429, errorBody(code))).toEqual({ kind: "billing", code });
  });

  it("clasifica rate_limit_exceeded como rate limit", () => {
    expect(classifyOpenAiError(429, errorBody("rate_limit_exceeded"))).toEqual({
      kind: "rate_limit",
      code: "rate_limit_exceeded",
    });
  });

  it("usa error.type como respaldo cuando no hay error.code", () => {
    const body = JSON.stringify({ error: { message: "x", type: "insufficient_quota" } });
    expect(classifyOpenAiError(429, body)).toEqual({ kind: "billing", code: "insufficient_quota" });
  });

  it("no afirma la causa sin código reconocible", () => {
    expect(classifyOpenAiError(429, errorBody("server_error"))).toEqual({ kind: "other", code: "server_error" });
    expect(classifyOpenAiError(429, "not json")).toEqual({ kind: "other", code: null });
    expect(classifyOpenAiError(429, "")).toEqual({ kind: "other", code: null });
  });

  it("extrae solo el código aunque el cuerpo traiga datos sensibles", () => {
    const body = errorBody("insufficient_quota", { param: "pregunta secreta del usuario" });
    expect(classifyOpenAiError(429, body).code).toBe("insufficient_quota");
  });
});

describe("openAiErrorMessage", () => {
  it("facturación: mensaje accionable de crédito, sin culpar al rate limit", () => {
    const mapped = openAiErrorMessage({ kind: "billing", code: "insufficient_quota" }, 429);
    expect(mapped.code).toBe("resource-exhausted");
    expect(mapped.message).toMatch(/crédito/i);
    expect(mapped.message).toMatch(/Recarga el saldo/);
  });

  it("rate limit: resource-exhausted con indicación de reintento", () => {
    const mapped = openAiErrorMessage({ kind: "rate_limit", code: "rate_limit_exceeded" }, 429);
    expect(mapped.code).toBe("resource-exhausted");
    expect(mapped.message).toMatch(/límite de velocidad/);
    expect(mapped.message).toMatch(/unos minutos/);
  });

  it("429 sin clasificar: no menciona crédito", () => {
    const mapped = openAiErrorMessage({ kind: "other", code: null }, 429);
    expect(mapped.code).toBe("resource-exhausted");
    expect(mapped.message).not.toMatch(/crédito/i);
  });

  it("otros errores siguen siendo unavailable", () => {
    expect(openAiErrorMessage({ kind: "other", code: null }, 500).code).toBe("unavailable");
    expect(openAiErrorMessage({ kind: "other", code: "server_error" }, 500).message).toBe(
      "El analista de IA no está disponible temporalmente.",
    );
  });
});

describe("parseAiUsage", () => {
  it("extrae contadores, incluidos los tokens de razonamiento", () => {
    expect(
      parseAiUsage({
        input_tokens: 10000,
        output_tokens: 2000,
        total_tokens: 12000,
        output_tokens_details: { reasoning_tokens: 1500, accepted_prediction_tokens: 0 },
      }),
    ).toEqual({ inputTokens: 10000, outputTokens: 2000, reasoningTokens: 1500, totalTokens: 12000 });
  });

  it("devuelve nulls cuando no hay usage o es inválido", () => {
    const empty = { inputTokens: null, outputTokens: null, reasoningTokens: null, totalTokens: null };
    expect(parseAiUsage(undefined)).toEqual(empty);
    expect(parseAiUsage("texto")).toEqual(empty);
    expect(parseAiUsage({ input_tokens: "100", output_tokens: -5 })).toEqual(empty);
  });
});
