import { GoogleGenAI } from "@google/genai";
import { randomUUID } from "crypto";
import { z } from "zod";
import { buildFullScoringPrompt } from "../src/lib/gemini/prompts";
import { verifyFirebaseRequest } from "./_lib/auth";
import { reserveAiQuota } from "./_lib/rateLimit";

const MAX_BODY_BYTES = 256 * 1024; // 256 KB
const MAX_RESUME_CHARS = 50_000;
const MAX_JD_CHARS = 30_000;
const GEMINI_MODEL = "gemini-3-flash-preview";
const GEMINI_TIMEOUT_MS = 25_000;

const AnalyzeRequestSchema = z
  .object({
    resumeText: z.string().trim().min(1).max(MAX_RESUME_CHARS),
    jobDescription: z.string().trim().max(MAX_JD_CHARS).optional(),
  })
  .strict();

const ScoreItemSchema = z.object({
  system: z.string().max(64),
  vendor: z.string().max(64),
  overallScore: z.number().min(0).max(100),
  passesFilter: z.boolean(),
  breakdown: z.object({
    formatting: z.object({
      score: z.number().min(0).max(100),
      issues: z.array(z.string().max(300)).max(20),
      details: z.array(z.string().max(300)).max(20),
    }),
    keywordMatch: z.object({
      score: z.number().min(0).max(100),
      matched: z.array(z.string().max(100)).max(50),
      missing: z.array(z.string().max(100)).max(50),
      synonymMatched: z.array(z.string().max(100)).max(50),
    }),
    sections: z.object({
      score: z.number().min(0).max(100),
      present: z.array(z.string().max(100)).max(20),
      missing: z.array(z.string().max(100)).max(20),
    }),
    experience: z.object({
      score: z.number().min(0).max(100),
      highlights: z.array(z.string().max(300)).max(20),
      quantifiedBullets: z.number().min(0).max(500),
      totalBullets: z.number().min(0).max(500),
      actionVerbCount: z.number().min(0).max(500),
    }),
    education: z.object({
      score: z.number().min(0).max(100),
      notes: z.array(z.string().max(300)).max(20),
    }),
  }),
  suggestions: z
    .array(
      z.object({
        summary: z.string().max(300),
        details: z.array(z.string().max(300)).max(10),
        impact: z.enum(["critical", "high", "medium", "low"]),
        platforms: z.array(z.string().max(64)).max(10),
      })
    )
    .max(20),
});

const GeminiOutputSchema = z.object({
  results: z.array(ScoreItemSchema).min(1).max(10),
});

const ATS_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          system: { type: "string" },
          vendor: { type: "string" },
          overallScore: { type: "number" },
          passesFilter: { type: "boolean" },
          breakdown: {
            type: "object",
            properties: {
              formatting: {
                type: "object",
                properties: {
                  score: { type: "number" },
                  issues: { type: "array", items: { type: "string" } },
                  details: { type: "array", items: { type: "string" } },
                },
                required: ["score", "issues", "details"],
              },
              keywordMatch: {
                type: "object",
                properties: {
                  score: { type: "number" },
                  matched: { type: "array", items: { type: "string" } },
                  missing: { type: "array", items: { type: "string" } },
                  synonymMatched: { type: "array", items: { type: "string" } },
                },
                required: ["score", "matched", "missing", "synonymMatched"],
              },
              sections: {
                type: "object",
                properties: {
                  score: { type: "number" },
                  present: { type: "array", items: { type: "string" } },
                  missing: { type: "array", items: { type: "string" } },
                },
                required: ["score", "present", "missing"],
              },
              experience: {
                type: "object",
                properties: {
                  score: { type: "number" },
                  highlights: { type: "array", items: { type: "string" } },
                  quantifiedBullets: { type: "number" },
                  totalBullets: { type: "number" },
                  actionVerbCount: { type: "number" },
                },
                required: ["score", "quantifiedBullets", "totalBullets", "actionVerbCount", "highlights"],
              },
              education: {
                type: "object",
                properties: {
                  score: { type: "number" },
                  notes: { type: "array", items: { type: "string" } },
                },
                required: ["score", "notes"],
              },
            },
            required: ["formatting", "keywordMatch", "sections", "experience", "education"],
          },
          suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                summary: { type: "string" },
                details: { type: "array", items: { type: "string" } },
                impact: { type: "string", enum: ["critical", "high", "medium", "low"] },
                platforms: { type: "array", items: { type: "string" } },
              },
              required: ["summary", "details", "impact", "platforms"],
            },
          },
        },
        required: ["system", "vendor", "overallScore", "passesFilter", "breakdown", "suggestions"],
      },
    },
  },
  required: ["results"],
};

function extractJSON(raw: string) {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  const cleaned = trimmed.replace(/```json\n?|\n?```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {}
  }
  return null;
}

const SYSTEMS = ["Workday", "Taleo", "iCIMS", "Greenhouse", "Lever", "SuccessFactors"];

