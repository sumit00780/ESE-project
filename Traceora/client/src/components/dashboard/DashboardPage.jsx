import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Code2,
  Plus,
  Search,
  FolderOpen,
  Copy,
  Trash2,
  Pencil,
  Sun,
  Moon,
  LogOut,
  User,
  Terminal,
  Clock,
  FileCode,
  HardDrive,
} from "lucide-react";
import { useAuth } from "../../context/authContextDef";
import {
  listProjects,
  createProject,
  updateProject,
  duplicateProject,
  deleteProject,
} from "../../services/projectService";
import { LANGUAGES } from "../../constants/editorConfig";

function formatRelativeDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return "";
  }
}

function DashboardPage() {
  const { user, theme, toggleTheme, logout } = useAuth();
  const navigate = useNavigate();

  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("updatedAt");

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newLang, setNewLang] = useState("javascript");
  const [creating, setCreating] = useState(false);

  const [renamingId, setRenamingId] = useState(null);
  const [renameVal, setRenameVal] = useState("");

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await listProjects({ q: search, sort });
      setProjects(list);
    } catch (err) {
      setError(err.response?.data?.error || "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, [search, sort]);

  useEffect(() => {
    const t = setTimeout(fetchProjects, 180);
    return () => clearTimeout(t);
  }, [fetchProjects]);

  async function handleCreateProject(e) {
    e.preventDefault();
    if (!newName.trim()) {
      setError("Project name is required.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const { project } = await createProject({
        projectName: newName.trim(),
        description: newDesc.trim(),
        defaultLanguage: newLang,
      });
      setCreateOpen(false);
      setNewName("");
      setNewDesc("");
      navigate(`/workspace/${project.id}`);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to create project.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRenameSubmit(projectId) {
    if (!renameVal.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      await updateProject(projectId, { projectName: renameVal.trim() });
      setRenamingId(null);
      await fetchProjects();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to rename project.");
    }
  }

  async function handleDuplicate(projectId) {
    try {
      await duplicateProject(projectId);
      await fetchProjects();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to duplicate project.");
    }
  }

  async function handleDelete(projectId, name) {
    if (!window.confirm(`Delete project "${name}" and all its cloud files permanently?`)) {
      return;
    }
    try {
      await deleteProject(projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
    } catch (err) {
      setError(err.response?.data?.error || "Failed to delete project.");
    }
  }

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  const recentProjects = [...projects]
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, 3);

  return (
    <div className="dashPageShell" data-theme={theme}>
      <header className="topNavBar">
        <div className="navLeft">
          <div className="ideBrand">
            <span className="brandMark"><Code2 size={15} /></span>
            <strong>Traceora</strong>
          </div>
          <span className="navDivider">/</span>
          <span className="workspaceChip">Cloud Dashboard</span>
        </div>

        <div className="navRight">
          <Link to="/ide" className="actionBtn" title="Open Local PC or Sandbox IDE">
            <HardDrive size={14} /> <span>IDE / Local PC</span>
          </Link>
          <Link to="/profile" className="actionBtn" title="Profile & Security Settings">
            <User size={14} /> <span>{user?.username}</span>
          </Link>
          <button
            type="button"
            className="navIconBtn"
            onClick={toggleTheme}
            title="Toggle color theme"
            aria-label="Toggle color theme"
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="actionBtn"
            onClick={handleLogout}
            title="Sign Out"
          >
            <LogOut size={14} /> <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="dashMain">
        <section className="dashWelcomeBanner">
          <div>
            <h1>Welcome back, {user?.profile?.fullName || user?.username}</h1>
            <p>Manage your multi-file DSA cloud workspaces or jump into a local PC folder.</p>
          </div>
          <div className="dashBannerActions">
            <button type="button" className="actionBtn primary" onClick={() => setCreateOpen(true)}>
              <Plus size={15} /> New Cloud Project
            </button>
            <Link to="/ide" className="actionBtn">
              <Terminal size={14} /> Open Scratch / Local IDE
            </Link>
          </div>
        </section>

        {error && <div className="authAlert error" role="alert">{error}</div>}

        {recentProjects.length > 0 && !search && (
          <section className="dashSection">
            <h2>Recent Projects</h2>
            <div className="recentGrid">
              {recentProjects.map((p) => (
                <div key={p.id} className="projectCard recent">
                  <div className="projectCardTop">
                    <span className={`langPill ${p.defaultLanguage}`}>{p.defaultLanguage}</span>
                    <span className="fileCountChip"><FileCode size={12} /> {p.fileCount || 0} file(s)</span>
                  </div>
                  <h3>{p.projectName}</h3>
                  <p className="projectDesc">{p.description || "No description"}</p>
                  <div className="projectCardFooter">
                    <span className="projectTime"><Clock size={11} /> {formatRelativeDate(p.updatedAt)}</span>
                    <Link to={`/workspace/${p.id}`} className="actionBtn primary sm">
                      <FolderOpen size={13} /> Open
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="dashSection">
          <div className="dashListHeader">
            <h2>All Projects ({projects.length})</h2>
            <div className="dashFilterBar">
              <div className="searchBoxWrap">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="Search projects..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort projects">
                <option value="updatedAt">Sort: Last modified</option>
                <option value="projectName">Sort: Name (A–Z)</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="dashEmptyBox">Loading your cloud projects...</div>
          ) : projects.length === 0 ? (
            <div className="dashEmptyBox">
              <p>No cloud projects found yet.</p>
              <button type="button" className="actionBtn primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> Create Your First Project
              </button>
            </div>
          ) : (
            <div className="projectsTableWrap">
              {projects.map((p) => (
                <div key={p.id} className="projectRowCard">
                  <div className="projectRowMain">
                    <span className={`langPill ${p.defaultLanguage}`}>{p.defaultLanguage}</span>
                    {renamingId === p.id ? (
                      <div className="inlineRenameGroup">
                        <input
                          value={renameVal}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameSubmit(p.id);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          autoFocus
                        />
                        <button type="button" className="actionBtn primary sm" onClick={() => handleRenameSubmit(p.id)}>
                          Save
                        </button>
                      </div>
                    ) : (
                      <div>
                        <strong>{p.projectName}</strong>
                        <span className="rowMeta">
                          {p.fileCount || 0} file(s) · Updated {formatRelativeDate(p.updatedAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="projectRowActions">
                    <Link to={`/workspace/${p.id}`} className="actionBtn primary sm">
                      <FolderOpen size={13} /> Open
                    </Link>
                    <button
                      type="button"
                      className="actionBtn sm"
                      title="Rename project"
                      onClick={() => {
                        setRenamingId(p.id);
                        setRenameVal(p.projectName);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="actionBtn sm"
                      title="Duplicate project"
                      onClick={() => handleDuplicate(p.id)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="actionBtn sm danger"
                      title="Delete project"
                      onClick={() => handleDelete(p.id, p.projectName)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {createOpen && (
        <div className="modalBackdrop" role="dialog" aria-modal="true" aria-label="Create project">
          <form className="authCard modalCard" onSubmit={handleCreateProject}>
            <div className="authCardHeader">
              <h2>New Cloud Project</h2>
              <p>Create a multi-file workspace saved securely to your Traceora account.</p>
            </div>
            <div className="authField">
              <label htmlFor="new-proj-name">Project Name</label>
              <input
                id="new-proj-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Dijkstra-and-Trees"
                required
                autoFocus
              />
            </div>
            <div className="authField">
              <label htmlFor="new-proj-lang">Default Language</label>
              <select
                id="new-proj-lang"
                value={newLang}
                onChange={(e) => setNewLang(e.target.value)}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
            </div>
            <div className="authField">
              <label htmlFor="new-proj-desc">Description (optional)</label>
              <textarea
                id="new-proj-desc"
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Notes on this project"
              />
            </div>
            <div className="modalActions">
              <button type="button" className="actionBtn" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="actionBtn primary" disabled={creating}>
                {creating ? "Creating..." : "Create & Open"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default DashboardPage;
