import { connect } from "framer-api";

const PROJECT_URL = "https://framer.com/projects/Nostalgia-Computer-copy--UWQe2r8MlthvfAMEx3lc-iFpWo";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.FRAMER_API;
  if (!apiKey) {
    return res.status(500).json({ error: "FRAMER_API is not configured in this deployment" });
  }

  let framer;
  try {
    framer = await connect(PROJECT_URL, apiKey);
    const project = await framer.getProjectInfo();
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, project });
  } catch (error) {
    const code = error && typeof error.code === "string" ? error.code : "FRAMER_ERROR";
    return res.status(502).json({ ok: false, error: "Unable to connect to Framer", code });
  } finally {
    if (framer) {
      try {
        await framer.disconnect();
      } catch {
        // The response has already been sent.
      }
    }
  }
}
