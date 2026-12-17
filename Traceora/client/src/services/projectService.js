import apiClient from "./apiClient";

export async function listProjects({ q = "", sort = "updatedAt" } = {}) {
  const { data } = await apiClient.get("/projects", { params: { q, sort } });
  return data.projects || [];
}

export async function createProject(payload) {
  const { data } = await apiClient.post("/projects", payload);
  return data;
}

export async function getProject(projectId) {
  const { data } = await apiClient.get(`/projects/${projectId}`);
  return data;
}

export async function updateProject(projectId, payload) {
  const { data } = await apiClient.patch(`/projects/${projectId}`, payload);
  return data;
}

export async function duplicateProject(projectId) {
  const { data } = await apiClient.post(`/projects/${projectId}/duplicate`);
  return data.project;
}

export async function deleteProject(projectId) {
  const { data } = await apiClient.delete(`/projects/${projectId}`);
  return data;
}

export async function createProjectFile(projectId, payload) {
  const { data } = await apiClient.post(`/projects/${projectId}/files`, payload);
  return data;
}

export async function updateProjectFile(projectId, fileId, payload) {
  const { data } = await apiClient.put(`/projects/${projectId}/files/${fileId}`, payload);
  return data;
}

export async function deleteProjectFile(projectId, fileId) {
  const { data } = await apiClient.delete(`/projects/${projectId}/files/${fileId}`);
  return data;
}
