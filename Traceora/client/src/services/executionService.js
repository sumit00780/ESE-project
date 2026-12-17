import apiClient from "./apiClient";

export async function executeCode({ code, language, input, fileName = null, files = null }) {
  const { data } = await apiClient.post("/code/execute", {
    code,
    language,
    input,
    fileName,
    files,
  });

  return data;
}
