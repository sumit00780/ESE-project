
import axios from "axios";

export async function traceCode({ code, language, input }) {
  const { data } = await axios.post("/api/trace", {
    code,
    language,
    input,
  });

  return data;
}