function normalizeName(name: string) {
  const n = name.toLowerCase();
  if (n.includes("workday")) return "Workday";
  if (n.includes("taleo")) return "Taleo";
  if (n.includes("icims")) return "iCIMS";
  if (n.includes("greenhouse")) return "Greenhouse";
  if (n.includes("lever")) return "Lever";
  if (n.includes("success") || n.includes("sap")) return "SuccessFactors";
  return name;
}

function normalizeResults(results: z.infer<typeof ScoreItemSchema>[]) {
  const map = new Map(results.map((r) => [normalizeName(r.system), r]));
  return SYSTEMS.map((system) => {
    if (map.has(system)) return map.get(system)!;
    return {
      system,
      vendor: "",
      overallScore: 0,
      passesFilter: false,
      breakdown: {
        formatting: { score: 0, issues: [], details: [] },
        keywordMatch: { score: 0, matched: [], missing: [], synonymMatched: [] },
        sections: { score: 0, present: [], missing: [] },
        experience: { score: 0, quantifiedBullets: 0, totalBullets: 0, actionVerbCount: 0, highlights: [] },
        education: { score: 0, notes: [] },
      },
      suggestions: [],
    };
  });
}

function logEvent(requestId: string, status: number, durationMs: number, category: string, uid?: string) {
  console.log(
    JSON.stringify({
      requestId,
      op: "api.analyze",
      status,
      durationMs,
      category,
      uid: uid ? uid.slice(0, 8) : undefined,
    })
  );
}

export default async function handler(req: any, res: any) {
  const requestId = randomUUID();
  const startTime = Date.now();
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    logEvent(requestId, 405, Date.now() - startTime, "method_not_allowed");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const contentType = String(req.headers?.["content-type"] || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    logEvent(requestId, 415, Date.now() - startTime, "invalid_content_type");
    return res.status(415).json({ error: "Content-Type must be application/json" });
  }

  const contentLength = Number(req.headers?.["content-length"] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    logEvent(requestId, 413, Date.now() - startTime, "payload_too_large");
    return res.status(413).json({ error: "Payload too large" });
  }

  const authResult = await verifyFirebaseRequest(req.headers?.authorization);
  if (authResult.ok === false) {
    const errAuth = authResult as { ok: false; status: number; error: string };
    logEvent(requestId, errAuth.status, Date.now() - startTime, "auth_rejected");
    return res.status(errAuth.status).json({ error: errAuth.error });
  }

  let rawBody: unknown;
  try {
    if (typeof req.body === "string") {
      if (Buffer.byteLength(req.body, "utf8") > MAX_BODY_BYTES) {
        return res.status(413).json({ error: "Payload too large" });
      }
      rawBody = JSON.parse(req.body);
    } else {
      rawBody = req.body;
    }
  } catch {
    logEvent(requestId, 400, Date.now() - startTime, "malformed_json", authResult.uid);
    return res.status(400).json({ error: "Malformed JSON body" });
  }

  const parsedInput = AnalyzeRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    logEvent(requestId, 400, Date.now() - startTime, "invalid_input", authResult.uid);
    return res.status(400).json({ error: "Invalid request payload" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    logEvent(requestId, 503, Date.now() - startTime, "missing_api_key", authResult.uid);
    return res.status(503).json({ error: "AI service unavailable", engineUsed: "deterministic-fallback" });
  }

  const quota = await reserveAiQuota(authResult.uid);
  if (quota.ok === false) {
    const errQuota = quota as { ok: false; status: number; error: string };
    logEvent(requestId, errQuota.status, Date.now() - startTime, "quota_denied", authResult.uid);
    return res.status(errQuota.status).json({ error: errQuota.error, engineUsed: "deterministic-fallback" });
  }

  try {
    const { resumeText, jobDescription } = parsedInput.data;
    const prompt = buildFullScoringPrompt(resumeText, jobDescription);
    const ai = new GoogleGenAI({ apiKey });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    let text: string | undefined;
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          responseMimeType: "application/json",
          responseSchema: ATS_SCHEMA as any,
          temperature: 0.1,
          maxOutputTokens: 4096,
          abortSignal: controller.signal,
        },
      });
      text = response.text;
    } finally {
      clearTimeout(timeoutId);
    }

    if (!text) {
      logEvent(requestId, 502, Date.now() - startTime, "empty_ai_response", authResult.uid);
      return res.status(502).json({ error: "AI analysis unavailable", engineUsed: "deterministic-fallback" });
    }

    const extracted = extractJSON(text);
    const validatedOutput = GeminiOutputSchema.safeParse(extracted);
    if (!validatedOutput.success) {
      logEvent(requestId, 502, Date.now() - startTime, "invalid_ai_schema", authResult.uid);
      return res.status(502).json({ error: "AI response validation failed", engineUsed: "deterministic-fallback" });
    }

    const normalized = normalizeResults(validatedOutput.data.results);
    logEvent(requestId, 200, Date.now() - startTime, "success", authResult.uid);
    return res.status(200).json({ results: normalized, engineUsed: "gemini" });
  } catch {
    logEvent(requestId, 502, Date.now() - startTime, "ai_provider_error", authResult.uid);
    return res.status(502).json({ error: "AI analysis failed", engineUsed: "deterministic-fallback" });
  } finally {
    await quota.release();
  }
}
