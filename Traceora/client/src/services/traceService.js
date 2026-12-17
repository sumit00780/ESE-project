import apiClient from "./apiClient";

export async function traceCode({ code, language, input, fileName = null }) {
  const { data } = await apiClient.post("/trace", {
    code,
    language,
    input,
    fileName,
  });

  return data;
}
