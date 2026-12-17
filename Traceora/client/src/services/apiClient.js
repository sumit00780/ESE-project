import axios from "axios";

let inMemoryCsrfToken = "";

export function setCsrfToken(token = "") {
  inMemoryCsrfToken = token || "";
}

export function getCsrfToken() {
  return inMemoryCsrfToken;
}

const apiClient = axios.create({
  baseURL: "/api",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const method = (config.method || "get").toLowerCase();
  if (["post", "put", "patch", "delete"].includes(method) && inMemoryCsrfToken) {
    config.headers["X-CSRF-Token"] = inMemoryCsrfToken;
  }
  return config;
});

export default apiClient;
