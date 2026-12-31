// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { GEMINI_MODEL_CHAIN, withModelThinkingConfig } from "../_shared/gemini-models.ts";

declare const Deno: any;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

import { sanitizeJsonResponse, extractJsonFromResponse, parseGeneratedJson } from "../_shared/json-parser.ts";

serve(async (req: any) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const {
      cp,
      mata_pelajaran,
      fase,
      kelas,
      jp_per_minggu = 4,
      minggu_efektif_sem1 = 18,
      minggu_efektif_sem2 = 18,
      tujuan_pembelajaran,
    } = body;

    if (!cp || !mata_pelajaran) {
      return new Response(JSON.stringify({ error: "CP dan Mata Pelajaran wajib diisi" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth & Key Resolution
    let userId: string | null = null;
    let isTrial = false;
    let isOnboardingQuota = false;
    const PAID_ONBOARDING_LIMIT = 20;
    let userKeyPool: Array<{ key: string; provider: "gemini" | "grok" | "openai" }> = [];
    const demoKeyPool: Array<{ key: string; provider: "gemini" }> = [];

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali.", errorCode: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Sesi tidak valid atau telah kedaluwarsa. Silakan login kembali.", errorCode: "unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (user) {
        userId = user.id;

        // Check account type & expiry (with email fallback if not yet claimed)
        let { data: customerData } = await supabaseAdmin
          .from("allowed_customers")
          .select("account_type, subscription_expires_at, referred_by_affiliate_id, trial_quota_limit")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!customerData && user.email) {
          const { data: byEmail } = await supabaseAdmin
            .from("allowed_customers")
            .select("account_type, subscription_expires_at, referred_by_affiliate_id, trial_quota_limit")
            .eq("email", user.email.toLowerCase())
            .maybeSingle();
          customerData = byEmail;
        }

        isTrial = customerData?.account_type === "trial";
        const trialLimit = (typeof customerData?.trial_quota_limit === "number" && customerData.trial_quota_limit > 0)
          ? customerData.trial_quota_limit
          : 50;

        if (
          ["annual", "pro_annual", "lite"].includes(customerData?.account_type) &&
          customerData?.subscription_expires_at &&
          new Date(customerData.subscription_expires_at).getTime() < Date.now()
        ) {
          return new Response(
            JSON.stringify({
              error: "Langganan tahunan Anda telah berakhir. Silakan perpanjang.",
              errorCode: "subscription_expired",
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (isTrial) {
          const contentLimit = trialLimit;
          const { count } = await supabaseAdmin
            .from("generation_logs")
            .select("*", { count: "exact", head: true })
            .eq("user_id", user.id)
            .neq("content_type", "image");

          if ((count ?? 0) >= contentLimit) {
            return new Response(
              JSON.stringify({
                error: `Batas kuota trial tercapai (${contentLimit} kali generate). Silakan upgrade ke paket berbayar untuk generate tanpa batas.`,
                errorCode: "rate_limit_exceeded",
                remaining: 0,
                limit: contentLimit,
                isTrial,
              }),
              { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (customerData?.referred_by_affiliate_id) {
            const { data: affData } = await supabaseAdmin
              .from("affiliates")
              .select("user_id, display_name, is_active")
              .eq("id", customerData.referred_by_affiliate_id)
              .maybeSingle();

            if (!affData?.user_id || affData.is_active === false) {
              return new Response(
                JSON.stringify({
                  error: "Akun afiliator pengundang sedang tidak aktif. Silakan upgrade ke paket berbayar untuk melanjutkan.",
                  errorCode: "affiliate_inactive",
                }),
                { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }

            const { data: affKeys } = await supabaseAdmin
              .from("user_api_keys")
              .select("api_key, provider")
              .eq("user_id", affData.user_id)
              .eq("is_active", true)
              .order("created_at", { ascending: true });

            if (!affKeys || affKeys.length === 0) {
              return new Response(
                JSON.stringify({
                  error: `API Key milik pengundang Anda (${affData.display_name || "Afiliator"}) belum terpasang atau sedang tidak aktif.`,
                  errorCode: "affiliate_key_missing",
                }),
                { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }

            userKeyPool = affKeys.map((k: any) => ({
              key: k.api_key as string,
              provider: ((k.provider as "gemini" | "grok" | "openai") || "gemini"),
            }));
          }
        }

        // Fetch user active keys across all providers
        if (!isTrial) {
          const { data: profileData } = await supabaseAdmin
            .from("profiles")
            .select("preferred_provider")
            .eq("user_id", user.id)
            .maybeSingle();

          const preferredProvider = (profileData?.preferred_provider as "gemini" | "grok" | "openai" | null) || null;

          const { data: userKeys } = await supabaseAdmin
            .from("user_api_keys")
            .select("api_key, provider")
            .eq("user_id", user.id)
            .eq("is_active", true)
            .order("created_at", { ascending: true });

          if (userKeys && userKeys.length > 0) {
            const normalized = userKeys.map((k: any) => ({
              key: k.api_key as string,
              provider: ((k.provider as "gemini" | "grok" | "openai") || "gemini"),
            }));

            userKeyPool = preferredProvider
              ? [
                  ...normalized.filter((k) => k.provider === preferredProvider),
                  ...normalized.filter((k) => k.provider !== preferredProvider),
                ]
              : normalized;
          }
        }

        // Cek kuota untuk user berbayar yang belum memasang API Key pribadi (kuota pengenalan 20 kali generate)
        if (!isTrial && userKeyPool.length === 0) {
          const isSuperAdmin = user?.email?.toLowerCase() === 'jagofeed@gmail.com';
          const { data: roleData } = await supabaseAdmin
            .from('user_roles')
            .select('role')
            .eq('user_id', user.id)
            .eq('role', 'admin')
            .maybeSingle();
          const isAdmin = !!roleData || isSuperAdmin;

          if (!isAdmin) {
            isOnboardingQuota = true;
            const { count: paidLogCount } = await supabaseAdmin
              .from('generation_logs')
              .select('*', { count: 'exact', head: true })
              .eq('user_id', user.id)
              .neq('content_type', 'image');

            if ((paidLogCount ?? 0) >= PAID_ONBOARDING_LIMIT) {
              return new Response(
                JSON.stringify({
                  error: `Batas kuota awal sistem telah tercapai (${PAID_ONBOARDING_LIMIT} kali generate). Silakan pasang Gemini API Key gratis Anda di menu Pengaturan (ikon gear) untuk melanjutkan generate tanpa batas (unlimited).`,
                  errorCode: "need_api_key_quota_exceeded",
                  needApiKey: true,
                  remaining: 0,
                  limit: PAID_ONBOARDING_LIMIT,
                  isTrial: false,
                  isOnboardingQuota: true,
                }),
                { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
          }
        }

        // Preload demo keys as fallback pool
        const { data: demoKeys } = await supabaseAdmin
          .from("demo_api_keys")
          .select("api_key")
          .eq("is_active", true)
          .order("created_at", { ascending: true });

        if (demoKeys && demoKeys.length > 0) {
          for (const dk of demoKeys) {
            demoKeyPool.push({ key: dk.api_key as string, provider: "gemini" });
          }
        }
      }

    // Build the full candidate key pool: user keys first, then demo keys
    const candidateKeys = [...userKeyPool];
    if (candidateKeys.length === 0) {
      candidateKeys.push(...demoKeyPool);
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");

    if (candidateKeys.length === 0 && !LOVABLE_API_KEY) {
      return new Response(
        JSON.stringify({ error: "API Key tidak tersedia. Silakan konfigurasi API Key di Pengaturan.", needApiKey: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const numJpPerMinggu = Number(jp_per_minggu) || 4;
    const numMingguSem1 = Number(minggu_efektif_sem1) || 18;
    const numMingguSem2 = Number(minggu_efektif_sem2) || 18;
    const totalJPSem1 = numJpPerMinggu * numMingguSem1;
    const totalJPSem2 = numJpPerMinggu * numMingguSem2;

    let tpInstruction = "";
    if (tujuan_pembelajaran && Array.isArray(tujuan_pembelajaran) && tujuan_pembelajaran.length > 0) {
      let tpStrings = tujuan_pembelajaran.map((tp) =>
        typeof tp === "object" && tp?.description ? tp.description : String(tp)
      );

      // Batasi jumlah TP agar tidak melebihi alokasi memori & waktu komputasi Supabase Edge Function (mencegah HTTP 546)
      if (tpStrings.length > 20) {
        console.warn(`[generate-prota] Jumlah TP (${tpStrings.length}) melebihi batas aman (20 TP). Membatasi ke 20 TP utama.`);
        tpStrings = tpStrings.slice(0, 20);
      }

      tpInstruction = `1. WAJIB GUNAKAN DAFTAR Tujuan Pembelajaran (TP) berikut SECARA UTUH tanpa mengubah redaksinya atau membuat TP baru:\n${tpStrings
        .map((tp, i) => `   - TP ${i + 1}: ${tp}`)
        .join("\n")}\n2. Kamu HANYA perlu melengkapi materi_pokok (ringkas 1-5 kata), alokasi_jp, semester (1 atau 2), dimensi_profil_lulusan (1-2 item), panca_cinta, dan keterangan untuk masing-masing TP.`;
    } else {
      tpInstruction =
        "1. Breakdown CP menjadi beberapa Tujuan Pembelajaran (TP) yang spesifik, terukur, dan operasional.\n2. Setiap TP harus memiliki materi pokok yang jelas dan ringkas (1-5 kata).";
    }

    const prompt = `Kamu adalah ahli kurikulum pendidikan Indonesia (Kurikulum Merdeka).

Berdasarkan Capaian Pembelajaran (CP) berikut untuk mata pelajaran ${mata_pelajaran}, Fase ${fase || ""}, ${kelas || ""}:

"""
${cp}
"""

Buatlah Program Tahunan (Prota) yang lengkap dan terstruktur.

Informasi JP:
- JP per minggu: ${numJpPerMinggu}
- Minggu efektif Semester 1: ${numMingguSem1} → Target Kapasitas JP Sem 1: ${totalJPSem1}
- Minggu efektif Semester 2: ${numMingguSem2} → Target Kapasitas JP Sem 2: ${totalJPSem2}

ATURAN WAJIB:
${tpInstruction}
3. Alokasi JP harus realistis dan SETIAP TP WAJIB dialokasikan minimal 2 JP (DILARANG KERAS menghasilkan alokasi_jp 0 atau kosong). Bagikan alokasi JP secara proporsional ke SEMUA TP tanpa terkecuali sehingga total JP Semester 1 mendekati ${totalJPSem1} JP dan Semester 2 mendekati ${totalJPSem2} JP.
4. Distribusikan seluruh TP secara seimbang antara Semester 1 dan Semester 2.
5. Dimensi Profil Lulusan (DPL) pilih 1 atau 2 dari: Beriman dan Bertakwa, Beridentitas Global, Bergotong Royong, Mandiri, Bernalar Kritis, Kreatif, Berkesadaran Lingkungan, Berjiwa Wirausaha.
6. Nomor urut TP harus berurutan dari 1 sampai N (gabungan kedua semester).
7. Untuk panca_cinta, jika relevan pilih SATU dari: "Cinta kepada Allah dan Rasul-Nya", "Cinta kepada Ilmu", "Cinta kepada Diri dan Sesama Manusia", "Cinta kepada Alam dan Lingkungan", "Cinta kepada Tanah Air". Jika tidak relevan, isi string kosong "".
8. Pastikan materi_pokok ditulis ringkas (1-5 kata) agar seluruh TP tertampung dalam JSON tanpa terpotong.

Kembalikan HANYA JSON valid (tanpa markdown, tanpa teks pembuka/penutup) dengan format:
{
  "prota": [
    {
      "no": 1,
      "tujuan_pembelajaran": "Peserta didik mampu ...",
      "materi_pokok": "...",
      "alokasi_jp": 8,
      "semester": 1,
      "dimensi_profil_lulusan": ["Bernalar Kritis", "Mandiri"],
      "panca_cinta": "Cinta Ilmu",
      "keterangan": ""
    }
  ],
  "total_jp_sem1": ${totalJPSem1},
  "total_jp_sem2": ${totalJPSem2}
}`;

    // GEMINI_MODEL_CHAIN imported from ../_shared/gemini-models.ts

    let resultData: any = null;
    let usedProvider = "";
    let usedModel = "";
    let lastError = "";

    // Helper: Execute a candidate key
    const tryCandidateKey = async (entry: { key: string; provider: "gemini" | "grok" | "openai" }) => {
      if (entry.provider === "gemini") {
        for (const model of GEMINI_MODEL_CHAIN) {
          try {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${entry.key}`;
            const baseBody = {
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.4,
                maxOutputTokens: 8192,
                responseMimeType: "application/json",
              },
            };
            const bodyWithThinking = withModelThinkingConfig(baseBody, model, "MINIMAL");
            let resp = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(bodyWithThinking),
            });
            if (resp.status === 400 && bodyWithThinking !== baseBody) {
              resp = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(baseBody),
              });
            }

            if (resp.ok) {
              const resJson = await resp.json();
              const rawText = resJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";
              const { parsed, error: pError } = parseGeneratedJson(rawText);

              if (parsed && (Array.isArray(parsed.prota) || Array.isArray(parsed))) {
                const protaList = Array.isArray(parsed.prota) ? parsed.prota : parsed;
                return {
                  success: true,
                  data: {
                    prota: protaList,
                    total_jp_sem1: parsed.total_jp_sem1 ?? totalJPSem1,
                    total_jp_sem2: parsed.total_jp_sem2 ?? totalJPSem2,
                  },
                  model,
                  provider: "gemini",
                };
              }
              console.log(`[generate-prota] JSON parse failed on ${model}:`, pError);
            } else {
              const errBody = await resp.text().catch(() => "");
              console.log(`[generate-prota] ${model} failed (${resp.status}): ${errBody.substring(0, 150)}`);
              lastError = `Gemini (${resp.status}): ${errBody.substring(0, 120)}`;
              // 404, 429, 503 are recoverable across model chain
              if (resp.status !== 429 && resp.status !== 404 && resp.status !== 503) {
                // Key level error (400, 401, 403), skip remaining models for this key
                break;
              }
            }
          } catch (e: any) {
            console.log(`[generate-prota] Network error on ${model}:`, e?.message);
            lastError = e?.message || "Network error";
          }
        }
      } else {
        // Grok or OpenAI
        const endpoint =
          entry.provider === "grok"
            ? "https://api.x.ai/v1/chat/completions"
            : "https://api.openai.com/v1/chat/completions";
        const model = entry.provider === "grok" ? "grok-4-fast-reasoning" : "gpt-4o-mini";

        try {
          const resp = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${entry.key}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: prompt }],
              max_tokens: 8192,
              response_format: { type: "json_object" },
            }),
          });

          if (resp.ok) {
            const resJson = await resp.json();
            const rawText = resJson?.choices?.[0]?.message?.content || "";
            const { parsed, error: pError } = parseGeneratedJson(rawText);

            if (parsed && (Array.isArray(parsed.prota) || Array.isArray(parsed))) {
              const protaList = Array.isArray(parsed.prota) ? parsed.prota : parsed;
              return {
                success: true,
                data: {
                  prota: protaList,
                  total_jp_sem1: parsed.total_jp_sem1 ?? totalJPSem1,
                  total_jp_sem2: parsed.total_jp_sem2 ?? totalJPSem2,
                },
                model,
                provider: entry.provider,
              };
            }
            console.log(`[generate-prota] ${entry.provider} JSON parse failed:`, pError);
          } else {
            const errBody = await resp.text().catch(() => "");
            console.log(`[generate-prota] ${entry.provider} failed (${resp.status}): ${errBody.substring(0, 150)}`);
            lastError = `${entry.provider} (${resp.status}): ${errBody.substring(0, 120)}`;
          }
        } catch (e: any) {
          console.log(`[generate-prota] Network error on ${entry.provider}:`, e?.message);
          lastError = e?.message || "Network error";
        }
      }

      return { success: false };
    };

    // 1. Iterate over candidate keys (user keys first)
    for (let i = 0; i < candidateKeys.length; i++) {
      const entry = candidateKeys[i];
      console.log(`[generate-prota] Trying key ${i + 1}/${candidateKeys.length}: ${entry.provider} ...${entry.key.slice(-4)}`);
      const result = await tryCandidateKey(entry);
      if (result.success) {
        resultData = result.data;
        usedModel = result.model!;
        usedProvider = result.provider!;
        break;
      }
    }

    // 2. If user keys failed, fallback to demo keys pool if not already tried
    if (!resultData && userKeyPool.length > 0 && demoKeyPool.length > 0) {
      console.log(`[generate-prota] User keys failed, falling back to ${demoKeyPool.length} demo keys`);
      for (const dk of demoKeyPool) {
        const result = await tryCandidateKey(dk);
        if (result.success) {
          resultData = result.data;
          usedModel = result.model!;
          usedProvider = result.provider!;
          break;
        }
      }
    }

    // 3. Fallback to Lovable AI Gateway if still not succeeded and key exists
    if (!resultData && LOVABLE_API_KEY) {
      console.log("[generate-prota] Falling back to Lovable AI Gateway");
      try {
        const gatewayUrl = "https://api.lovable.dev/v1/chat/completions";
        const resp = await fetch(gatewayUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${LOVABLE_API_KEY}`,
          },
          body: JSON.stringify({
            model: "google/gemini-2.5-flash",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.5,
            max_tokens: 8192,
            response_format: { type: "json_object" },
          }),
        });

        if (resp.ok) {
          const resJson = await resp.json();
          const rawText = resJson?.choices?.[0]?.message?.content || "";
          const { parsed } = parseGeneratedJson(rawText);

          if (parsed && (Array.isArray(parsed.prota) || Array.isArray(parsed))) {
            const protaList = Array.isArray(parsed.prota) ? parsed.prota : parsed;
            resultData = {
              prota: protaList,
              total_jp_sem1: parsed.total_jp_sem1 ?? totalJPSem1,
              total_jp_sem2: parsed.total_jp_sem2 ?? totalJPSem2,
            };
            usedModel = "gemini-2.5-flash";
            usedProvider = "lovable-gateway";
          }
        }
      } catch (gwError: any) {
        console.error("[generate-prota] Gateway error:", gwError?.message);
      }
    }

    if (!resultData) {
      return new Response(
        JSON.stringify({
          error: lastError
            ? `Gagal generate Prota (${lastError}). Silakan coba klik Generate Ulang lagi.`
            : "Gagal generate Prota. AI tidak dapat merespons atau kuota sementara penuh. Silakan coba lagi.",
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[generate-prota] Success using ${usedProvider}/${usedModel}`);

    // Sanitize prota items to ensure every item has valid positive alokasi_jp
    if (resultData && Array.isArray(resultData.prota)) {
      resultData.prota = resultData.prota.map((item: any, idx: number) => {
        let jp = parseInt(String(item.alokasi_jp ?? ""), 10);
        if (isNaN(jp) || jp <= 0) {
          jp = 2; // Default minimum 2 JP
        }
        return {
          ...item,
          no: item.no || idx + 1,
          alokasi_jp: jp,
          semester: Number(item.semester) === 2 ? 2 : 1,
        };
      });
      resultData.total_jp_sem1 = resultData.prota
        .filter((i: any) => i.semester === 1)
        .reduce((sum: number, i: any) => sum + i.alokasi_jp, 0);
      resultData.total_jp_sem2 = resultData.prota
        .filter((i: any) => i.semester === 2)
        .reduce((sum: number, i: any) => sum + i.alokasi_jp, 0);
    }

    // Log generation
    let remaining: number | undefined;
    let limit: number | undefined;

    if (userId) {
      await supabaseAdmin.from("generation_logs").insert({
        user_id: userId,
        content_type: "prota",
        metadata: {
          mata_pelajaran,
          fase,
          kelas,
          jp_per_minggu: numJpPerMinggu,
          provider: usedProvider,
          model: usedModel,
        },
      });

      if (isTrial || isOnboardingQuota) {
        const { count: newTotalCount } = await supabaseAdmin
          .from("generation_logs")
          .select("*", { count: "exact", head: true })
          .eq("user_id", userId)
          .neq("content_type", "image");

        if (isTrial) {
          limit = 50;
          remaining = Math.max(0, 50 - (newTotalCount ?? 0));
        } else if (isOnboardingQuota) {
          limit = PAID_ONBOARDING_LIMIT;
          remaining = Math.max(0, PAID_ONBOARDING_LIMIT - (newTotalCount ?? 0));
        }
      }
    }

    return new Response(JSON.stringify({ data: resultData, remaining, limit, isTrial, isOnboardingQuota }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error in generate-prota:", error);
    return new Response(
      JSON.stringify({ error: `Terjadi kesalahan internal: ${error?.message || "Error tidak diketahui"}` }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
