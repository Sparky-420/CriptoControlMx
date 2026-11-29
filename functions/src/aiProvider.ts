/**
 * Clasificación de errores del proveedor de IA (OpenAI) y observabilidad
 * mínima de coste. Módulo puro, sin Firebase: se puede probar con Vitest
 * sin mocks del Admin SDK ni de Functions.
 *
 * Privacidad: del cuerpo de error solo se extraen `error.code` y
 * `error.type`. El cuerpo completo nunca se loguea ni se devuelve, porque
 * puede contener fragmentos de la pregunta o del contexto de cartera.
 * De `usage` solo se extraen contadores de tokens, nunca texto.
 */

export type AiProviderErrorKind = "billing" | "rate_limit" | "other";

export interface AiProviderErrorClassification {
  kind: AiProviderErrorKind;
  /** Código normalizado de OpenAI (`error.code` o `error.type`), o null. */
  code: string | null;
}

export interface AiUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
}

/**
 * Códigos de OpenAI que indican falta de crédito / límite de facturación
 * del proyecto, no un fallo transitorio ni rate limit. Confirmado por el
 * dueño del proyecto el 2026-11-29: el 429 que veía Cripi era
 * `insufficient_quota` por falta de créditos en la API de OpenAI.
 */
const BILLING_CODES = new Set([
  "insufficient_quota",
  "credit_balance_exhausted",
  "organization_spend_limit_exceeded",
  "billing_hard_limit_exceeded",
  "insufficient_funds",
  "billing_not_active",
]);

const MAX_ERROR_BODY_CHARS = 4096;

function asCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase().slice(0, 128);
  return code.length > 0 ? code : null;
}

function errorCodeFromBody(bodyText: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText.slice(0, MAX_ERROR_BODY_CHARS));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const error = (parsed as Record<string, unknown>).error;
  if (!error || typeof error !== "object" || Array.isArray(error)) return null;
  const record = error as Record<string, unknown>;
  // `code` manda; `type` es el respaldo (OpenAI a veces solo pone el tipo).
  return asCode(record.code) ?? asCode(record.type);
}

/**
 * Clasifica un error HTTP del proveedor a partir del status y del cuerpo
 * de la respuesta. No loguea nada: quien llama decide qué registrar
 * (solo status + código).
 */
export function classifyOpenAiError(
  status: number,
  bodyText: string,
): AiProviderErrorClassification {
  const code = errorCodeFromBody(bodyText);
  if (code !== null && BILLING_CODES.has(code)) {
    return { kind: "billing", code };
  }
  if (code === "rate_limit_exceeded") {
    return { kind: "rate_limit", code };
  }
  // Sin código reconocible no se puede afirmar la causa: queda como "other"
  // y el mensaje al usuario no debe culpar al crédito ni al rate limit.
  return { kind: "other", code };
}

/**
 * Mensaje al usuario y código HttpsError para cada clasificación.
 * Facturación y rate limit son ambos `resource-exhausted` (429), pero con
 * mensajes distintos y accionables; el resto sigue siendo `unavailable`.
 * No se implementa reintento automático en la función.
 */
export function openAiErrorMessage(
  classification: AiProviderErrorClassification,
  status: number,
): { code: "resource-exhausted" | "unavailable"; message: string } {
  if (classification.kind === "billing") {
    return {
      code: "resource-exhausted",
      message:
        "Cripi no tiene crédito disponible en OpenAI. Recarga el saldo del proyecto para volver a usarlo.",
    };
  }
  if (classification.kind === "rate_limit") {
    return {
      code: "resource-exhausted",
      message:
        "El analista alcanzó el límite de velocidad de OpenAI. Inténtalo de nuevo en unos minutos.",
    };
  }
  if (status === 429) {
    return {
      code: "resource-exhausted",
      message:
        "El analista de IA no está disponible temporalmente. Inténtalo de nuevo en unos minutos.",
    };
  }
  return {
    code: "unavailable",
    message: "El analista de IA no está disponible temporalmente.",
  };
}

function asTokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

/**
 * Extrae solo los contadores de tokens de `result.usage` (Responses API):
 * `input_tokens`, `output_tokens`, `total_tokens` y
 * `output_tokens_details.reasoning_tokens`. Cualquier otro campo se ignora.
 */
export function parseAiUsage(value: unknown): AiUsage {
  const empty: AiUsage = {
    inputTokens: null,
    outputTokens: null,
    reasoningTokens: null,
    totalTokens: null,
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  const usage = value as Record<string, unknown>;
  const outputDetails = usage.output_tokens_details;
  const reasoning =
    outputDetails && typeof outputDetails === "object" && !Array.isArray(outputDetails)
      ? (outputDetails as Record<string, unknown>).reasoning_tokens
      : null;
  return {
    inputTokens: asTokenCount(usage.input_tokens),
    outputTokens: asTokenCount(usage.output_tokens),
    reasoningTokens: asTokenCount(reasoning),
    totalTokens: asTokenCount(usage.total_tokens),
  };
}
