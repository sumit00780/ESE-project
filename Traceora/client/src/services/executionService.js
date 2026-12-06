import axios from "axios";

export async function executeCode({ code, language, input }) {
  const { data } = await axios.post("/api/code/execute", {
    code,
    language,
    input,
  });

  return data;
}