import type { VercelRequest, VercelResponse } from "@vercel/node";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const typePrompts: Record<string, string> = {
  floorplan:
    "professional architectural floor plan blueprint, top-down view, clean line drawing with room labels and dimensions, on white background, architectural drawing style. House description: ",
  elevation:
    "professional front elevation architectural rendering, photorealistic daytime exterior view showing the facade, architectural visualization. House description: ",
  interior:
    "photorealistic modern interior design visualization, stylish furnishing, natural light, professional quality, interior design render. House description: ",
  exterior:
    "photorealistic exterior view of the house with landscaping, driveway, garden, professional architectural visualization, daytime render. House description: ",
};

// Hugging Face model - SDXL for high quality architectural images
const HF_MODEL = "stabilityai/stable-diffusion-xl-base-1.0";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return res.status(200).setHeaders(corsHeaders).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { prompt, type } = req.body as { prompt: string; type: string; userId?: string };

    const HF_API_TOKEN = process.env.HUGGINGFACE_API_TOKEN;
    if (!HF_API_TOKEN) {
      return res.status(500).json({ error: "HUGGINGFACE_API_TOKEN is not configured" });
    }

    const typePrefix = typePrompts[type] || typePrompts.floorplan;
    const fullPrompt = typePrefix + prompt + ", high quality, detailed, professional";

    const hfResponse = await fetch(
      `https://api-inference.huggingface.co/models/${HF_MODEL}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${HF_API_TOKEN}`,
          "Content-Type": "application/json",
          "x-wait-for-model": "true", // auto-wait if model is loading
        },
        body: JSON.stringify({
          inputs: fullPrompt,
          parameters: {
            width: 1024,
            height: 768,
            num_inference_steps: 30,
            guidance_scale: 7.5,
          },
        }),
      }
    );

    if (!hfResponse.ok) {
      const errText = await hfResponse.text();
      console.error("HuggingFace error:", hfResponse.status, errText);

      if (hfResponse.status === 429) {
        return res
          .status(429)
          .setHeaders(corsHeaders)
          .json({ error: "Rate limited by Hugging Face. Please wait a moment and try again." });
      }
      if (hfResponse.status === 503) {
        return res
          .status(503)
          .setHeaders(corsHeaders)
          .json({ error: "Model is loading on Hugging Face. Please try again in 30 seconds." });
      }
      return res
        .status(hfResponse.status)
        .setHeaders(corsHeaders)
        .json({ error: `Hugging Face error: ${hfResponse.status}` });
    }

    // HF returns raw image bytes (PNG/JPEG)
    const imageBuffer = await hfResponse.arrayBuffer();
    const base64Image = Buffer.from(imageBuffer).toString("base64");
    const imageUrl = `data:image/png;base64,${base64Image}`;

    return res
      .status(200)
      .setHeaders(corsHeaders)
      .json({ imageUrl });
  } catch (e) {
    console.error("generate-design error:", e);
    const msg = e instanceof Error ? e.message : "Unknown error";
    return res.status(500).setHeaders(corsHeaders).json({ error: msg });
  }
}
