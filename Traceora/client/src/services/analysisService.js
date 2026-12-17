import axios from "axios";

export async function analyzeCode({ code, language, traceResult = null }) {
  const { data } = await axios.post("/api/analyze", {
    code,
    language,
    traceResult,
  });
  return data;
}
